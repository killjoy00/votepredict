import assert from 'node:assert/strict';
import {test} from 'node:test';
import snapshot from '../docs/evaluation/source-proof/2027-mn-retained-acceptance-checkpoint-20261213.json';
import {isMinnesotaPairedMember,isMinnesotaPairedReceipt,minnesotaPairedQuery,projectMinnesotaPairedVotes,withoutPairedLegacy,readMinnesotaPairedVotes,selectMinnesotaPairedOriginal} from '../src/legislators/preseason-minnesota-paired-reader';
import {Pool} from 'pg';
import {selectMinnesotaHistoricalGamblingDecisions} from '../src/legislators/preseason-minnesota-gambling-evidence';
import {readFileSync} from 'node:fs';

type Input=Parameters<typeof projectMinnesotaPairedVotes>[1];
const memberRows=(id:string)=>snapshot.results[6].rows.filter(r=>'key' in r&&typeof r.key==='string'&&r.key.startsWith(id+':')) as unknown as Input;
test('accepted paired reader preserves all actual member totals and exact prior qualifications',()=>{
 const results=[['15393',159,845],['15496',391,1015],['15524',97,437]] as const;
 const votes=results.flatMap(([id,n,planned])=>{
  const result=projectMinnesotaPairedVotes(id,memberRows(id));
  assert.equal(result.votes.length,n);assert.equal(result.planned,planned);assert.equal(result.servingEligible,false);assert.equal(result.independentCertification,false);
  return result.votes;
 });
 assert.equal(new Set(votes.map(v=>v.key)).size,647);
 assert.equal(votes.filter(v=>v.sharedSource).length,143);
 assert.equal(votes.filter(v=>v.priorSemantic==='reviewed-staged').length,105);
 assert.equal(votes.filter(v=>v.baseline).length,388);
 assert.equal(votes.filter(v=>v.aliasReview!==null).length,3);
 const layout=votes.find(v=>v.layoutBlock!==null)!;
 assert.equal(layout.key,'15393:239:HF5:2013-03-04:670:25');assert.equal(layout.layoutBlock,5253);assert.equal(layout.bill,'HF5');assert.equal(layout.publisherDate,'2013-03-04');assert.equal(layout.sessionKey,'239');assert.equal(layout.page,'670');assert.equal(layout.choice,'yea');assert.equal(layout.yeas,72);assert.equal(layout.nays,58);
});
test('paired reader rejects missing, duplicate, cross-member and altered receipt or tuple',()=>{
 const id='15393',rows=memberRows(id);
 assert.throws(()=>projectMinnesotaPairedVotes(id,rows.slice(1)));
 assert.throws(()=>projectMinnesotaPairedVotes(id,[rows[0],...rows.slice(0,-1)]));
 assert.throws(()=>projectMinnesotaPairedVotes(id,[memberRows('15496')[0],...rows.slice(1)]));
 assert.throws(()=>projectMinnesotaPairedVotes(id,[{...rows[0],journal_receipt:'0'.repeat(64)},...rows.slice(1)]));
 assert.throws(()=>projectMinnesotaPairedVotes(id,[{...rows[0],proof_row:9999},...rows.slice(1)]));
 assert.throws(()=>projectMinnesotaPairedVotes('15701',[]));
});
test('member SQL scope binds only accepted routes and needed pins without reindexing',()=>{
 const q=minnesotaPairedQuery('15524');
 const [pins,routes]=q.parameters.map(v=>JSON.parse(v));
 assert.equal(q.expectedCount,97);assert.equal(routes.length,97);assert.equal(pins.length,1074);
 assert(routes.every((r:{k:string;d:number;j:number})=>r.k.startsWith('15524:')&&pins[r.d].h&&pins[r.j].h));
 assert.equal(pins.filter((p:{h?:string})=>p.h).length,new Set(routes.flatMap((r:{d:number;j:number})=>[r.d,r.j])).size);
 assert(q.sql.includes('jsonb_array_elements($1::jsonb)'));assert(q.sql.includes('jsonb_to_recordset($2::jsonb)'));
 assert(q.sql.includes('WHERE p.h IS NOT NULL'));assert(!q.sql.includes('ROLLBACK;'));
 const own=memberRows('15524')[0].detail_receipt;
 assert(isMinnesotaPairedReceipt('15524',own));assert(!isMinnesotaPairedReceipt('15701',own));assert(!isMinnesotaPairedReceipt('15524','0'.repeat(64)));
 assert.equal(minnesotaPairedQuery('15524',own).expectedCount,1);
 assert(!isMinnesotaPairedMember('15701'));
});
test('exact canonical legacy dedup keeps alias ordinal distinct and never removes unrelated rows',()=>{
 const paired=projectMinnesotaPairedVotes('15496',memberRows('15496')).votes;
 const alias=paired.find(v=>v.key==='15496:257:HF3035:2022-03-03:7988:2')!;
 assert.equal(alias.publisherPanel,'257:HF3035:2022-03-03:7988:5');
 const old=[{key:'2021-2022:257:HF3035:2022-03-03:7988:2'},{key:'257:HF3035:2022-03-03:7988:5'},{key:'257:SF4062:2022-04-28:12416:3'}];
 assert.deepEqual(withoutPairedLegacy('15496',old,[alias]),old.slice(1));
});
function mock(id:string,mutate=false,replica=false){
 const log:string[]=[];let released=false;
 const client={query:async(sql:string,parameters?:string[])=>{
  log.push(sql);
  if(sql.startsWith('SELECT current_database()'))return {rows:[{db:'votepredict',read_only:'on',isolation:'repeatable read',replica}]};
  if(sql.startsWith('WITH pins')){
   const wanted=new Set((JSON.parse(parameters![1]) as {k:string}[]).map(r=>r.k));
   const rows=memberRows(id).filter(r=>wanted.has(r.key));
   return {rows:mutate?rows.slice(1):rows};
  }
  return {rows:[]};
 },release:()=>{released=true;}};
 return {client,pool:{connect:async()=>client} as unknown as Pick<Pool,'connect'>,log,released:()=>released};
}
test('runtime reader uses fresh primary repeatable-read readonly query and rolls back on all outcomes',async()=>{
 const good=mock('15393');const result=await readMinnesotaPairedVotes(good.pool,'15393');
 assert.equal(result?.votes.length,159);assert.equal(good.log[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal(good.log.at(-1),'ROLLBACK');assert(good.released());
 for(const bad of [mock('15393',true),mock('15393',false,true)]){
  await assert.rejects(readMinnesotaPairedVotes(bad.pool,'15393'));
  assert.equal(bad.log.at(-1),'ROLLBACK');assert(bad.released());
 }
});
test('download selection checks a member-specific exact pair and rejects stale or unrelated receipt',async()=>{
 const m=mock('15393'),r=memberRows('15393')[0],receipt=r.journal_receipt;
 const selected=await selectMinnesotaPairedOriginal(m.client as unknown as Parameters<typeof selectMinnesotaPairedOriginal>[0],'15393',receipt);
 assert.equal(selected?.receiptSha,receipt);assert(selected?.bodySha);assert(selected?.bytes);
 const bad=mock('15393',true);
 await assert.rejects(selectMinnesotaPairedOriginal(bad.client as unknown as Parameters<typeof selectMinnesotaPairedOriginal>[0],'15393',receipt));
 assert.equal(await selectMinnesotaPairedOriginal(m.client as unknown as Parameters<typeof selectMinnesotaPairedOriginal>[0],'15701',receipt),undefined);
});

test('parameterized member query runs against a disposable empty archive and never substitutes the fixture',async()=>{
 const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;if(!url)return;
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Requires disposable local PostgreSQL');
 const db=new Pool({connectionString:url,max:1}),client=await db.connect();
 try{
  await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL)');
  const q=minnesotaPairedQuery('15393');
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{assert.equal((await client.query(q.sql,q.parameters)).rowCount,0);}finally{await client.query('ROLLBACK');}
  const scoped={connect:async()=>({query:client.query.bind(client),release:()=>{}})} as unknown as Pick<Pool,'connect'>;
  await assert.rejects(readMinnesotaPairedVotes(scoped,'15393'));
 }finally{client.release();await db.end();}
});
test('paired display and original downloads remain behind the existing owner boundary',()=>{
 const page=readFileSync('src/app/dashboard/legislators/preseason/[lrlId]/page.tsx','utf8');
 const route=readFileSync('src/app/api/legislators/preseason/[lrlId]/government-original/[receiptSha]/route.ts','utf8');
 const access=readFileSync('src/legislators/preseason-government-original-access.ts','utf8');
 const response=readFileSync('src/legislators/preseason-government-original-response.ts','utf8');
 assert(page.indexOf('await requireOwner()')<page.indexOf('await readMinnesotaPairedVotes('));
 assert(route.includes('serveGovernmentOriginal(params,requireOwner,')&&route.includes('readGovernmentOriginal(pool,lrlId,receiptSha)'));
 assert(response.indexOf('await requireOwner()')<response.indexOf('await readGovernmentOriginal('));
 assert(access.includes('selection=await selectMinnesotaPairedOriginal(client,lrlId,receiptSha)'));
 assert(access.includes('const body=verifiedGovernmentBody(selection,originals)'));
 assert(response.includes("'Cache-Control':'private, no-store, max-age=0'"));
});

test('gambling display only reuses three exact retained proposal references; does not infer from a bill identifier',()=>{
 const votes=projectMinnesotaPairedVotes('15496',memberRows('15496')).votes;
 const refs=selectMinnesotaHistoricalGamblingDecisions('15496',votes);
 assert.deepEqual(refs.map(r=>r.decision.bill).sort(),['HF3545','HF778','SF151']);
 assert.equal(refs.find(r=>r.decision.bill==='HF778')?.classification,'sportsShared');
 assert.equal(selectMinnesotaHistoricalGamblingDecisions('15393',projectMinnesotaPairedVotes('15393',memberRows('15393')).votes).length,0);
 assert.equal(selectMinnesotaHistoricalGamblingDecisions('15524',projectMinnesotaPairedVotes('15524',memberRows('15524')).votes).length,0);
 const v=refs[0].decision;
 for(const changed of [{...v,question:'different'},{...v,namedDigest:'0'.repeat(64)},{...v,detail:{...v.detail,bodySha:'0'.repeat(64)}}])assert.equal(selectMinnesotaHistoricalGamblingDecisions('15496',[changed]).length,0);
 assert.equal(selectMinnesotaHistoricalGamblingDecisions('15496',[v,v]).length,0);
});

test('HF3 final passage is a distinct package-only bridge, pending actual paired receipts',()=>{
 // Synthetic selector inputs from the immutable semantic contract, NOT live
 // receipts. The actual 647-pair test above still must expose only three refs.
 const contract=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-mn-retained-acceptance-contract-20261213.json','utf8'));
 for(const [id,choice] of [['15496','nay'],['15524','yea']] as const){
  const key=id+':253:HF3:2020-07-20:338:2';
  const r=contract.rows.find((x:{key:string})=>x.key===key);
  const original=(i:number)=>({sourceUrl:contract.pins[i].url,bodySha:contract.pins[i].sha256,bytes:contract.pins[i].bytes,receiptSha:'synthetic',runId:'synthetic',startSha:'synthetic',terminalSha:'synthetic'});
  const v:import('../src/legislators/preseason-minnesota-paired-reader').MinnesotaPairedVote={key,publisherPanel:r.publisherPanel,bill:'HF3',publisherDate:'2020-07-20',sessionKey:'253',page:'338',choice,yeas:75,nays:57,question:r.question,outcome:r.outcome,printedPages:r.printedPages,namedDigest:r.namedDigest,contextDigest:r.contextDigest,baseline:false,priorSemantic:'reviewed-staged',sharedSource:true,aliasReview:null,layoutBlock:r.layoutBlock,detail:original(r.detailIndex),journal:original(r.journalIndex)};
  assert.equal(r.choice,choice);assert.equal(v.layoutBlock,3133);
  const matches=selectMinnesotaHistoricalGamblingDecisions(id,[v]);
  assert.equal(matches.length,1);assert.equal(matches[0].classification,'package');assert.equal(matches[0].reference,'governmentVotePackageHandoffs:1');
  assert.match(matches[0].qualification,/failed the required three-fifths threshold/);
  for(const changed of [{...v,layoutBlock:null},{...v,contextDigest:'0'.repeat(64)},{...v,choice:choice==='yea'?'nay' as const:'yea' as const},{...v,yeas:76},{...v,outcome:'passed'},{...v,journal:{...v.journal,bodySha:'0'.repeat(64)}},{...v,priorSemantic:'prior-strong' as const}]){
   assert.equal(selectMinnesotaHistoricalGamblingDecisions(id,[changed]).length,0);
  }
  assert.equal(selectMinnesotaHistoricalGamblingDecisions('15393',[v]).length,0);
  assert.equal(selectMinnesotaHistoricalGamblingDecisions(id,[v,v]).length,0);
 }
});

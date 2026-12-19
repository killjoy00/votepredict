import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import receipts from '../src/forecasting/data/minnesota-gambling-corrected-senate-rolls.json';

type Receipt=(typeof receipts)[number];
const cutoff='2026-12-19T03:00:00.000Z';
const verified='2026-12-19T02:59:00.000Z';
function preview(lrlId:string,r:Receipt,extra:Record<string,unknown>={},at=cutoff){
 const choice=r.yea.includes(lrlId)?'yea':'nay';
 const topic={lrlId,legislatorId:'test-member',identifier:'SUBJECT',sessionId:'S',sessionSlug:'2027-2028'};
 const vote={id:'n-'+r.ref,kind:'final_passage',subtype:null,proposalKey:'old-'+r.storedBill,question:'raw motion',
  choice,url:r.source.sourceUrl,sha:'a'.repeat(64),excerpt:null,fetched:'2026-12-01T01:00:00Z',admitted:'2026-12-02T01:00:00Z',
  published:null,event_day:r.date};
 const rows={ref:r.ref,eventKey:r.eventKey,day:r.date,yeas:r.yeas,nays:r.nays,storedBill:r.storedBill,
  targetId:'target-'+r.targetBill,choiceId:vote.id,choice,knownAt:'2026-12-02T01:00:00Z',sourceUrl:r.source.sourceUrl,
  choices:[...r.yea.map(x=>'lrl:'+x+':yea'),...r.nay.map(x=>'lrl:'+x+':nay')],...extra};
 const query=async(sql:string)=>({rows:sql.includes('SELECT l.id::text AS "legislatorId"')?[topic]:
   sql.includes('FROM member_votes mv JOIN memberships old')?[vote]:
   sql.includes('v.external_key=p."eventKey"')?[rows]:[]});
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'other',cutoff:at});
}
test('all 251 historical named records traverse the preview using the existing record, exact PDF and proper original parent',async()=>{
 let tested=0;
 for(const r of receipts)for(const lrlId of [...r.yea,...r.nay]){
  const {modelInput}=await preview(lrlId,r);
  const rows=modelInput.observations.filter(x=>x.key==='vote:n-'+r.ref);
  assert.equal(rows.length,1);
  const [o]=rows;
  assert.equal(o.key,'vote:n-'+r.ref);
  assert.equal(o.proposalKey,'target-'+r.targetBill);
  assert.equal(o.source.sha256,r.source.sha256);
  assert.equal(o.choice,r.yea.includes(lrlId)?'yea':'nay');
  assert.equal(o.family,r.ref==='V11'?'final_passage':'other_legislative_vote');
  tested++;
 }
 assert.equal(tested,251);
});
test('SR33 is never silently counted on SF3414 when its corrected parent, names, source or clock are unverified',async()=>{
 const r=receipts.find(r=>r.ref==='V13')!;
 for(const extra of [{targetId:null},{choices:['lrl:'+r.yea[0]+':yea']},{sourceUrl:'https://elsewhere.example/fake.pdf'},
   {storedBill:'irrelevant-bill'},{choice:'nay'}]){
  const x=await preview(r.yea[0],r,extra);
  assert.equal(x.modelInput.observations.some(o=>o.key==='vote:n-'+r.ref),false);
  assert.ok(x.audit.some(row=>row.reason==='source_conflict'));
 }
 const x=await preview(r.yea[0],r,{},verified);
 assert.equal(x.modelInput.observations.some(o=>o.key==='vote:n-'+r.ref),false);
});
test('only the proven legacy April original alias may normalize to the pinned PDF, and distinct phases do not share keys',async()=>{
 const r=receipts.find(r=>r.ref==='V14')!;
 const x=await preview(r.yea[0],r,{sourceUrl:'https://www.senate.mn/journals/2025-2026/20250423.pdf'});
 assert.equal(x.modelInput.observations.find(o=>o.key==='vote:n-'+r.ref)?.source.url,r.source.sourceUrl);
 assert.equal(new Set(receipts.map(z=>z.eventKey)).size,4);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import research from '../docs/evaluation/source-proof/2027-gambling-2026-amendment-and-incoming-screen-20261214.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const roll=research.rolls.find(x=>x.amendment==='S4760A12')!;
const dated='2026-12-19T03:08:30.000Z';
const after='2026-12-19T03:15:00.000Z';
const eventKey='302:SF4760:2026-04-30:6295:3';
const voter=roll.namedChoices.find(x=>x.lrlId==='15513')!;
function fixture(who=voter,config:{cutoff?:string; sourceOnly?:boolean; missingBinding?:boolean;unresolved?:boolean;row?:Record<string,unknown>; duplicate?:boolean}={}){
 const nameRow={id:'amend-choice',kind:'other_legislative_vote',subtype:null,proposalKey:'original-sf4760',
  question:'CALENDAR FOR THE DAY',excerpt:null,choice:who.choice,url:roll.sourceUrl,sha:'1'.repeat(64),
  fetched:'2026-12-17T00:00:00Z',admitted:'2026-12-18T00:00:00Z',published:null,event_day:roll.date};
 const nextVote={...nameRow,id:'distinct-final-choice',kind:'final_passage',question:'Passage, as amended'};
 const candidate={eventKey,passage:false,kind:'other',billId:'original-sf4760',day:roll.date,page:'6295',amendment:null,
  yeas:72,nays:59,url:'https://www.house.mn.gov/Votes/Details?SessionKey=302&BillNumber=SF4760',
  sourceKind:'house_vote_detail',knownAt:'2026-12-18T00:00:00Z',choices:roll.namedChoices.map((x,i)=>({
   id:x===who?'amend-choice':String(i),memberId:x===who&&!config.unresolved?'house-member':x===who?null:'identity-'+i,
   name:x.printedName,choice:x.choice})),...config.row};
 const calls:string[]=[];
 const query=async(sql:string,args?:string[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[{
   lrlId:who.lrlId,legislatorId:'projected-person',identifier:'LATER',sessionId:'later',sessionSlug:'2027-2028'}]};
  if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:
   config.sourceOnly||config.unresolved?[nextVote]:[nameRow,nextVote]};
  if(sql.includes('SELECT b.id::text AS "billId",m.id::text AS "memberId"')&&args?.[3]==='SF4760'){
   calls.push('bind');
   assert.deepEqual(args,['projected-person',who.lrlId,'2025-2026','SF4760','senate',roll.date]);
   return {rows:config.missingBinding?[]:[{billId:'original-sf4760',memberId:'house-member',boundAt:'2026-12-18T00:00:00Z'}]};
  }
  if(sql.includes('v.external_key=$2 OR (')&&args?.[1]===eventKey){
   calls.push('collision');
   assert.deepEqual(args,['original-sf4760',eventKey,'2025-2026',roll.date,'S4760A12','6295',72,59,null]);
   return {rows:config.sourceOnly?[]:config.duplicate?[candidate,candidate]:[candidate]};
  }
  return {rows:[]};
 };
 return {calls,result:previewRetainedMinnesotaInput({query} as never,{membershipId:'later-m',billId:'later-bill',cutoff:config.cutoff??after})};
}

test('103 verified named identities and both sides reach the shared serialized input under the original amendment',async()=>{
 let yeas=0,nays=0;
 for(const who of roll.namedChoices.filter(x=>x.lrlId)){
  const {modelInput,modelJson}=await fixture(who).result;
  const found=modelInput.observations.filter(o=>o.key==='vote:amend-choice');
  assert.equal(found.length,1);
  const [o]=found;
  assert.equal(o.family,'other_legislative_vote');
  assert.equal(o.choice,who.choice);
  assert.equal(o.proposalKey,'original-sf4760');
  assert.match(o.question??'',/S4760A12.*prediction-market/);
  assert.deepEqual(o.source.supportingOriginals?.map(x=>x.url),[roll.sourceUrl,roll.identitySource]);
  assert.ok(modelJson.includes('S4760A12'));
  assert.equal(modelInput.observations.find(x=>x.key==='vote:distinct-final-choice')?.family,'final_passage');
  if(o.choice==='yea')yeas++; else nays++;
 }
 assert.deepEqual({yeas,nays},{yeas:61,nays:42});
});

test('a verified source can supply an omitted row only after exact old-house identity, parent and collision checks',async()=>{
 for(const config of [{sourceOnly:true},{unresolved:true}]){
  const out=fixture(voter,config);
  const {modelInput}=await out.result;
  assert.deepEqual(out.calls,['bind','collision']);
  const found=modelInput.observations.filter(o=>o.key.endsWith(eventKey+':15513'));
  assert.equal(found.length,1);
  assert.equal(found[0].choice,'yea');
 }
 const unbound=await fixture(voter,{sourceOnly:true,missingBinding:true}).result;
 assert.equal(unbound.modelInput.observations.some(o=>o.question?.includes('S4760A12')),false);
});

test('earlier clocks, wrong scope, wrong choice/identity and competing matches never upgrade the generic row',async()=>{
 const atCutoff=fixture(voter,{cutoff:dated});
 assert.equal((await atCutoff.result).modelInput.observations.find(o=>o.key==='vote:amend-choice')?.question,'CALENDAR FOR THE DAY');
 assert.deepEqual(atCutoff.calls,[]);
 const configs=[{duplicate:true},{row:{billId:'other'}},{row:{kind:'passage'}},{row:{amendment:'S4760A2'}},
  {row:{knownAt:after}},{row:{url:'https://www.house.mn.gov/Votes/Details?SessionKey=302&BillNumber=SF4761'}},
  {row:{choices:roll.namedChoices.map(x=>({name:x.printedName,choice:x===voter?'nay':x.choice}))}},
  {row:{choices:roll.namedChoices.map(x=>({name:x.printedName,choice:x.choice,id:'amend-choice',memberId:'wrong-member'}))}}];
 for(const config of configs){
  const x=await fixture(voter,config).result;
  assert.equal(x.modelInput.observations.find(o=>o.key==='vote:amend-choice')?.question,'CALENDAR FOR THE DAY');
 }
 const unknown=await fixture({...voter,lrlId:'9999999'},{sourceOnly:true}).result;
 assert.equal(unknown.modelInput.observations.some(x=>x.question?.includes('S4760A12')),false);
});

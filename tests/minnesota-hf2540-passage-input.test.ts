import assert from 'node:assert/strict';
import test from 'node:test';
import source from '../docs/evaluation/source-proof/2027-gambling-historical-licensing-and-fantasy-review-20261214.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const roll=source.rolls.find(r=>r.bill==='HF2540')!;
const named=roll.namedChoices.flatMap(x=>'printedName' in x?[x]:[]);
const eventKey='243:HF2540:2016-04-11:6854:1', verified='2026-12-19T03:13:00.000Z';
const after='2026-12-19T03:20:00.000Z';

function preview(lrlId:string,config:{cutoff?:string;sourceOnly?:boolean;duplicate?:boolean;noPastMembership?:boolean;row?:Record<string,unknown>}={}){
 const who=named.find(v=>v.lrlId===lrlId);
 const prior={id:'passage',kind:'final_passage',subtype:null,proposalKey:'historic-hf2540',question:'CALENDAR FOR THE DAY Passage',
  excerpt:null,choice:who?.choice,url:roll.sourceUrl,sha:'a'.repeat(64),fetched:'2026-12-12T00:00:00Z',
  admitted:'2026-12-17T00:00:00Z',published:null,event_day:roll.date};
 const sameDay={...prior,id:'study-motion',kind:'other_legislative_vote',question:'Kahn sports-bookmaking study',
  choice:null,sha:null};
 const candidate={eventKey,passage:true,kind:'passage',billId:'historic-hf2540',day:roll.date,page:'6854',amendment:null,
  yeas:100,nays:28,url:roll.sourceUrl,sourceKind:'house_vote_detail',knownAt:'2026-12-12T00:00:00Z',
  choices:named.map((v,i)=>({id:v===who?'passage':String(i),memberId:v===who?'past-house-member':'id-'+i,name:v.printedName,choice:v.choice})),
  ...config.row};
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[{
   lrlId,legislatorId:'projected-person',identifier:'LATER',sessionId:'later',sessionSlug:'2027-2028'}]};
  if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:!who||config.sourceOnly?[sameDay]:[prior,sameDay]};
  if(sql.includes('SELECT b.id::text AS "billId",m.id::text AS "memberId"')&&args?.[3]==='HF2540'){
   assert.deepEqual(args,['projected-person',lrlId,'2015-2016','HF2540','house','2016-04-11']);
   return {rows:config.noPastMembership?[]:[{billId:'historic-hf2540',memberId:'past-house-member',boundAt:'2026-12-12T00:00:00Z'}]};
  }
  if(sql.includes('v.external_key=$2 OR (')&&args?.[1]===eventKey){
   assert.deepEqual(args,['historic-hf2540',eventKey,'2015-2016',roll.date,null,'6854',100,28,null]);
   return {rows:config.sourceOnly?[]:config.duplicate?[candidate,candidate]:[candidate]};
  }
  return {rows:[]};
 };
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'later-member',billId:'later-target',cutoff:config.cutoff??after});
}

test('20 exact historical HF2540 House identities route as final fantasy-sports passage, not the failed study',async()=>{
 const tally={yea:0,nay:0};
 for(const v of named.filter(v=>v.lrlId)){
  const result=await preview(v.lrlId!);
  const votes=result.modelInput.observations.filter(x=>x.key==='vote:passage');
  assert.equal(votes.length,1);
  const [o]=votes;
  assert.equal(o.family,'final_passage');
  assert.equal(o.choice,v.choice);
  assert.equal(o.proposalKey,'historic-hf2540');
  assert.match(o.question??'',/fantasy sports/);
  assert.match(o.scope??'',/study amendment failed without a named roll/);
  assert.equal(o.source.url,roll.journalUrl);
  assert.deepEqual(o.source.pages,[87,88]);
  assert.equal(o.source.supportingOriginals?.length,3);
  o.choice==='yea'?tally.yea++:tally.nay++;
 }
 assert.deepEqual(tally,{yea:14,nay:6});
});

test('held printed surname is not assigned to either Jason or Marion Rarick; source-only path still needs historical House membership',async()=>{
 assert.equal(named.find(x=>x.printedName==='Rarick')?.lrlId,null);
 for(const lrlId of ['15445','15409']){
  const r=await preview(lrlId,{sourceOnly:true});
  assert.equal(r.modelInput.observations.some(o=>o.question?.includes('HF2540')),false);
 }
 const linked=await preview('15301',{sourceOnly:true});
 assert.equal(linked.modelInput.observations.filter(o=>o.key==='mn-house-official-passage:'+eventKey+':15301').length,1);
 const noTerm=await preview('15301',{sourceOnly:true,noPastMembership:true});
 assert.equal(noTerm.modelInput.observations.some(o=>o.question?.includes('HF2540')),false);
});

test('competing, wrong-parent and misclassified rolls are not enhanced; review-time clock is strict',async()=>{
 for(const config of [{cutoff:verified},{duplicate:true},{row:{kind:'amendment'}},{row:{billId:'wrong'}},{row:{knownAt:after}}]){
  const x=await preview('15301',config);
  assert.equal(x.modelInput.observations.find(o=>o.key==='vote:passage')?.question,'CALENDAR FOR THE DAY Passage');
 }
});

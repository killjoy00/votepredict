import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import proof from '../data/evidence/mn-senate-online-sweepstakes-passage-original.json';

const [r]=proof.records;
const time='2026-12-19T04:00:00.000Z';
const carrier:Readonly<Record<string,string>>=r.proxyCastByLrl;

function fixture(who:(typeof r.historicalIdentityChoices)[number],opts:{
 cutoff?:string;row?:Record<string,unknown>;outer?:Record<string,unknown>;competing?:boolean;
}={}){
 const prior={
  id:'recorded-4474',kind:'final_passage',subtype:null,proposalKey:'sf4474-historical',question:r.question,excerpt:null,
  choice:who.choice,url:r.legacyUrl,sha:proof.legacySha256,fetched:'2026-12-18T00:00:00Z',
  admitted:'2026-12-18T00:00:00Z',published:null,event_day:r.day,...opts.outer,
 };
 const returned={eventId:r.eventId,billId:prior.proposalKey,named:65,distinctLrl:65,bound:65,hash:r.stableBallotSha256,
  targetCount:1,targetLrl:'lrl:'+who.lrlId,choice:who.choice,voteId:prior.id,choiceKnownAt:'2026-12-18T00:00:00Z',
  ...opts.row};
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[{
   lrlId:who.lrlId,legislatorId:'person',identifier:'LATER',sessionId:'later',sessionSlug:'2027-2028'}]};
  if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:[prior]};
  if(sql.includes('AS "distinctLrl"')&&args?.[0]==='SF4474'){
   assert.deepEqual(args,['SF4474',r.session,r.legacyUrl,r.day,r.question,62,3,'person','senate',proof.legacySha256]);
   return {rows:opts.competing?[returned,returned]:[returned]};
  }
  return {rows:[]};
 };
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'later',cutoff:opts.cutoff??time});
}

test('previously held exact sweepstakes passage, all 65 sides and 12 explicit Rule 40 recipients serialize through the real input path',async()=>{
 const count={yea:0,nay:0,proxy:0,projected:0};
 for(const person of r.historicalIdentityChoices){
  const {modelInput}=await fixture(person);
  const rows=modelInput.observations.filter(o=>o.key==='vote:recorded-4474');
  assert.equal(rows.length,1);
  const [o]=rows;
  assert.equal(o.family,'final_passage');
  assert.equal(o.choice,person.choice);
  assert.equal(o.source.sha256,r.source.sha256);
  assert.deepEqual(o.source.pages,[49]);
  assert.match(o.scope??'',/online sweepstakes.*adjacent SF4511/);
  assert.equal(o.source.supportingOriginals?.length,4);
  if(carrier[person.lrlId]){
   assert.equal(o.attribution,'Officially recorded affirmative vote cast by Senator '+carrier[person.lrlId]+' under Rule 40.');
   count.proxy++;
  }else assert.equal(o.attribution,undefined);
  if(person.projected)count.projected++;
  person.choice==='yea'?count.yea++:count.nay++;
 }
 assert.deepEqual(count,{yea:62,nay:3,proxy:12,projected:44});
});
test('wrong identity, stored ballot, original question, event, or early cutoff remain held with no source promotion',async()=>{
 const person=r.historicalIdentityChoices[0];
 for(const opts of [{cutoff:proof.verifiedBy},{row:{eventId:'other-same-day'}},{row:{hash:'8'.repeat(64)}},
  {row:{targetLrl:'lrl:98765432'}},{row:{named:64}},{row:{choiceKnownAt:time}},{competing:true},{outer:{question:'Different action'}}]){
  const x=await fixture(person,opts);
  assert.equal(x.modelInput.observations.some(o=>o.key==='vote:recorded-4474'),false);
 }
});

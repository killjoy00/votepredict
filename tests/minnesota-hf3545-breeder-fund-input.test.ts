import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import proof from '../data/evidence/mn-hf3545-breeder-fund-passage-originals.json';

function fixture(id:string,chamber:'house'|'senate',o:{foreign?:boolean;early?:boolean;changedBallot?:boolean}={}){
 const rec=chamber==='house'?proof.house:proof.senate;
 const who=rec.named.find(x=>x.lrlId===id)!;
 const choice=chamber==='house'&&'choice' in who?who.choice:'yea';
 const prior={id:'original-record',kind:'final_passage',subtype:null,proposalKey:'historical-hf3545',
  question:chamber==='house'?'CALENDAR FOR THE DAY Passage':proof.senate.question,
  excerpt:null,choice,url:chamber==='house'?proof.house.detail.url:proof.senate.legacyUrl,
  sha:chamber==='house'?proof.house.detail.sha256:proof.legacyEmptySha256,
  fetched:'2026-12-18T00:00:00Z',admitted:'2026-12-18T00:00:00Z',published:null,
  event_day:chamber==='house'?'2022-03-31':'2022-05-03'};
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[{
   lrlId:id,legislatorId:'person',identifier:'LATER',sessionId:'later',sessionSlug:'2027-2028'}]};
  if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:[prior]};
  if(sql.includes('SELECT b.id::text AS "billId",m.id::text AS "memberId"')&&args?.[3]==='HF3545'){
   assert.deepEqual(args,['person',id,'2021-2022','HF3545','house','2022-03-31']);
   return {rows:[{billId:prior.proposalKey,memberId:'old-house',boundAt:'2026-12-18T00:00:00Z'}]};
  }
  if(sql.includes('v.external_key=$2 OR (')&&args?.[1]===proof.house.eventKey){
   const m=proof.house.named.find(x=>x.lrlId===id);
   return {rows:[{eventKey:o.foreign?'another':proof.house.eventKey,billId:prior.proposalKey,day:'2022-03-31',page:'8720',
    yeas:101,nays:30,passage:true,kind:'passage',amendment:null,url:proof.house.detail.url,sourceKind:'house_vote_detail',
    knownAt:'2026-12-18T00:00:00Z',choices:proof.house.named.map((x,i)=>({id:x===m?'original-record':'i'+i,
     memberId:x===m?'old-house':'x'+i,name:x.printedName,choice:x.choice}))}]};
  }
  if(sql.includes('AS "distinctLrl"')&&args?.[0]==='HF3545'){
   assert.equal(args[8],'senate');
   assert.equal(args[1],'2021-2022');
   assert.equal(args[3],'2022-05-03');
   return {rows:[{
    eventKey:o.foreign?'another':proof.senate.eventKey,billId:prior.proposalKey,named:67,distinctLrl:67,bound:67,
    hash:o.changedBallot?'1'.repeat(64):proof.senate.stableBallotSha256,targetCount:1,targetLrl:'lrl:'+id,
    choice:'yea',voteId:prior.id,choiceKnownAt:'2026-12-18T00:00:00Z',
   }]};
  }
  return {rows:[]};
 };
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'later',cutoff:o.early?proof.verifiedBy:'2026-12-19T04:06:00.000Z'});
}
test('separate House and Senate sources attach the narrow HF3545 use to the exact existing choices',async()=>{
 const counts={house:0,houseYes:0,senate:0,senateProjected:0,senateProxy:0};
 for(const who of proof.house.named.filter(x=>x.lrlId)){
  const result=await fixture(who.lrlId!,'house');
  const q=result.modelInput.observations.filter(o=>o.key==='vote:original-record');
  assert.equal(q.length,1); assert.match(q[0].question??'',/^House final passage/);
  assert.equal(q[0].choice,who.choice); assert.equal(q[0].source.sha256,proof.house.source.sha256);
  counts.house++;if(who.choice==='yea')counts.houseYes++;
 }
 for(const who of proof.senate.named){
  const result=await fixture(who.lrlId,'senate');
  const q=result.modelInput.observations.filter(o=>o.key==='vote:original-record');
  assert.equal(q.length,1); assert.match(q[0].question??'',/^Senate final passage/);
  assert.equal(q[0].choice,'yea'); assert.equal(q[0].source.sha256,proof.senate.source.sha256);
  assert.match(q[0].scope??'',/Not a new wager authorization/);
  counts.senate++;if(who.projected)counts.senateProjected++;
  if(who.castBy){assert.match(q[0].attribution??'',new RegExp(who.castBy));counts.senateProxy++;}
 }
 assert.deepEqual(counts,{house:54,houseYes:38,senate:67,senateProjected:25,senateProxy:17});
});
test('wrong Senate event, partial/corrupted proof and equal source cutoff cannot attach the old vote',async()=>{
 const p=proof.senate.named[0].lrlId;
 for(const cfg of [{foreign:true},{early:true},{changedBallot:true}]){
  const result=await fixture(p,'senate',cfg);
  assert.equal(result.modelInput.observations.some(row=>row.key==='vote:original-record'),false);
 }
 const h=await fixture(proof.house.named.find(x=>x.lrlId)!.lrlId!,'house',{foreign:true});
 assert.equal(h.modelInput.observations.find(o=>o.key==='vote:original-record')?.scope,undefined);
});

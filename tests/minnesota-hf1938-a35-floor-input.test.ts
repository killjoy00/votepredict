import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import proof from '../src/forecasting/data/minnesota-hf1938-a35-floor-roll.json';

const journal='https://www.house.mn.gov/cco/journals/2023-24/J0427058.htm';
const detail='https://www.house.mn.gov/Votes/Details?SessionKey=300&BillNumber=HF1938';
const eventKey='300:HF1938:2023-04-27:7163:1', after='2026-12-19T03:49:00.000Z';

function preview(lrlId:string,options:{row?:Record<string,unknown>;cutoff?:string;nouuid?:boolean;conflict?:boolean}={}){
 const p=proof.named.find(x=>x.lrlId===lrlId);
 const canonical={id:'stored-a35',kind:'other_legislative_vote',subtype:null,proposalKey:'historical-hf1938',
  question:'CALENDAR FOR THE DAY',excerpt:null,choice:p?.choice,url:journal,sha:proof.canonicalSourceHash,
  fetched:'2026-12-14T00:00:00Z',admitted:'2026-12-15T00:00:00Z',published:null,event_day:'2023-04-27'};
 const other=[{...canonical,id:'other-amendment',question:'Unrelated budget amendment'},
  {...canonical,id:'actual-passage',question:'Passage, as amended',kind:'final_passage'}];
 const row={eventId:proof.canonicalVoteEventId,sourceId:proof.canonicalSourceDocumentId,
  sourceSha:proof.canonicalSourceHash,motion:'CALENDAR FOR THE DAY',eventKey:'legacy:journal-event:HF1938:7163',
  passage:false,kind:'amendment',billId:'historical-hf1938',day:'2023-04-27',page:null,amendment:'old generic string',
  yeas:64,nays:64,url:journal,sourceKind:'house_journal',knownAt:'2026-12-18T00:00:00Z',
  choices:proof.named.map((x,i)=>({id:x===p?canonical.id:'n-'+i,memberId:x===p?'old-house-member':'o-'+i,
    name:x.printedName,choice:x.choice})),...options.row};
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[{
   lrlId,legislatorId:'projected-member',identifier:'SUBJECT',sessionId:'later',sessionSlug:'2027-2028'}]};
  if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:p?[canonical,...other]:[]};
  if(sql.includes('SELECT b.id::text AS "billId",m.id::text AS "memberId"')&&args?.[3]==='HF1938'){
   assert.deepEqual(args,['projected-member',lrlId,'2023-2024','HF1938','house','2023-04-27']);
   return {rows:options.nouuid?[]:[{billId:'historical-hf1938',memberId:'old-house-member',boundAt:'2026-12-17T00:00:00Z'}]};
  }
  if(sql.includes('v.external_key=$2 OR (')&&args?.[1]===eventKey){
   assert.deepEqual(args,['historical-hf1938',eventKey,'2023-2024','2023-04-27','H1938A35','7163',64,64,proof.canonicalVoteEventId]);
   return {rows:options.conflict?[row,row]:[row]};
  }
  return {rows:[]};
 };
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'later-m',billId:'later-b',cutoff:options.cutoff??after});
}
test('the 80 exact existing A35 choice keys reach the actual shared preview without promotion to passage',async()=>{
 const count={yea:0,nay:0};
 for(const person of proof.named.filter(x=>x.lrlId)){
  const {modelInput}=await preview(person.lrlId!);
  const choice=modelInput.observations.filter(o=>o.key==='vote:stored-a35');
  assert.equal(choice.length,1);const [o]=choice;
  assert.equal(o.family,'other_legislative_vote');
  assert.equal(o.choice,person.choice);
  assert.match(o.question??'',/H1938A35.*electronic pull-tab/);
  assert.match(o.scope??'',/Failed on a 64–64 tie/);
  assert.equal(o.source.sha256,proof.canonicalSourceHash);
  assert.equal(modelInput.observations.find(x=>x.key==='vote:actual-passage')?.family,'final_passage');
  assert.equal(modelInput.observations.find(x=>x.key==='vote:other-amendment')?.question,'Unrelated budget amendment');
  o.choice==='yea'?count.yea++:count.nay++;
 }
 assert.deepEqual(count,{yea:34,nay:46});
});
test('the pinned journal alias is exact, and an independently proved native detail row may also bind',async()=>{
 for(const options of [{conflict:true},{nouuid:true},{row:{eventId:'some-other-amendment'}},{row:{sourceId:'some-other-original'}},
   {row:{sourceSha:'f'.repeat(64)}},{row:{motion:'Similar topic but other amendment'}},{cutoff:'2026-12-19T03:42:00.000Z'}]){
  const {modelInput}=await preview('15513',options);
  assert.equal(modelInput.observations.find(x=>x.key==='vote:stored-a35')?.question,'CALENDAR FOR THE DAY');
 }
 const {modelInput}=await preview('15409',{row:{eventKey,page:'7163',url:detail,sourceKind:'house_vote_detail',
  amendment:'H1938A35',sourceSha:'2'.repeat(64)}});
 assert.match(modelInput.observations.find(x=>x.key==='vote:stored-a35')?.question??'',/H1938A35/);
});

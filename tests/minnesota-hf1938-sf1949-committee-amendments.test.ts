import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import receipts from '../src/forecasting/data/minnesota-hf2000-hf5274-committee-rolls.json';

const branches=receipts.filter(r=>['h1938a3','sf1949a110'].includes(r.ref));
const key=(r:(typeof branches)[number],id:string)=>['mn-'+r.chamber+'-official-committee','2023-2024',r.bill,r.day,r.ref,id].join(':');
const early='2026-12-19T03:44:00.000Z', late='2026-12-19T03:55:00.000Z';

async function run(r:(typeof branches)[number],id:string,config:{
 cutoff?:string;canonical?:boolean; conflict?:boolean; wrongName?:boolean;wrongChamber?:boolean; wrongUrl?:boolean;
}={}){
 const who=r.choices.find(x=>x.historicalLrlId===id);
 const canonical={id:'prior-choice',kind:'other_legislative_vote',subtype:null,proposalKey:'parent-'+r.bill,choice:who?.choice,
  question:'Generic old label',excerpt:null,url:r.aliases[1].url,sha:'a'.repeat(64),published:null,
  fetched:'2026-12-17T00:00:00Z',admitted:'2026-12-17T00:00:00Z',event_day:r.day};
 const motion=r.chamber==='senate'?'Senator Dibble offered the A110 Amendment.':'Representative Anderson moved H1938A3.';
 const candidate={parentId:canonical.proposalKey,motion,kind:'amendment',passage:false,
  url:config.wrongUrl?r.aliases[1].url.replace('18516','18517'):r.aliases[1].url,knownAt:'2026-12-17T00:00:00Z',
  choices:r.choices.map((x,i)=>({name:config.wrongName&&x.printedName==='Olson, L.'?'Olson, B.':x.printedName,
   choice:x.choice,memberId:x===who?'historical':'x'+i,id:x===who?canonical.id:'n'+i}))};
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[{
   lrlId:id,legislatorId:'tracked',identifier:'LATER',sessionId:'later',sessionSlug:'2027-2028'}]};
  if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:config.canonical?[canonical]:[]};
  if(sql.includes('AS "historicalMemberId"')&&args?.[0]===r.bill){
   assert.deepEqual(args,[r.bill,r.day,'tracked',id,r.chamber]);
   return {rows:config.wrongChamber?[]:[{parentId:canonical.proposalKey,historicalMemberId:'historical',knownAt:'2026-12-17T00:00:00Z'}]};
  }
  if(sql.includes('lower(split_part(sd.source_url')&&args?.[0]===canonical.proposalKey){
   assert.equal(args?.[5],r.chamber);
   return {rows:config.canonical?config.conflict?[candidate,candidate]:[candidate]:[]};
  }
  return {rows:[]};
 };
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'next',billId:'new',cutoff:config.cutoff??late});
}
test('all 13 A3 and 10 A110 exact historical choices enter the shared preview and are not passage or referral votes',async()=>{
 const totals:Record<string,number>={};
 for(const r of branches)for(const person of r.choices.filter(x=>x.historicalLrlId)){
  const id=person.historicalLrlId!;
  const response=await run(r,id);
  const o=response.modelInput.observations.find(x=>x.key===key(r,id));
  assert.ok(o);
  assert.equal(o.family,'committee_original');
  assert.equal(o.choice,person.choice);
  assert.equal(o.proposalKey,'parent-'+r.bill);
  assert.equal(o.source.sha256,r.minutes.sha256);
  assert.match(o.scope??'',/Not final passage|Not a vote on mobile/);
  totals[r.ref]=(totals[r.ref]??0)+1;
 }
 assert.deepEqual(totals,{h1938a3:13,sf1949a110:10});
});
test('exact committee aliases deduplicate but cannot conflate two Olsons, another Senate hearing, or earlier cutoffs',async()=>{
 const [house,senate]=branches;
 for(const [r,id,flag] of [[house,'15544',{wrongName:true}],[senate,'10142',{wrongUrl:true}]] as const){
  const verified=await run(r,id,{canonical:true});
  assert.equal(verified.modelInput.observations.find(x=>x.key==='vote:prior-choice')?.question,r.question);
  assert.equal(verified.modelInput.observations.filter(x=>x.key===key(r,id)).length,0);
  for(const o of [flag,{conflict:true},{wrongChamber:true},{cutoff:early}]){
   const held=await run(r,id,{canonical:true,...o});
   assert.equal(held.modelInput.observations.find(x=>x.key==='vote:prior-choice')?.question,'Generic old label');
   assert.equal(held.modelInput.observations.filter(x=>x.key===key(r,id)).length,0);
  }
 }
 const excused=await run(house,'10123');
 assert.equal(excused.modelInput.observations.some(x=>x.key===key(house,'10123')),false);
});

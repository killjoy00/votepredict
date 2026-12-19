import assert from 'node:assert/strict';
import test from 'node:test';
import receipts from '../src/forecasting/data/minnesota-hf2000-hf5274-committee-rolls.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const clock='2026-12-19T03:29:00.000Z', after='2026-12-19T03:40:00.000Z';
type Receipt=(typeof receipts)[number];
const eventTexts:Record<string,string>={
 'judiciary-referral':'Refer HF2000 to Judiciary Finance and Civil Law',
 h2000a21:'Adopt H2000A21 to HF2000',
 'substitute-commerce-referral':'Refer HF2000 instead to Commerce Finance and Policy',
 'taxes-referral':'Re-refer HF2000 to Taxes',
 'state-and-local-referral':'Re-refer HF5274 to State and Local Government Finance and Policy',
};
const key=(r:Receipt,id:string)=>['mn-house-official-committee','2023-2024',r.bill,r.day,r.ref,id].join(':');
function preview(id:string,config:{alias?:Receipt; row?:Record<string,unknown>; duplicate?:boolean;
 noBinding?:boolean; cutoff?:string}={}){
 const alias=config.alias;
 const who=alias?.choices.find(c=>c.historicalLrlId===id);
 const canonical={id:'legacy-choice',kind:'other_legislative_vote',subtype:null,proposalKey:alias?.bill+'-id',question:'Legacy generic',
  excerpt:null,choice:who?.choice,url:alias?.minutes.url,sha:'1'.repeat(64),fetched:'2026-12-15T00:00:00Z',
  admitted:'2026-12-18T00:00:00Z',published:null,event_day:alias?.day};
 const candidate={parentId:alias?.bill+'-id',motion:alias&&eventTexts[alias.ref],
  kind:alias?.ref==='h2000a21'?'amendment':'motion',url:alias?.minutes.url,passage:false,knownAt:'2026-12-18T00:00:00Z',
  choices:alias?.choices.map((x,i)=>({id:x===who?canonical.id:String(i),memberId:x===who?'historical-member':'person-'+i,
   name:x.printedName,choice:x.choice})),...config.row};
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[{
   lrlId:id,legislatorId:'projected-person',identifier:'LATER',sessionId:'later',sessionSlug:'2027-2028'}]};
  if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:alias?[canonical]:[]};
  if(sql.includes('AS "historicalMemberId"')){
   assert.equal(args?.[2],'projected-person');assert.equal(args?.[3],id);
   return {rows:config.noBinding?[]:[{parentId:args?.[0]+'-id',historicalMemberId:'historical-member',knownAt:'2026-12-18T00:00:00Z'}]};
  }
  if(sql.includes('lower(split_part(sd.source_url')){
   const hasAlias=alias&&args?.[0]===alias.bill+'-id'&&args?.[1]===alias.day&&
    args?.[2]===alias.choices.filter(x=>x.choice==='yea').length&&args?.[3]===alias.choices.filter(x=>x.choice==='nay').length;
   return {rows:hasAlias?config.duplicate?[candidate,candidate]:[candidate]:[]};
  }
  return {rows:[]};
 };
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'later',cutoff:config.cutoff??after});
}
test('all 47 independently verified choices reach the shared preview without assigning final passage or unrelated policy positions',async()=>{
 let total=0,amendment=0;
 for(const r of receipts.filter(x=>!['h1938a3','sf1949a110'].includes(x.ref)))for(const v of r.choices.filter(v=>v.historicalLrlId)){
  const model=(await preview(v.historicalLrlId!)).modelInput;
  const x=model.observations.filter(e=>e.key===key(r,v.historicalLrlId!));
  assert.equal(x.length,1);
  assert.equal(x[0].family,'committee_original');
  assert.equal(x[0].choice,v.choice);
  assert.equal(x[0].proposalKey,r.bill+'-id');
  assert.equal(x[0].source.sha256,r.minutes.sha256);
  if(r.ref==='h2000a21'){
   assert.match(x[0].question??'',/fantasy contest/);
   assert.match(x[0].scope??'',/Substantive committee amendment/);
   assert.equal(x[0].source.supportingOriginals?.[1].pages.length,37);
   amendment++;
  }else assert.match(x[0].scope??'',/Procedure only/);
  total++;
 }
 assert.deepEqual({total,amendment},{total:47,amendment:8});
});
test('reuses the existing bound choice and never upgrades other roll or repeats an ambiguous one',async()=>{
 const alias=receipts.find(x=>x.ref==='h2000a21')!;
 const exact=await preview('15441',{alias});
 const sorted=exact.modelInput.observations;
 assert.equal(sorted.filter(x=>x.key==='vote:legacy-choice').length,1);
 assert.equal(sorted.find(x=>x.key==='vote:legacy-choice')?.question,alias.question);
 assert.equal(sorted.some(x=>x.key===key(alias,'15441')),false);
 for(const conf of [{duplicate:true},{row:{motion:'Refer HF2000 to Taxes'}},{row:{parentId:'foreign'}},
  {row:{knownAt:after}},{row:{choices:[{name:'Nash',choice:'nay',memberId:'historical-member',id:'legacy-choice'}]}}]){
  const x=await preview('15441',{alias,...conf});
  assert.equal(x.modelInput.observations.find(x=>x.key==='vote:legacy-choice')?.question,'Legacy generic');
  assert.equal(x.modelInput.observations.some(x=>x.key===key(alias,'15441')),false);
 }
});
test('a historical term is mandatory and the same-day excused member has only his two actual referral choices',async()=>{
 const r=await preview('12282');
 assert.deepEqual(r.modelInput.observations.filter(x=>x.key.includes('mn-house-official-committee')).map(x=>x.choice).sort(),['nay','yea']);
 const old=await preview('15441',{cutoff:clock});
 assert.equal(old.modelInput.observations.some(x=>x.key.includes('mn-house-official-committee')),false);
 const noBind=await preview('15441',{noBinding:true});
 assert.equal(noBind.modelInput.observations.some(x=>x.key.includes('mn-house-official-committee')),false);
});

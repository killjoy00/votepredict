import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const yea=['15520','15582','15489','15245','15478','15555'];
const nay=['15473','15455','15286','15480','15559','15487'];
const members=[...yea,...nay].map(x=>'lrl:'+x);
const pdf='https://www.lrl.mn.gov/archive/minutes/senate/2025/finstlocalgov/20250213/finstlocalgov_20250213_Minutes.pdf';
const partial='Senator Xiong requested a roll call vote on the motion that SF 757, as amended, be recommended to pass and re-referred to the';
const baseVote={id:'old-pdf',kind:'other_legislative_vote',subtype:null,proposalKey:null,question:partial,choice:'nay',
 url:pdf,sha:'f358a8d0bd6b536fc9e649a2fd2745d98bae53bf89dc1a8a0ce486bc7c02e0a1',excerpt:null,
 fetched:'2026-10-23T10:00:00Z',admitted:'2026-10-23T10:05:00Z',published:null,event_day:'2025-02-13'};
const cutoff='2026-12-19T02:56:46.000Z';
const verified='2026-12-19T02:56:45.000Z';
function run(lrlId:string,options:{votes?:unknown[];cutoff?:string;roster?:string[];ambiguous?:boolean}={}){
 const query=async(q:string,args:unknown[])=>{
  if(q.includes('SELECT l.id::text AS "legislatorId"'))return {rows:[{lrlId,legislatorId:'L',identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'}]};
  if(q.includes('FROM member_votes mv JOIN memberships'))return {rows:options.votes??[]};
  if(q.includes("b.identifier='SF757'")&&q.includes('m.members')){
   assert.deepEqual(args,['2025-02-13','L','lrl:'+lrlId,members]);
   assert.ok(q.includes('mem.starts_on<=$1::date'));
   const p={billId:'sf757-original',billKnownAt:'2026-09-10T16:30:00Z',target:1,members:options.roster??members,membershipKnownAt:'2026-09-10T16:30:00Z'};
   return {rows:options.ambiguous?[p,p]:[p]};
  }
  return {rows:[]};
 };
 return previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'not-the-same-bill',cutoff:options.cutoff??cutoff});
}
const roll=(res:Awaited<ReturnType<typeof run>>)=>res.modelInput.observations.filter(x=>x.key.startsWith('mn-senate-official-committee:2025-2026:SF757:'));
test('non-serving retained input emits exactly 6–6 with stable identities and original motion, never passage',async()=>{
 for(const id of [...yea,...nay]){
  const result=roll(await run(id));
  assert.equal(result.length,1);
  const [o]=result;
  assert.equal(o.choice,yea.includes(id)?'yea':'nay');
  assert.equal(o.proposalKey,'sf757-original');
  assert.equal(o.family,'other_legislative_vote');
  assert.equal(o.usableAfter,verified);
  assert.equal(o.source.url,pdf);
  assert.match(o.scope??'',/Neither a chamber passage vote/);
 }
});
test('known full and wrapping aliases emit one exact roll; adjacent A13 or SF978 observations are untouched',async()=>{
 const full={...baseVote,id:'old-html',proposalKey:'sf757-original',question:partial+' Judiciary and Public Safety',
  url:'https://www.senate.mn/schedule/hearing_minutes.html?always_show_minutes=Y&hearing_id=19000&ls=94&type=minutes',
  sha:'b69897d78e0a0f384daec3c8b79a7f2150499d0881756a8f9d9d832e544ffc7a'};
 const near={...baseVote,id:'not-this-roll',proposalKey:'sf978-original',question:'SF978 laid over'};
 const r=await run('15473',{votes:[baseVote,full,near]});
 assert.equal(roll(r).length,1);
 assert.ok(r.modelInput.observations.some(x=>x.key==='vote:not-this-roll'));
 assert.ok(!r.modelInput.observations.some(x=>x.key==='vote:old-pdf'||x.key==='vote:old-html'));
});
test('exact cutoff, unknown term, conflicting alias and parent ambiguity cannot create an official vote',async()=>{
 for(const options of [{cutoff:verified},{roster:members.slice(1)},{ambiguous:true},{votes:[{...baseVote,choice:'yea'}]},
  {votes:[{...baseVote,proposalKey:'wrong-bill'}]},{votes:[{...baseVote,sha:'c'.repeat(64)}]}]){
  assert.deepEqual(roll(await run('15473',options)),[]);
 }
});

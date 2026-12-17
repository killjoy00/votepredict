import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-sf2219-journal-input-20261217.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const lrlId='15545',historical='sf2219-historical',epoch='2026-11-01T00:00:00Z';
const after=new Date(Date.parse(proof.verifiedBy)+1).toISOString();
const votes=proof.events.map((e,i)=>({
  id:e.ref,kind:i?'other_legislative_vote':'final_passage',subtype:null,proposalKey:historical,question:e.priorQuestion,
  excerpt:null,choice:i?'nay':'yea',url:proof.legacyUrl,sha:proof.legacySha256,
  fetched:epoch,admitted:epoch,published:null,event_day:proof.occurredOn,
}));
function hit(i:number){
  const e=proof.events[i],total=e.yea+e.nay;
  return {eventId:e.eventId,billId:historical,named:total,bound:total,distinctLrl:total,hash:e.stableBallotSha256,
    targetCount:1,targetLrl:'lrl:'+lrlId,choice:votes[i].choice,voteId:votes[i].id,choiceKnownAt:epoch};
}
async function run(options:{cutoff?:string;tampered?:Partial<ReturnType<typeof hit>>;duplicate?:boolean}={}){
  let checks=0;
  const query=async(sql:string,args?:unknown[])=>{
    if(sql.includes('SELECT l.id::text AS "legislatorId"'))
      return {rows:[{legislatorId:'L',lrlId,identifier:'HF998',sessionId:'s',sessionSlug:'2027-2028'}]};
    if(sql.includes('FROM member_votes mv JOIN memberships old')) return {rows:options.duplicate?[...votes,votes[0]]:votes};
    if(sql.includes('WHERE ve.id=$1::uuid AND ve.occurred_on=$4::date')){
      const i=proof.events.findIndex(e=>e.eventId===args?.[0]);
      assert.ok(i>=0);
      assert.equal(args?.[1],'SF2219');
      assert.equal(args?.[2],'2023-2024');
      assert.equal(args?.[4],proof.events[i].voteKind);
      checks++;
      return {rows:[{...hit(i),...options.tampered}]};
    }
    return {rows:[]};
  };
  const preview=await previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'new-bill',cutoff:options.cutoff??after});
  return {preview,checks};
}
test('two SF2219 ballots receive original proof through the shared input without new keys',async()=>{
  const {preview,checks}=await run();
  assert.equal(checks,2);
  const result=preview.modelInput.observations.filter(r=>r.proposalKey===historical);
  assert.equal(result.length,2);
  assert.deepEqual(result.map(r=>r.key),['vote:V11','vote:V12']);
  assert.deepEqual(result.map(r=>r.family),['final_passage','other_legislative_vote']);
  assert.deepEqual(result.map(r=>r.choice),['yea','nay']);
  assert.deepEqual(result.map(r=>r.source.pages),[[3,4],[3]]);
  assert.ok(result.every(r=>r.proposalKey===historical&&r.source.sha256===proof.source.sha256));
  assert.match(result[1].scope??'',/Procedural vote only/);
});
test('same cutoff, wrong membership, altered ballot, duplicate and later knowledge fail closed',async()=>{
  assert.equal((await run({cutoff:proof.verifiedBy})).checks,0);
  for(const options of [{cutoff:proof.verifiedBy},{tampered:{targetLrl:'lrl:99999'}},{tampered:{hash:'different'}},
    {tampered:{voteId:'unknown'}},{tampered:{eventId:'other'}},{tampered:{choiceKnownAt:'2099-01-01T00:00:00Z'}}]){
    assert.deepEqual((await run(options)).preview.modelInput.observations.filter(r=>r.proposalKey===historical),[]);
  }
  assert.deepEqual((await run({duplicate:true})).preview.modelInput.observations.filter(r=>r.proposalKey===historical).map(r=>r.key),['vote:V12']);
});

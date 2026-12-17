import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-hf100-final-passage-original-20261216.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const scoped={legislatorId:'L',lrlId:'15485',identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
const exact={eventId:'official-event',billId:'historical-HF100',named:67,bound:67,distinctLrl:67,hash:proof.lrlBallotSha256,
  targetCount:1,targetLrl:'lrl:15485',choice:'nay',choiceKnownAt:'2025-05-01T00:00:00Z'};
const later=new Date(Date.parse(proof.verifiedBy)+60_000).toISOString();
const request={membershipId:'m-later',billId:'future-bill',cutoff:later};
function preview(hits:unknown[],cutoff=later){
  const query=async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[scoped]:
    q.includes('AS "distinctLrl"')?hits:[]});
  return previewRetainedMinnesotaInput({query} as never,{...request,cutoff});
}
test('exact original HF100 final passage reaches later input with historical bill and no inferred version',async()=>{
  const r=await preview([exact]);
  const [p]=r.modelInput.observations;
  assert.equal(r.modelInput.observations.length,1);
  assert.equal(p.family,'final_passage');
  assert.equal(p.choice,'nay');
  assert.equal(p.proposalKey,'historical-HF100');
  assert.deepEqual(p.source.pages,[290,291]);
  assert.match(p.scope??'',/Exact as-voted text is not established/);
  assert.deepEqual((await preview([exact],proof.verifiedBy)).modelInput.observations,[]);
});
test('partial, competing or altered exact rolls never leak a choice',async()=>{
  for(const hits of [[{...exact,bound:66}],[{...exact,hash:'different'}],[exact,exact],[{...exact,targetLrl:'lrl:99999'}]]){
    const r=await preview(hits);
    assert.deepEqual(r.modelInput.observations,[]);
    assert.ok(r.audit.some(a=>a.family==='final_passage'));
  }
  assert.deepEqual((await preview([])).modelInput.observations,[]);
});

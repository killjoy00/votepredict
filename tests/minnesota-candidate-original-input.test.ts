import assert from 'node:assert/strict';
import test from 'node:test';
import {previewProjectedMinnesotaCandidateInput as preview} from '../src/forecasting/minnesota-candidate-original-input';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const cutoff='2026-12-16T23:10:00.000Z';
const args={lrlId:'15700',subjectKey:'sports-betting',cutoff};
test('Gulley enters as exactly one first-person answer, never a vote or bill match',async()=>{
  const {modelJson}=await preview(args);
  const result=JSON.parse(modelJson);
  assert.equal(result.membershipId,'mn-projected:lrl:15700');
  assert.equal(result.observations.length,1);
  const [answer]=result.observations;
  assert.equal(answer.family,'attributed_statement');
  assert.equal(answer.lrlId,'15700');
  assert.equal(answer.proposalKey,null);
  assert.equal(answer.choice,null);
  assert.match(answer.excerpt,/Only at the existing tribal casinos/);
  assert.match(answer.excerpt,/restrictions on prediction markets/);
  assert.equal(answer.source.supportingOriginals.length,1);
});
test('historical bytes hide later evidence; unverified Seifert stays only in audit',async()=>{
  const earlier=await preview({...args,cutoff:'2026-09-24T00:00:00.000Z'});
  const at=await preview({...args,cutoff:'2026-12-16T23:09:11.000Z'});
  const hold=await preview({...args,lrlId:'15688'});
  for(const r of [earlier,at,hold]){
    assert.deepEqual(JSON.parse(r.modelJson).observations,[]);
    assert.doesNotMatch(r.modelJson,/tribal casinos|Seifert|Vimeo|1181611136|public_timing_unproved/);
    assert.equal(r.audit.length,1);
  }
});
test('the retained canonical-compatible boundary includes the same verified answer by stable LRL',async()=>{
  const member={legislatorId:'L',lrlId:'15700',identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
  const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[member]:[]})};
  const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff});
  assert.deepEqual(JSON.parse(retained.modelJson).observations,JSON.parse((await preview(args)).modelJson).observations);
});

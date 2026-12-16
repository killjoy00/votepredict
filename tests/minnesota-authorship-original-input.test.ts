import assert from 'node:assert/strict';
import test from 'node:test';
import {previewProjectedMinnesotaAuthorshipInput as preview} from '../src/forecasting/minnesota-authorship-original-input';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const cutoff='2026-12-17T00:00:00Z';
test('HF2000 original and HF5274 later add stay exact across projected target and cutoff',async()=>{
  const current={lrlId:'15523',subjectKey:'new-bill',cutoff};
  const result=JSON.parse((await preview(current)).modelJson);
  assert.equal(result.observations.length,2);
  const intro=result.observations.find((x:{key:string})=>x.key.includes('HF2000'));
  const added=result.observations.find((x:{key:string})=>x.key.includes('HF5274'));
  assert.match(intro.scope,/introduced text only/);
  assert.equal(intro.source.pages[0],32);
  assert.match(added.scope,/bill only/);
  assert.equal(added.choice,null);
  assert.equal(added.source.pages[0],538);
  assert.deepEqual(JSON.parse((await preview({...current,cutoff:'2024-06-01T00:00:00Z'})).modelJson).observations,[]);
});

test('Davids addition and removal are distinct in the retained model input; ambiguous identity is held',async()=>{
  const member={legislatorId:'L',lrlId:'10123',identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
  const req={membershipId:'m',billId:'new-bill',cutoff};
  const bind={billId:'historical-HF5274',identityKnownAt:'2024-01-01T00:00:00Z'};
  const run=(matches:typeof bind[])=>previewRetainedMinnesotaInput({query:async(q:string)=>({rows:
    q.includes('SELECT l.id::text AS "legislatorId"')?[member]:q.includes('SELECT DISTINCT b.id::text')?matches:[]})} as never,req);
  const accepted=JSON.parse((await run([bind])).modelJson).observations;
  assert.equal(accepted.length,2);
  assert.ok(accepted.every((r:{proposalKey:string;choice:null})=>r.proposalKey===bind.billId&&r.choice===null));
  assert.ok(accepted.some((r:{key:string})=>r.key.includes(':removed:')));
  const held=await run([bind,bind]);
  assert.equal(held.modelInput.observations.length,0);
  assert.equal(held.audit.filter(r=>r.family==='bill_authorship'&&r.reason==='identity_or_question_unproved').length,2);
});

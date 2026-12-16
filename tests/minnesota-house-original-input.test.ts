import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import corpus from '../data/evidence/mn-house-committee-amendment-context-v1.json';
import receipt from '../data/evidence/mn-house-committee-input-attachment-20261216.json';
import {readMinnesotaHouseOriginalInput as read} from '../src/forecasting/minnesota-house-original-input';
import {prepareMinnesotaForecastInput as prepare} from '../src/forecasting/minnesota-input-preview';

const db={query:async(_q:string,p:unknown[])=>({rows:[{billId:p[0],identityKnownAt:'2026-03-01T00:00:00Z',possibleDuplicate:false}]})};
const request={membershipId:'fixture',billId:'other-session-bill',cutoff:'2026-12-18T00:00:00Z'};
test('all 133 original House choices traverse the model serializer as exact scoped questions',async()=>{
  const bytes=readFileSync('data/evidence/mn-house-committee-amendment-context-v1.json');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),receipt.manifestSha256);
  let binary=0,holds=0;
  for(const m of corpus.memberTable){
    const rows=await read(db as never,{lrlId:m.lrlId,legislatorId:'person-'+m.lrlId});
    const out=await prepare(request,async()=>rows);
    binary+=out.modelInput.observations.length;
    holds+=out.audit.length;
    assert.ok(out.modelInput.observations.every(x=>x.lrlId===m.lrlId&&x.family==='committee_original'&&
      /^HF/.test(x.proposalKey??'')&&x.source.url.endsWith('#page=1')&&x.usableAfter===receipt.verifiedBy));
  }
  assert.equal(binary,133);
  assert.equal(holds,1);
});
test('cutoff, possible duplicate and ambiguous identity cannot make a choice visible',async()=>{
  const input={lrlId:'15504',legislatorId:'stable'};
  const older={...request,cutoff:'2026-12-15T22:00:00Z'};
  assert.equal((await prepare(older,()=>read(db as never,input))).modelJson,(await prepare(older,async()=>[])).modelJson);
  for(const outcome of [[],[{billId:'b',identityKnownAt:'2026-05-01T00:00:00Z',possibleDuplicate:true}]]){
    const result=await prepare(request,()=>read({query:async()=>({rows:outcome})} as never,input));
    assert.equal(result.modelInput.observations.length,0);
    assert.ok(result.audit.length>0);
  }
});
test('Kim Hicks disagreement is held without a binary or other choice',async()=>{
  const conflict=corpus.questions.flatMap(q=>q.ballot.filter(b=>b.choice==='unresolved_nonbinary'))[0];
  const exact=await read(db as never,{lrlId:conflict.lrlId,legislatorId:'stable'});
  assert.equal(exact.find(x=>x.hold==='source_conflict')?.choice,null);
});

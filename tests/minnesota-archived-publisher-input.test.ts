import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {previewProjectedMinnesotaCandidateInput as preview} from '../src/forecasting/minnesota-candidate-original-input';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const after='2026-12-19T00:00:00.000Z';
const retained=(lrlId:string,cutoff:string)=>{
  const member={legislatorId:'L',lrlId,identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
  const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[member]:[]})};
  return previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff});
};
const rows = (id:string,cutoff:string)=>preview({lrlId:id,subjectKey:'unrelated-bill',cutoff});

test('archive receipt is the previously independently audited whole source ledger',()=>{
  const receipt=readFileSync(new URL('../data/evaluation/senate-three-original-publisher-direct-speech-20-excerpts-v1.json',import.meta.url));
  assert.equal(createHash('sha256').update(receipt).digest('hex'),'658ea65701172460f4bed226c74b345c5202f55e0f7e5f187238f823d987ce5a');
});
test('both input entry points emit exactly enough source context without a target stance or vote',async()=>{
  for(const [id,at,kind,digest] of [
    ['15649','2025-01-14T12:21:40.000Z','candidate_interview','935b088d406df6187344866577438396e7e72f5eda8cbc1cba261fb1a806d2d9'],
    ['15583','2022-11-22T13:05:31.000Z','senator_elect_interview','5f6c47da839b14d409d77ecfd93ea7753107745e966c12cf9f1e48e6b178550e']
  ]){
    const p=(await rows(id,after)).modelInput.observations;
    assert.equal(p.length,7);
    assert.deepEqual(p,(await retained(id,after)).modelInput.observations.filter(r=>r.publisherCapture));
    for(const r of p){
      assert.equal(r.family,'attributed_statement');
      assert.equal(r.lrlId,id);
      assert.equal(r.choice,null);
      assert.equal(r.proposalKey,null);
      assert.equal(r.publisherCapture?.capturedAt,at);
      assert.equal(r.publisherCapture?.setting,kind);
      assert.equal(r.source.sha256,digest);
      assert.equal(r.websiteCapture,undefined);
    }
    assert.deepEqual((await rows(id,at)).modelInput.observations,[]);
    assert.equal((await rows(id,new Date(Date.parse(at)+1).toISOString())).modelInput.observations.length,7);
  }
});
test('Pha is not backdated past the general election or transferred to another member',async()=>{
  assert.deepEqual((await rows('15583','2022-11-09T00:00:00.000Z')).modelInput.observations,[]);
  const other=await rows('15700',after);
  assert.equal(other.modelInput.observations.length,1);
  assert.doesNotMatch(other.modelJson,/publisher-archive|Susan Pha|Doron Clark/);
});

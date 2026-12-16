import assert from 'node:assert/strict';
import test from 'node:test';
import { readMinnesotaProjectedResearchContext as read } from '../src/evidence/forecast-evidence-access';

const cutoff='2026-12-16T00:00:00Z';
test('conservative input access keeps Blaine policy votes and individual permit context separate',()=>{
  const result=read({lrlId:'15691',cutoff});
  assert.equal(result.status,'context_available');
  assert.equal(result.servingEligible,false);
  assert.equal(result.historicalEvaluationEligible,false);
  assert.equal(result.presentPosition,'unknown');
  assert.equal(result.records.filter(r=>r.category==='substantive_local_vote').length,2);
  assert.equal(result.records.filter(r=>r.category==='individual_permit_context').length,2);
  assert.equal(new Set(result.records.map(r=>r.key)).size,4);
  for (const r of result.records) {
    assert.equal(r.historicalPublicBy,null);
    assert.equal(r.originalRetentionVerified,true);
    assert.ok(r.sources.every(s=>s.sha256?.length===64 && s.receiptSha256?.length===64 && s.bytes && s.pages?.length));
  }
});
test('Hastings yields one exact council question, not extra votes for topic cells or first reading',()=>{
  const out=read({lrlId:'15680',cutoff});
  assert.equal(out.records.length,1);
  const [r]=out.records;
  assert.equal(r.key,'local:MN:Hastings:2024-02-05:2024-03:option-A');
  assert.equal(r.recordedChoice,'yea');
  assert.equal(r.topics.length,2);
  assert.match(r.attribution,/not seconding alone/);
  assert.equal(r.originalRetentionVerified,false);
  assert.equal(r.historicalPublicBy,null);
});
test('the Seifert review is attributed context, not a transcript, vote or feature',()=>{
  const [r]=read({lrlId:'15688',cutoff}).records;
  assert.equal(r.category,'owner_reviewed_report');
  assert.equal(r.recordedChoice,null);
  assert.equal(r.originalRetentionVerified,false);
  assert.equal(r.historicalPublicBy,null);
  assert.deepEqual(r.topics,['charitable']);
});
test('verified-by cutoffs are conservative; invalid or missing identities do not guess',()=>{
  for(const id of ['15688','15691']) {
    assert.equal(read({lrlId:id,cutoff:'2026-12-15T23:59:59Z'}).status,'no_context_in_bounded_slice');
  }
  assert.equal(read({lrlId:'15680',cutoff:'2026-12-14T23:59:59Z'}).records.length,0);
  const missing=read({lrlId:'999999999',cutoff});
  assert.equal(missing.status,'person_not_in_pinned_roster');
  assert.equal(missing.missingMeans,'unknown');
  assert.deepEqual(missing.records,[]);
  assert.throws(()=>read({lrlId:'Ford',cutoff}),/LRL ID/);
  assert.throws(()=>read({lrlId:'15691',cutoff:'2026-02-30T10:00:00Z'}),/UTC cutoff/);
  assert.throws(()=>read({lrlId:'15691',cutoff:'2026-12-16'}),/UTC cutoff/);
});

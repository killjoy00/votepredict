import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANONICAL_MN_EVIDENCE_SQL,
  CANONICAL_MN_VOTES_SQL,
  UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
  extractLrlId,
  readVerifiedMinnesotaGamblingReceipts,
  readVerifiedMinnesotaReceiptBridge,
  summarizeUnifiedMinnesotaEvidence,
  toCoverageDigest,
} from '../src/evidence/minnesota-unified-evidence.js';
import { buildQuickEvidenceMemberShadow } from '../src/forecasting/quick-evidence-shadow.js';

test('extractLrlId parses strict lrl:<digits> keys and rejects foreign or malformed keys', () => {
  assert.equal(extractLrlId('lrl:15486'), '15486');
  assert.equal(extractLrlId(' lrl:15507 '), '15507');
  assert.equal(extractLrlId('tx-lrl:1234'), null);
  assert.equal(extractLrlId('lrl:0'), null);
  assert.equal(extractLrlId(null), null);
});

test('readVerifiedMinnesotaReceiptBridge bridges verified floor, committee, authorship, and finance receipts with strict as-of cutoff', () => {
  // LRL 15507 (Rep. Zack Stephenson) appears in HF2000 committee roll (2023-02-27)
  const all = readVerifiedMinnesotaReceiptBridge('15507');
  assert.ok(all.length > 0);
  assert.ok(all.some((r) => r.family === 'committee_vote' && r.billIdentifier === 'HF2000'));

  // Cutoff before 2023-02-27 must exclude the 2023-02-27 committee roll
  const before = readVerifiedMinnesotaReceiptBridge('15507', { asOf: '2023-02-27T00:00:00Z' });
  assert.equal(before.some((r) => r.billIdentifier === 'HF2000' && r.family === 'committee_vote'), false);

  // Cutoff after 2023-02-27 includes it
  const after = readVerifiedMinnesotaReceiptBridge('15507', { asOf: '2023-03-01T00:00:00Z' });
  assert.ok(after.some((r) => r.billIdentifier === 'HF2000' && r.family === 'committee_vote'));

  // LRL 15486 (Sen. Matt Klein) has verified Senate gambling authorship + floor rolls
  const klein = readVerifiedMinnesotaReceiptBridge('15486');
  assert.ok(klein.some((r) => r.family === 'authorship'));
  assert.ok(klein.some((r) => r.family === 'floor_vote'));
});

test('readVerifiedMinnesotaGamblingReceipts exposes non-empty UI presentation inventory', () => {
  const summary = readVerifiedMinnesotaGamblingReceipts({ limit: 20 });
  assert.equal(summary.contractVersion, UNIFIED_MN_EVIDENCE_CONTRACT_VERSION);
  assert.ok(summary.floorRollCount >= 4);
  assert.ok(summary.committeeRollCount >= 7);
  assert.ok(summary.authoredBillCount >= 40);
  assert.ok(summary.coveredLegislatorCount >= 50);
  assert.ok(summary.rolls.length > 0);
});

test('summarizeUnifiedMinnesotaEvidence deduplicates deterministically and attaches cleanly to Quick Evidence shadow without changing probability', () => {
  const records = readVerifiedMinnesotaReceiptBridge('15507', { asOf: '2026-12-31T00:00:00Z' });
  const summaryA = summarizeUnifiedMinnesotaEvidence([...records, ...records], 5);
  const summaryB = summarizeUnifiedMinnesotaEvidence(records, 5);
  assert.equal(summaryA.total, summaryB.total);
  assert.equal(summaryA.coverageDigestSha256, summaryB.coverageDigestSha256);
  assert.ok(summaryA.recentRecords.length <= 5);

  const digest = toCoverageDigest(summaryA);
  const withoutUnified = buildQuickEvidenceMemberShadow({
    baseProbability: 0.62,
    capturedAt: '2026-12-31T00:00:00Z',
  });
  const withUnified = buildQuickEvidenceMemberShadow({
    baseProbability: 0.62,
    unifiedEvidence: digest,
    capturedAt: '2026-12-31T00:00:00Z',
  });

  assert.equal(withoutUnified.unifiedEvidence, undefined);
  assert.deepEqual(withUnified.unifiedEvidence, digest);
  assert.equal(withUnified.baseProbability, withoutUnified.baseProbability);
  assert.equal(withUnified.candidateProbability, withoutUnified.candidateProbability);
});

test('canonical Minnesota SQL queries enforce us-mn jurisdiction scoping and as-of safety', () => {
  assert.match(CANONICAL_MN_EVIDENCE_SQL, /j\.slug = 'us-mn'/);
  assert.match(CANONICAL_MN_EVIDENCE_SQL, /relation_kind = 'supersedes'/);
  assert.match(CANONICAL_MN_VOTES_SQL, /j\.slug = 'us-mn'/);
  assert.match(CANONICAL_MN_VOTES_SQL, /ve\.occurred_on < \$2::timestamptz::date/);
});

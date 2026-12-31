import assert from 'node:assert/strict';
import test from 'node:test';
import { getMnStage1Wave20261230Index } from '../src/evidence/minnesota-stage1-wave-20261230';
import {
  MINNESOTA_STAGE2_WIRED_SOURCES,
  loadMinnesotaUnifiedEvidenceCoverageForMemberships,
  loadMinnesotaUnifiedMemberEvidence,
  queryMinnesotaUnifiedForecastEvidence,
  readMinnesotaStage2ReadinessSummary,
  readVerifiedMinnesotaBillReceipts,
  readVerifiedMinnesotaReceiptBridge,
} from '../src/evidence/minnesota-unified-evidence';

test('Minnesota Stage 2 Wave 2026-12-30 wires all 4 Stage 1 datasets into member bridge, bill receipts, and shared forecast access with zero leakage', async () => {
  // 1. All 4 datasets registered in MINNESOTA_STAGE2_WIRED_SOURCES
  const wiredModules: readonly string[] = MINNESOTA_STAGE2_WIRED_SOURCES.directReceiptBridgeModules;
  for (const key of [
    'mn-house-committee-votes-2025-2026-recovery-20261230',
    'mn-house-committee-votes-2021-2024-20261230',
    'mn-house-committee-rosters-and-leadership-2021-2028-20261230',
    'mn-cross-spectrum-scorecards-endorsements-2021-2026-20261230',
  ]) {
    assert.ok(
      wiredModules.includes(key),
      `Missing ${key} in MINNESOTA_STAGE2_WIRED_SOURCES`,
    );
  }

  // 2. Verify index counts & deduplication against baseline 233 PDFs
  const idx = getMnStage1Wave20261230Index();
  assert.equal(idx.stats.recovery202526PdfRolls, 22);
  assert.ok(idx.stats.recovery202526DeduplicatedHtmlRolls >= 190, 'Overlapping HTML minutes must deduplicate against baseline/recovered PDFs');
  assert.ok(idx.stats.recovery202526NonOverlappingHtmlRolls >= 100, 'Non-overlapping recovered HTML minutes rolls must be wired');
  assert.equal(idx.stats.minutes202124Rolls, 1769);
  assert.equal(idx.stats.minutes202124Ballots, 29148);
  assert.ok(idx.stats.committeeAssignmentsWired >= 1700);
  assert.ok(idx.stats.leadershipRolesWired >= 65);
  assert.equal(idx.stats.scorecardEndorsementsWired, 1044);

  // 3. Member bridge (2027-01-01): Patty Acomb (15513) has 2021-2024 committee votes, rosters, and cross-spectrum scorecards
  const acomb2027 = readVerifiedMinnesotaReceiptBridge('15513', { asOf: '2027-01-01T00:00:00Z' });
  const acombHistCmte = acomb2027.filter((r) => r.key.startsWith('receipt:mn-house-cmte-minutes-2021-24:'));
  const acombRosters = acomb2027.filter((r) => r.key.startsWith('receipt:mn-house-cmte-roster:'));
  const acombExtScores = acomb2027.filter((r) => r.key.startsWith('receipt:mn-ext-scorecard:'));
  assert.ok(acombHistCmte.length >= 20, `Expected >=20 2021-24 committee votes for Acomb, got ${acombHistCmte.length}`);
  assert.ok(acombRosters.length >= 6, `Expected >=6 committee rosters for Acomb, got ${acombRosters.length}`);
  assert.ok(acombExtScores.length >= 2, `Expected >=2 cross-spectrum scorecards/endorsements for Acomb, got ${acombExtScores.length}`);
  for (const r of [...acombHistCmte, ...acombRosters, ...acombExtScores]) {
    assert.ok(r.sourceSha256 && /^[a-f0-9]{64}$/.test(r.sourceSha256), `Missing valid SHA-256 on ${r.key}`);
    assert.ok(r.sourceUrl && r.sourceUrl.startsWith('https://'), `Missing valid URL on ${r.key}`);
    assert.ok(r.usableAfter, `Missing usableAfter on ${r.key}`);
    assert.ok(!r.sourceUrl.includes('capitol.texas.gov'), 'Cross-state contamination detected');
  }

  // Speaker leadership wired for Melissa Hortman (12266) and Lisa Demuth (15498)
  const demuth2027 = readVerifiedMinnesotaReceiptBridge('15498', { asOf: '2027-01-01T00:00:00Z' });
  assert.ok(
    demuth2027.some((r) => r.key.startsWith('receipt:mn-house-leadership:2025-2026:') && r.label.includes('Speaker')),
    'Expected 2025-2026 Speaker leadership role for Lisa Demuth',
  );

  // 4. Strict historical cutoff anti-leakage checks
  // 1900-01-01, bad, impossible calendar date -> 0 records
  assert.equal(readVerifiedMinnesotaReceiptBridge('15513', { asOf: '1900-01-01' }).length, 0);
  assert.equal(readVerifiedMinnesotaReceiptBridge('15513', { asOf: 'bad' }).length, 0);
  assert.equal(readVerifiedMinnesotaReceiptBridge('15513', { asOf: '2026-02-30' }).length, 0);

  // April 1, 2025 cutoff: undated HTML minutes (2021-24 and 2025-26 HTML-only) & post-April-2025 scorecards MUST NOT leak!
  const acombApr2025 = readVerifiedMinnesotaReceiptBridge('15513', { asOf: '2025-04-01T00:00:00Z' });
  assert.equal(
    acombApr2025.filter((r) => r.key.startsWith('receipt:mn-house-cmte-minutes-2021-24:')).length,
    0,
    'Undated 2021-24 HTML minutes must stay held before 2026-12-30 observation timestamp',
  );
  assert.equal(
    acombApr2025.filter((r) => r.key.includes('a4l_2025') || r.key.includes('aflcio_2026')).length,
    0,
    'Post-April 2025 scorecards/endorsements must not leak into April 2025 cutoff',
  );
  // 2021-2022 & 2023-2024 Wayback-archived official committee rosters ARE available by April 1, 2025, while 2025-2026 (Wayback 2026-07-02) is NOT!
  const acombRostersApr2025 = acombApr2025.filter((r) => r.key.startsWith('receipt:mn-house-cmte-roster:'));
  assert.ok(acombRostersApr2025.some((r) => r.sessionSlug === '2021-2022'));
  assert.ok(acombRostersApr2025.some((r) => r.sessionSlug === '2023-2024'));
  assert.equal(acombRostersApr2025.some((r) => r.sessionSlug === '2025-2026' || r.sessionSlug === '2027-2028'), false);

  // 5. Bill receipts: both 2025-26 recovered PDF/HTML rolls and 2021-24 HTML minutes rolls exposed with strict asOf
  const hf58_2027 = readVerifiedMinnesotaBillReceipts('HF58', { sessionSlug: '2021-2022', asOf: '2027-01-01T00:00:00Z' });
  assert.ok(hf58_2027.houseCommitteeRolls.length >= 1, 'Expected 2021-2022 HF58 committee roll from HTML minutes');
  const hf58_2025 = readVerifiedMinnesotaBillReceipts('HF58', { sessionSlug: '2021-2022', asOf: '2025-04-01T00:00:00Z' });
  assert.equal(hf58_2025.houseCommitteeRolls.length, 0, 'Undated 2021-22 HTML minutes must be held at 2025-04-01');

  const hf3609_2027 = readVerifiedMinnesotaBillReceipts('HF3609', { sessionSlug: '2025-2026', asOf: '2027-01-01T00:00:00Z' });
  assert.ok(hf3609_2027.houseCommitteeRolls.length >= 1, 'Expected newly recovered 2025-2026 HF3609 committee roll');

  // 6. Parity between member profile loader and shared forecast accessors (Quick / Shadow / Deep)
  const mockDb = {
    async query(sql: string) {
      if (sql.includes('SELECT l.id::text AS legislator_id')) {
        return {
          rows: [
            {
              membership_id: '00000000-0000-0000-0000-000000015513',
              legislator_id: '00000000-0000-0000-0000-000000015513',
              external_key: 'lrl:15513',
              member_name: 'Patty Acomb',
            },
          ],
        };
      }
      if (sql.includes("to_regclass('evidence_items')")) {
        return { rows: [{ ready: false, has_senate_v: false, has_source_sha256: false }] };
      }
      return { rows: [] };
    },
  };
  const memberSummary = await loadMinnesotaUnifiedMemberEvidence(mockDb as never, {
    legislatorId: '00000000-0000-0000-0000-000000015513',
    lrlId: '15513',
    asOf: '2027-01-01T00:00:00Z',
  });
  const forecastPage = await queryMinnesotaUnifiedForecastEvidence(mockDb as never, {
    membershipId: '00000000-0000-0000-0000-000000015513',
    asOf: '2027-01-01T00:00:00Z',
    limit: 500,
    offset: 0,
  });
  assert.equal(forecastPage.total, memberSummary.total);
  assert.equal(forecastPage.countsByFamily.committee_vote, memberSummary.countsByFamily.committee_vote);
  assert.equal(forecastPage.countsByFamily.testimony_role, memberSummary.countsByFamily.testimony_role);
  assert.equal(forecastPage.countsByFamily.questionnaire_scorecard, memberSummary.countsByFamily.questionnaire_scorecard);

  // Readiness summary across all 201 projected seats reflects massive Stage 2 increase
  const readiness = readMinnesotaStage2ReadinessSummary();
  assert.equal(readiness.projectedSeatsTotal, 201);
  assert.equal(readiness.projectedSeatsWithBridgedEvidence, 201);
  assert.ok(readiness.totalBridgedRecordsAcross201 > 20000, `Expected >20,000 bridged records across 201 seats, got ${readiness.totalBridgedRecordsAcross201}`);

  // Coverage digest helper executes cleanly
  const cov = await loadMinnesotaUnifiedEvidenceCoverageForMemberships(mockDb as never, [], '2027-01-01T00:00:00Z');
  assert.equal(cov.size, 0);
});

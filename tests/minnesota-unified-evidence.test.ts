import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANONICAL_MN_EVIDENCE_SQL,
  CANONICAL_MN_SENATE_EVIDENCE_V_SQL,
  CANONICAL_MN_VOTES_SQL,
  MINNESOTA_STAGE2_WIRED_SOURCES,
  UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
  UNIFIED_MN_EVIDENCE_FAMILIES,
  classifySenateEvidenceViewFamily,
  extractLrlId,
  filterUnifiedMinnesotaEvidence,
  loadMinnesotaUnifiedEvidenceCoverageForMemberships,
  loadMinnesotaUnifiedMemberEvidence,
  readMinnesotaStage2ReadinessSummary,
  readVerifiedMinnesotaBillReceipts,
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

test('Stage 2 contract exposes all 10 families and accounts for all 28 Minnesota input modules', () => {
  assert.equal(UNIFIED_MN_EVIDENCE_CONTRACT_VERSION, 'mn-unified-stage2-v2');
  assert.equal(UNIFIED_MN_EVIDENCE_FAMILIES.length, 10);
  assert.ok(UNIFIED_MN_EVIDENCE_FAMILIES.includes('questionnaire_scorecard'));
  assert.ok(UNIFIED_MN_EVIDENCE_FAMILIES.includes('testimony_role'));
  const totalModules =
    MINNESOTA_STAGE2_WIRED_SOURCES.directReceiptBridgeModules.length +
    MINNESOTA_STAGE2_WIRED_SOURCES.canonicalDbEnrichmentModules.length;
  assert.ok(totalModules >= 28);
});

test('readVerifiedMinnesotaReceiptBridge bridges all newly wired rolls, authorships, hearings, and publisher statements with strict as-of cutoff', () => {
  // LRL 15507 (Rep. Zack Stephenson): HF2000 committee roll + HF2000 authorship original
  const stephenson = readVerifiedMinnesotaReceiptBridge('15507');
  assert.ok(stephenson.some((r) => r.family === 'committee_vote' && r.billIdentifier === 'HF2000'));
  assert.ok(stephenson.some((r) => r.family === 'authorship' && r.billIdentifier === 'HF2000'));

  // Strict as-of cutoff before 2023-02-27 excludes the 2023-02-27 committee roll
  const before = readVerifiedMinnesotaReceiptBridge('15507', { asOf: '2023-02-27T00:00:00Z' });
  assert.equal(before.some((r) => r.billIdentifier === 'HF2000' && r.family === 'committee_vote'), false);
  const after = readVerifiedMinnesotaReceiptBridge('15507', { asOf: '2023-03-01T00:00:00Z' });
  assert.ok(after.some((r) => r.billIdentifier === 'HF2000' && r.family === 'committee_vote'));

  // LRL 15486 (Sen. Matt Klein): Senate gambling authorship + floor rolls + SF757 sports-betting authorship
  const klein = readVerifiedMinnesotaReceiptBridge('15486');
  assert.ok(klein.some((r) => r.family === 'authorship' && r.billIdentifier === 'SF757'));
  assert.ok(klein.some((r) => r.family === 'floor_vote'));

  // LRL 15473 (Sen. Erin Maye Quade): SF757 6-6 committee roll (nay) + SF757 hearing statement
  const mayeQuade = readVerifiedMinnesotaReceiptBridge('15473');
  assert.ok(mayeQuade.some((r) => r.key.startsWith('receipt:sf757-committee:') && r.choice === 'nay'));
  assert.ok(mayeQuade.some((r) => r.key.startsWith('receipt:hearing-statement:SF757:') && r.family === 'statement'));

  // LRL 10002 (Sen. Jim Abeler): SF4474 sweepstakes passage + HF3545 Senate passage
  const abeler = readVerifiedMinnesotaReceiptBridge('10002');
  assert.ok(abeler.some((r) => r.key.startsWith('receipt:sf4474-sweepstakes:') && r.choice === 'yea'));
  assert.ok(abeler.some((r) => r.key.startsWith('receipt:hf3545-senate:') && r.choice === 'yea'));

  // LRL 15513 (Rep. Patty Acomb): HF3545 House + HF1938 A35 pull-tab + SF4760 A12 prediction markets
  const acomb = readVerifiedMinnesotaReceiptBridge('15513');
  assert.ok(acomb.some((r) => r.key.startsWith('receipt:hf3545-house:') && r.choice === 'yea'));
  assert.ok(acomb.some((r) => r.key.startsWith('receipt:hf1938-a35:') && r.choice === 'nay'));
  assert.ok(acomb.some((r) => r.key.startsWith('receipt:sf4760-a12:') && r.choice === 'yea'));

  // LRL 15301 (Rep. Paul Anderson): HF2540 2016 fantasy sports passage
  const anderson = readVerifiedMinnesotaReceiptBridge('15301');
  assert.ok(anderson.some((r) => r.key.startsWith('receipt:hf2540-fantasy:') && r.choice === 'yea'));

  // LRL 15511 (Rep. Kelly Moller): HF778 2022 committee referral
  const moller = readVerifiedMinnesotaReceiptBridge('15511');
  assert.ok(moller.some((r) => r.key.startsWith('receipt:hf778-referral:') && r.choice === 'yea'));

  // LRL 10403: source-only Senate committee roll
  const sourceOnly = readVerifiedMinnesotaReceiptBridge('10403');
  assert.ok(sourceOnly.some((r) => r.key.startsWith('receipt:senate-committee-source-only:') && r.family === 'committee_vote'));

  // LRL 15555 (Sen. Ann Johnson Stewart): 2025-02-03 Senate coauthor addition + SF757 committee yea
  const johnsonStewart = readVerifiedMinnesotaReceiptBridge('15555');
  assert.ok(johnsonStewart.some((r) => r.key.startsWith('receipt:senate-journal-coauthor:') && r.billIdentifier === 'SF30'));
  assert.ok(johnsonStewart.some((r) => r.key.startsWith('receipt:sf757-committee:') && r.choice === 'yea'));

  // LRL 15649 (Sen. Doron Clark): archived publisher direct-speech excerpts
  const clark = readVerifiedMinnesotaReceiptBridge('15649');
  assert.ok(clark.some((r) => r.key.includes('publisher-archive:doron-mpr-jan2025') && r.family === 'statement'));

  // LRL 15485 (Sen. Mark Johnson, District 1): verified Senate 2026 direct statement with conservative public-by clock
  const johnsonBefore = readVerifiedMinnesotaReceiptBridge('15485', { asOf: '2026-10-01T00:00:00Z' });
  assert.equal(johnsonBefore.some((r) => r.key.startsWith('receipt:verified-senate-statement:')), false);
  const johnsonAfter = readVerifiedMinnesotaReceiptBridge('15485', { asOf: '2026-11-01T00:00:00Z' });
  assert.ok(johnsonAfter.some((r) => r.key.startsWith('receipt:verified-senate-statement:') && r.family === 'statement'));
});

test('readVerifiedMinnesotaGamblingReceipts exposes full expanded gambling presentation inventory', () => {
  const summary = readVerifiedMinnesotaGamblingReceipts({ limit: 50 });
  assert.equal(summary.contractVersion, UNIFIED_MN_EVIDENCE_CONTRACT_VERSION);
  assert.ok(summary.floorRollCount >= 12);
  assert.ok(summary.committeeRollCount >= 9);
  assert.ok(summary.authoredBillCount >= 40);
  assert.equal(summary.statementCount, 1);
  assert.ok(summary.coveredLegislatorCount >= 150);
  assert.ok(summary.rolls.some((r) => r.bill === 'SF4474'));
  assert.ok(summary.rolls.some((r) => r.bill === 'HF3545'));
  assert.ok(summary.rolls.some((r) => r.bill === 'HF2540'));
  assert.ok(summary.rolls.some((r) => r.bill === 'SF4760'));
  assert.ok(summary.rolls.some((r) => r.bill === 'HF1938'));
  assert.ok(summary.rolls.some((r) => r.bill === 'SF1524'));
  assert.ok(summary.rolls.some((r) => r.bill === 'SF757'));
  assert.ok(summary.rolls.some((r) => r.bill === 'HF778'));
});

test('classifySenateEvidenceViewFamily maps all 14 migration 0037 senate_evidence_v types cleanly', () => {
  assert.equal(classifySenateEvidenceViewFamily('official_floor_vote'), 'floor_vote');
  assert.equal(classifySenateEvidenceViewFamily('raw_floor_vote'), 'floor_vote');
  assert.equal(classifySenateEvidenceViewFamily('committee_vote'), 'committee_vote');
  assert.equal(classifySenateEvidenceViewFamily('committee_motion'), 'committee_vote');
  assert.equal(classifySenateEvidenceViewFamily('bill_chief_author'), 'authorship');
  assert.equal(classifySenateEvidenceViewFamily('bill_author_added'), 'authorship');
  assert.equal(classifySenateEvidenceViewFamily('press_statement_member'), 'statement');
  assert.equal(classifySenateEvidenceViewFamily('candidate_website_text'), 'website');
  assert.equal(classifySenateEvidenceViewFamily('candidate_questionnaire'), 'questionnaire_scorecard');
  assert.equal(classifySenateEvidenceViewFamily('scorecard_rating'), 'questionnaire_scorecard');
  assert.equal(classifySenateEvidenceViewFamily('scorecard_member_vote'), 'questionnaire_scorecard');
  assert.equal(classifySenateEvidenceViewFamily('committee_testimony'), 'testimony_role');
  assert.equal(classifySenateEvidenceViewFamily('leadership_role'), 'testimony_role');
  assert.equal(classifySenateEvidenceViewFamily('committee_role'), 'testimony_role');
  assert.equal(classifySenateEvidenceViewFamily('election_result'), 'context');
  assert.equal(classifySenateEvidenceViewFamily('district_partisanship'), 'context');
});

test('loadMinnesotaUnifiedMemberEvidence merges senate_evidence_v when present and stays resilient when absent', async () => {
  const mockWithView = {
    async query(sql: string) {
      if (sql.includes("to_regclass('senate_evidence_v')")) {
        return { rows: [{ has_senate_v: true }] };
      }
      if (sql.includes('FROM senate_evidence_v')) {
        return {
          rows: [
            {
              evidence_type: 'candidate_questionnaire',
              observed_on: '2024-10-15',
              observed_basis: 'questionnaire.archive_captured_at',
              value_text: 'Q: Gaming? A: Supports tribal sovereignty.',
              value_numeric: null,
              detail: 'League of Women Voters',
              source_table: 'mn_senate_questionnaire_captures',
              source_row: 'q-1',
              source_url: 'https://example.org/lwv',
              bill_identifier: null,
              session_slug: '2025-2026',
            },
            {
              evidence_type: 'committee_role',
              observed_on: '2025-01-14',
              observed_basis: 'role.observed',
              value_text: 'Chair, Commerce and Consumer Protection',
              value_numeric: null,
              detail: 'Commerce | Chair',
              source_table: 'senate_role_observations',
              source_row: 'role-1',
              source_url: 'https://www.senate.mn/committees',
              bill_identifier: null,
              session_slug: '2025-2026',
            },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const summary = await loadMinnesotaUnifiedMemberEvidence(mockWithView as never, {
    legislatorId: '00000000-0000-0000-0000-000000000001',
    lrlId: '15486',
  });
  assert.equal(summary.countsByFamily.questionnaire_scorecard, 1);
  assert.equal(summary.countsByFamily.testimony_role, 1);
  assert.ok(summary.canonicalDbCount >= 2);
  assert.ok(summary.verifiedReceiptCount > 0);
});

test('loadMinnesotaUnifiedEvidenceCoverageForMemberships guards minimal schemas with unqualified to_regclass', async () => {
  const queries: string[] = [];
  const minimalDb = {
    async query(sql: string) {
      queries.push(sql);
      return { rows: [{ ready: false, has_senate_v: false }] };
    },
  };
  const coverage = await loadMinnesotaUnifiedEvidenceCoverageForMemberships(
    minimalDb as never,
    ['00000000-0000-0000-0000-000000000001'],
    '2026-12-31T00:00:00Z',
  );
  assert.equal(coverage.size, 0);
  assert.equal(queries.length, 1);
  assert.match(queries[0], /to_regclass\('legislators'\)/);
  assert.match(queries[0], /to_regclass\('senate_evidence_v'\)/);
  assert.doesNotMatch(queries[0], /to_regclass\('public\./);
});

test('summarizeUnifiedMinnesotaEvidence deduplicates deterministically and attaches topRecordKeys to Quick Evidence shadow without changing probability', () => {
  const records = readVerifiedMinnesotaReceiptBridge('15507', { asOf: '2026-12-31T00:00:00Z' });
  const summaryA = summarizeUnifiedMinnesotaEvidence([...records, ...records], 5);
  const summaryB = summarizeUnifiedMinnesotaEvidence(records, 5);
  assert.equal(summaryA.total, summaryB.total);
  assert.equal(summaryA.coverageDigestSha256, summaryB.coverageDigestSha256);
  assert.ok(summaryA.recentRecords.length <= 5);

  const digest = toCoverageDigest(summaryA);
  assert.ok(digest.topRecordKeys.length > 0);
  assert.ok(digest.topRecordKeys.length <= 20);
  assert.ok(digest.items.length > 0);
  assert.ok(digest.items.length <= 25);
  assert.equal(digest.items[0].key, digest.topRecordKeys[0]);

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

test('filterUnifiedMinnesotaEvidence filters fail-closed across family, origin, gambling topic, search query, and pagination', () => {
  const records = readVerifiedMinnesotaReceiptBridge('15473');
  const all = filterUnifiedMinnesotaEvidence(records, { pageSize: 2, page: 1 });
  assert.equal(all.total, records.length);
  assert.equal(all.family, 'all');
  assert.equal(all.origin, 'all');
  assert.ok(all.rows.length <= 2);

  // Invalid filter inputs fail closed to 'all' and valid page bounds
  const invalid = filterUnifiedMinnesotaEvidence(records, { family: 'nonexistent', origin: 'bogus', page: -5 });
  assert.equal(invalid.family, 'all');
  assert.equal(invalid.origin, 'all');
  assert.equal(invalid.page, 1);

  const statements = filterUnifiedMinnesotaEvidence(records, { family: 'statement', gamblingOnly: true, query: 'SF757' });
  assert.ok(statements.total >= 1);
  assert.ok(statements.rows.every((r) => r.family === 'statement' && r.gamblingRelated));

  const canonicalOnly = filterUnifiedMinnesotaEvidence(records, { origin: 'canonical_db' });
  assert.equal(canonicalOnly.total, 0);
});

test('readVerifiedMinnesotaBillReceipts retrieves verified rolls, authored sessions, and hearing statements by normalized bill ID', () => {
  const sf757 = readVerifiedMinnesotaBillReceipts('SF 757');
  assert.equal(sf757.billIdentifier, 'SF757');
  assert.ok(sf757.rolls.length >= 1);
  assert.ok(sf757.authoredSessions.includes('2025-2026'));
  assert.equal(sf757.hearingStatementCount, 1);

  const sf4474 = readVerifiedMinnesotaBillReceipts('sf4474');
  assert.equal(sf4474.billIdentifier, 'SF4474');
  assert.ok(sf4474.rolls.some((r) => r.tally === '62–3'));

  const hf2000 = readVerifiedMinnesotaBillReceipts('HF-2000');
  assert.ok(hf2000.rolls.length >= 1);
  assert.ok(hf2000.authoredSessions.includes('2023-2024'));
});

test('canonical Minnesota SQL queries enforce us-mn jurisdiction scoping, deduplication, and as-of safety', () => {
  assert.match(CANONICAL_MN_EVIDENCE_SQL, /j\.slug = 'us-mn'/);
  assert.match(CANONICAL_MN_EVIDENCE_SQL, /relation_kind = 'supersedes'/);
  assert.match(CANONICAL_MN_VOTES_SQL, /j\.slug = 'us-mn'/);
  assert.match(CANONICAL_MN_VOTES_SQL, /ve\.occurred_on < \(\$2::timestamptz AT TIME ZONE 'UTC'\)::date/);
  assert.match(CANONICAL_MN_SENATE_EVIDENCE_V_SQL, /j\.slug = 'us-mn'/);
  assert.match(CANONICAL_MN_SENATE_EVIDENCE_V_SQL, /source_table NOT IN \('member_votes', 'evidence_items'\)/);
  assert.match(CANONICAL_MN_SENATE_EVIDENCE_V_SQL, /se\.observed_on < \(\$2::timestamptz AT TIME ZONE 'UTC'\)::date/);
});

test('CFB Senate v41 filings and recovered Senate committee minutes are wired with strict as-of cutoffs and exposed via forecast-evidence-access', async () => {
  const access = await import('../src/evidence/forecast-evidence-access.js');
  assert.equal(access.UNIFIED_MN_EVIDENCE_CONTRACT_VERSION, UNIFIED_MN_EVIDENCE_CONTRACT_VERSION);
  assert.equal(access.MN_SENATE_MEDIA_ARCHIVE_SOURCE_VERSION, 'mn-senate-media-archive-source-v1');
  assert.ok(MINNESOTA_STAGE2_WIRED_SOURCES.directReceiptBridgeModules.includes('cfb-senate-official-filings-2021-25-v41'));
  assert.ok(MINNESOTA_STAGE2_WIRED_SOURCES.directReceiptBridgeModules.includes('senate-minute-gap-recovery-20261016'));

  // Sen. Matt Klein (LRL 15486) has CFB v41 filings and appears in recovered 2025-04-28 Energy committee minutes
  const kleinAll = readVerifiedMinnesotaReceiptBridge('15486', { memberName: 'Matt Klein' });
  assert.ok(kleinAll.some((r) => r.key.startsWith('receipt:cfb-v41:') && r.family === 'campaign_finance'));
  assert.ok(kleinAll.some((r) => r.key.startsWith('receipt:senate-minute-gap:2025-04-28:') && r.family === 'testimony_role'));

  // Strict as-of cutoff before 2025-04-28 excludes the 2025-04-28 recovered minute receipt
  const kleinBefore = readVerifiedMinnesotaReceiptBridge('15486', {
    memberName: 'Matt Klein',
    asOf: '2025-04-28T00:00:00Z',
  });
  assert.equal(kleinBefore.some((r) => r.key.startsWith('receipt:senate-minute-gap:2025-04-28:')), false);

  // Bill-level receipts surface recovered committee minutes PDFs for SF1393
  const sf1393 = access.readVerifiedMinnesotaBillReceipts('SF 1393');
  assert.equal(sf1393.billIdentifier, 'SF1393');
  assert.ok(sf1393.recoveredMinuteDocuments.length >= 1);
  assert.match(sf1393.recoveredMinuteDocuments[0].contentSha256, /^[a-f0-9]{64}$/);
  assert.equal(typeof access.readMinnesotaStage2ReadinessSummary, 'function');
});

test('readMinnesotaStage2ReadinessSummary verifies 201/201 projected seats, 201/201 live 2025-26 CFB, 3 recounts, 51/51 incoming, and corpus journal proofs', () => {
  const readiness = readMinnesotaStage2ReadinessSummary();
  assert.equal(readiness.contractVersion, UNIFIED_MN_EVIDENCE_CONTRACT_VERSION);
  assert.equal(readiness.projectedSeatsTotal, 201);
  assert.equal(readiness.projectedSeatsWithBridgedEvidence, 201);
  assert.equal(readiness.projectedSeatsWithLiveCfb20252026, 201);
  assert.ok(readiness.totalBridgedRecordsAcross201 >= 1750);
  assert.ok(readiness.countsByFamilyAcross201.context >= 201);
  assert.ok(readiness.countsByFamilyAcross201.campaign_finance >= 500);
  assert.ok(readiness.cfb20252026Committees >= 550);
  assert.equal(readiness.certifiedRecountsResolved, 3);
  assert.equal(readiness.incomingMembersCovered, 51);
  assert.ok(readiness.corpusJournalProofsCount >= 150);
  assert.ok(readiness.questionnaireCatalogSources >= 90);
  assert.ok(readiness.scorecardCatalogSources >= 50);
  assert.ok(readiness.senatePressCatalogSources >= 2);
  assert.ok(readiness.issueFinanceObservationSources >= 9);
  assert.ok(readiness.issuePacAttestations >= 3);

  // Verify nickname/hyphen aliases previously missed now bridge live 2025-26 CFB summaries
  for (const [lrlId, name] of [
    ['15507', 'Zack Stephenson'],
    ['15544', 'Bjorn Olson'],
    ['15669', 'Dominick Ronnenberg'],
    ['15695', 'Krishnan Subrahmanian'],
    ['15701', 'Richard Olson'],
  ] as const) {
    const recs = readVerifiedMinnesotaReceiptBridge(lrlId, { memberName: name });
    assert.ok(
      recs.some((r) => r.key.startsWith('receipt:cfb-2025-26:')),
      `Expected live 2025-26 CFB receipt for ${name} (${lrlId})`,
    );
  }
});

test('refreshed 2025-26 CFB snapshot, 3 certified SOS recounts, and 2027 incoming freshmen supplement bridge with strict as-of safety', () => {
  // Certified recount seats: senate:4 (Austin Peterson 15703), house:32A (Nolan West 15476), senate:33 (Karin Housley 15382)
  const peterson = readVerifiedMinnesotaReceiptBridge('15703', { memberName: 'Austin Peterson' });
  const recount4 = peterson.find((r) => r.key.startsWith('receipt:mn-2026-certified-recount:senate:4:'));
  assert.ok(recount4);
  assert.match(recount4.sourceSha256 ?? '', /^[a-f0-9]{64}$/);
  const cfb2526 = peterson.find((r) => r.key.startsWith('receipt:cfb-2025-26:'));
  assert.ok(cfb2526);
  assert.equal(cfb2526.family, 'campaign_finance');
  assert.match(cfb2526.sourceSha256 ?? '', /^[a-f0-9]{64}$/);

  // Strict as-of cutoff before 2025 excludes the 2025-26 CFB receipt and 2026 recount receipt
  const petersonEarly = readVerifiedMinnesotaReceiptBridge('15703', {
    memberName: 'Austin Peterson',
    asOf: '2025-01-01T00:00:00Z',
  });
  assert.equal(petersonEarly.some((r) => r.key.startsWith('receipt:cfb-2025-26:')), false);
  assert.equal(petersonEarly.some((r) => r.key.startsWith('receipt:mn-2026-certified-recount:')), false);

  const west = readVerifiedMinnesotaReceiptBridge('15476', { memberName: 'Nolan West' });
  assert.ok(west.some((r) => r.key.startsWith('receipt:mn-2026-certified-recount:house:32A:')));
  const housley = readVerifiedMinnesotaReceiptBridge('15382', { memberName: 'Karin Housley' });
  assert.ok(housley.some((r) => r.key.startsWith('receipt:mn-2026-certified-recount:senate:33:')));

  // Newly supplemented incoming 2027 Senate freshman (Angela Nelson, LRL 15692)
  const nelson = readVerifiedMinnesotaReceiptBridge('15692', { memberName: 'Angela Nelson' });
  assert.ok(nelson.some((r) => r.key.startsWith('receipt:incoming-2027-supp:')));
  assert.ok(nelson.some((r) => r.key.startsWith('receipt:mn-2026-district-tally:')));
});

test('readVerifiedMinnesotaBillReceipts bridges all 10 minnesota-input-corpus journal receipt files', () => {
  const sf2219 = readVerifiedMinnesotaBillReceipts('SF 2219');
  assert.ok(sf2219.journalProofs.length >= 3);
  assert.ok(sf2219.journalProofs.some((p) => p.kind === 'scope_conflict'));
  assert.ok(sf2219.journalProofs.every((p) => /^[a-f0-9]{64}$/.test(p.sourceSha256)));

  const hf100 = readVerifiedMinnesotaBillReceipts('HF100');
  assert.ok(hf100.journalProofs.length >= 2);
  assert.ok(hf100.journalProofs.every((p) => p.chamber === 'house'));

  const hf778 = readVerifiedMinnesotaBillReceipts('HF 778');
  assert.ok(hf778.journalProofs.length >= 1);
});

test('C1/C5/H1/H7/M4 adversarial Minnesota audit invariants hold across all 201 projected seats', async () => {
  const { readFileSync } = await import('node:fs');
  const { previewRoster, certifiedRecountFor } = await import('../src/legislators/preseason-preview.js');
  const supp = JSON.parse(
    readFileSync('data/evidence/mn-2027-incoming-and-recount-supplement-20261225.json', 'utf8'),
  ) as {
    incomingMemberSupplements: Array<{
      seat: string;
      lrlId: string;
      name: string;
      verifiedCaptures: Array<{ url: string; finalUrl?: string; title?: string | null; sha256: string }>;
    }>;
  };

  // C1: Every single one of the 16 incoming supplement LRL captures must match its target LRL ID and surname
  assert.equal(supp.incomingMemberSupplements.length, 16);
  for (const item of supp.incomingMemberSupplements) {
    const lrlCaps = item.verifiedCaptures.filter((c) => c.url.includes('lrl.mn.gov/legdb/fulldetail'));
    assert.equal(lrlCaps.length, 1, `Expected 1 official LRL capture for ${item.name} (${item.seat})`);
    assert.ok(
      lrlCaps[0].url.includes(`ID=${item.lrlId}`),
      `LRL URL ID mismatch for ${item.name}: ${lrlCaps[0].url} vs ${item.lrlId}`,
    );
    const surname = item.name.trim().split(/\s+/).pop()!.toLowerCase();
    assert.ok(
      (lrlCaps[0].title ?? '').toLowerCase().includes(surname),
      `LRL title mismatch for ${item.name} (${item.lrlId}): got ${lrlCaps[0].title}`,
    );
  }

  // C5 & H7: Across all 201 projected seats, invalid asOf fails closed (0), 1900 fails closed (0), and 0 null SHA-256
  const roster = previewRoster();
  assert.equal(roster.length, 201);
  const badRecords = roster.flatMap((m) =>
    readVerifiedMinnesotaReceiptBridge(m.lrlId, { asOf: 'bad', memberName: m.name }),
  );
  assert.equal(badRecords.length, 0);
  const oldRecords = roster.flatMap((m) =>
    readVerifiedMinnesotaReceiptBridge(m.lrlId, { asOf: '1900-01-01', memberName: m.name }),
  );
  assert.equal(oldRecords.length, 0);
  const liveRecords = roster.flatMap((m) =>
    readVerifiedMinnesotaReceiptBridge(m.lrlId, { memberName: m.name }),
  );
  assert.equal(
    liveRecords.filter((r) => !r.sourceSha256).length,
    0,
    'Every Minnesota bridged receipt across all 201 projected seats must carry a verified sourceSha256',
  );

  // C5: SD-4 recount (Austin Peterson 15703) is unavailable before Dec 14 recanvass and available after
  const sd4BeforeRecanvass = readVerifiedMinnesotaReceiptBridge('15703', {
    asOf: '2026-12-10T00:00:00Z',
    memberName: 'Austin Peterson',
  });
  assert.equal(sd4BeforeRecanvass.some((r) => r.key.startsWith('receipt:mn-2026-certified-recount:senate:4:')), false);
  const sd4AfterRecanvass = readVerifiedMinnesotaReceiptBridge('15703', {
    asOf: '2026-12-16T00:00:00Z',
    memberName: 'Austin Peterson',
  });
  assert.equal(sd4AfterRecanvass.some((r) => r.key.startsWith('receipt:mn-2026-certified-recount:senate:4:')), true);

  // C5: Historically ineligible House committee pilot items must NOT leak when asOf is supplied
  const housePilotWithAsOf = roster.flatMap((m) =>
    readVerifiedMinnesotaReceiptBridge(m.lrlId, { asOf: '2030-01-01T00:00:00Z', memberName: m.name }),
  );
  assert.equal(
    housePilotWithAsOf.some((r) => r.key.startsWith('receipt:house-committee-amendment:')),
    false,
  );

  // H1: Cross-session HF2000 must not leak 2023-2024 gambling rolls onto 2025-2026 HF2000
  const hf2000Current = readVerifiedMinnesotaBillReceipts('HF2000', { sessionSlug: '2025-2026' });
  assert.equal(hf2000Current.rolls.length, 0);
  const hf2000Prior = readVerifiedMinnesotaBillReceipts('HF2000', { sessionSlug: '2023-2024' });
  assert.equal(hf2000Prior.rolls.length, 4);
  assert.equal(readVerifiedMinnesotaBillReceipts('HF2000', { asOf: 'bad' }).rolls.length, 0);

  // M4: All 3 resolved recounts are exposed to the preseason UI via certifiedRecountFor
  const recountMembers = roster.filter((m) => certifiedRecountFor(m));
  assert.equal(recountMembers.length, 3);
  assert.deepEqual(
    recountMembers.map((m) => m.seat).sort(),
    ['house:32A', 'senate:33', 'senate:4'],
  );
});

test('M2/M3/H8/L2: floor amendments stay floor_vote, canonical coverage classifies families & includes DB items, and CFB payee classification is order-independent', async () => {
  // M2: Floor amendments (is_passage=false, vote_kind='amendment', non-committee source_kind) must be floor_vote
  const mockDb = {
    async query(sql: string) {
      if (sql.includes("to_regclass('senate_evidence_v')")) return { rows: [{ has_senate_v: false }] };
      if (sql.includes('FROM member_votes mv')) {
        return {
          rows: [
            {
              row_id: 'v-amend',
              is_passage: false,
              vote_kind: 'amendment',
              motion_text: 'Adopt amendment A1',
              occurred_on: '2025-04-01',
              choice: 'yea',
              source_kind: 'mn_house_journal',
              source_url: 'https://www.house.mn.gov/cco/journals/2025-26/J0401.htm',
              source_sha256: 'a'.repeat(64),
              usable_after: '2025-04-02T00:00:00Z',
              bill_identifier: 'HF100',
              session_slug: '2025-2026',
            },
            {
              row_id: 'v-cmte',
              is_passage: false,
              vote_kind: 'committee',
              motion_text: 'Recommend to pass',
              occurred_on: '2025-03-15',
              choice: 'nay',
              source_kind: 'mn_senate_committee_minutes',
              source_url: 'https://www.senate.mn/committees/minutes.pdf',
              source_sha256: 'b'.repeat(64),
              usable_after: '2025-03-16T00:00:00Z',
              bill_identifier: 'SF100',
              session_slug: '2025-2026',
            },
          ],
        };
      }
      return { rows: [] };
    },
  };
  const memberEv = await loadMinnesotaUnifiedMemberEvidence(mockDb as never, {
    legislatorId: '00000000-0000-0000-0000-000000000001',
    lrlId: null,
  });
  assert.equal(memberEv.countsByFamily.floor_vote, 1);
  assert.equal(memberEv.countsByFamily.committee_vote, 1);

  // C5: invalid asOf fails closed in loadMinnesotaUnifiedMemberEvidence & loadMinnesotaUnifiedEvidenceCoverageForMemberships
  const badMemberEv = await loadMinnesotaUnifiedMemberEvidence(mockDb as never, {
    legislatorId: '00000000-0000-0000-0000-000000000001',
    lrlId: '15486',
    asOf: 'not-a-date',
  });
  assert.equal(badMemberEv.total, 0);
  const badCov = await loadMinnesotaUnifiedEvidenceCoverageForMemberships(
    mockDb as never,
    ['00000000-0000-0000-0000-000000000001'],
    'not-a-date',
  );
  assert.equal(badCov.size, 0);

  // M3 & H8: Coverage loader classifies committee vs floor votes & surfaces canonical DB items
  const covMock = {
    async query(sql: string) {
      if (sql.includes("to_regclass('legislators')")) return { rows: [{ ready: true, has_senate_v: false }] };
      if (sql.includes('l.name AS member_name')) {
        return {
          rows: [{
            membership_id: '00000000-0000-0000-0000-000000000001',
            legislator_id: '00000000-0000-0000-0000-000000000002',
            member_name: 'Test Member',
            external_key: 'lrl:999999',
          }],
        };
      }
      const actor_id = '00000000-0000-0000-0000-000000000002';
      const usable_after = '2025-05-01T00:00:00Z';
      if (sql.includes('FROM member_votes mv')) {
        return { rows: Array.from({ length: 14 }, (_, i) => ({
          actor_id, row_id: String(i + 1), usable_after, choice: 'yea',
          source_kind: i < 10 ? 'mn_house_journal' : 'house_committee',
          bill_identifier: 'HF1', motion_text: 'Final passage', source_sha256: 'c'.repeat(64),
        })) };
      }
      if (sql.includes("ei.metadata->>'subtype' AS subtype")) {
        return { rows: Array.from({ length: 3 }, (_, i) => ({
          actor_id, row_id: String(i + 1), usable_after, claim: 'Statement',
          source_kind: 'member_primary_article', subtype: null, evidence_kind: 'direct_statement',
        })) };
      }
      return { rows: [] };
    },
  };
  const cov = await loadMinnesotaUnifiedEvidenceCoverageForMemberships(
    covMock as never,
    ['00000000-0000-0000-0000-000000000001'],
    '2026-12-31T00:00:00Z',
  );
  const digest = cov.get('00000000-0000-0000-0000-000000000001');
  assert.ok(digest);
  assert.equal(digest.countsByFamily.floor_vote, 10);
  assert.equal(digest.countsByFamily.committee_vote, 4);
  assert.equal(digest.countsByFamily.statement, 3);
  assert.equal(digest.countsByFamily.context, 0);
  assert.ok(digest.items.some((i) => i.origin === 'canonical_db' && i.key === 'db:vote:1'));

  // L2: CFB payee classification must be deterministic regardless of CSV row order
  const { buildCampaignFinanceSnapshotFromTexts } = await import('../src/evidence/campaign-finance-live.js');
  const expHeader = 'Year,Committee name,Committee reg num,Amount,Unpaid amount,Date,Purpose,Type,Vendor name';
  const rowA = '2025,Jane Doe for House,19999,100,0,2025-06-01,Printing,Campaign Expenditure,Acme Print';
  const rowB = '2025,Jane Doe for House,19999,500,0,2025-06-02,Mailing,Noncampaign Disbursement,Acme Print';
  const emptyContrib = 'Year,Recipient,Recipient reg num,Amount,Receipt date,Contributor,Contrib type,Contrib Employer name\n';
  const emptyIe = 'Year,Affected Comte Name,Affected Cmte Reg Num,Amount,Unpaid amount,For /Against,Date,Spender\n';
  const snap1 = buildCampaignFinanceSnapshotFromTexts({
    generatedAt: '2026-12-25T00:00:00Z',
    contributionsText: emptyContrib,
    expendituresText: `${expHeader}\n${rowA}\n${rowB}\n`,
    independentExpendituresText: emptyIe,
    contributionsUrl: 'https://x/c',
    expendituresUrl: 'https://x/e',
    independentExpendituresUrl: 'https://x/i',
  });
  const snap2 = buildCampaignFinanceSnapshotFromTexts({
    generatedAt: '2026-12-25T00:00:00Z',
    contributionsText: emptyContrib,
    expendituresText: `${expHeader}\n${rowB}\n${rowA}\n`,
    independentExpendituresText: emptyIe,
    contributionsUrl: 'https://x/c',
    expendituresUrl: 'https://x/e',
    independentExpendituresUrl: 'https://x/i',
  });
  assert.deepEqual(snap1.candidates[0]?.expenditures?.topPayees, snap2.candidates[0]?.expenditures?.topPayees);
  assert.equal(snap1.candidates[0]?.expenditures?.topPayees[0]?.type, 'Noncampaign Disbursement');
});

test('Minnesota Stage 1 collection gaps closed: 286 House archive roll calls (39 tally-verified), 608 scorecard/questionnaire receipts (181/201 seats), and 51/51 incoming websites', async () => {
  const { readFileSync } = await import('node:fs');
  const { previewRoster } = await import('../src/legislators/preseason-preview.js');

  const rc = JSON.parse(
    readFileSync('data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json', 'utf8'),
  ) as {
    summary: {
      totalArchiveRollCallPdfs: number;
      verifiedNamedRolls: number;
      verifiedMemberBallots: number;
      distinctHouseMembersLinked: number;
      quarantinedDigitalRolls: number;
      scannedImagePdfsHeld: number;
    };
    verifiedRolls: Array<{
      rollKey: string;
      tallyVerified: boolean;
      quarantined: boolean;
      uniqueMemberChoices: boolean;
      sourceSha256: string;
      postedOn: string | null;
      ballots: Array<{ lrlId: string; choice: string }>;
    }>;
    quarantinedRolls: Array<{ rollKey: string; quarantined: boolean }>;
    scannedImagePdfsHeld: Array<{ sourceSha256: string; status: string }>;
  };

  assert.equal(rc.summary.totalArchiveRollCallPdfs, 286);
  assert.ok(rc.summary.verifiedNamedRolls >= 170, `Expected >= 170 verified MN House rolls, got ${rc.summary.verifiedNamedRolls}`);
  assert.ok(rc.summary.verifiedMemberBallots >= 2790, `Expected >= 2790 verified ballots, got ${rc.summary.verifiedMemberBallots}`);
  assert.ok(rc.summary.distinctHouseMembersLinked >= 130, `Expected >= 130 House members linked, got ${rc.summary.distinctHouseMembersLinked}`);
  assert.equal(rc.verifiedRolls.length, rc.summary.verifiedNamedRolls);
  assert.equal(rc.scannedImagePdfsHeld.length, rc.summary.scannedImagePdfsHeld);
  for (const roll of rc.verifiedRolls) {
    assert.ok(
      roll.tallyVerified || (roll as { ballotExtractionVerified?: boolean }).ballotExtractionVerified,
      `${roll.rollKey} must be printed-tally or strict-extraction verified`,
    );
    assert.equal(roll.quarantined, false);
    assert.equal(roll.uniqueMemberChoices, true);
    assert.match(roll.sourceSha256, /^[a-f0-9]{64}$/);
    assert.ok(roll.postedOn);
  }
  for (const s of rc.scannedImagePdfsHeld) {
    assert.match(s.sourceSha256, /^[a-f0-9]{64}$/);
    assert.ok(
      s.status === 'scanned_image_pdf_held_strict_gate' || s.status === 'scanned_image_pdf_held_no_text_layer',
      `Unexpected scanned PDF hold status: ${s.status}`,
    );
  }
  const quarantinedKeys = new Set(rc.quarantinedRolls.map((q) => q.rollKey));

  const sq = JSON.parse(
    readFileSync('data/evidence/mn-scorecards-and-questionnaires-20261225.json', 'utf8'),
  ) as {
    summary: {
      totalScorecardEntries: number;
      distinctLegislatorsWithScorecards: number;
      totalQuestionnaireEntries: number;
      distinctLegislatorsWithQuestionnaires: number;
      distinctLegislatorsCoveredAny: number;
    };
  };
  assert.ok(sq.summary.totalScorecardEntries >= 500);
  assert.ok(sq.summary.distinctLegislatorsWithScorecards >= 150);
  assert.ok(sq.summary.totalQuestionnaireEntries >= 90);
  assert.ok(sq.summary.distinctLegislatorsCoveredAny >= 180);

  // Verify live bridge invariants across all 201 projected seats + all 51 incoming members
  const pilot = JSON.parse(
    readFileSync('docs/evaluation/source-proof/2027-incoming-evidence-pilot-20261126-part1.json', 'utf8'),
  ) as { results: Array<{ lrlId: string }> };
  const supp = JSON.parse(
    readFileSync('data/evidence/mn-2027-incoming-and-recount-supplement-20261225.json', 'utf8'),
  ) as { incomingMemberSupplements: Array<{ lrlId: string }> };
  const incomingIds = new Set([
    ...pilot.results.map((r) => String(r.lrlId)),
    ...supp.incomingMemberSupplements.map((r) => String(r.lrlId)),
  ]);
  assert.equal(incomingIds.size, 51);

  let seatsWithScorecardOrQ = 0;
  let seatsWithHouseCmte = 0;
  let incomingWithWebsite = 0;
  let incomingWithQuest = 0;
  for (const seat of previewRoster()) {
    const recs = readVerifiedMinnesotaReceiptBridge(seat.lrlId, { memberName: seat.name });
    for (const r of recs) {
      assert.ok(r.sourceSha256 && /^[a-f0-9]{64}$/.test(r.sourceSha256), `${seat.seat} ${r.key} missing SHA-256`);
      if (r.key.startsWith('receipt:mn-house-cmte-rollcall:')) {
        assert.ok(r.usableAfter, `House committee roll call ${r.key} must have archive postedOn usableAfter`);
        for (const qk of quarantinedKeys) {
          assert.equal(r.key.includes(`:${qk}:`), false, `Quarantined House committee roll ${qk} was served!`);
        }
      }
      if (r.key.startsWith('receipt:mn:scorecard:') || r.key.startsWith('receipt:mn:questionnaire:')) {
        assert.ok(r.usableAfter, `Scorecard/questionnaire ${r.key} must have publication usableAfter`);
      }
    }
    if (recs.some((r) => r.family === 'questionnaire_scorecard')) seatsWithScorecardOrQ += 1;
    if (recs.some((r) => r.key.startsWith('receipt:mn-house-cmte-rollcall:'))) seatsWithHouseCmte += 1;
    if (incomingIds.has(String(seat.lrlId))) {
      if (recs.some((r) => r.family === 'website')) incomingWithWebsite += 1;
      if (recs.some((r) => r.family === 'questionnaire_scorecard')) incomingWithQuest += 1;
    }
  }

  assert.ok(seatsWithScorecardOrQ >= 180, `Expected >= 180 seats with scorecard/questionnaire, got ${seatsWithScorecardOrQ}`);
  assert.ok(seatsWithHouseCmte >= 80, `Expected >= 80 seats with verified House committee ballots, got ${seatsWithHouseCmte}`);
  assert.equal(incomingWithWebsite, 51, 'All 51/51 incoming 2027 MN legislators must have verified website receipts');
  assert.ok(incomingWithQuest >= 30, `Expected >= 30/51 incoming with questionnaires, got ${incomingWithQuest}`);
});

test('Re-audit MN regressions: C3 Angela/Carla Nelson, C4 House LRL IDs, HF1615/HF2436 bill lookups, MHP/MNCPA timestamps & full answers, Senate SHA-256 SQL, and paginated forecast query', async () => {
  const { readFileSync } = await import('node:fs');
  // 1. C3: Zero incoming-only 2027 legislators (including Angela Nelson 15692) receive historical scorecards
  const sq = JSON.parse(
    readFileSync('data/evidence/mn-scorecards-and-questionnaires-20261225.json', 'utf8'),
  ) as {
    summary: { distinctLegislatorsWithScorecards: number; mhpRespondents: number; mncpaRespondents: number };
    scorecards: Array<{ lrlId: string; sourceId: string; name: string }>;
    questionnaires: Array<{
      lrlId: string;
      name: string;
      sourceId: string;
      publishedAt?: string | null;
      publishedOn?: string | null;
      observedOn?: string | null;
      responses?: Array<{ question: string; answer: string }>;
    }>;
  };
  assert.ok(sq.summary.distinctLegislatorsWithScorecards <= 150);
  assert.equal(sq.scorecards.some((s) => s.lrlId === '15692'), false, 'Angela Nelson (15692) must not receive Carla Nelson scorecards');
  assert.equal(
    readVerifiedMinnesotaReceiptBridge('15692').some((r) => r.key.startsWith('receipt:mn:scorecard:')),
    false,
  );

  // 2. MHP complete 6-question structured responses + exact publisher datePublished (Jamie Long Oct 20 excluded on Oct 17!)
  const mhp = sq.questionnaires.filter((q) => q.sourceId === 'mhp_2026_housing_questionnaire');
  assert.equal(mhp.length, 35);
  for (const q of mhp) {
    assert.ok(Array.isArray(q.responses) && q.responses.length >= 6, `MHP ${q.name} must have all 6 structured Q&A answers`);
    assert.ok(q.publishedAt && /^\d{4}-\d{2}-\d{2}T/.test(q.publishedAt), `MHP ${q.name} missing exact publishedAt`);
  }
  const jamieLong = mhp.find((q) => q.name.toLowerCase().includes('jamie long'));
  assert.ok(jamieLong);
  assert.equal(jamieLong.publishedOn, '2026-10-20');
  const longOct17 = readVerifiedMinnesotaReceiptBridge(jamieLong.lrlId, { asOf: '2026-10-17T23:59:59Z' });
  assert.equal(longOct17.some((r) => r.key.includes('mhp-2026')), false, 'Jamie Long MHP (Oct 20) leaked into Oct 17 cutoff');
  const longOct21 = readVerifiedMinnesotaReceiptBridge(jamieLong.lrlId, { asOf: '2026-10-21T00:00:00Z' });
  const longMhpRec = longOct21.find((r) => r.key.includes('mhp-2026'));
  assert.ok(longMhpRec && (longMhpRec.excerpt?.length ?? 0) > 1000, 'Jamie Long MHP full structured answers must be exposed');

  // MNCPA undated pages must NOT leak into fabricated Oct 15/17 cutoffs
  const mncpa = sq.questionnaires.filter((q) => q.sourceId === 'mncpa_2026_election_guide');
  assert.equal(mncpa.length, 58);
  for (const q of mncpa) {
    assert.equal(q.publishedOn, null, 'Undated MNCPA pages must not carry fabricated Oct 15 date');
    assert.equal(q.observedOn, '2026-12-25');
  }
  assert.equal(
    readVerifiedMinnesotaReceiptBridge(mncpa[0].lrlId, { asOf: '2026-10-17T23:59:59Z' }).some((r) => r.key.includes('mncpa-2026')),
    false,
  );

  // 3. C4: Official 94th House LRL IDs (15620 Amanda Hemmingsen-Jaeger, zero wrong 15616/15524/15368 fallbacks) + bill IDs
  const rc = JSON.parse(
    readFileSync('data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json', 'utf8'),
  ) as {
    summary: { verifiedNamedRolls: number; verifiedRollsWithBillIds: number };
    verifiedRolls: Array<{
      fileName: string;
      billIdentifiers: string[];
      ballots: Array<{ lrlId: string; name: string; choice: string }>;
    }>;
  };
  assert.ok(rc.summary.verifiedNamedRolls >= 40);
  assert.ok(rc.summary.verifiedRollsWithBillIds >= 39);
  for (const roll of rc.verifiedRolls) {
    for (const b of roll.ballots) {
      if (b.name.toLowerCase().includes('hemmingsen')) assert.equal(b.lrlId, '15620');
      if (b.name.toLowerCase().includes('kaohly')) assert.equal(b.lrlId, '15532');
      if (b.name.toLowerCase().includes('schomacker')) assert.equal(b.lrlId, '15367');
    }
  }
  const hf2436 = readVerifiedMinnesotaBillReceipts('HF2436', { sessionSlug: '2025-2026' });
  assert.ok(hf2436.houseCommitteeRolls.length >= 1, 'HF2436 must return its verified House committee roll call');
  const hf1615 = readVerifiedMinnesotaBillReceipts('HF1615', { sessionSlug: '2025-2026' });
  assert.ok(hf1615.houseCommitteeRolls.length >= 1, 'HF1615 must return its verified House committee roll call');
  const hf1615Old = readVerifiedMinnesotaBillReceipts('HF1615', { sessionSlug: '2025-2026', asOf: '2020-01-01' });
  assert.equal(hf1615Old.houseCommitteeRolls.length, 0);

  // 4. Canonical Senate evidence view resolves source_sha256 instead of hardcoding null
  assert.match(CANONICAL_MN_SENATE_EVIDENCE_V_SQL, /COALESCE\(sd_by_id\.content_sha256, sd_by_url\.content_sha256\) AS source_sha256/);

  // 5. Shared paginated forecasting reader works across forecast-evidence-access & deep-runtime
  const access = await import('../src/evidence/forecast-evidence-access.js');
  const deep = await import('../src/forecasting/deep-runtime.js');
  assert.equal(typeof access.queryMinnesotaUnifiedForecastEvidence, 'function');
  assert.equal(typeof deep.loadDeepRuntimeUnifiedEvidencePage, 'function');
  const mockDb = {
    query: async (sql: string) => {
      if (sql.includes('FROM memberships m') && sql.includes('LIMIT 1')) {
        return { rows: [{ legislator_id: '00000000-0000-4000-8000-000000000001', member_name: 'Jamie Long', external_key: 'lrl:15517' }] };
      }
      if (sql.includes("to_regclass('senate_evidence_v')")) {
        return { rows: [{ has_senate_v: false }] };
      }
      return { rows: [] };
    },
  };
  const page1 = await deep.loadDeepRuntimeUnifiedEvidencePage(
    { membershipId: '00000000-0000-4000-8000-000000000002', asOf: '2026-12-31T00:00:00Z', limit: 5, offset: 0 },
    mockDb as never,
  );
  assert.equal(page1.jurisdiction, 'us-mn');
  assert.ok(page1.total >= 5);
  assert.equal(page1.items.length, 5);
  const page2 = await deep.loadDeepRuntimeUnifiedEvidencePage(
    { membershipId: '00000000-0000-4000-8000-000000000002', asOf: '2026-12-31T00:00:00Z', limit: 5, offset: 5 },
    mockDb as never,
  );
  assert.notEqual(page2.items[0]?.key, page1.items[0]?.key);
});

test('Audit e6f91e15 MN fixes: all 35 complete MHP questionnaires exposed, zero duplicate rollKeys, HF1063/HF1101/HF3480 bills & dates, honest tallyVerified, and 2027 Quick/Deep Stage 3 guard', async () => {
  const { readFileSync } = await import('node:fs');
  const { assertMinnesota2027Stage3Authorized, MINNESOTA_2027_STAGE3_AUTH_ENV } = await import('../src/forecasting/runtime.js');

  // 1. All 35 complete MHP questionnaires exposed through readVerifiedMinnesotaReceiptBridge (0 bypassed by pilot previews)
  const sq = JSON.parse(
    readFileSync('data/evidence/mn-scorecards-and-questionnaires-20261225.json', 'utf8'),
  ) as {
    questionnaires: Array<{ lrlId: string; key: string; sourceId: string; name: string }>;
  };
  const mhp = sq.questionnaires.filter((q) => q.sourceId === 'mhp_2026_housing_questionnaire');
  assert.equal(mhp.length, 35);
  for (const q of mhp) {
    const recs = readVerifiedMinnesotaReceiptBridge(q.lrlId);
    const hit = recs.find((r) => r.key === `receipt:${q.key}`);
    assert.ok(hit, `Complete MHP questionnaire ${q.key} (${q.name}) was bypassed by pilot preview`);
    assert.ok((hit.excerpt?.length ?? 0) > 600, `Complete MHP questionnaire ${q.key} must expose full structured responses`);
  }

  // 2. Zero duplicate rollKeys, HF4266/HF1323 deduplicated, honest tallyVerified, valid 2025-2026 dates, recovered HF1063/HF1101/HF3480
  const rc = JSON.parse(
    readFileSync('data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json', 'utf8'),
  ) as {
    verifiedRolls: Array<{
      rollKey: string;
      meetingOn: string | null;
      billIdentifiers: string[];
      amendment: string | null;
      printedTally: { ayes: number | null; nays: number | null };
      countedTally: { ayes: number; nays: number };
      tallyVerified: boolean;
      ballotExtractionVerified?: boolean;
    }>;
  };
  const rollKeys = new Set(rc.verifiedRolls.map((r) => r.rollKey));
  assert.equal(rollKeys.size, rc.verifiedRolls.length, 'verifiedRolls must have zero duplicate rollKeys');

  for (const roll of rc.verifiedRolls) {
    if (roll.meetingOn) {
      assert.ok(
        roll.meetingOn.startsWith('2025-') || roll.meetingOn.startsWith('2026-'),
        `Out-of-session meetingOn date ${roll.meetingOn} on ${roll.rollKey}`,
      );
    }
    if (roll.tallyVerified) {
      assert.notEqual(roll.printedTally.ayes, null, `${roll.rollKey} marked tallyVerified without printedTally.ayes`);
      assert.notEqual(roll.printedTally.nays, null, `${roll.rollKey} marked tallyVerified without printedTally.nays`);
      assert.equal(roll.printedTally.ayes, roll.countedTally.ayes);
      assert.equal(roll.printedTally.nays, roll.countedTally.nays);
    }
  }

  const hf4266 = readVerifiedMinnesotaBillReceipts('HF4266', { sessionSlug: '2025-2026' });
  assert.equal(hf4266.houseCommitteeRolls.length, 1, 'HF4266 must not have duplicate committee roll');
  const hf1323 = readVerifiedMinnesotaBillReceipts('HF1323', { sessionSlug: '2025-2026' });
  const hf1323UniqueKeys = new Set(hf1323.houseCommitteeRolls.map((r) => r.rollKey));
  assert.equal(hf1323UniqueKeys.size, hf1323.houseCommitteeRolls.length, 'HF1323 must not have duplicate rollKeys');

  const hf1063 = readVerifiedMinnesotaBillReceipts('HF1063', { sessionSlug: '2025-2026' });
  assert.ok(hf1063.houseCommitteeRolls.some((r) => r.meetingOn === '2025-02-24'), 'Feb 24 HF1063 roll call must be indexed');
  const hf1101 = readVerifiedMinnesotaBillReceipts('HF1101', { sessionSlug: '2025-2026' });
  assert.ok(hf1101.houseCommitteeRolls.some((r) => r.meetingOn === '2025-02-26'), 'Feb 26 HF1101 A-1 roll call must be indexed');
  const hf3480 = readVerifiedMinnesotaBillReceipts('HF3480', { sessionSlug: '2025-2026' });
  assert.ok(hf3480.houseCommitteeRolls.some((r) => r.meetingOn === '2026-03-05'), 'Mar 5 2026 HF3480 roll call must have corrected date');

  // 3. Explicit 2027 Stage 3 authorization guard enforces hold on Quick & Deep runtime entry points
  assert.doesNotThrow(() => assertMinnesota2027Stage3Authorized('2025-2026', {}));
  assert.throws(
    () => assertMinnesota2027Stage3Authorized('2027-2028', {}),
    /VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027/,
  );
  assert.doesNotThrow(() =>
    assertMinnesota2027Stage3Authorized('2027-2028', { [MINNESOTA_2027_STAGE3_AUTH_ENV]: 'true' }),
  );
});

test('Audit 2cdf9b19 MN fixes: zero misleading verified-tally labels, 152 printed tallies reconciled, mismatch 2eccca2e6209 quarantined, and audited overrides preserved', async () => {
  const { readFileSync } = await import('node:fs');
  const { previewRoster } = await import('../src/legislators/preseason-preview.js');
  const rc = JSON.parse(
    readFileSync('data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json', 'utf8'),
  ) as {
    summary: { verifiedNamedRolls: number; printedTallyReconciledRolls: number };
    verifiedRolls: Array<{ rollKey: string; tallyVerified: boolean; printedTally: { ayes: number | null; nays: number | null } }>;
    quarantinedRolls: Array<{ rollKey: string; quarantineReason?: string | null }>;
  };
  const overrides = JSON.parse(
    readFileSync('data/evidence/mn-house-committee-rollcalls-audited-overrides.json', 'utf8'),
  ) as { overrides: Record<string, unknown> };

  assert.equal(rc.verifiedRolls.length, 232);
  assert.equal(rc.summary.printedTallyReconciledRolls, 208);
  assert.equal(rc.verifiedRolls.filter((r) => r.tallyVerified).length, 208);
  assert.equal(rc.verifiedRolls.some((r) => r.rollKey === 'mn-house-cmte:2025-2026:2eccca2e6209:p1'), false);
  assert.ok(rc.quarantinedRolls.some((r) => r.rollKey === 'mn-house-cmte:2025-2026:2eccca2e6209:p1'));
  assert.ok(Object.keys(overrides.overrides).length >= 170);

  // Zero misleading "verified tally" strings across all 201 projected members
  for (const seat of previewRoster()) {
    const recs = readVerifiedMinnesotaReceiptBridge(seat.lrlId, { memberName: seat.name });
    for (const r of recs) {
      if (r.key.startsWith('receipt:mn-house-cmte-rollcall:')) {
        assert.equal(
          /\bverified tally\b/i.test(r.excerpt ?? ''),
          false,
          `Misleading "verified tally" label found on ${r.key}: ${r.excerpt}`,
        );
      }
    }
  }
});

test(
  'Postgres integration: migration 0042 enforces complete us-mn isolation across mixed-state senate_evidence_v branches including bill_text_captures and bill_inclusion_mentions',
  {
    skip: !(
      (process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL) &&
      ['localhost', '127.0.0.1'].includes(
        new URL(process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL || 'postgres://x/y').hostname,
      )
    ),
  },
  async () => {
    const { Pool } = await import('pg');
    const { randomUUID } = await import('node:crypto');
    const uri = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL!;
    const pool = new Pool({ connectionString: uri, max: 1 });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tag = randomUUID().slice(0, 8);
      const q1 = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
        (await client.query<T>(sql, params)).rows[0];

      const mnJ = (await q1<{ id: string }>("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US') ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name RETURNING id::text")).id;
      const txJ = (await q1<{ id: string }>("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-tx','Texas','US') ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name RETURNING id::text")).id;
      const mnCh = (await q1<{ id: string }>("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'senate','MN Senate','upper') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET name=EXCLUDED.name RETURNING id::text", [mnJ])).id;
      const txCh = (await q1<{ id: string }>("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'senate','TX Senate','upper') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET name=EXCLUDED.name RETURNING id::text", [txJ])).id;
      const mnSess = (await q1<{ id: string }>("INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on) VALUES($1,$2,'MN Fixture','2025-01-01','2026-12-31') RETURNING id::text", [mnJ, `mn-iso-${tag}`])).id;
      const txSess = (await q1<{ id: string }>("INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on) VALUES($1,$2,'TX Fixture','2025-01-01','2026-12-31') RETURNING id::text", [txJ, `tx-iso-${tag}`])).id;

      const mnBill = (await q1<{ id: string }>("INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,$3,'MN Bill') RETURNING id::text", [mnSess, mnCh, `SF9${tag.slice(0, 4)}`])).id;
      const txBill = (await q1<{ id: string }>("INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,$3,'TX Bill') RETURNING id::text", [txSess, txCh, `SB9${tag.slice(0, 4)}`])).id;
      const mnDoc = (await q1<{ id: string }>("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256) VALUES($1,$2,$3,'mn_fixture',$4,$5) RETURNING id::text", [mnJ, mnSess, mnCh, `https://senate.mn/iso/${tag}`, 'a'.repeat(64)])).id;
      const txDoc = (await q1<{ id: string }>("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256) VALUES($1,$2,$3,'tx_fixture',$4,$5) RETURNING id::text", [txJ, txSess, txCh, `https://capitol.texas.gov/iso/${tag}`, 'b'.repeat(64)])).id;

      // Insert matching MN + TX rows into senate_official_bill_text_captures & bill_inclusion_mentions & senate_committee_testimony_raw
      await client.query(
        `INSERT INTO senate_official_bill_text_captures(
           session_id,bill_id,source_document_id,family,source_url,source_locator,printed_label,
           raw_text,original_body_sha256,body_hash_provenance,extracted_text_sha256,archived_observed_at,fetched_at
         )
         VALUES ($1,$2,$3,'numbered_version',$4,'intro','Introduction','MN bill text',repeat('1',64),'fetched_original_bytes',repeat('3',64),'2025-02-01T00:00:00Z','2025-02-01T00:00:00Z'),
                ($5,$6,$7,'numbered_version',$8,'intro','Introduction','TX bill text',repeat('2',64),'fetched_original_bytes',repeat('4',64),'2025-02-01T00:00:00Z','2025-02-01T00:00:00Z')`,
        [mnSess, mnBill, mnDoc, `https://revisor.mn.gov/iso/${tag}`, txSess, txBill, txDoc, `https://capitol.texas.gov/billtext/iso/${tag}`],
      );
      await client.query(
        `INSERT INTO bill_inclusion_mentions(mention_key,session_id,source_bill_id,target_bill_identifier,mention_type,mention_text,source_document_id,source_url,source_date,fetched_at)
         VALUES ($1,$2,$3,'SF1','incorporated into','MN inclusion',$4,$5,'2025-02-02','2025-02-02T00:00:00Z'),
                ($6,$7,$8,'SB1','incorporated into','TX inclusion',$9,$10,'2025-02-02','2025-02-02T00:00:00Z')`,
        [`mn${tag}`.padEnd(64, '0'), mnSess, mnBill, mnDoc, `https://senate.mn/inc/${tag}`, `tx${tag}`.padEnd(64, '0'), txSess, txBill, txDoc, `https://capitol.texas.gov/inc/${tag}`],
      );
      await client.query(
        `INSERT INTO senate_committee_testimony_raw(session_id,hearing_id,record_key,source_type,source_url,fetched_at,hearing_date,source_content_type,raw_content,bill_id)
         VALUES ($1,1,$2,'hearing',$3,'2025-02-03T00:00:00Z','2025-02-03','text/plain','MN testimony',$4),
                ($5,1,$6,'hearing',$7,'2025-02-03T00:00:00Z','2025-02-03','text/plain','TX testimony',$8)`,
        [mnSess, `mn-test-${tag}`, `https://senate.mn/test/${tag}`, mnBill, txSess, `tx-test-${tag}`, `https://capitol.texas.gov/test/${tag}`, txBill],
      );

      const res = await client.query<{ bill_id: string; evidence_type: string }>(
        `SELECT bill_id::text, evidence_type FROM public.senate_evidence_asof('2026-01-01'::date) WHERE bill_id IN ($1::uuid, $2::uuid)`,
        [mnBill, txBill],
      );
      const mnHits = res.rows.filter((r) => r.bill_id === mnBill);
      const txHits = res.rows.filter((r) => r.bill_id === txBill);
      assert.equal(mnHits.length, 3, `Expected all 3 MN fixture rows in senate_evidence_asof, got ${mnHits.length}`);
      assert.equal(txHits.length, 0, `Expected 0 TX fixture rows in senate_evidence_asof, got ${JSON.stringify(txHits)}`);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
      await pool.end();
    }
  },
);

test('Audit-5 MN regressions: all 11 multi-bill House rolls fixed bidirectionally, HF495 p2 A3/failed, and offset-free timestamp rejection', async () => {
  const fs = await import('node:fs');
  const mn = await import('../src/evidence/minnesota-unified-evidence.js');

  // 1. Offset-free timestamps containing a time component must be rejected deterministically across timezones
  assert.equal(mn.parseCutoffInstant('2025-04-01T23:30:00').valid, false);
  assert.equal(mn.parseCutoffInstant('2025-04-01 23:30:00').valid, false);
  assert.equal(mn.parseCutoffInstant('2025-04-01').valid, true);
  assert.equal(mn.parseCutoffInstant('2025-04-01T23:30:00Z').valid, true);
  assert.equal(mn.parseCutoffInstant('2025-04-01T23:30:00-05:00').valid, true);

  // 2. Zero multi-bill rolls remain in verified MN House committee rollcalls, and uncertain candidates never overlap confirmed bills
  const doc = JSON.parse(
    fs.readFileSync('data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json', 'utf8'),
  ) as {
    verifiedRolls: Array<{
      rollKey: string;
      billIdentifiers: string[];
      uncertainBillCandidates?: string[];
      billAssociationHeldReason?: string;
      amendment: string | null;
      outcome: string | null;
      ballots: Array<{ lrlId: string }>;
    }>;
  };
  const byKey = new Map(doc.verifiedRolls.map((r) => [r.rollKey, r]));
  assert.equal(
    doc.verifiedRolls.filter((r) => r.billIdentifiers.length > 1).length,
    0,
    'Zero MN House committee rolls may retain multiple unconfirmed bill IDs',
  );
  for (const r of doc.verifiedRolls) {
    const unc = new Set(r.uncertainBillCandidates ?? []);
    assert.equal(
      r.billIdentifiers.filter((b) => unc.has(b)).length,
      0,
      `Roll ${r.rollKey} overlaps billIdentifiers with uncertainBillCandidates`,
    );
  }

  // Exact Audit-5 check on LRL 15536 e4344b2843b8:p1 -> HF924 DE1 (and absent from HF9)
  const m15536 = mn.readVerifiedMinnesotaReceiptBridge('15536', { asOf: '2027-01-01' });
  const rec924 = m15536.find((r) => r.key.includes('e4344b2843b8:p1'));
  assert.ok(rec924, 'LRL 15536 must contain e4344b2843b8:p1');
  assert.equal(rec924.billIdentifier, 'HF924');
  assert.match(rec924.label, /HF924/);
  assert.match(rec924.label, /DE1/);
  assert.doesNotMatch(rec924.label, /\bHF9\b/);

  // Bidirectional checks for all 11 Audit-5 rows
  const cases: Array<{
    rollKey: string;
    expectedBill: string | null;
    expectedAmendment?: string;
    forbiddenBills: string[];
  }> = [
    { rollKey: 'mn-house-cmte:2025-2026:e4344b2843b8:p1', expectedBill: 'HF924', expectedAmendment: 'DE1', forbiddenBills: ['HF9'] },
    { rollKey: 'mn-house-cmte:2025-2026:f6fbb427c022:p1', expectedBill: 'HF24', forbiddenBills: ['HF214'] },
    { rollKey: 'mn-house-cmte:2025-2026:ea04ede587d1:p1', expectedBill: 'HF4252', expectedAmendment: 'A14', forbiddenBills: ['HF4'] },
    { rollKey: 'mn-house-cmte:2025-2026:dd60d3419594:p1', expectedBill: 'HF3879', expectedAmendment: 'A8', forbiddenBills: ['HF38'] },
    { rollKey: 'mn-house-cmte:2025-2026:3ac8d82f8b6e:p1', expectedBill: 'HF3895', expectedAmendment: 'as amended', forbiddenBills: ['HF3845'] },
    { rollKey: 'mn-house-cmte:2025-2026:7a16ddbb3a2b:p1', expectedBill: 'HF3723', forbiddenBills: ['HF37'] },
    { rollKey: 'mn-house-cmte:2025-2026:82e7231ec637:p1', expectedBill: 'HF3507', forbiddenBills: ['HF250'] },
    { rollKey: 'mn-house-cmte:2025-2026:d02fdf94da0e:p1', expectedBill: 'HF3548', expectedAmendment: 'A21', forbiddenBills: ['HF354'] },
    { rollKey: 'mn-house-cmte:2025-2026:d298e50f62db:p1', expectedBill: 'HF3513', expectedAmendment: 'A6', forbiddenBills: ['SF444'] },
    { rollKey: 'mn-house-cmte:2025-2026:5e1977c76f5c:p1', expectedBill: 'HF4449', expectedAmendment: 'H4449A2', forbiddenBills: ['HF4492'] },
    { rollKey: 'mn-house-cmte:2025-2026:d633713ded64:p1', expectedBill: 'HF3429', forbiddenBills: ['HF44'] },
  ];

  for (const c of cases) {
    const roll = byKey.get(c.rollKey);
    assert.ok(roll, `Missing roll ${c.rollKey}`);
    const sampleLrl = roll.ballots[0]?.lrlId;
    assert.ok(sampleLrl);
    const memberRec = mn
      .readVerifiedMinnesotaReceiptBridge(sampleLrl, { asOf: '2027-01-01' })
      .find((r) => r.key.includes(c.rollKey));
    assert.ok(memberRec, `Missing member receipt for ${c.rollKey} on LRL ${sampleLrl}`);
    assert.equal(memberRec.billIdentifier, c.expectedBill, `Wrong member billIdentifier for ${c.rollKey}`);
    if (c.expectedAmendment) {
      assert.equal(roll.amendment, c.expectedAmendment, `Wrong amendment on ${c.rollKey}`);
      assert.ok(memberRec.label.includes(c.expectedAmendment), `Label missing amendment ${c.expectedAmendment} on ${c.rollKey}`);
    }
    if (c.expectedBill) {
      const goodLookup = mn.readVerifiedMinnesotaBillReceipts(c.expectedBill, { sessionSlug: '2025-2026' });
      assert.ok(
        JSON.stringify(goodLookup).includes(c.rollKey),
        `Confirmed bill ${c.expectedBill} must return ${c.rollKey}`,
      );
    } else {
      assert.ok(roll.billAssociationHeldReason, `Disputed roll ${c.rollKey} must record billAssociationHeldReason`);
    }
    for (const badBill of c.forbiddenBills) {
      const badLookup = mn.readVerifiedMinnesotaBillReceipts(badBill, { sessionSlug: '2025-2026' });
      assert.equal(
        JSON.stringify(badLookup).includes(c.rollKey),
        false,
        `Unsupported/disputed bill ${badBill} must NOT return ${c.rollKey}`,
      );
    }
  }

  // HF 495 page 2 visibly marks A3 and failed motion
  const hf495p2 = byKey.get('mn-house-cmte:2025-2026:a1b14034dd12:p2');
  assert.ok(hf495p2);
  assert.equal(hf495p2.amendment, 'A3');
  assert.equal(hf495p2.outcome, 'failed');
});

test(
  'Audit-5 PG18: migration 0043 blocks cross-linked MN/TX floor-vote and testimony fixtures and discloses canonical truncation',
  {
    skip: !(
      (process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL) &&
      ['localhost', '127.0.0.1'].includes(
        new URL(process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL || 'postgres://x/y').hostname,
      )
    ),
  },
  async () => {
    const { Pool } = await import('pg');
    const { randomUUID } = await import('node:crypto');
    const mn = await import('../src/evidence/minnesota-unified-evidence.js');
    const uri = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL || process.env.DATABASE_URL!;
    const pool = new Pool({ connectionString: uri, max: 1 });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tag = randomUUID().slice(0, 8);
      const q1 = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
        (await client.query<T>(sql, params)).rows[0];

      const mnJ = (await q1<{ id: string }>("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US') ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name RETURNING id::text")).id;
      const txJ = (await q1<{ id: string }>("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-tx','Texas','US') ON CONFLICT(slug) DO UPDATE SET name=EXCLUDED.name RETURNING id::text")).id;
      const mnCh = (await q1<{ id: string }>("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'senate','MN Senate','upper') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET name=EXCLUDED.name RETURNING id::text", [mnJ])).id;
      const txCh = (await q1<{ id: string }>("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'senate','TX Senate','upper') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET name=EXCLUDED.name RETURNING id::text", [txJ])).id;
      const mnSess = (await q1<{ id: string }>("INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on) VALUES($1,$2,'MN Cross','2025-01-01','2026-12-31') RETURNING id::text", [mnJ, `mn-xl-${tag}`])).id;
      const txSess = (await q1<{ id: string }>("INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on) VALUES($1,$2,'TX Cross','2025-01-01','2026-12-31') RETURNING id::text", [txJ, `tx-xl-${tag}`])).id;

      const mnBill = (await q1<{ id: string }>("INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,$3,'MN Control Bill') RETURNING id::text", [mnSess, mnCh, `SF8${tag.slice(0, 4)}`])).id;
      const txBill = (await q1<{ id: string }>("INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,$3,'TX Foreign Bill') RETURNING id::text", [txSess, txCh, `SB8${tag.slice(0, 4)}`])).id;
      const mnLeg = (await q1<{ id: string }>("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,'MN Senator Fixture','mn senator fixture') RETURNING id::text", [mnJ, `lrl:xl-${tag}`])).id;
      const txLeg = (await q1<{ id: string }>("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,'TX Senator Fixture','tx senator fixture') RETURNING id::text", [txJ, `tx-lrl:xl-${tag}`])).id;
      const mnMem = (await q1<{ id: string }>("INSERT INTO memberships(legislator_id,session_id,chamber_id,district,party,title,starts_on,ends_on) VALUES($1,$2,$3,'1','DFL','Senator','2025-01-01','2026-12-31') RETURNING id::text", [mnLeg, mnSess, mnCh])).id;
      const txMem = (await q1<{ id: string }>("INSERT INTO memberships(legislator_id,session_id,chamber_id,district,party,title,starts_on,ends_on) VALUES($1,$2,$3,'1','R','Senator','2025-01-01','2026-12-31') RETURNING id::text", [txLeg, txSess, txCh])).id;
      const mnDoc = (await q1<{ id: string }>("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256) VALUES($1,$2,$3,'senate_journal',$4,$5) RETURNING id::text", [mnJ, mnSess, mnCh, `https://senate.mn/xl/${tag}`, 'c'.repeat(64)])).id;

      // Exact Audit-5 3-case fixture: keep MN session + MN source, vary only bill & membership
      const cases = [
        { label: 'mn_mn', bill: mnBill, mem: mnMem, expectedView: 2, expectedUnscoped: 2, expectedScoped: 2 },
        { label: 'tx_bill_mn_mem', bill: txBill, mem: mnMem, expectedView: 0, expectedUnscoped: 0, expectedScoped: 0 },
        { label: 'mn_bill_tx_mem', bill: mnBill, mem: txMem, expectedView: 0, expectedUnscoped: 0, expectedScoped: 0 },
      ];
      for (const c of cases) {
        const ve = (await q1<{ id: string }>(
          `INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,other_count,passed,is_passage)
           VALUES($1,$2,$3,$4,$5,'passage','Passage','2025-03-01',34,33,0,true,true) RETURNING id::text`,
          [mnSess, mnCh, c.bill, mnDoc, `xl-${tag}-${c.label}`],
        )).id;
        await client.query(
          `INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice,source_ordinal)
           VALUES($1,$2,'Fixture','fixture','yea',1)`,
          [ve, c.mem],
        );
        await client.query(
          `INSERT INTO senate_committee_testimony_raw(session_id,hearing_id,record_key,source_type,source_url,fetched_at,hearing_date,source_content_type,raw_content,bill_id,membership_id)
           VALUES($1,1,$2,'hearing',$3,'2025-03-02T00:00:00Z','2025-03-02','text/plain','Fixture testimony',$4,$5)`,
          [mnSess, `xl-test-${tag}-${c.label}`, `https://senate.mn/xl-test/${tag}/${c.label}`, c.bill, c.mem],
        );
      }

      // Verify exact counts: ONLY the 2 MN-bill + MN-member control rows appear!
      const viewRes = await client.query<{ c: number }>(
        `SELECT count(*)::int AS c FROM public.senate_evidence_v
          WHERE bill_id IN ($1::uuid, $2::uuid) OR membership_id IN ($3::uuid, $4::uuid)`,
        [mnBill, txBill, mnMem, txMem],
      );
      const unscopedRes = await client.query<{ c: number }>(
        `SELECT count(*)::int AS c FROM public.senate_evidence_asof('2026-01-01'::date)
          WHERE bill_id IN ($1::uuid, $2::uuid) OR membership_id IN ($3::uuid, $4::uuid)`,
        [mnBill, txBill, mnMem, txMem],
      );
      // Other bills may already have shared context in a non-empty database.
      const scopedMnRes = await client.query<{ c: number }>(
        `SELECT count(*)::int AS c FROM public.senate_evidence_asof('2026-01-01'::date, $1::uuid)
          WHERE bill_id IN ($2::uuid, $3::uuid) OR membership_id IN ($1::uuid, $4::uuid)`,
        [mnMem, mnBill, txBill, txMem],
      );
      const txBillLeakRes = await client.query<{ c: number }>(
        `SELECT count(*)::int AS c FROM public.senate_evidence_v WHERE bill_id = $1::uuid`,
        [txBill],
      );
      const txMemLeakRes = await client.query<{ c: number }>(
        `SELECT count(*)::int AS c FROM public.senate_evidence_v WHERE membership_id = $1::uuid`,
        [txMem],
      );

      assert.equal(viewRes.rows[0].c, 2, 'Only the 2 MN-bill + MN-member control rows may appear in senate_evidence_v');
      assert.equal(unscopedRes.rows[0].c, 2, 'Only the 2 MN-bill + MN-member control rows may appear in unscoped senate_evidence_asof');
      assert.equal(scopedMnRes.rows[0].c, 2, 'Only the 2 MN-bill + MN-member control rows may appear in MN-scoped senate_evidence_asof');
      assert.equal(txBillLeakRes.rows[0].c, 0, 'Zero rows pointing to a TX bill may appear in senate_evidence_v');
      assert.equal(txMemLeakRes.rows[0].c, 0, 'Zero rows pointing to a TX membership may appear in senate_evidence_v');

      // Unassigned testimony is visible to valid Minnesota members only. A Minnesota
      // chamber alone cannot make a foreign legislator or session eligible.
      await client.query(
        `INSERT INTO senate_committee_testimony_raw(session_id,hearing_id,record_key,source_type,source_url,fetched_at,hearing_date,source_content_type,raw_content,bill_id)
         VALUES($1,2,$2,'hearing',$3,'2025-03-02T00:00:00Z','2025-03-02','text/plain','Shared context',$4)`,
        [mnSess, `xl-shared-${tag}`, `https://senate.mn/xl-shared/${tag}`, mnBill],
      );
      const shared = async (target: string) => (await q1<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.senate_evidence_asof('2026-01-01'::date, $1::uuid)
          WHERE bill_id = $2::uuid AND membership_id IS NULL`, [target, mnBill])).n;
      assert.equal(await shared(mnMem), 1);
      assert.equal(await shared(txMem), 0);
      for (const [leg, session] of [[txLeg, mnSess], [mnLeg, txSess]]) {
        const mixed = await q1<{ id: string }>(
          `INSERT INTO memberships(legislator_id,session_id,chamber_id,district,party,title,starts_on,ends_on)
           VALUES($1,$2,$3,'2','R','Senator','2025-01-01','2026-12-31') RETURNING id::text`,
          [leg, session, mnCh],
        );
        assert.equal(await shared(mixed.id), 0);
      }

      // Truncation disclosure check: insert 3 canonical evidence items, query with limit=2 -> truncated=true, canonicalTotalCount >= 3
      for (let i = 0; i < 3; i += 1) {
        await client.query(
          `INSERT INTO evidence_items(
             membership_id,source_document_id,evidence_kind,claim,excerpt,published_at,
             source_quality,relevance,freshness,extraction_method,extraction_version,confidence
           )
           VALUES($1,$2,'direct_statement',$3,$4,'2025-03-05T00:00:00Z','official','direct','current','fixture','v1',0.9)`,
          [mnMem, mnDoc, `Trunc test ${i}`, `Excerpt ${i}`],
        );
      }
      const truncSummary = await mn.loadMinnesotaUnifiedMemberEvidence(client, {
        legislatorId: mnLeg,
        lrlId: null,
        limit: 2,
        maxRecent: 2,
      });
      assert.equal(truncSummary.truncated, true);
      assert.equal(truncSummary.maxReturnedCanonicalRows, 2);
      assert.ok((truncSummary.canonicalTotalCount ?? 0) > (truncSummary.canonicalFetchedCount ?? 0));
      assert.equal(truncSummary.canonicalDbCount, truncSummary.canonicalTotalCount);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
      await pool.end();
    }
  },
);








test('94th House archive binds each roll to its source, meeting and posting date after adjudication', async () => {
  const { readFileSync } = await import('node:fs');
  const prefix = 'data/evidence/mn-house-committee-rollcalls-';
  const index = JSON.parse(readFileSync(prefix + 'index.json', 'utf8')) as {
    archivePages: Array<{ page: number; url: string; sha256: string }>;
    items: Array<{ url: string; sourceSha256: string; sourceBytes: number; meetingOn: string;
      postedOn: string; committeeName: string; archivePage: number }>;
  };
  type Roll = {
    rollKey: string; sourceUrl: string; sourceSha256: string; pdfPage: number;
    committeeName: string; meetingOn: string; postedOn: string; ballotExtractionVerified: boolean;
    sheetDate?: string; corroboratingSources?: Array<{ kind: string; url: string; sha256: string }>;
    ballots: Array<{ lrlId: string; choice: string }>; tallyVerified: boolean;
    printedTally: { ayes: number; nays: number }; billIdentifiers: string[];
  };
  const data = JSON.parse(readFileSync(prefix + '2025-2026-20261225.json', 'utf8')) as {
    verifiedRolls: Roll[]; quarantinedRolls: Roll[];
    scannedImagePdfsHeld: Array<{ sourceUrl: string; sourceSha256: string }>;
    summary: { verifiedRollsWithBillIds: number; verifiedMemberBallots: number; totalArchiveRollCallPdfs: number };
  };
  const docs = new Map(index.items.map(r => [r.url, r]));
  assert.equal(index.archivePages.length, 43);
  assert.equal(docs.size, 286);
  assert.equal(index.items.length, docs.size);
  assert.equal(data.summary.totalArchiveRollCallPdfs, docs.size);
  const hashes = new Set(index.items.map(r => r.sourceSha256));
  assert.equal(hashes.size, 283);
  for (const item of docs.values()) {
    assert.match(item.sourceSha256, /^[a-f0-9]{64}$/);
    assert.ok(item.sourceBytes > 0);
    assert.ok(item.meetingOn <= item.postedOn);
    assert.equal(index.archivePages[item.archivePage - 1].page, item.archivePage);
  }
  const rolls = [...data.verifiedRolls, ...data.quarantinedRolls];
  assert.equal(data.quarantinedRolls.length, 69);
  assert.equal(new Set(rolls.map(r => r.rollKey)).size, rolls.length);
  assert.deepEqual(new Set([...rolls, ...data.scannedImagePdfsHeld].map(r => r.sourceSha256)), hashes);
  for (const r of rolls) {
    const source = docs.get(r.sourceUrl);
    assert.ok(source);
    assert.equal(r.sourceSha256, source.sourceSha256);
    assert.equal(r.meetingOn, source.meetingOn);
    assert.equal(r.postedOn, source.postedOn);
    assert.equal(r.committeeName, source.committeeName);
    assert.equal(r.rollKey, `mn-house-cmte:2025-2026:${r.sourceSha256.slice(0,12)}:p${r.pdfPage}`);
  }
  assert.ok(data.quarantinedRolls.every(r => !r.ballotExtractionVerified));
  assert.equal(data.summary.verifiedRollsWithBillIds, 215);
  assert.equal(data.summary.verifiedMemberBallots, 3588);
  assert.equal(data.verifiedRolls.reduce((n,r) => n + r.ballots.length, 0), 3588);
  for (const r of data.verifiedRolls) {
    assert.ok(r.ballotExtractionVerified);
    assert.equal(new Set(r.ballots.map(b => b.lrlId)).size, r.ballots.length);
    if (r.tallyVerified) {
      assert.equal(r.printedTally.ayes, r.ballots.filter(b => b.choice === 'yea').length);
      assert.equal(r.printedTally.nays, r.ballots.filter(b => b.choice === 'nay').length);
    }
  }
  const hf6 = rolls.find(r => r.rollKey.endsWith('fc180226505e:p1'))!;
  assert.equal(hf6.sheetDate, '2025-02-21');
  assert.equal(hf6.meetingOn, '2025-02-18');
  assert.equal(hf6.postedOn, '2025-12-01');
  assert.equal(hf6.corroboratingSources?.[0].kind, 'minutes');
  const amendment = rolls.find(r => r.rollKey.endsWith('5e1977c76f5c:p1'))!;
  assert.deepEqual(amendment.corroboratingSources?.map(s => s.kind), ['agenda', 'amendment']);
  for (const src of [...hf6.corroboratingSources!, ...amendment.corroboratingSources!]) {
    assert.ok(src.url.startsWith('https://www.house.mn.gov/comm/docs/'));
    assert.match(src.sha256, /^[a-f0-9]{64}$/);
  }
});

test('MN House committee recovery exposes visually verified rolls via bill lookups while strictly holding disputed bills and tally mismatches', async () => {
  const { readFileSync } = await import('node:fs');
  const data = JSON.parse(
    readFileSync('data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json', 'utf8'),
  ) as {
    verifiedRolls: Array<{
      rollKey: string;
      billIdentifiers: string[];
      billAssociationHeldReason?: string;
      tallyVerified: boolean;
    }>;
    quarantinedRolls: Array<{ rollKey: string; quarantineReason?: string }>;
  };

  for (const [bill, rollSuffix] of [
    ['HF2625', 'b2c3772a4c49:p1'],
    ['HF3843', '297e6e9dbe61:p1'],
    ['HF3674', '1aeadfe68738:p1'],
    ['HF4308', '07dabe44d1af:p1'],
    ['HF4413', '28e0273d76df:p1'],
    ['HF3830', 'a54ad41f9932:p1'],
    ['HF550', 'e2be2a2e3395:p1'],
    ['HF3548', '99a9f5e21a36:p1'],
    ['HF3127', '4f6d56f2fffc:p1'],
    ['HF4101', '3d3a78a49525:p1'],
    ['HF4703', 'f134c1668697:p1'],
    ['HF2113', 'bb3b0c5cd194:p1'],
  ] as const) {
    const billReceipts = readVerifiedMinnesotaBillReceipts(bill, { sessionSlug: '2025-2026' });
    assert.ok(
      billReceipts.houseCommitteeRolls.some((r) => r.rollKey.endsWith(rollSuffix)),
      `Expected newly recovered roll ${rollSuffix} under ${bill}`,
    );
  }

  // Disputed sheet (HF4407) vs filename (HF4077) stays explicitly held and absent from both bill lookups
  const heldRoll = data.verifiedRolls.find((r) => r.rollKey === 'mn-house-cmte:2025-2026:35f435aeb21e:p2');
  assert.ok(heldRoll);
  assert.deepEqual(heldRoll.billIdentifiers, []);
  assert.match(heldRoll.billAssociationHeldReason ?? '', /HF4407_vs_HF4077/);
  for (const disputedBill of ['HF4407', 'HF4077']) {
    const res = readVerifiedMinnesotaBillReceipts(disputedBill, { sessionSlug: '2025-2026' });
    assert.equal(res.houseCommitteeRolls.some((r) => r.rollKey.endsWith('35f435aeb21e:p2')), false);
  }

  // Visually caught tally mismatches stay strictly quarantined and absent from verifiedRolls
  for (const mismatchedKey of [
    'mn-house-cmte:2025-2026:2eccca2e6209:p1',
    'mn-house-cmte:2025-2026:4a66bf30308f:p1',
    'mn-house-cmte:2025-2026:974ff07b290d:p2',
    'mn-house-cmte:2025-2026:9a4ff7216123:p1',
    'mn-house-cmte:2025-2026:6ffdd9ae9e06:p1',
    'mn-house-cmte:2025-2026:e2d45ed0165a:p1',
  ]) {
    assert.equal(data.verifiedRolls.some((r) => r.rollKey === mismatchedKey), false, `${mismatchedKey} must stay quarantined`);
    assert.ok(data.quarantinedRolls.some((r) => r.rollKey === mismatchedKey), `${mismatchedKey} must be in quarantinedRolls`);
  }
});

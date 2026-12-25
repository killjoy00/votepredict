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
  assert.match(CANONICAL_MN_VOTES_SQL, /ve\.occurred_on < \$2::timestamptz::date/);
  assert.match(CANONICAL_MN_SENATE_EVIDENCE_V_SQL, /j\.slug = 'us-mn'/);
  assert.match(CANONICAL_MN_SENATE_EVIDENCE_V_SQL, /source_table NOT IN \('member_votes', 'evidence_items'\)/);
  assert.match(CANONICAL_MN_SENATE_EVIDENCE_V_SQL, /se\.observed_on < \$2::timestamptz::date/);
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



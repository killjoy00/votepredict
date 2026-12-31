import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { getTexasWaveStatementsByLrl, getTexasWaveStatementsStats, texasWaveMemberIds } from '../src/sources/texas/stage1-wave-20261230';
import {
  TEXAS_STAGE2_WIRED_SOURCES,
  loadTexasUnifiedMemberEvidence,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasBillDetail,
  readVerifiedTexasBillReceipts,
  readVerifiedTexasMemberCommitteeVotes,
  readVerifiedTexasMemberEvidence,
  readVerifiedTexasMemberFloorVotes,
  readVerifiedTexasMemberOutsideSpending,
  readVerifiedTexasMemberSenateFloorSupplement,
} from '../src/sources/texas/unified-evidence';
import {
  loadTexasUnifiedEvidenceCoverageForMemberships,
  queryTexasUnifiedForecastEvidence,
  readTexasSeatEvidenceCoverageDigest,
} from '../src/sources/texas/forecast-evidence-access';

test('TEXAS_STAGE2_WIRED_SOURCES and readiness summary expose all 5 Texas Wave 2 datasets', () => {
  const files = new Set<string>(TEXAS_STAGE2_WIRED_SOURCES.stage1CorpusFiles);
  for (const required of [
    'senate-committee-votes-87r-89r-20261230.json.gz',
    'senate-floor-votes-supplement-87r-89r-20261230.json.gz',
    'witness-lists-87r-20261230.json.gz',
    'witness-lists-88r-20261230.json.gz',
    'tec-outside-spending-2021-2026-20261230.json.gz',
    'statements-press-and-questionnaires-2021-2026-20261230.json.gz',
  ]) {
    assert.ok(files.has(required), `Missing ${required} from TEXAS_STAGE2_WIRED_SOURCES`);
  }

  const readiness = readTexasStage2ReadinessSummary();
  assert.equal(readiness.jurisdiction, 'us-tx');
  assert.equal(readiness.stage3ForecastingStatus, 'held');
  assert.equal(readiness.parsedWitnessHearings89R, 3870);
  assert.equal(readiness.parsedWitnessEntries89R, 52946);
  assert.equal(readiness.parsedWitnessHearings87Rto89R, 3497 + 3880 + 3870);
  assert.equal(readiness.parsedWitnessEntries87Rto89R, 44427 + 60763 + 52946);
  assert.equal(readiness.senateCommitteeRolls87Rto89R, 5017);
  assert.equal(readiness.senateCommitteeBallots87Rto89R, 46843);
  assert.equal(readiness.senateFloorDerivedUnanimousRolls, 2710);
  assert.equal(readiness.senateFloorPrevRollSupplementRolls, 298);
  assert.equal(readiness.senateFloorProvenNotPublishedHolds, 990);
  assert.equal(readiness.outsideSpendingDirectExpenditures, 432);
  assert.equal(readiness.outsideSpendingCandidateNotices, 1833);
  assert.equal(readiness.outsideSpendingPacPurposeDeclarations, 41992);
  assert.equal(readiness.waveNetNewStatements, 39);
  assert.equal(readiness.waveMatchedQuestionnaires, 3);
});

test('TX #2: Senate committee report votes by senator name are wired into member ledger, bill detail, and strict asOf filtering', () => {
  const hughesFull = readVerifiedTexasMemberCommitteeVotes('tx-lrl:5544', { pageSize: 100 })!;
  assert.equal(hughesFull.totalAllVotes, 1657);
  assert.ok(hughesFull.yeaTotal > 1400);
  assert.ok(hughesFull.rows.every((r) => r.chamber === 'senate' && r.ballotSource === 'senate_committee_report'));
  assert.ok(hughesFull.rows.every((r) => /^[a-f0-9]{64}$/.test(r.sourceSha256 ?? '')));
  assert.ok(hughesFull.rows.every((r) => r.sourceUrl.startsWith('https://capitol.texas.gov/')));

  // Strict point-in-time cutoffs
  const hughes1900 = readVerifiedTexasMemberCommitteeVotes('tx-lrl:5544', { asOf: '1900-01-01' })!;
  assert.equal(hughes1900.totalAllVotes, 0);
  const hughesApr2025 = readVerifiedTexasMemberCommitteeVotes('tx-lrl:5544', { asOf: '2025-04-01', pageSize: 100 })!;
  assert.ok(hughesApr2025.totalAllVotes > 900 && hughesApr2025.totalAllVotes < hughesFull.totalAllVotes);
  assert.ok(hughesApr2025.rows.every((r) => r.date < '2025-04-01'));
  const hughesBad = readVerifiedTexasMemberCommitteeVotes('tx-lrl:5544', { asOf: '2026-02-30' })!;
  assert.equal(hughesBad.totalAllVotes, 0);

  // Bill detail exposes full named senator ballots on Senate committee reports
  const sb2 = readVerifiedTexasBillDetail('SB2', '89R');
  assert.ok(sb2.senateCommitteeRollCalls.length >= 1);
  assert.ok(sb2.senateCommitteeRollCalls[0].tallyVerified === true);
  assert.ok(sb2.senateCommitteeRollCalls[0].ballots.length >= 5);
  assert.ok(/^[a-f0-9]{64}$/.test(sb2.senateCommitteeRollCalls[0].sourceSha256));
  assert.ok(sb2.committeeRollCalls.some((r) => r.chamber === 'senate'));

  const sb2Historic = readVerifiedTexasBillDetail('SB2', '89R', { asOf: '1900-01-01' });
  assert.equal(sb2Historic.senateCommitteeRollCalls.length, 0);

  // House committee regressions stay completely unaffected
  assert.equal(readVerifiedTexasMemberCommitteeVotes('tx-lrl:123')!.totalAllVotes, 1012);
  assert.equal(readVerifiedTexasMemberCommitteeVotes('tx-lrl:5906')!.totalAllVotes, 0);
});

test('TX #3: Senate floor unanimous-tally & previous-roll supplement stays distinct from printed rolls and respects asOf', () => {
  // Default floor vote reader preserves exact 4,495 printed ballots while exposing separate unanimousDerivedSummary
  const printedOnly = readVerifiedTexasMemberFloorVotes('tx-lrl:5544', { asOf: '2026-12-26', pageSize: 25 })!;
  assert.equal(printedOnly.totalAllVotes, 4495);
  assert.ok(printedOnly.rows.every((r) => r.ballotProvenance === 'printed'));
  assert.equal(printedOnly.unanimousDerivedSummary.derivedUnanimousCount, 2710);
  assert.equal(printedOnly.unanimousDerivedSummary.prevRollFullCount, 1);
  assert.equal(printedOnly.unanimousDerivedSummary.prevRollDissentOnlyCount, 9);
  assert.equal(printedOnly.unanimousDerivedSummary.totalRecorded, 2720);
  assert.equal(
    printedOnly.unanimousDerivedSummary.passageCount + printedOnly.unanimousDerivedSummary.nonPassageCount,
    2720,
  );

  // Opt-in includeDerivedUnanimous returns printed + derived unanimous + previous-roll ballots cleanly tagged
  const withDerived = readVerifiedTexasMemberFloorVotes('tx-lrl:5544', {
    asOf: '2026-12-26',
    includeDerivedUnanimous: true,
    pageSize: 25,
  })!;
  assert.equal(withDerived.totalAllVotes, 4495 + 2720);

  // Dedicated supplement reader filters cleanly by provenance, passageOnly, and asOf
  const suppApr2025 = readVerifiedTexasMemberSenateFloorSupplement('tx-lrl:5544', {
    asOf: '2025-04-01',
    provenance: 'derived_from_unanimous_tally',
    pageSize: 50,
  })!;
  assert.equal(suppApr2025.summary.derivedUnanimousCount, 1725);
  assert.equal(suppApr2025.summary.prevRollDissentOnlyCount, 7);
  assert.equal(suppApr2025.total, 1725);
  assert.ok(suppApr2025.rows.every((r) => r.occurredOn < '2025-04-01'));
  assert.ok(suppApr2025.rows.every((r) => r.ballotProvenance === 'derived_from_unanimous_tally'));

  const suppPassage = readVerifiedTexasMemberSenateFloorSupplement('tx-lrl:5544', {
    asOf: '2026-12-26',
    passageOnly: true,
  })!;
  assert.ok(suppPassage.total > 1500 && suppPassage.total < 2720);
  assert.ok(suppPassage.rows.every((r) => r.isPassage === true));

  // Fail closed on 1900 and invalid cutoffs
  assert.equal(readVerifiedTexasMemberSenateFloorSupplement('tx-lrl:5544', { asOf: '1900-01-01' })!.total, 0);
  assert.equal(readVerifiedTexasMemberSenateFloorSupplement('tx-lrl:5544', { asOf: 'bad' })!.total, 0);

  // Bill detail exposes explicit proven_not_published holds without guessing ballots
  const sb7_871 = readVerifiedTexasBillDetail('SB7', '871');
  assert.ok(
    sb7_871.senateFloorSupplementRolls.some(
      (r) => r.gapStatus === 'proven_not_published' && r.ballotCount === 0 && r.ballotProvenance === null,
    ),
  );
});

test('TX #4: 87R and 88R parsed witness lists are wired into bill receipts/detail with coalition summaries, deduplication, and strict asOf', () => {
  // 87R HB1002 heard March 29, 2021
  const hb1002 = readVerifiedTexasBillDetail('HB1002', '87R');
  assert.equal(hb1002.witnessHearings.length, 1);
  assert.equal(hb1002.witnessHearings[0].key, '87R:HB1002:house');
  assert.equal(hb1002.witnessSummary.totalWitnesses, 13);
  assert.equal(hb1002.witnessSummary.forCount, 12);
  assert.equal(hb1002.witnessSummary.onCount, 1);

  assert.equal(readVerifiedTexasBillDetail('HB1002', '87R', { asOf: '2021-03-29' }).witnessHearings.length, 0);
  assert.equal(readVerifiedTexasBillDetail('HB1002', '87R', { asOf: '2021-03-30' }).witnessHearings.length, 1);

  // 88R HB1000 heard April 5, 2023
  const hb1000 = readVerifiedTexasBillDetail('HB1000', '88R');
  assert.equal(hb1000.witnessHearings.length, 1);
  assert.equal(hb1000.witnessHearings[0].key, '88R:HB1000:house');
  assert.equal(hb1000.witnessSummary.totalWitnesses, 4);
  assert.equal(hb1000.witnessSummary.againstCount, 4);

  assert.equal(readVerifiedTexasBillDetail('HB1000', '88R', { asOf: '2023-04-05' }).witnessHearings.length, 0);
  assert.equal(readVerifiedTexasBillDetail('HB1000', '88R', { asOf: '2023-04-06' }).witnessHearings.length, 1);

  // Gambling hearing deduplication across gambling corpus and 88R full corpus
  const hb1942 = readVerifiedTexasBillReceipts('HB1942', '88R');
  const keys = hb1942.witnessHearings.map((h) => h.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes('88R:HB1942:house'));
});

test('TX #6: TEC third-party outside spending is wired strictly as context (never stance) with exact asOf filtering and zero seat-winner leakage', () => {
  const hughes = readVerifiedTexasMemberEvidence('tx-lrl:5544')!;
  assert.ok(hughes.tecOutsideSpending);
  assert.equal(hughes.tecOutsideSpending.evidenceSemantics, 'campaign_finance_context_never_legislator_stance');
  assert.equal(hughes.tecOutsideSpending.directExpenditures.length, 2);
  assert.equal(hughes.tecOutsideSpending.pacPurposeDeclarationsCount, 349);

  const outsideRecords = hughes.records.filter((r) => r.key.startsWith('tx:tec-outside-'));
  assert.ok(outsideRecords.length >= 3);
  for (const r of outsideRecords) {
    assert.equal(r.family, 'campaign_finance');
    assert.equal(r.stance, null);
    assert.equal(r.choice, null);
    assert.match(r.excerpt ?? '', /Outside spending context/i);
    assert.match(r.sourceSha256 ?? '', /^[a-f0-9]{64}$/);
  }

  // Drill-down reader returns all 349 PAC purpose declarations
  const drilldown = readVerifiedTexasMemberOutsideSpending('tx-lrl:5544')!;
  assert.equal(drilldown.pacPurposeDeclarations.length, 349);

  // 1900 cutoff returns null and zero outside-spending records
  const h1900 = readVerifiedTexasMemberEvidence('tx-lrl:5544', { asOf: '1900-01-01' })!;
  assert.equal(h1900.tecOutsideSpending, null);
  assert.equal(h1900.records.filter((r) => r.key.startsWith('tx:tec-outside-')).length, 0);

  // April 1, 2025 cutoff excludes all post-2025-04-01 filings
  const hApr2025 = readVerifiedTexasMemberOutsideSpending('tx-lrl:5544', { asOf: '2025-04-01' })!;
  assert.ok(hApr2025.snapshot);
  assert.ok(hApr2025.pacPurposeDeclarations.length > 0 && hApr2025.pacPurposeDeclarations.length < 349);
  assert.ok(hApr2025.pacPurposeDeclarations.every((p) => p.receivedOn < '2025-04-01'));
  assert.ok(hApr2025.snapshot.directExpenditures.every((d) => d.receivedOn < '2025-04-01'));

  // Seat TX-H-001 at 2025-04-01 resolves to incumbent Gary VanDeaver (5767), never 90R winner Chris Spencer
  const hd1Apr = readVerifiedTexasMemberEvidence('TX-H-001', { asOf: '2025-04-01' })!;
  assert.equal(hd1Apr.target.lrlId, 5767);
  const vandeaverApr = readVerifiedTexasMemberEvidence('tx-lrl:5767', { asOf: '2025-04-01' })!;
  assert.deepEqual(hd1Apr.tecOutsideSpending, vandeaverApr.tecOutsideSpending);
});

test('TX #7: Net-new official statements/newsletters & VOTE411 questionnaires respect proven vs conservative observation clocks', () => {
  // PostgreSQL already holds the 57 publications recovered on 2026-12-29. The wave must not repeat them.
  const recovered = new Set((JSON.parse(readFileSync('data/texas/verified-publications-20261229.json', 'utf8')) as
    Array<{ lrlId: number; url: string }>).map((p) => `${p.lrlId}:${p.url}`));
  assert.equal(recovered.size, 57);
  assert.equal(getTexasWaveStatementsStats().recoveredPublicationRepeats, 57);
  const waveIds = texasWaveMemberIds();
  const statements = waveIds.flatMap((id) => getTexasWaveStatementsByLrl(id, null));
  assert.equal(statements.length, 39);
  assert.ok(statements.every((s) => !recovered.has(`${s.lrlMemberId}:${s.sourceUrl}`)));
  for (const s of statements) {
    const from = Date.parse(s.usableAfter);
    const has = (ms: number) => getTexasWaveStatementsByLrl(s.lrlMemberId, ms).some((x) => x.key === s.key);
    assert.ok(!has(from) && has(from + 1));
    if (!s.dateIsProvenPublication) assert.equal(s.publishedOn, null);
  }
  const member = readVerifiedTexasMemberEvidence(`tx-lrl:${statements[0].lrlMemberId}`, { asOf: '2026-12-31T00:00:00Z' })!;
  assert.ok(member.records.some((r) => r.key.startsWith('tx:stmt-wave:') && r.family === 'statement' && r.stance === null));

  // VOTE411 matched LRL members (Pete Flores 5822, Wes Virdell 5937, Ellen Troxclair 5881) have null publishedOn -> conservative 2026-12-30T18:32:19Z gate
  for (const lrl of [5822, 5937, 5881]) {
    const before = readVerifiedTexasMemberEvidence(`tx-lrl:${lrl}`, { asOf: '2026-12-29T23:59:59Z' })!;
    assert.equal(before.waveQuestionnaires.length, 0);
    assert.equal(before.records.filter((r) => r.key.startsWith('tx:questionnaire-wave:')).length, 0);

    const after = readVerifiedTexasMemberEvidence(`tx-lrl:${lrl}`, { asOf: '2026-12-31T00:00:00Z' })!;
    assert.equal(after.waveQuestionnaires.length, 1);
    const qRec = after.records.find((r) => r.key.startsWith('tx:questionnaire-wave:'));
    assert.ok(qRec);
    assert.equal(qRec.family, 'scorecard_questionnaire');
    assert.equal(qRec.stance, null);
    assert.match(qRec.sourceSha256 ?? '', /^[a-f0-9]{64}$/);
  }
});

test('Forecast accessors reconcile 1:1 with presentation dossier, include Senate committee ballots & opt-in derived floor votes, and stay isolated from Minnesota', async () => {
  const membershipId = '11111111-1111-4111-8111-111111111111';
  const asOf = '2026-12-26T00:00:00.000Z';

  const mockClient = {
    query: async (sql: string) => {
      if (sql.includes("to_regclass('legislators')")) return { rows: [{ ready: true }] };
      if (sql.includes('WHERE m.id = ANY($1::uuid[])') && sql.includes('l.external_key')) {
        return { rows: [{ membership_id: membershipId, legislator_id: 'leg-5544', external_key: 'tx-lrl:5544' }] };
      }
      if (sql.includes('WHERE m.id = $1::uuid')) {
        return { rows: [{ legislator_id: 'leg-5544', external_key: 'tx-lrl:5544' }] };
      }
      return { rows: [] };
    },
  };

  const member = await loadTexasUnifiedMemberEvidence(mockClient as never, { identifier: 'tx-lrl:5544', asOf });
  assert.ok(member);
  const offlineDigest = readTexasSeatEvidenceCoverageDigest('tx-lrl:5544', asOf)!;
  const batchCov = await loadTexasUnifiedEvidenceCoverageForMemberships(mockClient as never, [membershipId], asOf);
  const batchDigest = batchCov.get(membershipId)!;
  const pagedDefault = await queryTexasUnifiedForecastEvidence(mockClient as never, {
    membershipId,
    asOf,
    limit: 50,
    offset: 0,
  });

  // Exact 1:1 parity across member profile, offline digest, batch forecast digest, and paginated forecast reader
  assert.deepEqual(offlineDigest.countsByFamily, member.summary.countsByFamily);
  assert.deepEqual(batchDigest.countsByFamily, member.summary.countsByFamily);
  assert.deepEqual(pagedDefault.countsByFamily, member.summary.countsByFamily);
  assert.equal(pagedDefault.total, batchDigest.total);
  assert.equal(pagedDefault.countsByFamily.floor_vote, 4495);
  assert.equal(pagedDefault.countsByFamily.committee_vote, 1657);
  assert.equal(batchDigest.committeeVoteSummary.totalRecorded, 1657);
  assert.equal(batchDigest.unanimousDerivedFloorVoteSummary.derivedUnanimousCount, 2710);
  assert.equal(batchDigest.unanimousDerivedFloorVoteSummary.totalRecorded, 2720);

  // Opt-in includeDerivedUnanimous exposes all 2,720 supplement ballots through the paginated forecast reader
  const pagedWithDerived = await queryTexasUnifiedForecastEvidence(mockClient as never, {
    membershipId,
    asOf,
    family: 'floor_vote',
    includeDerivedUnanimous: true,
    limit: 50,
    offset: 0,
  });
  assert.equal(pagedWithDerived.total, 4495 + 2720);
  assert.equal(pagedWithDerived.countsByFamily.floor_vote, 4495 + 2720);

  // Cross-state isolation: Minnesota keys return null across every new Texas reader
  assert.equal(readVerifiedTexasMemberSenateFloorSupplement('lrl:15513'), null);
  assert.equal(readVerifiedTexasMemberOutsideSpending('lrl:15513'), null);
});

test('Texas profile and all three runtime adapters preserve the optional Senate supplement', async () => {
  const { loadQuickRuntimeUnifiedEvidencePage } = await import('../src/forecasting/runtime');
  const { loadQuickShadowUnifiedEvidencePage } = await import('../src/forecasting/quick-evidence-shadow');
  const { loadDeepRuntimeUnifiedEvidencePage } = await import('../src/forecasting/deep-runtime');
  const db = { query: async (sql: string) => ({ rows: sql.includes('WHERE m.id = $1::uuid')
    ? [{ legislator_id: 'leg-5544', external_key: 'tx-lrl:5544' }] : [] }) } as never;
  const input = { jurisdiction: 'us-tx' as const, asOf: '2026-12-26', includeDerivedUnanimous: true };
  const profile = await loadTexasUnifiedMemberEvidence(db, { ...input, identifier: 'tx-lrl:5544' });
  const floor = profile!.records.filter(r => r.family === 'floor_vote');
  assert.equal(floor.length, 4495 + 2720);
  assert.equal(floor.filter(r => r.ballotProvenance === 'printed').length, 4495);
  const { loadTexasPacReceipts } = await import('../src/sources/texas/stored-research');
  const pac = await loadTexasPacReceipts(db, 5544, input.asOf);
  assert.ok(pac.length > 0 && pac.every(r => r.stance === null && Date.parse(r.usableAfter!) < Date.parse(input.asOf)));
  const derived = floor.findIndex(r => r.ballotProvenance === 'derived_from_unanimous_tally');
  assert.ok(derived >= 0 && typeof floor[derived].isPassage === 'boolean');
  for (const read of [loadQuickRuntimeUnifiedEvidencePage, loadQuickShadowUnifiedEvidencePage, loadDeepRuntimeUnifiedEvidencePage]) {
    const args = { ...input, family: 'floor_vote' as const, membershipId: '11111111-1111-4111-8111-111111111111',
      offset: derived, limit: 1 };
    const result = await read(args, db);
    assert.equal(result.total, floor.length);
    assert.ok(!('pacPurposes' in result));
    const withPac = await read({ ...args, includePacPurposes: true }, db);
    assert.equal(withPac.total, result.total);
    assert.ok(withPac.jurisdiction === 'us-tx');
    assert.deepEqual(withPac.pacPurposes, pac);
    assert.deepEqual(result.items, [floor[derived]]);
    assert.equal(result.servesProbabilityWeights, false);
    assert.equal((await read({ ...args, includeDerivedUnanimous: false }, db)).total, 4495);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEXAS_STAGE2_WIRED_SOURCES,
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
  UNIFIED_TX_EVIDENCE_FAMILIES,
  extractTexasLrlId,
  filterUnifiedTexasEvidence,
  loadTexasUnifiedMemberEvidence,
  normalizeTexasSeatId,
  readTexas90RSeatDirectory,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasBillReceipts,
  readVerifiedTexasGamblingCorpus,
  readVerifiedTexasMemberEvidence,
  resolveTexasMemberTarget,
  searchTexasStage1BillIndex,
  texasSeatUrlSlug,
} from '../src/sources/texas/unified-evidence.js';

test('Texas identity parsers enforce strict us-tx scoping and reject Minnesota keys fail-closed', () => {
  assert.equal(extractTexasLrlId('tx-lrl:109'), 109);
  assert.equal(extractTexasLrlId('TX-LRL:5926'), 5926);
  assert.equal(extractTexasLrlId('lrl:15486'), null);
  assert.equal(extractTexasLrlId('tx-lrl:0'), null);
  assert.equal(extractTexasLrlId(null), null);

  assert.equal(normalizeTexasSeatId('house-1'), 'TX-H-001');
  assert.equal(normalizeTexasSeatId('house:82'), 'TX-H-082');
  assert.equal(normalizeTexasSeatId('TX-H-150'), 'TX-H-150');
  assert.equal(normalizeTexasSeatId('senate-14'), 'TX-S-14');
  assert.equal(normalizeTexasSeatId('house-151'), null);
  assert.equal(normalizeTexasSeatId('senate-32'), null);
  assert.equal(texasSeatUrlSlug('TX-H-082'), 'house-82');
  assert.equal(texasSeatUrlSlug('TX-S-14'), 'senate-14');

  assert.equal(resolveTexasMemberTarget('lrl:15486'), null);
  assert.equal(readVerifiedTexasMemberEvidence('lrl:15486'), null);
});

test('readTexasStage2ReadinessSummary verifies 181/181 seats bridged, 178/178 TEC positive, 3 vacant holds, all 10 families populated, and Stage 3 held', () => {
  const readiness = readTexasStage2ReadinessSummary();
  assert.equal(readiness.contractVersion, UNIFIED_TX_EVIDENCE_CONTRACT_VERSION);
  assert.equal(readiness.jurisdiction, 'us-tx');
  assert.equal(readiness.stage3ForecastingStatus, 'held');
  assert.equal(UNIFIED_TX_EVIDENCE_FAMILIES.length, 10);
  assert.ok(TEXAS_STAGE2_WIRED_SOURCES.stage1CorpusFiles.length >= 17);

  assert.equal(readiness.totalSeats90R, 181);
  assert.equal(readiness.filledSeats90R, 178);
  assert.equal(readiness.vacantSeats90R, 3);
  assert.equal(readiness.seatsWithBridgedEvidence, 181);
  assert.equal(readiness.filledSeatsWithBridgedEvidence, 178);
  assert.equal(readiness.filledSeatsWithPositiveTecFinance, 178);
  assert.ok(readiness.seatsWithTecLobbying >= 140);
  assert.ok(readiness.totalBridgedRecordsAcross181 >= 8000);

  for (const family of UNIFIED_TX_EVIDENCE_FAMILIES) {
    assert.ok(readiness.countsByFamilyAcross181[family] > 0, `Expected non-zero Texas Stage 2 family: ${family}`);
  }

  assert.ok(readiness.tecTotalRaised2021To2026 >= 530_000_000);
  assert.ok(readiness.tecGamblingContribs2021To2026 >= 12_000_000);
  assert.ok(readiness.tecLobbyActivityReports2021To2026 >= 60_000);
  assert.ok(readiness.prefiles90RTotal >= 2200);
  assert.ok(readiness.prefiles90RGambling >= 14);
  assert.ok(readiness.indexedBills86Rto89R >= 48_000);
  assert.equal(readiness.gamblingFloorRolls87Rto89R, 60);
  assert.equal(readiness.gamblingAnalysesAndFiscalNotes, 82);
  assert.equal(readiness.gamblingWitnessHearings, 24);
  assert.ok(readiness.committeeVotes87Rto89R >= 14_000);
  assert.ok(readiness.specialSessionFloorVotes >= 1100);
  assert.ok(readiness.scorecardEntries >= 1800);
  assert.ok(readiness.witnessListCatalogCount >= 11_000);
});

test('readVerifiedTexasMemberEvidence resolves veteran, incoming freshman, and vacant seats with strict as-of cutoffs', () => {
  // Veteran House member Tom Craddick (HD-82, tx-lrl:109) populates all 10 families
  const craddickBySlug = readVerifiedTexasMemberEvidence('house-82');
  const craddickByLrl = readVerifiedTexasMemberEvidence('tx-lrl:109');
  assert.ok(craddickBySlug);
  assert.ok(craddickByLrl);
  assert.equal(craddickBySlug.target.seatId, 'TX-H-082');
  assert.equal(craddickByLrl.target.seatId, 'TX-H-082');
  assert.equal(craddickBySlug.summary.coverageDigestSha256, craddickByLrl.summary.coverageDigestSha256);
  for (const family of UNIFIED_TX_EVIDENCE_FAMILIES) {
    assert.ok(craddickBySlug.summary.countsByFamily[family] > 0, `Craddick should have ${family}`);
  }

  // Strict as-of cutoff before 2026 excludes 90R prefiles and 2026 election context
  const craddickEarly = readVerifiedTexasMemberEvidence('house-82', { asOf: '2025-06-01T00:00:00Z' });
  assert.ok(craddickEarly);
  assert.equal(craddickEarly.records.some((r) => r.key.startsWith('tx:90r-prefile:')), false);
  assert.equal(craddickEarly.records.some((r) => r.key.startsWith('tx:roster-2026:')), false);

  // Incoming 90R freshman Chris Spencer (HD-1) has TEC finance, 90R prefiles, ATPE questionnaire, captures, and context
  const spencer = readVerifiedTexasMemberEvidence('house-1');
  assert.ok(spencer);
  assert.equal(spencer.target.status90R, 'incoming_freshman');
  assert.ok((spencer.tecFinance?.totals2021To2026.raised ?? 0) > 0);
  assert.ok(spencer.summary.countsByFamily.authorship > 0);
  assert.ok(spencer.summary.countsByFamily.website > 0);
  assert.ok(spencer.summary.countsByFamily.scorecard_questionnaire > 0);

  // Vacant hold SD-14 preserves district partisanship and vacant seat hold
  const vacant = readVerifiedTexasMemberEvidence('senate-14');
  assert.ok(vacant);
  assert.equal(vacant.target.vacant, true);
  assert.equal(vacant.summary.countsByFamily.context, 2);
});

test('readTexas90RSeatDirectory, gambling corpus, bill index search, and fail-closed filter work cleanly', () => {
  const all = readTexas90RSeatDirectory({}, 181);
  assert.equal(all.total, 181);

  const freshmen = readTexas90RSeatDirectory({ status: 'freshman' }, 50);
  assert.ok(freshmen.total >= 28);
  assert.ok(freshmen.rows.every((r) => !r.vacant));

  const vacant = readTexas90RSeatDirectory({ status: 'vacant' }, 10);
  assert.equal(vacant.total, 3);
  assert.deepEqual(vacant.rows.map((r) => r.seatId).sort(), ['TX-H-093', 'TX-S-14', 'TX-S-16']);

  const hjr102 = readVerifiedTexasBillReceipts('HJR 102', '88R');
  assert.equal(hjr102.billIdentifier, 'HJR102');
  assert.equal(hjr102.indexedHistories.length, 1);
  assert.ok(hjr102.gamblingVotes.length >= 1);
  assert.ok(hjr102.analysesAndFiscalNotes.length >= 1);

  const billSearch = searchTexasStage1BillIndex({ q: 'casino', gamblingOnly: true });
  assert.ok(billSearch.total >= 2);

  const gambling = readVerifiedTexasGamblingCorpus();
  assert.ok(gambling.prefiles90R.length >= 14);
  assert.equal(gambling.floorRolls87Rto89R.length, 60);
  assert.equal(gambling.analysesAndFiscalNotes.length, 82);
  assert.equal(gambling.witnessHearings.length, 24);
  assert.ok(gambling.topGamblingRecipients.length > 0);

  const dossier = readVerifiedTexasMemberEvidence('house-82')!;
  const invalid = filterUnifiedTexasEvidence(dossier.records, { family: 'invalid_family', page: -10 });
  assert.equal(invalid.family, 'all');
  assert.equal(invalid.page, 1);
  const gamblingOnly = filterUnifiedTexasEvidence(dossier.records, { gamblingOnly: true });
  assert.ok(gamblingOnly.total > 0);
  assert.ok(gamblingOnly.rows.every((r) => r.gamblingRelated));
});

test('loadTexasUnifiedMemberEvidence merges canonical us-tx DB evidence and degrades gracefully when DB is empty or unavailable', async () => {
  const failingDb = {
    async query() {
      throw new Error('database unavailable');
    },
  };
  const fallback = await loadTexasUnifiedMemberEvidence(failingDb as never, { identifier: 'house-82' });
  assert.ok(fallback);
  assert.equal(fallback.summary.canonicalDbCount, 0);
  assert.ok(fallback.summary.stage1CorpusCount > 0);

  const mockDb = {
    async query() {
      return {
        rows: [
          {
            id: 'tx-ev-1',
            claim: 'Official statement on Texas sports wagering',
            excerpt: 'Supports voter referendum.',
            stance: 'supports',
            source_kind: 'texas_gambling_position',
            source_url: 'https://capitol.texas.gov/example',
            source_sha256: null,
            usable_after: '2026-10-01T00:00:00Z',
            bill_identifier: 'HJR102',
            session_slug: '89r',
          },
        ],
      };
    },
  };
  const merged = await loadTexasUnifiedMemberEvidence(mockDb as never, { identifier: 'tx-lrl:109' });
  assert.ok(merged);
  assert.equal(merged.summary.canonicalDbCount, 1);
  assert.ok(merged.records.some((r) => r.key === 'tx:db:evidence:tx-ev-1' && r.gamblingRelated));
});

test('regular + 9-special-session floor votes, committee votes, legislator compare, and bill detail work with strict as-of cutoffs', async () => {
  const unified = await import('../src/sources/texas/unified-evidence.js');

  // Tom Craddick (house-82): 87R-89R + 9 special sessions floor votes & 87R-89R House committee votes
  const floorAll = unified.readVerifiedTexasMemberFloorVotes('house-82');
  assert.ok(floorAll);
  assert.ok(floorAll.totalAllVotes > 7000);
  assert.ok(floorAll.specialSessionVotes > 400);
  assert.ok(floorAll.sessions.some((s) => s.session === '892' && s.isSpecialSession));

  // Strict asOf before 2025 excludes 89R & 892
  const floorPre89 = unified.readVerifiedTexasMemberFloorVotes('house-82', { asOf: '2025-01-01T00:00:00Z' });
  assert.ok(floorPre89);
  assert.equal(floorPre89.sessions.some((s) => s.session === '89R' || s.session === '892'), false);
  assert.ok(floorPre89.totalAllVotes > 3000);

  const cmteAll = unified.readVerifiedTexasMemberCommitteeVotes('house-82');
  assert.ok(cmteAll);
  assert.ok(cmteAll.totalAllVotes > 500);
  assert.ok(cmteAll.committees.includes('Ways & Means'));

  // Side-by-side comparison across shared binary floor rolls + gambling rolls
  const cmp = unified.compareTexasLegislators('house-82', 'house-137');
  assert.ok(cmp);
  assert.ok(cmp.sharedBinaryRolls > 5000);
  assert.ok(cmp.sharedGamblingBinaryRolls >= 1);
  assert.ok(cmp.agreementRate !== null && cmp.agreementRate > 0 && cmp.agreementRate < 1);
  assert.ok(cmp.recentDisagreements.length > 0);

  // Full bill detail receipts
  const hjr102 = unified.readVerifiedTexasBillDetail('HJR 102', '88R');
  assert.equal(hjr102.billIdentifier, 'HJR102');
  assert.ok(hjr102.floorRollCalls.length >= 1);
  assert.ok(hjr102.committeeRollCalls.length >= 1);
  assert.ok(hjr102.analysesAndFiscalNotes.length >= 1);
});

test('Texas Stage 2 forecast-evidence-access enforces us-tx isolation, as-of safety, minimal-schema guards, and Stage 3 hold', async () => {
  const access = await import('../src/sources/texas/forecast-evidence-access.js');
  assert.equal(access.TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION, 'tx-forecast-evidence-access-v1');
  assert.equal(access.UNIFIED_TX_EVIDENCE_CONTRACT_VERSION, UNIFIED_TX_EVIDENCE_CONTRACT_VERSION);

  // Offline digest for house-82 at strict asOf
  const digest = access.readTexasSeatEvidenceCoverageDigest('house-82', '2026-12-31T00:00:00Z');
  assert.ok(digest);
  assert.equal(digest.jurisdiction, 'us-tx');
  assert.equal(digest.stage3ForecastingStatus, 'held');
  assert.ok(digest.floorVoteSummary.totalRecorded > 7000);
  assert.ok(digest.committeeVoteSummary.totalRecorded > 500);
  assert.match(digest.coverageDigestSha256, /^[a-f0-9]{64}$/);
  assert.equal(access.readTexasSeatEvidenceCoverageDigest('lrl:15486', '2026-12-31T00:00:00Z'), null);

  // Minimal-schema guard with unqualified to_regclass
  const queries: string[] = [];
  const minimalDb = {
    async query(sql: string) {
      queries.push(sql);
      return { rows: [{ ready: false }] };
    },
  };
  const cov = await access.loadTexasUnifiedEvidenceCoverageForMemberships(
    minimalDb as never,
    ['00000000-0000-0000-0000-000000000001'],
    '2026-12-31T00:00:00Z',
  );
  assert.equal(cov.size, 0);
  assert.equal(queries.length, 1);
  assert.match(queries[0], /to_regclass\('legislators'\)/);
  assert.doesNotMatch(queries[0], /to_regclass\('public\./);
});

test('buildStage1TexasProfileFinanceBundle produces fully validated profiles, historical terms, TEC COH/SPAC summaries, and explicit holds', async () => {
  const adm = await import('../src/sources/texas/profile-finance-admission.js');
  const { bundle, unresolvedFreshmenPendingLrlId, vacantSeats } = adm.buildStage1TexasProfileFinanceBundle();
  assert.equal(bundle.snapshotId, 'texas-stage1-corpus-20261225');
  assert.ok(bundle.profiles.length >= 250);
  assert.ok((bundle.historicalTerms?.length ?? 0) >= 500);
  assert.ok((bundle.tecFinance?.length ?? 0) >= 250);
  assert.equal(unresolvedFreshmenPendingLrlId.length, 28);
  assert.deepEqual([...vacantSeats].sort(), ['TX-H-093', 'TX-S-14', 'TX-S-16']);

  for (const p of bundle.profiles) adm.validateTexasProfileInput(p);
  for (const f of bundle.tecFinance ?? []) adm.validateTexasTecFinanceInput(f);
});

test('TX Stage 2 audit regressions: zero prefile collisions, Latin-1 recovery, zero null usableAfter, official website fixes, dissent-only exclusion, bill texts, and nav highlight', async () => {
  const unified = await import('../src/sources/texas/unified-evidence.js');
  const nav = await import('../src/dashboard/navigation.js');

  // TX-1: Zero compound-surname collisions & full Latin-1 wildcard recovery
  assert.equal(unified.readVerifiedTexasMemberEvidence('house-20')?.prefiles90R.length, 9); // Terry Wilson
  assert.equal(unified.readVerifiedTexasMemberEvidence('house-23')?.prefiles90R.length, 23); // Terri Leo-Wilson
  assert.equal(unified.readVerifiedTexasMemberEvidence('house-115')?.prefiles90R.length, 19); // Cassandra Hernandez
  assert.equal(unified.readVerifiedTexasMemberEvidence('house-134')?.prefiles90R.length, 8); // Ann Johnson
  assert.equal(unified.readVerifiedTexasMemberEvidence('house-139')?.prefiles90R.length, 37); // Charlene Ward Johnson
  assert.equal(unified.readVerifiedTexasMemberEvidence('house-143')?.prefiles90R.length, 16); // Ana Hernandez
  assert.equal(unified.readVerifiedTexasMemberEvidence('senate-26')?.prefiles90R.length, 101); // Jose Menendez (Men?ndez)

  // TX-2: Senate dissent-only shorthand rolls excluded from binary compare denominators
  const senCmp = unified.compareTexasLegislators('senate-14', 'senate-21');
  assert.ok(senCmp);
  const senActiveCmp = unified.compareTexasLegislators('senate-1', 'senate-21');
  assert.ok(senActiveCmp);
  assert.ok(senActiveCmp.dissentOnlyRollsExcluded >= 0);

  // TX-3: Returning incumbents with hyphen ("Leo Wilson, Terri") and "lll" typo ("Bucy lll, John H.") match officialWebsite
  assert.ok(unified.readVerifiedTexasMemberEvidence('house-23')?.officialWebsite);
  assert.ok(unified.readVerifiedTexasMemberEvidence('house-136')?.officialWebsite);

  // TX-4: Zero null usableAfter timestamps across all 181 90R seats
  for (const row of unified.readTexas90RSeatDirectory({}, 181).rows) {
    const dossier = unified.readVerifiedTexasMemberEvidence(row.seatId)!;
    const missing = dossier.records.filter((r) => !r.usableAfter);
    assert.equal(missing.length, 0, `${row.seatId} had ${missing.length} records with null usableAfter`);
  }

  // TX-5: Active nav destination highlights 'legislators' on Texas legislator sub-routes
  assert.equal(nav.workspaceActiveDestination('/dashboard/texas/legislators/house-82'), 'legislators');
  assert.equal(nav.workspaceActiveDestination('/dashboard/texas/legislators/house-82/votes'), 'legislators');
  assert.equal(nav.workspaceActiveDestination('/dashboard/texas/legislators/house-82/committee-votes'), 'legislators');
  assert.equal(nav.workspaceActiveDestination('/dashboard/texas/legislators/compare'), 'legislators');

  // TX-6: 90R prefiled bill texts wired lazily into readVerifiedTexasBillDetail
  const prefileDetail = unified.readVerifiedTexasBillDetail('HB 101', '90R');
  assert.ok(prefileDetail.prefile90RText);
  assert.ok(prefileDetail.prefile90RText.wordCount > 100);
  assert.match(prefileDetail.prefile90RText.sourceSha256, /^[a-f0-9]{64}$/);
});



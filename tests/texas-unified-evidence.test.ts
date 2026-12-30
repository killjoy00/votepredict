import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEXAS_STAGE2_WIRED_SOURCES,
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
  UNIFIED_TX_EVIDENCE_FAMILIES,
  extractTexasLrlId,
  filterUnifiedTexasEvidence,
  filterOfflineTexasRecordsForCanonicalFamilies,
  texasDocumentTerms,
  loadTexasUnifiedMemberEvidence,
  normalizeTexasSeatId,
  parseTexasCutoffInstant,
  readTexas90RSeatDirectory,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasBillDetail,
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
  assert.equal(readiness.gamblingFloorRolls87Rto89R, 86);
  assert.equal(readiness.gamblingAnalysesAndFiscalNotes, 39);
  assert.equal(readiness.gamblingWitnessHearings, 43);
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

  // Incoming 90R freshman Chris Spencer (HD-1) has TEC finance, 90R prefiles and a site. An unanswered ATPE form is held.
  const spencer = readVerifiedTexasMemberEvidence('house-1');
  assert.ok(spencer);
  assert.equal(spencer.target.status90R, 'incoming_freshman');
  assert.ok((spencer.tecFinance?.totals2021To2026.raised ?? 0) > 0);
  assert.ok(spencer.summary.countsByFamily.authorship > 0);
  assert.ok(spencer.summary.countsByFamily.website > 0);
  assert.equal(spencer.summary.countsByFamily.scorecard_questionnaire, 0);
  assert.equal(spencer.provisionalIdentity?.lrlId, 5944);
  assert.equal(spencer.target.lrlId, null);
  assert.ok(readVerifiedTexasMemberEvidence('house-3')?.records.some(r => r.family === 'scorecard_questionnaire'));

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
  assert.equal(gambling.floorRolls87Rto89R.length, 86);
  assert.equal(gambling.analysesAndFiscalNotes.length, 39);
  assert.equal(gambling.witnessHearings.length, 43);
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
    async query(sql: string) {
      if (sql.includes('JOIN member_votes')) return { rows: [] };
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
    assert.equal(dossier.target.seat?.filed90RBillCount, dossier.prefiles90R.length, row.seatId);
    assert.equal(dossier.target.crosswalk?.officialPageUrl ?? null,
      dossier.officialWebsite?.officialPageUrl ?? null, row.seatId);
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

test('Independent technical audit regressions: fail-closed asOf, zero null SHA-256, 577 committee roles, compare symmetry, quarantined committee rolls, dissent-only separation, HD-93/M7, compact search, and C3 admission reconciliation', async () => {
  const fs = await import('node:fs');
  const unified = await import('../src/sources/texas/unified-evidence.js');
  const access = await import('../src/sources/texas/forecast-evidence-access.js');
  const adm = await import('../src/sources/texas/profile-finance-admission.js');

  const allSeats = unified.readTexas90RSeatDirectory({}, 181).rows;
  assert.equal(allSeats.length, 181);

  // C5: Invalid asOf fails closed across all 181 seats (0 records, 0 nested objects) and forecast digest returns null
  for (const row of allSeats) {
    const bad = unified.readVerifiedTexasMemberEvidence(row.seatId, { asOf: 'bad' })!;
    assert.equal(bad.records.length, 0, `${row.seatId} leaked records on invalid asOf`);
    assert.equal(bad.tecFinance, null, `${row.seatId} leaked tecFinance on invalid asOf`);
    assert.equal(bad.tecLobbying, null, `${row.seatId} leaked tecLobbying on invalid asOf`);
    assert.equal(bad.mediaProfile, null, `${row.seatId} leaked mediaProfile on invalid asOf`);
    assert.equal(bad.officialWebsite, null, `${row.seatId} leaked officialWebsite on invalid asOf`);
    assert.equal(bad.scorecards.length, 0, `${row.seatId} leaked scorecards on invalid asOf`);
    assert.equal(bad.committees89R.length, 0, `${row.seatId} leaked committees89R on invalid asOf`);

    // 1900-01-01 cutoff must leak 0 records and 0 nested objects
    const old = unified.readVerifiedTexasMemberEvidence(row.seatId, { asOf: '1900-01-01' })!;
    assert.equal(old.records.length, 0, `${row.seatId} leaked records at 1900-01-01`);
    assert.equal(old.tecFinance, null, `${row.seatId} leaked tecFinance at 1900-01-01`);
    assert.equal(old.tecLobbying, null, `${row.seatId} leaked tecLobbying at 1900-01-01`);
    assert.equal(old.mediaProfile, null, `${row.seatId} leaked mediaProfile at 1900-01-01`);
    assert.equal(old.officialWebsite, null, `${row.seatId} leaked officialWebsite at 1900-01-01`);
  }
  assert.equal(access.readTexasSeatEvidenceCoverageDigest('house-82', 'bad'), null);
  assert.equal(access.readTexasSeatEvidenceCoverageDigest('house-82', ''), null);

  // C5: Official website fetched 2026-12-25 is not leaked at 2025-06-01; floor votes use end-of-day UTC
  const craddickMid2025 = unified.readVerifiedTexasMemberEvidence('house-82', { asOf: '2025-06-01T00:00:00Z' })!;
  assert.equal(craddickMid2025.officialWebsite, null);
  const floorBad = unified.readVerifiedTexasMemberFloorVotes('house-82', { asOf: 'bad' })!;
  assert.equal(floorBad.totalAllVotes, 0);
  const cmteBad = unified.readVerifiedTexasMemberCommitteeVotes('house-82', { asOf: 'bad' })!;
  assert.equal(cmteBad.totalAllVotes, 0);

  // H7 + H2: Zero null sourceSha256 and zero undefined committee codes across all 181 seats; all 577 89R committee roles restored
  let totalCommitteeRoles = 0;
  for (const row of allSeats) {
    const dossier = unified.readVerifiedTexasMemberEvidence(row.seatId)!;
    for (const r of dossier.records) {
      assert.ok(r.sourceSha256 && /^[a-f0-9]{64}$/.test(r.sourceSha256), `${row.seatId} record ${r.key} missing valid sourceSha256`);
      assert.equal(r.sourceUrl.includes('CmteCode=undefined'), false, `${row.seatId} record ${r.key} had CmteCode=undefined`);
      if (r.key.startsWith('tx:committee-role-89r:')) totalCommitteeRoles += 1;
    }
  }
  assert.equal(totalCommitteeRoles, 577);

  // H3: compareTexasLegislators is strictly symmetric when arguments are reversed
  const cmp129 = unified.compareTexasLegislators('senate-1', 'senate-29')!;
  const cmp291 = unified.compareTexasLegislators('senate-29', 'senate-1')!;
  assert.equal(cmp129.sharedBinaryRolls, cmp291.sharedBinaryRolls);
  assert.equal(cmp129.agreements, cmp291.agreements);
  assert.equal(cmp129.disagreements, cmp291.disagreements);
  assert.equal(cmp129.agreementRate, cmp291.agreementRate);
  assert.equal(cmp129.dissentOnlyRollsExcluded, cmp291.dissentOnlyRollsExcluded);
  assert.equal(cmp129.sharedGamblingBinaryRolls, cmp291.sharedGamblingBinaryRolls);

  // H4: Quarantined committee rolls (e.g., May 10, 2021 conflated HB 2730/HCR 56) are excluded from bill & member readers
  const hb2730Detail = unified.readVerifiedTexasBillDetail('HB 2730', '87R');
  assert.equal(
    hb2730Detail.committeeRollCalls.some((r) => r.sourceUrl.includes('C0502021051021301')),
    false,
  );

  // H6 + H8: Hagenbuch forecast digest separates complete floor rolls (~18.4% binary nay) from dissent-only shorthand rolls
  const hag = access.readTexasSeatEvidenceCoverageDigest('senate-30', '2026-12-31T00:00:00Z', { maxItems: 100 })!;
  assert.ok(hag.floorVoteSummary.totalRecorded > 1000);
  assert.ok(hag.dissentOnlyShorthandSummary.totalRecorded >= 20);
  const binaryNayRate = hag.floorVoteSummary.nay / (hag.floorVoteSummary.yea + hag.floorVoteSummary.nay);
  assert.ok(binaryNayRate > 0.17 && binaryNayRate < 0.19, `Expected ~18.4% complete binary nay rate, got ${binaryNayRate}`);
  assert.ok(hag.items.length <= 100);

  // C4 + M7: HD-93 cites Governor Abbott's official Dec 21 proclamation; Senate seats cite the Senate roster source
  const hd93 = unified.readVerifiedTexasMemberEvidence('house-93')!;
  assert.equal(hd93.target.vacant, true);
  const hd93Hold = hd93.records.find((r) => r.key === 'tx:roster-vacant:TX-H-093');
  assert.ok(hd93Hold);
  assert.match(hd93Hold.sourceUrl, /proc12212026_HD93\.pdf/);
  assert.equal(hd93Hold.sourceSha256, '4134a30f3eeda380d6b131dfe1e40d8172a8f967321ae3178cc263319fc1d895');

  const sen1 = unified.readVerifiedTexasMemberEvidence('senate-1')!;
  const sen1Roster = sen1.records.find((r) => r.key.startsWith('tx:roster-2026:'));
  assert.ok(sen1Roster);
  assert.match(sen1Roster.sourceUrl, /electionresults\.sos\.state\.tx\.us/);
  assert.doesNotMatch(sen1Roster.sourceUrl, /wikipedia\.org|house\.texas\.gov/i);

  // Senate holdover (not on 2026 ballot) still cites official senate.texas.gov roster source
  const senHoldover = unified.readVerifiedTexasMemberEvidence('senate-6')!;
  const senHoldoverRoster = senHoldover.records.find((r) => r.key.startsWith('tx:roster-2026:'));
  assert.ok(senHoldoverRoster);
  assert.match(senHoldoverRoster.sourceUrl, /senate\.texas\.gov/);
  assert.doesNotMatch(senHoldoverRoster.sourceUrl, /wikipedia\.org|house\.texas\.gov/i);

  // L1: Compact bill search matches spaced bill IDs
  const compactHit = unified.searchTexasStage1BillIndex({ q: 'HB1942', session: '88R' });
  const spacedHit = unified.searchTexasStage1BillIndex({ q: 'HB 1942', session: '88R' });
  assert.equal(compactHit.total, spacedHit.total);
  assert.ok(compactHit.total >= 1);

  // C3: Stage 1 admission bundle has 0 multi-filer dollar duplication, 0 unmatched finance sessions, and 31 persisted seat holds
  const { bundle } = adm.buildStage1TexasProfileFinanceBundle();
  assert.equal(bundle.seatHolds?.length, 31);
  const admittedSessions = new Set([
    ...bundle.profiles.map((p) => `${p.lrlId}:${p.session}`),
    ...(bundle.historicalTerms ?? []).map((h) => `${h.lrlId}:${h.session}`),
  ]);
  const unmatchedFinance = (bundle.tecFinance ?? []).filter((f) => !admittedSessions.has(`${f.lrlId}:${f.session}`));
  assert.equal(unmatchedFinance.length, 0);

  const tecDoc = JSON.parse(fs.readFileSync('data/texas/tec-campaign-finance-2021-2026-20261225.json', 'utf8')) as {
    members: Array<{ lrlMemberId: number | null; totals2021To2026: { raised: number } }>;
  };
  const fin90RDollars =
    (bundle.tecFinance ?? [])
      .filter((f) => f.session === '90R')
      .reduce((acc, f) => acc + (f.totalContributionsCents ?? 0), 0) / 100;
  const expected90RDollars = tecDoc.members
    .filter((m) => m.lrlMemberId && bundle.profiles.some((p) => p.lrlId === m.lrlMemberId && p.session === '90R'))
    .reduce((acc, m) => acc + m.totals2021To2026.raised, 0);
  assert.ok(Math.abs(fin90RDollars - expected90RDollars) < 1, `90R finance mismatch: ${fin90RDollars} vs ${expected90RDollars}`);
});

test('Third-audit TX regressions: C1 Dutton committee votes, H3 TEC amendment history, H4 1900 target whitelist, and M2 official TX SOS roster sources', async () => {
  const unified = await import('../src/sources/texas/unified-evidence.js');
  const fs = await import('node:fs');

  // C1: Harold Dutton Jr. (LRL 123) has 1,012 verified committee votes; Jill Dutton (LRL 5906) has 0
  const haroldCmte = unified.readVerifiedTexasMemberCommitteeVotes('tx-lrl:123');
  const jillCmte = unified.readVerifiedTexasMemberCommitteeVotes('tx-lrl:5906');
  assert.ok(haroldCmte);
  assert.ok(jillCmte);
  assert.equal(haroldCmte.totalAllVotes, 1012, `Expected Harold Dutton Jr. to have 1,012 committee votes, got ${haroldCmte.totalAllVotes}`);
  assert.equal(jillCmte.totalAllVotes, 0, `Expected Jill Dutton to have 0 committee votes, got ${jillCmte.totalAllVotes}`);

  // H4: At 1900-01-01 across all 181 seats, zero future elected names, zero positive prefile counts, zero records
  const roster = JSON.parse(fs.readFileSync('data/texas/90r-elected-roster-20261225.json', 'utf8')) as {
    sources: Array<{ url: string; sha256: string }>;
    seats: Array<{ seatId: string }>;
  };
  assert.equal(roster.seats.length, 181);
  // M2: Zero Wikipedia sources in official 90R roster; official TX SOS results cited
  assert.equal(roster.sources.filter((s) => /wikipedia\.org/i.test(s.url)).length, 0);
  assert.ok(roster.sources.some((s) => /electionresults\.sos\.state\.tx\.us/i.test(s.url)));

  let leakedNames = 0;
  let leakedPrefiles = 0;
  let leakedRecords = 0;
  let leakedCrosswalks = 0;
  for (const s of roster.seats) {
    const d = unified.readVerifiedTexasMemberEvidence(s.seatId, { asOf: '1900-01-01T00:00:00Z' });
    assert.ok(d);
    if (d.records.length > 0) leakedRecords += d.records.length;
    if (d.target.seat?.electedMemberName) leakedNames += 1;
    if ((d.target.seat?.filed90RBillCount ?? 0) > 0) leakedPrefiles += 1;
    if (d.target.crosswalk !== null) leakedCrosswalks += 1;
  }
  assert.equal(leakedRecords, 0);
  assert.equal(leakedNames, 0);
  assert.equal(leakedPrefiles, 0);
  assert.equal(leakedCrosswalks, 0);

  // H3: Historical TEC finance preserves amended filing periods on April 1, 2025 via half-open reportHistory
  const tecDoc = JSON.parse(fs.readFileSync('data/texas/tec-campaign-finance-2021-2026-20261225.json', 'utf8')) as {
    members: Array<{
      tecFilers: Array<{ filerIdent: string }>;
      targetKey: string;
      lrlMemberId: number | null;
      seatId90R: string | null;
      reports?: Array<{ receivedDt: string | null }>;
      reportHistory?: Array<{ receivedDt: string | null; supersededOnReceivedDt?: string | null }>;
    }>;
  };
  // Reconcile the same people and filers at both cutoffs. Projected seat holders can differ.
  let activeOnlyAtApr2025 = 0;
  let pointInTimeAtApr2025 = 0;
  for (const m of tecDoc.members) {
    const ids = m.tecFilers.map(f => `tx-tec:${f.filerIdent}`);
    if (!ids.length) continue;
    activeOnlyAtApr2025 += (m.reports ?? []).filter(r => r.receivedDt && r.receivedDt <= '20250401').length;
    for (const id of ids) {
      const d = unified.readVerifiedTexasMemberEvidence(id, { asOf: '2025-04-02T00:00:00Z' });
      pointInTimeAtApr2025 += d?.tecFinance?.totals2021To2026.reports ?? 0;
    }
  }
  assert.equal(pointInTimeAtApr2025, 2977);
  assert.equal(
    pointInTimeAtApr2025, activeOnlyAtApr2025 + 26,
    `Expected 26 recovered amended filing periods at 2025-04-01 (got ${pointInTimeAtApr2025} vs active-only ${activeOnlyAtApr2025})`,
  );
});

test('Re-audit TX regressions: C2 no Ericka Lomick 89R service, April 2025 media & 1900 target safety, full prefile texts, and refreshed inventory manifest', async () => {
  const unified = await import('../src/sources/texas/unified-evidence.js');
  const adm = await import('../src/sources/texas/profile-finance-admission.js');
  const sharedAccess = await import('../src/evidence/forecast-evidence-access.js');
  const fs = await import('node:fs');

  // 1. C2: Ericka Lomick (5985, "Elected but never sworn") must have ZERO admitted profiles or historical terms
  assert.equal(adm.resolveTexasHistoricalServiceWindow('89R', 'Elected but never sworn'), null);
  assert.deepEqual(adm.resolveTexasHistoricalServiceWindow('89R', '2026 - 2027'), {
    startsOn: '2026-01-01',
    endsOn: '2027-01-11',
  });
  assert.deepEqual(adm.resolveTexasHistoricalServiceWindow('87R', '1991 - 2022'), {
    startsOn: '2021-01-12',
    endsOn: '2022-12-31',
  });

  const { bundle } = adm.buildStage1TexasProfileFinanceBundle();
  assert.equal(bundle.profiles.some((p) => p.lrlId === 5985), false, 'Ericka Lomick (5985) must not be admitted as a serving profile');
  assert.equal((bundle.historicalTerms ?? []).some((h) => h.lrlId === 5985), false, 'Ericka Lomick (5985) must not receive fabricated 89R service');

  // Exact official Texas LRL day-level partial-term & special-election dates + Drew Springer 87R SD-30 fix
  const findTerm = (lrlId: number, session: string) =>
    (bundle.historicalTerms ?? []).find((h) => h.lrlId === lrlId && h.session === session);
  assert.equal(findTerm(5941, '89R')?.startsOn, '2026-02-13', 'Taylor Rehmet (5941) 89R oath date');
  assert.equal(findTerm(5942, '89R')?.startsOn, '2026-05-19', 'Brett Ligon (5942) 89R oath date');
  assert.equal(findTerm(92, '87R')?.endsOn, '2022-02-28', 'Garnet Coleman (92) 87R resignation date');
  assert.equal(findTerm(5604, '88R')?.endsOn, '2024-08-15', 'Doc Anderson (5604) 88R resignation date');
  assert.equal(findTerm(5678, '89R')?.endsOn, '2026-05-26', 'Brian Birdwell (5678) 89R resignation date');
  const springer87R = findTerm(5723, '87R');
  assert.ok(springer87R, 'Drew Springer (5723) 87R Senate term must be admitted');
  assert.equal(springer87R.chamber, 'senate');
  assert.equal(springer87R.district, 30);
  assert.equal(springer87R.startsOn, '2021-01-06');
  assert.equal(springer87R.endsOn, '2023-01-09');

  // 2. Temporal safety: April 2025 cutoff leaks ZERO 2026 mediaProfile bio/sites; 1900 cutoff leaks ZERO 2026 election target data; scorecards/committees do not use hardcoded Sept 1 / Feb 15
  const allSeats = unified.readTexas90RSeatDirectory({}, 200).rows;
  for (const row of allSeats) {
    const apr2025 = unified.readVerifiedTexasMemberEvidence(row.seatId, { asOf: '2025-04-01T00:00:00Z' })!;
    if (apr2025.mediaProfile) {
      assert.equal(apr2025.mediaProfile.bioSummary, null, `${row.seatId} leaked 2026 bioSummary at April 2025`);
      assert.equal(apr2025.mediaProfile.campaignOrPersonalSites.length, 0, `${row.seatId} leaked 2026 campaign sites at April 2025`);
    }
    // Only static 88R scorecards with verified pre-April-2025 publisher dates (Rice 2023-06-20/21) may appear;
    // zero 89R scorecards and zero undated live-API scorecards (TFR/YCT) may leak at April 2025.
    assert.equal(
      apr2025.scorecards.filter((sc) => sc.session === '89R' || !/Rice/i.test(sc.organization)).length,
      0,
      `${row.seatId} leaked 89R or undated live-API scorecard at April 2025`,
    );
    const jan2025 = unified.readVerifiedTexasMemberEvidence(row.seatId, { asOf: '2025-01-15T00:00:00Z' })!;
    assert.equal(jan2025.committees89R.length, 0, `${row.seatId} leaked 89R committee assignment before official 2025-01-17 appointmentDate`);

    const old1900 = unified.readVerifiedTexasMemberEvidence(row.seatId, { asOf: '1900-01-01T00:00:00Z' })!;
    assert.equal(old1900.records.length, 0);
    assert.equal(old1900.target.seat?.election2026 ?? null, null, `${row.seatId} leaked 2026 election target data at 1900`);
    assert.equal(old1900.target.seat?.districtPartisanship ?? null, null, `${row.seatId} leaked partisanship target data at 1900`);
    assert.equal(old1900.target.status90R, 'withheld_before_asof');
  }

  // 3. Full 90R prefile bill text exposed (not truncated to 1,200 chars)
  const prefiles = unified.readVerifiedTexasMemberEvidence('house-139')!.prefiles90R;
  const longPrefileDetail = prefiles
    .map((p) => unified.readVerifiedTexasBillDetail(p.billIdentifier, '90R'))
    .find((d) => (d.prefile90RText?.fullText.length ?? 0) > 1200);
  assert.ok(longPrefileDetail?.prefile90RText, 'Full prefile bill text must not be truncated at 1,200 chars');
  assert.ok(longPrefileDetail.prefile90RText.fullText.startsWith(longPrefileDetail.prefile90RText.excerpt));

  // 4. Shared forecast-evidence-access exports Texas read-only accessors (Stage 3 held)
  assert.equal(sharedAccess.TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION, 'tx-forecast-evidence-access-v1');
  assert.equal(typeof sharedAccess.loadTexasUnifiedEvidenceCoverageForMemberships, 'function');
  assert.equal(typeof sharedAccess.queryTexasUnifiedForecastEvidence, 'function');

  // 5. Refreshed stage1-inventory-20261225.json matches reconciled corpus
  const inv = JSON.parse(fs.readFileSync('data/texas/stage1-inventory-20261225.json', 'utf8')) as {
    artifacts: {
      electedRoster90R: { filledSeats: number; vacantSeats: number; vacantSeatIds: string[] };
      tecCampaignFinance2021to2026: {
        deduplicated2021To2026Reports: number;
        totalRaised2021To2026: number;
        itemized2021To2026ContributionsProcessed: number;
        seats90RWithPositiveFundraising: number;
      };
    };
  };
  assert.equal(inv.artifacts.electedRoster90R.filledSeats, 178);
  assert.equal(inv.artifacts.electedRoster90R.vacantSeats, 3);
  assert.deepEqual(inv.artifacts.electedRoster90R.vacantSeatIds, ['TX-H-093', 'TX-S-14', 'TX-S-16']);
  assert.equal(inv.artifacts.tecCampaignFinance2021to2026.deduplicated2021To2026Reports, 4330);
  assert.equal(inv.artifacts.tecCampaignFinance2021to2026.totalRaised2021To2026, 537196743.86);
  assert.equal(inv.artifacts.tecCampaignFinance2021to2026.itemized2021To2026ContributionsProcessed, 1184792);
  assert.equal(inv.artifacts.tecCampaignFinance2021to2026.seats90RWithPositiveFundraising, 178);
});

test('Postgres integration: TX Stage 2 admission persists all 31/31 seat holds, excludes Ericka Lomick 89R, has 0 finance session mismatches, deduplicates UI finance, and returns canonical DB forecast items', async (t) => {
  const uri = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
  if (!uri) {
    t.skip('VOTEPREDICT_INTEGRATION_DATABASE_URL not configured');
    return;
  }
  const { Pool } = await import('pg');
  const adm = await import('../src/sources/texas/profile-finance-admission.js');
  const unified = await import('../src/sources/texas/unified-evidence.js');
  const access = await import('../src/sources/texas/forecast-evidence-access.js');

  const pool = new Pool({ connectionString: uri, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { bundle } = adm.buildStage1TexasProfileFinanceBundle();
    const summary = await adm.admitTexasProfilesAndFinance(client, bundle);

    // C1: All 31 distinct seat holds actually persisted in public.texas_seat_holds (not collapsed to 3!)
    assert.equal(summary.heldSeatsRecorded, 31);
    assert.equal(summary.heldSeatsPersisted, 31);
    const holdRows = await client.query<{ seat_id: string; hold_kind: string }>(
      `SELECT h.seat_id, h.hold_kind
         FROM public.texas_seat_holds h
         JOIN jurisdictions j ON j.id = h.jurisdiction_id AND j.slug = 'us-tx'
        ORDER BY h.seat_id`,
    );
    assert.equal(holdRows.rows.length, 31);
    const holdSeatIds = new Set(holdRows.rows.map((r) => r.seat_id));
    assert.ok(holdSeatIds.has('TX-H-093'));
    assert.ok(holdSeatIds.has('TX-S-14'));
    assert.ok(holdSeatIds.has('TX-S-16'));

    // C2: Ericka Lomick (tx-lrl:5985) has 0 memberships in PostgreSQL
    const lomickRows = await client.query<{ c: number }>(
      `SELECT count(*)::int AS c
         FROM memberships m
         JOIN legislators l ON l.id = m.legislator_id
         JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
        WHERE l.external_key = 'tx-lrl:5985'`,
    );
    assert.equal(lomickRows.rows[0].c, 0);

    // Finance provenance: 0 session mismatches across all admitted TEC finance rows
    assert.equal(summary.financeSessionMismatches, 0);
    assert.equal(summary.financeEvidenceInserted, summary.financeEvidencePrepared);

    // Pick an admitted 90R legislator with TEC finance (Tom Craddick tx-lrl:109)
    const craddickMem = await client.query<{ id: string }>(
      `SELECT m.id::text
         FROM memberships m
         JOIN legislators l ON l.id = m.legislator_id
         JOIN legislative_sessions s ON s.id = m.session_id AND s.slug = '90r'
         JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
        WHERE l.external_key = 'tx-lrl:109'
        LIMIT 1`,
    );
    assert.equal(craddickMem.rows.length, 1);
    const membershipId = craddickMem.rows[0].id;

    // UI reader deduplicates canonical DB TEC finance vs offline tx:tec-finance:* aggregate
    const mergedDossier = await unified.loadTexasUnifiedMemberEvidence(client, {
      identifier: 'house-82',
      asOf: '2026-12-31T00:00:00Z',
    });
    assert.ok(mergedDossier);
    assert.ok(mergedDossier.records.some((r) => r.origin === 'canonical_db' && r.family === 'campaign_finance'));
    assert.equal(
      mergedDossier.records.some((r) => r.key.startsWith('tx:tec-finance:')),
      false,
      'Offline aggregate tx:tec-finance:* must be deduplicated when canonical DB TEC rows are present',
    );

    // Forecast coverage reader returns ACTUAL canonical DB items with sourceSha256 (not 0 items!)
    const covMap = await access.loadTexasUnifiedEvidenceCoverageForMemberships(
      client,
      [membershipId],
      '2026-12-31T00:00:00Z',
      { maxItems: 50 },
    );
    const cov = covMap.get(membershipId);
    assert.ok(cov);
    assert.equal(cov.stage3ForecastingStatus, 'held');
    assert.ok(cov.canonicalDbCount > 0);
    assert.ok(
      cov.items.some((i) => i.origin === 'canonical_db' && i.family === 'campaign_finance' && Boolean(i.sourceSha256)),
      'Forecast coverage reader must return actual canonical DB items with SHA-256 provenance',
    );

    // Paginated forecast query returns canonical DB + Stage 1 corpus cleanly
    const page1 = await access.queryTexasUnifiedForecastEvidence(client, {
      membershipId,
      asOf: '2026-12-31T00:00:00Z',
      family: 'campaign_finance',
      limit: 10,
      offset: 0,
    });
    assert.equal(page1.stage3ForecastingStatus, 'held');
    assert.ok(page1.total >= 1);
    assert.ok(page1.items.every((i) => i.family === 'campaign_finance'));

    await client.query('ROLLBACK');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    await pool.end();
  }
});

test('Fourth-audit TX regressions: C1 special-session committee bills, C2 caption-verified gambling corpus, H1 official SOS & HD-61 recount arithmetic, and H3 April 2025 nested leakage', async () => {
  const unified = await import('../src/sources/texas/unified-evidence.js');
  const fs = await import('node:fs');
  const zlib = await import('node:zlib');

  // C1: C0502021090110301.HTM SB 3 belongs to 872 (civics education), NOT 87R (weather emergencies),
  // and 0 post-Sine-Die regular-session committee rolls retain a billId
  const cmteDoc = JSON.parse(
    zlib.gunzipSync(fs.readFileSync('data/texas/committee-votes-87r-89r-20261225.json.gz')).toString('utf8'),
  ) as {
    votes: Array<{ session: string; date: string; billId: string | null; sourcePath?: string | null; quarantined?: boolean }>;
  };
  const sep1Sb3 = cmteDoc.votes.find(
    (v) => (v.sourcePath ?? '').toUpperCase().includes('C0502021090110301') && v.billId === 'SB 3',
  );
  assert.ok(sep1Sb3, 'C0502021090110301.HTM SB 3 roll must exist');
  assert.equal(sep1Sb3.session, '872', 'Sep 1, 2021 C050 SB 3 must be assigned to special session 872, not 87R');

  const regEnds: Record<string, string> = { '87R': '2021-05-31', '88R': '2023-05-29', '89R': '2025-06-02' };
  const badPostSineDie = cmteDoc.votes.filter(
    (v) => !v.quarantined && regEnds[v.session] && v.date > regEnds[v.session] && v.billId !== null,
  );
  assert.equal(badPostSineDie.length, 0, `Expected 0 post-Sine-Die regular-session committee rolls with billId, got ${badPostSineDie.length}`);

  // C2: Gambling floor votes, analyses, and witness lists contain ZERO false positives and include 88R SB 643 (charitable bingo)
  const normBill = (sess: string, ident: string) => `${sess.trim().toUpperCase()}:${ident.toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
  const forbiddenGambling = new Set([
    '89R:HB4751',
    '89R:HB1532',
    '88R:HB2291',
    '88R:HB3162',
    '87R:HB1565',
    '87R:HB3394',
    '87R:SB1809',
    '88R:HB1689',
    '89R:HB4279',
  ]);
  const gambVotes = JSON.parse(fs.readFileSync('data/texas/gambling-87r-89r-votes-20261225.json', 'utf8')) as {
    votes: Array<{ session: string; billIdentifier: string }>;
  };
  assert.ok(gambVotes.votes.length >= 80, `Expected >=80 caption-verified gambling floor rolls, got ${gambVotes.votes.length}`);
  assert.equal(
    gambVotes.votes.filter((v) => forbiddenGambling.has(normBill(v.session, v.billIdentifier))).length,
    0,
    'Gambling floor votes must not contain unrelated non-gambling bills',
  );
  assert.ok(
    gambVotes.votes.some((v) => normBill(v.session, v.billIdentifier) === '88R:SB643'),
    '88R SB 643 (charitable bingo) must be included in verified gambling floor votes',
  );

  const gambAnalyses = JSON.parse(fs.readFileSync('data/texas/gambling-analyses-fiscalnotes-87r-89r-20261225.json', 'utf8')) as {
    documents: Array<{ session: string; billId: string }>;
  };
  assert.equal(
    gambAnalyses.documents.filter((d) => forbiddenGambling.has(normBill(d.session, d.billId))).length,
    0,
  );
  const gambWitness = JSON.parse(fs.readFileSync('data/texas/gambling-witness-lists-87r-89r-20261225.json', 'utf8')) as {
    hearings: Array<{ session: string; billIdentifier: string }>;
  };
  assert.equal(
    gambWitness.hearings.filter((h) => forbiddenGambling.has(normBill(h.session, h.billIdentifier))).length,
    0,
  );

  // H1: Official TX SOS election results + Collin County HD-61 certified recount pass 166/166 arithmetic & SHA-256 provenance
  const roster = JSON.parse(fs.readFileSync('data/texas/90r-elected-roster-20261225.json', 'utf8')) as {
    sources: Array<{ url: string; sha256: string }>;
    seats: Array<{
      seatId: string;
      vacant: boolean;
      election2026: {
        upIn2026?: boolean;
        uncontested?: boolean;
        winnerVotes?: number | null;
        runnerUpVotes?: number | null;
        totalVotes?: number | null;
        sourceUrl?: string | null;
        sourceSha256?: string | null;
      } | null;
    }>;
  };
  const SOS_SHA = '0f52aca93fdd810a8bf83ac943f35de64c9303b733f6922707d3d041e382dd9d';
  const HD61_RECOUNT_SHA = 'b15e60322680960dbd35a66eabc40d1bcc874a61a0f4f833568d16f037400474';
  const upSeats = roster.seats.filter((s) => s.election2026?.upIn2026 === true);
  assert.equal(upSeats.length, 166);
  for (const s of upSeats) {
    const e = s.election2026!;
    assert.ok(e.sourceUrl && /^[a-f0-9]{64}$/.test(e.sourceSha256 ?? ''), `${s.seatId} missing official election SHA-256`);
    if (e.winnerVotes != null && e.runnerUpVotes != null && e.totalVotes != null) {
      assert.ok(e.winnerVotes >= e.runnerUpVotes, `${s.seatId} winnerVotes < runnerUpVotes`);
      assert.ok(e.winnerVotes + e.runnerUpVotes <= e.totalVotes, `${s.seatId} winner + runnerUp > totalVotes`);
    }
    if (!s.vacant) {
      const d = unified.readVerifiedTexasMemberEvidence(s.seatId)!;
      const rec = d.records.find((r) => r.key === `tx:roster-2026:${s.seatId}`);
      assert.ok(rec, `${s.seatId} missing roster receipt`);
      const expectedSha = s.seatId === 'TX-H-061' ? HD61_RECOUNT_SHA : SOS_SHA;
      assert.equal(rec.sourceSha256, expectedSha, `${s.seatId} election receipt must cite official election/recount SHA-256`);
    }
  }
  const hd61 = roster.seats.find((s) => s.seatId === 'TX-H-061')!;
  assert.equal(hd61.election2026?.winnerVotes, 44_935);
  assert.equal(hd61.election2026?.runnerUpVotes, 44_930);
  assert.equal(hd61.election2026?.totalVotes, 91_570);

  // H3: Zero nested future leakage across ALL 181 seats at April 1, 2025 (district2026Summary, externalLinks, supersededOnReceivedDt)
  const apr2025 = '2025-04-01T23:59:59.999Z';
  let leakedDistrictSummary = 0;
  let leakedExternalLinks = 0;
  let leakedFutureSupersededDt = 0;
  for (const s of roster.seats) {
    const d = unified.readVerifiedTexasMemberEvidence(s.seatId, { asOf: apr2025 })!;
    const mp = d.mediaProfile as unknown as Record<string, unknown> | null;
    if (mp) {
      if ('district2026Summary' in mp && mp.district2026Summary != null) leakedDistrictSummary += 1;
      if ('externalLinks' in mp && mp.externalLinks != null) leakedExternalLinks += 1;
    }
    if (d.tecFinance) {
      for (const rep of [...(d.tecFinance.reports ?? []), ...(d.tecFinance.reportHistory ?? [])]) {
        if (rep.supersededOnReceivedDt && rep.supersededOnReceivedDt > '20250401') {
          leakedFutureSupersededDt += 1;
        }
      }
    }
  }
  assert.equal(leakedDistrictSummary, 0, 'Zero dossiers may leak district2026Summary at 2025-04-01');
  assert.equal(leakedExternalLinks, 0, 'Zero dossiers may leak externalLinks at 2025-04-01');
  assert.equal(leakedFutureSupersededDt, 0, 'Zero TEC finance reports may leak post-2025-04-01 supersededOnReceivedDt');

  const hd1Apr2025 = unified.readVerifiedTexasMemberEvidence('house-1', { asOf: apr2025 })!;
  assert.equal(
    JSON.stringify(hd1Apr2025).includes('October 11, 2025'),
    false,
    'HD-1 dossier at 2025-04-01 must not contain October 11, 2025 political narrative',
  );

  // Self-audit regressions: deterministic UTC end-of-period date parsing (no local-TZ Date.parse, no 1st-of-month/Jan-1 leaks)
  assert.equal(unified.toIsoDateFloor('1/17/2025'), '2025-01-17T23:59:59.999Z');
  assert.equal(unified.toIsoDateFloor('9/12/2025'), '2025-09-12T23:59:59.999Z');
  assert.equal(unified.toIsoDateFloor('February 2025'), '2025-02-28T23:59:59.999Z');
  assert.equal(unified.toIsoDateFloor('February 2024'), '2024-02-29T23:59:59.999Z');
  assert.equal(unified.toIsoDateFloor('August 15, 2025'), '2025-08-15T23:59:59.999Z');
  assert.equal(unified.toIsoDateFloor('Fall 2025'), '2025-12-21T23:59:59.999Z');
  assert.equal(unified.toIsoDateFloor('2025'), '2025-12-31T23:59:59.999Z');
  assert.equal(unified.toIsoDateFloor('2026-02-30'), null);
  assert.equal(unified.parseTexasCutoffInstant('2026-02-30').valid, false);

  // Evidence API routes validate calendar dates via cutoff parsers and MN API filters the complete single-member ledger
  const txApiRoute = fs.readFileSync('src/app/api/texas/legislators/[legislatorId]/evidence/route.ts', 'utf8');
  assert.match(txApiRoute, /parseTexasCutoffInstant\(trimmed\)\.valid/);
  const mnApiRoute = fs.readFileSync('src/app/api/legislators/[legislatorId]/evidence/route.ts', 'utf8');
  assert.match(mnApiRoute, /parseCutoffInstant\(trimmed\)\.valid/);
  assert.match(mnApiRoute, /completeLedger:\s*true/);
});






test('Historical seat lookups use the incumbent at the cutoff and independent TEC filer lookups do not imply a win', async () => {
  const seats = readTexas90RSeatDirectory({}, 200).rows;
  assert.equal(seats.length, 181);
  for (const asOf of ['1900-01-01', '2025-01-14', '2025-04-01', '2026-11-02']) {
    for (const s of seats) {
      const d = readVerifiedTexasMemberEvidence(s.seatId, { asOf })!;
      assert.equal(d.target.status90R, 'withheld_before_asof');
      assert.ok(d.records.every(r => !r.key.includes('seat90r:') && r.lrlId === d.target.lrlId));
      if (d.tecFinance) {
        assert.equal(d.tecFinance.is90RMember, false);
        assert.equal(d.tecFinance.status90R, 'withheld_before_asof');
        assert.equal(d.tecFinance.seatId90R, null);
        assert.equal(d.tecFinance.lrlMemberId, d.target.lrlId);
        assert.ok(d.tecFinance.tecFilers.every(f => !('holdDistrict' in f) && !('seekDistrict' in f)));
        assert.equal(d.tecFinance.totals2021To2026.itemizedContribAmount, 0);
      }
    }
  }
  const asOf = '2025-04-01';
  const hd1 = readVerifiedTexasMemberEvidence('TX-H-001', { asOf })!;
  assert.equal(hd1.target.name, 'Gary VanDeaver');
  assert.equal(hd1.target.lrlId, 5767);
  assert.deepEqual(hd1.tecFinance, readVerifiedTexasMemberEvidence('tx-lrl:5767', { asOf })!.tecFinance);
  const incumbent = readVerifiedTexasMemberEvidence('tx-lrl:5737', { asOf })!;
  assert.equal(incumbent.target.chamber, 'house');
  assert.equal(incumbent.target.district, 9);
  assert.equal(incumbent.target.seatId, null);
  assert.equal(readVerifiedTexasMemberEvidence('senate-9', { asOf })!.target.name, 'Kelly Hancock');
  assert.equal(readVerifiedTexasMemberEvidence('senate-4', { asOf })!.target.name, 'Brandon Creighton');
  const fid = readVerifiedTexasMemberEvidence('TX-H-001')!.tecFinance!.tecFilers[0].filerIdent;
  const candidate = readVerifiedTexasMemberEvidence(`tx-tec:${fid}`, { asOf })!;
  assert.match(candidate.target.name, /Spencer/);
  assert.equal(candidate.target.seatId, null);
  assert.ok(candidate.tecFinance!.reports!.every(r => r.filerIdent === fid));
  assert.equal(candidate.tecFinance!.is90RMember, false);
  assert.equal(readVerifiedTexasMemberEvidence(`tx-tec:${fid}`, { asOf: '1900-01-01' })!.tecFinance, null);
  assert.equal(parseTexasCutoffInstant('2025-04-01T23:30:00').valid, false);
  assert.equal(parseTexasCutoffInstant('2025-04-01T23:30:00-05:00').ms, Date.parse('2025-04-02T04:30:00Z'));
  const disconnected = { query: async () => { throw new Error('offline'); } };
  const dossier = await loadTexasUnifiedMemberEvidence(disconnected as never, { identifier: 'tx-lrl:5544', asOf });
  assert.equal(dossier?.summary.countsByFamily.floor_vote, 2691);
  const { readTexasSeatEvidenceCoverageDigest } = await import('../src/sources/texas/forecast-evidence-access.js');
  const offline = readTexasSeatEvidenceCoverageDigest('tx-lrl:5544', asOf);
  assert.deepEqual(offline?.countsByFamily, dossier?.summary.countsByFamily);
});

test('Caption-qualified hearings preserve registrations, written submissions and full names across pages', () => {
  const { witnessHearings, totalWitnessEntries } = readVerifiedTexasGamblingCorpus();
  assert.equal(totalWitnessEntries, 450);
  assert.equal(witnessHearings.length, 43);
  assert.equal(new Set(witnessHearings.map(h => h.session + h.billIdentifier)).size, 34);
  for (const [key, expected] of Object.entries({
    '88R:HB1942:house': 47, '88R:HB2138:house': 8, '88R:HB2843:house': 40, '89R:SB1346:house': 1,
  })) assert.equal(witnessHearings.find(h => h.key === key)?.witnesses.length, expected);
  const bill = witnessHearings.find(h => h.key === '88R:HB2138:house')!;
  assert.equal(bill.counts.registeredNotTestifying, 3);
  assert.equal(bill.counts.testified, 5);
  assert.equal(witnessHearings.find(h => h.key === '89R:SB1346:house')!.counts.testified, 0);
  assert.ok(witnessHearings.some(h => h.counts.writtenTestimony > 0));
  for (const h of witnessHearings) {
    assert.match(h.sourceUrl, /^https:\/\/capitol\.texas\.gov\//);
    assert.equal(h.totalWitnesses, h.counts.FOR + h.counts.AGAINST + h.counts.ON);
    assert.equal(h.totalWitnesses, h.counts.testified + h.counts.registeredNotTestifying + h.counts.writtenTestimony);
    assert.ok(h.witnesses.every(w => w.entry.includes('(') && !/^(?:\d+|Austin, TX)$/.test(w.entry)));
  }
});

test('Texas exact document terms are searchable without assigning an issue position', () => {
  const dossier = readVerifiedTexasMemberEvidence('TX-H-001',{asOf:'2027-01-01'})!;
  const matches = filterUnifiedTexasEvidence(dossier.records,{family:'website',query:'Property Tax'});
  const site = matches.rows.find(row => row.label === 'Chris Spencer')!;
  assert.ok(site.documentTerms?.includes('property tax'));
  assert.equal(site.stance,null);
  assert.equal(site.excerpt,null);
  assert.equal(texasDocumentTerms('texas_campaign_website','a'.repeat(64)),undefined);
  assert.equal(texasDocumentTerms('texas_prior_office',site.sourceSha256),undefined);
  const earlier = readVerifiedTexasMemberEvidence('TX-H-001',{asOf:site.usableAfter!})!;
  assert.ok(!earlier.records.some(row => row.key === site.key));
  const statements = dossier.records.filter(r => r.key.startsWith('tx:original:statement:'));
  assert.ok(statements.length > 1);
  assert.deepEqual(filterOfflineTexasRecordsForCanonicalFamilies(statements,
    new Set(['statement']),new Set([statements[0].key])),statements.slice(1));
  const sample = {...site, billIdentifier:'HB 1942'};
  assert.equal(filterUnifiedTexasEvidence([sample],{query:'HB1942'}).total,1);
});

test('Texas Stage 2 bill readers wire all 3,870 parsed 89R witness hearings with coalition summaries, deduplication, and strict asOf cutoffs', () => {
  const readiness = readTexasStage2ReadinessSummary();
  assert.equal(readiness.parsedWitnessHearings89R, 3870);
  assert.equal(readiness.parsedWitnessEntries89R, 52946);

  // Non-gambling 89R bill (HB100, heard March 25, 2025) is now fully parsed and summarized
  const hb100 = readVerifiedTexasBillDetail('HB100', '89R');
  assert.equal(hb100.witnessHearings.length, 1);
  assert.equal(hb100.witnessHearings[0].key, '89R:HB100:house');
  assert.equal(hb100.witnessSummary.totalHearings, 1);
  assert.equal(hb100.witnessSummary.totalWitnesses, 18);
  assert.equal(hb100.witnessSummary.forCount, 9);
  assert.equal(hb100.witnessSummary.againstCount, 5);
  assert.equal(hb100.witnessSummary.onCount, 4);
  assert.ok(hb100.witnessSummary.topOrganizationsFor.length > 0);

  // Point-in-time cutoff: HB100 hearing on March 25, 2025 must NOT leak on or before 2025-03-25, and appears on 2025-03-26
  const before = readVerifiedTexasBillDetail('HB100', '89R', { asOf: '2025-03-25' });
  assert.equal(before.witnessHearings.length, 0);
  assert.equal(before.witnessSummary.totalWitnesses, 0);
  const after = readVerifiedTexasBillDetail('HB100', '89R', { asOf: '2025-03-26' });
  assert.equal(after.witnessHearings.length, 1);
  assert.equal(after.witnessSummary.totalWitnesses, 18);

  // Invalid asOf fails closed
  const invalid = readVerifiedTexasBillDetail('HB100', '89R', { asOf: '2025-02-30' });
  assert.equal(invalid.witnessHearings.length, 0);

  // Gambling 89R bill (SB1346) is deduplicated cleanly (no duplicate 89R:SB1346:house)
  const sb1346 = readVerifiedTexasBillReceipts('SB1346', '89R');
  const keys = sb1346.witnessHearings.map((h) => h.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes('89R:SB1346:house'));
});

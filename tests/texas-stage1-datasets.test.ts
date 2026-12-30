import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SHA256_RE = /^[a-f0-9]{64}$/;

function readJson<T>(relPath: string): T {
  return JSON.parse(readFileSync(path.join(REPO_ROOT, relPath), 'utf8')) as T;
}

test('Texas Stage 1 90R prefiles dataset has verified official FTP provenance and gambling coverage', () => {
  const prefiles = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    session: string;
    sources: Array<{ url: string; sha256: string; bytes: number; parsedBillCount: number }>;
    summary: { totalBills: number; byChamber: { house: number; senate: number }; gamblingPrefileCount: number };
    gamblingBills: Array<{ billIdentifier: string; authors: string[]; caption: string }>;
    bills: Array<{ billIdentifier: string; sourceUrl: string }>;
  }>('data/texas/90r-prefiles-20261225.json');

  assert.equal(prefiles.schemaVersion, 'texas-stage1-90r-prefiles-v1');
  assert.equal(prefiles.jurisdiction, 'us-tx');
  assert.equal(prefiles.session, '90R');
  assert.ok(prefiles.sources.length >= 3);
  for (const src of prefiles.sources) {
    assert.match(src.sha256, SHA256_RE);
    assert.ok(src.bytes > 0);
  }
  assert.equal(prefiles.bills.length, prefiles.summary.totalBills);
  assert.ok(prefiles.summary.totalBills >= 2000);
  assert.ok(prefiles.summary.byChamber.house >= 1500);
  assert.ok(prefiles.summary.byChamber.senate >= 500);
  assert.ok(prefiles.summary.gamblingPrefileCount >= 10);
  assert.ok(prefiles.gamblingBills.some((b) => b.billIdentifier === 'HJR52'));
  assert.ok(prefiles.gamblingBills.some((b) => b.billIdentifier === 'SJR11'));
});

test('Texas Stage 1 official member websites dataset covers all 181 House and Senate seats with zero fetch errors', () => {
  const members = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    summary: {
      totalMembers: number;
      houseMembers: number;
      senateMembers: number;
      fetchErrors: number;
      senatePressReleaseLinks: number;
      membersWithBiographies: number;
    };
    members: Array<{
      chamber: string;
      district: number;
      officialPageUrl: string;
      officialPageSha256: string;
    }>;
  }>('data/texas/official-member-websites-20261225.json');

  assert.equal(members.schemaVersion, 'texas-stage1-official-member-websites-v1');
  assert.equal(members.jurisdiction, 'us-tx');
  assert.equal(members.summary.totalMembers, 181);
  assert.equal(members.summary.houseMembers, 150);
  assert.equal(members.summary.senateMembers, 31);
  assert.equal(members.summary.fetchErrors, 0);
  assert.ok(members.summary.senatePressReleaseLinks >= 200);
  assert.ok(members.summary.membersWithBiographies >= 140);
  assert.equal(members.members.length, 181);
  for (const m of members.members) {
    assert.match(m.officialPageSha256, SHA256_RE);
    assert.match(m.officialPageUrl, /^https:\/\/(?:house|senate)\.texas\.gov\//);
  }
});

test('Texas Stage 1 89R committee rosters dataset covers all 80 House and Senate committees', () => {
  const rosters = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    summary: {
      totalCommittees: number;
      houseCommittees: number;
      senateCommittees: number;
      totalAssignments: number;
      fetchErrors: number;
    };
    committees: Array<{ sourceSha256: string; members: Array<{ role: string; name: string }> }>;
  }>('data/texas/89r-committee-rosters-20261225.json');

  assert.equal(rosters.schemaVersion, 'texas-stage1-89r-committee-rosters-v1');
  assert.equal(rosters.jurisdiction, 'us-tx');
  assert.equal(rosters.summary.totalCommittees, 80);
  assert.equal(rosters.summary.houseCommittees, 54);
  assert.equal(rosters.summary.senateCommittees, 26);
  assert.equal(rosters.summary.fetchErrors, 0);
  assert.ok(rosters.summary.totalAssignments >= 700);
  for (const c of rosters.committees) {
    assert.match(c.sourceSha256, SHA256_RE);
  }
});

test('Texas Stage 1 87R-89R floor vote manifest & gzipped shards pass SHA-256, tally verification, and zero-fabrication invariants', () => {
  const manifest = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    totals: {
      journalFilesFetched: number;
      fetchErrors: number;
      totalRollCalls: number;
      namedRollCalls: number;
      tallyVerifiedRollCalls: number;
      dissentOnlyPrintedRolls: number;
      effectiveTallyVerifiedRollCalls: number;
      effectiveTallyVerificationRate: number;
      individualMemberChoices: number;
    };
    shards: Array<{
      session: string;
      chamber: string;
      shardFile: string;
      shardSha256: string;
      totalRollCalls: number;
      namedRollCalls: number;
      tallyVerifiedRollCalls: number;
      tallyVerificationRate: number;
      dissentOnlyPrintedRolls: number;
      effectiveTallyVerificationRate: number;
    }>;
  }>('data/texas/votes/manifest-87r-89r-20261225.json');

  assert.equal(manifest.schemaVersion, 'texas-stage1-floor-votes-manifest-v1');
  assert.equal(manifest.jurisdiction, 'us-tx');
  assert.equal(manifest.totals.journalFilesFetched, 521);
  assert.equal(manifest.totals.fetchErrors, 0);
  assert.ok(manifest.totals.totalRollCalls >= 16000);
  assert.ok(manifest.totals.namedRollCalls >= 11000);
  assert.equal(manifest.totals.dissentOnlyPrintedRolls, 469);
  assert.equal(manifest.totals.effectiveTallyVerifiedRollCalls, manifest.totals.namedRollCalls);
  assert.equal(manifest.totals.effectiveTallyVerificationRate, 1.0);
  assert.ok(manifest.totals.individualMemberChoices >= 1200000);
  assert.equal(manifest.shards.length, 6);

  for (const shard of manifest.shards) {
    // House journals must maintain 100% strict tally verification; Senate journals must achieve 100% effective verification once shorthand dissent-only rolls are tagged
    if (shard.chamber === 'house') {
      assert.equal(shard.tallyVerificationRate, 1.0, `${shard.session} House must be 100% tally verified`);
    }
    assert.equal(shard.effectiveTallyVerificationRate, 1.0, `${shard.session} ${shard.chamber} must be 100% effectively verified`);
    const rawGz = readFileSync(path.join(REPO_ROOT, shard.shardFile));
    const actualSha = createHash('sha256').update(rawGz).digest('hex');
    assert.equal(actualSha, shard.shardSha256, `Shard SHA-256 mismatch for ${shard.shardFile}`);

    const parsed = JSON.parse(gunzipSync(rawGz).toString('utf8')) as {
      votes: Array<{
        namedVotesPrinted: boolean;
        dissentOnlyPrinted?: boolean;
        yeas: string[];
        nays: string[];
        presentNotVoting: string[];
      }>;
    };
    assert.equal(parsed.votes.length, shard.totalRollCalls);
    // Zero-fabrication invariant: unanimous votes without printed member lists and Senate shorthand dissent-only votes must never synthesize Yea names
    for (const v of parsed.votes) {
      if (!v.namedVotesPrinted) {
        assert.equal(v.yeas.length, 0);
        assert.equal(v.nays.length, 0);
        assert.equal(v.presentNotVoting.length, 0);
      }
      if (v.dissentOnlyPrinted) {
        assert.equal(v.yeas.length, 0, 'Zero-fabrication invariant violated on Senate shorthand dissent-only roll');
      }
    }
  }
});

test('Texas Stage 1 87R-89R gambling floor votes dataset captures key casino, sports-betting, and lottery roll calls', () => {
  const gambling = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    summary: {
      totalRollCalls: number;
      namedRollCalls: number;
      individualMemberChoices: number;
      distinctBills: string[];
    };
  }>('data/texas/gambling-87r-89r-votes-20261225.json');

  assert.equal(gambling.schemaVersion, 'texas-stage1-gambling-votes-87r-89r-v1');
  assert.equal(gambling.jurisdiction, 'us-tx');
  assert.ok(gambling.summary.totalRollCalls >= 50);
  assert.ok(gambling.summary.individualMemberChoices >= 5000);
  assert.ok(gambling.summary.distinctBills.includes('88R:HJR102'));
  assert.ok(gambling.summary.distinctBills.includes('88R:HB1942'));
  assert.ok(gambling.summary.distinctBills.includes('88R:SB643'));
  assert.ok(gambling.summary.distinctBills.includes('89R:SB28'));
});

test('Texas Stage 1 deterministic identity crosswalk resolves 100% of all 1,226,241 official floor ballot choices', () => {
  const cw = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    lrlRosterSources: Array<{ session: string; sha256: string; memberCount: number }>;
    summary: {
      totalUniqueMembers: number;
      officialWebsitesMatched: number;
      committee89RAssignmentsMatched: number;
      totalFloorBallotChoicesChecked: number;
      resolvedFloorBallotChoices: number;
      overallBallotResolutionRate: number;
      unresolvedPrintedNameCount: number;
    };
    members: Array<{ lrlMemberId: number; fullName: string }>;
  }>('data/texas/identity-crosswalk-20261225.json');

  assert.equal(cw.schemaVersion, 'texas-stage1-identity-crosswalk-v1');
  assert.equal(cw.jurisdiction, 'us-tx');
  assert.equal(cw.lrlRosterSources.length, 3);
  for (const src of cw.lrlRosterSources) {
    assert.match(src.sha256, SHA256_RE);
    assert.ok(src.memberCount >= 180);
  }
  assert.equal(cw.summary.officialWebsitesMatched, 181);
  assert.ok(cw.summary.committee89RAssignmentsMatched >= 700);
  assert.equal(cw.summary.resolvedFloorBallotChoices, cw.summary.totalFloorBallotChoicesChecked);
  assert.equal(cw.summary.overallBallotResolutionRate, 1.0);
  assert.equal(cw.summary.unresolvedPrintedNameCount, 0);
  assert.equal(cw.members.length, cw.summary.totalUniqueMembers);
});

test('Texas Stage 1 bill-history recovery closes all 721 remaining 86R-89R histories to 100%', () => {
  const manifest = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    shardFile: string;
    shardSha256: string;
    summary: {
      targetsAttempted: number;
      recoveredTotal: number;
      failedTotal: number;
      cumulative87Rto89RComplete: number;
      cumulative87Rto89RTotal: number;
      cumulative86RComplete: number;
      cumulative86RTotal: number;
    };
  }>('data/texas/bill-histories-recovery-manifest-20261225.json');

  assert.equal(manifest.schemaVersion, 'texas-stage1-bill-histories-recovery-manifest-v1');
  assert.equal(manifest.jurisdiction, 'us-tx');
  assert.equal(manifest.summary.targetsAttempted, 721);
  assert.equal(manifest.summary.recoveredTotal, 721);
  assert.equal(manifest.summary.failedTotal, 0);
  assert.equal(manifest.summary.cumulative87Rto89RComplete, manifest.summary.cumulative87Rto89RTotal);
  assert.equal(manifest.summary.cumulative86RComplete, manifest.summary.cumulative86RTotal);

  const rawGz = readFileSync(path.join(REPO_ROOT, manifest.shardFile));
  assert.equal(createHash('sha256').update(rawGz).digest('hex'), manifest.shardSha256);
  const parsed = JSON.parse(gunzipSync(rawGz).toString('utf8')) as {
    bills: Array<{ session: string; bill: string; sourceSha256: string }>;
  };
  assert.equal(parsed.bills.length, 721);
  for (const b of parsed.bills) {
    assert.match(b.sourceSha256, SHA256_RE);
  }
});

test('Texas Stage 1 87R-89R multi-publisher scorecards (5 publishers) achieve 100% LRL linkage', () => {
  const sc = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    sources: Array<{ sha256: string; rowCount: number }>;
    summary: {
      totalScoreEntries: number;
      publisherCount: number;
      riceMarkJones89RCount: number;
      riceMarkJones88RCount: number;
      texasAllianceForLife89RCount: number;
      texansForFiscalResponsibilityCount: number;
      youngConservativesOfTexasCount: number;
      environmentTexas89RCount: number;
      lrlLinkedEntries: number;
      lrlLinkRate: number;
      uniqueLrlMembersScored: number;
    };
  }>('data/texas/scorecards-88r-89r-20261225.json');

  assert.equal(sc.schemaVersion, 'texas-stage1-scorecards-87r-89r-v2');
  assert.equal(sc.jurisdiction, 'us-tx');
  assert.equal(sc.sources.length, 16);
  for (const src of sc.sources) {
    assert.match(src.sha256, SHA256_RE);
    assert.ok(src.rowCount > 0);
  }
  assert.equal(sc.summary.publisherCount, 5);
  assert.ok(sc.summary.totalScoreEntries >= 1800);
  assert.equal(sc.summary.riceMarkJones89RCount, 180);
  assert.ok(sc.summary.riceMarkJones88RCount >= 175);
  assert.ok(sc.summary.texasAllianceForLife89RCount >= 175);
  assert.ok(sc.summary.texansForFiscalResponsibilityCount >= 530);
  assert.ok(sc.summary.youngConservativesOfTexasCount >= 530);
  assert.ok(sc.summary.environmentTexas89RCount >= 175);
  assert.equal(sc.summary.lrlLinkedEntries, sc.summary.totalScoreEntries);
  assert.equal(sc.summary.lrlLinkRate, 1.0);
  assert.ok(sc.summary.uniqueLrlMembersScored >= 240);
});

test('Texas Stage 1 87R-89R gambling committee witness lists have verified SHA-256 provenance', () => {
  const wl = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    summary: {
      witnessListFilesCollected: number;
      distinctBillsWithHearings: number;
      totalWitnessEntries: number;
    };
    hearings: Array<{ sourceSha256: string; totalWitnesses: number }>;
  }>('data/texas/gambling-witness-lists-87r-89r-20261225.json');

  assert.equal(wl.schemaVersion, 'texas-stage1-gambling-witness-lists-v1');
  assert.equal(wl.jurisdiction, 'us-tx');
  assert.ok(wl.summary.witnessListFilesCollected >= 9);
  assert.ok(wl.summary.distinctBillsWithHearings >= 7);
  assert.ok(wl.summary.totalWitnessEntries >= 70);
  for (const h of wl.hearings) {
    assert.match(h.sourceSha256, SHA256_RE);
  }
});

test('Texas Stage 1 district elections & partisanship covers all 181 PLANH2316/PLANS2168 districts across 2020-2024', () => {
  const de = readJson<{
    schemaVersion: string;
    plans: { house: string; senate: string };
    coverage: {
      totalDistricts: number;
      houseDistricts: number;
      senateDistricts: number;
      electionYears: number[];
      sourceFiles: number;
    };
    sources: Array<{ sha256: string; bytes: number; districtCount: number }>;
    districts: Array<{
      chamber: string;
      district: number;
      partisanship: {
        pres2024RepMinusDemPct: number | null;
        gov2022RepMinusDemPct: number | null;
        pres2020RepMinusDemPct: number | null;
        partisanBand: string | null;
      };
    }>;
  }>('data/texas/district-elections-partisanship-20261225.json');

  assert.equal(de.schemaVersion, 'tx-stage1-district-elections-v1');
  assert.equal(de.plans.house, 'PLANH2316');
  assert.equal(de.plans.senate, 'PLANS2168');
  assert.equal(de.coverage.totalDistricts, 181);
  assert.equal(de.coverage.houseDistricts, 150);
  assert.equal(de.coverage.senateDistricts, 31);
  assert.deepEqual(de.coverage.electionYears, [2020, 2022, 2024]);
  assert.equal(de.sources.length, 6);
  for (const src of de.sources) {
    assert.match(src.sha256, SHA256_RE);
    assert.ok(src.bytes > 10000);
  }
  assert.equal(de.districts.length, 181);
  for (const d of de.districts) {
    assert.notEqual(d.partisanship.pres2024RepMinusDemPct, null);
    assert.notEqual(d.partisanship.gov2022RepMinusDemPct, null);
    assert.notEqual(d.partisanship.pres2020RepMinusDemPct, null);
    assert.ok(d.partisanship.partisanBand);
  }
});

test('Texas Stage 1 90th Legislature elected roster covers all 181 seats with verified flips, vacancies, and LRL linkage', () => {
  const roster = readJson<{
    schemaVersion: string;
    session: string;
    sources: Array<{ sha256: string; bytes: number }>;
    summary: {
      totalSeats: number;
      house: { total: number; democratic: number; republican: number; vacant: number; returningPriorLegislators: number; flippedSeatsVs89R: number; lrlLinked: number };
      senate: { total: number; republican: number; democratic: number; vacant: number; lrlLinked: number };
    };
    seats: Array<{
      seatId: string;
      electedMemberName: string | null;
      status: string;
      vacant: boolean;
      vacancyProclamation?: { url: string; sha256: string; issuedOn: string };
      prior89RMember: { lrlMemberId: number } | null;
      districtPartisanship: { pres2024RepMinusDemPct: number } | null;
    }>;
  }>('data/texas/90r-elected-roster-20261225.json');

  assert.equal(roster.schemaVersion, 'tx-stage1-90r-elected-roster-v1');
  assert.equal(roster.session, '90R');
  assert.equal(roster.summary.totalSeats, 181);
  assert.equal(roster.summary.house.total, 150);
  assert.equal(roster.summary.house.democratic, 82);
  assert.equal(roster.summary.house.republican, 67);
  assert.equal(roster.summary.house.vacant, 1);
  assert.equal(roster.summary.house.returningPriorLegislators, 0);
  assert.equal(roster.summary.house.flippedSeatsVs89R, 20);
  assert.equal(roster.summary.senate.total, 31);
  assert.equal(roster.summary.senate.republican, 19);
  assert.equal(roster.summary.senate.democratic, 10);
  assert.equal(roster.summary.senate.vacant, 2);
  assert.equal(roster.summary.senate.lrlLinked, 29);
  for (const src of roster.sources) {
    assert.match(src.sha256, SHA256_RE);
  }
  assert.equal(roster.seats.length, 181);
  const vacantSeats = roster.seats.filter((s) => s.vacant);
  assert.deepEqual(vacantSeats.map((s) => s.seatId).sort(), ['TX-H-093', 'TX-S-14', 'TX-S-16']);
  const hd93 = roster.seats.find((s) => s.seatId === 'TX-H-093');
  assert.ok(hd93?.vacant && hd93.electedMemberName === null && hd93.vacancyProclamation);
  assert.equal(hd93.vacancyProclamation.issuedOn, '2026-12-21');
  assert.match(hd93.vacancyProclamation.sha256, SHA256_RE);
  for (const s of roster.seats) {
    assert.ok(s.prior89RMember, `Missing prior89RMember for ${s.seatId}`);
    assert.ok(s.districtPartisanship, `Missing districtPartisanship for ${s.seatId}`);
    if (s.electedMemberName) {
      assert.doesNotMatch(s.electedMemberName, /[\[\]\{\}\|()]/, `Markup artifact in ${s.seatId}: ${s.electedMemberName}`);
    }
  }
});

test('Texas Stage 1 87R-89R official committee roll-call votes shard passes SHA-256, LRL linkage, and zero-fabrication invariants', () => {
  const manifest = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    shard: { path: string; sha256: string; compressedBytes: number };
    summary: {
      totalMinutesFilesFetched: number;
      totalCommitteeRollCalls: number;
      houseCommitteeRollCalls: number;
      senateCommitteeRollCalls: number;
      houseTallyVerificationRate: number;
      totalHouseNamedBallots: number;
      lrlLinkedHouseBallots: number;
      lrlLinkRate: number;
      uniqueBillsVoted: number;
    };
  }>('data/texas/committee-votes-manifest-87r-89r-20261225.json');

  assert.equal(manifest.schemaVersion, 'texas-stage1-committee-votes-manifest-v1');
  assert.equal(manifest.jurisdiction, 'us-tx');
  assert.equal(manifest.summary.totalMinutesFilesFetched, 3191);
  assert.equal((manifest.summary as { fetchErrors?: number }).fetchErrors, 0);
  assert.ok(manifest.summary.totalCommitteeRollCalls >= 14800);
  assert.ok(manifest.summary.houseCommitteeRollCalls >= 9300);
  assert.ok(manifest.summary.senateCommitteeRollCalls >= 5000);
  assert.ok(manifest.summary.houseTallyVerificationRate >= 0.995);
  assert.ok(manifest.summary.totalHouseNamedBallots >= 100000);
  assert.ok(manifest.summary.lrlLinkRate >= 0.999);

  const rawGz = readFileSync(path.join(REPO_ROOT, manifest.shard.path));
  assert.equal(createHash('sha256').update(rawGz).digest('hex'), manifest.shard.sha256);
  const parsed = JSON.parse(gunzipSync(rawGz).toString('utf8')) as {
    votes: Array<{ chamber: string; hasNamedBallots: boolean; ballots: Array<{ n: string; v: string; id: number | null }> }>;
  };
  assert.equal(parsed.votes.length, manifest.summary.totalCommitteeRollCalls);
  for (const v of parsed.votes) {
    if (!v.hasNamedBallots) {
      assert.equal(v.ballots.length, 0, 'Zero-fabrication invariant violated on Senate/unprinted committee vote');
    }
  }
});

test('Texas Stage 1 House media/newsletters & 90R multi-issue campaign profiles cover all 150 House districts and 28 enriched incoming freshmen', () => {
  const mc = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    summary: {
      totalHouseDistrictsScraped: number;
      houseFetchErrors: number;
      officialHouseNewsletterItems: number;
      total90RSeatsProfiled: number;
      filled90RSeats: number;
      seatsWithWikiBio: number;
      seatsWithCampaignOrPersonalSite: number;
      total2026PressCitations: number;
      incomingFreshmenTotal: number;
      incomingFreshmenWithBioOrSummary: number;
      incomingFreshmenWithPressOrExternalLinks: number;
      incomingFreshmenWithCampaignSite: number;
      incomingFreshmenWithBallotpediaOrQuestionnaire: number;
      incomingFreshmenWithVerifiedCaptures: number;
    };
  }>('data/texas/member-media-and-campaigns-20261225.json');

  assert.equal(mc.schemaVersion, 'texas-stage1-media-and-campaigns-v1');
  assert.equal(mc.jurisdiction, 'us-tx');
  assert.equal(mc.summary.totalHouseDistrictsScraped, 150);
  assert.equal(mc.summary.houseFetchErrors, 0);
  assert.ok(mc.summary.officialHouseNewsletterItems >= 400);
  assert.equal(mc.summary.total90RSeatsProfiled, 181);
  assert.equal(mc.summary.filled90RSeats, 178);
  assert.ok(mc.summary.seatsWithWikiBio >= 165);
  assert.ok(mc.summary.seatsWithCampaignOrPersonalSite >= 135);
  assert.ok(mc.summary.total2026PressCitations >= 300);
  assert.equal(mc.summary.incomingFreshmenWithBioOrSummary, mc.summary.incomingFreshmenTotal);
  assert.equal(mc.summary.incomingFreshmenWithPressOrExternalLinks, mc.summary.incomingFreshmenTotal);
  assert.ok(mc.summary.incomingFreshmenWithCampaignSite >= 26);
  assert.equal(mc.summary.incomingFreshmenWithBallotpediaOrQuestionnaire, mc.summary.incomingFreshmenTotal);
  assert.ok(mc.summary.incomingFreshmenWithVerifiedCaptures >= 26);
});

test('Texas Stage 1 90R full prefile bill texts and 87R-89R gambling analyses & fiscal notes pass SHA-256 and completeness checks', () => {
  const btMan = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    shard: { path: string; sha256: string };
    summary: {
      totalBillsDownloaded: number;
      fetchErrors: number;
      uniqueBillIds: number;
      totalWordsExtracted: number;
      gamblingPrefilesWithFullText: number;
    };
  }>('data/texas/90r-bill-texts-manifest-20261225.json');

  assert.equal(btMan.schemaVersion, 'texas-stage1-90r-bill-texts-manifest-v1');
  assert.equal(btMan.jurisdiction, 'us-tx');
  assert.equal(btMan.summary.totalBillsDownloaded, 2243);
  assert.equal(btMan.summary.fetchErrors, 0);
  assert.equal(btMan.summary.uniqueBillIds, 2243);
  assert.ok(btMan.summary.totalWordsExtracted >= 1800000);
  assert.equal(btMan.summary.gamblingPrefilesWithFullText, 14);

  const rawGz = readFileSync(path.join(REPO_ROOT, btMan.shard.path));
  assert.equal(createHash('sha256').update(rawGz).digest('hex'), btMan.shard.sha256);
  const parsedBt = JSON.parse(gunzipSync(rawGz).toString('utf8')) as {
    bills: Array<{ billType: string; rawSha256: string; wordCount: number }>;
  };
  assert.equal(parsedBt.bills.length, 2243);
  for (const b of parsedBt.bills) {
    assert.ok(b.billType.length >= 2);
    assert.match(b.rawSha256, SHA256_RE);
    assert.ok(b.wordCount > 0);
  }

  const gaf = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    summary: {
      gamblingBillsChecked: number;
      totalDocumentsCollected: number;
      billAnalysesCount: number;
      fiscalNotesCount: number;
      uniqueBillsWithDocs: number;
      fetchErrors: number;
    };
    documents: Array<{ rawSha256: string; wordCount: number }>;
  }>('data/texas/gambling-analyses-fiscalnotes-87r-89r-20261225.json');

  assert.equal(gaf.schemaVersion, 'texas-stage1-gambling-analyses-fiscalnotes-v1');
  assert.equal(gaf.jurisdiction, 'us-tx');
  assert.equal(gaf.summary.fetchErrors, 0);
  assert.ok(gaf.summary.totalDocumentsCollected >= 39);
  assert.ok(gaf.summary.billAnalysesCount >= 16);
  assert.ok(gaf.summary.fiscalNotesCount >= 23);
  assert.equal(gaf.summary.uniqueBillsWithDocs, gaf.summary.gamblingBillsChecked);
  for (const doc of gaf.documents) {
    assert.match(doc.rawSha256, SHA256_RE);
    assert.ok(doc.wordCount > 0);
  }
});

test('Texas Stage 1 official TEC 2021-2026 campaign finance (COH + supporting SPACs) covers 100% of filled 90R seats with superseded reports excluded and per-filer reconciliation', () => {
  const tec = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    cycles: string[];
    source: { url: string; archiveSha256: string; archiveBytes: number; contribShardsProcessed: number };
    summary: {
      totalTargetMembers: number;
      membersMatchedToTecFiler: number;
      seats90RMatchedToTecFiler: number;
      incomingFreshmenMatchedToTecFiler: number;
      uniqueTecFilersLinked: number;
      deduplicated2021To2026Reports: number;
      supersededInfoOnlyCoverRowsExcluded: number;
      supersededItemizedContribsExcluded: number;
      itemized2021To2026ContributionsProcessed: number;
      totalRaised2021To2026: number;
      membersWithGamblingIndustryDonors: number;
      totalGamblingIndustryContribs2021To2026: number;
    };
    members: Array<{
      fullName: string;
      is90RMember: boolean;
      status90R: string | null;
      tecFilers: Array<{ filerIdent: string; filerTypeCd?: string; raised: number; spent: number; reports: number }>;
      totals2021To2026: { raised: number; spent: number; reports: number; latestReceivedDt: string | null };
    }>;
  }>('data/texas/tec-campaign-finance-2021-2026-20261225.json');

  assert.equal(tec.schemaVersion, 'texas-stage1-tec-campaign-finance-v1');
  assert.equal(tec.jurisdiction, 'us-tx');
  assert.deepEqual(tec.cycles, ['2021-2022', '2023-2024', '2025-2026']);
  assert.match(tec.source.archiveSha256, SHA256_RE);
  assert.ok(tec.source.archiveBytes > 1_000_000_000);
  assert.ok(tec.source.contribShardsProcessed >= 100);
  assert.equal(tec.summary.seats90RMatchedToTecFiler, 178);
  assert.equal(tec.summary.incomingFreshmenMatchedToTecFiler, 40);
  assert.ok(tec.summary.membersMatchedToTecFiler >= 292);
  assert.ok(tec.summary.uniqueTecFilersLinked > tec.summary.membersMatchedToTecFiler, 'Supporting SPACs should be linked alongside COH accounts');
  assert.ok(tec.summary.deduplicated2021To2026Reports >= 4200);
  assert.ok(tec.summary.supersededInfoOnlyCoverRowsExcluded >= 1500);
  assert.ok(tec.summary.supersededItemizedContribsExcluded >= 250_000);
  assert.ok(tec.summary.itemized2021To2026ContributionsProcessed >= 1_150_000);
  assert.equal(tec.summary.totalRaised2021To2026, 537196743.86);
  assert.ok(tec.summary.membersWithGamblingIndustryDonors >= 230);
  assert.ok(tec.summary.totalGamblingIndustryContribs2021To2026 >= 12_000_000);
  for (const m of tec.members) {
    const perFilerRaised = Number(m.tecFilers.reduce((sum, f) => sum + f.raised, 0).toFixed(2));
    assert.ok(
      Math.abs(perFilerRaised - m.totals2021To2026.raised) <= 0.02,
      `Per-filer raised sum mismatch for ${m.fullName}: ${perFilerRaised} vs ${m.totals2021To2026.raised}`,
    );
    if (m.is90RMember) {
      assert.ok(m.tecFilers.length >= 1, `Missing TEC filer for 90R member ${m.fullName}`);
      assert.ok(m.totals2021To2026.raised > 0, `Expected positive 2021-2026 fundraising (COH+SPAC) for 90R member ${m.fullName}`);
    }
  }
  for (const spacMember of ['Joan Huffman', 'Paul Bettencourt', 'Donna Campbell', 'Greg Bonnen', 'Tom Oliverson']) {
    const rec = tec.members.find((m) => m.fullName === spacMember);
    assert.ok(rec && rec.totals2021To2026.raised > 1_000_000, `SPAC-funded legislator ${spacMember} should exceed $1M raised`);
  }
});

test('Texas Stage 1 official TEC 2021-2026 lobbying disclosures pass archive SHA-256 and legislator-matching checks', () => {
  const lob = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    years: string[];
    source: { archiveSha256: string; archiveBytes: number };
    summary: {
      totalActivityReports2021To2026: number;
      totalBenefitStateSen2021To2026: number;
      totalBenefitStateRep2021To2026: number;
      legislatorMatchedDetailRows: number;
      membersWithLobbyRecipientRecords: number;
      seats90RWithLobbyRecipientRecords: number;
    };
  }>('data/texas/tec-lobbying-2021-2026-20261225.json');

  assert.equal(lob.schemaVersion, 'texas-stage1-tec-lobbying-v1');
  assert.equal(lob.jurisdiction, 'us-tx');
  assert.deepEqual(lob.years, ['2021', '2022', '2023', '2024', '2025', '2026']);
  assert.match(lob.source.archiveSha256, SHA256_RE);
  assert.ok(lob.source.archiveBytes > 10_000_000);
  assert.ok(lob.summary.totalActivityReports2021To2026 >= 60000);
  assert.ok(lob.summary.totalBenefitStateRep2021To2026 >= 4_000_000);
  assert.ok(lob.summary.legislatorMatchedDetailRows >= 1500);
  assert.ok(lob.summary.membersWithLobbyRecipientRecords >= 220);
  assert.ok(lob.summary.seats90RWithLobbyRecipientRecords >= 130);
});

test('Texas Stage 1 87th-89th special sessions (871-892) floor votes pass SHA-256, 100% crosswalk linkage, zero-duplication, and zero-fabrication checks', () => {
  const man = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    sessions: string[];
    shard: { path: string; sha256: string };
    summary: {
      floorJournalsFetched: number;
      floorFetchErrors: number;
      totalFloorRollCalls: number;
      houseFloorRollCalls: number;
      senateFloorRollCalls: number;
      houseFloorTallyVerificationRate: number;
      totalFloorBallotChoices: number;
      committeeMinutesFetched: number;
    };
  }>('data/texas/special-sessions-manifest-87-89-20261225.json');

  assert.equal(man.schemaVersion, 'texas-stage1-special-sessions-manifest-v1');
  assert.equal(man.jurisdiction, 'us-tx');
  assert.equal(man.sessions.length, 9);
  assert.equal(man.summary.floorJournalsFetched, 232);
  assert.equal(man.summary.floorFetchErrors, 0);
  assert.ok(man.summary.totalFloorRollCalls >= 1100);
  assert.equal(man.summary.houseFloorTallyVerificationRate, 1.0);
  assert.ok(man.summary.totalFloorBallotChoices >= 80000);
  assert.equal(man.summary.committeeMinutesFetched, 0, 'Biennium committee minutes should not be duplicated in the special-sessions shard');

  const rawGz = readFileSync(path.join(REPO_ROOT, man.shard.path));
  assert.equal(createHash('sha256').update(rawGz).digest('hex'), man.shard.sha256);
  const parsed = JSON.parse(gunzipSync(rawGz).toString('utf8')) as {
    floorVotes: Array<{ namedVotesPrinted: boolean; dissentOnlyPrinted?: boolean; yeas: string[]; nays: string[] }>;
    committeeMinutesFiles: unknown[];
  };
  assert.equal(parsed.floorVotes.length, man.summary.totalFloorRollCalls);
  assert.equal(parsed.committeeMinutesFiles.length, 0);
  for (const v of parsed.floorVotes) {
    if (!v.namedVotesPrinted) {
      assert.equal(v.yeas.length, 0);
      assert.equal(v.nays.length, 0);
    }
    if (v.dissentOnlyPrinted) {
      assert.equal(v.yeas.length, 0);
    }
  }

  const cw = readJson<{
    summary: { specialSessionBallotResolutionRate?: number; specialSessionResolvedBallotChoices?: number; specialSessionFloorBallotChoicesChecked?: number };
  }>('data/texas/identity-crosswalk-20261225.json');
  assert.equal(cw.summary.specialSessionBallotResolutionRate, 1.0);
  assert.equal(cw.summary.specialSessionResolvedBallotChoices, cw.summary.specialSessionFloorBallotChoicesChecked);
});

test('Texas Stage 1 compact 86R-89R + special-sessions bill-history index (incl. HTML5 892 & live 88R dispositions) and 87R-89R witness-list catalog pass SHA-256 checks', () => {
  const bhMan = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    shard: { path: string; sha256: string };
    summary: {
      regularSessionsTotalFiled: number;
      specialSessionsTotalFiled: number;
      grandTotalBillsIndexed: number;
      totalPassedBothChambers: number;
      totalSignedByGov: number;
      bySession: Record<string, { totalFiled: number; signedByGov: number; vetoedByGov: number }>;
    };
    sourceFiles: Array<{ sha256: string; bytes: number }>;
  }>('data/texas/bill-histories-index-manifest-86r-89r-20261225.json');

  assert.equal(bhMan.schemaVersion, 'texas-stage1-bill-histories-index-manifest-v1');
  assert.equal(bhMan.jurisdiction, 'us-tx');
  assert.ok(bhMan.summary.regularSessionsTotalFiled >= 44000);
  assert.ok(bhMan.summary.specialSessionsTotalFiled >= 4400);
  assert.ok(bhMan.summary.grandTotalBillsIndexed >= 48500);
  assert.ok(bhMan.summary.bySession['892'].totalFiled >= 650, 'Session 892 HTML5 reports must be parsed');
  assert.ok(bhMan.summary.bySession['88R'].signedByGov >= 1100, 'Session 88R post-deadline signed count must be reconciled');
  assert.ok(bhMan.summary.bySession['88R'].vetoedByGov >= 70, 'Session 88R post-deadline vetoed count must be reconciled');
  assert.ok(bhMan.sourceFiles.length >= 60);
  for (const sf of bhMan.sourceFiles) {
    assert.match(sf.sha256, SHA256_RE);
    assert.ok(sf.bytes > 0);
  }
  const bhGz = readFileSync(path.join(REPO_ROOT, bhMan.shard.path));
  assert.equal(createHash('sha256').update(bhGz).digest('hex'), bhMan.shard.sha256);

  const wlMan = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    shard: { path: string; sha256: string };
    summary: {
      totalWitnessListFiles: number;
      totalUniqueSessionBills: number;
      houseHearingLists: number;
      senateHearingLists: number;
    };
  }>('data/texas/witness-lists-catalog-manifest-87r-89r-20261225.json');

  assert.equal(wlMan.schemaVersion, 'texas-stage1-witness-lists-catalog-manifest-v1');
  assert.equal(wlMan.jurisdiction, 'us-tx');
  assert.ok(wlMan.summary.totalWitnessListFiles >= 11000);
  assert.ok(wlMan.summary.totalUniqueSessionBills >= 8500);
  assert.ok(wlMan.summary.houseHearingLists >= 6500);
  assert.ok(wlMan.summary.senateHearingLists >= 4500);
  const wlGz = readFileSync(path.join(REPO_ROOT, wlMan.shard.path));
  assert.equal(createHash('sha256').update(wlGz).digest('hex'), wlMan.shard.sha256);
  const parsedWl = JSON.parse(gunzipSync(wlGz).toString('utf8')) as {
    records: Array<{ billType: string; billId: string }>;
  };
  assert.equal(parsedWl.records.length, wlMan.summary.totalWitnessListFiles);
  assert.ok(parsedWl.records.some((r) => r.billId === 'HJR 102'));
  assert.ok(parsedWl.records.every((r) => !['HC', 'HJ', 'SC', 'SJ'].includes(r.billType)));
});

test('Texas Stage 1 adversarial audit regressions: 0 duplicate vote eventKeys (H3), 15 quarantined committee rolls (H4), and 48,607/48,607 bill captions & dates (H5)', () => {
  // H5: Every single one of the 48,607 indexed historical bills has caption & lastActionDate, plus >= 25,000 XML SHA-256s
  const bhMan = readJson<{
    shard: { path: string };
    summary: {
      grandTotalBillsIndexed: number;
      billsWithCaption: number;
      billsWithLastActionDate: number;
      billsWithVerifiedXmlSha256: number;
    };
  }>('data/texas/bill-histories-index-manifest-86r-89r-20261225.json');
  assert.equal(bhMan.summary.grandTotalBillsIndexed, 48607);
  assert.equal(bhMan.summary.billsWithCaption, 48607);
  assert.equal(bhMan.summary.billsWithLastActionDate, 48607);
  assert.ok(bhMan.summary.billsWithVerifiedXmlSha256 >= 25000);

  // H3: Zero duplicate eventKeys across all regular (87R-89R) and special (871-892) vote shards
  const voteShards = [
    'data/texas/votes/87r-house-votes.json.gz',
    'data/texas/votes/87r-senate-votes.json.gz',
    'data/texas/votes/88r-house-votes.json.gz',
    'data/texas/votes/88r-senate-votes.json.gz',
    'data/texas/votes/89r-house-votes.json.gz',
    'data/texas/votes/89r-senate-votes.json.gz',
  ];
  for (const rel of voteShards) {
    const doc = JSON.parse(gunzipSync(readFileSync(path.join(REPO_ROOT, rel))).toString('utf8')) as {
      votes: Array<{ eventKey: string }>;
    };
    const keys = new Set(doc.votes.map((v) => v.eventKey));
    assert.equal(keys.size, doc.votes.length, `Duplicate eventKeys found in ${rel}`);
  }
  const specDoc = JSON.parse(
    gunzipSync(readFileSync(path.join(REPO_ROOT, 'data/texas/special-sessions-votes-87-89-20261225.json.gz'))).toString('utf8'),
  ) as { floorVotes: Array<{ eventKey: string }> };
  assert.equal(
    new Set(specDoc.floorVotes.map((v) => v.eventKey)).size,
    specDoc.floorVotes.length,
    'Duplicate eventKeys found in special-sessions-votes-87-89-20261225.json.gz',
  );

  // H4: All failed-tally or duplicate-member-choice committee rolls are explicitly quarantined
  const cvDoc = JSON.parse(
    gunzipSync(readFileSync(path.join(REPO_ROOT, 'data/texas/committee-votes-87r-89r-20261225.json.gz'))).toString('utf8'),
  ) as {
    votes: Array<{
      hasNamedBallots: boolean;
      tallyVerified?: boolean;
      uniqueMemberChoices?: boolean;
      quarantined?: boolean;
      ballots?: Array<{ id?: number | null }>;
    }>;
  };
  const quarantined = cvDoc.votes.filter((v) => v.quarantined);
  assert.equal(quarantined.length, 15);
  for (const v of cvDoc.votes) {
    if (!v.hasNamedBallots || v.quarantined) continue;
    assert.equal(v.tallyVerified, true);
    assert.equal(v.uniqueMemberChoices, true);
    const ids = (v.ballots ?? []).map((b) => b.id).filter((id): id is number => typeof id === 'number');
    assert.equal(new Set(ids).size, ids.length);
  }
});

test('Texas Stage 1 Senate journal-reference recovery resolves all 1,267 exact (Same as previous roll call) contested rolls (974 passage) with strict provenance', () => {
  type SenateVoteRow = {
    eventKey: string;
    chamber: string;
    billIdentifier: string | null;
    isPassage: boolean;
    motionText: string;
    printedYeas: number;
    printedNays: number;
    namedVotesPrinted: boolean;
    dissentOnlyPrinted?: boolean;
    tallyVerified: boolean;
    yeas: string[];
    nays: string[];
    sourceUrl: string;
    resolvedViaJournalReference?: string;
    referencedRollEventKey?: string;
  };

  function auditShard(votes: SenateVoteRow[]) {
    const byKey = new Map(votes.map((v) => [v.eventKey, v]));
    const recovered = votes.filter((v) => v.resolvedViaJournalReference === 'same_as_previous_roll_call');
    let passage = 0;
    for (const v of recovered) {
      assert.equal(v.chamber, 'senate');
      assert.equal(v.namedVotesPrinted, true);
      assert.equal(v.dissentOnlyPrinted, false);
      assert.equal(v.tallyVerified, true);
      assert.ok(v.printedYeas > 0 && v.printedNays > 0, `Unanimous/non-contested roll must not be resolved: ${v.eventKey}`);
      assert.match(v.motionText, /\(Same as previous roll(?:\s+call)?\)/i);
      assert.equal(v.yeas.length, v.printedYeas);
      assert.equal(v.nays.length, v.printedNays);
      assert.ok(v.referencedRollEventKey, `Missing referencedRollEventKey on ${v.eventKey}`);
      const ref = byKey.get(v.referencedRollEventKey);
      assert.ok(ref, `Referenced roll ${v.referencedRollEventKey} missing for ${v.eventKey}`);
      assert.equal(ref.sourceUrl, v.sourceUrl);
      assert.equal(ref.billIdentifier, v.billIdentifier);
      assert.equal(ref.printedYeas, v.printedYeas);
      assert.equal(ref.printedNays, v.printedNays);
      assert.deepEqual(ref.yeas, v.yeas);
      assert.deepEqual(ref.nays, v.nays);
      if (v.isPassage) passage += 1;
    }
    return { total: recovered.length, passage };
  }

  let regTotal = 0;
  let regPassage = 0;
  for (const rel of [
    'data/texas/votes/87r-senate-votes.json.gz',
    'data/texas/votes/88r-senate-votes.json.gz',
    'data/texas/votes/89r-senate-votes.json.gz',
  ]) {
    const doc = JSON.parse(gunzipSync(readFileSync(path.join(REPO_ROOT, rel))).toString('utf8')) as {
      votes: SenateVoteRow[];
    };
    const r = auditShard(doc.votes);
    regTotal += r.total;
    regPassage += r.passage;
  }

  const specDoc = JSON.parse(
    gunzipSync(readFileSync(path.join(REPO_ROOT, 'data/texas/special-sessions-votes-87-89-20261225.json.gz'))).toString('utf8'),
  ) as { floorVotes: SenateVoteRow[] };
  const spec = auditShard(specDoc.floorVotes);

  assert.equal(regTotal, 1215);
  assert.equal(regPassage, 938);
  assert.equal(spec.total, 52);
  assert.equal(spec.passage, 36);
  assert.equal(regTotal + spec.total, 1267);
  assert.equal(regPassage + spec.passage, 974);
});

test('Texas Stage 1 89R full witness-list shard covers all 3,870 official hearings across 3,005 bills with zero anomalies and exact gambling parity', () => {
  const manifest = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    session: string;
    shard: { file: string; sha256: string; bytes: number };
    summary: {
      witnessListFilesCollected: number;
      distinctBillsWithHearings: number;
      totalWitnessEntries: number;
      totalFor: number;
      totalAgainst: number;
      totalOn: number;
      totalTestified: number;
      totalRegisteredNotTestifying: number;
      totalWrittenTestimony: number;
      emptyHearings: number;
      errors: number;
    };
  }>('data/texas/witness-lists-89r-manifest-20261225.json');

  assert.equal(manifest.schemaVersion, 'texas-stage1-89r-witness-lists-manifest-v1');
  assert.equal(manifest.jurisdiction, 'us-tx');
  assert.equal(manifest.session, '89R');
  assert.equal(manifest.summary.witnessListFilesCollected, 3870);
  assert.equal(manifest.summary.distinctBillsWithHearings, 3005);
  assert.equal(manifest.summary.totalWitnessEntries, 52946);
  assert.equal(manifest.summary.emptyHearings, 0);
  assert.equal(manifest.summary.errors, 0);
  assert.equal(
    manifest.summary.totalFor + manifest.summary.totalAgainst + manifest.summary.totalOn,
    manifest.summary.totalWitnessEntries,
  );
  assert.equal(
    manifest.summary.totalTestified + manifest.summary.totalRegisteredNotTestifying + manifest.summary.totalWrittenTestimony,
    manifest.summary.totalWitnessEntries,
  );

  const rawGz = readFileSync(path.join(REPO_ROOT, manifest.shard.file));
  assert.equal(rawGz.length, manifest.shard.bytes);
  assert.equal(createHash('sha256').update(rawGz).digest('hex'), manifest.shard.sha256);

  const doc = JSON.parse(gunzipSync(rawGz).toString('utf8')) as {
    hearings: Array<{
      key: string;
      session: string;
      billIdentifier: string;
      chamber: string;
      committee: string;
      hearingDate: string;
      totalWitnesses: number;
      counts: { FOR: number; AGAINST: number; ON: number; testified: number; registeredNotTestifying: number; writtenTestimony: number };
      sourceUrl: string;
      sourceSha256: string;
      witnesses: Array<{ mode: string; position: string; entry: string; organizations?: string[] }>;
    }>;
  };
  assert.equal(doc.hearings.length, 3870);
  const byKey = new Map(doc.hearings.map((h) => [h.key, h]));
  assert.equal(byKey.size, 3870);

  let totalRows = 0;
  for (const h of doc.hearings) {
    assert.equal(h.session, '89R');
    assert.match(h.sourceSha256, SHA256_RE);
    assert.match(h.sourceUrl, /^https:\/\/capitol\.texas\.gov\/tlodocs\/89R\/witlistbill\/html\//);
    assert.ok(h.totalWitnesses > 0);
    assert.equal(h.totalWitnesses, h.witnesses.length);
    assert.equal(h.totalWitnesses, h.counts.FOR + h.counts.AGAINST + h.counts.ON);
    assert.equal(
      h.totalWitnesses,
      h.counts.testified + h.counts.registeredNotTestifying + h.counts.writtenTestimony,
    );
    totalRows += h.totalWitnesses;
    for (const w of h.witnesses) {
      assert.ok(!/^(?:\d+|Austin, TX)$/.test(w.entry), `Spurious fragment in ${h.key}: ${w.entry}`);
    }
  }
  assert.equal(totalRows, 52946);

  // Exact parity on all 89R gambling hearings
  const gambling = readJson<{
    hearings: Array<{ key: string; session: string; totalWitnesses: number; counts: Record<string, number> }>;
  }>('data/texas/gambling-witness-lists-87r-89r-20261225.json');
  const gambling89R = gambling.hearings.filter((h) => h.session === '89R');
  assert.equal(gambling89R.length, 12);
  for (const gh of gambling89R) {
    const full = byKey.get(gh.key);
    assert.ok(full, `Missing 89R gambling hearing ${gh.key} from full 89R shard`);
    assert.equal(full.totalWitnesses, gh.totalWitnesses);
    assert.deepEqual(full.counts, gh.counts);
  }
});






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
    }>;
  }>('data/texas/votes/manifest-87r-89r-20261225.json');

  assert.equal(manifest.schemaVersion, 'texas-stage1-floor-votes-manifest-v1');
  assert.equal(manifest.jurisdiction, 'us-tx');
  assert.equal(manifest.totals.journalFilesFetched, 521);
  assert.equal(manifest.totals.fetchErrors, 0);
  assert.ok(manifest.totals.totalRollCalls >= 16000);
  assert.ok(manifest.totals.namedRollCalls >= 11000);
  assert.ok(manifest.totals.individualMemberChoices >= 1200000);
  assert.equal(manifest.shards.length, 6);

  for (const shard of manifest.shards) {
    // House journals must maintain 100% exact tally verification across all 3 sessions
    if (shard.chamber === 'house') {
      assert.equal(shard.tallyVerificationRate, 1.0, `${shard.session} House must be 100% tally verified`);
    }
    const rawGz = readFileSync(path.join(REPO_ROOT, shard.shardFile));
    const actualSha = createHash('sha256').update(rawGz).digest('hex');
    assert.equal(actualSha, shard.shardSha256, `Shard SHA-256 mismatch for ${shard.shardFile}`);

    const parsed = JSON.parse(gunzipSync(rawGz).toString('utf8')) as {
      votes: Array<{
        namedVotesPrinted: boolean;
        yeas: string[];
        nays: string[];
        presentNotVoting: string[];
      }>;
    };
    assert.equal(parsed.votes.length, shard.totalRollCalls);
    // Zero-fabrication invariant: unanimous votes without printed member lists must never synthesize names
    for (const v of parsed.votes) {
      if (!v.namedVotesPrinted) {
        assert.equal(v.yeas.length, 0);
        assert.equal(v.nays.length, 0);
        assert.equal(v.presentNotVoting.length, 0);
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
  assert.ok(wl.summary.witnessListFilesCollected >= 20);
  assert.ok(wl.summary.distinctBillsWithHearings >= 15);
  assert.ok(wl.summary.totalWitnessEntries >= 150);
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
      house: { total: number; democratic: number; republican: number; flippedSeatsVs89R: number; lrlLinked: number };
      senate: { total: number; republican: number; democratic: number; vacant: number; lrlLinked: number };
    };
    seats: Array<{
      seatId: string;
      electedMemberName: string | null;
      vacant: boolean;
      prior89RMember: { lrlMemberId: number } | null;
      districtPartisanship: { pres2024RepMinusDemPct: number } | null;
    }>;
  }>('data/texas/90r-elected-roster-20261225.json');

  assert.equal(roster.schemaVersion, 'tx-stage1-90r-elected-roster-v1');
  assert.equal(roster.session, '90R');
  assert.equal(roster.summary.totalSeats, 181);
  assert.equal(roster.summary.house.total, 150);
  assert.equal(roster.summary.house.democratic, 83);
  assert.equal(roster.summary.house.republican, 67);
  assert.equal(roster.summary.house.flippedSeatsVs89R, 21);
  assert.equal(roster.summary.senate.total, 31);
  assert.equal(roster.summary.senate.republican, 19);
  assert.equal(roster.summary.senate.democratic, 10);
  assert.equal(roster.summary.senate.vacant, 2);
  assert.equal(roster.summary.senate.lrlLinked, 29);
  for (const src of roster.sources) {
    assert.match(src.sha256, SHA256_RE);
  }
  assert.equal(roster.seats.length, 181);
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
  assert.ok(manifest.summary.totalMinutesFilesFetched >= 3180);
  assert.ok(manifest.summary.totalCommitteeRollCalls >= 14500);
  assert.ok(manifest.summary.houseCommitteeRollCalls >= 9000);
  assert.ok(manifest.summary.senateCommitteeRollCalls >= 5000);
  assert.ok(manifest.summary.houseTallyVerificationRate >= 0.995);
  assert.ok(manifest.summary.totalHouseNamedBallots >= 99000);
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

test('Texas Stage 1 House media/newsletters & 90R multi-issue campaign profiles cover all 150 House districts and 28 incoming freshmen', () => {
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
    };
  }>('data/texas/member-media-and-campaigns-20261225.json');

  assert.equal(mc.schemaVersion, 'texas-stage1-media-and-campaigns-v1');
  assert.equal(mc.jurisdiction, 'us-tx');
  assert.equal(mc.summary.totalHouseDistrictsScraped, 150);
  assert.equal(mc.summary.houseFetchErrors, 0);
  assert.ok(mc.summary.officialHouseNewsletterItems >= 400);
  assert.equal(mc.summary.total90RSeatsProfiled, 181);
  assert.equal(mc.summary.filled90RSeats, 179);
  assert.ok(mc.summary.seatsWithWikiBio >= 145);
  assert.ok(mc.summary.seatsWithCampaignOrPersonalSite >= 110);
  assert.ok(mc.summary.total2026PressCitations >= 300);
  assert.equal(mc.summary.incomingFreshmenWithBioOrSummary, mc.summary.incomingFreshmenTotal);
  assert.equal(mc.summary.incomingFreshmenWithPressOrExternalLinks, mc.summary.incomingFreshmenTotal);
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
  assert.ok(gaf.summary.totalDocumentsCollected >= 80);
  assert.ok(gaf.summary.billAnalysesCount >= 30);
  assert.ok(gaf.summary.fiscalNotesCount >= 40);
  assert.equal(gaf.summary.uniqueBillsWithDocs, gaf.summary.gamblingBillsChecked);
  for (const doc of gaf.documents) {
    assert.match(doc.rawSha256, SHA256_RE);
    assert.ok(doc.wordCount > 0);
  }
});


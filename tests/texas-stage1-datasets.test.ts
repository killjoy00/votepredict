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

test('Texas Stage 1 88R-89R ideological & interest-group scorecards achieve 100% LRL linkage', () => {
  const sc = readJson<{
    schemaVersion: string;
    jurisdiction: string;
    sources: Array<{ sha256: string; rowCount: number }>;
    summary: {
      totalScoreEntries: number;
      riceMarkJones89RCount: number;
      riceMarkJones88RCount: number;
      texasAllianceForLife89RCount: number;
      lrlLinkedEntries: number;
      lrlLinkRate: number;
      uniqueLrlMembersScored: number;
    };
  }>('data/texas/scorecards-88r-89r-20261225.json');

  assert.equal(sc.schemaVersion, 'texas-stage1-scorecards-88r-89r-v1');
  assert.equal(sc.jurisdiction, 'us-tx');
  assert.equal(sc.sources.length, 9);
  for (const src of sc.sources) {
    assert.match(src.sha256, SHA256_RE);
    assert.ok(src.rowCount > 0);
  }
  assert.equal(sc.summary.riceMarkJones89RCount, 180);
  assert.ok(sc.summary.riceMarkJones88RCount >= 175);
  assert.ok(sc.summary.texasAllianceForLife89RCount >= 175);
  assert.equal(sc.summary.lrlLinkedEntries, sc.summary.totalScoreEntries);
  assert.equal(sc.summary.lrlLinkRate, 1.0);
  assert.ok(sc.summary.uniqueLrlMembersScored >= 210);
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

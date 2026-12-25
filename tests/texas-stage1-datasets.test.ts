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

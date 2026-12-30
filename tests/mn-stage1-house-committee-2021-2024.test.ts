import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import test from 'node:test';

const MANIFEST_PATH = 'data/evidence/mn-house-committee-votes-2021-2024-manifest-20261230.json';
const SHARD_PATH = 'data/evidence/mn-house-committee-votes-2021-2024-20261230.json.gz';

interface Ballot {
  lrlId: string;
  name: string;
  printedName: string;
  choice: 'yea' | 'nay' | 'abstain' | 'absent';
}

interface Roll {
  rollKey: string;
  jurisdiction: string;
  session: string;
  lsYear: number;
  chamber: string;
  voteKind: string;
  committeeCode: string;
  committeeName: string;
  meetingId: string;
  meetingOn: string | null;
  publishedOn: string | null;
  publicationDateStatus: string;
  billIdentifiers: string[];
  amendment: string | null;
  motion: string;
  isProcedural: boolean;
  outcome: 'passed' | 'failed' | null;
  verificationMode: string;
  tallyVerified: boolean;
  ballotExtractionVerified: boolean;
  printedTally: { ayes: number | null; nays: number | null; abstain: number | null; absent: number | null };
  countedTally: { ayes: number; nays: number; abstain: number; absent: number };
  quarantined: boolean;
  quarantineReason: string | null;
  unresolvedNames: string[];
  ballots: Ballot[];
  sourceUrl: string;
  sourceSha256: string;
  sourceBytes: number;
  fetchedAtUtc: string;
}

test('MN Stage 1 (2021-2024) House committee roll calls: manifest, SHA-256, tally reconciliation, LRL identities, and 125-page archive proof', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const gzBytes = fs.readFileSync(SHARD_PATH);
  const actualSha = crypto.createHash('sha256').update(gzBytes).digest('hex');

  assert.equal(manifest.jurisdiction, 'us-mn');
  assert.equal(manifest.shardPath, SHARD_PATH);
  assert.equal(manifest.shardBytes, gzBytes.length);
  assert.equal(manifest.shardSha256, actualSha);
  assert.equal(manifest.gapClassification.standaloneArchiveRollCallPdfs, 'proven_not_published');
  assert.equal(manifest.gapClassification.htmlCommitteeMinutesNamedRollCalls, 'collected');

  const payload = JSON.parse(zlib.gunzipSync(gzBytes).toString('utf8')) as {
    jurisdiction: string;
    summary: Record<string, unknown>;
    verifiedRolls: Roll[];
    quarantinedRolls: Roll[];
    archiveAuditReceipts: Record<
      string,
      {
        totalArchivePages: number;
        fetchedPages: number;
        failedPages: number[];
        totalDocumentsIndexed: number;
        standaloneRollCallSheetsFound: number;
        pageReceipts: Array<{ page: number; url: string; sha256: string }>;
      }
    >;
  };

  assert.equal(payload.jurisdiction, 'us-mn');
  assert.equal(payload.verifiedRolls.length, 1774);
  assert.equal(payload.quarantinedRolls.length, 159);
  assert.equal(manifest.summary.verifiedRolls, payload.verifiedRolls.length);
  assert.equal(manifest.summary.quarantinedRolls, payload.quarantinedRolls.length);
  assert.equal(manifest.summary.htmlMeetingsAudited, 2346);
  assert.equal(manifest.summary.htmlMeetingsFailed, 0);

  const seenKeys = new Set<string>();
  let totalBallots = 0;
  let talliedCount = 0;
  let ls92Verified = 0;
  let ls93Verified = 0;

  for (const roll of payload.verifiedRolls) {
    assert.ok(!seenKeys.has(roll.rollKey), `Duplicate rollKey ${roll.rollKey}`);
    seenKeys.add(roll.rollKey);
    assert.equal(roll.jurisdiction, 'us-mn');
    assert.equal(roll.chamber, 'house');
    assert.equal(roll.voteKind, 'committee');
    assert.equal(roll.quarantined, false);
    assert.equal(roll.ballotExtractionVerified, true);
    assert.equal(roll.unresolvedNames.length, 0);
    assert.equal(roll.publishedOn, null, 'HTML minutes lack verified publication timestamps and must stay null');
    assert.equal(roll.publicationDateStatus, 'unknown_html_minutes_no_post_timestamp');
    assert.match(roll.sourceSha256, /^[a-f0-9]{64}$/);
    assert.ok(roll.sourceUrl.startsWith('https://www.house.mn.gov/Committees/'));
    assert.ok(roll.meetingOn && /^202[1-4]-\d{2}-\d{2}$/.test(roll.meetingOn), `Invalid meetingOn ${roll.meetingOn}`);

    if (roll.lsYear === 92) {
      assert.equal(roll.session, '2021-2022');
      assert.ok(roll.meetingOn.startsWith('2021-') || roll.meetingOn.startsWith('2022-'));
      ls92Verified += 1;
    } else {
      assert.equal(roll.lsYear, 93);
      assert.equal(roll.session, '2023-2024');
      assert.ok(roll.meetingOn.startsWith('2023-') || roll.meetingOn.startsWith('2024-'));
      ls93Verified += 1;
    }

    assert.ok(roll.ballots.length >= 3);
    const memberIds = new Set<string>();
    let ayes = 0;
    let nays = 0;
    for (const b of roll.ballots) {
      assert.match(b.lrlId, /^\d+$/);
      assert.ok(!memberIds.has(b.lrlId), `Duplicate lrlId ${b.lrlId} in ${roll.rollKey}`);
      memberIds.add(b.lrlId);
      if (b.choice === 'yea') ayes += 1;
      if (b.choice === 'nay') nays += 1;
    }
    assert.equal(ayes, roll.countedTally.ayes);
    assert.equal(nays, roll.countedTally.nays);
    if (roll.tallyVerified) {
      talliedCount += 1;
      assert.equal(roll.printedTally.ayes, ayes, `Aye tally mismatch on ${roll.rollKey}`);
      assert.equal(roll.printedTally.nays, nays, `Nay tally mismatch on ${roll.rollKey}`);
    }
    totalBallots += roll.ballots.length;
  }

  assert.equal(ls92Verified, 1324);
  assert.equal(ls93Verified, 450);
  assert.equal(totalBallots, 29213);
  assert.equal(talliedCount, 1758);

  for (const q of payload.quarantinedRolls) {
    assert.ok(!seenKeys.has(q.rollKey), `Quarantined key overlaps verified key ${q.rollKey}`);
    seenKeys.add(q.rollKey);
    assert.equal(q.quarantined, true);
    assert.equal(q.ballotExtractionVerified, false);
    assert.ok(q.quarantineReason && q.quarantineReason.length > 0);
  }

  // Verify exhaustive 125-page committee archive audit receipts proving 0 standalone roll-call PDFs in 2021-2024
  assert.equal(payload.archiveAuditReceipts['92'].totalArchivePages, 66);
  assert.equal(payload.archiveAuditReceipts['92'].fetchedPages, 66);
  assert.equal(payload.archiveAuditReceipts['92'].failedPages.length, 0);
  assert.equal(payload.archiveAuditReceipts['92'].totalDocumentsIndexed, 15185);
  assert.equal(payload.archiveAuditReceipts['92'].standaloneRollCallSheetsFound, 0);
  assert.equal(payload.archiveAuditReceipts['92'].pageReceipts.length, 66);

  assert.equal(payload.archiveAuditReceipts['93'].totalArchivePages, 59);
  assert.equal(payload.archiveAuditReceipts['93'].fetchedPages, 59);
  assert.equal(payload.archiveAuditReceipts['93'].failedPages.length, 0);
  assert.equal(payload.archiveAuditReceipts['93'].totalDocumentsIndexed, 16343);
  assert.equal(payload.archiveAuditReceipts['93'].standaloneRollCallSheetsFound, 0);
  assert.equal(payload.archiveAuditReceipts['93'].pageReceipts.length, 59);
});

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import test from 'node:test';

const MANIFEST_PATH = 'data/evidence/mn-house-committee-votes-2025-2026-recovery-manifest-20261230.json';
const SHARD_PATH = 'data/evidence/mn-house-committee-votes-2025-2026-recovery-20261230.json.gz';
const BASELINE_PATH = 'data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json';
const INDEX_PATH = 'data/evidence/mn-house-committee-rollcalls-index.json';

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
  chamber: string;
  voteKind: string;
  committeeName: string;
  meetingOn: string | null;
  publishedOn?: string | null;
  postedOn?: string | null;
  billIdentifiers: string[];
  tallyVerified: boolean;
  ballotExtractionVerified: boolean;
  printedTally: { ayes: number | null; nays: number | null; abstain: number | null; absent: number | null };
  countedTally: { ayes: number; nays: number; abstain: number; absent: number };
  quarantined: boolean;
  unresolvedNames: string[];
  ballots: Ballot[];
  sourceUrl: string;
  sourceSha256: string;
  corroboratedByHtmlMinutes?: { htmlRollKey: string; sourceUrl: string; sourceSha256: string };
}

test('MN Stage 1 (2025-2026) House committee deep recovery: 347 HTML minutes rolls, 22 PDF engine recoveries, 100% ballot cross-verification, and 69Q/86H resolution ledger', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const gzBytes = fs.readFileSync(SHARD_PATH);
  const actualSha = crypto.createHash('sha256').update(gzBytes).digest('hex');

  assert.equal(manifest.jurisdiction, 'us-mn');
  assert.equal(manifest.session, '2025-2026');
  assert.equal(manifest.shardPath, SHARD_PATH);
  assert.equal(manifest.shardBytes, gzBytes.length);
  assert.equal(manifest.shardSha256, actualSha);

  const payload = JSON.parse(zlib.gunzipSync(gzBytes).toString('utf8')) as {
    jurisdiction: string;
    summary: Record<string, any>;
    htmlMinutesVerifiedRolls: Roll[];
    htmlMinutesQuarantinedRolls: Roll[];
    pdfEngineRecoveredRolls: Roll[];
    baselineQuarantinedResolutionLedger: Array<{ rollKey: string; resolutionStatus: string }>;
    baselineHeldScannedPdfsResolutionLedger: Array<{ sourceUrl: string; resolutionStatus: string }>;
  };

  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) as {
    verifiedRolls: Array<{ rollKey: string }>;
    quarantinedRolls: Array<{ rollKey: string }>;
    scannedImagePdfsHeld: Array<{ sourceUrl: string }>;
  };
  const indexByUrl = new Map<string, { sourceSha256: string; meetingOn: string; postedOn: string }>(
    (JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')).items as Array<any>).map((it) => [it.url, it]),
  );
  const baselineVKeys = new Set(baseline.verifiedRolls.map((r) => r.rollKey));

  // 1. Official 94th HTML minutes rolls
  assert.equal(payload.htmlMinutesVerifiedRolls.length, 347);
  assert.equal(manifest.summary.htmlMinutesMeetingsAudited, 815);
  assert.equal(manifest.summary.htmlMinutesMeetingsFailed, 0);
  const seenHtmlKeys = new Set<string>();
  let htmlBallots = 0;
  let htmlTallied = 0;

  for (const r of payload.htmlMinutesVerifiedRolls) {
    assert.ok(!seenHtmlKeys.has(r.rollKey));
    seenHtmlKeys.add(r.rollKey);
    assert.equal(r.jurisdiction, 'us-mn');
    assert.equal(r.session, '2025-2026');
    assert.equal(r.voteKind, 'committee');
    assert.equal(r.quarantined, false);
    assert.equal(r.ballotExtractionVerified, true);
    assert.equal(r.unresolvedNames.length, 0);
    assert.equal(r.publishedOn, null, 'HTML minutes lack verified publication timestamps');
    assert.match(r.sourceSha256, /^[a-f0-9]{64}$/);
    assert.ok(r.sourceUrl.startsWith('https://www.house.mn.gov/Committees/'));
    assert.ok(r.meetingOn && /^202[5-6]-\d{2}-\d{2}$/.test(r.meetingOn));
    const ids = new Set(r.ballots.map((b) => b.lrlId));
    assert.equal(ids.size, r.ballots.length);
    const ayes = r.ballots.filter((b) => b.choice === 'yea').length;
    const nays = r.ballots.filter((b) => b.choice === 'nay').length;
    assert.equal(ayes, r.countedTally.ayes);
    assert.equal(nays, r.countedTally.nays);
    if (r.tallyVerified) {
      htmlTallied += 1;
      assert.equal(r.printedTally.ayes, ayes);
      assert.equal(r.printedTally.nays, nays);
    }
    htmlBallots += r.ballots.length;
  }
  assert.equal(htmlBallots, 5512);
  assert.equal(htmlTallied, 340);

  // 2. Improved PDF engine recoveries (disjoint from baseline 232 verified rolls)
  assert.equal(payload.pdfEngineRecoveredRolls.length, 22);
  let pdfBallots = 0;
  let corroborated = 0;
  for (const r of payload.pdfEngineRecoveredRolls) {
    assert.ok(!baselineVKeys.has(r.rollKey), `PDF recovery overlaps baseline key ${r.rollKey}`);
    const idxItem = indexByUrl.get(r.sourceUrl);
    assert.ok(idxItem);
    assert.equal(r.sourceSha256, idxItem.sourceSha256);
    assert.equal(r.quarantined, false);
    assert.equal(r.ballotExtractionVerified, true);
    assert.equal(r.unresolvedNames.length, 0);
    assert.equal(new Set(r.ballots.map((b) => b.lrlId)).size, r.ballots.length);
    if (r.corroboratedByHtmlMinutes) {
      corroborated += 1;
      assert.match(r.corroboratedByHtmlMinutes.sourceSha256, /^[a-f0-9]{64}$/);
    }
    pdfBallots += r.ballots.length;
  }
  assert.equal(pdfBallots, 434);
  assert.equal(corroborated, 18);

  // 3. Cross-verification agreement between existing 232 baseline PDFs and 94th HTML minutes
  assert.equal(payload.summary.crossVerificationBaselineVsHtml.matchedRolls, 211);
  assert.equal(payload.summary.crossVerificationBaselineVsHtml.individualBallotsCompared, 3208);
  assert.equal(payload.summary.crossVerificationBaselineVsHtml.individualBallotsIdentical, 3208);
  assert.equal(payload.summary.crossVerificationBaselineVsHtml.ballotAgreementRate, 1);

  // 4. Complete 69 quarantined + 86 held resolution ledgers
  assert.equal(payload.baselineQuarantinedResolutionLedger.length, baseline.quarantinedRolls.length);
  assert.equal(payload.baselineHeldScannedPdfsResolutionLedger.length, baseline.scannedImagePdfsHeld.length);
  assert.equal(payload.summary.quarantinedRollsResolvedCount, 61);
  assert.equal(payload.summary.heldScannedPdfsResolvedCount, 81);
});

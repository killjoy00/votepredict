import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const DATA_PATH = path.resolve('data/texas/senate-committee-votes-87r-89r-20261230.json.gz');
const MANIFEST_PATH = path.resolve('data/texas/senate-committee-votes-manifest-20261230.json');
const LEGACY_MANIFEST_PATH = path.resolve('data/texas/committee-votes-manifest-87r-89r-20261225.json');
const CROSSWALK_PATH = path.resolve('data/texas/identity-crosswalk-20261225.json');

test('Texas Stage 1 Senate committee votes from official *S.pdf reports reconcile printed tallies and senator identities', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const legacyManifest = JSON.parse(fs.readFileSync(LEGACY_MANIFEST_PATH, 'utf8'));
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(DATA_PATH)).toString('utf8'));
  const crosswalk = JSON.parse(fs.readFileSync(CROSSWALK_PATH, 'utf8'));
  const validIds = new Set<number>(crosswalk.members.map((m: { lrlMemberId: number }) => m.lrlMemberId));

  assert.equal(data.schemaVersion, 'texas-senate-committee-votes-v1');
  assert.equal(manifest.summary.unresolvedNames, 0);
  assert.ok(manifest.summary.verifiedSenateCommitteeReports >= 5000);
  assert.ok(manifest.summary.totalVerifiedSenatorBallots >= 46000);
  assert.equal(data.records.length, manifest.summary.verifiedSenateCommitteeReports);

  // Legacy manifest note must accurately document *S.pdf named Senate committee votes
  assert.match(legacyManifest.zeroFabricationNote, /senate-committee-votes-87r-89r-20261230\.json\.gz/);

  const seenKeys = new Set<string>();
  let totalBallots = 0;

  for (const r of data.records) {
    assert.ok(!seenKeys.has(r.key), `duplicate key ${r.key}`);
    seenKeys.add(r.key);
    assert.equal(r.status, 'ok');
    assert.equal(r.tallyVerified, true);
    assert.match(r.sourceSha256, /^[0-9a-f]{64}$/);
    assert.match(r.sourceUrl, /^https:\/\/capitol\.texas\.gov\/tlodocs\/.+\/billtext\/pdf\/.+S\.pdf$/);

    let y = 0;
    let n = 0;
    let pnv = 0;
    const seenSenators = new Set<number>();
    for (const b of r.ballots) {
      assert.ok(validIds.has(b.lrlMemberId), `unknown lrlMemberId ${b.lrlMemberId}`);
      assert.ok(!seenSenators.has(b.lrlMemberId), `duplicate senator ${b.lrlMemberId} on ${r.key}`);
      seenSenators.add(b.lrlMemberId);
      if (b.choice === 'yea') y += 1;
      else if (b.choice === 'nay') n += 1;
      else if (b.choice === 'pnv') pnv += 1;
      else assert.equal(b.choice, 'absent');
      totalBallots += 1;
    }
    assert.equal(y, r.printedTally.yeas, `yea mismatch on ${r.key}`);
    assert.equal(n, r.printedTally.nays, `nay mismatch on ${r.key}`);
    assert.equal(pnv, r.printedTally.pnv, `pnv mismatch on ${r.key}`);
  }

  assert.equal(totalBallots, manifest.summary.totalVerifiedSenatorBallots);

  // Confirmed examples from the prompt must be present and verified (89R SB2 and SB3, plus House bills reported by Senate committees)
  const sb2 = data.records.find((r: { session: string; billIdentifier: string }) => r.session === '89R' && r.billIdentifier === 'SB2');
  const sb3 = data.records.find((r: { session: string; billIdentifier: string }) => r.session === '89R' && r.billIdentifier === 'SB3');
  const hb2 = data.records.find((r: { session: string; billIdentifier: string }) => r.session === '89R' && r.billIdentifier === 'HB2');
  assert.ok(sb2 && sb2.printedTally.yeas === 9 && sb2.printedTally.nays === 2);
  assert.ok(sb3 && sb3.ballots.length > 0);
  assert.ok(hb2 && hb2.ballots.length > 0);
});

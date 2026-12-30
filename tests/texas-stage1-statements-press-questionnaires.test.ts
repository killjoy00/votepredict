import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const DATA_PATH = path.resolve('data/texas/statements-press-and-questionnaires-2021-2026-20261230.json.gz');
const MANIFEST_PATH = path.resolve('data/texas/statements-press-and-questionnaires-manifest-20261230.json');
const CROSSWALK_PATH = path.resolve('data/texas/identity-crosswalk-20261225.json');

test('Texas Stage 1 statements, press releases, newsletters, and VOTE411 questionnaires pass SHA-256 and identity checks', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(DATA_PATH)).toString('utf8'));
  const crosswalk = JSON.parse(fs.readFileSync(CROSSWALK_PATH, 'utf8'));
  const validIds = new Set<number>(crosswalk.members.map((m: { lrlMemberId: number }) => m.lrlMemberId));

  assert.equal(data.schemaVersion, 'texas-statements-press-and-questionnaires-v1');
  assert.equal(data.jurisdiction, 'us-tx');
  assert.equal(data.records.length, manifest.summary.totalStatementsAndPressCollected);
  assert.ok(manifest.summary.totalStatementsAndPressCollected >= 180);
  assert.ok(manifest.summary.bySourceFamily.official_senate_press_release >= 140);
  assert.ok(manifest.summary.bySourceFamily.official_house_newsletter >= 40);
  assert.ok(manifest.summary.houseMediaPagesScanned === 150);

  const seenKeys = new Set<string>();
  for (const r of data.records) {
    assert.ok(!seenKeys.has(r.key), `duplicate key ${r.key}`);
    seenKeys.add(r.key);
    assert.ok(validIds.has(r.lrlMemberId), `unknown lrlMemberId ${r.lrlMemberId}`);
    assert.match(r.sourceSha256, /^[0-9a-f]{64}$/);
    assert.ok(r.sourceUrl.startsWith('https://'));
    assert.ok(r.text.length >= 40);
    if (r.publishedOn !== null) {
      assert.match(r.publishedOn, /^202[1-6]-\d{2}-\d{2}$/);
    }
  }

  for (const q of data.questionnaires) {
    assert.match(q.sourceSha256, /^[0-9a-f]{64}$/);
    assert.ok(q.sourceUrl.startsWith('https://onyourballot.vote411.org/'));
    if (q.lrlMemberId !== null) {
      assert.ok(validIds.has(q.lrlMemberId));
    }
  }
});

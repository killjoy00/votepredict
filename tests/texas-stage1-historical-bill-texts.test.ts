import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const MANIFEST_PATH = path.resolve('data/texas/historical-bill-texts-manifest-86r-89r-20261230.json');

test('Texas Stage 1 historical bill texts (86R-89R + 9 specials) pass shard SHA-256, size limits, and version-label checks', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

  assert.equal(manifest.schemaVersion, 'texas-historical-bill-texts-manifest-v1');
  assert.equal(manifest.jurisdiction, 'us-tx');
  assert.equal(manifest.summary.totalErrors, 0);
  assert.equal(manifest.summary.totalVersionedBillTexts, 92977);
  assert.equal(manifest.summary.votedBillsWindow87Rto89RFiles, 32373);
  assert.ok(manifest.summary.maxShardCompressedBytes < 50 * 1024 * 1024, 'every shard must stay well under GitHub 100 MB limit');
  assert.equal(manifest.shards.length, 9);

  let countedRecords = 0;
  for (const shard of manifest.shards) {
    const abs = path.resolve(shard.path);
    const rawGz = fs.readFileSync(abs);
    assert.equal(rawGz.length, shard.compressedBytes, `byte length mismatch for ${shard.path}`);
    assert.equal(crypto.createHash('sha256').update(rawGz).digest('hex'), shard.sha256, `sha256 mismatch for ${shard.path}`);
    assert.ok(rawGz.length < 50 * 1024 * 1024);

    // Spot-check first, middle, and last record inside each shard without blowing memory
    const parsed = JSON.parse(zlib.gunzipSync(rawGz).toString('utf8'));
    assert.equal(parsed.recordCount, shard.recordCount);
    assert.equal(parsed.errorCount, 0);
    assert.equal(parsed.records.length, shard.recordCount);
    countedRecords += parsed.records.length;

    const idxs = [0, Math.floor(parsed.records.length / 2), parsed.records.length - 1];
    for (const idx of idxs) {
      const r = parsed.records[idx];
      assert.match(r.sourceSha256, /^[0-9a-f]{64}$/);
      assert.ok(r.sourceUrl.startsWith('https://capitol.texas.gov/tlodocs/'));
      assert.ok(['introduced', 'house_committee_report', 'engrossed', 'senate_committee_report', 'enrolled'].includes(r.versionLabel));
      assert.ok(r.text.length > 0);
    }
  }

  assert.equal(countedRecords, manifest.summary.totalVersionedBillTexts);
});

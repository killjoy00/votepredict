import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const MANIFEST_PATH = path.resolve('data/texas/analyses-fiscalnotes-manifest-87r-89r-20261230.json');

test('Texas Stage 1 bill analyses and fiscal notes (87R-89R + 9 specials) pass SHA-256, size limits, and content checks', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

  assert.equal(manifest.schemaVersion, 'texas-bill-analyses-and-fiscal-notes-manifest-v1');
  assert.equal(manifest.jurisdiction, 'us-tx');
  assert.equal(manifest.summary.totalErrors, 0);
  assert.equal(manifest.summary.totalDocuments, 39360);
  assert.equal(manifest.summary.totalBillAnalyses, 17641);
  assert.equal(manifest.summary.totalFiscalNotes, 21719);
  assert.ok(manifest.summary.votedBillDocuments >= 35000);
  assert.ok(manifest.summary.maxShardCompressedBytes < 25 * 1024 * 1024);
  assert.equal(manifest.shards.length, 4);

  let counted = 0;
  for (const shard of manifest.shards) {
    const abs = path.resolve(shard.path);
    const rawGz = fs.readFileSync(abs);
    assert.equal(rawGz.length, shard.compressedBytes);
    assert.equal(crypto.createHash('sha256').update(rawGz).digest('hex'), shard.sha256);

    const parsed = JSON.parse(zlib.gunzipSync(rawGz).toString('utf8'));
    assert.equal(parsed.recordCount, shard.recordCount);
    assert.equal(parsed.errorCount, 0);
    counted += parsed.records.length;

    for (const idx of [0, Math.floor(parsed.records.length / 2), parsed.records.length - 1]) {
      const r = parsed.records[idx];
      assert.match(r.sourceSha256, /^[0-9a-f]{64}$/);
      assert.ok(r.docType === 'bill_analysis' || r.docType === 'fiscal_note');
      assert.ok(r.sourceUrl.startsWith('https://capitol.texas.gov/tlodocs/'));
      assert.ok(r.text.length > 0);
    }
  }

  assert.equal(counted, manifest.summary.totalDocuments);
});

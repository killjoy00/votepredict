import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SHA256_RE = /^[a-f0-9]{64}$/;

test('Texas Stage 1 87R and 88R full witness-list shards cover 100% of cataloged hearings (3,497 + 3,880) with zero errors and exact gambling parity', () => {
  const gambling = JSON.parse(
    readFileSync(path.join(REPO_ROOT, 'data/texas/gambling-witness-lists-87r-89r-20261225.json'), 'utf8'),
  ) as {
    hearings: Array<{ key: string; session: string; totalWitnesses: number; counts: Record<string, number> }>;
  };

  for (const cfg of [
    { session: '87R', slug: '87r', expectedFiles: 3497, expectedBills: 2652, expectedEntries: 44427 },
    { session: '88R', slug: '88r', expectedFiles: 3880, expectedBills: 3010, expectedEntries: 60763 },
  ] as const) {
    const manifest = JSON.parse(
      readFileSync(path.join(REPO_ROOT, `data/texas/witness-lists-${cfg.slug}-manifest-20261230.json`), 'utf8'),
    ) as {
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
    };

    assert.equal(manifest.schemaVersion, `texas-stage1-${cfg.slug}-witness-lists-manifest-v1`);
    assert.equal(manifest.jurisdiction, 'us-tx');
    assert.equal(manifest.session, cfg.session);
    assert.equal(manifest.summary.witnessListFilesCollected, cfg.expectedFiles);
    assert.equal(manifest.summary.distinctBillsWithHearings, cfg.expectedBills);
    assert.equal(manifest.summary.totalWitnessEntries, cfg.expectedEntries);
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
        totalWitnesses: number;
        counts: { FOR: number; AGAINST: number; ON: number; testified: number; registeredNotTestifying: number; writtenTestimony: number };
        sourceUrl: string;
        sourceSha256: string;
        witnesses: Array<{ mode: string; position: string; entry: string }>;
      }>;
    };
    assert.equal(doc.hearings.length, cfg.expectedFiles);
    const byKey = new Map(doc.hearings.map((h) => [h.key, h]));
    assert.equal(byKey.size, cfg.expectedFiles);

    for (const h of doc.hearings) {
      assert.equal(h.session, cfg.session);
      assert.match(h.sourceSha256, SHA256_RE);
      assert.match(h.sourceUrl, new RegExp(`^https://capitol\\.texas\\.gov/tlodocs/${cfg.session}/witlistbill/html/`));
      assert.ok(h.totalWitnesses > 0);
      assert.equal(h.totalWitnesses, h.witnesses.length);
      assert.equal(h.totalWitnesses, h.counts.FOR + h.counts.AGAINST + h.counts.ON);
      assert.equal(
        h.totalWitnesses,
        h.counts.testified + h.counts.registeredNotTestifying + h.counts.writtenTestimony,
      );
    }

    // Exact parity against all caption-verified gambling hearings in this session
    for (const gh of gambling.hearings.filter((x) => x.session === cfg.session)) {
      const full = byKey.get(gh.key);
      assert.ok(full, `Missing ${cfg.session} gambling hearing ${gh.key}`);
      assert.equal(full.totalWitnesses, gh.totalWitnesses);
      assert.deepEqual(full.counts, gh.counts);
    }
  }
});

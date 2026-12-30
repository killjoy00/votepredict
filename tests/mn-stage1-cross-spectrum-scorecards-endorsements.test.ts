import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const DATA_PATH = path.resolve('data/evidence/mn-cross-spectrum-scorecards-endorsements-2021-2026-20261230.json');
const MANIFEST_PATH = path.resolve('data/evidence/mn-cross-spectrum-scorecards-endorsements-manifest-20261230.json');

test('Minnesota Stage 1 cross-spectrum House & Senate scorecards and endorsements cover 6 publishers with verified provenance', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));

  assert.equal(data.schemaVersion, 'mn-cross-spectrum-scorecards-endorsements-v1');
  assert.equal(data.jurisdiction, 'us-mn');
  assert.equal(data.records.length, manifest.summary.totalRecords);
  assert.ok(manifest.summary.totalRecords >= 1400);
  assert.ok(manifest.summary.houseRecords >= 1100);
  assert.ok(manifest.summary.houseLrlLinkedRecords >= 750);
  assert.ok(manifest.summary.publishers.length >= 6);
  assert.ok(manifest.summary.spectrumsCovered.includes('labor_progressive'));
  assert.ok(manifest.summary.spectrumsCovered.includes('public_education_labor'));
  assert.ok(manifest.summary.spectrumsCovered.includes('environmental_progressive'));
  assert.ok(manifest.summary.spectrumsCovered.includes('second_amendment_gun_rights'));
  assert.ok(manifest.summary.spectrumsCovered.includes('pro_life_conservative'));
  assert.ok(manifest.summary.spectrumsCovered.includes('libertarian_conservative'));

  for (const s of data.sources) {
    assert.match(s.sha256, /^[0-9a-f]{64}$/);
    assert.ok(s.url.startsWith('https://'));
    assert.ok(s.bytes > 0);
  }

  const seenKeys = new Set<string>();
  for (const r of data.records) {
    assert.ok(!seenKeys.has(r.key), `duplicate key ${r.key}`);
    seenKeys.add(r.key);
    assert.match(r.sourceSha256, /^[0-9a-f]{64}$/);
    assert.ok(r.chamber === 'house' || r.chamber === 'senate');
    if (r.lrlId !== null) {
      assert.match(String(r.lrlId), /^\d+$/);
      assert.equal(r.candidateStatus, 'matched_lrl_member');
    } else {
      assert.equal(r.candidateStatus, 'not_in_lrl_member_roster');
    }
    if (r.scorePercent !== null) {
      assert.ok(r.scorePercent >= 0 && r.scorePercent <= 100);
    }
  }
});

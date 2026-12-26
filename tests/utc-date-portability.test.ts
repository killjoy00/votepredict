import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Pool } from 'pg';
import {
  parseCutoffInstant,
  readVerifiedMinnesotaReceiptBridge,
} from '../src/evidence/minnesota-unified-evidence';
import { previewRoster } from '../src/legislators/preseason-preview';
import {
  parseTexasCutoffInstant,
  readVerifiedTexasMemberEvidence,
} from '../src/sources/texas/unified-evidence';

const IMPOSSIBLE_DATES = [
  '2026-02-30',
  '2026-02-30T12:00:00Z',
  '2026-04-31',
  '2025-02-29',
  '2026-00-10',
  '2026-13-01',
  '2026-05-01T25:00:00Z',
  'bad',
] as const;

test('Minnesota and Texas cutoff parsers fail closed on impossible calendar dates like 2026-02-30', () => {
  for (const invalidAsOf of IMPOSSIBLE_DATES) {
    assert.equal(parseCutoffInstant(invalidAsOf).valid, false, `MN parser accepted invalid asOf=${invalidAsOf}`);
    assert.equal(parseTexasCutoffInstant(invalidAsOf).valid, false, `TX parser accepted invalid asOf=${invalidAsOf}`);

    const mnBridge = readVerifiedMinnesotaReceiptBridge('15416', { asOf: invalidAsOf });
    assert.equal(mnBridge.length, 0, `MN bridge leaked records for invalid asOf=${invalidAsOf}`);

    const txDossier = readVerifiedTexasMemberEvidence('house-1', { asOf: invalidAsOf });
    assert.ok(txDossier);
    assert.equal(txDossier.records.length, 0, `TX dossier leaked records for invalid asOf=${invalidAsOf}`);
  }

  // Re-audit regression check across full rosters for 2026-02-30.
  const mnTotalForImpossibleDate = previewRoster().reduce(
    (sum, s) => sum + readVerifiedMinnesotaReceiptBridge(s.lrlId, { asOf: '2026-02-30' }).length,
    0,
  );
  assert.equal(mnTotalForImpossibleDate, 0);

  const txRoster = JSON.parse(readFileSync('data/texas/90r-elected-roster-20261225.json', 'utf8')) as {
    seats: Array<{ seatId: string }>;
  };
  const txTotalForImpossibleDate = txRoster.seats.reduce(
    (sum, s) => sum + (readVerifiedTexasMemberEvidence(s.seatId, { asOf: '2026-02-30' })?.records.length ?? 0),
    0,
  );
  assert.equal(txTotalForImpossibleDate, 0);

  // Valid leap day (2024-02-29) must remain valid.
  assert.equal(parseCutoffInstant('2024-02-29').valid, true);
  assert.equal(parseTexasCutoffInstant('2024-02-29').valid, true);
});

test('Migration 0038 views project identical UTC calendar dates under America/Chicago and UTC sessions', async (t) => {
  const uri = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
  if (!uri) {
    t.skip('VOTEPREDICT_INTEGRATION_DATABASE_URL not configured');
    return;
  }
  const pool = new Pool({ connectionString: uri, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Insert a synthetic scorecard snapshot whose fetched_at is 01:30Z (previous day in America/Chicago).
    const snapshot = await client.query<{ id: string }>(`
      INSERT INTO senate_scorecard_snapshots (url, group_name, year, fetched_at, sha256, content_type, raw_text)
      VALUES ('https://example.invalid/tz-test', 'tz-test-org', 2025, '2025-03-10T01:30:00Z'::timestamptz, repeat('a', 64), 'text/plain', 'tz test')
      RETURNING id::text AS id
    `);
    const snapshotId = snapshot.rows[0].id;

    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const utcRow = (await client.query<{ observed_on: string }>(
      'SELECT observed_on::text AS observed_on FROM senate_scorecard_observed_v WHERE snapshot_id = $1::uuid',
      [snapshotId],
    )).rows[0];

    await client.query("SET LOCAL TIME ZONE 'America/Chicago'");
    const chicagoRow = (await client.query<{ observed_on: string }>(
      'SELECT observed_on::text AS observed_on FROM senate_scorecard_observed_v WHERE snapshot_id = $1::uuid',
      [snapshotId],
    )).rows[0];

    assert.equal(utcRow?.observed_on, '2025-03-10');
    assert.equal(chicagoRow?.observed_on, '2025-03-10');
    assert.equal(chicagoRow?.observed_on, utcRow?.observed_on);
    await client.query('ROLLBACK');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    await pool.end();
  }
});

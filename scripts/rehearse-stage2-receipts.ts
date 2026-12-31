import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { admitStage2Receipts } from '../src/evidence/stage2-admission';
import { STAGE2_VINTAGE } from '../src/evidence/stage2-receipts';
import { verifyStage2Receipts } from './stage2-verification';

async function main() {
  const url = new URL(process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL ?? '');
  assert(['127.0.0.1', 'localhost'].includes(url.hostname) && !url.search && !url.hash &&
    ['postgresql:', 'postgres:'].includes(url.protocol), 'Disposable local PostgreSQL required');
  const pool = new Pool({ connectionString: url.href, max: 1 });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES ('us-mn','Minnesota','US'),('us-tx','Texas','US') ON CONFLICT DO NOTHING");
    for (const [state, scope] of [['us-tx', 'bills'], ['us-mn', 'members'], ['us-tx', 'members']] as const) {
      const first = await admitStage2Receipts(db, state, scope);
      console.log(state, scope, first);
      assert.equal(first.inserted, first.checked);
      if (process.argv.includes('--replay')) {
        assert.deepEqual(await admitStage2Receipts(db, state, scope), { checked: first.checked, inserted: 0 });
        console.log(state, scope, 'identical replay verified');
        if (state === 'us-mn') {
          await db.query('SAVEPOINT drift');
          await db.query(`UPDATE public.stage2_receipts SET receipt=receipt || '{"drift":true}'
            WHERE ctid=(SELECT ctid FROM public.stage2_receipts WHERE jurisdiction=$1 AND vintage=$2 LIMIT 1)`,
            [state, STAGE2_VINTAGE]);
          await assert.rejects(admitStage2Receipts(db, state, scope), /Conflicting Stage 2 receipt/);
          await db.query('ROLLBACK TO SAVEPOINT drift');
        }
      }
    }
    await verifyStage2Receipts(db);
    await db.query('ROLLBACK');
    assert.equal((await db.query('SELECT 1 FROM public.stage2_receipts WHERE vintage=$1 LIMIT 1', [STAGE2_VINTAGE])).rowCount, 0);
    console.log('Stage 2 readback and rollback verified');
  } finally {
    db.release(true);
    await pool.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

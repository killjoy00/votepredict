import { loadTexasBillResearch } from '../src/sources/texas/stored-research';
import { admitFollowup } from '../src/evidence/stage2-followup-admission';
import { loadBillContext, series } from '../src/evidence/stage2-followup';
import { loadTexasUnifiedMemberEvidence } from '../src/sources/texas/unified-evidence';
import { loadProjectedMinnesotaReceipts } from '../src/evidence/minnesota-unified-evidence';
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
    for (const state of ['us-mn','us-tx'] as const) {
      const first = await admitFollowup(db,state);
      assert.equal(first.checked,first.inserted);
      console.log(state,'follow-up',first);
      if (process.argv.includes('--replay')) {
        assert.deepEqual(await admitFollowup(db,state),{checked:first.checked,inserted:0});
      }
    }
    const asOf='2027-01-02';
    const resolution=await loadTexasBillResearch(db,'89R','HJR1',asOf);
    assert(resolution && resolution.stage2Receipts?.source === 'db');
    assert.equal(resolution.billTextVersions.length,5);
    assert.equal(resolution.billAnalyses.length + resolution.fiscalNotes.length,8);
    assert(resolution.billTextVersions.every(r=>r.billIdentifier==='HJR1'));
    assert.equal(resolution.amendmentDocuments[0]?.contextSource,'db');
    const mn=await loadProjectedMinnesotaReceipts(db,'lrl:15640',asOf);
    assert(mn?.summary.recentRecords.some(r=>r.key.startsWith('receipt:mn-followup:') &&
      'contextSource' in r && r.contextSource==='db'));
    for (const identifier of ['TX-H-002','TX-H-080','TX-S-04']) {
      const tx=await loadTexasUnifiedMemberEvidence(db,{identifier,asOf});
      assert(tx?.records.some(r=>r.key.startsWith('tx:followup:') && 'contextSource' in r && r.contextSource==='db'));
    }
    const bill=await loadBillContext(db,'2023-2024','HF1',Date.parse(asOf));
    assert(bill.length>0 && bill.every(r=>r.contextSource==='db'));
    console.log('Follow-up SQL readback verified');
    await db.query('ROLLBACK');
    assert.equal((await db.query('SELECT 1 FROM public.stage2_receipts WHERE vintage=$1 LIMIT 1', [STAGE2_VINTAGE])).rowCount, 0);
    assert.equal((await db.query(`SELECT 1 FROM evidence_items WHERE metadata ? 'evidenceSeriesKey'
      AND metadata->>'evidenceSeriesKey'=ANY($1::text[]) LIMIT 1`,[[series('us-mn'),series('us-tx')]])).rowCount,0);
    console.log('Stage 2 readback and rollback verified');
  } finally {
    db.release(true);
    await pool.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

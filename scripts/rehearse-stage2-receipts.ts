import assert from 'node:assert/strict';
import { Pool, type PoolClient } from 'pg';
import { admitStage2Receipts } from '../src/evidence/stage2-admission';
import { isWaveReceipt, STAGE2_VINTAGE } from '../src/evidence/stage2-receipts';
import { loadProjectedMinnesotaReceipts } from '../src/evidence/minnesota-unified-evidence';
import { loadTexasUnifiedMemberEvidence } from '../src/sources/texas/unified-evidence';
import { loadTexasBillDetail, loadTexasPacReceipts } from '../src/sources/texas/stored-research';
import { loadDeepTexasBillResearch } from '../src/forecasting/deep-runtime';

async function verify(db: PoolClient) {
  const counts = await db.query(`SELECT jurisdiction, family, count(*)::int n,
    count(DISTINCT subject)::int subjects FROM public.stage2_receipts
    WHERE vintage=$1 GROUP BY jurisdiction,family ORDER BY jurisdiction,family`, [STAGE2_VINTAGE]);
  console.table(counts.rows);
  assert.deepEqual(Object.fromEntries(counts.rows.map(r => [r.jurisdiction + '/' + r.family, r.n])), {
    'us-mn/committee_vote': 31527, 'us-mn/testimony_role': 1851, 'us-mn/questionnaire_scorecard': 1044,
    'us-tx/bill_text': 92977, 'us-tx/bill_analysis': 17641, 'us-tx/fiscal_note': 21719,
    'us-tx/committee_vote': 46843, 'us-tx/floor_vote': 84324, 'us-tx/campaign_finance': 2298,
    'us-tx/pac_purpose': 41992, 'us-tx/statement': 96, 'us-tx/scorecard_questionnaire': 3,
  });
  assert.equal(counts.rows.find(r => r.family === 'bill_text').subjects, 48618);
  const floor = await db.query(`SELECT receipt->>'ballotProvenance' provenance, count(*)::int n
    FROM public.stage2_receipts WHERE jurisdiction='us-tx' AND family='floor_vote' AND vintage=$1
    GROUP BY 1 ORDER BY 1`, [STAGE2_VINTAGE]);
  assert.deepEqual(floor.rows, [
    { provenance: 'derived_from_unanimous_tally', n: 83994 },
    { provenance: 'printed_via_same_as_previous_roll_call', n: 330 },
  ]);

  // Prove SQL objects are consumed, including where the fallback produces identical JSON.
  const seen = new WeakSet<object>();
  const reader = { query: (async (sql: string, args: unknown[]) => {
    const result = await db.query(sql, args);
    if (sql.includes('FROM public.stage2_receipts')) {
      for (const row of result.rows) seen.add(row.receipt);
    }
    return result;
  }) as PoolClient['query'] };
  const asOf = '2027-01-01';
  const mn = await loadProjectedMinnesotaReceipts(reader, 'lrl:15513', asOf);
  const mnRows = mn?.summary.recentRecords.filter(r => isWaveReceipt(r.key)) ?? [];
  assert(mnRows.length > 0 && mnRows.every(r => seen.has(r)));
  const tx = await loadTexasUnifiedMemberEvidence(reader, { identifier: 'tx-lrl:5544', asOf, includeDerivedUnanimous: true });
  const txRows = tx?.records.filter(r => isWaveReceipt(r.key)) ?? [];
  assert.equal(txRows.filter(r => r.ballotProvenance).length, 2720);
  assert.equal(txRows.filter(r => r.family === 'committee_vote').length, 1657);
  assert(txRows.every(r => seen.has(r)));
  const pac = await loadTexasPacReceipts(reader, 5544, asOf);
  assert.equal(pac.length, 349);
  assert(pac.every(r => seen.has(r) && r.stance === null));
  const detail = await loadTexasBillDetail(reader, 'HB10', '89R', asOf);
  const packet = await loadDeepTexasBillResearch({ jurisdiction: 'us-tx', session: '89R', billIdentifier: 'HB10', asOf }, reader);
  assert(packet && packet.stage3ForecastingStatus === 'held');
  assert.deepEqual(detail.historicalBillTexts, packet.billTextVersions);
  assert.deepEqual(detail.historicalAnalysesAndFiscalNotes, [...packet.billAnalyses, ...packet.fiscalNotes]);
  for (const list of [detail.historicalBillTexts, detail.historicalAnalysesAndFiscalNotes,
    packet.billTextVersions, packet.billAnalyses, packet.fiscalNotes]) {
    assert(list.length > 0 && list.every(r => seen.has(r)));
  }
}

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
    await verify(db);
    await db.query('ROLLBACK');
    assert.equal((await db.query('SELECT 1 FROM public.stage2_receipts WHERE vintage=$1 LIMIT 1', [STAGE2_VINTAGE])).rowCount, 0);
    console.log('Stage 2 readback and rollback verified');
  } finally {
    db.release(true);
    await pool.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

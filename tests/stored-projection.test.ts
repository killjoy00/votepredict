import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool, type PoolClient } from 'pg';
import { isInFrozenProjection, isWaveReceipt, loadStage2Receipts, STAGE2_VINTAGE } from '../src/evidence/stage2-receipts';
import { storedProjection } from '../src/evidence/stored-projection';
import { loadProjectedMinnesotaReceipts, projectedMinnesotaReceipts } from '../src/evidence/minnesota-unified-evidence';
import { loadTexasUnifiedMemberEvidence, readVerifiedTexasMemberEvidence } from '../src/sources/texas/unified-evidence';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';

test('Projection reads preserve database objects in reviewed order and never merge incomplete or changed rows',async()=>{
  const approved=[{key:'b',value:2},{key:'a',value:1}];
  const rows=[{receipt:{key:'a',value:1}},{receipt:{key:'b',value:2}}];
  const db={query:(async()=>({rows})) as unknown as PoolClient['query']};
  const read=()=>storedProjection(db,'us-tx','TX-H-001',null,approved);
  const result=await read();
  assert.equal(result[0],rows[1].receipt);
  assert.equal(result[1],rows[0].receipt);
  rows[0].receipt.value=0;
  assert.equal(await read(),approved);
  rows.pop();
  assert.equal(await read(),approved);
  const failing=(code:string)=>({query:(async()=>{throw Object.assign(new Error('sql'),{code});}) as unknown as PoolClient['query']});
  assert.equal(await storedProjection(failing('42883'),'us-tx','TX-H-001',null,approved),approved);
  await assert.rejects(storedProjection(failing('57014'),'us-tx','TX-H-001',null,approved),{code:'57014'});
});

const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('Both state profiles and all forecast readers use the admitted snapshot, with no inferred service', {
  skip:!url || !['127.0.0.1','localhost'].includes(new URL(url).hostname),
},async()=>{
  const pool=new Pool({connectionString:url,max:1});
  const db=await pool.connect();
  const asOf='2026-12-29T00:00:00Z';
  const inputs=[{jurisdiction:'us-mn',projectedKey:'lrl:15538',asOf},
    {jurisdiction:'us-tx',projectedKey:'TX-H-001',asOf}] as const;
  try {
    await db.query('BEGIN');
    for (const input of inputs) {
      const {jurisdiction:state,projectedKey:key}=input;
      const approved=state==='us-mn'
        ? projectedMinnesotaReceipts(key,asOf)!.summary.recentRecords.filter(r=>isInFrozenProjection(r.key))
        : readVerifiedTexasMemberEvidence(key,{asOf})!.records.filter(r=>isInFrozenProjection(r.key));
      await db.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES($1,$1,'US') ON CONFLICT DO NOTHING",[state]);
      await db.query(`INSERT INTO projected_seats VALUES($1,'20261228',$2,$2,'Projected','pending','2026-12-27','{}')`,[state,key]);
      await db.query(`INSERT INTO projected_receipts(jurisdiction,snapshot,projected_key,receipt,usable_after)
        SELECT $1,'20261228',$2,item,(item->>'usableAfter')::timestamptz FROM jsonb_array_elements($3) item`,
      [state,key,JSON.stringify(approved)]);
      const atBoundary=await db.query("SELECT * FROM projected_evidence_asof($1,'20261228',$2,'2026-12-27T00:00:00Z')",[state,key]);
      assert.equal(atBoundary.rowCount,0);
      const seen=new Set<object>();
      const reader={query:(async (sql:string,params:unknown[])=>{
        const result=await db.query(sql,params);
        for (const row of result.rows) if(row.receipt) seen.add(row.receipt);
        return result;
      }) as PoolClient['query']};
      const profile=state==='us-mn'
        ? (await loadProjectedMinnesotaReceipts(reader,key,asOf))!.summary.recentRecords
        : (await loadTexasUnifiedMemberEvidence(reader,{identifier:key,asOf}))!.records;
      const frozen=profile.filter(x=>isInFrozenProjection(x.key));
      assert.equal(frozen.length,approved.length);
      assert.ok(frozen.length>0 && frozen.every(x=>seen.has(x)));
      for(const read of [loadQuickRuntimeUnifiedEvidencePage,loadQuickShadowUnifiedEvidencePage,loadDeepRuntimeUnifiedEvidencePage]){
        seen.clear();
        const page=await read(input,reader);
        assert.equal(page.membershipId,null);
        assert.equal(page.servesProbabilityWeights,false);
        assert.deepEqual(page.items,profile);
        assert.ok(page.items.every(x=>!isInFrozenProjection(x.key) || seen.has(x)));
      }
    }
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
});

test('Stage 2 receipts follow the database once admitted, and never cross state, seat or clock', {
  skip: !url || !['127.0.0.1','localhost'].includes(new URL(url).hostname),
}, async () => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('DELETE FROM stage2_receipts');
    await db.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US'),('us-tx','Texas','US') ON CONFLICT DO NOTHING");
    const receipt = { key: 'tx:stmt-wave:fixture', family: 'statement', lrlId: 5544, seatId: null, label: 'original',
      sourceUrl: 'https://example.org/test', sourceSha256: 'b'.repeat(64), usableAfter: '2026-12-30T00:00:00Z' };
    const insert = (state: string, row: { key: string } & Record<string, unknown>) => db.query(
      'INSERT INTO public.stage2_receipts VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [state, STAGE2_VINTAGE, 'tx-lrl:5544', row.key, receipt.family, receipt.usableAfter, row]);
    for (const [state, row] of [
      ['us-mn', receipt], ['us-tx', { ...receipt, seatId: 'TX-S-01' }],
      ['us-tx', { ...receipt, usableAfter: '2026-12-01' }], ['us-tx', { ...receipt, stance: 'supports' }],
    ] as const) {
      await db.query('SAVEPOINT invalid');
      await assert.rejects(insert(state, row), { code: '23514' });
      await db.query('ROLLBACK TO SAVEPOINT invalid');
    }
    const at = Date.parse(receipt.usableAfter);
    const bundle = [{ ...receipt, label: 'bundled' }];
    const read = async (ms: number, state: 'us-mn'|'us-tx' = 'us-tx') => {
      const { bySubject, origin } = await loadStage2Receipts(db, state, 'members', ['tx-lrl:5544'], ms, () => bundle);
      return { labels: bySubject.get('tx-lrl:5544')!.map(r => r.label), origin };
    };
    assert.deepEqual(await read(at + 1), { labels: ['bundled'], origin: { source: 'bundle', reason: 'never_admitted' } });
    await insert('us-tx', receipt);
    const stored = { source: 'db', vintage: STAGE2_VINTAGE };
    assert.deepEqual(await read(at + 1), { labels: ['original'], origin: stored });
    // The cutoff is exclusive, and a late row is not a reason to read the bundle.
    assert.deepEqual(await read(at), { labels: [], origin: stored });
    assert.deepEqual((await read(Number.NaN)).origin, { source: 'none', reason: 'invalid_request' });
    assert.deepEqual((await read(at + 1, 'us-mn')).labels, []);
    // Corrections, additions and removals all reach the reader.
    await db.query("UPDATE stage2_receipts SET receipt=receipt || '{\"label\":\"corrected\"}' WHERE receipt_key=$1", [receipt.key]);
    assert.deepEqual((await read(at + 1)).labels, ['corrected']);
    await insert('us-tx', { ...receipt, key: 'tx:stmt-wave:later', label: 'added' });
    assert.deepEqual((await read(at + 1)).labels, ['corrected', 'added']);
    const profile = await loadTexasUnifiedMemberEvidence(db, { identifier: 'tx-lrl:5544', asOf: '2026-12-31' });
    assert.deepEqual(profile!.records.filter(r => isWaveReceipt(r.key)).map(r => r.label), ['corrected', 'added']);
    assert.deepEqual(profile!.stage2Receipts, stored);
    await db.query('DELETE FROM stage2_receipts WHERE receipt_key=$1', [receipt.key]);
    assert.deepEqual((await read(at + 1)).labels, ['added']);
    // A rejected query is reported, never replaced by the bundle.
    const broken = { query: (async (sql: string, args: unknown[]) => {
      if (sql.includes('SELECT subject, receipt')) throw Object.assign(new Error('canceled'), { code: '57014' });
      return db.query(sql, args);
    }) as PoolClient['query'] };
    await assert.rejects(loadTexasUnifiedMemberEvidence(broken, { identifier: 'tx-lrl:5544', asOf: '2026-12-31' }), { code: '57014' });
    const premigration = { query: (async () => ({ rows: [{ present: false }] })) as unknown as PoolClient['query'] };
    assert.deepEqual((await loadStage2Receipts(premigration, 'us-tx', 'members', ['tx-lrl:5544'], at + 1, () => bundle)).origin,
      { source: 'bundle', reason: 'table_missing' });
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
});

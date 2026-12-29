import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool, type PoolClient } from 'pg';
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
        ? projectedMinnesotaReceipts(key,asOf)!.summary.recentRecords
        : readVerifiedTexasMemberEvidence(key,{asOf})!.records;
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
      assert.equal(profile.length,approved.length);
      assert.ok(profile.length>0 && profile.every(x=>seen.has(x)));
      for(const read of [loadQuickRuntimeUnifiedEvidencePage,loadQuickShadowUnifiedEvidencePage,loadDeepRuntimeUnifiedEvidencePage]){
        seen.clear();
        const page=await read(input,reader);
        assert.equal(page.membershipId,null);
        assert.equal(page.servesProbabilityWeights,false);
        assert.deepEqual(page.items,profile);
        assert.ok(page.items.every(x=>seen.has(x)));
      }
    }
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
});

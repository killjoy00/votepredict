// Run after full local Texas admission. This reads the same database snapshot through each consumer.
import assert from 'node:assert/strict';
import { Pool, type PoolClient } from 'pg';
import roster from '../data/texas/90r-elected-roster-20261225.json';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';
import { filterUnifiedTexasEvidence, loadTexasUnifiedMemberEvidence, readVerifiedTexasMemberEvidence } from '../src/sources/texas/unified-evidence';

async function audit() {
  const connectionString = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
  assert.ok(connectionString && ['localhost','127.0.0.1'].includes(new URL(connectionString).hostname));
  const pool = new Pool({ connectionString, max: 1 });
  const db = await pool.connect();
  const asOf = '2027-01-01';
  const readers = [loadQuickRuntimeUnifiedEvidencePage,loadQuickShadowUnifiedEvidencePage,loadDeepRuntimeUnifiedEvidencePage];
  let filled = 0, pending = 0, vacant = 0, documents = 0, covered = 0;
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for (const seat of roster.seats) {
      const projectedKey = seat.seatId;
      const args = { jurisdiction:'us-tx' as const, projectedKey, asOf };
      if (seat.vacant) {
        for (const read of readers) await assert.rejects(read(args,db), RangeError);
        vacant++;
        continue;
      }
      filled++;
      if (!seat.lrlMemberId) pending++;
      const cache = new Map<string, ReturnType<typeof run>>();
      function run(sql: string, params: unknown[]) { return db.query(sql, params); }
      const snapshot = { query: ((sql: string, params: unknown[]) => {
        const key = JSON.stringify([sql,params]);
        if (!cache.has(key)) cache.set(key,run(sql,params));
        return cache.get(key)!;
      }) as PoolClient['query'] };
      const dossier = await loadTexasUnifiedMemberEvidence(snapshot, { identifier:projectedKey, asOf });
      assert.ok(dossier && dossier.target.seatId === projectedKey);
      if (seat.lrlMemberId) assert.ok(dossier.summary.canonicalDbCount > 0, projectedKey);
      else assert.equal(dossier.summary.canonicalDbCount,0);
      const reference = readVerifiedTexasMemberEvidence(projectedKey,{ asOf })!;
      const indexed = (rows: typeof dossier.records) => rows.filter(r=>r.documentTerms?.length)
        .map(r=>JSON.stringify([r.family,r.sourceSha256,r.documentTerms])).sort();
      const terms = indexed(dossier.records);
      assert.deepEqual(terms,indexed(reference.records),projectedKey);
      documents += terms.length;
      if (terms.length) covered++;
      for (const family of ['statement','website','scorecard_questionnaire','context'] as const) {
        const api = filterUnifiedTexasEvidence(dossier.records, {family,pageSize:100});
        assert.ok(api.total <= 100, 'Extend audit pagination for larger families');
        for (const read of readers) {
          const page = await read({ ...args, family, limit:100 }, snapshot);
          assert.deepEqual(page.items,api.rows,projectedKey+' '+family+' '+read.name);
          assert.deepEqual(page.countsByFamily,dossier.summary.countsByFamily);
          assert.equal(page.membershipId,null);
          assert.equal(page.servesProbabilityWeights,false);
        }
      }
      if (filled % 25 === 0) console.log({filled,documents});
    }
    assert.deepEqual({filled,pending,vacant},{filled:178,pending:28,vacant:3});
    console.log({filled,pending,vacant,documents,covered});
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
}
audit().catch(error => { console.error(error); process.exitCode=1; });

// Run on an already admitted disposable database. No production connections or writes.
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';
import { loadTexasUnifiedEvidenceCoverageForMemberships } from '../src/sources/texas/forecast-evidence-access';
import { filterUnifiedTexasEvidence, loadTexasUnifiedMemberEvidence } from '../src/sources/texas/unified-evidence';

async function audit() {
  const connectionString = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
  assert.ok(connectionString && ['localhost','127.0.0.1'].includes(new URL(connectionString).hostname));
  const pool = new Pool({ connectionString, max: 1 });
  const db = await pool.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows } = await db.query<{ id: string; external_key: string; slug: string }>(
      `SELECT m.id, l.external_key, s.slug FROM memberships m
       JOIN legislators l ON l.id=m.legislator_id JOIN jurisdictions j ON l.jurisdiction_id=j.id AND j.slug='us-tx'
       JOIN legislative_sessions s ON s.id=m.session_id AND s.jurisdiction_id=j.id
       JOIN chambers c ON c.id=m.chamber_id AND c.jurisdiction_id=j.id ORDER BY l.external_key, s.slug DESC`);
    assert.equal(rows.filter(r => r.slug === '90r').length, 150);
    const people = new Set(rows.map(r => r.external_key));
    assert.equal(people.size, 264);
    console.log({ people: people.size, terms: rows.length });
    for (const asOf of ['2025-04-01','2027-01-01']) {
      // Coverage joins every historical term of the same person. Use one representative
      // per person here, with a separate identity check on every membership below.
      const selected = [...people].map(id => rows.find(r => r.external_key === id)!.id);
      const coverage = await loadTexasUnifiedEvidenceCoverageForMemberships(db, selected, asOf, { maxItems: 2 });
      console.log({ asOf, coverage: coverage.size });
      assert.equal(coverage.size, people.size);
      let total = 0, pages = 0, completed = 0;
      for (const identifier of people) {
        const terms = rows.filter(r => r.external_key === identifier);
        const profile = await loadTexasUnifiedMemberEvidence(db, { identifier, asOf });
        assert.ok(profile, identifier);
        const records = profile.records;
        assert.equal(new Set(records.map(r => r.key)).size, records.length, identifier);
        assert.ok(records.every(r => r.usableAfter && Date.parse(r.usableAfter) < Date.parse(asOf)), identifier);
        assert.deepEqual(coverage.get(terms[0].id)!.countsByFamily, profile.summary.countsByFamily, identifier);
        // Reuse only byte-identical SQL + bindings inside this person's repeatable-read
        // snapshot. All application transformations run again for every runtime page.
        const queries = new Map<string, ReturnType<typeof run>>();
        function run(sql: string, args: unknown[]) { return db.query(sql, args); }
        const snapshot = { query: ((sql: string, args: unknown[]) => {
          const key = JSON.stringify([sql, args]);
          if (!queries.has(key)) queries.set(key, run(sql, args));
          return queries.get(key)!;
        }) as typeof db.query };
        for (const term of terms.slice(1)) {
          const page = await loadQuickRuntimeUnifiedEvidencePage({
            jurisdiction: 'us-tx', membershipId: term.id, asOf, limit: 1 }, snapshot);
          assert.equal(page.total, records.length, identifier);
          assert.deepEqual(page.items, records.slice(0,1));
        }
        // All terms resolve to the same person ledger. Inspect each runtime page,
        // including the tail, against all five corresponding 100-row API pages.
        for (let offset = 0; offset < Math.max(records.length, 1); offset += 500) {
          const input = { jurisdiction: 'us-tx' as const, membershipId: terms[0].id, asOf, limit: 500, offset };
          const api = [];
          for (let pos = offset; pos < Math.min(offset + 500, records.length); pos += 100) {
            api.push(...filterUnifiedTexasEvidence(records, { page: 1 + pos/100, pageSize: 100 }).rows);
          }
          const expected = JSON.stringify(api);
          for (const load of [loadQuickRuntimeUnifiedEvidencePage, loadQuickShadowUnifiedEvidencePage, loadDeepRuntimeUnifiedEvidencePage]) {
            const page = await load(input, snapshot);
            assert.equal(page.total, records.length, identifier);
            assert.equal(page.servesProbabilityWeights, false);
            assert.ok(JSON.stringify(page.items) === expected, `${identifier} ${asOf} ${offset} ${load.name}`);
          }
          pages++;
        }
        total += records.length;
        if (++completed % 10 === 0) console.log({ asOf, completed, total, pages });
      }
      console.log({ asOf, memberships: coverage.size, completed, total, pages });
    }
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
}
audit().catch(error => { console.error(error); process.exitCode = 1; });

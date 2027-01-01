import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import texas from '../data/texas/90r-elected-roster-20261225.json';
import { previewRoster } from '../src/legislators/preseason-preview';
import { readVerifiedMinnesotaReceiptBridge, summarizeUnifiedMinnesotaEvidence } from '../src/evidence/minnesota-unified-evidence';
import { readVerifiedTexasMemberEvidence } from '../src/sources/texas/unified-evidence';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';

const readers = [loadQuickRuntimeUnifiedEvidencePage, loadQuickShadowUnifiedEvidencePage, loadDeepRuntimeUnifiedEvidencePage];
const asOf = '2027-01-01';
// A database without the evidence tables. Any other lookup, such as a service term, fails the test.
const db = { async query(sql: string) {
  if (sql.includes('projected_evidence_asof')) throw Object.assign(new Error('undefined function'), { code: '42883' });
  if (sql.includes("to_regclass('public.stage2_receipts')")) return { rows: [{ present: false }] };
  if (sql.includes("to_regclass('public.evidence_items')")) return { rows: [{ present: false }] };
  throw new Error('A projected receipt requires no inferred service');
} } as unknown as Pick<PoolClient,'query'>;

test('All Minnesota projections share their complete receipt contents with each runtime reader', async () => {
  let total = 0;
  for (const member of previewRoster()) {
    const projectedKey = 'lrl:' + member.lrlId;
    const records = readVerifiedMinnesotaReceiptBridge(member.lrlId, { memberName: member.name, asOf });
    const full = summarizeUnifiedMinnesotaEvidence(records, records.length);
    total += full.total;
    for (const read of readers) {
      const collected = [];
      let offset = 0;
      let lastPage;
      do {
        lastPage = await read({ jurisdiction:'us-mn', projectedKey, asOf, limit:500, offset }, db);
        assert.equal(lastPage.membershipId, null);
        assert.equal(lastPage.servesProbabilityWeights, false);
        collected.push(...lastPage.items);
        offset += lastPage.items.length;
      } while (lastPage.hasMore);
      assert.equal(lastPage.hasMore, false);
      assert.deepEqual(collected, full.recentRecords);
      assert.deepEqual(lastPage.countsByFamily, full.countsByFamily);
    }
  }
  assert.equal(total, 24484);
});

test('All pending Texas members retain seat-only evidence and no predecessor identity', async () => {
  const pending = texas.seats.filter(s => !s.vacant && s.lrlMemberId === null);
  assert.equal(pending.length, 28);
  for (const { seatId: projectedKey } of pending) {
    const dossier = readVerifiedTexasMemberEvidence(projectedKey, { asOf })!;
    assert.ok(dossier.records.length);
    for (const read of readers) {
      const args = { jurisdiction:'us-tx' as const, projectedKey, asOf };
      const page = await read({ ...args, limit:500 }, db);
      assert.equal(page.membershipId, null);
      assert.equal(page.lrlId, null);
      assert.equal(page.servesProbabilityWeights, false);
      assert.deepEqual(page.items, dossier.records);
      const finance = await read({ ...args, family:'campaign_finance', limit:1 }, db);
      assert.deepEqual(finance.items, dossier.records.filter(r=>r.family==='campaign_finance'));
    }
  }
});

test('Projection lookups enforce pagination, strict clocks, roster identity and jurisdiction', async () => {
  const mn = { jurisdiction:'us-mn' as const, projectedKey:'lrl:15301', asOf };
  const tx = { jurisdiction:'us-tx' as const, projectedKey:'TX-H-001', asOf };
  for (const read of readers) {
    const full = await read(mn,db);
    assert.ok(full.total>2);
    const second = await read({...mn,limit:1,offset:1},db);
    assert.deepEqual(second.items,full.items.slice(1,2));
    assert.ok(second.hasMore);
    for (const invalid of [
      { ...mn, asOf:'2026-11-27T06:00:00Z' }, { ...tx, asOf:texas.collectedAtUtc },
      { ...mn, projectedKey:'lrl:99999999' }, { ...tx, projectedKey:mn.projectedKey },
      { ...mn, projectedKey:tx.projectedKey }, { ...mn, asOf:'2027-02-30' },
      ...texas.seats.filter(s=>s.vacant).map(s=>({...tx,projectedKey:s.seatId})),
    ]) await assert.rejects(read(invalid,db),RangeError);
    // @ts-expect-error Reject malformed callers that bypass the discriminated union.
    await assert.rejects(read({...mn,membershipId:'unrelated'},db),RangeError);
  }
});

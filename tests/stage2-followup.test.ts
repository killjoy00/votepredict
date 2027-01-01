import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Pool } from 'pg';
import { admitFollowup } from '../src/evidence/stage2-followup-admission';
import {
  bundledBillContext,
  followupSnapshot,
  loadBillContext,
  isFollowup,
  series,
} from '../src/evidence/stage2-followup';
import { isInFrozenProjection, isWaveReceipt } from '../src/evidence/stage2-receipts';
import {
  readVerifiedMinnesotaReceiptBridge,
  readVerifiedMinnesotaBillReceipts,
} from '../src/evidence/minnesota-unified-evidence';
import {
  readVerifiedTexasMemberEvidence,
  loadTexasUnifiedMemberEvidence,
} from '../src/sources/texas/unified-evidence';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';
import coverage from '../data/evidence/closeout/coverage.json';
import roster from '../data/texas/90r-elected-roster-20261225.json';

const asOf = '2027-01-02';
test('2022 Minnesota Senate candidates require both official proofs, no invented Senate terms or dates', () => {
  const links = followupSnapshot('us-mn').filter((r) => r.identity);
  assert.deepEqual(links.map((r) => r.owner).sort(), ['Kari Rehrauer', 'Tama Theis', 'Tom Dippel']);
  for (const row of links) {
    const id = row.subject.slice(4);
    assert.equal(row.identity!.length, 2);
    assert.equal(row.sessionSlug, null);
    const find = (asOf: string) =>
      readVerifiedMinnesotaReceiptBridge(id, { asOf }).filter((r) => isFollowup(r.key));
    assert.deepEqual(find(row.usableAfter), []);
    assert.deepEqual(find('2026-02-30'), []);
    assert.equal(find(asOf).length, 1);
    assert.equal(find(asOf)[0].choice, null);
    assert.equal(isInFrozenProjection(row.key), false);
    assert.equal(isWaveReceipt(row.key), false);
  }
});

test('Texas follow-up resolves all 43 new subjects at their own capture clock, including 3 without LRL ids', () => {
  const rows = followupSnapshot('us-tx');
  assert.equal(rows.length, 43);
  assert.equal(rows.filter((r) => r.subject.startsWith('tx-90r:')).length, 3);
  assert.equal(rows.filter((r) => r.sessionSlug === '89r').length, 36);
  for (const row of rows) {
    const seat = roster.seats.find((s) => s.seatId === row.rosterSeat)!;
    assert.equal(seat.electedMemberName, row.owner);
    const find = (identifier: string, at: string) =>
      readVerifiedTexasMemberEvidence(identifier, { asOf: at })!.records.filter((r) => isFollowup(r.key));
    assert.deepEqual(find(seat.seatId, row.usableAfter), []);
    assert.deepEqual(find(seat.seatId, '2025-04-01'), []);
    const [r] = find(seat.seatId, asOf);
    assert.equal(r.key, row.key);
    assert.equal(r.family, row.family);
    assert.equal(r.lrlId, seat.lrlMemberId);
    assert.equal(r.choice, null);
    assert.equal(r.stance, null);
    assert(!r.eventKey && !r.ballotProvenance && !r.billIdentifier);
    assert(!isWaveReceipt(r.key) && !isInFrozenProjection(r.key));
    if (seat.lrlMemberId) assert.equal(find(row.subject, asOf)[0].key, r.key);
  }
  for (const id of ['TX-H-021', 'TX-H-063', 'TX-H-150']) {
    const records = readVerifiedTexasMemberEvidence(id, { asOf })!.records;
    assert(
      records.some(
        (r) =>
          r.family === 'scorecard_questionnaire' &&
          /^(tx:platform-review:|tx:original:scorecard_questionnaire:)/.test(r.key),
      ),
    );
    assert(!records.some((r) => isFollowup(r.key)));
  }
});

test('Compare all filled Texas seat records before and after collection, excluding standalone scorecards', () => {
  const seats = roster.seats.filter((s) => s.electedMemberName && !s.vacant);
  const count = (at: string) => {
    let statements = 0,
      questionnairesOnly = 0;
    for (const seat of seats) {
      const rows = readVerifiedTexasMemberEvidence(seat.seatId, { asOf: at })!.records;
      if (rows.some((r) => r.family === 'statement')) statements++;
      else if (rows.some((r) => r.family === 'scorecard_questionnaire' && !r.key.startsWith('tx:scorecard:')))
        questionnairesOnly++;
    }
    return [statements, questionnairesOnly, seats.length - statements - questionnairesOnly];
  };
  assert.deepEqual(count('2026-12-31T00:00:00Z'), [132, 3, 43]);
  assert.deepEqual(count(asOf), [174, 4, 0]);
});

test('Bill contexts reconcile by session and family, before/equal boundaries and wrong-state keys fail closed', () => {
  const docs = followupSnapshot('us-mn').filter((r) => r.billIdentifier);
  assert.equal(new Set(docs.map((r) => r.key)).size, docs.length);
  const testimony = docs.filter((r) => r.family === 'house_testimony');
  assert.equal(testimony.length, 1860);
  assert(
    !testimony.some((r) => /MEMBERS AYE|assumed the gavel|laid the bill|^Presentation from|@/i.test(r.excerpt)),
  );
  assert.equal(docs.filter((r) => r.family === 'house_summary').length, 2270);
  const notes = docs.filter((r) => r.family === 'fiscal_note');
  assert.equal(notes.length, 417);
  assert.equal(new Set(notes.map((r) => r.sourceSha256)).size, notes.length);
  assert.equal(new Set(notes.map((r) => r.subject)).size, 312);
  assert.equal(new Set(docs.map((r) => r.subject)).size, 1425);
  const senate = notes.filter((r) => r.sourceUrl.startsWith('https://assets.mnsenate.gov/'));
  assert.equal(senate.length, 23);
  for (const row of senate) {
    assert(row.sourceUrl.includes('/committees/' + row.sessionSlug + '/'));
    assert(row.excerpt.startsWith(row.billIdentifier! + ' '));
    assert(!row.index);
  }
  for (const [session, stats] of Object.entries(coverage.coverage)) {
    for (const family of ['house_summary', 'house_testimony', 'fiscal_note'] as const) {
      const matching = docs.filter((r) => r.sessionSlug === session && r.family === family);
      assert.equal(matching.length, stats[family].records);
      assert.equal(new Set(matching.map((r) => r.subject)).size, stats[family].covered);
      assert.equal(stats[family].covered + stats[family].unverified.length, stats.voted);
      for (const r of matching) {
        assert(
          (r.sourceUrl.startsWith('https://www.house.mn.gov/') ||
            (r.family === 'fiscal_note' &&
              /^https:\/\/(www\.|assets\.)?mnsenate\.gov\/committees\//.test(r.sourceUrl))) &&
            r.stance === null &&
            r.choice === null &&
            r.modelWeight === 0 &&
            r.publishedOn === null &&
            !r.owner,
        );
        assert(
          !bundledBillContext(session, r.billIdentifier!, Date.parse(r.usableAfter)).some((v) => v.key === r.key),
        );
      }
    }
  }
  assert.deepEqual(bundledBillContext('89R', 'HF1', null), []);
  assert.deepEqual(bundledBillContext('2023-2024', 'HB10', null), []);
  assert.deepEqual(bundledBillContext('2023-2024', 'HF1', NaN), []);
  for (const at of ['bad', '2027-02-30', '2027-01-02T16:00:00']) {
    assert.deepEqual(
      readVerifiedMinnesotaBillReceipts('HF1', { sessionSlug: '2023-2024', asOf: at }).billContext,
      [],
    );
  }
});

test('Retired December 28 commands stop before connection or credential discovery', () => {
  for (const flag of ['--rehearse', '--commit']) {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/deploy-stage12.ts', flag], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /December 28 import retired/);
  }
});

const url = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test(
  'Real SQL, replay, correction, withdrawal and all three forecast adapters',
  { skip: !url, timeout: 120000 },
  async () => {
    assert(['localhost', '127.0.0.1'].includes(new URL(url!).hostname));
    const pool = new Pool({ connectionString: url, max: 1 });
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query(
        "INSERT INTO jurisdictions(slug,name,country_code) VALUES ('us-mn','Minnesota','US'),('us-tx','Texas','US') ON CONFLICT DO NOTHING",
      );
      for (const state of ['us-mn', 'us-tx'] as const) {
        const first = await admitFollowup(db, state);
        assert.equal(first.inserted, first.checked);
        assert.deepEqual(await admitFollowup(db, state), { inserted: 0, checked: first.checked });
      }
      const sessionSlug = '2023-2024',
        billIdentifier = 'HF1';
      const bill = await loadBillContext(db, sessionSlug, billIdentifier, Date.parse(asOf));
      assert(bill.length && bill.every((r) => r.contextSource === 'db'));
      await db.query('SAVEPOINT wrong_state');
      await db.query(
        `UPDATE evidence_items SET metadata=jsonb_set(metadata,'{receipt,subject}','"tx-lrl:5544"')
      WHERE metadata->>'evidenceSeriesKey'=$1 AND metadata->>'subject'=$2`,
        [series('us-mn'), 'mn-bill:2023-2024:HF1'],
      );
      await assert.rejects(
        loadBillContext(db, sessionSlug, billIdentifier, Date.parse(asOf)),
        /Invalid follow-up/,
      );
      await db.query('ROLLBACK TO SAVEPOINT wrong_state');
      const sf73 = await loadBillContext(db, '2023-2024', 'SF73', Date.parse(asOf));
      const ninth = sf73.find((r) => r.family === 'fiscal_note' && r.excerpt.startsWith('SF73 - 9E -'));
      assert(ninth && ninth.contextSource === 'db');
      assert(ninth.sourceUrl.endsWith('Fin_20230425_SF73_9E-Fiscal-Note.pdf'));
      assert.equal(ninth.publishedOn, null);
      assert.deepEqual(await loadBillContext(db, '2023-2024', 'SF73', Date.parse('2023-04-30')), []);
      const seat = 'TX-H-080';
      const readTexas = async () =>
        (await loadTexasUnifiedMemberEvidence(db, { identifier: seat, asOf }))!.records.filter((r) =>
          isFollowup(r.key),
        );
      assert.equal((await readTexas()).length, 1);
      await db.query(
        `UPDATE evidence_items SET metadata=jsonb_set(metadata,'{receipt,excerpt}','"review correction"')
      WHERE metadata->>'evidenceSeriesKey'=$1 AND metadata->>'subject'=$2`,
        [series('us-tx'), 'tx-90r:' + seat],
      );
      assert.equal((await readTexas())[0].excerpt, 'review correction');
      await assert.rejects(admitFollowup(db, 'us-tx'), /Conflicting follow-up/);
      for (const read of [
        loadQuickRuntimeUnifiedEvidencePage,
        loadQuickShadowUnifiedEvidencePage,
        loadDeepRuntimeUnifiedEvidencePage,
      ]) {
        const mn = await read(
          { jurisdiction: 'us-mn', projectedKey: 'lrl:15640', asOf, sessionSlug, billIdentifier },
          db,
        );
        assert(mn.jurisdiction === 'us-mn');
        assert.deepEqual(mn.billContext, bill);
        assert(!mn.servesProbabilityWeights);
        const members = await read(
          { jurisdiction: 'us-mn', projectedKey: 'lrl:15640', asOf, family: 'questionnaire_scorecard' },
          db,
        );
        assert(members.items.some((r) => isFollowup(r.key) && 'contextSource' in r && r.contextSource === 'db'));
        const linked = await read(
          { jurisdiction: 'us-tx', projectedKey: 'TX-H-002', asOf, family: 'statement' },
          db,
        );
        assert(linked.items.some((r) => isFollowup(r.key) && 'contextSource' in r && r.contextSource === 'db'));
        const tx = await read({ jurisdiction: 'us-tx', projectedKey: seat, asOf, family: 'statement' }, db);
        assert(tx.items.some((r) => isFollowup(r.key) && r.excerpt === 'review correction'));
        assert(!('billContext' in tx) && !tx.servesProbabilityWeights);
      }
      await db.query(
        "DELETE FROM evidence_items WHERE metadata->>'evidenceSeriesKey'=$1 AND metadata->>'subject'=$2",
        [series('us-tx'), 'tx-90r:' + seat],
      );
      assert.deepEqual(await readTexas(), []);
    } finally {
      await db.query('ROLLBACK');
      db.release();
      await pool.end();
    }
  },
);

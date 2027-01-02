import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Pool } from 'pg';
import { admitFollowup } from '../src/evidence/stage2-followup-admission';
import {
  bundledBillContext,
  bundledAmendments,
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
import {
  loadDeepRuntimeUnifiedEvidencePage,
  loadDeepTexasBillResearch,
} from '../src/forecasting/deep-runtime';
import language from '../data/evidence/closeout/texas-language.json';
import oldCoverage from '../data/evidence/closeout/coverage.json';
import coverage from '../data/evidence/closeout/coverage-expanded.json';
import { loadTexasBillDetail, loadTexasBillResearch } from '../src/sources/texas/stored-research';
import {
  readVerifiedTexasBillDetail,
  searchTexasStage1BillIndex,
} from '../src/sources/texas/unified-evidence';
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
  const rows = followupSnapshot('us-tx').filter((r) => isFollowup(r.key));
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
  assert.equal(testimony.length, 1880);
  assert(
    !testimony.some((r) =>
      /MEMBERS AYE|assumed the gavel|laid the bill|^Presentation from|@/i.test(r.excerpt),
    ),
  );
  assert.equal(docs.filter((r) => r.family === 'house_summary').length, 2279);
  const notes = docs.filter((r) => r.family === 'fiscal_note');
  assert.equal(notes.length, 495);
  assert.equal(new Set(notes.map((r) => r.sourceSha256)).size, notes.length);
  assert.equal(new Set(notes.map((r) => r.subject)).size, 340);
  assert.equal(new Set(docs.map((r) => r.subject)).size, 1832);
  assert.equal(notes.filter((r) => r.label.startsWith('LBO · superseded')).length, 31);
  assert.equal(docs.filter((r) => r.family === 'senate_summary').length, 278);
  assert.equal(docs.filter((r) => r.family === 'introduced_text').length, 407);
  assert.equal(docs.filter((r) => r.family === 'house_written_testimony').length, 5);
  assert(
    !docs.some((r) =>
      /classified as nonpublic data|skip to footer|Contact a legislative librarian/i.test(r.excerpt),
    ),
  );
  const senate = notes.filter((r) => r.sourceUrl.startsWith('https://assets.mnsenate.gov/'));
  assert.equal(senate.filter((r) => !r.index).length, 23);
  for (const row of senate) {
    assert(row.sourceUrl.includes('/committees/' + row.sessionSlug + '/'));
    assert(row.excerpt.startsWith(row.billIdentifier! + ' '));
    if (row.index)
      assert(row.index.sourceUrl.startsWith('https://www.mnsenate.gov/api/schedule/daily?date='));
  }
  for (const [session, stats] of Object.entries(coverage.coverage)) {
    const families = ['house_summary', 'house_testimony', 'fiscal_note'] as const;
    const baseline = oldCoverage.coverage[session as keyof typeof oldCoverage.coverage];
    const absent = baseline.house_summary.unverified.filter(
      (b) => baseline.house_testimony.unverified.includes(b) && baseline.fiscal_note.unverified.includes(b),
    );
    const current = docs.filter((r) => r.sessionSlug === session);
    assert.deepEqual(
      current
        .filter((r) => r.family === 'introduced_text')
        .map((r) => r.billIdentifier)
        .sort(),
      absent,
    );
    assert.equal(new Set(current.map((r) => r.subject)).size, baseline.voted);
    const original = current.filter((r) => families.some((family) => family === r.family));
    assert.equal(new Set(original.map((r) => r.subject)).size, stats.originalFamilies.covered);
    assert.equal(original.length, stats.originalFamilies.records);
    const research = current.filter((r) => r.family !== 'introduced_text');
    assert.equal(research.length, stats.researchAndTestimony.records);
    assert.equal(new Set(research.map((r) => r.subject)).size, stats.researchAndTestimony.covered);
    assert.equal(current.length, stats.all.records);
    assert.deepEqual(stats.all.unverified, []);
    const ids = new Set(current.map((r) => r.billIdentifier!));
    for (const family of [
      ...families,
      'introduced_text',
      'senate_summary',
      'house_written_testimony',
    ] as const) {
      const matching = docs.filter((r) => r.sessionSlug === session && r.family === family);
      assert.equal(matching.length, stats[family].records);
      assert.equal(new Set(matching.map((r) => r.subject)).size, stats[family].covered);
      assert.equal(stats[family].covered + stats[family].unverified.length, stats.voted);
      const covered = new Set(matching.map((r) => r.billIdentifier));
      assert.deepEqual([...ids].filter((id) => !covered.has(id)).sort(), stats[family].unverified);
      for (const r of matching) {
        assert(
          [
            'www.house.mn.gov',
            'assets.mnsenate.gov',
            'www.revisor.mn.gov',
            'www.mnsenate.gov',
            'www.lbo.mn.gov',
            'lbo.mn.gov',
          ].includes(new URL(r.sourceUrl).hostname),
        );
        assert(
          r.stance === null && r.choice === null && r.modelWeight === 0 && r.publishedOn === null && !r.owner,
        );
        assert(
          !bundledBillContext(session, r.billIdentifier!, Date.parse(r.usableAfter)).some(
            (v) => v.key === r.key,
          ),
        );
      }
    }
  }
  const sr = readVerifiedMinnesotaBillReceipts('SR33', { sessionSlug: '2025-2026', asOf }).billContext;
  assert.equal(sr.length, 1);
  assert.equal(sr[0].family, 'introduced_text');
  assert.match(sr[0].excerpt, /escort the Governor/);
  assert.deepEqual(bundledBillContext('2023-2024', 'SR33', null), []);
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

test('All 50 new 90R texts match their filings and are withheld through both capture clocks', () => {
  const rows = followupSnapshot('us-tx').filter((r) => r.family === 'prefile_text');
  assert.equal(rows.length, 50);
  assert.equal(searchTexasStage1BillIndex({ session: '90R', asOf: '2027-01-01' }).total, 2243);
  assert.equal(searchTexasStage1BillIndex({ session: '90R', asOf }).total, 2293);
  for (const row of rows) {
    const id = row.billIdentifier!;
    assert.equal(row.subject, 'tx-bill:90R:' + id);
    assert.equal(isInFrozenProjection(row.key), false);
    assert.equal(row.publishedOn, null);
    assert.equal(row.modelWeight, 0);
    assert(row.index && Date.parse(row.usableAfter) >= Date.parse(row.index.fetchedAtUtc));
    assert(Date.parse(row.usableAfter) >= Date.parse(row.fetchedAtUtc));
    const early = readVerifiedTexasBillDetail(id, '90R', { asOf: row.usableAfter });
    assert.equal(early.prefile90RText, null);
    assert.equal(early.prefiles90R.length, 0);
    const visible = readVerifiedTexasBillDetail(id, '90R', { asOf });
    assert.equal(visible.prefiles90R.length, 1);
    assert.equal(visible.prefile90RText?.fullText, row.excerpt);
    assert(
      row.excerpt.startsWith('90(R) ' + visible.prefiles90R[0].displayIdentifier + ' - Introduced version'),
    );
  }
  assert.equal(readVerifiedTexasBillDetail('HB1625', '90R', { asOf: '2027-02-30' }).prefile90RText, null);
});

test('Reconcile TLO formats without treating amendment documents as enrolled bill versions', () => {
  const tables = Object.values(language.listings);
  assert.equal(tables.length, 14);
  assert.equal(
    tables.reduce((n, t) => n + t.htmlCount, 0),
    92977 + 2293,
  );
  const rows = followupSnapshot('us-tx').filter((r) => r.family === 'amendment_pdf');
  assert.equal(rows.length, 677);
  assert.equal(new Set(rows.map((r) => r.subject)).size, rows.length);
  const expected = Object.entries(language.listings).flatMap(([session, t]) => {
    assert.equal(t.htmlCount - t.htmlOnly.length + t.pdfOnly.length, t.pdfCount);
    return t.pdfOnly.map((name) => session + ':' + name + '.pdf');
  });
  assert.deepEqual(rows.map((r) => r.sessionSlug + ':' + r.locator).sort(), expected.sort());
  for (const r of rows) {
    const at = Date.parse(r.usableAfter);
    assert.equal(r.publishedOn, null);
    assert.equal(r.modelWeight, 0);
    assert.deepEqual(bundledAmendments(r.sessionSlug!, r.billIdentifier!, at), []);
    const [eligible] = bundledAmendments(r.sessionSlug!, r.billIdentifier!, at + 1);
    assert.equal(eligible?.key, r.key);
    assert(eligible.excerpt.length > 200);
  }
  const detail = readVerifiedTexasBillDetail('HJR1', '89R', { asOf });
  assert.equal(detail.amendmentDocuments.length, 1);
  assert(detail.historicalBillTexts.every((r) => r.versionCode !== 'A'));
  assert.deepEqual(readVerifiedTexasBillDetail('HJR1', '89R', { asOf: '2027-01-01' }).amendmentDocuments, []);
  assert.deepEqual(readVerifiedTexasBillDetail('HJR1', '89R', { asOf: 'bad' }).amendmentDocuments, []);
  assert.deepEqual(bundledAmendments('2025-2026', 'HF1', null), []);
  assert.equal(
    language.historiesWithText + Object.keys(language.unmatchedFilings).length,
    language.historyCount,
  );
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
      const resolution = await loadBillContext(db, '2025-2026', 'SR33', Date.parse(asOf));
      assert.equal(resolution[0].contextSource, 'db');
      const prefile = await loadTexasBillDetail(db, 'HJR95', '90R', asOf);
      assert(
        prefile.prefile90RText &&
          'contextSource' in prefile.prefile90RText &&
          prefile.prefile90RText.contextSource === 'db',
      );
      assert.match(prefile.prefile90RText.fullText, /90\(R\) HJR 95/);
      const research = (at: string) =>
        loadDeepTexasBillResearch(
          {
            jurisdiction: 'us-tx',
            session: '90R',
            billIdentifier: 'HJR95',
            asOf: at,
          },
          db,
        );
      const prefileResearch = await research(asOf);
      assert.equal(prefileResearch?.stage3ForecastingStatus, 'held');
      assert.deepEqual(prefileResearch?.prefile90RText, prefile.prefile90RText);
      assert('usableAfter' in prefile.prefile90RText);
      assert.equal(await research(String(prefile.prefile90RText.usableAfter)), null);
      assert.equal(await research('bad'), null);
      assert.equal(await research(''), null);
      assert.equal(await loadTexasBillResearch(db, '90R', 'HB101', '2026-12-25T04:40:10Z'), null);
      assert((await loadTexasBillResearch(db, '90R', 'HB101', asOf))?.prefile90RText);
      await db.query('SAVEPOINT withdraw_prefile');
      await db.query(
        `DELETE FROM evidence_items WHERE metadata->>'evidenceSeriesKey'=$1
        AND metadata->>'subject'='tx-bill:90R:HJR95'`,
        [series('us-tx')],
      );
      assert.equal(await research(asOf), null);
      assert.equal((await loadTexasBillDetail(db, 'HJR95', '90R', asOf)).prefile90RText, null);
      await db.query('ROLLBACK TO SAVEPOINT withdraw_prefile');
      const senate = await loadBillContext(db, '2021-2022', 'SF2673', Date.parse(asOf));
      assert(senate.some((r) => r.family === 'fiscal_note' && r.contextSource === 'db'));
      assert(senate.some((r) => r.family === 'senate_summary' && r.contextSource === 'db'));
      const packet = await loadTexasBillResearch(db, '89R', 'HJR1', asOf);
      assert.equal(packet?.amendmentDocuments[0]?.contextSource, 'db');
      assert.equal(packet?.amendmentDocuments[0]?.locator, 'HJ00001A.pdf');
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
        assert(
          members.items.some((r) => isFollowup(r.key) && 'contextSource' in r && r.contextSource === 'db'),
        );
        const linked = await read(
          { jurisdiction: 'us-tx', projectedKey: 'TX-H-002', asOf, family: 'statement' },
          db,
        );
        assert(
          linked.items.some((r) => isFollowup(r.key) && 'contextSource' in r && r.contextSource === 'db'),
        );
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

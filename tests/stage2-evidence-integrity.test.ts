import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { matchesBill, readVerifiedMinnesotaBillReceipts, readVerifiedMinnesotaReceiptBridge } from '../src/evidence/minnesota-unified-evidence';
import { getMnStage1Wave20261230Index } from '../src/evidence/minnesota-stage1-wave-20261230';
import { printedTexasDocumentDate, readVerifiedTexasBillAnalysesAndFiscalNotes } from '../src/sources/texas/bill-documents-stage2';
import { getTexasOutsideSpendingStats } from '../src/sources/texas/stage1-wave-20261230';
import { isTexasGamblingBill, offlineTexasRecords, readVerifiedTexasMemberEvidence } from '../src/sources/texas/unified-evidence';

test('Texas committee votes are gambling evidence only when the bill is about gambling', () => {
  const rows = [5544, 5822].flatMap((id) => 
    offlineTexasRecords(readVerifiedTexasMemberEvidence(`tx-lrl:${id}`)!, new Set(['floor_vote']), null))
    .filter((r) => r.key.startsWith('tx:senate-cmte-vote:'));
  const gambling = rows.filter((r) => r.gamblingRelated);
  assert.ok(rows.length > 1000 && gambling.length > 0 && gambling.length < rows.length / 50);
  assert.ok(gambling.every((r) => isTexasGamblingBill(r.sessionSlug!, r.billIdentifier)));
  // Every ballot on a gambling bill is tagged too, whatever the committee.
  assert.ok(rows.every((r) => r.gamblingRelated === isTexasGamblingBill(r.sessionSlug!, r.billIdentifier)));
  assert.ok(rows.every((r) => !/\n|\s{2,}/.test(r.label)));
});

test('Late Texas bill analyses stay hidden until their printed date', () => {
  const enrolled = (session: string, bill: string, asOf: string) =>
    readVerifiedTexasBillAnalysesAndFiscalNotes(session, bill, { asOf })
      .filter((d) => d.docType === 'bill_analysis' && d.availabilityBasis === 'printed_document_date');
  for (const [session, bill, printed] of [['88R', 'SB30', '2023-07-28'], ['884', 'SB4', '2024-02-09'], ['89R', 'SB2361', '2025-08-26']]) {
    assert.equal(enrolled(session, bill, printed).length, 0, `${session} ${bill}`);
    const later = enrolled(session, bill, new Date(Date.parse(printed) + 86400000).toISOString());
    assert.deepEqual(later.map((d) => d.printedOn), [printed]);
  }
  // Its printed date is unreadable ("5/242023"), so the capture time is the only safe clock.
  const unreadable = (asOf?: string) => readVerifiedTexasBillAnalysesAndFiscalNotes('88R', 'SB65', { asOf })
    .filter((d) => d.availabilityBasis === 'collection_timestamp');
  assert.equal(unreadable('2026-01-01').length, 0);
  assert.equal(unreadable().length, 1);
  assert.equal(printedTexasDocumentDate('5/242023'), null);
});

test('Texas amended expenditure reports are counted once', () => {
  const stats = getTexasOutsideSpendingStats();
  assert.deepEqual([stats.totalDirectExpenditures, stats.repeatedDirectExpenditures], [432, 32]);
});

test('Derived Texas floor rows never claim a publication date', () => {
  const { records: votes } = JSON.parse(gunzipSync(readFileSync('data/texas/senate-floor-votes-supplement-87r-89r-20261230.json.gz')).toString('utf8')) as
    { records: Array<{ publishedOn: string | null; availabilityBasis: string }> };
  assert.equal(votes.length, 3998);
  assert.ok(votes.every((r) => r.publishedOn === null && r.availabilityBasis === 'event_date'));
  const collector = readFileSync('scripts/collect-texas-stage1-senate-floor-unanimous-and-journal.py', 'utf8');
  assert.match(collector, /["']publishedOn["']: None/);
  assert.match(collector, /["']availabilityBasis["']: ["']event_date["']/);
});

test('Minnesota day-only dates become visible after that day, not during it', () => {
  const index = getMnStage1Wave20261230Index();
  const ids = new Set([...index.committeeBallotsByLrl.keys(), ...index.committeeRolesByLrl.keys(), ...index.scorecardsByLrl.keys()]);
  let checked = 0;
  for (const id of [...ids].slice(0, 25)) {
    for (const r of readVerifiedMinnesotaReceiptBridge(id)) {
      if (!r.usableAfter) continue;
      checked += 1;
      assert.ok(!r.usableAfter.endsWith('T00:00:00.000Z'), r.key);
    }
  }
  assert.ok(checked > 1000);
});

test('One Minnesota roll on two bills is evidence for both', () => {
  const roll = readVerifiedMinnesotaReceiptBridge('15510').find((r) => r.key.includes(':92001:88997:r1:'))!;
  assert.deepEqual(roll.billIdentifiers, ['HF1898', 'HF1433']);
  for (const bill of roll.billIdentifiers!) {
    assert.ok(matchesBill(roll, bill, '2021-2022') && roll.label.includes(bill));
    assert.ok(!matchesBill(roll, bill, '2023-2024'));
    assert.ok(readVerifiedMinnesotaBillReceipts(bill, { sessionSlug: '2021-2022' }).houseCommitteeRolls
      .some((r) => r.rollKey.endsWith(':92001:88997:r1')));
  }
});

test('A misspelled Minnesota scorecard name links to the member who held the seat', () => {
  const index = getMnStage1Wave20261230Index();
  assert.ok(index.scorecardsByLrl.get('15509')?.some((s) => s.key === 'mn-ext:mccl_2021_house:house:39B:19' && s.organization.includes('MCCL')));
});

test('A missing Minnesota evidence file is an error, not an empty result', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const empty = mkdtempSync(process.env.TMPDIR ? process.env.TMPDIR + '/mn-' : '/tmp/mn-');
  t.after(() => rmSync(empty, { recursive: true }));
  const root = process.cwd();
  const run = spawnSync(process.execPath, ['--import', `${root}/node_modules/tsx/dist/loader.mjs`, '-e',
    `import(${JSON.stringify(root + '/src/evidence/minnesota-stage1-wave-20261230.ts')}).then(m => (m.getMnStage1Wave20261230Index ?? m.default.getMnStage1Wave20261230Index)())`],
  { cwd: empty, encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /20261230/);
});

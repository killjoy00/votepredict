import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewFinanceContributionBlocks as review } from '../src/evidence/2027-gambling-finance-transaction-candidates.js';

const head = 'Schedule A1 - Contributions from political committees';
const org = 'Prairie Island Indian Community PAC (30555)';
const header = 'Date    Cash    In kind    Total';
const page = (...rows: string[]) => [head,org,header,...rows].join('\n');

test('explicit A1 identity, cash/in-kind and arithmetic retain page/line digests only', () => {
  const r = review(page('10/19/2024    $250.00    $0.00    $250.00','10/20/2024    1,000.00    50.25    1,050.25'));
  assert.equal(r.candidates.length,2);
  assert.deepEqual(r.candidates.map(c=>[c.date,c.cashCents,c.inKindCents,c.totalCents]),[
    ['2024-10-19',25000,0,25000],['2024-10-20',100000,5025,105025]]);
  assert.equal(r.candidates[0].transactionLine,4);
  assert.match(r.candidates[0].transactionLineSha256,/^[0-9a-f]{64}$/);
  assert.equal(r.verifiedTransactions,0);
  assert.equal(r.visualCertifications,0);
  assert.equal(r.positionInferenceAllowed,false);
  assert.equal(r.canonicalWriteAllowed,false);
  assert.equal(r.servingEligible,false);
  assert.equal(r.completeCoverage,false);
  assert.equal(r.modelWeight,0);
  assert.equal(r.candidates[0].visualReviewRequired,true);
  assert.equal(JSON.stringify(r).includes(org),false);
  assert.equal(JSON.stringify(r).includes('$250.00'),false);
});
test('do not attribute another donor or next page to previous block', () => {
  const text=page('10/19/2024 250 0 250','Unrelated private donor','10/20/2024 1000 0 1000')+'\f'+
    [head,'10/21/2024 300 0 300'].join('\n');
  const r=review(text);
  assert.equal(r.candidates.length,1);
  assert.equal(r.pageCount,2);
  assert.equal(JSON.stringify(r).includes('Unrelated private donor'),false);
});
test('blank ends a block and repeated exact dates/amounts keep distinct locators', () => {
  const r=review(page('10/19/2024 250 0 250','10/19/2024 250 0 250','','10/20/2024 500 0 500'));
  assert.equal(r.candidates.length,2);
  assert.notEqual(r.candidates[0].transactionLine,r.candidates[1].transactionLine);
});
test('older layout never assigns amounts', () => {
  const r=review([head,org,'Total Cash Date','250 250 10/19/2024'].join('\n'));
  assert.equal(r.candidates.length,0);
  assert.equal(r.holds[0].disposition,'geometry_hold');
  assert.equal('cashCents' in r.holds[0],false);
});
test('invalid date, negative, extra amount, zero and mismatched arithmetic held', () => {
  for(const row of ['02/30/2024 250 0 250','10/19/2024 -250 0 250','10/19/2024 250 0 250 500']) {
    const r=review(page(row));
    assert.equal(r.candidates.length,0);
    assert.equal(r.holds[0].disposition,'row_format_hold');
  }
  for(const row of ['10/19/2024 250 1 250','10/19/2024 0 0 0','10/19/2024 9007199254740991 0 9007199254740991']) {
    const r=review(page(row));
    assert.equal(r.candidates.length,0);
    assert.equal(r.holds[0].disposition,'arithmetic_hold');
  }
});
test('name-only, registration-only, wrong name/registration are not exact anchors', () => {
  for(const s of ['Prairie Island Indian Community PAC','30555','Prairie Island Indian Community PAC (30750)','Other fund (30555)']) {
    assert.equal(review([head,s,header,'10/19/2024 250 0 250'].join('\n')).candidates.length,0);
  }
});
test('mixed pages and expense-only or heading-after-identity remain unclassified', () => {
  const r=review(page('10/19/2024 250 0 250','Schedule B1 - Expenditures'));
  assert.equal(r.ambiguousPages,1);
  assert.equal(r.candidates.length,0);
  for(const text of [['Schedule B1 - Expenditures',org,header,'10/19/2024 250 0 250'],
    [org,header,'10/19/2024 250 0 250',head]]) {
    assert.equal(review(text.join('\n')).candidates.length,0);
  }
});
test('unknown header or intervening identity/address is an unparsed anchor, never a verified absence', () => {
  const r=review([head,org,'Another name or address',header,'10/19/2024 250 0 250'].join('\n'));
  assert.equal(r.unparsedAnchors,1);
  assert.equal(r.candidates.length,0);
  assert.equal(r.completeCoverage,false);
});
test('explicit bounds and empty input fail closed', () => {
  assert.throws(()=>review(''),/FINANCE_BLOCK_TEXT/);
  assert.throws(()=>review('a'.repeat(2000001)),/FINANCE_BLOCK_TEXT/);
  assert.throws(()=>review(Array(201).fill('a').join('\f')),/FINANCE_BLOCK_PAGES/);
  assert.throws(()=>review(Array(10001).fill('a').join('\n')),/FINANCE_BLOCK_LINES/);
});

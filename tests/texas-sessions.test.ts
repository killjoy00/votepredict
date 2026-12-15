import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getTexasRegularSession,
  TEXAS_2027_SOURCE_CODE,
  TEXAS_CHAMBER_SEATS,
  TEXAS_HISTORICAL_SOURCE_CODES,
  TEXAS_JURISDICTION_SLUG,
  TEXAS_REGULAR_SESSIONS,
} from '../src/sources/texas/sessions';

test('Texas metadata defines distinct jurisdiction and regular session keys', () => {
  assert.equal(TEXAS_JURISDICTION_SLUG, 'us-tx');
  assert.equal(TEXAS_CHAMBER_SEATS.house, 150);
  assert.equal(TEXAS_CHAMBER_SEATS.senate, 31);
  assert.equal(new Set(TEXAS_REGULAR_SESSIONS.map((session) => session.slug)).size, 4);
  assert.equal(getTexasRegularSession('90r').sourceCode, '90R');
  assert.equal(getTexasRegularSession('90R').convenesOn, '2027-01-12');
  assert.equal(getTexasRegularSession('90R').adjournsOn, '2027-05-31');
});

test('Texas pre-session data cannot silently join the historical source candidates', () => {
  assert.deepEqual([...TEXAS_HISTORICAL_SOURCE_CODES], ['87R', '88R', '89R']);
  assert.equal([...TEXAS_HISTORICAL_SOURCE_CODES as readonly string[]].includes(TEXAS_2027_SOURCE_CODE), false);
  for (const code of TEXAS_HISTORICAL_SOURCE_CODES) {
    assert.ok(getTexasRegularSession(code).adjournsOn < getTexasRegularSession(TEXAS_2027_SOURCE_CODE).convenesOn);
  }
});

test('Texas regular-session lookup rejects called sessions and ambiguous aliases', () => {
  for (const code of ['89S1', '89(1)', '90S1', '2027-2028', '302', '86R', '']) {
    assert.throws(() => getTexasRegularSession(code), /Unsupported Texas regular session/);
  }
});

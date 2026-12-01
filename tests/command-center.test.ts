import test from 'node:test';
import assert from 'node:assert/strict';
import { activeDestination, billComparisonHref, DASHBOARD_ROUTES, PRIMARY_DESTINATIONS } from '../src/dashboard/navigation.js';
import { chamberComposition, formatRecordDate, safeSourceHref, storedSessionState, type StoredSession } from '../src/dashboard/command-center-model.js';

test('all primary routes and nested research destinations resolve to their parent', () => {
  for (const item of PRIMARY_DESTINATIONS) assert.equal(activeDestination(item.href), item.key);
  assert.equal(activeDestination('/dashboard/legislators/preseason/123'), 'legislators');
  assert.equal(activeDestination('/dashboard/forecasts/new'), 'forecasts');
  assert.equal(activeDestination('/dashboard/introduction'), 'forecasts');
  assert.equal(activeDestination('/dashboard/forecasts/abc'), 'forecasts');
  assert.equal(activeDestination('/dashboard/legislators-other'), undefined);
  assert.equal(activeDestination('/dashboard/unknown'), undefined);
  assert.equal(activeDestination('/dashboard/'), 'home');
  assert.equal(DASHBOARD_ROUTES.billComparison, '/dashboard/bills/compare');
  assert.equal(billComparisonHref('bill/123'), '/dashboard/bills/compare?bill=bill%2F123');
});

test('future or ended session records cannot supply the current roster panel', () => {
  const base: StoredSession = { id: 'x', slug: '2025-2026', name: 'Test', starts_on: '2025-01-01', ends_on: '2026-12-31', as_of: '2026-11-30' };
  assert.equal(storedSessionState(base), 'current-range');
  assert.equal(storedSessionState({...base, starts_on: '2027-01-01', ends_on: '2028-12-31'}), 'future');
  assert.equal(storedSessionState({...base, ends_on: '2026-01-01'}), 'ended');
  assert.equal(storedSessionState({...base, starts_on: null}), 'unknown');
  assert.equal(storedSessionState({...base, ends_on: null}), 'unknown');
});

test('chamber summaries distinguish absence from unknown party and keep chambers separate', () => {
  const rows = [
    { chamber_slug: 'house', chamber_name: 'House', party: 'A', members: 2 },
    { chamber_slug: 'house', chamber_name: 'House', party: 'A', members: 1 },
    { chamber_slug: 'house', chamber_name: 'House', party: null, members: 1 },
    { chamber_slug: 'senate', chamber_name: 'Senate', party: null, members: 0 },
  ];
  const [house, senate] = chamberComposition(rows);
  assert.equal(house.total, 4);
  assert.deepEqual(house.parties, [{party:'A',count:3},{party:'Party not recorded',count:1}]);
  assert.equal(senate.total, 0);
  assert.deepEqual(senate.parties, []);
  assert.equal(formatRecordDate(null), 'Not recorded');
  assert.equal(formatRecordDate('2026-11-30', true), 'Nov 30, 2026');
});

test('source links never accept active URL schemes or credentials', () => {
  assert.equal(safeSourceHref('https://www.revisor.mn.gov/bills/123'), 'https://www.revisor.mn.gov/bills/123');
  assert.equal(safeSourceHref('javascript:alert(1)'), undefined);
  assert.equal(safeSourceHref('https://user:password@example.org/'), undefined);
  assert.equal(safeSourceHref(null), undefined);
});

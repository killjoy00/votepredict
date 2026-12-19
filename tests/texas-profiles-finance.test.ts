import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicTexasProfileBundle,
  normalizeTexasName,
  texasLrlExternalKey,
  validateTexasDistrict,
  validateTexasProfileInput,
  validateTexasTecFinanceInput,
} from '../src/sources/texas/profile-finance-admission.js';
import {
  TEXAS_DIRECTORY_COUNT_SQL,
  TEXAS_DIRECTORY_SQL,
  TEXAS_LEGISLATOR_IDENTITY_SQL,
  TEXAS_WORKSPACE_SUMMARY_SQL,
  loadPublicTexasProvisionalDirectory,
  loadTexasLegislatorProfile,
  texasDirectoryFilters,
  texasDirectoryHref,
} from '../src/sources/texas/legislators.js';

test('Texas profile and TEC finance validators enforce seat bounds, LRL keys, and 8-digit filer IDs', () => {
  assert.equal(texasLrlExternalKey(5926), 'tx-lrl:5926');
  assert.throws(() => texasLrlExternalKey(0));
  assert.equal(normalizeTexasName('  Brent A. Money  '), 'brent a money');

  validateTexasDistrict('house', 150);
  validateTexasDistrict('senate', 31);
  assert.throws(() => validateTexasDistrict('house', 151));
  assert.throws(() => validateTexasDistrict('senate', 32));

  const validSha = 'a'.repeat(64);
  validateTexasProfileInput({
    lrlId: 5926,
    name: 'Brent A. Money',
    party: 'REP',
    chamber: 'house',
    district: 2,
    session: '90R',
    status: 'provisional',
    officialUrl: 'https://www.lrl.texas.gov/legeLeaders/members/partyListSession.cfm?leg=90',
    sourceSha256: validSha,
    sourceFetchedAt: '2026-12-16T00:00:00Z',
  });
  assert.throws(() => validateTexasProfileInput({
    lrlId: 5926,
    name: 'Brent A. Money',
    party: 'REP',
    chamber: 'house',
    district: 2,
    session: '90R',
    status: 'provisional',
    officialUrl: 'ftp://invalid.example.com',
    sourceSha256: validSha,
    sourceFetchedAt: '2026-12-16T00:00:00Z',
  }));

  validateTexasTecFinanceInput({
    lrlId: 5926,
    session: '90R',
    filerId: '00088123',
    relationship: 'direct_candidate_or_officeholder',
    reportCount: 12,
    contributionRows: 240,
    expenditureRows: 110,
    loanRows: 2,
    periodLabel: '2025-2026',
    sourceUrl: 'https://www.ethics.texas.gov/data-reports/campaign-finance/',
    sourceSha256: validSha,
    fetchedAt: '2026-12-15T00:00:00Z',
  });
  assert.throws(() => validateTexasTecFinanceInput({
    lrlId: 5926,
    session: '90R',
    filerId: '123',
    relationship: 'direct_candidate_or_officeholder',
    reportCount: 1,
    contributionRows: 0,
    expenditureRows: 0,
    loanRows: 0,
    periodLabel: '2025-2026',
    sourceUrl: 'https://www.ethics.texas.gov/',
    sourceSha256: validSha,
    fetchedAt: '2026-12-15T00:00:00Z',
  }));
});

test('buildPublicTexasProfileBundle builds valid verified public Texas profiles and prior offices', () => {
  const bundle = buildPublicTexasProfileBundle();
  assert.ok(bundle.profiles.length >= 100);
  assert.ok((bundle.priorOffices?.length ?? 0) === 18);
  for (const profile of bundle.profiles) validateTexasProfileInput(profile);
});

test('Texas directory filters, provisional directory, and us-tx SQL guards preserve state isolation', async () => {
  const filters = texasDirectoryFilters({ session: '90R', chamber: 'senate', party: 'rep', q: 'money', page: '2' });
  assert.deepEqual(filters, { session: '90r', chamber: 'senate', party: 'REP', q: 'money', page: 2 });
  assert.equal(
    texasDirectoryHref('/dashboard/texas/legislators', filters),
    '/dashboard/texas/legislators?session=90r&chamber=senate&party=REP&q=money&page=2',
  );

  const provisional = loadPublicTexasProvisionalDirectory(texasDirectoryFilters({ q: 'Money' }));
  assert.ok(provisional.total >= 1);
  assert.ok(provisional.rows.some((r) => r.lrlId === 5926));
  assert.equal(provisional.seatExceptions.length, 4);

  // Non-UUID legislator IDs fail closed without querying DB
  assert.equal(await loadTexasLegislatorProfile('not-a-uuid'), undefined);

  // Every SQL contract is strictly scoped to us-tx
  assert.match(TEXAS_WORKSPACE_SUMMARY_SQL, /slug = 'us-tx'/);
  assert.match(TEXAS_DIRECTORY_SQL, /j\.slug = 'us-tx'/);
  assert.match(TEXAS_DIRECTORY_COUNT_SQL, /j\.slug = 'us-tx'/);
  assert.match(TEXAS_LEGISLATOR_IDENTITY_SQL, /j\.slug = 'us-tx'/);
});

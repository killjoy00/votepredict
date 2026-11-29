import test from 'node:test';
import assert from 'node:assert/strict';
import { evidencePage, evidenceSourceLink, evidenceSqlParams, libraryFilters, libraryQuery, summarizeEvidenceFacets, type EvidenceFacet } from '../src/legislators/evidence-library.js';

const base: EvidenceFacet = { membership_id: 'm1', session_name: '2025–26', chamber_name: 'House', district: '1A', source_kind: 'campaign_website', superseded: false, item_count: 4 };
const facets = [base, { ...base, superseded: true, item_count: 1 }, { ...base, membership_id: 'm2', session_name: '2023–24', source_kind: 'member_primary_article', item_count: 3 }];

test('source inventory separates superseded counts and preserves membership distinctions', () => {
  const result = summarizeEvidenceFacets(facets);
  assert.equal(result.current, 7);
  assert.equal(result.superseded, 1);
  assert.equal(result.terms.length, 2);
  assert.deepEqual(result.families, [{ family: 'campaign_website', current: 4, superseded: 1 }, { family: 'member_primary_article', current: 3, superseded: 0 }]);
  assert.equal(summarizeEvidenceFacets([]).current, 0);
});

test('filters fail closed to allowed options, default to non-superseded and preserve literal search', () => {
  const f = libraryFilters({ term: 'm1', family: 'campaign_website', status: 'all', kind: 'fact', q: '  100%_  ', page: '9' }, facets);
  assert.deepEqual(evidenceSqlParams('member', f), ['member', 'm1', 'campaign_website', 'all', 'fact', '100%_']);
  assert.equal(libraryQuery(f, 2), '?term=m1&family=campaign_website&kind=fact&q=100%25_&status=all&page=2');
  const invalid = libraryFilters({ term: 'other', family: ['one', 'two'], status: 'unknown', kind: 'bad', page: '-1' }, facets);
  assert.deepEqual(invalid, { term: 'all', family: 'all', status: 'current', kind: 'all', q: '', page: 1 });
  assert.deepEqual(evidencePage(0, 999), { page: 1, pageCount: 1, offset: 0 });
  assert.deepEqual(evidencePage(49, 999), { page: 3, pageCount: 3, offset: 48 });
});

test('source links are only ordinary web URLs with no embedded credentials', () => {
  assert.equal(evidenceSourceLink('https://example.org/path'), 'https://example.org/path');
  assert.equal(evidenceSourceLink('file:///a'), undefined);
  assert.equal(evidenceSourceLink('https://user:pass@example.org/'), undefined);
});

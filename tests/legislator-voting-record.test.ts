import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterVotingRecords, fraction, paginateVotingRecords, parseVotingFilters,
  partyComparison, publicSourceUrl, summarizeVotingTerms, votingQuery,
  type VotingRecordRow, type VotingTerm,
} from '../src/legislators/voting-record.js';

const term: VotingTerm = { membership_id: 'm1', session_name: '2025–26', chamber_name: 'House', party: 'DFL', district: '1A' };
const emptyTerm = { ...term, membership_id: 'm2', session_name: '2023–24' };
function vote(overrides: Partial<VotingRecordRow> = {}): VotingRecordRow {
  return {
    membership_id: 'm1', vote_event_id: 'v1', occurred_on: '2025-05-03',
    vote_kind: 'passage', is_passage: true, choice: 'yea', party: 'DFL',
    identifier: 'HF 123', title: 'Example bill', motion_excerpt: 'On final passage',
    motion_truncated: false, journal_page: '321', source_url: 'https://example.org/journal',
    yea_count: 10, nay_count: 5, other_count: 0, passed: true,
    peer_yea: 9, peer_nay: 5, party_yea: 2, party_nay: 3, ...overrides,
  };
}

test('party comparison requires distinct binary peer majority; no self or tiny/tied party comparison', () => {
  assert.equal(partyComparison(vote()), 'departure');
  assert.equal(partyComparison(vote({ choice: 'nay' })), 'aligned');
  assert.equal(partyComparison(vote({ party_yea: 1, party_nay: 1 })), 'unavailable');
  assert.equal(partyComparison(vote({ party_yea: 1, party_nay: 0 })), 'unavailable');
  assert.equal(partyComparison(vote({ party: 'Independent' })), 'unavailable');
  assert.equal(partyComparison(vote({ choice: 'other' })), 'unavailable');
  assert.equal(partyComparison(vote({ choice: null })), 'unavailable');
});

test('term summaries preserve nonbinary and conflicting choices and compare exactly matched events', () => {
  const summaries = summarizeVotingTerms([term, emptyTerm], [
    vote({ peer_yea: 1, peer_nay: 1 }),
    vote({ vote_event_id: 'v2', choice: 'nay', peer_yea: 9, peer_nay: 1 }),
    vote({ vote_event_id: 'v3', choice: 'yea', peer_yea: 0, peer_nay: 0, party_yea: 0, party_nay: 0 }),
    vote({ vote_event_id: 'v4', choice: 'other' }),
    vote({ vote_event_id: 'v5', choice: null }),
    vote({ vote_event_id: 'v6', choice: 'nay', is_passage: false, vote_kind: 'amendment' }),
  ]);
  const [s, empty] = summaries;
  assert.equal(s.recorded, 6);
  assert.equal(s.binary, 4);
  assert.equal(s.other, 1);
  assert.equal(s.conflicts, 1);
  assert.equal(s.passageYea, 2);
  assert.equal(s.passageNay, 1);
  assert.equal(s.departures, 1);
  assert.equal(s.comparable, 3);
  assert.equal(s.matchedPassage, 2);
  assert.equal(s.matchedMemberYea, 1);
  assert.equal(fraction(s.matchedPeerYeaShareSum, s.matchedPassage), 0.7);
  assert.equal(empty.recorded, 0);
  assert.equal(fraction(empty.departures, empty.comparable), undefined);
});

test('combined ledger filters, search and pagination preserve exact scope', () => {
  const rows = [vote(), vote({ vote_event_id: 'v2', choice: 'nay' }), vote({ vote_event_id: 'v3', membership_id: 'm2' })];
  const filters = parseVotingFilters({ term: 'm1', kind: 'passage', choice: 'yea', party: 'departure', q: 'HF123', page: '99' }, [term, emptyTerm]);
  const result = paginateVotingRecords(filterVotingRecords(rows, filters), filters.page);
  assert.deepEqual(result.rows.map((r) => r.vote_event_id), ['v1']);
  assert.equal(result.page, 1);
  assert.equal(result.pageCount, 1);
  assert.equal(votingQuery(filters, 2), '?term=m1&kind=passage&choice=yea&party=departure&q=HF123&page=2');
  const invalid = parseVotingFilters({ term: 'invalid', kind: 'invalid', choice: ['yea', 'nay'], page: '-4' }, [term]);
  assert.equal(invalid.term, 'all');
  assert.equal(invalid.kind, 'all');
  assert.equal(invalid.choice, 'all');
  assert.equal(invalid.page, 1);
  const all = parseVotingFilters({}, [term]);
  const many = Array.from({ length: 85 }, (_, i) => vote({ vote_event_id: String(i) }));
  assert.equal(paginateVotingRecords(filterVotingRecords(many, all), 2).rows.length, 40);
  assert.equal(paginateVotingRecords(many, 3).rows.length, 5);
  assert.equal(paginateVotingRecords([], 500).page, 1);
});

test('source anchors accept only ordinary HTTP(S) URLs without credentials', () => {
  assert.equal(publicSourceUrl('https://example.org/journal'), 'https://example.org/journal');
  assert.equal(publicSourceUrl('javascript:alert(1)'), undefined);
  assert.equal(publicSourceUrl('https://name:password@example.org/'), undefined);
  assert.equal(publicSourceUrl('/relative'), undefined);
});

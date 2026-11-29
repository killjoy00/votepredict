/** Descriptive, read-only profile data. Never an input to the forecasting model. */
export interface VotingTerm {
  membership_id: string;
  session_name: string;
  chamber_name: string;
  party: string;
  district: string;
}

export interface VotingRecordRow {
  membership_id: string;
  vote_event_id: string;
  occurred_on: string;
  vote_kind: string;
  is_passage: boolean;
  choice: string | null;
  party: string;
  identifier: string | null;
  title: string | null;
  motion_excerpt: string;
  motion_truncated: boolean;
  journal_page: string | null;
  source_url: string;
  yea_count: number;
  nay_count: number;
  other_count: number;
  passed: boolean | null;
  peer_yea: number;
  peer_nay: number;
  party_yea: number;
  party_nay: number;
}

// One row per matched membership/event. Identical aliases are deduplicated;
// conflicting choices remain visible as unknown, never guessed.
// Peers are identified by recorded membership, not source-name strings.
// No missing ballot is manufactured, and the subject is excluded from benchmarks.
export const VOTING_RECORD_SQL = `
  WITH target AS (
    SELECT m.id AS membership_id, ve.id AS vote_event_id,
           CASE WHEN count(DISTINCT mv.choice) = 1 THEN min(mv.choice) END AS choice
      FROM memberships m
      JOIN member_votes mv ON mv.membership_id = m.id
      JOIN vote_events ve ON ve.id = mv.vote_event_id
        AND ve.session_id = m.session_id AND ve.chamber_id = m.chamber_id
     WHERE m.legislator_id = $1
     GROUP BY m.id, ve.id
  )
  SELECT t.membership_id, t.vote_event_id, t.choice, m.party,
         ve.occurred_on::text, ve.vote_kind, ve.is_passage,
         b.identifier, b.title,
         left(ve.motion_text, 500) AS motion_excerpt,
         length(ve.motion_text) > 500 AS motion_truncated,
         ve.journal_page, sd.source_url, ve.yea_count, ve.nay_count,
         ve.other_count, ve.passed,
         peers.peer_yea, peers.peer_nay, peers.party_yea, peers.party_nay
    FROM target t
    JOIN memberships m ON m.id = t.membership_id
    JOIN vote_events ve ON ve.id = t.vote_event_id
    JOIN source_documents sd ON sd.id = ve.source_document_id
    LEFT JOIN bills b ON b.id = ve.bill_id AND b.session_id = ve.session_id
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE p.choice = 'yea')::int AS peer_yea,
             count(*) FILTER (WHERE p.choice = 'nay')::int AS peer_nay,
             count(*) FILTER (WHERE p.choice = 'yea' AND p.party = m.party)::int AS party_yea,
             count(*) FILTER (WHERE p.choice = 'nay' AND p.party = m.party)::int AS party_nay
        FROM (
          SELECT pm.id, pm.party, min(pv.choice) AS choice
            FROM member_votes pv
            JOIN memberships pm ON pm.id = pv.membership_id
           WHERE pv.vote_event_id = t.vote_event_id
             AND pm.legislator_id <> m.legislator_id
             AND pm.session_id = ve.session_id AND pm.chamber_id = ve.chamber_id
           GROUP BY pm.id, pm.party
          HAVING count(DISTINCT pv.choice) = 1
        ) p
    ) peers
   ORDER BY ve.occurred_on DESC, ve.id DESC, m.id DESC
`;

export const VOTING_TERMS_SQL = `
  SELECT m.id AS membership_id, s.name AS session_name, c.name AS chamber_name,
         m.party, m.district
    FROM memberships m
    JOIN legislative_sessions s ON s.id = m.session_id
    JOIN chambers c ON c.id = m.chamber_id
   WHERE m.legislator_id = $1
   ORDER BY s.starts_on DESC NULLS LAST, s.slug DESC, c.slug, m.id
`;

export const MIN_PARTY_PEERS = 3;
const nonPartyLabels = new Set(['', '-', 'unknown', 'other', 'none', 'n/a', 'na',
  'independent', 'ind', 'i', 'unaffiliated', 'nonpartisan', 'no party', 'not available']);

export function binaryChoice(choice: string | null): choice is 'yea' | 'nay' {
  return choice === 'yea' || choice === 'nay';
}

export function partyComparison(row: VotingRecordRow): 'aligned' | 'departure' | 'unavailable' {
  if (!binaryChoice(row.choice) || nonPartyLabels.has(row.party.trim().toLowerCase()) ||
      row.party_yea + row.party_nay < MIN_PARTY_PEERS || row.party_yea === row.party_nay) {
    return 'unavailable';
  }
  const majority = row.party_yea > row.party_nay ? 'yea' : 'nay';
  return row.choice === majority ? 'aligned' : 'departure';
}

export function fraction(numerator: number, denominator: number): number | undefined {
  return denominator > 0 ? numerator / denominator : undefined;
}

export interface VotingTermSummary {
  term: VotingTerm;
  recorded: number;
  binary: number;
  other: number;
  conflicts: number;
  passageYea: number;
  passageNay: number;
  comparable: number;
  departures: number;
  matchedPassage: number;
  matchedMemberYea: number;
  matchedPeerYeaShareSum: number;
}

export function summarizeVotingTerms(terms: VotingTerm[], rows: VotingRecordRow[]): VotingTermSummary[] {
  const summaries = terms.map((term): VotingTermSummary => ({
    term, recorded: 0, binary: 0, other: 0, conflicts: 0, passageYea: 0, passageNay: 0,
    comparable: 0, departures: 0, matchedPassage: 0, matchedMemberYea: 0,
    matchedPeerYeaShareSum: 0,
  }));
  const byMembership = new Map(summaries.map((summary) => [summary.term.membership_id, summary]));
  for (const row of rows) {
    const summary = byMembership.get(row.membership_id);
    if (!summary) continue;
    summary.recorded++;
    if (row.choice === null) { summary.conflicts++; continue; }
    if (!binaryChoice(row.choice)) { summary.other++; continue; }
    summary.binary++;
    const comparison = partyComparison(row);
    if (comparison !== 'unavailable') {
      summary.comparable++;
      if (comparison === 'departure') summary.departures++;
    }
    if (!row.is_passage) continue;
    if (row.choice === 'yea') summary.passageYea++;
    else summary.passageNay++;
    const peerShare = fraction(row.peer_yea, row.peer_yea + row.peer_nay);
    if (peerShare !== undefined) {
      summary.matchedPassage++;
      summary.matchedMemberYea += row.choice === 'yea' ? 1 : 0;
      // Equal event weight: large chambers and high-participation votes do not dominate.
      summary.matchedPeerYeaShareSum += peerShare;
    }
  }
  return summaries;
}

export type SearchValues = Record<string, string | string[] | undefined>;
export interface VotingFilters {
  term: string;
  kind: string;
  choice: string;
  party: string;
  q: string;
  page: number;
}
export const VOTES_PER_PAGE = 40;

function single(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : '';
}

function option(value: string, allowed: string[]): string {
  return allowed.includes(value) ? value : 'all';
}

export function parseVotingFilters(params: SearchValues, terms: VotingTerm[]): VotingFilters {
  const rawPage = single(params.page);
  const page = /^\d{1,6}$/.test(rawPage) ? Math.max(1, Number(rawPage)) : 1;
  return {
    term: option(single(params.term), terms.map((term) => term.membership_id)),
    kind: option(single(params.kind), ['passage', 'non-passage']),
    choice: option(single(params.choice), ['yea', 'nay', 'other', 'conflict']),
    party: option(single(params.party), ['aligned', 'departure', 'unavailable']),
    q: single(params.q).trim().slice(0, 160),
    page,
  };
}

export function filterVotingRecords(rows: VotingRecordRow[], filters: VotingFilters): VotingRecordRow[] {
  const needle = filters.q.toLowerCase().replace(/\s+/g, ' ');
  return rows.filter((row) => {
    if (filters.term !== 'all' && row.membership_id !== filters.term) return false;
    if (filters.kind === 'passage' && !row.is_passage) return false;
    if (filters.kind === 'non-passage' && row.is_passage) return false;
    const choice = row.choice === null ? 'conflict' : binaryChoice(row.choice) ? row.choice : 'other';
    if (filters.choice !== 'all' && choice !== filters.choice) return false;
    if (filters.party !== 'all' && partyComparison(row) !== filters.party) return false;
    const text = [row.identifier, row.title, row.motion_excerpt, row.occurred_on, row.vote_kind]
      .filter(Boolean).join(' ').toLowerCase().replace(/\s+/g, ' ');
    // Accept both HF123 and HF 123 without changing the source label.
    return !needle || text.includes(needle) ||
      (!!row.identifier && row.identifier.toLowerCase().replace(/\s+/g, '') === needle.replace(/\s+/g, ''));
  });
}

export function paginateVotingRecords(rows: VotingRecordRow[], requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(rows.length / VOTES_PER_PAGE));
  const page = Math.min(pageCount, Math.max(1, requestedPage));
  return { page, pageCount, total: rows.length, rows: rows.slice((page - 1) * VOTES_PER_PAGE, page * VOTES_PER_PAGE) };
}

export function votingQuery(filters: VotingFilters, page: number): string {
  const params = new URLSearchParams();
  for (const key of ['term', 'kind', 'choice', 'party', 'q'] as const) {
    if (filters[key] && filters[key] !== 'all') params.set(key, filters[key]);
  }
  if (page > 1) params.set('page', String(page));
  return params.toString() ? '?' + params.toString() : '';
}

export function publicSourceUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      ? url.href : undefined;
  } catch { return undefined; }
}

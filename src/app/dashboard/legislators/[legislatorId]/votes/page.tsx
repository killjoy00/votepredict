import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import {
  filterVotingRecords, fraction, paginateVotingRecords, parseVotingFilters,
  partyComparison, publicSourceUrl, summarizeVotingTerms, votingQuery,
  VOTING_RECORD_SQL, VOTING_TERMS_SQL, MIN_PARTY_PEERS, VOTES_PER_PAGE,
  type SearchValues, type VotingRecordRow, type VotingTerm,
} from '@/legislators/voting-record';
import {
  extractLrlId,
  readVerifiedMinnesotaReceiptBridge,
} from '@/evidence/minnesota-unified-evidence';
import styles from './voting-record.module.css';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ legislatorId: string }>;
  searchParams: Promise<SearchValues>;
};

function pct(value: number | undefined): string {
  return value === undefined ? '—' : (value * 100).toFixed(1) + '%';
}

function voteLabel(choice: string | null): string {
  if (choice === 'yea') return 'Yes';
  if (choice === 'nay') return 'No';
  if (choice === null) return 'Conflicting records';
  return 'Recorded ' + choice.replaceAll('_', ' ');
}

export default async function VotingRecordPage({ params, searchParams }: PageProps) {
  await requireOwner();
  const { legislatorId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(legislatorId)) notFound();

  const identity = (await pool.query<{ name: string; external_key: string | null }>(
    "SELECT l.name, l.external_key FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn' WHERE l.id=$1", [legislatorId],
  )).rows[0];
  if (!identity) notFound();

  const [termResult, voteResult, query] = await Promise.all([
    pool.query<VotingTerm>(VOTING_TERMS_SQL, [legislatorId]),
    pool.query<VotingRecordRow>(VOTING_RECORD_SQL, [legislatorId]),
    searchParams,
  ]);
  const terms = termResult.rows;
  const votes = voteResult.rows;
  const lrlId = extractLrlId(identity.external_key);
  const bridgedFloorVotes = lrlId
    ? readVerifiedMinnesotaReceiptBridge(lrlId, { memberName: identity.name }).filter((r) => r.family === 'floor_vote')
    : [];
  const summaries = summarizeVotingTerms(terms, votes);
  const filters = parseVotingFilters(query, terms);
  const result = paginateVotingRecords(filterVotingRecords(votes, filters), filters.page);
  const termMap = new Map(terms.map((term) => [term.membership_id, term]));
  const profilePath = '/dashboard/legislators/' + legislatorId;
  const path = profilePath + '/votes';
  const binary = summaries.reduce((sum, row) => sum + row.binary, 0);
  const departures = summaries.reduce((sum, row) => sum + row.departures, 0);
  const comparable = summaries.reduce((sum, row) => sum + row.comparable, 0);

  return (
    <main className={styles.shell}>
      <nav className={styles.nav} aria-label="Workspace navigation">
        <Link href={profilePath}>← Legislator profile</Link>
        <Link href={profilePath + '/committee-votes'}>Committee voting record</Link>
        <Link href="/dashboard/legislators">All legislators</Link>
        
      </nav>
      <header className={styles.hero}>
        <span className={styles.kicker}>Voting record</span>
        <h1>{identity.name}</h1>
        <p>Browse votes by term, type and party alignment.</p>
        <div className={styles.metrics}>
          <div><span>Recorded votes</span><strong>{votes.length.toLocaleString('en-US')}</strong><small>{binary.toLocaleString('en-US')} Yes/No choices</small></div>
          <div><span>Recorded terms</span><strong>{terms.length}</strong><small>{summaries.filter((s) => s.recorded > 0).length} with recorded votes</small></div>
          <div><span>Votes against party majority</span><strong>{departures}</strong><small>of {comparable} comparable binary votes</small></div>
          <div><span>Party-majority alignment</span><strong>{pct(fraction(comparable - departures, comparable))}</strong><small>Excludes ties and insufficient comparisons</small></div>
          {bridgedFloorVotes.length > 0 ? (
            <div><span>Verified journal receipts</span><strong>{bridgedFloorVotes.length}</strong><small>Stage 2 bridged floor &amp; amendment rolls</small></div>
          ) : null}
        </div>
      </header>

      <section className={styles.panel} aria-labelledby="term-heading">
        <span className={styles.kicker}>Voting history</span>
        <h2 id="term-heading">Term-by-term comparison</h2>
        {summaries.length === 0 ? <p>No membership records available.</p> : (
          <div className={styles.tableWrap} role="region" aria-label="Voting comparison by term" tabIndex={0}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Membership</th><th scope="col">Recorded events</th><th scope="col">Passage Yes / No</th><th scope="col">Party departures</th><th scope="col">Yes rate on shared passage votes</th><th scope="col">Other members’ Yes rate</th></tr></thead>
              <tbody>{summaries.map((summary) => (
                <tr key={summary.term.membership_id}>
                  <th scope="row">
                    <Link href={path + votingQuery({ ...filters, term: summary.term.membership_id }, 1) + '#ledger'}>
                      {summary.term.session_name}
                    </Link>
                    <small>{summary.term.chamber_name} · {summary.term.party} · District {summary.term.district}</small>
                  </th>
                  <td>{summary.recorded}<small>{summary.binary} binary · {summary.other} other · {summary.conflicts} conflicting</small></td>
                  <td>{summary.passageYea} / {summary.passageNay}<small>{pct(fraction(summary.passageYea, summary.passageYea + summary.passageNay))} Yes</small></td>
                  <td>{summary.comparable ? summary.departures + ' / ' + summary.comparable : '—'}<small>{pct(fraction(summary.departures, summary.comparable))} departure rate</small></td>
                  <td>{pct(fraction(summary.matchedMemberYea, summary.matchedPassage))}<small>{summary.matchedPassage} shared passage events</small></td>
                  <td>{pct(fraction(summary.matchedPeerYeaShareSum, summary.matchedPassage))}<small>Same events, excluding this member</small></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <details className={styles.method}>
          <summary>How to interpret these comparisons</summary>
          <p>Party comparison uses the stored session membership party, excluding the subject, and requires at least {MIN_PARTY_PEERS} other recorded Yes/No voters of that party and a non-tied majority. This is a descriptive measure, not a policy or ideology score; intra-term caucus changes may not be captured. Unknown and unaffiliated party labels are excluded. The older overview uses a different party-majority denominator.</p>
          <p>Passage rates compare Yes/No votes on the same final-passage events, weighted equally. A Yes vote does not necessarily indicate support for a specific policy.</p>
          <p>Duplicate votes are counted once. Conflicting, other and missing votes are not counted as No votes or absences.</p>
        </details>
      </section>

      {bridgedFloorVotes.length > 0 ? (
        <section className={styles.panel} id="bridged-floor" aria-labelledby="bridged-floor-heading">
          <span className={styles.kicker}>Unified evidence bridge</span>
          <h2 id="bridged-floor-heading">Verified journal &amp; amendment floor receipts ({bridgedFloorVotes.length})</h2>
          <div className={styles.records}>
            {bridgedFloorVotes.map((receipt) => {
              const source = publicSourceUrl(receipt.sourceUrl);
              return (
                <article className={styles.record} key={receipt.key}>
                  <div className={styles.recordTop}>
                    <span>{receipt.usableAfter ? receipt.usableAfter.slice(0, 10) : 'Verified receipt'}{receipt.sessionSlug ? ' · ' + receipt.sessionSlug : ''}{receipt.billIdentifier ? ' · ' + receipt.billIdentifier : ''}</span>
                    <strong className={receipt.choice === 'yea' ? styles.yes : receipt.choice === 'nay' ? styles.no : styles.neutral}>{voteLabel(receipt.choice)}</strong>
                  </div>
                  <h3>{receipt.label}</h3>
                  {receipt.excerpt ? <p>{receipt.excerpt}</p> : null}
                  {source ? <a href={source} target="_blank" rel="noreferrer">Open official journal source ↗</a> : <span>Source link unavailable</span>}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className={styles.panel} id="ledger" aria-labelledby="ledger-heading">
        <span className={styles.kicker}>Voting history</span>
        <h2 id="ledger-heading">Roll calls</h2>
        <form className={styles.filters} action={path + '#ledger'} method="get">
          <label>Search bill, date or recorded question<input name="q" type="search" defaultValue={filters.q} maxLength={160} placeholder="HF 123, 2025-05, amendment…" /></label>
          <label>Membership<select name="term" defaultValue={filters.term}>
            <option value="all">All terms</option>
            {terms.map((term) => <option key={term.membership_id} value={term.membership_id}>{term.session_name} · {term.chamber_name} · {term.district}</option>)}
          </select></label>
          <label>Vote type<select name="kind" defaultValue={filters.kind}><option value="all">All types</option><option value="passage">Final passage</option><option value="non-passage">Other roll calls</option></select></label>
          <label>Recorded choice<select name="choice" defaultValue={filters.choice}><option value="all">All choices</option><option value="yea">Yes</option><option value="nay">No</option><option value="other">Other</option><option value="conflict">Conflicting</option></select></label>
          <label>Party comparison<select name="party" defaultValue={filters.party}><option value="all">All</option><option value="departure">Departures</option><option value="aligned">Aligned</option><option value="unavailable">Not comparable</option></select></label>
          <div className={styles.actions}><button type="submit">Apply filters</button><Link href={path + '#ledger'}>Reset</Link></div>
        </form>
        <p className={styles.count}>{result.total === 0 ? 'No records match these filters.' : 'Showing ' + ((result.page - 1) * VOTES_PER_PAGE + 1) + '–' + Math.min(result.page * VOTES_PER_PAGE, result.total) + ' of ' + result.total.toLocaleString('en-US') + ' matching records'}</p>
        <div className={styles.records}>
          {result.rows.map((vote) => {
            const term = termMap.get(vote.membership_id);
            const comparison = partyComparison(vote);
            const source = publicSourceUrl(vote.source_url);
            return (
              <article className={styles.record} key={vote.membership_id + ':' + vote.vote_event_id}>
                <div className={styles.recordTop}>
                  <span>{vote.occurred_on} · {term?.session_name ?? 'Stored session'} · {term?.chamber_name ?? 'Recorded chamber'} · {vote.is_passage ? 'Final passage' : vote.vote_kind.replaceAll('_', ' ')}</span>
                  <strong className={vote.choice === 'yea' ? styles.yes : vote.choice === 'nay' ? styles.no : styles.neutral}>{voteLabel(vote.choice)}</strong>
                </div>
                <h3>{vote.identifier ?? 'No linked bill'}{vote.title ? ' · ' + vote.title : ''}</h3>
                {vote.motion_excerpt ? <p>{vote.motion_excerpt}{vote.motion_truncated ? '…' : ''}</p> : <p>Recorded question unavailable.</p>}
                <div className={styles.recordMeta}>
                  <span>Recorded chamber tally: {vote.yea_count} Yes · {vote.nay_count} No · {vote.other_count} other{vote.passed === null ? ' · Outcome unavailable' : vote.passed ? ' · Passed' : ' · Failed'}</span>
                  <span>{comparison === 'departure' ? 'Against party majority' : comparison === 'aligned' ? 'Aligned with party majority' : 'Party comparison unavailable'} · {vote.party_yea} Yes / {vote.party_nay} No same-party peers</span>
                  <span>Identified chamber peers: {vote.peer_yea} Yes / {vote.peer_nay} No</span>
                </div>
                {source ? <a href={source} target="_blank" rel="noreferrer">Open recorded vote source{vote.journal_page ? ' · page ' + vote.journal_page : ''} ↗</a> : <span>Source link unavailable</span>}
              </article>
            );
          })}
        </div>
        <nav className={styles.pagination} aria-label="Vote history pages">
          {result.page > 1 ? <Link href={path + votingQuery(filters, result.page - 1) + '#ledger'}>← Previous</Link> : <span>Previous</span>}
          <span>Page {result.page} of {result.pageCount}</span>
          {result.page < result.pageCount ? <Link href={path + votingQuery(filters, result.page + 1) + '#ledger'}>Next →</Link> : <span>Next</span>}
        </nav>
        <p className={styles.note}>Bill titles may differ from the wording at the time of the vote. Check the original roll-call source for the exact question.</p>
      </section>
    </main>
  );
}

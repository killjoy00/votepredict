import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { evidenceSourceLink } from '@/legislators/evidence-library';
import {
  ACTIVITY_TERMS_SQL, AUTHOR_RECEIPTS_SQL, ROLE_OBSERVATIONS_SQL,
  groupAuthorship, summarizeActivity, activityFilters, filterAuthorship, activityPage, activityQuery,
  type ActivityParams, type ActivityTerm, type AuthorReceipt, type RoleObservation,
} from '@/legislators/activity';
import {
  extractLrlId,
  readVerifiedMinnesotaReceiptBridge,
} from '@/evidence/minnesota-unified-evidence';
import styles from '../evidence/evidence-library.module.css';
import activityStyles from './activity.module.css';

export const dynamic = 'force-dynamic';
type PageProps = { params: Promise<{ legislatorId: string }>; searchParams: Promise<ActivityParams> };

async function loadActivity(id: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const identity = (await client.query<{ name: string; external_key: string | null }>("SELECT l.name, l.external_key FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn' WHERE l.id=$1", [id])).rows[0];
    if (!identity) return undefined;
    const terms = (await client.query<ActivityTerm>(ACTIVITY_TERMS_SQL,[id])).rows;
    const receipts = (await client.query<AuthorReceipt>(AUTHOR_RECEIPTS_SQL,[id])).rows;
    const roles = (await client.query<RoleObservation>(ROLE_OBSERVATIONS_SQL,[id])).rows;
    return { name: identity.name, externalKey: identity.external_key, terms, bills: groupAuthorship(receipts), roles };
  } finally {
    try { await client.query('ROLLBACK'); }
    finally { client.release(); }
  }
}

function termLabel(term: ActivityTerm | undefined) {
  return term ? term.session_name + ' · ' + term.chamber + ' · District ' + term.district + ' · ' + term.party : 'Recorded term';
}
function sourceLink(url: string | null, label: string) {
  const source = url ? evidenceSourceLink(url) : undefined;
  return source ? <a href={source} target="_blank" rel="noreferrer">{label} ↗</a> : <span>Source link unavailable</span>;
}

export default async function ActivityPage({ params, searchParams }: PageProps) {
  await requireOwner();
  const { legislatorId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(legislatorId)) notFound();
  const activity = await loadActivity(legislatorId);
  if (!activity) notFound();
  const { terms, bills, roles } = activity;
  const lrlId = extractLrlId(activity.externalKey);
  const bridgedActivity = lrlId
    ? readVerifiedMinnesotaReceiptBridge(lrlId, { memberName: activity.name }).filter(
        (r) => r.family === 'authorship' || r.family === 'testimony_role' || r.family === 'context',
      )
    : [];
  const termMap = new Map(terms.map((term) => [term.membership_id,term]));
  const filters = activityFilters(await searchParams,terms);
  const summaries = summarizeActivity(terms,bills,roles);
  const result = activityPage(filterAuthorship(bills,filters),filters.page);
  const path = '/dashboard/legislators/' + legislatorId;
  const route = path + '/activity';
  const shownRoles = roles.filter((row) => filters.term === 'all' || row.membership_id === filters.term);
  return (
    <main className={styles.shell}>
      <nav className={styles.nav} aria-label="Workspace navigation">
        <Link href={path}>← Legislator profile</Link>
        <Link href={path + '/votes'}>Voting record</Link>
        <Link href={path + '/committee-votes'}>Committee voting record</Link>
        <Link href={path + '/evidence'}>Evidence library</Link>
        <Link href="/dashboard/legislators">All legislators</Link>
      </nav>
      <header className={styles.hero}>
        <span className={styles.kicker}>Legislative activity</span>
        <h1>{activity.name}</h1>
        <p>Bill authorship, sponsorship, committee and leadership records.</p>
        <div className={styles.metrics}>
          <div><span>Bills with authorship records</span><strong>{bills.length.toLocaleString('en-US')}</strong><small>Across {terms.length} stored memberships</small></div>
          <div><span>Chamber passage recorded</span><strong>{bills.filter((b) => b.recordedSourcePassage).length.toLocaleString('en-US')}</strong><small>Not necessarily enacted</small></div>
          <div><span>Senate role records</span><strong>{roles.length.toLocaleString('en-US')}</strong><small>Reported roles, not confirmed appointments</small></div>
          {bridgedActivity.length > 0 ? (
            <div><span>Verified bridged receipts</span><strong>{bridgedActivity.length.toLocaleString('en-US')}</strong><small>Stage 2 journal authorships, hearings &amp; context</small></div>
          ) : null}
        </div>
      </header>

      <section className={styles.panel} aria-labelledby="term-heading">
        <span className={styles.kicker}>Records by term</span>
        <h2 id="term-heading">Legislative activity across terms</h2>
        <div className={activityStyles.tableWrap} role="region" aria-label="Authorship and roles by term" tabIndex={0}>
          <table className={activityStyles.table}>
            <thead><tr><th scope="col">Membership</th><th scope="col">Linked bills</th><th scope="col">Chief author</th><th scope="col">Chamber passage recorded</th><th scope="col">Senate roles</th></tr></thead>
            <tbody>{summaries.map((summary) => (
              <tr key={summary.term.membership_id}>
                <th scope="row"><Link href={route + activityQuery({...filters,term:summary.term.membership_id},1) + '#authorship'}>{termLabel(summary.term)}</Link></th>
                <td>{summary.bills}</td><td>{summary.chiefLabels}</td><td>{summary.recordedPassage}</td>
                <td>{summary.term.chamber === 'senate' ? summary.roleObservations + ' records / ' + summary.committees + ' named committees' : 'House roles unavailable'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {!summaries.length ? <p>No membership records available.</p> : null}
        <p className={styles.note}>Records are incomplete and coverage differs by chamber. Chief authors include first-listed authors and recorded changes. Missing passage records do not mean a bill failed.</p>
      </section>

      <section className={styles.panel} id="authorship" aria-labelledby="authorship-heading">
        <span className={styles.kicker}>Bill history</span>
        <h2 id="authorship-heading">Authorship and sponsorship records</h2>
        <form method="get" action={route + '#authorship'} className={styles.filters}>
          <label>Search bill or title<input name="q" type="search" defaultValue={filters.q} maxLength={160} placeholder="SF 123, education…" /></label>
          <label>Membership<select name="term" defaultValue={filters.term}><option value="all">All terms</option>{terms.map((term) => <option key={term.membership_id} value={term.membership_id}>{termLabel(term)}</option>)}</select></label>
          <label>Recorded activity<select name="type" defaultValue={filters.type}><option value="all">All records</option><option value="chief">Chief author</option><option value="coauthor">Coauthor</option><option value="change">Recorded author changes</option><option value="passage">Chamber passage recorded</option></select></label>
          <div className={styles.actions}><button type="submit">Apply filters</button><Link href={route + '#authorship'}>Reset</Link></div>
        </form>
        <p className={styles.count}>{result.total === 0 ? 'No linked bills match these filters.' : 'Showing ' + (result.offset + 1) + '–' + (result.offset + result.rows.length) + ' of ' + result.total.toLocaleString('en-US') + ' linked bill records'}</p>
        <div className={styles.records}>
          {result.rows.map((bill) => (
            <article className={styles.record} key={bill.key}>
              <div className={styles.recordTop}>
                <span>{termLabel(termMap.get(bill.membershipId))}</span>
                <strong>{bill.recordedSourcePassage ? 'Chamber passage recorded' : 'Chamber passage not recorded'}</strong>
              </div>
              <h3>{bill.identifier} · {bill.title}</h3>
              <div className={styles.recordMeta}><span>Introduction date: {bill.introducedAt ?? 'Not recorded'}</span><span>{bill.receipts.length} authorship record{bill.receipts.length === 1 ? '' : 's'}</span></div>
              {sourceLink(bill.sourceUrl,'Open bill record')}
              <details className={activityStyles.details}>
                <summary>Inspect authorship receipts ({bill.receipts.length})</summary>
                {bill.receipts.map((receipt) => (
                  <div className={activityStyles.receipt} key={receipt.receipt_key}>
                    <strong>{receipt.role} · {receipt.record_type}</strong>
                    <div className={styles.recordMeta}>
                      <span>{receipt.family} · Printed name: {receipt.raw_name ?? 'Not recorded'}</span>
                      <span>Stored identity match: {receipt.match_method ?? 'Not recorded'}</span>
                      {receipt.added_on ? <span>Recorded addition: {receipt.added_on}</span> : null}
                      {receipt.removed_on ? <span>Recorded removal: {receipt.removed_on}</span> : null}
                      {receipt.action_on ? <span>Action date: {receipt.action_on}</span> : null}
                      {receipt.description ? <span>{receipt.description}</span> : null}
                    </div>
                    {sourceLink(receipt.source_url,'Open authorship source')}
                  </div>
                ))}
              </details>
            </article>
          ))}
        </div>
        <nav className={styles.pagination} aria-label="Authorship history pages">
          {result.page > 1 ? <Link href={route + activityQuery(filters,result.page-1) + '#authorship'}>← Previous</Link> : <span>Previous</span>}
          <span>Page {result.page} of {result.pages}</span>
          {result.page < result.pages ? <Link href={route + activityQuery(filters,result.page+1) + '#authorship'}>Next →</Link> : <span>Next</span>}
        </nav>
        <p className={styles.note}>Each bill is counted once per term. Author changes apply to the recorded date; bill titles may differ from earlier versions.</p>
      </section>

      {bridgedActivity.length > 0 ? (
        <section className={styles.panel} id="bridged-activity" aria-labelledby="bridged-activity-heading">
          <span className={styles.kicker}>Unified evidence bridge</span>
          <h2 id="bridged-activity-heading">Verified bridged authorship, hearing &amp; context records ({bridgedActivity.length})</h2>
          <div className={styles.records}>
            {bridgedActivity.map((item) => (
              <article key={item.key} className={styles.record}>
                <div className={styles.recordTop}>
                  <span>{item.family.replaceAll('_', ' ')}{item.sessionSlug ? ' · ' + item.sessionSlug : ''}{item.usableAfter ? ' · ' + item.usableAfter.slice(0, 10) : ''}</span>
                  <strong>{item.billIdentifier ?? 'Verified receipt'}</strong>
                </div>
                <h3>{item.label}</h3>
                {item.excerpt ? <p>{item.excerpt}</p> : null}
                {sourceLink(item.sourceUrl, 'Open official receipt source')}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className={styles.panel} id="roles" aria-labelledby="roles-heading">
        <span className={styles.kicker}>Senate records</span>
        <h2 id="roles-heading">Committee and leadership records</h2>
        <p>Reported Senate roles, not confirmed appointments or attendance. House role data is unavailable.</p>
        {!shownRoles.length ? <p>No Senate role records for the selected terms.</p> : (
          <div className={styles.records}>
            {shownRoles.map((role, index) => (
              <article key={role.membership_id + ':' + index} className={styles.record}>
                <div className={styles.recordTop}><span>{termLabel(termMap.get(role.membership_id))}</span><strong>Source record</strong></div>
                <h3>{role.committee ? role.committee + ' · ' : ''}{role.role}</h3>
                <div className={styles.recordMeta}>
                  <span>Printed name: {role.senator_name}</span>
                  <span>Stored source date: {role.source_date ?? 'Not recorded'}</span>
                  <span>Recorded start: {role.starts_on ?? 'Unknown'} · Recorded end: {role.ends_on ?? 'Unknown'}</span>
                  <span>Retrieved (UTC): {role.first_fetched_on}{role.first_fetched_on === role.last_fetched_on ? '' : ' to ' + role.last_fetched_on} · {role.receipt_count} identical observation receipt{role.receipt_count === 1 ? '' : 's'}</span>
                </div>
                {sourceLink(role.source_url,'Open role source')}
              </article>
            ))}
          </div>
        )}
        <p className={styles.note}>Duplicate records are grouped. Unknown appointment dates are left blank.</p>
      </section>
    </main>
  );
}

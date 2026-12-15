import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import {
  EVIDENCE_COUNT_SQL, EVIDENCE_FACETS_SQL, EVIDENCE_KINDS, EVIDENCE_PAGE_SIZE,
  EVIDENCE_PAGE_SQL, evidencePage, evidenceSourceLink, evidenceSqlParams, libraryFilters,
  libraryQuery, summarizeEvidenceFacets, type EvidenceFacet, type LibraryEvidence, type LibraryParams,
} from '@/legislators/evidence-library';
import styles from './evidence-library.module.css';

export const dynamic = 'force-dynamic';
type PageProps = { params: Promise<{ legislatorId: string }>; searchParams: Promise<LibraryParams> };

function display(value: string): string {
  return value.replaceAll('_', ' ');
}

async function loadLibrary(legislatorId: string, input: LibraryParams) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const identity = (await client.query<{ name: string }>("SELECT l.name FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn' WHERE l.id=$1", [legislatorId])).rows[0];
    if (!identity) return undefined;
    const facets = (await client.query<EvidenceFacet>(EVIDENCE_FACETS_SQL, [legislatorId])).rows;
    const summary = summarizeEvidenceFacets(facets);
    const filters = libraryFilters(input, facets);
    const args = evidenceSqlParams(legislatorId, filters);
    const total = (await client.query<{ total: number }>(EVIDENCE_COUNT_SQL, args)).rows[0].total;
    const page = evidencePage(total, filters.page);
    const rows = (await client.query<LibraryEvidence>(EVIDENCE_PAGE_SQL, [...args, EVIDENCE_PAGE_SIZE, page.offset])).rows;
    return { name: identity.name, summary, filters, total, page, rows };
  } finally {
    try { await client.query('ROLLBACK'); }
    finally { client.release(); }
  }
}

export default async function EvidenceLibraryPage({ params, searchParams }: PageProps) {
  await requireOwner();
  const { legislatorId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(legislatorId)) notFound();
  const library = await loadLibrary(legislatorId, await searchParams);
  if (!library) notFound();

  const { summary, filters, total, page, rows } = library;
  const profilePath = '/dashboard/legislators/' + legislatorId;
  const path = profilePath + '/evidence';

  return (
    <main className={styles.shell}>
      <nav className={styles.nav} aria-label="Workspace navigation">
        <Link href={profilePath}>← Legislator profile</Link>
        <Link href="/dashboard/legislators">All legislators</Link>
        
      </nav>
      <header className={styles.hero}>
        <span className={styles.kicker}>Evidence library</span>
        <h1>{library.name}</h1>
        <p>Browse public statements, official records and supporting sources.</p>
        <div className={styles.metrics}>
          <div><span>Current records</span><strong>{summary.current.toLocaleString('en-US')}</strong><small>All linked sources</small></div>
          <div><span>Older versions</span><strong>{summary.superseded.toLocaleString('en-US')}</strong><small>Hidden by default</small></div>
          <div><span>Source types</span><strong>{summary.families.length}</strong><small>{summary.terms.length} memberships with evidence</small></div>
        </div>
      </header>
      <section className={styles.panel} aria-labelledby="coverage-heading">
        <span className={styles.kicker}>Records</span>
        <h2 id="coverage-heading">What is on file</h2>
        {summary.families.length ? (
          <div className={styles.families}>
            {summary.families.map((family) => (
              <Link key={family.family} href={path + libraryQuery({ ...filters, family: family.family, status: 'all' }, 1) + '#library'} className={styles.family}>
                <strong>{display(family.family)}</strong>
                <span>{family.current} non-superseded · {family.superseded} superseded</span>
              </Link>
            ))}
          </div>
        ) : <p>No linked public records available.</p>}
        <p className={styles.note}>Counts are records, not distinct positions. Research awaiting review is excluded.</p>
      </section>
      <section className={styles.panel} id="library" aria-labelledby="library-heading">
        <span className={styles.kicker}>Public records</span>
        <h2 id="library-heading">Browse evidence</h2>
        <form method="get" action={path + '#library'} className={styles.filters}>
          <label>Search claims, excerpts or linked bills<input name="q" type="search" defaultValue={filters.q} maxLength={160} placeholder="Housing, HF 123, education…" /></label>
          <label>Membership<select name="term" defaultValue={filters.term}><option value="all">All terms</option>{summary.terms.map((term) => <option key={term.id} value={term.id}>{term.label}</option>)}</select></label>
          <label>Source type<select name="family" defaultValue={filters.family}><option value="all">All sources</option>{summary.families.map((family) => <option key={family.family} value={family.family}>{display(family.family)}</option>)}</select></label>
          <label>Record type<select name="kind" defaultValue={filters.kind}><option value="all">All types</option>{EVIDENCE_KINDS.map((kind) => <option key={kind} value={kind}>{display(kind)}</option>)}</select></label>
          <label>Record version<select name="status" defaultValue={filters.status}><option value="current">Current records</option><option value="superseded">Older versions only</option><option value="all">All versions</option></select></label>
          <div className={styles.actions}><button type="submit">Apply filters</button><Link href={path + '#library'}>Reset</Link></div>
        </form>
        <p className={styles.note}>Labels describe what the source reports, not verified beliefs. Finance records do not establish policy positions. Collection and publication dates are different.</p>
        <p className={styles.count}>{total === 0 ? 'No matching records.' : 'Showing ' + (page.offset + 1) + '–' + Math.min(page.offset + EVIDENCE_PAGE_SIZE, total) + ' of ' + total.toLocaleString('en-US') + ' matching records'}</p>
        <div className={styles.records}>
          {rows.map((item) => {
            const source = evidenceSourceLink(item.source_url);
            return (
              <article className={styles.record} key={item.id}>
                <div className={styles.recordTop}>
                  <span>{display(item.source_kind)} · {display(item.evidence_kind)} · {display(item.source_quality)}</span>
                  {item.superseded ? <strong>Superseded</strong> : null}
                </div>
                <h3>{item.claim}</h3>
                {item.excerpt ? <blockquote>{item.excerpt}</blockquote> : null}
                <div className={styles.recordMeta}>
                  <span>{item.session_name} · {item.chamber_name} · {item.party} · District {item.district}</span>
                  {item.bill_identifier ? <span>Linked bill: {item.bill_identifier} {item.bill_session ? '· ' + item.bill_session : ''}</span> : null}
                  {item.stance ? <span>Stored stance: {display(item.stance)}</span> : null}
                  <span>Stored publication/date field: {item.published_utc ? item.published_utc + ' UTC' : 'Not recorded'} (historical availability not certified)</span>
                  <span>Source retrieved: {item.fetched_utc} UTC · Record added: {item.added_utc} UTC</span>
                </div>
                {source ? <a href={source} target="_blank" rel="noreferrer">Open source ↗</a> : <span className={styles.note}>No source link</span>}
              </article>
            );
          })}
        </div>
        <nav className={styles.pagination} aria-label="Evidence pages">
          {page.page > 1 ? <Link href={path + libraryQuery(filters, page.page - 1) + '#library'}>← Previous</Link> : <span>Previous</span>}
          <span>Page {page.page} of {page.pageCount}</span>
          {page.page < page.pageCount ? <Link href={path + libraryQuery(filters, page.page + 1) + '#library'}>Next →</Link> : <span>Next</span>}
        </nav>
      </section>
    </main>
  );
}

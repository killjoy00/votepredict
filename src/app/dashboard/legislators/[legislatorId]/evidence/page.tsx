import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import {
  EVIDENCE_COUNT_SQL, EVIDENCE_FACETS_SQL, EVIDENCE_KINDS, EVIDENCE_PAGE_SIZE,
  EVIDENCE_PAGE_SQL, evidencePage, evidenceSourceLink, evidenceSqlParams, libraryFilters,
  libraryQuery, summarizeEvidenceFacets, type EvidenceFacet, type LibraryEvidence, type LibraryParams,
} from '@/legislators/evidence-library';
import {
  UNIFIED_MN_EVIDENCE_FAMILIES,
  extractLrlId,
  filterUnifiedMinnesotaEvidence,
  loadMinnesotaUnifiedMemberEvidence,
} from '@/evidence/minnesota-unified-evidence';
import styles from './evidence-library.module.css';

export const dynamic = 'force-dynamic';
type UnifiedSearchParams = LibraryParams & {
  ufamily?: string | string[];
  uorigin?: string | string[];
  ugambling?: string | string[];
  uq?: string | string[];
  upage?: string | string[];
  before?: string | string[];
};
type PageProps = { params: Promise<{ legislatorId: string }>; searchParams: Promise<UnifiedSearchParams> };

function display(value: string): string {
  return value.replaceAll('_', ' ');
}

function scalar(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : '';
}

function unifiedExplorerQuery(params: {
  ufamily: string;
  uorigin: string;
  ugambling: boolean;
  uq: string;
  upage: number;
  before: string;
}): string {
  const sp = new URLSearchParams();
  if (params.before) sp.set('before', params.before);
  if (params.ufamily !== 'all') sp.set('ufamily', params.ufamily);
  if (params.uorigin !== 'all') sp.set('uorigin', params.uorigin);
  if (params.ugambling) sp.set('ugambling', '1');
  if (params.uq) sp.set('uq', params.uq);
  if (params.upage > 1) sp.set('upage', String(params.upage));
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function loadLibrary(legislatorId: string, input: UnifiedSearchParams) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const identity = (await client.query<{ name: string; external_key: string | null }>(
      "SELECT l.name, l.external_key FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn' WHERE l.id=$1",
      [legislatorId],
    )).rows[0];
    if (!identity) return undefined;
    const facets = (await client.query<EvidenceFacet>(EVIDENCE_FACETS_SQL, [legislatorId])).rows;
    const summary = summarizeEvidenceFacets(facets);
    const filters = libraryFilters(input, facets);
    const args = evidenceSqlParams(legislatorId, filters);
    const total = (await client.query<{ total: number }>(EVIDENCE_COUNT_SQL, args)).rows[0].total;
    const page = evidencePage(total, filters.page);
    const rows = (await client.query<LibraryEvidence>(EVIDENCE_PAGE_SQL, [...args, EVIDENCE_PAGE_SIZE, page.offset])).rows;
    const lrlId = extractLrlId(identity.external_key);
    const unified = await loadMinnesotaUnifiedMemberEvidence(client, {
      legislatorId,
      lrlId,
      memberName: identity.name,
      completeLedger: true,
      asOf: scalar(input.before).trim() || undefined,
    });
    const unifiedFiltered = filterUnifiedMinnesotaEvidence(unified.recentRecords, {
      family: scalar(input.ufamily),
      origin: scalar(input.uorigin),
      gamblingOnly: scalar(input.ugambling) === '1',
      query: scalar(input.uq),
      page: Number(scalar(input.upage) || '1'),
      pageSize: 20,
    });
    return { name: identity.name, summary, filters, total, page, rows, unified, unifiedFiltered, before: scalar(input.before).trim() };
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

  const { summary, filters, total, page, rows, unified, unifiedFiltered, before } = library;
  const profilePath = '/dashboard/legislators/' + legislatorId;
  const path = profilePath + '/evidence';

  return (
    <main className={styles.shell}>
      <nav className={styles.nav} aria-label="Workspace navigation">
        <Link href={profilePath}>← Legislator profile</Link>
        <Link href="/dashboard/legislators">All legislators</Link>
        <a href="#unified-stage2">Unified Stage 2 explorer ({unified.total.toLocaleString('en-US')})</a>
      </nav>
      <header className={styles.hero}>
        <span className={styles.kicker}>Evidence library</span>
        <h1>{library.name}</h1>
        <p>Browse public statements, official records, senate_evidence_v observations, and verified Stage 2 receipts.</p>
        <div className={styles.metrics}>
          <div><span>Current records</span><strong>{summary.current.toLocaleString('en-US')}</strong><small>Canonical evidence_items</small></div>
          <div><span>Unified Stage 2 total</span><strong>{unified.total.toLocaleString('en-US')}</strong><small>{unified.canonicalDbCount.toLocaleString('en-US')} DB · {unified.verifiedReceiptCount.toLocaleString('en-US')} receipts</small></div>
          <div><span>Source types</span><strong>{summary.families.length}</strong><small>{summary.terms.length} memberships with evidence</small></div>
        </div>
      </header>
      <section className={styles.panel} id="unified-stage2" aria-labelledby="unified-stage2-heading">
        <span className={styles.kicker}>Unified evidence contract ({unified.contractVersion})</span>
        <h2 id="unified-stage2-heading">Stage 2 unified evidence explorer</h2>
        <div className={styles.families}>
          {UNIFIED_MN_EVIDENCE_FAMILIES.map((family) => (
            <Link
              key={family}
              href={path + unifiedExplorerQuery({ before, ufamily: family, uorigin: unifiedFiltered.origin, ugambling: unifiedFiltered.gamblingOnly, uq: unifiedFiltered.query, upage: 1 }) + '#unified-stage2'}
              className={styles.family}
            >
              <strong>{display(family)}</strong>
              <span>{unified.countsByFamily[family].toLocaleString('en-US')} records</span>
            </Link>
          ))}
        </div>
        <form method="get" action={path + '#unified-stage2'} className={styles.filters}>
          <label>Available before (UTC)
            <input type="date" name="before" defaultValue={before} />
          </label>
          <label>Search unified records
            <input name="uq" type="search" defaultValue={unifiedFiltered.query} maxLength={120} placeholder="SF757, HF2000, questionnaire, CFB…" />
          </label>
          <label>Evidence family
            <select name="ufamily" defaultValue={unifiedFiltered.family}>
              <option value="all">All 10 families</option>
              {UNIFIED_MN_EVIDENCE_FAMILIES.map((family) => (
                <option key={family} value={family}>{display(family)} ({unified.countsByFamily[family]})</option>
              ))}
            </select>
          </label>
          <label>Origin
            <select name="uorigin" defaultValue={unifiedFiltered.origin}>
              <option value="all">All origins</option>
              <option value="canonical_db">Canonical DB &amp; senate_evidence_v</option>
              <option value="verified_receipt">Verified receipts</option>
            </select>
          </label>
          <label>Topic filter
            <select name="ugambling" defaultValue={unifiedFiltered.gamblingOnly ? '1' : '0'}>
              <option value="0">All topics</option>
              <option value="1">Gambling-related only</option>
            </select>
          </label>
          <div className={styles.actions}>
            <button type="submit">Filter unified records</button>
            <Link href={path + '#unified-stage2'}>Reset</Link>
          </div>
        </form>
        {before && <p className={styles.note}>Only records available before {before} UTC appear in these results. The public records library below shows all dates.</p>}
        <p className={styles.count}>
          {unifiedFiltered.total === 0
            ? 'No unified Stage 2 records match these filters.'
            : `Showing ${unifiedFiltered.offset + 1}–${Math.min(unifiedFiltered.offset + 20, unifiedFiltered.total)} of ${unifiedFiltered.total.toLocaleString('en-US')} unified records`}
        </p>
        <div className={styles.records}>
          {unifiedFiltered.rows.map((item) => {
            const source = evidenceSourceLink(item.sourceUrl);
            return (
              <article className={styles.record} key={item.key}>
                <div className={styles.recordTop}>
                  <span>{display(item.family)} · {item.origin === 'verified_receipt' ? 'Verified receipt' : 'Canonical DB'}</span>
                  {item.choice ? <strong>{item.choice.toUpperCase()}</strong> : null}
                </div>
                <h3>{item.label}</h3>
                {item.excerpt ? <blockquote>{item.excerpt}</blockquote> : null}
                <div className={styles.recordMeta}>
                  {item.billIdentifier ? <span>Bill: {item.billIdentifier}{item.sessionSlug ? ` · ${item.sessionSlug}` : ''}</span> : null}
                  {item.stance ? <span>Stored stance: {display(item.stance)}</span> : null}
                  {item.gamblingRelated ? <span>Topic: Gambling / gaming</span> : null}
                  <span>Usable after: {item.usableAfter ? item.usableAfter.slice(0, 10) : 'Not recorded'}</span>
                </div>
                {source ? <a href={source} target="_blank" rel="noreferrer">Open source ↗</a> : <span className={styles.note}>No source link</span>}
              </article>
            );
          })}
        </div>
        <nav className={styles.pagination} aria-label="Unified evidence pages">
          {unifiedFiltered.page > 1 ? (
            <Link href={path + unifiedExplorerQuery({ before, ufamily: unifiedFiltered.family, uorigin: unifiedFiltered.origin, ugambling: unifiedFiltered.gamblingOnly, uq: unifiedFiltered.query, upage: unifiedFiltered.page - 1 }) + '#unified-stage2'}>← Previous</Link>
          ) : <span>Previous</span>}
          <span>Page {unifiedFiltered.page} of {unifiedFiltered.pageCount}</span>
          {unifiedFiltered.page < unifiedFiltered.pageCount ? (
            <Link href={path + unifiedExplorerQuery({ before, ufamily: unifiedFiltered.family, uorigin: unifiedFiltered.origin, ugambling: unifiedFiltered.gamblingOnly, uq: unifiedFiltered.query, upage: unifiedFiltered.page + 1 }) + '#unified-stage2'}>Next →</Link>
          ) : <span>Next</span>}
        </nav>
      </section>
      <section className={styles.panel} aria-labelledby="coverage-heading">
        <span className={styles.kicker}>Canonical evidence_items</span>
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
        <h2 id="library-heading">Browse evidence_items</h2>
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

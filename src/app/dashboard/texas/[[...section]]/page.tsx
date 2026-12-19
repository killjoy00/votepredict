import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import {
  TEXAS_DASHBOARD_ROUTES as routes, texasRouteKey, type DashboardRoute,
} from '@/dashboard/navigation';
import { getTexasRegularSession, TEXAS_CHAMBER_SEATS } from '@/sources/texas/sessions';
import { loadTexasCatalogCoverage } from '@/sources/texas/catalog-coverage';
import { loadTexasBillCatalog, texasCatalogFilters, texasCatalogHref, type TexasCatalogParams, type TexasCatalogResult } from '@/sources/texas/catalog-browser';
import {
  loadPublicTexasProvisionalDirectory,
  loadTexasLegislatorDirectory,
  loadTexasWorkspaceSummary,
  texasDirectoryFilters,
  texasDirectoryHref,
} from '@/sources/texas/legislators';
import { loadTexasGamblingWorkspace } from '@/sources/texas/gambling-workspace';
import { loadTexasForecastReadiness } from '@/sources/texas/forecast-readiness';
import { safeSource } from '@/bills/compare-selection';
import catalogStyles from '../../bills/compare/compare.module.css';
import styles from '../../command-center.module.css';

const sections: Record<DashboardRoute, { title: string; description: string; empty: string }> = {
  home: { title: 'Legislative dashboard', description: 'Research the Texas Legislature and follow bills, legislators and forecasts.', empty: 'Texas data has not been loaded yet.' },
  legislators: { title: 'Legislators', description: 'Texas House and Senate member profiles, voting records and public evidence.', empty: 'Texas legislator records have not been loaded yet.' },
  preseason: { title: '2027 legislator profiles', description: 'Opening-session 90R roster, verified public identities, seat holds and TEC finance coverage.', empty: 'The Texas opening roster has not been loaded or verified yet.' },
  gambling: { title: 'Gambling intelligence', description: 'Texas gambling bills, recorded votes and public policy positions.', empty: 'Texas gambling evidence has not been loaded yet.' },
  billComparison: { title: 'Bill version comparison', description: 'Compare official Texas bill versions.', empty: 'Texas bill records and versions have not been loaded yet.' },
  forecasts: { title: 'Saved forecasts', description: 'Texas forecast history will appear here when forecasting is enabled.', empty: 'Texas forecasting is not enabled.' },
  newForecast: { title: 'Floor forecast', description: 'Current chamber and member forecasting for Texas.', empty: 'Texas forecasting is not enabled. No forecast can be generated until the data, rules and model have been validated.' },
  introduction: { title: 'Introduction forecast', description: 'Source-chamber passage forecasting at introduction.', empty: 'Texas introduction forecasting is not enabled.' },
  operations: { title: 'Operations', description: 'Texas source coverage, data freshness and model readiness.', empty: 'Texas ingestion and forecast scoring have not been connected yet.' },
};

const homeSections = ['legislators', 'preseason', 'gambling', 'billComparison', 'forecasts', 'introduction', 'operations'] as const;

/** Research-only state-scoped workspace. Never fall back to Minnesota loaders. */
export default async function TexasWorkspacePage({ params, searchParams }: { params: Promise<{ section?: string[] }>; searchParams: Promise<TexasCatalogParams & Record<string, string | string[] | undefined>> }) {
  await requireOwner();
  const { section } = await params;
  const path = routes.home + (section?.length ? '/' + section.join('/') : '');
  const key = texasRouteKey(path);
  if (!key) notFound();
  const current = sections[key];
  const session = getTexasRegularSession('90R');
  const query = await searchParams;
  const showCoverage = key === 'home' || key === 'operations' || key === 'billComparison';
  const isLegislatorView = key === 'legislators' || key === 'preseason';
  const isGamblingView = key === 'gambling';
  const isForecastView = key === 'forecasts' || key === 'newForecast' || key === 'introduction';
  const [coverage, summary, gambling, forecastReadiness] = await Promise.all([
    showCoverage ? loadTexasCatalogCoverage().catch(() => null) : Promise.resolve(null),
    key === 'home' || key === 'operations' || isLegislatorView ? loadTexasWorkspaceSummary().catch(() => null) : Promise.resolve(null),
    isGamblingView ? loadTexasGamblingWorkspace().catch(() => null) : Promise.resolve(null),
    isForecastView || key === 'operations' ? loadTexasForecastReadiness().catch(() => null) : Promise.resolve(null),
  ]);
  let catalog: TexasCatalogResult | undefined;
  if (key === 'billComparison') {
    catalog = await loadTexasBillCatalog(query).catch(() => ({ filters: texasCatalogFilters(query), rows: [], total: 0, pages: 1, error: 'The Texas bill catalog could not be loaded. Please try again.' }));
  }
  const dirFilters = isLegislatorView ? texasDirectoryFilters(query) : null;
  const directory = isLegislatorView ? await loadTexasLegislatorDirectory(query) : null;
  const provisional = isLegislatorView && dirFilters ? loadPublicTexasProvisionalDirectory(dirFilters) : null;

  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Texas Legislature</p>
          <h1>{current.title}</h1>
          <p>{current.description}</p>
        </div>
        <div className={styles.sessionStatus}>
          <span>2027 regular session</span>
          <strong>90th Legislature</strong>
          <small>{session.convenesOn} – {session.adjournsOn}</small>
          <small>Research workspace · forecasting disabled</small>
        </div>
      </header>

      {summary && (key === 'home' || key === 'operations') && (
        <section className={styles.panel} aria-labelledby="texas-stage-readiness">
          <div className={styles.panelHeading}><h2 id="texas-stage-readiness">Texas Stage 1–3 pipeline coverage</h2></div>
          <table>
            <thead><tr><th>Surface</th><th>Canonical DB (`us-tx`)</th><th>Verified Archive / Companion</th></tr></thead>
            <tbody>
              <tr><td>Bills (87R–89R catalog)</td><td>{summary.admittedBills.toLocaleString('en-US')} bills · {summary.admittedBillVersions.toLocaleString('en-US')} versions</td><td>23,692 filed-bill catalog archived (`#1824`)</td></tr>
              <tr><td>Legislators & 90R roster</td><td>{summary.admittedLegislators} legislators · {summary.admittedMemberships90R} 90R memberships</td><td>{summary.verifiedTecReceipt.seats} verified provisional seats · {summary.publicCompanion.identityReferences} public LRL links ({summary.publicCompanion.seatExceptions} holds)</td></tr>
              <tr><td>TEC campaign finance</td><td>{summary.admittedFinanceItems} admitted finance context items</td><td>{summary.verifiedTecReceipt.reports.toLocaleString('en-US')} reports · {summary.verifiedTecReceipt.transactionRows.toLocaleString('en-US')} rows verified (`#1941`)</td></tr>
              <tr><td>Named roll-call votes</td><td>{summary.admittedVoteEvents.toLocaleString('en-US')} events · {summary.admittedMemberVotes.toLocaleString('en-US')} member votes</td><td>{summary.publicCompanion.historicalEvents} verified public gambling events</td></tr>
              <tr><td>Public evidence items</td><td>{summary.admittedEvidenceItems.toLocaleString('en-US')} items</td><td>{summary.publicCompanion.priorOfficeEvidence} prior offices · {summary.publicCompanion.prefileVersions} 90R prefiles</td></tr>
            </tbody>
          </table>
        </section>
      )}

      {showCoverage && (
        <section className={styles.panel} aria-labelledby="texas-catalog-coverage">
          <div className={styles.panelHeading}><h2 id="texas-catalog-coverage">Historical bill catalog</h2></div>
          {coverage ? <>
            <p className={styles.note}>{coverage.admitted.toLocaleString('en-US')} of {coverage.filed.toLocaleString('en-US')} official filed House and Senate bills admitted to this database. Metadata only; history, text and vote coverage are separate.</p>
            <table>
              <thead><tr><th>Session</th><th>Chamber</th><th>Catalog records</th><th>Filed bills</th></tr></thead>
              <tbody>{coverage.rows.map(row => <tr key={row.session + '-' + row.chamber}><td>{row.year}</td><td>{row.chamber === 'house' ? 'House' : 'Senate'}</td><td>{row.admitted.toLocaleString('en-US')}</td><td>{row.filed.toLocaleString('en-US')}</td></tr>)}</tbody>
            </table>
            <p className={styles.note}>2019 is a separate targeted cohort, not included in these totals. No Texas forecasts are active.</p>
          </> : <p className={styles.empty}>Catalog coverage is unavailable; no coverage is inferred.</p>}
        </section>
      )}

      {isLegislatorView && directory && dirFilters && provisional && (
        <>
          <section className={styles.panel} aria-labelledby="texas-legislator-search">
            <div className={styles.panelHeading}><h2 id="texas-legislator-search">Search Texas legislators</h2></div>
            <form className={catalogStyles.form} action={key === 'preseason' ? routes.preseason : routes.legislators} method="get">
              <label>Name, district or LRL ID<input name="q" type="search" maxLength={120} defaultValue={dirFilters.q} placeholder="e.g. Money or 5926" /></label>
              <label>Session<select name="session" defaultValue={dirFilters.session}><option value="">All Texas sessions</option><option value="90r">2027 · 90R</option><option value="89r">2025 · 89R</option><option value="88r">2023 · 88R</option><option value="87r">2021 · 87R</option></select></label>
              <label>Chamber<select name="chamber" defaultValue={dirFilters.chamber}><option value="">Both chambers</option><option value="house">House (150)</option><option value="senate">Senate (31)</option></select></label>
              <label>Party<select name="party" defaultValue={dirFilters.party}><option value="">All parties</option><option value="REP">REP</option><option value="DEM">DEM</option></select></label>
              <button type="submit">Filter</button>
            </form>
            {directory.error ? <p className={catalogStyles.notice} role="alert">{directory.error}</p> : directory.total > 0 ? (
              <>
                <p className={styles.note}>{directory.total.toLocaleString('en-US')} admitted `us-tx` legislator memberships matching these filters.</p>
                <table>
                  <thead><tr><th>Legislator</th><th>Session</th><th>Chamber · District</th><th>Party</th><th>Votes / Evidence</th></tr></thead>
                  <tbody>
                    {directory.rows.map((m) => (
                      <tr key={m.membership_id}>
                        <td><Link prefetch={false} href={`${routes.legislators}/${m.legislator_id}`}><strong>{m.name}</strong></Link><small> · {m.external_key}</small></td>
                        <td>{m.session_slug.toUpperCase()}</td>
                        <td>{m.chamber_name} · District {m.district}</td>
                        <td>{m.party}</td>
                        <td>{m.recorded_votes} votes · {m.evidence_items} evidence ({m.finance_items} TEC)</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {directory.pages > 1 && (
                  <nav aria-label="Texas legislator pages" className={catalogStyles.controls}>
                    {directory.filters.page > 1 && <Link prefetch={false} href={texasDirectoryHref(key === 'preseason' ? routes.preseason : routes.legislators, directory.filters, directory.filters.page - 1)}>← Previous</Link>}
                    <span>Page {directory.filters.page} of {directory.pages}</span>
                    {directory.filters.page < directory.pages && <Link prefetch={false} href={texasDirectoryHref(key === 'preseason' ? routes.preseason : routes.legislators, directory.filters, directory.filters.page + 1)}>Next →</Link>}
                  </nav>
                )}
              </>
            ) : (
              <p className={styles.empty}>No canonical `us-tx` memberships admitted to PostgreSQL yet. Use `scripts/admit-texas-profiles-finance.ts` after staging review. Verified public-source provisional identities are listed below.</p>
            )}
          </section>

          <section className={styles.panel} aria-labelledby="texas-provisional-identities">
            <div className={styles.panelHeading}><h2 id="texas-provisional-identities">Verified public-source provisional identities ({provisional.total})</h2></div>
            <p className={styles.note}>Snapshot {provisional.snapshotDate}. Provisional LRL references only — qualification, oath, and full 181-seat DB admission remain distinct. {provisional.seatExceptions.length} explicit seat holds preserved.</p>
            <table>
              <thead><tr><th>Name</th><th>LRL ID</th><th>Chamber · District</th><th>90R Status</th><th>Historical</th><th>Source</th></tr></thead>
              <tbody>
                {provisional.rows.map((r) => (
                  <tr key={r.lrlId}>
                    <td><strong>{r.name}</strong></td>
                    <td><code>tx-lrl:{r.lrlId}</code></td>
                    <td>{r.chamber === 'senate' ? 'Senate' : 'House'}{r.district ? ` · District ${r.district}` : ''}</td>
                    <td>{r.seatStatus.replaceAll('_', ' ')}</td>
                    <td>{r.historicalSessions.join(', ') || '—'}</td>
                    <td>{safeSource(r.officialUrl) ? <a href={safeSource(r.officialUrl)} target="_blank" rel="noreferrer">Official LRL ↗</a> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {gambling && (
        <>
          <section className={styles.panel} aria-labelledby="texas-gambling-prefiles">
            <div className={styles.panelHeading}><h2 id="texas-gambling-prefiles">90R Texas gambling prefiles ({gambling.prefiles90R.length})</h2></div>
            <p className={styles.note}>Snapshot {gambling.snapshotDate} · {gambling.admittedBills.length} admitted historical gambling bills · {gambling.admittedEvidenceCount} admitted gambling evidence items · {gambling.priorOfficeCount} verified prior-office records.</p>
            <table>
              <thead><tr><th>Measure</th><th>Filed</th><th>Topic</th><th>Proposal summary</th></tr></thead>
              <tbody>
                {gambling.prefiles90R.map((p) => (
                  <tr key={p.key}>
                    <td><strong>{p.measureKey.replace('tx:90r:', '')}</strong></td>
                    <td>{p.filedOn}</td>
                    <td>{p.topic.replaceAll('_', ' ')}</td>
                    <td>{p.exactProposal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className={styles.panel} aria-labelledby="texas-gambling-history">
            <div className={styles.panelHeading}><h2 id="texas-gambling-history">Verified historical Texas gambling votes ({gambling.verifiedHistoricalEvents.length})</h2></div>
            <table>
              <thead><tr><th>Date</th><th>Measure</th><th>Event type</th><th>Exact question</th><th>Source</th></tr></thead>
              <tbody>
                {gambling.verifiedHistoricalEvents.map((e) => (
                  <tr key={e.key}>
                    <td>{e.date}</td>
                    <td><strong>{e.measureKey}</strong></td>
                    <td>{e.eventType.replaceAll('_', ' ')}</td>
                    <td>{e.exactProposalAtEvent}</td>
                    <td>{safeSource(e.sourceUrl) ? <a href={safeSource(e.sourceUrl)} target="_blank" rel="noreferrer">Official journal ↗</a> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {forecastReadiness && (
        <>
          <section className={styles.panel} aria-labelledby="texas-stage3-rules">
            <div className={styles.panelHeading}><h2 id="texas-stage3-rules">Texas constitutional & chamber voting rules</h2></div>
            <p className={styles.note}>Chronological backtest protocol: train {forecastReadiness.trainSessions.join(' + ')} → untouched holdout {forecastReadiness.holdoutSession}. Texas forecasting remains disabled until corpus readiness gates pass.</p>
            <table>
              <thead><tr><th>Rule</th><th>Chamber</th><th>Baseline Yeas</th><th>2/3 Quorum</th><th>Authority</th></tr></thead>
              <tbody>
                {forecastReadiness.rules.map((r) => (
                  <tr key={r.label}>
                    <td><strong>{r.label}</strong></td>
                    <td>{r.chamber}</td>
                    <td>{r.requiredYes}</td>
                    <td>{r.quorum}</td>
                    <td>{r.basis}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className={styles.panel} aria-labelledby="texas-stage3-gates">
            <div className={styles.panelHeading}><h2 id="texas-stage3-gates">Stage 3 model readiness gates</h2></div>
            <p className={styles.note}>
              Introduction model: <strong>{forecastReadiness.readiness.introReady ? 'READY FOR BACKTEST' : 'HOLD'}</strong> · Floor member model: <strong>{forecastReadiness.readiness.floorReady ? 'READY FOR BACKTEST' : 'HOLD'}</strong>
            </p>
            <ul>
              {forecastReadiness.readiness.blockers.map((b) => <li key={b}>{b}</li>)}
            </ul>
          </section>
        </>
      )}

      {catalog && <section className={styles.panel} aria-labelledby="texas-catalog-search">
        <div className={styles.panelHeading}><h2 id="texas-catalog-search">Find Texas bills</h2></div>
        <form className={catalogStyles.form} action={routes.billComparison} method="get">
          <label>Bill number or title<input name="q" type="search" maxLength={160} defaultValue={catalog.filters.q} placeholder="HB 1 or sports betting" /></label>
          <label>Session<select name="session" defaultValue={catalog.filters.session}><option value="">All catalog sessions</option><option value="87r">2021 · 87R</option><option value="88r">2023 · 88R</option><option value="89r">2025 · 89R</option></select></label>
          <label>Chamber<select name="chamber" defaultValue={catalog.filters.chamber}><option value="">Both chambers</option><option value="house">House</option><option value="senate">Senate</option></select></label>
          <button type="submit">Find bills</button>
        </form>
        {catalog.error ? <p className={catalogStyles.notice} role="alert">{catalog.error}</p> : <>
          <p className={styles.note}>{catalog.total.toLocaleString('en-US')} catalog records matching these filters. Reported metadata is not a finding about passage, votes or current law.</p>
          <div className={catalogStyles.results} aria-label="Texas bill search results">
            {catalog.rows.map(b => <article className={catalogStyles.versionRow} key={b.id}>
              <div><strong>{b.identifier} · {b.session.toUpperCase()}</strong><span>{b.title}</span>
                {b.displayed_authors && <small>Listed authors: {b.displayed_authors}</small>}
                {b.displayed_sponsors && <small>Listed sponsors: {b.displayed_sponsors}</small>}
                {b.reported_last_action && <small>Last action in filed report: {b.reported_last_action}</small>}
                <small>Filed report date: {b.report_date} · {b.text_count} stored text versions / {b.version_count} version records</small>
              </div>{safeSource(b.source_url) && <a href={safeSource(b.source_url)} target="_blank" rel="noreferrer">Official bill ↗</a>}
            </article>)}
          </div>
          {catalog.total === 0 && <p className={styles.empty}>No admitted Texas catalog records match. Source collection and admission are separate.</p>}
          {catalog.pages > 1 && <nav aria-label="Texas catalog pages" className={catalogStyles.controls}>
            {catalog.filters.page > 1 && <Link prefetch={false} href={texasCatalogHref(catalog.filters, catalog.filters.page - 1)}>← Previous</Link>}
            <span>Page {catalog.filters.page} of {catalog.pages}</span>
            {catalog.filters.page < catalog.pages && <Link prefetch={false} href={texasCatalogHref(catalog.filters, catalog.filters.page + 1)}>Next →</Link>}
          </nav>}
        </>}
      </section>}
      {key === 'home' ? (
        <div className={styles.layout}>
          <section className={styles.panel} aria-labelledby="texas-chambers-heading">
            <div className={styles.panelHeading}><h2 id="texas-chambers-heading">Chambers</h2><Link prefetch={false} href={routes.legislators}>Directory →</Link></div>
            <p className={styles.note}>Authorized seats, not a verified seated roster.</p>
            <div className={styles.chambers}>
              <article className={styles.chamber}><div className={styles.chamberTitle}><span>House</span><strong>{TEXAS_CHAMBER_SEATS.house}</strong></div></article>
              <article className={styles.chamber}><div className={styles.chamberTitle}><span>Senate</span><strong>{TEXAS_CHAMBER_SEATS.senate}</strong></div></article>
            </div>
            <p className={styles.empty}>{coverage && coverage.admitted > 0 ? 'Historical catalog records are available; roster and forecasts remain pending.' : sections.home.empty}</p>
          </section>
          {homeSections.map(item => (
            <section className={styles.panel} key={item} aria-labelledby={'texas-' + item}>
              <div className={styles.panelHeading}><h2 id={'texas-' + item}>{sections[item].title}</h2><Link prefetch={false} href={routes[item]}>Open →</Link></div>
              <p className={styles.note}>{sections[item].description}</p>
              <p className={styles.empty}>{item === 'billComparison' && coverage && coverage.admitted > 0 ? 'Search the admitted Texas historical bill catalog.' : item === 'legislators' || item === 'preseason' ? 'Browse admitted Texas legislators and verified public-source provisional identities.' : sections[item].empty}</p>
            </section>
          ))}
        </div>
      ) : (
        <section className={styles.panel}>
          <p className={styles.empty}>{key === 'billComparison' && coverage && coverage.admitted > 0 ? 'Filed-bill metadata is available; text comparison requires admitted version originals.' : key === 'operations' && coverage && coverage.admitted > 0 ? 'Catalog admission is connected; version, vote and forecast readiness remain separate.' : current.empty}</p>
          {key === 'legislators' && <p className={styles.note}><Link prefetch={false} href={routes.preseason}>2027 legislator profiles →</Link></p>}
          <Link prefetch={false} href={routes.home} className={styles.secondaryButton}>Texas dashboard</Link>
        </section>
      )}
    </main>
  );
}

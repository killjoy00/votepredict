import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import {
  TEXAS_DASHBOARD_ROUTES as routes, texasRouteKey, type DashboardRoute,
} from '@/dashboard/navigation';
import { getTexasRegularSession, TEXAS_CHAMBER_SEATS } from '@/sources/texas/sessions';
import { loadTexasCatalogCoverage } from '@/sources/texas/catalog-coverage';
import { loadTexasBillCatalog,texasCatalogFilters,texasCatalogHref,type TexasCatalogParams,type TexasCatalogResult } from '@/sources/texas/catalog-browser';
import { safeSource } from '@/bills/compare-selection';
import catalogStyles from '../../bills/compare/compare.module.css';
import styles from '../../command-center.module.css';

const sections: Record<DashboardRoute, { title: string; description: string; empty: string }> = {
  home: { title: 'Legislative dashboard', description: 'Research the Texas Legislature and follow bills, legislators and forecasts.', empty: 'Texas data has not been loaded yet.' },
  legislators: { title: 'Legislators', description: 'Texas House and Senate member profiles, voting records and public evidence.', empty: 'Texas legislator records have not been loaded yet.' },
  preseason: { title: '2027 legislator profiles', description: 'Opening-session roster and incoming member research.', empty: 'The Texas opening roster has not been loaded or verified yet.' },
  gambling: { title: 'Gambling intelligence', description: 'Texas gambling bills, recorded votes and public policy positions.', empty: 'Texas gambling evidence has not been loaded yet.' },
  billComparison: { title: 'Bill version comparison', description: 'Compare official Texas bill versions.', empty: 'Texas bill records and versions have not been loaded yet.' },
  forecasts: { title: 'Saved forecasts', description: 'Texas forecast history will appear here when forecasting is enabled.', empty: 'Texas forecasting is not enabled.' },
  newForecast: { title: 'Floor forecast', description: 'Current chamber and member forecasting for Texas.', empty: 'Texas forecasting is not enabled. No forecast can be generated until the data, rules and model have been validated.' },
  introduction: { title: 'Introduction forecast', description: 'Source-chamber passage forecasting at introduction.', empty: 'Texas introduction forecasting is not enabled.' },
  operations: { title: 'Operations', description: 'Texas source coverage, data freshness and model readiness.', empty: 'Texas ingestion and forecast scoring have not been connected yet.' },
};

const homeSections = ['legislators', 'preseason', 'gambling', 'billComparison', 'forecasts', 'introduction', 'operations'] as const;

/** Research-only state-scoped workspace. Never fall back to Minnesota loaders. */
export default async function TexasWorkspacePage({ params,searchParams }: { params: Promise<{ section?: string[] }>;searchParams:Promise<TexasCatalogParams> }) {
  await requireOwner();
  const { section } = await params;
  const path = routes.home + (section?.length ? '/' + section.join('/') : '');
  const key = texasRouteKey(path);
  if (!key) notFound();
  const current = sections[key];
  const session = getTexasRegularSession('90R');
  const showCoverage = key === 'home' || key === 'operations' || key === 'billComparison';
  const coverage = showCoverage ? await loadTexasCatalogCoverage().catch(() => null) : null;
  let catalog:TexasCatalogResult|undefined;
  if(key==='billComparison'){
    const query=await searchParams;
    catalog=await loadTexasBillCatalog(query).catch(()=>({filters:texasCatalogFilters(query),rows:[],total:0,pages:1,error:'The Texas bill catalog could not be loaded. Please try again.'}));
  }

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
      {showCoverage && (
        <section className={styles.panel} aria-labelledby="texas-catalog-coverage">
          <div className={styles.panelHeading}><h2 id="texas-catalog-coverage">Historical bill catalog</h2></div>
          {coverage ? <>
            <p className={styles.note}>{coverage.admitted.toLocaleString('en-US')} of {coverage.filed.toLocaleString('en-US')} official filed House and Senate bills admitted to this database. Metadata only; history, text and vote coverage are separate.</p>
            <table>
              <thead><tr><th>Session</th><th>Chamber</th><th>Catalog records</th><th>Filed bills</th></tr></thead>
              <tbody>{coverage.rows.map(row => <tr key={row.session+'-'+row.chamber}><td>{row.year}</td><td>{row.chamber==='house'?'House':'Senate'}</td><td>{row.admitted.toLocaleString('en-US')}</td><td>{row.filed.toLocaleString('en-US')}</td></tr>)}</tbody>
            </table>
            <p className={styles.note}>2019 is a separate targeted cohort, not included in these totals. No Texas forecasts are active.</p>
          </> : <p className={styles.empty}>Catalog coverage is unavailable; no coverage is inferred.</p>}
        </section>
      )}
      {catalog && <section className={styles.panel} aria-labelledby="texas-catalog-search">
        <div className={styles.panelHeading}><h2 id="texas-catalog-search">Find Texas bills</h2></div>
        <form className={catalogStyles.form} action={routes.billComparison} method="get">
          <label>Bill number or title<input name="q" type="search" maxLength={160} defaultValue={catalog.filters.q} placeholder="HB 1 or sports betting"/></label>
          <label>Session<select name="session" defaultValue={catalog.filters.session}><option value="">All catalog sessions</option><option value="87r">2021 · 87R</option><option value="88r">2023 · 88R</option><option value="89r">2025 · 89R</option></select></label>
          <label>Chamber<select name="chamber" defaultValue={catalog.filters.chamber}><option value="">Both chambers</option><option value="house">House</option><option value="senate">Senate</option></select></label>
          <button type="submit">Find bills</button>
        </form>
        {catalog.error ? <p className={catalogStyles.notice} role="alert">{catalog.error}</p> : <>
          <p className={styles.note}>{catalog.total.toLocaleString('en-US')} catalog records matching these filters. Reported metadata is not a finding about passage, votes or current law.</p>
          <div className={catalogStyles.results} aria-label="Texas bill search results">
            {catalog.rows.map(b=><article className={catalogStyles.versionRow} key={b.id}>
              <div><strong>{b.identifier} · {b.session.toUpperCase()}</strong><span>{b.title}</span>
                {b.displayed_authors && <small>Listed authors: {b.displayed_authors}</small>}
                {b.displayed_sponsors && <small>Listed sponsors: {b.displayed_sponsors}</small>}
                {b.reported_last_action && <small>Last action in filed report: {b.reported_last_action}</small>}
                <small>Filed report date: {b.report_date} · {b.text_count} stored text versions / {b.version_count} version records</small>
              </div>{safeSource(b.source_url) && <a href={safeSource(b.source_url)} target="_blank" rel="noreferrer">Official bill ↗</a>}
            </article>)}
          </div>
          {catalog.total===0 && <p className={styles.empty}>No admitted Texas catalog records match. Source collection and admission are separate.</p>}
          {catalog.pages>1 && <nav aria-label="Texas catalog pages" className={catalogStyles.controls}>
            {catalog.filters.page>1 && <Link prefetch={false} href={texasCatalogHref(catalog.filters,catalog.filters.page-1)}>← Previous</Link>}
            <span>Page {catalog.filters.page} of {catalog.pages}</span>
            {catalog.filters.page<catalog.pages && <Link prefetch={false} href={texasCatalogHref(catalog.filters,catalog.filters.page+1)}>Next →</Link>}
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
              <p className={styles.empty}>{item==='billComparison' && coverage && coverage.admitted>0 ? 'Search the admitted Texas historical bill catalog.' : sections[item].empty}</p>
            </section>
          ))}
        </div>
      ) : (
        <section className={styles.panel}>
          <p className={styles.empty}>{key==='billComparison' && coverage && coverage.admitted > 0 ? 'Filed-bill metadata is available; text comparison requires admitted version originals.' : key==='operations' && coverage && coverage.admitted > 0 ? 'Catalog admission is connected; version, vote and forecast readiness remain separate.' : current.empty}</p>
          {key === 'legislators' && <p className={styles.note}><Link prefetch={false} href={routes.preseason}>2027 legislator profiles →</Link></p>}
          <Link prefetch={false} href={routes.home} className={styles.secondaryButton}>Texas dashboard</Link>
        </section>
      )}
    </main>
  );
}

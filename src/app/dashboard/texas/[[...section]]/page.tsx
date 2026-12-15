import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import {
  TEXAS_DASHBOARD_ROUTES as routes, texasRouteKey, type DashboardRoute,
} from '@/dashboard/navigation';
import { getTexasRegularSession, TEXAS_CHAMBER_SEATS } from '@/sources/texas/sessions';
import { loadTexasCatalogCoverage } from '@/sources/texas/catalog-coverage';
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
export default async function TexasWorkspacePage({ params }: { params: Promise<{ section?: string[] }> }) {
  await requireOwner();
  const { section } = await params;
  const path = routes.home + (section?.length ? '/' + section.join('/') : '');
  const key = texasRouteKey(path);
  if (!key) notFound();
  const current = sections[key];
  const session = getTexasRegularSession('90R');
  const showCoverage = key === 'home' || key === 'operations' || key === 'billComparison';
  const coverage = showCoverage ? await loadTexasCatalogCoverage().catch(() => null) : null;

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
              <p className={styles.empty}>{sections[item].empty}</p>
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

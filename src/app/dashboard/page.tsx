import Link from 'next/link';
import type { ReactNode } from 'react';
import { requireOwner } from '@/lib/auth/guard';
import { listOwnedForecasts } from '@/forecasting/forecast-list';
import { isIncoming, PREVIEW_DATE, PREVIEW_TARGET, previewRoster } from '@/legislators/preseason-preview';
import { loadComposition, loadCurrentSession, loadFreshness, loadRecentActivity, readSection } from '@/dashboard/command-center';
import { chamberComposition, formatRecordDate, safeSourceHref, SESSION_STATE_LABELS, storedSessionState } from '@/dashboard/command-center-model';
import { DASHBOARD_ROUTES as routes, billComparisonHref } from '@/dashboard/navigation';
import { readMinnesotaStage2ReadinessSummary } from '@/evidence/minnesota-unified-evidence';
import styles from './command-center.module.css';

export const dynamic = 'force-dynamic';

function Empty({ children }: { children: ReactNode }) {
  return <p className={styles.empty}>{children}</p>;
}

export default async function DashboardPage() {
  const user = await requireOwner();
  const stage2 = readMinnesotaStage2ReadinessSummary();
  const [sessionResult, forecastsResult, projectionResult] = await Promise.all([
    readSection(loadCurrentSession),
    readSection(() => listOwnedForecasts(user.id, 5)),
    readSection(async () => previewRoster()),
  ]);
  const session = sessionResult.ok ? sessionResult.data : null;
  const state = session ? storedSessionState(session) : null;
  const [composition, activity, freshness] = await Promise.all([
    readSection(() => session && state === 'current-range' ? loadComposition(session.id) : Promise.resolve([])),
    readSection(() => session ? loadRecentActivity(session.id) : Promise.resolve([])),
    readSection(() => loadFreshness(session?.id ?? null)),
  ]);
  const projected = projectionResult.ok ? projectionResult.data : null;
  const projectionComposition = projected ? chamberComposition(projected.map(member => ({
    chamber_slug: member.seat.split(':')[0], chamber_name: member.seat.split(':')[0],
    party: member.party, members: 1,
  }))) : null;

  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <div><p className={styles.eyebrow}>Minnesota Legislature</p><h1>Legislative dashboard</h1>
          <p>Research the legislature, compare bill texts and review your forecasts.</p></div>
        <div className={styles.sessionStatus}>
          <span>Current session</span>
          <strong>{session?.name ?? 'Unknown'}</strong>
          <small>{state ? SESSION_STATE_LABELS[state] : sessionResult.ok ? 'Current session not confirmed' : 'Session data unavailable'}</small>
          {session && <small>{formatRecordDate(session.starts_on, true)} – {formatRecordDate(session.ends_on, true)}</small>}
        </div>
      </header>

      <div className={styles.layout}>
        <section className={styles.panel} aria-labelledby="chambers-heading">
          <div className={styles.panelHeading}><div><p className={styles.eyebrow}>Legislators</p><h2 id="chambers-heading">Chamber composition</h2></div><Link prefetch={false} href={routes.legislators}>Directory →</Link></div>
          <p className={styles.note}>Based on recorded memberships; not an official seating count.</p>
          {!session || state !== 'current-range' ? <Empty>Current membership is not confirmed.</Empty> : !composition.ok ? <Empty>Membership records could not be loaded.</Empty> :
            <div className={styles.chambers}>{chamberComposition(composition.data).map(chamber => (
              <article key={chamber.slug} className={styles.chamber}>
                <div className={styles.chamberTitle}><Link prefetch={false} href={routes.legislators + '?scope=current&chamber=' + chamber.slug}>{chamber.name} →</Link><strong>{chamber.total > 0 ? chamber.total : '—'}</strong></div>
                {chamber.total > 0 ? <><p className={styles.note}>Recorded members</p><dl className={styles.parties}>{chamber.parties.map(p => <div key={p.party}><dt>{p.party}</dt><dd>{p.count}</dd></div>)}</dl></> : <Empty>No membership records.</Empty>}
              </article>
            ))}</div>}
        </section>

        <section className={styles.panel} aria-labelledby="preseason-heading">
          <div className={styles.panelHeading}><div><p className={styles.eyebrow}>2027–28 planning</p><h2 id="preseason-heading">2027 legislator profiles</h2></div><Link prefetch={false} href={routes.preseason}>View profiles →</Link></div>
          <p className={styles.note}>Projection as of {formatRecordDate(PREVIEW_DATE, true)} for {formatRecordDate(PREVIEW_TARGET, true)}. Not an official seating count.</p>
          {projected && projectionComposition ? <>
            <div className={styles.projectedStats}>
              <div><strong>{projected.length}</strong><span>Projected seats</span></div>
              <div><strong>{projected.filter(isIncoming).length}</strong><span>Incoming members</span></div>
              <div><strong>{stage2.projectedSeatsWithBridgedEvidence}/{stage2.projectedSeatsTotal}</strong><span>Seats with bridged evidence</span></div>
            </div>
            <div className={styles.chambers}>{projectionComposition.map(chamber => <article className={styles.chamber} key={chamber.slug}><div className={styles.chamberTitle}><Link prefetch={false} href={routes.preseason + '?chamber=' + chamber.slug}>{chamber.name} projection →</Link><strong>{chamber.total}</strong></div><dl className={styles.parties}>{chamber.parties.map(p => <div key={p.party}><dt>{p.party}</dt><dd>{p.count}</dd></div>)}</dl></article>)}</div>
          </> : <Empty>Projection unavailable.</Empty>}
        </section>

        <section className={styles.panel} aria-labelledby="gambling-heading">
          <div className={styles.panelHeading}><div><p className={styles.eyebrow}>Policy research</p><h2 id="gambling-heading">Gambling intelligence</h2></div></div>
          <p className={styles.note}>Bills, votes, public positions and tribal gaming.</p>
          <Link prefetch={false} href={routes.gambling} className={styles.button}>Explore gambling →</Link>
        </section>

        <section className={styles.panel} aria-labelledby="comparison-heading">
          <div className={styles.panelHeading}><div><p className={styles.eyebrow}>Legislative text</p><h2 id="comparison-heading">Bill version comparison</h2></div></div>
          <p className={styles.note}>Compare bill text side by side and see what changed.</p>
          <Link prefetch={false} href={routes.billComparison} className={styles.button}>Compare bill versions →</Link>
        </section>

        <section className={styles.panel} aria-labelledby="activity-heading">
          <div className={styles.panelHeading}><div><p className={styles.eyebrow}>Legislative records</p><h2 id="activity-heading">Recent legislative activity</h2></div><Link prefetch={false} href={routes.billComparison}>Compare bills →</Link></div>
          <p className={styles.note}>{session ? session.name + ' · Latest available records' : 'Current session not confirmed.'}</p>
          {!activity.ok ? <Empty>Activity records could not be loaded.</Empty> : activity.data.length === 0 ? <Empty>No recent activity recorded.</Empty> :
            <ul className={styles.recordList}>{activity.data.map(event => {
              const source = safeSourceHref(event.source_url);
              return <li key={event.kind + event.id}>
                <div className={styles.rowMeta}><span>{formatRecordDate(event.occurred_on, true)} · {event.kind === 'vote' ? 'Recorded vote' : 'Bill action'}{event.chamber_name ? ' · ' + event.chamber_name : ''}</span></div>
                <strong>{event.identifier ? event.identifier + ' · ' : ''}{event.description || 'Description not recorded'}</strong>
                <div className={styles.rowMeta}>{event.kind === 'vote' && <span>{event.yea ?? '—'} yea · {event.nay ?? '—'} nay{event.passed === null ? ' · Outcome unknown' : event.passed ? ' · Passed' : ' · Failed'}</span>}{event.kind === 'bill-action' && event.bill_status && <span>Bill status: {event.bill_status}</span>}{event.bill_id && <Link prefetch={false} href={billComparisonHref(event.bill_id)}>Bill versions →</Link>}{source && <a href={source} target="_blank" rel="noreferrer">Source ↗</a>}</div>
              </li>;
            })}</ul>}
        </section>

        <section className={styles.panel} aria-labelledby="forecasts-heading">
          <div className={styles.panelHeading}><div><p className={styles.eyebrow}>Forecasting</p><h2 id="forecasts-heading">Recent forecasts</h2></div><Link prefetch={false} href={routes.forecasts}>All saved forecasts →</Link></div>
          <div className={styles.actions}><Link prefetch={false} href={routes.newForecast} className={styles.button}>New floor forecast</Link><Link prefetch={false} href={routes.introduction} className={styles.secondaryButton}>Introduction forecast</Link></div>
          {!forecastsResult.ok ? <Empty>Saved forecasts could not be loaded.</Empty> : forecastsResult.data.length === 0 ? <Empty>No saved forecasts yet.</Empty> :
            <div className={styles.forecastList}>{forecastsResult.data.map(forecast => <Link prefetch={false} key={forecast.id} href={routes.forecasts + '/' + forecast.id} className={styles.forecastRow}>
              <div><strong>{forecast.targetLabel}</strong><small>{forecast.chamberName} · {formatRecordDate(forecast.updatedAt)} CT</small></div>
              <div><span>Version / type</span><strong>{forecast.latestRevisionNumber ? 'r' + forecast.latestRevisionNumber : '—'} · {forecast.latestResearchMode ?? '—'}</strong></div>
              <div><span>Passage estimate</span><strong>{forecast.latestPassageProbability === undefined ? '—' : Math.round(forecast.latestPassageProbability * 100) + '%'}</strong></div>
            </Link>)}</div>}
        </section>

        <section className={styles.panel + ' ' + styles.full} aria-labelledby="readiness-heading">
          <div className={styles.panelHeading}><div><p className={styles.eyebrow}>Operations</p><h2 id="readiness-heading">Data updates</h2></div><Link prefetch={false} href={routes.operations}>Details →</Link></div>
          {!freshness.ok ? <Empty>Update history unavailable.</Empty> : <dl className={styles.readiness}>
            <div><dt>Latest session data</dt><dd>{formatRecordDate(freshness.data?.latest_source_at)}{freshness.data?.latest_source_at ? ' CT' : ''}</dd></div>
            <div><dt>Last data update attempt</dt><dd>{formatRecordDate(freshness.data?.last_ingestion_at)}{freshness.data?.last_ingestion_at ? ' CT' : ''}{freshness.data?.last_ingestion_status ? ' · ' + freshness.data.last_ingestion_status : ''}</dd></div>
            <div><dt>Unified Stage 2 evidence bridge</dt><dd>{stage2.totalBridgedRecordsAcross201.toLocaleString('en-US')} receipts across {stage2.projectedSeatsWithBridgedEvidence}/{stage2.projectedSeatsTotal} seats · {stage2.corpusJournalProofsCount} journal proofs</dd></div>
            <div><dt>MN CFB 2025–26 snapshot</dt><dd>{stage2.cfb20252026Committees} committees · refreshed {stage2.cfb20252026GeneratedAt.slice(0, 10)}</dd></div>
          </dl>}
          <p className={styles.note}>Forecast automation is paused. Data update dates do not guarantee full coverage. See Operations for details.</p>
        </section>
      </div>
    </main>
  );
}

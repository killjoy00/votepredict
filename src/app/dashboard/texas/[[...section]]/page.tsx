import Link from 'next/link';
import { texasBillRoles } from '@/sources/texas/bill-roles';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import {
  TEXAS_DASHBOARD_ROUTES as routes,
  texasBillHref,
  texasRouteKey,
  type DashboardRoute,
} from '@/dashboard/navigation';
import { getTexasRegularSession, TEXAS_CHAMBER_SEATS } from '@/sources/texas/sessions';
import { loadTexasCatalogCoverage } from '@/sources/texas/catalog-coverage';
import {
  loadTexasBillCatalog,
  texasCatalogFilters,
  texasCatalogHref,
  type TexasCatalogParams,
  type TexasCatalogResult,
} from '@/sources/texas/catalog-browser';
import {
  loadTexasLegislatorDirectory,
  loadTexasWorkspaceSummary,
  texasDirectoryFilters,
  texasDirectoryHref,
} from '@/sources/texas/legislators';
import { loadTexasForecastReadiness } from '@/sources/texas/forecast-readiness';
import {
  readTexas90RSeatDirectory,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasGamblingCorpus,
  searchTexasStage1BillIndex,
} from '@/sources/texas/unified-evidence';
import { safeSource } from '@/bills/compare-selection';
import catalogStyles from '../../bills/compare/compare.module.css';
import styles from '../../command-center.module.css';

const sections: Record<DashboardRoute, { title: string; description: string; empty: string }> = {
  home: {
    title: 'Legislative dashboard',
    description: 'Research the Texas Legislature and explore Stage 2 wired evidence across all 181 90R seats.',
    empty: 'Texas Stage 3 forecasting remains held.',
  },
  legislators: {
    title: 'Legislators',
    description: 'Texas House and Senate 90R member profiles, TEC finance & lobbying, scorecards, committees, and votes.',
    empty: 'No matching Texas legislator records.',
  },
  preseason: {
    title: '2027 legislator profiles',
    description: 'Opening-session 90R roster (181 seats), verified LRL identities, freshmen captures, and TEC finance/lobbying coverage.',
    empty: 'No matching 90R Texas seats.',
  },
  gambling: {
    title: 'Gambling intelligence',
    description: 'Texas 90R gambling prefiles, 87R–89R recorded floor votes, bill analyses, fiscal notes, witness lists, and TEC gambling context.',
    empty: 'Texas gambling evidence is read-only research; Stage 3 forecasting remains held.',
  },
  billComparison: {
    title: 'Bill lookup & catalog',
    description: 'Search 2,243 official 90R prefiles and 48,607 indexed 86R–89R & special-session Texas bills.',
    empty: 'Search by bill number, author, or topic.',
  },
  forecasts: {
    title: 'Saved forecasts',
    description: 'Texas forecast history will appear here when Stage 3 forecasting is unlocked.',
    empty: 'Texas forecasting is not enabled.',
  },
  newForecast: {
    title: 'Floor forecast',
    description: 'Current chamber and member forecasting for Texas.',
    empty: 'Texas forecasting is not enabled. No numeric probabilities are generated until Stage 2 is approved and Stage 3 is unlocked.',
  },
  introduction: {
    title: 'Introduction forecast',
    description: 'Source-chamber passage forecasting at introduction.',
    empty: 'Texas introduction forecasting is not enabled.',
  },
  operations: {
    title: 'Operations',
    description: 'Texas Stage 1–2 source coverage, unified evidence bridge readiness, and Stage 3 holds.',
    empty: 'Texas Stage 3 scoring remains held.',
  },
};

const homeSections = ['legislators', 'preseason', 'gambling', 'billComparison', 'forecasts', 'introduction', 'operations'] as const;

function scalar(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v : '';
}

function usd(value: number): string {
  return '$' + Math.round(value).toLocaleString('en-US');
}

/** Research-only state-scoped `us-tx` Stage 2 workspace. Never falls back to Minnesota loaders. */
export default async function TexasWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<TexasCatalogParams & Record<string, string | string[] | undefined>>;
}) {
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

  const stage2 = readTexasStage2ReadinessSummary();
  const [coverage, summary, forecastReadiness] = await Promise.all([
    showCoverage ? loadTexasCatalogCoverage().catch(() => null) : Promise.resolve(null),
    key === 'home' || key === 'operations' || isLegislatorView ? loadTexasWorkspaceSummary().catch(() => null) : Promise.resolve(null),
    isForecastView || key === 'operations' ? loadTexasForecastReadiness().catch(() => null) : Promise.resolve(null),
  ]);

  let catalog: TexasCatalogResult | undefined;
  let stage1Bills: ReturnType<typeof searchTexasStage1BillIndex> | null = null;
  if (key === 'billComparison') {
    catalog = await loadTexasBillCatalog(query).catch(() => ({
      filters: texasCatalogFilters(query),
      rows: [],
      total: 0,
      pages: 1,
      error: 'The PostgreSQL Texas bill catalog could not be queried; verified Stage 1 index results are shown below.',
    }));
    const billPage = /^\d{1,4}$/.test(scalar(query.page)) ? Math.max(1, Number(scalar(query.page))) : 1;
    stage1Bills = searchTexasStage1BillIndex({
      q: scalar(query.q),
      session: scalar(query.session),
      chamber: scalar(query.chamber),
      gamblingOnly: scalar(query.gambling) === '1',
      page: billPage,
      pageSize: 25,
    });
  }

  const dirFilters = isLegislatorView ? texasDirectoryFilters(query) : null;
  const statusFilterRaw = scalar(query.status);
  const statusFilter: '' | 'returning' | 'freshman' | 'vacant' =
    statusFilterRaw === 'returning' || statusFilterRaw === 'freshman' || statusFilterRaw === 'vacant'
      ? statusFilterRaw
      : '';
  const seatDirectory =
    isLegislatorView && dirFilters
      ? readTexas90RSeatDirectory(
          {
            chamber: dirFilters.chamber,
            party: dirFilters.party === 'REP' || dirFilters.party === 'R' ? 'R' : dirFilters.party === 'DEM' || dirFilters.party === 'D' ? 'D' : '',
            status: statusFilter,
            q: dirFilters.q,
            page: dirFilters.page,
          },
          30,
        )
      : null;
  const directory = isLegislatorView ? await loadTexasLegislatorDirectory(query) : null;
  const gamblingCorpus = isGamblingView ? readVerifiedTexasGamblingCorpus() : null;

  const baseDirRoute = key === 'preseason' ? routes.preseason : routes.legislators;
  const seatDirPageHref = (page: number) => {
    const p = new URLSearchParams();
    if (dirFilters?.chamber) p.set('chamber', dirFilters.chamber);
    if (dirFilters?.party) p.set('party', dirFilters.party);
    if (statusFilter) p.set('status', statusFilter);
    if (dirFilters?.q) p.set('q', dirFilters.q);
    if (page > 1) p.set('page', String(page));
    const qs = p.toString();
    return qs ? `${baseDirRoute}?${qs}` : baseDirRoute;
  };

  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Texas Legislature · Stage 2 Unified Evidence</p>
          <h1>{current.title}</h1>
          <p>{current.description}</p>
        </div>
        <div className={styles.sessionStatus}>
          <span>2027 regular session</span>
          <strong>90th Legislature</strong>
          <small>
            {session.convenesOn} – {session.adjournsOn}
          </small>
          <small>
            Stage 2 wired: {stage2.filledSeatsWithBridgedEvidence}/{stage2.filledSeats90R} filled seats · Stage 3 held
          </small>
        </div>
      </header>

      {(key === 'home' || key === 'operations') && (
        <section className={styles.panel} aria-labelledby="texas-stage-readiness">
          <div className={styles.panelHeading}>
            <h2 id="texas-stage-readiness">Texas Stage 1–2 unified evidence coverage</h2>
          </div>
          <p className={styles.note}>
            Contract <code>{stage2.contractVersion}</code> · {stage2.seatsWithBridgedEvidence}/{stage2.totalSeats90R} seats bridged ({stage2.filledSeats90R} filled, {stage2.vacantSeats90R} vacant holds) ·{' '}
            {stage2.totalBridgedRecordsAcross181.toLocaleString('en-US')} verified Stage 2 records across all 10 families · Stage 3 forecasting: <strong>HELD</strong>.
          </p>
          <table>
            <thead>
              <tr>
                <th>Evidence surface</th>
                <th>Stage 2 Unified Bridge (`data/texas/*`)</th>
                <th>Canonical DB (`us-tx`)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>90R Roster &amp; District Context</td>
                <td>
                  {stage2.filledSeats90R} filled / {stage2.totalSeats90R} seats ({stage2.vacantSeats90R} vacant holds) · 181/181 TLC partisanship
                </td>
                <td>
                  {summary ? `${summary.admittedLegislators} legislators · ${summary.admittedMemberships90R} 90R memberships` : '—'}
                </td>
              </tr>
              <tr>
                <td>TEC Campaign Finance (2021–26)</td>
                <td>
                  {stage2.filledSeatsWithPositiveTecFinance}/{stage2.filledSeats90R} filled seats positive · {usd(stage2.tecTotalRaised2021To2026)} raised ({usd(stage2.tecGamblingContribs2021To2026)} gambling donors)
                </td>
                <td>{summary ? `${summary.admittedFinanceItems} admitted DB items` : '—'}</td>
              </tr>
              <tr>
                <td>TEC Lobbying Disclosures (2021–26)</td>
                <td>
                  {stage2.tecLobbyActivityReports2021To2026.toLocaleString('en-US')} activity reports · {stage2.seatsWithTecLobbying} 90R seats with recipient-named items
                </td>
                <td>Stage 2 corpus-bridged</td>
              </tr>
              <tr>
                <td>Bills &amp; 90R Prefiles</td>
                <td>
                  {stage2.prefiles90RTotal.toLocaleString('en-US')} 90R prefiles ({stage2.prefiles90RGambling} gambling) · {stage2.indexedBills86Rto89R.toLocaleString('en-US')} indexed 86R–89R + 9 special-session bills
                </td>
                <td>
                  {summary ? `${summary.admittedBills.toLocaleString('en-US')} bills · ${summary.admittedBillVersions.toLocaleString('en-US')} versions` : '—'}
                </td>
              </tr>
              <tr>
                <td>Votes, Committees, Scorecards &amp; Witnesses</td>
                <td>
                  {stage2.gamblingFloorRolls87Rto89R} gambling rolls · {stage2.committeeVotes87Rto89R.toLocaleString('en-US')} committee votes · {stage2.specialSessionFloorVotes.toLocaleString('en-US')} special-session rolls · {stage2.scorecardEntries.toLocaleString('en-US')} scorecards · {stage2.witnessListCatalogCount.toLocaleString('en-US')} witness lists
                </td>
                <td>
                  {summary ? `${summary.admittedVoteEvents.toLocaleString('en-US')} events · ${summary.admittedMemberVotes.toLocaleString('en-US')} member votes` : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {showCoverage && coverage && (
        <section className={styles.panel} aria-labelledby="texas-catalog-coverage">
          <div className={styles.panelHeading}>
            <h2 id="texas-catalog-coverage">PostgreSQL admitted bill catalog</h2>
          </div>
          <p className={styles.note}>
            {coverage.admitted.toLocaleString('en-US')} of {coverage.filed.toLocaleString('en-US')} official filed House and Senate bills admitted to PostgreSQL. Full 86R–89R &amp; 90R prefile search is wired directly via Stage 2.
          </p>
        </section>
      )}

      {isLegislatorView && dirFilters && seatDirectory && (
        <>
          <section className={styles.panel} aria-labelledby="texas-legislator-search">
            <div className={styles.panelHeading}>
              <h2 id="texas-legislator-search">90th Texas Legislature — 181-seat unified directory ({seatDirectory.total})</h2>
            </div>
            <form className={catalogStyles.form} action={baseDirRoute} method="get">
              <label>
                Name, seat, district or LRL ID
                <input name="q" type="search" maxLength={120} defaultValue={dirFilters.q} placeholder="e.g. Craddick, TX-H-001, 109" />
              </label>
              <label>
                Chamber
                <select name="chamber" defaultValue={dirFilters.chamber}>
                  <option value="">Both chambers (181)</option>
                  <option value="senate">Senate (31)</option>
                  <option value="house">House (150)</option>
                </select>
              </label>
              <label>
                Party
                <select name="party" defaultValue={dirFilters.party}>
                  <option value="">All parties</option>
                  <option value="R">Republican (R)</option>
                  <option value="D">Democratic (D)</option>
                </select>
              </label>
              <label>
                90R Status
                <select name="status" defaultValue={statusFilter}>
                  <option value="">All seats</option>
                  <option value="returning">Returning / prior legislator</option>
                  <option value="freshman">Incoming freshman</option>
                  <option value="vacant">Vacant hold</option>
                </select>
              </label>
              <button type="submit">Filter</button>
            </form>
            <p className={styles.note}>
              Showing {seatDirectory.rows.length} of {seatDirectory.total} seats. Click any seat to open its full Stage 2 unified evidence dossier (TEC finance, TEC lobbying, scorecards, committees, votes, prefiles, and websites).
            </p>
            <table>
              <thead>
                <tr>
                  <th>Seat &amp; Member</th>
                  <th>Party · Status</th>
                  <th>TEC Raised (21–26)</th>
                  <th>Lobby / Scorecards</th>
                  <th>90R Prefiles / Gambling Votes</th>
                  <th>Stage 2 Records</th>
                </tr>
              </thead>
              <tbody>
                {seatDirectory.rows.map((row) => (
                  <tr key={row.seatId}>
                    <td>
                      <Link prefetch={false} href={`${routes.legislators}/${row.urlSlug}`}>
                        <strong>{row.name}</strong>
                      </Link>
                      <small>
                        {' '}
                        · {row.chamber === 'senate' ? `SD-${row.district}` : `HD-${row.district}`} ({row.seatId})
                        {row.lrlMemberId ? ` · tx-lrl:${row.lrlMemberId}` : ''}
                      </small>
                    </td>
                    <td>
                      {row.party ?? '—'} · {row.status.replaceAll('_', ' ')}
                      {row.flippedParty ? ' (flip)' : ''}
                    </td>
                    <td>
                      {row.vacant ? '—' : usd(row.tecRaised2021To2026)}
                      {row.tecGamblingRaised > 0 ? <small> ({usd(row.tecGamblingRaised)} gaming)</small> : null}
                    </td>
                    <td>
                      {row.tecLobbyItems} lobby · {row.scorecardCount} scorecards
                    </td>
                    <td>
                      {row.prefiles90RCount} prefiles · {row.gamblingVoteCount} gambling votes
                    </td>
                    <td>
                      <strong>{row.verifiedEvidenceCount}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {seatDirectory.pages > 1 && (
              <nav aria-label="Texas 90R seat pages" className={catalogStyles.controls}>
                {seatDirectory.page > 1 && (
                  <Link prefetch={false} href={seatDirPageHref(seatDirectory.page - 1)}>
                    ← Previous
                  </Link>
                )}
                <span>
                  Page {seatDirectory.page} of {seatDirectory.pages}
                </span>
                {seatDirectory.page < seatDirectory.pages && (
                  <Link prefetch={false} href={seatDirPageHref(seatDirectory.page + 1)}>
                    Next →
                  </Link>
                )}
              </nav>
            )}
          </section>

          {directory && directory.total > 0 && (
            <section className={styles.panel} aria-labelledby="texas-db-legislators">
              <div className={styles.panelHeading}>
                <h2 id="texas-db-legislators">Canonical PostgreSQL `us-tx` memberships ({directory.total})</h2>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Legislator</th>
                    <th>Session</th>
                    <th>Chamber · District</th>
                    <th>Party</th>
                    <th>DB Votes / Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  {directory.rows.map((m) => (
                    <tr key={m.membership_id}>
                      <td>
                        <Link prefetch={false} href={`${routes.legislators}/${m.legislator_id}`}>
                          <strong>{m.name}</strong>
                        </Link>
                        <small> · {m.external_key}</small>
                      </td>
                      <td>{m.session_slug.toUpperCase()}</td>
                      <td>
                        {m.chamber_name} · District {m.district}
                      </td>
                      <td>{m.party}</td>
                      <td>
                        {m.recorded_votes} votes · {m.evidence_items} evidence ({m.finance_items} TEC)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {directory.pages > 1 && (
                <nav aria-label="Texas DB legislator pages" className={catalogStyles.controls}>
                  {directory.filters.page > 1 && (
                    <Link prefetch={false} href={texasDirectoryHref(baseDirRoute, directory.filters, directory.filters.page - 1)}>
                      ← Previous
                    </Link>
                  )}
                  <span>
                    Page {directory.filters.page} of {directory.pages}
                  </span>
                  {directory.filters.page < directory.pages && (
                    <Link prefetch={false} href={texasDirectoryHref(baseDirRoute, directory.filters, directory.filters.page + 1)}>
                      Next →
                    </Link>
                  )}
                </nav>
              )}
            </section>
          )}
        </>
      )}

      {gamblingCorpus && (
        <>
          <section className={styles.panel} aria-labelledby="texas-gambling-prefiles">
            <div className={styles.panelHeading}>
              <h2 id="texas-gambling-prefiles">90R Texas gambling prefiles ({gamblingCorpus.prefiles90R.length})</h2>
            </div>
            <p className={styles.note}>
              {gamblingCorpus.floorRolls87Rto89R.length} verified 87R–89R gambling floor rolls · {gamblingCorpus.analysesAndFiscalNotes.length} official bill analyses &amp; fiscal notes · {gamblingCorpus.witnessHearings.length} committee witness lists ({gamblingCorpus.totalWitnessEntries} testimony and registration entries) · {usd(gamblingCorpus.tecGamblingContribs2021To2026)} TEC gambling-industry contributions (non-inferential context).
            </p>
            <table>
              <thead>
                <tr>
                  <th>Measure</th>
                  <th>Filed</th>
                  <th>Authors</th>
                  <th>Topics</th>
                  <th>Caption</th>
                </tr>
              </thead>
              <tbody>
                {gamblingCorpus.prefiles90R.map((p) => (
                  <tr key={p.billIdentifier}>
                    <td>
                      {safeSource(p.sourceUrl) ? (
                        <a href={safeSource(p.sourceUrl)} target="_blank" rel="noreferrer">
                          <strong>{p.displayIdentifier}</strong> ↗
                        </a>
                      ) : (
                        <strong>{p.displayIdentifier}</strong>
                      )}
                    </td>
                    <td>{p.filedDate ?? '—'}</td>
                    <td>{p.authors.join(', ') || '—'}</td>
                    <td>{p.gamblingTopics.join(', ').replaceAll('_', ' ')}</td>
                    <td>{p.caption}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className={styles.panel} aria-labelledby="texas-gambling-history">
            <div className={styles.panelHeading}>
              <h2 id="texas-gambling-history">Verified 87R–89R Texas gambling floor roll calls ({gamblingCorpus.floorRolls87Rto89R.length})</h2>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Session · Measure</th>
                  <th>Tally</th>
                  <th>Motion</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {gamblingCorpus.floorRolls87Rto89R.slice(0, 30).map((e) => (
                  <tr key={e.eventKey}>
                    <td>{e.occurredOn}</td>
                    <td>
                      <strong>{e.billIdentifier}</strong> · {e.session} ({e.chamber})
                    </td>
                    <td>
                      {e.printedYeas}–{e.printedNays}
                    </td>
                    <td>{e.motionText.slice(0, 140)}</td>
                    <td>
                      {safeSource(e.sourceUrl) ? (
                        <a href={safeSource(e.sourceUrl)} target="_blank" rel="noreferrer">
                          Journal ↗
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className={styles.panel} aria-labelledby="texas-gambling-witnesses">
            <div className={styles.panelHeading}>
              <h2 id="texas-gambling-witnesses">
                Gambling hearing witness lists ({gamblingCorpus.witnessHearings.length}) &amp; TEC gambling context
              </h2>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Session · Bill</th>
                  <th>Committee</th>
                  <th>For / Against / On</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {gamblingCorpus.witnessHearings.map((h) => (
                  <tr key={h.key}>
                    <td>
                      <strong>{h.billIdentifier}</strong> · {h.session}
                    </td>
                    <td>{h.committee}</td>
                    <td>
                      {h.counts.FOR} For · {h.counts.AGAINST} Against · {h.counts.ON} On
                      <details>
                        <summary>{h.totalWitnesses} entries · {h.counts.registeredNotTestifying} registered without testifying</summary>
                        <ul>
                          {h.witnesses.map((w, i) => (
                            <li key={i}>
                              {w.position} · {w.entry} ({w.mode === 'registered_not_testifying' ? 'registered only' : w.mode === 'written_testimony' ? 'written testimony' : 'testified'})
                            </li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td>
                      {safeSource(h.sourceUrl) ? (
                        <a href={safeSource(h.sourceUrl)} target="_blank" rel="noreferrer">
                          Witness list ↗
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {gamblingCorpus.topGamblingRecipients.length > 0 && (
              <>
                <h3>Top 90R TEC gambling-industry contribution recipients (non-inferential context)</h3>
                <table>
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Seat</th>
                      <th>Party</th>
                      <th>Gambling-industry total (2021–26)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gamblingCorpus.topGamblingRecipients.slice(0, 15).map((r) => (
                      <tr key={r.seatId}>
                        <td>
                          <Link prefetch={false} href={`${routes.legislators}/${r.urlSlug}`}>
                            <strong>{r.name}</strong>
                          </Link>
                        </td>
                        <td>{r.seatId}</td>
                        <td>{r.party ?? '—'}</td>
                        <td>{usd(r.tecGamblingRaised)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>
        </>
      )}

      {forecastReadiness && (
        <>
          <section className={styles.panel} aria-labelledby="texas-stage3-rules">
            <div className={styles.panelHeading}>
              <h2 id="texas-stage3-rules">Texas constitutional &amp; chamber voting rules</h2>
            </div>
            <p className={styles.note}>
              Chronological backtest protocol: train {forecastReadiness.trainSessions.join(' + ')} → untouched holdout {forecastReadiness.holdoutSession}. Texas Stage 3 forecasting remains strictly held until unlocked.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Chamber</th>
                  <th>Baseline Yeas</th>
                  <th>2/3 Quorum</th>
                  <th>Authority</th>
                </tr>
              </thead>
              <tbody>
                {forecastReadiness.rules.map((r) => (
                  <tr key={r.label}>
                    <td>
                      <strong>{r.label}</strong>
                    </td>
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
            <div className={styles.panelHeading}>
              <h2 id="texas-stage3-gates">Stage 3 model readiness gates (HELD)</h2>
            </div>
            <p className={styles.note}>
              Introduction model: <strong>HELD</strong> · Floor member model: <strong>HELD</strong>
            </p>
            <ul>
              {forecastReadiness.readiness.blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </section>
        </>
      )}

      {key === 'billComparison' && stage1Bills && (
        <section className={styles.panel} aria-labelledby="texas-stage1-bill-search">
          <div className={styles.panelHeading}>
            <h2 id="texas-stage1-bill-search">
              Search Texas bills ({stage2.prefiles90RTotal.toLocaleString('en-US')} 90R prefiles + {stage2.indexedBills86Rto89R.toLocaleString('en-US')} indexed 86R–89R bills)
            </h2>
          </div>
          <form className={catalogStyles.form} action={routes.billComparison} method="get">
            <label>
              Bill number, author or caption
              <input name="q" type="search" maxLength={160} defaultValue={scalar(query.q)} placeholder="HB 1, HJR 102, casino, Craddick…" />
            </label>
            <label>
              Session
              <select name="session" defaultValue={scalar(query.session)}>
                <option value="">All sessions (90R + 86R–89R + specials)</option>
                <option value="90R">2027 · 90R Prefiles</option>
                <option value="89R">2025 · 89R</option>
                <option value="88R">2023 · 88R</option>
                <option value="87R">2021 · 87R</option>
                <option value="86R">2019 · 86R</option>
              </select>
            </label>
            <label>
              Chamber
              <select name="chamber" defaultValue={scalar(query.chamber)}>
                <option value="">Both chambers</option>
                <option value="house">House</option>
                <option value="senate">Senate</option>
              </select>
            </label>
            <label>
              Topic
              <select name="gambling" defaultValue={scalar(query.gambling)}>
                <option value="">All topics</option>
                <option value="1">Gambling-related only</option>
              </select>
            </label>
            <button type="submit">Find bills</button>
          </form>
          <p className={styles.note}>
            {stage1Bills.total.toLocaleString('en-US')} verified Texas bills matching these filters (page {stage1Bills.page} of {stage1Bills.pages}).
          </p>
          <div className={catalogStyles.results} aria-label="Texas Stage 2 bill search results">
            {stage1Bills.rows.map((b) => (
              <article className={catalogStyles.versionRow} key={`${b.session}:${b.billIdentifier}`}>
                <div>
                  <strong>
                    <Link prefetch={false} href={texasBillHref(b.session, b.billIdentifier)}>
                      {b.billIdentifier} · {b.session}
                    </Link> ({b.chamber})
                  </strong>
                  <span>{b.caption}</span>
                  <details>
                    <summary>Authors and sponsors</summary>
                    <ul>
                      {texasBillRoles(b.billIdentifier, b.session).map((r, i) => (
                        <li key={i}>
                          <Link href={`${routes.legislators}/${r.seatId ?? 'tx-lrl:' + r.lrlId}?family=authorship&q=${r.billIdentifier}`}>
                            {r.printedName}
                          </Link> · {r.role.replace('_', ' ')}
                        </li>
                      ))}
                    </ul>
                  </details>
                  <small>
                    {b.disposition ? `Disposition: ${b.disposition.replaceAll('_', ' ')} · ` : ''}
                    {b.lastAction || 'Last action recorded on TLO'}
                  </small>
                </div>
                {safeSource(b.sourceUrl) && (
                  <a href={safeSource(b.sourceUrl)} target="_blank" rel="noreferrer">
                    Official TLO ↗
                  </a>
                )}
              </article>
            ))}
          </div>
          {stage1Bills.pages > 1 && (
            <nav aria-label="Texas Stage 2 bill pages" className={catalogStyles.controls}>
              {stage1Bills.page > 1 && (
                <Link
                  prefetch={false}
                  href={(() => {
                    const sp = new URLSearchParams();
                    if (scalar(query.q)) sp.set('q', scalar(query.q));
                    if (scalar(query.session)) sp.set('session', scalar(query.session));
                    if (scalar(query.chamber)) sp.set('chamber', scalar(query.chamber));
                    if (scalar(query.gambling) === '1') sp.set('gambling', '1');
                    if (stage1Bills.page - 1 > 1) sp.set('page', String(stage1Bills.page - 1));
                    const qs = sp.toString();
                    return qs ? `${routes.billComparison}?${qs}` : routes.billComparison;
                  })()}
                >
                  ← Previous
                </Link>
              )}
              <span>
                Page {stage1Bills.page} of {stage1Bills.pages}
              </span>
              {stage1Bills.page < stage1Bills.pages && (
                <Link
                  prefetch={false}
                  href={(() => {
                    const sp = new URLSearchParams();
                    if (scalar(query.q)) sp.set('q', scalar(query.q));
                    if (scalar(query.session)) sp.set('session', scalar(query.session));
                    if (scalar(query.chamber)) sp.set('chamber', scalar(query.chamber));
                    if (scalar(query.gambling) === '1') sp.set('gambling', '1');
                    sp.set('page', String(stage1Bills.page + 1));
                    return `${routes.billComparison}?${sp.toString()}`;
                  })()}
                >
                  Next →
                </Link>
              )}
            </nav>
          )}
          {catalog && catalog.total > 0 && (
            <p className={styles.note}>
              PostgreSQL admitted catalog also matched {catalog.total.toLocaleString('en-US')} rows.{' '}
              {catalog.pages > 1 && (
                <Link prefetch={false} href={texasCatalogHref(catalog.filters, Math.min(catalog.pages, catalog.filters.page + 1))}>
                  Next catalog page →
                </Link>
              )}
            </p>
          )}
        </section>
      )}

      {key === 'home' ? (
        <div className={styles.layout}>
          <section className={styles.panel} aria-labelledby="texas-chambers-heading">
            <div className={styles.panelHeading}>
              <h2 id="texas-chambers-heading">Chambers (90R)</h2>
              <Link prefetch={false} href={routes.legislators}>
                181-seat directory →
              </Link>
            </div>
            <p className={styles.note}>
              {stage2.filledSeats90R} filled seats + {stage2.vacantSeats90R} vacant Senate holds (`TX-S-14`, `TX-S-16`).
            </p>
            <div className={styles.chambers}>
              <article className={styles.chamber}>
                <div className={styles.chamberTitle}>
                  <span>House</span>
                  <strong>{TEXAS_CHAMBER_SEATS.house}</strong>
                </div>
              </article>
              <article className={styles.chamber}>
                <div className={styles.chamberTitle}>
                  <span>Senate</span>
                  <strong>{TEXAS_CHAMBER_SEATS.senate}</strong>
                </div>
              </article>
            </div>
          </section>
          {homeSections.map((item) => (
            <section className={styles.panel} key={item} aria-labelledby={'texas-' + item}>
              <div className={styles.panelHeading}>
                <h2 id={'texas-' + item}>{sections[item].title}</h2>
                <Link prefetch={false} href={routes[item]}>
                  Open →
                </Link>
              </div>
              <p className={styles.note}>{sections[item].description}</p>
            </section>
          ))}
        </div>
      ) : (
        <section className={styles.panel}>
          {key === 'legislators' && (
            <p className={styles.note}>
              <Link prefetch={false} href={routes.preseason}>
                2027 legislator profiles →
              </Link>{' '}
              ·{' '}
              <Link prefetch={false} href={`${routes.legislators}/compare`}>
                Compare two Texas legislators →
              </Link>
            </p>
          )}
          <Link prefetch={false} href={routes.home} className={styles.secondaryButton}>
            Texas dashboard
          </Link>
        </section>
      )}
    </main>
  );
}

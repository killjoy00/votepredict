import Link from 'next/link';
import { requireOwner } from '@/lib/auth/guard';
import { TEXAS_DASHBOARD_ROUTES as routes } from '@/dashboard/navigation';
import {
  compareTexasLegislators,
  readTexas90RSeatDirectory,
  texasSeatUrlSlug,
} from '@/sources/texas/unified-evidence';
import { safeSource } from '@/bills/compare-selection';
import catalogStyles from '../../../bills/compare/compare.module.css';
import styles from '../../../command-center.module.css';

export const dynamic = 'force-dynamic';

function scalar(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v : '';
}

function pct(value: number | null): string {
  return value === null ? '—' : `${(value * 100).toFixed(1)}%`;
}

function usd(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return '$' + Math.round(value).toLocaleString('en-US');
}

export default async function TexasLegislatorComparePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const query = await searchParams;
  const allSeats = readTexas90RSeatDirectory({}, 181).rows.filter((r) => !r.vacant);
  const leftId = scalar(query.a) || 'house-82';
  const rightId = scalar(query.b) || 'house-137';
  const session = scalar(query.session);

  const comparison = compareTexasLegislators(leftId, rightId, { session });

  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Texas Legislature · Stage 2 Roll-Call Comparison</p>
          <h1>Compare two Texas legislators</h1>
          <p>Compare shared 87R–89R regular and 9-special-session floor votes, gambling alignment, TEC finance, and scorecards.</p>
        </div>
        <div className={styles.sessionStatus}>
          <span>Scope</span>
          <strong>us-tx only</strong>
          <small>Read-only historical comparison</small>
          <Link prefetch={false} href={routes.legislators}>
            ← Texas legislators
          </Link>
        </div>
      </header>

      <section className={styles.panel} aria-labelledby="tx-compare-select">
        <div className={styles.panelHeading}>
          <h2 id="tx-compare-select">Select legislators</h2>
        </div>
        <form className={catalogStyles.form} action={`${routes.legislators}/compare`} method="get">
          <label>
            Legislator A
            <select name="a" defaultValue={leftId}>
              {allSeats.map((s) => (
                <option key={s.seatId} value={s.urlSlug}>
                  {s.name} ({s.party ?? '—'} · {s.chamber === 'senate' ? `SD-${s.district}` : `HD-${s.district}`})
                </option>
              ))}
            </select>
          </label>
          <label>
            Legislator B
            <select name="b" defaultValue={rightId}>
              {allSeats.map((s) => (
                <option key={s.seatId} value={s.urlSlug}>
                  {s.name} ({s.party ?? '—'} · {s.chamber === 'senate' ? `SD-${s.district}` : `HD-${s.district}`})
                </option>
              ))}
            </select>
          </label>
          <label>
            Session
            <select name="session" defaultValue={session}>
              <option value="">All 87R–89R + special sessions</option>
              <option value="89R">89R (2025)</option>
              <option value="88R">88R (2023)</option>
              <option value="87R">87R (2021)</option>
              <option value="892">89th 2nd Called (892)</option>
            </select>
          </label>
          <button type="submit">Compare</button>
        </form>
      </section>

      {comparison ? (
        <>
          <section className={styles.panel} aria-labelledby="tx-compare-summary">
            <div className={styles.panelHeading}>
              <h2 id="tx-compare-summary">
                {comparison.left.target.name} vs {comparison.right.target.name}
              </h2>
            </div>
            <dl className={styles.readiness}>
              <div>
                <dt>Shared binary floor rolls</dt>
                <dd>{comparison.sharedBinaryRolls.toLocaleString('en-US')}</dd>
              </div>
              <div>
                <dt>Overall agreement rate</dt>
                <dd>
                  {pct(comparison.agreementRate)} ({comparison.agreements.toLocaleString('en-US')} agree ·{' '}
                  {comparison.disagreements.toLocaleString('en-US')} disagree)
                </dd>
              </div>
              <div>
                <dt>Gambling roll agreement</dt>
                <dd>
                  {pct(comparison.gamblingAgreementRate)} ({comparison.gamblingAgreements} / {comparison.sharedGamblingBinaryRolls} shared gambling rolls)
                </dd>
              </div>
            </dl>

            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>
                    <Link
                      prefetch={false}
                      href={`${routes.legislators}/${comparison.left.target.seatId ? texasSeatUrlSlug(comparison.left.target.seatId) : leftId}`}
                    >
                      {comparison.left.target.name}
                    </Link>
                  </th>
                  <th>
                    <Link
                      prefetch={false}
                      href={`${routes.legislators}/${comparison.right.target.seatId ? texasSeatUrlSlug(comparison.right.target.seatId) : rightId}`}
                    >
                      {comparison.right.target.name}
                    </Link>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Party · Seat</td>
                  <td>
                    {comparison.left.target.party ?? '—'} · {comparison.left.target.seatId ?? '—'}
                  </td>
                  <td>
                    {comparison.right.target.party ?? '—'} · {comparison.right.target.seatId ?? '—'}
                  </td>
                </tr>
                <tr>
                  <td>TEC Raised (2021–26)</td>
                  <td>{usd(comparison.left.tecFinance?.totals2021To2026.raised)}</td>
                  <td>{usd(comparison.right.tecFinance?.totals2021To2026.raised)}</td>
                </tr>
                <tr>
                  <td>TEC Gambling Donors</td>
                  <td>{usd(comparison.left.tecFinance?.totals2021To2026.gamblingIndustryContribAmount)}</td>
                  <td>{usd(comparison.right.tecFinance?.totals2021To2026.gamblingIndustryContribAmount)}</td>
                </tr>
                <tr>
                  <td>TEC Lobby Items / Scorecards</td>
                  <td>
                    {comparison.left.tecLobbying?.totalLobbyRecipientItems ?? 0} lobby · {comparison.left.scorecards.length} scorecards
                  </td>
                  <td>
                    {comparison.right.tecLobbying?.totalLobbyRecipientItems ?? 0} lobby · {comparison.right.scorecards.length} scorecards
                  </td>
                </tr>
                <tr>
                  <td>Total Stage 2 Evidence Records</td>
                  <td>{comparison.left.summary.total.toLocaleString('en-US')}</td>
                  <td>{comparison.right.summary.total.toLocaleString('en-US')}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className={styles.panel} aria-labelledby="tx-compare-disagreements">
            <div className={styles.panelHeading}>
              <h2 id="tx-compare-disagreements">Recent roll-call disagreements ({comparison.recentDisagreements.length} shown)</h2>
            </div>
            {comparison.recentDisagreements.length > 0 ? (
              <table>
                <thead>
                  <tr>
                    <th>Date · Session</th>
                    <th>Bill</th>
                    <th>{comparison.left.target.name}</th>
                    <th>{comparison.right.target.name}</th>
                    <th>Tally</th>
                    <th>Journal</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.recentDisagreements.map((d) => (
                    <tr key={d.eventKey}>
                      <td>
                        {d.occurredOn} · <strong>{d.session}</strong>
                      </td>
                      <td>
                        <strong>{d.billIdentifier ?? '—'}</strong>
                        {d.gamblingRelated ? ' · gambling' : ''}
                      </td>
                      <td>{d.leftChoice.toUpperCase()}</td>
                      <td>{d.rightChoice.toUpperCase()}</td>
                      <td>{d.tally}</td>
                      <td>
                        {safeSource(d.sourceUrl) ? (
                          <a href={safeSource(d.sourceUrl)} target="_blank" rel="noreferrer">
                            Source ↗
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className={styles.empty}>No shared binary roll-call disagreements in the selected sessions.</p>
            )}
          </section>
        </>
      ) : (
        <section className={styles.panel}>
          <p className={styles.empty}>Select two valid Texas legislators to compare.</p>
        </section>
      )}
    </main>
  );
}

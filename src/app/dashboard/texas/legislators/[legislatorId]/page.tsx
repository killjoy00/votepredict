import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { TEXAS_DASHBOARD_ROUTES as routes, texasBillHref } from '@/dashboard/navigation';
import { loadTexasLegislatorProfile } from '@/sources/texas/legislators';
import {
  filterUnifiedTexasEvidence,
  loadTexasUnifiedMemberEvidence,
  UNIFIED_TX_EVIDENCE_FAMILIES,
} from '@/sources/texas/unified-evidence';
import { loadTexasPacReceipts } from '@/sources/texas/stored-research';
import { safeSource } from '@/bills/compare-selection';
import catalogStyles from '../../../bills/compare/compare.module.css';
import styles from '../../../command-center.module.css';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PageProps = {
  params: Promise<{ legislatorId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function scalar(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v : '';
}

function usd(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return '$' + Math.round(value).toLocaleString('en-US');
}

/**
 * State-scoped us-tx Stage 2 legislator dossier.
 * Supports both canonical `us-tx` UUIDs and verified Stage 2 seat/LRL identifiers
 * (`house-82`, `senate-1`, `TX-H-082`, `tx-lrl:109`). Never resolves Minnesota IDs.
 */
export default async function TexasLegislatorProfilePage({ params, searchParams }: PageProps) {
  await requireOwner();
  const { legislatorId } = await params;
  const decoded = decodeURIComponent(legislatorId).trim();

  // Fail closed on Minnesota keys
  if (/^lrl:/i.test(decoded)) notFound();

  const resolvedProfile = UUID_RE.test(decoded)
    ? await loadTexasLegislatorProfile(decoded).catch(() => undefined)
    : undefined;
  if (UUID_RE.test(decoded) && !resolvedProfile) notFound();

  const query = await searchParams;
  const asOf = scalar(query.asOf).trim() || undefined;
  const unifiedIdentifier = resolvedProfile?.externalKey ?? decoded;
  // Ungated current profile panels must never fill an empty historical view.
  const dbProfile = asOf ? undefined : resolvedProfile;
  const includeDerived = scalar(query.derived) === '1';
  const showPacs = scalar(query.pacs) === '1';
  const dossier = await loadTexasUnifiedMemberEvidence(pool, {
    identifier: unifiedIdentifier, asOf, includeDerivedUnanimous: includeDerived,
  });
  if (!dbProfile && !dossier) notFound();
  const pacs = showPacs && dossier?.target.lrlId ? await loadTexasPacReceipts(pool, dossier.target.lrlId, asOf) : [];

  const filterFamily = scalar(query.family);
  const filterGamblingOnly = scalar(query.gambling) === '1' || scalar(query.gambling) === 'true';
  const filterQ = scalar(query.q);
  const filterPage = /^\d{1,4}$/.test(scalar(query.page)) ? Math.max(1, Number(scalar(query.page))) : 1;

  const filteredEvidence = dossier
    ? filterUnifiedTexasEvidence(dossier.records, {
        family: filterFamily,
        gamblingOnly: filterGamblingOnly,
        query: filterQ,
        page: filterPage,
        pageSize: 20,
      })
    : null;

  const displayName = dbProfile?.name ?? dossier!.target.name;
  const externalKey =
    dbProfile?.externalKey ??
    (dossier?.target.lrlId ? `tx-lrl:${dossier.target.lrlId}` : dossier?.target.seatId ?? decoded);
  const chamberLabel =
    dossier?.target.chamber === 'senate'
      ? 'Texas Senate'
      : dossier?.target.chamber === 'house'
        ? 'Texas House'
        : dbProfile?.memberships[0]?.chamberName ?? 'Texas Legislature';
  const districtLabel =
    dossier?.target.district !== null && dossier?.target.district !== undefined
      ? `District ${dossier.target.district}`
      : dbProfile?.memberships[0]?.district
        ? `District ${dbProfile.memberships[0].district}`
        : '';
  const partyLabel = dossier?.target.party ?? dbProfile?.memberships[0]?.party ?? '—';
  const statusLabel = dossier?.target.status90R ? dossier.target.status90R.replaceAll('_', ' ') : null;
  const baseHref = `${routes.legislators}/${encodeURIComponent(decoded)}`;

  const ledgerHref = (page: number) => {
    const p = new URLSearchParams();
    if (asOf) p.set('asOf', asOf);
    if (includeDerived) p.set('derived', '1');
    if (showPacs) p.set('pacs', '1');
    if (filteredEvidence?.family && filteredEvidence.family !== 'all') p.set('family', filteredEvidence.family);
    if (filteredEvidence?.gamblingOnly) p.set('gambling', '1');
    if (filteredEvidence?.query) p.set('q', filteredEvidence.query);
    if (page > 1) p.set('page', String(page));
    const qs = p.toString();
    return qs ? `${baseHref}?${qs}#tx-unified-ledger` : `${baseHref}#tx-unified-ledger`;
  };

  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>
            Texas Legislature · {externalKey}
            {dossier?.target.seatId ? ` · ${dossier.target.seatId}` : ''}
          </p>
          <h1>{displayName}</h1>
          <p>
            {chamberLabel}
            {districtLabel ? ` · ${districtLabel}` : ''} · Party: {partyLabel}
            {statusLabel ? ` · 90R: ${statusLabel}` : ''}
          </p>
        </div>
        <div className={styles.sessionStatus}>
          <span>Stage 2 verified evidence</span>
          <strong>{(dossier?.summary.total ?? 0).toLocaleString('en-US')}</strong>
          <small>
            TEC 2021–26: {usd(dossier?.tecFinance?.totals2021To2026.raised)} · Lobby:{' '}
            {dossier?.tecLobbying?.totalLobbyRecipientItems ?? 0} items
          </small>
          <small>Stage 3 forecasting disabled (research only)</small>
          <div>
            <Link prefetch={false} href={`${baseHref}/votes`}>
              Floor votes →
            </Link>{' '}
            ·{' '}
            <Link prefetch={false} href={`${baseHref}/committee-votes`}>
              Committee votes →
            </Link>{' '}
            ·{' '}
            <Link prefetch={false} href={`${routes.legislators}/compare?a=${encodeURIComponent(decoded)}`}>
              Compare →
            </Link>
          </div>
          <Link prefetch={false} href={routes.legislators}>
            ← Texas legislators
          </Link>
        </div>
      </header>

      <div className={styles.layout}>
        {dossier?.target.seat && (
          <section className={styles.panel} aria-labelledby="tx-seat-context">
            <div className={styles.panelHeading}>
              <h2 id="tx-seat-context">90R seat &amp; district context</h2>
            </div>
            <dl className={styles.readiness}>
              <div>
                <dt>Seat / status</dt>
                <dd>
                  {dossier.target.seat.seatId} · {dossier.target.seat.status.replaceAll('_', ' ')}
                  {dossier.target.seat.flippedParty ? ' (party flip vs 89R)' : ''}
                </dd>
              </div>
              {dossier.provisionalIdentity && (
                <div>
                  <dt>Incoming member identity</dt>
                  <dd>
                    {dossier.provisionalIdentity.status === 'provisional' ? (
                      <a href={dossier.provisionalIdentity.sourceUrl} target="_blank" rel="noreferrer">
                        Provisional LRL match {dossier.provisionalIdentity.lrlId}
                      </a>
                    ) : `Unresolved LRL profiles ${dossier.provisionalIdentity.candidateLrlIds.join(' and ')}`}
                    {' · '}Sworn service unconfirmed
                  </dd>
                </div>
              )}
              {dossier.target.seat.districtPartisanship && (
                <div>
                  <dt>TLC district partisanship</dt>
                  <dd>
                    {dossier.target.seat.districtPartisanship.partisanBand?.replaceAll('_', ' ') ?? '—'} · 2024 Pres R−D:{' '}
                    {typeof dossier.target.seat.districtPartisanship.pres2024RepMinusDemPct === 'number'
                      ? `${dossier.target.seat.districtPartisanship.pres2024RepMinusDemPct > 0 ? '+' : ''}${dossier.target.seat.districtPartisanship.pres2024RepMinusDemPct.toFixed(1)}`
                      : '—'}
                  </dd>
                </div>
              )}
              {dossier.target.seat.election2026 && !dossier.target.vacant && (
                <div>
                  <dt>2026 general election</dt>
                  <dd>
                    {dossier.target.seat.election2026.uncontested
                      ? 'Uncontested'
                      : dossier.target.seat.election2026.upIn2026 === false
                        ? 'Holdover Senate seat (not on 2026 ballot)'
                        : `${dossier.target.seat.election2026.winnerPct?.toFixed(1) ?? '—'}% (${dossier.target.seat.election2026.winnerVotes?.toLocaleString('en-US') ?? '—'} votes)${
                            dossier.target.seat.election2026.runnerUpName
                              ? ` vs ${dossier.target.seat.election2026.runnerUpName} (+${dossier.target.seat.election2026.marginPct?.toFixed(1) ?? '—'} pts)`
                              : ''
                          }`}
                  </dd>
                </div>
              )}
              {dossier.target.crosswalk && (
                <div>
                  <dt>Sessions served (LRL)</dt>
                  <dd>
                    {dossier.target.crosswalk.sessionsServed.join(', ') || '—'}
                    {dossier.target.crosswalk.lrlProfileUrl && safeSource(dossier.target.crosswalk.lrlProfileUrl) ? (
                      <>
                        {' '}
                        ·{' '}
                        <a href={safeSource(dossier.target.crosswalk.lrlProfileUrl)} target="_blank" rel="noreferrer">
                          Official LRL ↗
                        </a>
                      </>
                    ) : null}
                  </dd>
                </div>
              )}
            </dl>
          </section>
        )}

        <section className={styles.panel} aria-labelledby="tx-finance">
          <div className={styles.panelHeading}>
            <h2 id="tx-finance">TEC campaign finance (2021–2026)</h2>
          </div>
          {dossier?.tecFinance ? (
            <>
              <p className={styles.note}>
                Official Texas Ethics Commission bulk filings ({dossier.tecFinance.tecFilers.map((f) => `${f.filerTypeCd} #${f.filerIdent}`).join(', ')}). Financial context never implies a vote position.
              </p>
              <dl className={styles.readiness}>
                <div>
                  <dt>Total raised (2021–26)</dt>
                  <dd>{usd(dossier.tecFinance.totals2021To2026.raised)}</dd>
                </div>
                <div>
                  <dt>Total spent (2021–26)</dt>
                  <dd>{usd(dossier.tecFinance.totals2021To2026.spent)}</dd>
                </div>
                <div>
                  <dt>Latest cash on hand</dt>
                  <dd>
                    {usd(dossier.tecFinance.totals2021To2026.latestCashOnHand)}
                    {dossier.tecFinance.totals2021To2026.latestPeriodEnd
                      ? ` (through ${dossier.tecFinance.totals2021To2026.latestPeriodEnd})`
                      : ''}
                  </dd>
                </div>
                <div>
                  <dt>Gambling-industry donors</dt>
                  <dd>
                    {usd(dossier.tecFinance.totals2021To2026.gamblingIndustryContribAmount)} (
                    {dossier.tecFinance.totals2021To2026.gamblingIndustryContribCount} receipts)
                  </dd>
                </div>
              </dl>
              {dossier.tecFinance.topDonors.length > 0 && (
                <>
                  <h3>Top itemized contributors</h3>
                  <ul>
                    {dossier.tecFinance.topDonors.slice(0, 6).map((d) => (
                      <li key={d.donor}>
                        <strong>{d.donor}</strong> — {usd(d.amount)} ({d.count} receipt{d.count === 1 ? '' : 's'})
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {dossier.tecFinance.gamblingIndustryDonors.length > 0 && (
                <>
                  <h3>Gambling-industry contributors</h3>
                  <ul>
                    {dossier.tecFinance.gamblingIndustryDonors.slice(0, 6).map((d) => (
                      <li key={d.donor}>
                        <strong>{d.donor}</strong> — {usd(d.amount)} ({d.count} receipt{d.count === 1 ? '' : 's'})
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : dbProfile?.financeEvidence.length ? (
            <ul>
              {dbProfile.financeEvidence.map((item) => (
                <li key={item.id}>
                  <p>{item.claim}</p>
                  {safeSource(item.sourceUrl) ? (
                    <a href={safeSource(item.sourceUrl)} target="_blank" rel="noreferrer">
                      TEC source ↗
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>No TEC campaign finance filings matched for this seat.</p>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="tx-lobbying">
          <div className={styles.panelHeading}>
            <h2 id="tx-lobbying">TEC lobbying disclosures (2021–2026)</h2>
          </div>
          {dossier?.tecLobbying && dossier.tecLobbying.totalLobbyRecipientItems > 0 ? (
            <>
              <p className={styles.note}>
                {dossier.tecLobbying.totalLobbyRecipientItems} recipient-named items (
                {usd(dossier.tecLobbying.totalLobbyRecipientAmount)}) across{' '}
                {Object.keys(dossier.tecLobbying.byYear).sort().join(', ')}.
                {dossier.tecLobbying.gamblingRelatedItems > 0
                  ? ` Gambling-related lobby items: ${dossier.tecLobbying.gamblingRelatedItems} (${usd(dossier.tecLobbying.gamblingRelatedAmount)}).`
                  : ''}
              </p>
              {dossier.tecLobbying.topClients.length > 0 && (
                <ul>
                  {dossier.tecLobbying.topClients.slice(0, 6).map((c) => (
                    <li key={c.client}>
                      <strong>{c.client}</strong> — {c.count} reported item{c.count === 1 ? '' : 's'}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className={styles.empty}>No recipient-named 2021–2026 TEC lobbying disclosures matched.</p>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="tx-scorecards">
          <div className={styles.panelHeading}>
            <h2 id="tx-scorecards">Scorecards &amp; 89R committees</h2>
          </div>
          {dossier && dossier.committees89R.length > 0 && (
            <>
              <h3>89R committee assignments ({dossier.committees89R.length})</h3>
              <ul>
                {dossier.committees89R.map((c) => (
                  <li key={c.committeeCode}>
                    <strong>{c.committeeName}</strong> — {c.role.replaceAll('_', ' ')}
                  </li>
                ))}
              </ul>
            </>
          )}
          {dossier && dossier.scorecards.length > 0 ? (
            <table>
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Organization</th>
                  <th>Metric</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>
                {dossier.scorecards.map((sc) => (
                  <tr key={`${sc.scorecardKey}-${sc.metric}`}>
                    <td>{sc.session}</td>
                    <td>
                      {safeSource(sc.sourceUrl) ? (
                        <a href={safeSource(sc.sourceUrl)} target="_blank" rel="noreferrer">
                          {sc.organization} ↗
                        </a>
                      ) : (
                        sc.organization
                      )}
                    </td>
                    <td>{sc.metric.replaceAll('_', ' ')}</td>
                    <td>
                      <strong>{sc.scoreRaw ?? sc.scoreNumeric ?? '—'}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={styles.empty}>No 87R–89R scorecard ratings matched (typical for incoming 90R freshmen).</p>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="tx-votes">
          <div className={styles.panelHeading}>
            <h2 id="tx-votes">Verified gambling floor &amp; committee votes</h2>
          </div>
          {dossier && dossier.committeeVoteSessions.length > 0 && (
            <>
              <h3>87R–89R House committee minutes ballots</h3>
              <table>
                <thead>
                  <tr>
                    <th>Session</th>
                    <th>Recorded ballots</th>
                    <th>Aye / Nay / Other</th>
                    <th>Committees</th>
                  </tr>
                </thead>
                <tbody>
                  {dossier.committeeVoteSessions.map((cv) => (
                    <tr key={cv.session}>
                      <td>{cv.session}</td>
                      <td>{cv.totalVotes}</td>
                      <td>
                        {cv.ayes} / {cv.nays} / {cv.other}
                      </td>
                      <td>{cv.committees.slice(0, 3).join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {dossier && dossier.gamblingVotes.length > 0 ? (
            <table>
              <caption>Gambling-related floor votes · showing {Math.min(20, dossier.gamblingVotes.length)} of {dossier.gamblingVotes.length}</caption>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Bill</th>
                  <th>Choice</th>
                  <th>Tally</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {dossier.gamblingVotes.slice(0, 20).map((v) => (
                  <tr key={v.eventKey}>
                    <td>{v.occurredOn}</td>
                    <td>
                      <strong>{v.billIdentifier}</strong> · {v.session}
                    </td>
                    <td>
                      <strong>{v.choice.toUpperCase()}</strong>
                    </td>
                    <td>{v.tally}</td>
                    <td>
                      {safeSource(v.sourceUrl) ? (
                        <a href={safeSource(v.sourceUrl)} target="_blank" rel="noreferrer">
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
          ) : dbProfile?.recentVotes.length ? (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Bill</th>
                  <th>Motion</th>
                  <th>Choice</th>
                  <th>Tally</th>
                </tr>
              </thead>
              <tbody>
                {dbProfile.recentVotes.map((v) => (
                  <tr key={v.voteEventId}>
                    <td>{v.occurredOn}</td>
                    <td>
                      {v.billIdentifier ?? '—'} · {v.sessionSlug.toUpperCase()}
                    </td>
                    <td>{v.motionText}</td>
                    <td>
                      <strong>{v.choice.toUpperCase()}</strong>
                    </td>
                    <td>
                      {v.yeaCount}–{v.nayCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={styles.empty}>No prior gambling floor or House committee roll calls recorded for this seat.</p>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="tx-prefiles">
          <div className={styles.panelHeading}>
            <h2 id="tx-prefiles">90R prefiled bills ({dossier?.prefiles90R.length ?? 0})</h2>
          </div>
          {dossier && dossier.prefiles90R.length > 0 ? (
            <ul>
              {dossier.prefiles90R.slice(0, 15).map((b) => (
                <li key={b.billIdentifier}>
                  <strong>{b.displayIdentifier}</strong>
                  {b.filedDate ? ` (${b.filedDate})` : ''} — {b.caption}{' '}
                  {safeSource(b.sourceUrl) ? (
                    <a href={safeSource(b.sourceUrl)} target="_blank" rel="noreferrer">
                      TLO ↗
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>No 90R prefiled bills recorded yet for this member.</p>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="tx-web-media">
          <div className={styles.panelHeading}>
            <h2 id="tx-web-media">Websites, biographies &amp; public profiles</h2>
          </div>
          {dossier?.officialWebsite?.biographyExcerpt && <p>{dossier.officialWebsite.biographyExcerpt}</p>}
          {!dossier?.officialWebsite?.biographyExcerpt && dossier?.mediaProfile?.bioSummary && (
            <p>{dossier.mediaProfile.bioSummary}</p>
          )}
          <ul>
            {dossier?.officialWebsite && safeSource(dossier.officialWebsite.officialPageUrl) && (
              <li>
                <a href={safeSource(dossier.officialWebsite.officialPageUrl)} target="_blank" rel="noreferrer">
                  Official Texas {dossier.officialWebsite.chamber === 'senate' ? 'Senate' : 'House'} page ↗
                </a>
              </li>
            )}
            {(dossier?.mediaProfile?.campaignOrPersonalSites ?? []).map((u) =>
              safeSource(u) ? (
                <li key={u}>
                  <a href={safeSource(u)} target="_blank" rel="noreferrer">
                    Campaign / personal website ({u}) ↗
                  </a>
                </li>
              ) : null,
            )}
            {dossier?.mediaProfile?.atpeQuestionnaireUrl && safeSource(dossier.mediaProfile.atpeQuestionnaireUrl) && (
              <li>
                <a href={safeSource(dossier.mediaProfile.atpeQuestionnaireUrl)} target="_blank" rel="noreferrer">
                  ATPE Teach the Vote 2026 questionnaire ↗
                </a>
              </li>
            )}
            {dossier?.mediaProfile?.ballotpediaUrl && safeSource(dossier.mediaProfile.ballotpediaUrl) && (
              <li>
                <a href={safeSource(dossier.mediaProfile.ballotpediaUrl)} target="_blank" rel="noreferrer">
                  Ballotpedia profile ↗
                </a>
              </li>
            )}
            {dossier?.mediaProfile?.texasTribuneUrl && safeSource(dossier.mediaProfile.texasTribuneUrl) && (
              <li>
                <a href={safeSource(dossier.mediaProfile.texasTribuneUrl)} target="_blank" rel="noreferrer">
                  Texas Tribune directory ↗
                </a>
              </li>
            )}
          </ul>
        </section>

        {filteredEvidence && (
          <section className={styles.panel + ' ' + styles.full} id="tx-unified-ledger" aria-labelledby="tx-ledger-heading">
            <div className={styles.panelHeading}>
              <h2 id="tx-ledger-heading">
                Unified Stage 2 evidence ledger ({filteredEvidence.total.toLocaleString('en-US')} matching records)
              </h2>
            </div>
            <form className={catalogStyles.form} action={`${baseHref}#tx-unified-ledger`} method="get">
              <label>
                Search evidence
                <input name="q" type="search" maxLength={120} defaultValue={filteredEvidence.query} placeholder="Property tax, gambling, HB 1942…" />
              </label>
              <label>
                Available before (UTC)
                <input name="asOf" type="text" defaultValue={asOf} placeholder="YYYY-MM-DD" />
              </label>
              <label>
                Family
                <select name="family" defaultValue={filteredEvidence.family}>
                  <option value="all">All 10 families</option>
                  {UNIFIED_TX_EVIDENCE_FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {f.replaceAll('_', ' ')} ({dossier?.summary.countsByFamily[f] ?? 0})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Topic
                <select name="gambling" defaultValue={filteredEvidence.gamblingOnly ? '1' : ''}>
                  <option value="">All topics</option>
                  <option value="1">Gambling-related only</option>
                </select>
              </label>
              {dossier?.target.chamber === 'senate' ? <label>
                Unanimous votes without printed names
                <select name="derived" defaultValue={includeDerived ? '1' : ''}>
                  <option value="">Leave out</option>
                  <option value="1">Include, labeled as derived</option>
                </select>
              </label> : null}
              <label>
                PAC filings naming this member
                <select name="pacs" defaultValue={showPacs ? '1' : ''}>
                  <option value="">Hide</option>
                  <option value="1">Show below</option>
                </select>
              </label>
              <button type="submit">Filter</button>
            </form>
            {dossier?.stage2Receipts?.source === 'bundle' ? (
              <p className={styles.note}>
                {dossier.stage2Receipts.reason === 'database_unavailable'
                  ? 'The database did not answer. This page shows the reviewed file bundle.'
                  : 'The newest records come from the reviewed file bundle. They are not in the database yet.'}
              </p>
            ) : null}
            {filteredEvidence.rows.length > 0 ? (
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Family</th>
                    <th>Record</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEvidence.rows.map((rec) => (
                    <tr key={rec.key}>
                      <td>{rec.usableAfter ? rec.usableAfter.slice(0, 10) : '—'}</td>
                      <td>{rec.family.replaceAll('_', ' ')}</td>
                      <td>
                        <strong>{rec.label}</strong>
                        {rec.billIdentifier && rec.sessionSlug && /^[HS](?:B|JR|CR|R)\d+$/.test(rec.billIdentifier.replace(/\s/g, '')) ? (
                          <> · <Link prefetch={false} href={texasBillHref(rec.sessionSlug, rec.billIdentifier)}>Bill</Link></>
                        ) : null}
                        {rec.ballotProvenance && rec.ballotProvenance !== 'printed' ? (
                          <p className={styles.note}>Derived from the recorded tally. Not a printed ballot.</p>
                        ) : null}
                        {rec.documentTerms?.length ? <p className={styles.note}>
                          <strong>Terms in this document</strong> · {rec.documentTerms.join(', ')}.
                          {' '}These may refer to other people. They do not establish the member’s position.
                        </p> : null}
                        {rec.excerpt ? <p className={styles.note}>{rec.excerpt}</p> : null}
                      </td>
                      <td>
                        {safeSource(rec.sourceUrl) ? (
                          <a href={safeSource(rec.sourceUrl)} target="_blank" rel="noreferrer">
                            Source ↗
                          </a>
                        ) : rec.family === 'authorship' && rec.billIdentifier && rec.sessionSlug &&
                            rec.sourceUrl?.startsWith('ftp://ftp.legis.state.tx.us/bills/') ? (
                          <>
                            <a href={`https://capitol.texas.gov/BillLookup/History.aspx?Bill=${encodeURIComponent(rec.billIdentifier)}&LegSess=${encodeURIComponent(rec.sessionSlug.toUpperCase())}`}
                              target="_blank" rel="noreferrer">
                              Bill history ↗
                            </a>
                            <details>
                              <summary>Original file</summary>
                              <div style={{ overflowWrap: 'anywhere' }}>
                                <code>{rec.sourceUrl}</code>
                                <br />SHA-256 <code>{rec.sourceSha256}</code>
                              </div>
                            </details>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className={styles.empty}>No Stage 2 records match these filters.</p>
            )}
            {filteredEvidence.pageCount > 1 && (
              <nav aria-label="Texas unified evidence pages" className={catalogStyles.controls}>
                {filteredEvidence.page > 1 && (
                  <Link prefetch={false} href={ledgerHref(filteredEvidence.page - 1)}>
                    ← Previous
                  </Link>
                )}
                <span>
                  Page {filteredEvidence.page} of {filteredEvidence.pageCount}
                </span>
                {filteredEvidence.page < filteredEvidence.pageCount && (
                  <Link prefetch={false} href={ledgerHref(filteredEvidence.page + 1)}>
                    Next →
                  </Link>
                )}
              </nav>
            )}
          </section>
        )}
        {showPacs && (
          <section className={styles.panel} aria-labelledby="tx-pac-filings">
            <div className={styles.panelHeading}>
              <h2 id="tx-pac-filings">PAC filings naming this member ({pacs.length.toLocaleString('en-US')})</h2>
            </div>
            <p className={styles.note}>
              Each PAC describes its own purpose. The dollar figure is the report&apos;s total for every purpose, not money
              spent on this member. A filing does not show the member&apos;s position.
            </p>
            {pacs.length ? (
              <div className={catalogStyles.results} tabIndex={0} role="region" aria-label="PAC filings">
                <table>
                  <thead>
                    <tr><th>Received</th><th>PAC</th><th>Stated purpose</th><th>Whole report total</th><th>Source</th></tr>
                  </thead>
                  <tbody>
                    {pacs.map((r) => (
                      <tr key={r.key}>
                        <td>{r.receivedOn}</td>
                        <td>{r.pacFilerName}</td>
                        <td>{r.position.toLowerCase().replaceAll('_', ' ')}</td>
                        <td>{usd(r.reportTotalExpendAmount)}</td>
                        <td>{safeSource(r.sourceUrl) ? <a href={safeSource(r.sourceUrl)} target="_blank" rel="noreferrer">Source ↗</a> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={styles.empty}>No PAC filings match.</p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

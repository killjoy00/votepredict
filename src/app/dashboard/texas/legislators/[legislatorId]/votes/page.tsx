import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { TEXAS_DASHBOARD_ROUTES as routes, texasBillHref } from '@/dashboard/navigation';
import { TEXAS_LEGISLATOR_IDENTITY_SQL } from '@/sources/texas/legislators';
import { readVerifiedTexasMemberFloorVotes } from '@/sources/texas/unified-evidence';
import { safeSource } from '@/bills/compare-selection';
import catalogStyles from '../../../../bills/compare/compare.module.css';
import styles from '../../../../command-center.module.css';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function scalar(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v : '';
}

export default async function TexasLegislatorVotesPage({
  params,
  searchParams,
}: {
  params: Promise<{ legislatorId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const { legislatorId } = await params;
  const decoded = decodeURIComponent(legislatorId).trim();
  if (/^lrl:/i.test(decoded)) notFound();

  let lookupId = decoded;
  if (UUID_RE.test(decoded)) {
    const res = await pool
      .query<{ external_key: string }>(TEXAS_LEGISLATOR_IDENTITY_SQL, [decoded])
      .catch(() => ({ rows: [] as Array<{ external_key: string }> }));
    if (!res.rows[0]) notFound();
    lookupId = res.rows[0].external_key;
  }

  const query = await searchParams;
  const session = scalar(query.session);
  const choice = scalar(query.choice);
  const passageOnly = scalar(query.passage) === '1';
  const derived = scalar(query.derived) === '1';
  const q = scalar(query.q);
  const page = /^\d{1,5}$/.test(scalar(query.page)) ? Math.max(1, Number(scalar(query.page))) : 1;

  const data = readVerifiedTexasMemberFloorVotes(lookupId, {
    session,
    choice,
    passageOnly,
    includeDerivedUnanimous: derived,
    q,
    page,
    pageSize: 30,
  });
  if (!data) notFound();

  const profileHref = `${routes.legislators}/${encodeURIComponent(decoded)}`;
  const selfHref = `${profileHref}/votes`;
  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (session) sp.set('session', session);
    if (choice) sp.set('choice', choice);
    if (passageOnly) sp.set('passage', '1');
    if (derived) sp.set('derived', '1');
    if (q) sp.set('q', q);
    if (p > 1) sp.set('page', String(p));
    const qs = sp.toString();
    return qs ? `${selfHref}?${qs}` : selfHref;
  };

  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Texas Floor Voting Record (87R–89R + 9 Special Sessions)</p>
          <h1>{data.target.name}</h1>
          <p>
            {data.target.chamber === 'senate' ? 'Texas Senate' : 'Texas House'}
            {data.target.district ? ` · District ${data.target.district}` : ''} · {data.target.party ?? '—'}
          </p>
        </div>
        <div className={styles.sessionStatus}>
          <span>Recorded floor roll calls</span>
          <strong>{data.totalAllVotes.toLocaleString('en-US')}</strong>
          <small>
            {data.yeaTotal.toLocaleString('en-US')} Yea · {data.nayTotal.toLocaleString('en-US')} Nay ·{' '}
            {data.otherTotal.toLocaleString('en-US')} Other ({data.specialSessionVotes.toLocaleString('en-US')} special-session)
          </small>
          <div>
            <Link prefetch={false} href={profileHref}>
              ← Dossier
            </Link>{' '}
            ·{' '}
            <Link prefetch={false} href={`${profileHref}/committee-votes`}>
              Committee votes →
            </Link>
          </div>
        </div>
      </header>

      {data.sessions.length > 0 && (
        <section className={styles.panel} aria-labelledby="tx-vote-sessions">
          <div className={styles.panelHeading}>
            <h2 id="tx-vote-sessions">Votes by session ({data.sessions.length} sessions)</h2>
          </div>
          <table>
            <thead>
              <tr>
                <th>Session</th>
                <th>Type</th>
                <th>Recorded Votes</th>
                <th>Yea / Nay / Other</th>
                <th>Passage Votes</th>
              </tr>
            </thead>
            <tbody>
              {data.sessions.map((s) => (
                <tr key={s.session}>
                  <td>
                    <Link prefetch={false} href={`${selfHref}?session=${encodeURIComponent(s.session)}`}>
                      <strong>{s.session}</strong>
                    </Link>
                  </td>
                  <td>{s.isSpecialSession ? 'Called Special Session' : 'Regular Session'}</td>
                  <td>{s.totalVotes.toLocaleString('en-US')}</td>
                  <td>
                    {s.yeaVotes.toLocaleString('en-US')} / {s.nayVotes.toLocaleString('en-US')} / {s.otherVotes.toLocaleString('en-US')}
                  </td>
                  <td>{s.passageVotes.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className={styles.panel} aria-labelledby="tx-vote-ledger">
        <div className={styles.panelHeading}>
          <h2 id="tx-vote-ledger">Roll-call ledger ({data.total.toLocaleString('en-US')} matching)</h2>
        </div>
        <form className={catalogStyles.form} action={selfHref} method="get">
          <label>
            Search bill or motion
            <input name="q" type="search" maxLength={120} defaultValue={q} placeholder="HB 1, SB 2, HJR 102…" />
          </label>
          <label>
            Session
            <select name="session" defaultValue={session}>
              <option value="">All sessions</option>
              {data.sessions.map((s) => (
                <option key={s.session} value={s.session}>
                  {s.session} ({s.totalVotes})
                </option>
              ))}
            </select>
          </label>
          <label>
            Choice
            <select name="choice" defaultValue={choice}>
              <option value="">All choices</option>
              <option value="yea">Yea</option>
              <option value="nay">Nay</option>
              <option value="other">Other / Absent</option>
            </select>
          </label>
          <label>
            Type
            <select name="passage" defaultValue={passageOnly ? '1' : ''}>
              <option value="">All roll calls</option>
              <option value="1">Final passage only</option>
            </select>
          </label>
          <label>
            Unanimous votes without printed names
            <select name="derived" defaultValue={derived ? '1' : ''}>
              <option value="">Leave out</option>
              <option value="1">Include, labeled as derived</option>
            </select>
          </label>
          <button type="submit">Filter</button>
        </form>
        {derived ? (
          <p className={styles.note}>
            Derived rows are not printed ballots. The journal recorded a unanimous tally equal to every serving
            senator, or repeated the previous roll, so each senator&apos;s vote follows from it.
          </p>
        ) : null}

        {data.rows.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Date · Session</th>
                <th>Bill</th>
                <th>Choice</th>
                <th>Tally</th>
                <th>Motion</th>
                <th>Journal</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((v) => (
                <tr key={v.eventKey}>
                  <td>
                    {v.occurredOn} · <strong>{v.session}</strong>
                  </td>
                  <td>{v.billIdentifier ? <Link prefetch={false} href={texasBillHref(v.session, v.billIdentifier)}>{v.billIdentifier}</Link> : '—'}</td>
                  <td>
                    <strong>{v.choice.toUpperCase()}</strong>
                    {v.dissentOnlyPrinted ? <small> (dissent-only shorthand)</small> : null}
                    {v.ballotProvenance && v.ballotProvenance !== 'printed' ? <small> (derived, not printed)</small> : null}
                  </td>
                  <td>{v.tally}</td>
                  <td>{v.motionText.slice(0, 160)}</td>
                  <td>
                    {safeSource(v.sourceUrl) ? (
                      <a href={safeSource(v.sourceUrl)} target="_blank" rel="noreferrer">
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
          <p className={styles.empty}>No floor roll-call votes match these filters.</p>
        )}

        {data.pages > 1 && (
          <nav aria-label="Texas floor vote pages" className={catalogStyles.controls}>
            {data.page > 1 && (
              <Link prefetch={false} href={pageHref(data.page - 1)}>
                ← Previous
              </Link>
            )}
            <span>
              Page {data.page} of {data.pages}
            </span>
            {data.page < data.pages && (
              <Link prefetch={false} href={pageHref(data.page + 1)}>
                Next →
              </Link>
            )}
          </nav>
        )}
      </section>
    </main>
  );
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { TEXAS_DASHBOARD_ROUTES as routes } from '@/dashboard/navigation';
import { TEXAS_LEGISLATOR_IDENTITY_SQL } from '@/sources/texas/legislators';
import { readVerifiedTexasMemberCommitteeVotes } from '@/sources/texas/unified-evidence';
import { safeSource } from '@/bills/compare-selection';
import catalogStyles from '../../../../bills/compare/compare.module.css';
import styles from '../../../../command-center.module.css';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function scalar(v: string | string[] | undefined): string {
  return typeof v === 'string' ? v : '';
}

export default async function TexasLegislatorCommitteeVotesPage({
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
  const committee = scalar(query.committee);
  const choice = scalar(query.choice);
  const q = scalar(query.q);
  const page = /^\d{1,5}$/.test(scalar(query.page)) ? Math.max(1, Number(scalar(query.page))) : 1;

  const data = readVerifiedTexasMemberCommitteeVotes(lookupId, {
    session,
    committee,
    choice,
    q,
    page,
    pageSize: 30,
  });
  if (!data) notFound();

  const profileHref = `${routes.legislators}/${encodeURIComponent(decoded)}`;
  const selfHref = `${profileHref}/committee-votes`;
  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (session) sp.set('session', session);
    if (committee) sp.set('committee', committee);
    if (choice) sp.set('choice', choice);
    if (q) sp.set('q', q);
    if (p > 1) sp.set('page', String(p));
    const qs = sp.toString();
    return qs ? `${selfHref}?${qs}` : selfHref;
  };

  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Texas Committee Minutes Votes (87R–89R)</p>
          <h1>{data.target.name}</h1>
          <p>
            Official TLO committee minutes roll-call ballots linked by LRL identity (House committees publish named ballots; Senate committee minutes publish tallies only).
          </p>
        </div>
        <div className={styles.sessionStatus}>
          <span>Committee ballots</span>
          <strong>{data.totalAllVotes.toLocaleString('en-US')}</strong>
          <small>
            {data.yeaTotal.toLocaleString('en-US')} Aye · {data.nayTotal.toLocaleString('en-US')} Nay ·{' '}
            {data.otherTotal.toLocaleString('en-US')} Other/Absent
          </small>
          <div>
            <Link prefetch={false} href={profileHref}>
              ← Dossier
            </Link>{' '}
            ·{' '}
            <Link prefetch={false} href={`${profileHref}/votes`}>
              Floor votes →
            </Link>
          </div>
        </div>
      </header>

      <section className={styles.panel} aria-labelledby="tx-cmte-ledger">
        <div className={styles.panelHeading}>
          <h2 id="tx-cmte-ledger">Committee vote ledger ({data.total.toLocaleString('en-US')} matching)</h2>
        </div>
        <form className={catalogStyles.form} action={selfHref} method="get">
          <label>
            Search bill or motion
            <input name="q" type="search" maxLength={120} defaultValue={q} placeholder="HB 1070, Ways & Means…" />
          </label>
          <label>
            Session
            <select name="session" defaultValue={session}>
              <option value="">All sessions</option>
              {data.sessions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label>
            Committee
            <select name="committee" defaultValue={committee}>
              <option value="">All committees ({data.committees.length})</option>
              {data.committees.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label>
            Choice
            <select name="choice" defaultValue={choice}>
              <option value="">All choices</option>
              <option value="yea">Aye</option>
              <option value="nay">Nay</option>
              <option value="other">Other / Absent</option>
            </select>
          </label>
          <button type="submit">Filter</button>
        </form>

        {data.rows.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Date · Session</th>
                <th>Committee</th>
                <th>Bill</th>
                <th>Choice</th>
                <th>Tally</th>
                <th>Minutes</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((v) => (
                <tr key={v.key}>
                  <td>
                    {v.date} · <strong>{v.session}</strong>
                  </td>
                  <td>{v.committeeName}</td>
                  <td>{v.billId ?? '—'}</td>
                  <td>
                    <strong>{v.choice.toUpperCase()}</strong>
                  </td>
                  <td>
                    {v.tally}
                    {v.outcome ? ` (${v.outcome})` : ''}
                  </td>
                  <td>
                    {safeSource(v.sourceUrl) ? (
                      <a href={safeSource(v.sourceUrl)} target="_blank" rel="noreferrer">
                        Minutes ↗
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
          <p className={styles.empty}>No named House committee minutes ballots match these filters.</p>
        )}

        {data.pages > 1 && (
          <nav aria-label="Texas committee vote pages" className={catalogStyles.controls}>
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

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { TEXAS_DASHBOARD_ROUTES as routes } from '@/dashboard/navigation';
import { loadTexasLegislatorProfile } from '@/sources/texas/legislators';
import { safeSource } from '@/bills/compare-selection';
import styles from '../../../command-center.module.css';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ legislatorId: string }> };

/** State-scoped us-tx legislator profile. Never resolves Minnesota UUIDs. */
export default async function TexasLegislatorProfilePage({ params }: PageProps) {
  await requireOwner();
  const { legislatorId } = await params;
  const profile = await loadTexasLegislatorProfile(legislatorId).catch(() => undefined);
  if (!profile) notFound();

  const latest = profile.memberships[0];

  return (
    <main className={styles.shell}>
      <header className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Texas Legislature · {profile.externalKey}</p>
          <h1>{profile.name}</h1>
          <p>
            {latest
              ? `${latest.title} · ${latest.chamberName} · District ${latest.district} · ${latest.party}`
              : 'Texas legislative profile'}
          </p>
        </div>
        <div className={styles.sessionStatus}>
          <span>Recorded roll calls</span>
          <strong>{profile.voteSummary.recordedVotes}</strong>
          <small>{profile.voteSummary.yeaVotes} Yea · {profile.voteSummary.nayVotes} Nay · {profile.voteSummary.otherVotes} Other</small>
          <Link prefetch={false} href={routes.legislators}>← Texas legislators</Link>
        </div>
      </header>

      <div className={styles.layout}>
        <section className={styles.panel} aria-labelledby="tx-terms">
          <div className={styles.panelHeading}><h2 id="tx-terms">Legislative terms</h2></div>
          {profile.memberships.length > 0 ? (
            <table>
              <thead><tr><th>Session</th><th>Chamber</th><th>District</th><th>Party</th><th>Source</th></tr></thead>
              <tbody>
                {profile.memberships.map((m) => (
                  <tr key={m.membershipId}>
                    <td>{m.sessionSlug.toUpperCase()}</td>
                    <td>{m.chamberName}</td>
                    <td>{m.district}</td>
                    <td>{m.party}</td>
                    <td>{safeSource(m.sourceUrl) ? <a href={safeSource(m.sourceUrl)} target="_blank" rel="noreferrer">Official ↗</a> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className={styles.empty}>No Texas service terms recorded yet.</p>}
        </section>

        <section className={styles.panel} aria-labelledby="tx-finance">
          <div className={styles.panelHeading}><h2 id="tx-finance">TEC campaign finance context</h2></div>
          {profile.financeEvidence.length > 0 ? (
            <ul>
              {profile.financeEvidence.map((item) => (
                <li key={item.id}>
                  <p>{item.claim}</p>
                  {safeSource(item.sourceUrl) ? <a href={safeSource(item.sourceUrl)} target="_blank" rel="noreferrer">TEC source ↗</a> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>No TEC campaign finance summaries admitted for this legislator yet. Financial context never implies a vote position.</p>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="tx-votes">
          <div className={styles.panelHeading}><h2 id="tx-votes">Recorded Texas roll-call votes</h2></div>
          {profile.recentVotes.length > 0 ? (
            <table>
              <thead><tr><th>Date</th><th>Bill</th><th>Motion</th><th>Choice</th><th>Tally</th></tr></thead>
              <tbody>
                {profile.recentVotes.map((v) => (
                  <tr key={v.voteEventId}>
                    <td>{v.occurredOn}</td>
                    <td>{v.billIdentifier ?? '—'} · {v.sessionSlug.toUpperCase()}</td>
                    <td>{v.motionText}</td>
                    <td><strong>{v.choice.toUpperCase()}</strong></td>
                    <td>{v.yeaCount}–{v.nayCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className={styles.empty}>No named Texas roll-call votes admitted for this legislator yet.</p>}
        </section>

        <section className={styles.panel} aria-labelledby="tx-evidence">
          <div className={styles.panelHeading}><h2 id="tx-evidence">Public evidence & prior offices</h2></div>
          {profile.publicEvidence.length > 0 ? (
            <ul>
              {profile.publicEvidence.map((item) => (
                <li key={item.id}>
                  <strong>{item.claim}</strong>
                  {item.excerpt ? <p>{item.excerpt}</p> : null}
                  <small>{item.sourceKind.replaceAll('_', ' ')} · {item.sourceQuality}{item.publishedAt ? ` · ${item.publishedAt.slice(0, 10)}` : ''}</small>
                  {' '}
                  {safeSource(item.sourceUrl) ? <a href={safeSource(item.sourceUrl)} target="_blank" rel="noreferrer">Source ↗</a> : null}
                </li>
              ))}
            </ul>
          ) : <p className={styles.empty}>No public evidence items admitted for this legislator yet.</p>}
        </section>
      </div>
    </main>
  );
}

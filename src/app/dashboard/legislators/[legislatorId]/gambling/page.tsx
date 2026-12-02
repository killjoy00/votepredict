import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { loadLegislatorGamblingProfile } from '@/gambling/intelligence';
import { getSf3414OsbProceduralVote } from '@/gambling/osb-procedural';
import { gamblingTopicLabel } from '@/gambling/policy';
import styles from './gambling-profile.module.css';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ legislatorId: string }> };

function date(value: string | undefined): string {
  if (!value) return '—';
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(parsed);
}

function money(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);
}

function recordKind(value: string): string {
  return value.replaceAll('_', ' ');
}

export default async function LegislatorGamblingPage({ params }: PageProps) {
  await requireOwner();
  const { legislatorId } = await params;
  const profile = await loadLegislatorGamblingProfile(legislatorId);
  if (!profile) notFound();

  const alignment = profile.tribalGamingAlignment;
  const directVotes = profile.votes.filter((vote) => vote.scope === 'direct');
  const embeddedVotes = profile.votes.filter((vote) => vote.scope === 'embedded');
  const osbProcedural = getSf3414OsbProceduralVote(profile.name);

  return (
    <main className={styles.shell}>
      <nav className={styles.topLinks} aria-label="Gambling profile navigation">
        <Link prefetch={false} href="/dashboard/gambling">Gambling intelligence</Link>
        <Link prefetch={false} href={`/dashboard/legislators/${legislatorId}`}>Legislator profile</Link>
      </nav>

      <section className={styles.hero}>
        <div>
          <span className={styles.kicker}>Gaming & gambling profile</span>
          <h1>{profile.name}</h1>
          <p>{profile.party && profile.chamberName ? `${profile.party} · ${profile.chamberName} · District ${profile.district}` : 'Historical Minnesota legislator'}</p>
        </div>
        <div className={styles.ratingCard}>
          <span>Tribal gaming alignment</span>
          <strong>{alignment.score ?? '—'}</strong>
          <small>{alignment.confidence === 'none' ? 'Not enough evidence to rate' : `${alignment.confidence} confidence · ${alignment.signals.length} record${alignment.signals.length === 1 ? '' : 's'} · ${alignment.observedWeight.toFixed(2)} evidence weight`}</small>
        </div>
      </section>

      <section className={styles.disclaimer}>
        <strong>What this rating means</strong>
        <span>
          Agreement with specific gaming positions documented by MIGA and SMSC, not broader tribal policy or personal relationships. Limited evidence pulls the rating toward neutral.
        </span>
      </section>

      <section className={styles.metrics}>
        <article><span>Direct gambling votes</span><strong>{directVotes.length}</strong><small>Dedicated gambling legislation</small></article>
        <article><span>Votes on broader bills</span><strong>{embeddedVotes.length}</strong><small>Bills containing gambling provisions</small></article>
        <article><span>Public records</span><strong>{profile.publicRecord.length + (osbProcedural ? 1 : 0)}</strong><small>Votes, sponsorships and sourced statements</small></article>
        <article><span>Gaming finance matches</span><strong>{profile.gamingFinance.length}</strong><small>Keyword matches in disclosures</small></article>
      </section>

      <div className={styles.grid}>
        <div className={styles.mainStack}>
          {osbProcedural ? (
            <section className={styles.panel}>
              <header className={styles.panelHeader}>
                <div><span className={styles.kicker}>Procedural vote</span><h2>2025 Senate sports betting motion</h2></div>
                <span>SF3414 · Apr 23, 2025 · motion failed 15–50</span>
              </header>
              <div className={styles.voteList}>
                <article className={styles.voteRow}>
                  <span className={`${styles.choice} ${osbProcedural.choice === 'nay' ? styles.choiceNo : ''}`}>{osbProcedural.choice === 'yea' ? 'YES' : 'NO'}</span>
                  <div className={styles.voteIdentity}>
                    <div className={styles.tags}>
                      <span>procedural</span>
                      <span>sports betting</span>
                      <span>{date(osbProcedural.occurredOn)}</span>
                      {osbProcedural.supportsOsb ? <span>Voted to advance this proposal</span> : <span>not a vote against legalization</span>}
                    </div>
                    <strong>{osbProcedural.identifier} · motion to advance the sports-betting bill</strong>
                    <small>{osbProcedural.motion} · Senate tally {osbProcedural.tally}</small>
                  </div>
                  <a href={osbProcedural.journalUrl} target="_blank" rel="noreferrer">Journal ↗</a>
                </article>
              </div>
              <p className={styles.note}>
                This records a vote to advance SF3414 to another committee, not a vote on final passage. Neither choice establishes support or opposition to sports betting legalization generally.
              </p>
            </section>
          ) : null}

          <section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Public record</span><h2>Position by gambling topic</h2></div><span>Documented positions on specific proposals</span></header>
            {profile.topicSummaries.length > 0 ? (
              <div className={styles.topicGrid}>
                {profile.topicSummaries.map((topic) => (
                  <article key={topic.topic}>
                    <span>{topic.label}</span>
                    <strong>{topic.summary}</strong>
                    <small>{topic.signals} public-record signal{topic.signals === 1 ? '' : 's'}</small>
                  </article>
                ))}
              </div>
            ) : <p className={styles.note}>No documented position available.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Recorded votes</span><h2>Gambling roll-call history</h2></div><span>Dedicated gambling bills shown first</span></header>
            {profile.votes.length > 0 ? (
              <div className={styles.voteList}>
                {profile.votes.map((vote) => (
                  <article className={styles.voteRow} key={vote.voteEventId}>
                    <span className={`${styles.choice} ${vote.choice === 'nay' ? styles.choiceNo : ''}`}>{vote.choice === 'yea' ? 'YES' : 'NO'}</span>
                    <div className={styles.voteIdentity}>
                      <div className={styles.tags}><span>{vote.scope}</span><span>{gamblingTopicLabel(vote.topic)}</span><span>{date(vote.occurredOn)}</span></div>
                      <strong>{vote.identifier} · {vote.title}</strong>
                      <small>{vote.chamberName} · {vote.yeaCount}-{vote.nayCount} · {recordKind(vote.voteKind)}</small>
                    </div>
                    {vote.sourceUrl ? <a href={vote.sourceUrl} target="_blank" rel="noreferrer">Roll-call source ↗</a> : null}
                  </article>
                ))}
              </div>
            ) : <p className={styles.note}>No direct or embedded gambling roll-call votes are recorded for this legislator.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Views & actions</span><h2>Public positions</h2></div><span>Official votes, sponsorships and statements</span></header>
            {profile.publicRecord.length > 0 ? (
              <div className={styles.recordList}>
                {profile.publicRecord.map((record, index) => (
                  <article key={`${record.kind}-${record.sourceUrl}-${index}`}>
                    <div className={styles.tags}><span>{record.kind}</span><span>{gamblingTopicLabel(record.topic)}</span>{record.occurredOn ? <span>{date(record.occurredOn)}</span> : null}</div>
                    <strong>{record.label}</strong>
                    <p>{record.detail}</p>
                    <a href={record.sourceUrl} target="_blank" rel="noreferrer">Open source ↗</a>
                  </article>
                ))}
              </div>
            ) : <p className={styles.note}>No sourced positions available.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Recent coverage</span><h2>Gambling news</h2></div><span>Previously collected coverage</span></header>
            {profile.recentNews.length > 0 ? (
              <div className={styles.newsList}>
                {profile.recentNews.map((item) => (
                  <a href={item.url} target="_blank" rel="noreferrer" key={item.url}>
                    <strong>{item.title}</strong>
                    <span>{item.domain ?? 'news source'}{item.publishedAt ? ` · ${date(item.publishedAt)}` : ''}</span>
                  </a>
                ))}
              </div>
            ) : <p className={styles.note}>{profile.newsStatus === 'stored_only' ? 'No live news search.' : profile.newsStatus === 'unavailable' ? 'News coverage is unavailable.' : 'No collected gambling news available.'}</p>}
          </section>
        </div>

        <aside className={styles.sideStack}>
          <section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Rating details</span><h3>Tribal gaming rating sources</h3></div></header>
            {alignment.signals.length > 0 ? (
              <div className={styles.signalList}>
                {alignment.signals.map((signal) => (
                  <article key={signal.benchmarkKey}>
                    <div className={styles.signalTop}>
                      <span className={signal.aligned ? styles.aligned : styles.opposed}>{signal.aligned ? 'ALIGNED' : 'NOT ALIGNED'}</span>
                      <small>weight {signal.weight}</small>
                    </div>
                    <strong>{signal.label}</strong>
                    <p>{signal.detail}</p>
                    <span>{signal.sourceOrganization}</span>
                    <a href={signal.sourceUrl} target="_blank" rel="noreferrer">Benchmark source ↗</a>
                  </article>
                ))}
              </div>
            ) : <p className={styles.note}>Not enough documented evidence to assign a rating.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Campaign finance</span><h3>Gaming-related disclosures</h3></div></header>
            {profile.gamingFinance.length > 0 ? (
              <div className={styles.financeList}>
                {profile.gamingFinance.map((item, index) => (
                  <article key={`${item.kind}-${item.name}-${index}`}>
                    <span>{recordKind(item.kind)}</span>
                    <strong>{item.name}</strong>
                    <small>{money(item.amount)}{item.count ? ` · ${item.count} record${item.count === 1 ? '' : 's'}` : ''}{item.direction ? ` · ${item.direction}` : ''}</small>
                    <a href={item.sourceUrl} target="_blank" rel="noreferrer">CFB source ↗</a>
                  </article>
                ))}
              </div>
            ) : <p className={styles.note}>No gaming-related keyword matches in available disclosure summaries.</p>}
            <p className={styles.note}>Finance records do not affect the alignment rating or establish policy positions.</p>
          </section>
        </aside>
      </div>
    </main>
  );
}

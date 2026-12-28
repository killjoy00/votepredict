import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import {
  extractLrlId,
  filterUnifiedMinnesotaEvidence,
  loadMinnesotaUnifiedMemberEvidence,
} from '@/evidence/minnesota-unified-evidence';
import { loadLegislatorGamblingProfile } from '@/gambling/intelligence';
import {gamblingQuestionLabel,isHeldSf3414Question,isHeldSf2219Question,reviewedGamblingQuestion,SF3414_HOLD_NOTICE,SF2219_HOLD_NOTICE} from '@/gambling/evidence-display';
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

  const identityRow = (
    await pool.query<{ external_key: string | null }>(
      "SELECT l.external_key FROM legislators l JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-mn' WHERE l.id = $1::uuid",
      [legislatorId],
    )
  ).rows[0];
  const lrlId = extractLrlId(identityRow?.external_key);
  const unifiedSummary = await loadMinnesotaUnifiedMemberEvidence(pool, {
    legislatorId,
    lrlId,
    memberName: profile.name,
    completeLedger: true,
  });
  const unifiedGambling = filterUnifiedMinnesotaEvidence(unifiedSummary.recentRecords, {
    gamblingOnly: true,
    pageSize: 20,
  });

  const alignment = profile.tribalGamingAlignment;
  const directVotes = profile.votes.filter((vote) => vote.scope === 'direct');
  const embeddedVotes = profile.votes.filter((vote) => vote.scope === 'embedded');
  const heldQuestions=profile.votes.filter(v=>isHeldSf3414Question(v.identifier,v.sessionSlug,v.occurredOn));
  const heldRacingQuestions=profile.votes.filter(v=>isHeldSf2219Question(v.identifier,v.sessionSlug,v.occurredOn));

  return (
    <main className={styles.shell}>
      <nav className={styles.topLinks} aria-label="Gambling profile navigation">
        <Link prefetch={false} href="/dashboard/gambling">Gambling intelligence</Link>
        <Link prefetch={false} href={`/dashboard/legislators/${legislatorId}`}>Legislator profile</Link>
        <Link prefetch={false} href={`/dashboard/legislators/${legislatorId}/evidence?ugambling=1#unified-stage2`}>Unified evidence ({unifiedGambling.total})</Link>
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
        <article><span>Stored direct-bill votes</span><strong>{directVotes.length}</strong><small>Dedicated gambling legislation; includes questions under review</small></article>
        <article><span>Stored votes on broader bills</span><strong>{embeddedVotes.length}</strong><small>Not support for every provision</small></article>
        <article><span>Public records</span><strong>{profile.publicRecord.length}</strong><small>Votes, sponsorships and sourced statements</small></article>
        <article><span>Stage 2 verified gambling items</span><strong>{unifiedGambling.total}</strong><small>Across floor, committee, authorship &amp; statement receipts</small></article>
      </section>

      <div className={styles.grid}>
        <div className={styles.mainStack}>
          {heldQuestions.length?<section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Source review hold</span><h2>2025 Senate sports betting motion</h2></div><span>SF3414 · Apr 23, 2025</span></header>
            <p className={styles.note}>{SF3414_HOLD_NOTICE}</p>
            <Link prefetch={false} href="/dashboard/gambling?view=sports&session=2025-2026">View aggregate procedural milestone →</Link>
          </section>:null}

          {heldRacingQuestions.length?<section className={styles.panel}><header className={styles.panelHeader}><div><span className={styles.kicker}>Source review hold</span><h2>2024 historical horse racing questions</h2></div><span>SF2219 · May 19, 2024</span></header><p className={styles.note}>{SF2219_HOLD_NOTICE}</p></section>:null}
          <section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Public record</span><h2>Evidence by gambling topic</h2></div><span>Statements, sponsorships and recorded questions</span></header>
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
            <p className={styles.note}>Each stored roll is counted once. Held, conflicting or other choices do not establish a Yes/No position. Procedural questions and votes on broader bills are not necessarily votes on a gambling provision or final passage.</p>
            {profile.votes.length > 0 ? (
              <div className={styles.voteList}>
                {profile.votes.map((vote) => {
                  const review=reviewedGamblingQuestion(vote.identifier,vote.sessionSlug,vote.occurredOn,vote.yeaCount,vote.nayCount,vote.sourceUrl);
                  const held=review?.held??false;
                  return <article className={styles.voteRow} key={vote.voteEventId}>
                    <span className={`${styles.choice} ${!held&&vote.choice === 'nay' ? styles.choiceNo : ''}`}>{held?'HELD':vote.choice === 'yea' ? 'YES' : vote.choice==='nay'?'NO':vote.choice===null?'CONFLICT':'OTHER'}</span>
                    <div className={styles.voteIdentity}>
                      <div className={styles.tags}><span>{vote.scope}</span><span>{gamblingTopicLabel(vote.topic)}</span><span>{date(vote.occurredOn)}</span><span>{review?.label??gamblingQuestionLabel(vote.voteKind,vote.isPassage)}</span></div>
                      <strong>{vote.identifier} · {vote.title}</strong>
                      <small>{vote.sessionSlug} · {vote.chamberName} · Stored tally {vote.yeaCount}-{vote.nayCount}</small>
                      <small>{review?.description??vote.motionText??'Exact question text not recorded.'}</small>{review?<small>{review.note}</small>:null}
                    </div>
                    {vote.sourceUrl ? <a href={vote.sourceUrl} target="_blank" rel="noreferrer">Roll-call source ↗</a> : null}
                  </article>;
                })}
              </div>
            ) : <p className={styles.note}>No direct or embedded gambling roll-call votes are recorded for this legislator.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div><span className={styles.kicker}>Stage 2 unified evidence · {unifiedSummary.contractVersion}</span><h2>Verified gambling receipts</h2></div>
              <Link prefetch={false} href={`/dashboard/legislators/${legislatorId}/evidence?ugambling=1#unified-stage2`}>Explore all ({unifiedGambling.total}) →</Link>
            </header>
            {unifiedGambling.rows.length > 0 ? (
              <div className={styles.recordList}>
                {unifiedGambling.rows.slice(0, 12).map((rec) => (
                  <article key={rec.key}>
                    <div className={styles.tags}>
                      <span>{recordKind(rec.family)}</span>
                      <span>{rec.origin === 'verified_receipt' ? 'verified receipt' : 'canonical db'}</span>
                      {rec.billIdentifier ? <span>{rec.billIdentifier}</span> : null}
                      {rec.choice ? <span>{rec.choice.toUpperCase()}</span> : null}
                      {rec.usableAfter ? <span>{date(rec.usableAfter)}</span> : null}
                    </div>
                    <strong>{rec.label}</strong>
                    {rec.excerpt ? <p>{rec.excerpt}</p> : null}
                    {rec.sourceUrl ? <a href={rec.sourceUrl} target="_blank" rel="noreferrer">Open verified source ↗</a> : null}
                  </article>
                ))}
              </div>
            ) : <p className={styles.note}>No additional Stage 2 gambling receipts matched for this member.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}><div><span className={styles.kicker}>Views & actions</span><h2>Public records</h2></div><span>Separate statements, sponsorships and latest displayable named question per bill</span></header>
            {profile.publicRecord.length > 0 ? (
              <div className={styles.recordList}>
                {profile.publicRecord.map((record, index) => (
                  <article key={`${record.kind}-${record.sourceUrl}-${index}`}>
                    <div className={styles.tags}><span>{record.kind}</span><span>{gamblingTopicLabel(record.topic)}</span>{record.occurredOn ? <span>{date(record.occurredOn)}</span> : null}</div>
                    <strong>{record.label}</strong>
                    <p>{record.detail}</p>
                    {record.sourceUrl?<a href={record.sourceUrl} target="_blank" rel="noreferrer">Open source ↗</a>:<small>No source link recorded.</small>}
                  </article>
                ))}
              </div>
            ) : <p className={styles.note}>No sourced public records available. This does not establish a policy position.</p>}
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
            ) : <p className={styles.note}>No gaming-related keyword matches in available disclosure summaries. This is not evidence that no relevant contributions exist.</p>}
            <p className={styles.note}>Finance records do not affect the alignment rating or establish policy positions.</p>
          </section>
        </aside>
      </div>
    </main>
  );
}

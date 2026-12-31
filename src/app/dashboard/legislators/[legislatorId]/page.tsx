import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { loadLegislatorGamblingSummary } from '@/gambling/intelligence';
import { loadLegislatorIssueSummaries } from '@/legislators/issue-summary';
import { loadLegislatorProfile } from '@/legislators/profile';
import { legislatorProfileLinks } from '@/legislators/profile-navigation';
import { officialFilingDisplayTitle, officialFilingStatusLabel, officialFilingReviewLabel, officialFilingEstimatedAvailabilityLabel } from '@/evidence/cfb-historical-official-filings';
import gamblingStyles from './gambling-summary.module.css';
import issueStyles from './issue-summary.module.css';
import styles from '../legislators.module.css';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ legislatorId: string }> };

function percent(value: number | undefined): string {
  return value === undefined ? '—' : `${Math.round(value * 100)}%`;
}

function money(value: number | undefined): string {
  if (value === undefined) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

function date(value: string | undefined): string {
  if (!value) return '—';
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(parsed);
}

function issueName(value: string): string {
  return value.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

function sourceKind(value: string): string {
  return value.replaceAll('_', ' ');
}

// Historical filing-version publication is a distinct proof dimension from
// whether a source PDF was downloaded and its contents parsed today.
// This is PRESENTATION ONLY; existing stored eligibility is not recalculated.
function isCampaignFinanceSourceKind(kind: string | undefined): boolean {
  return typeof kind === 'string' && kind.startsWith('campaign_finance');
}

export default async function LegislatorProfilePage({ params }: PageProps) {
  await requireOwner();
  const { legislatorId } = await params;
  const [profile, issueSummaries, gambling] = await Promise.all([
    loadLegislatorProfile(legislatorId),
    loadLegislatorIssueSummaries(legislatorId),
    loadLegislatorGamblingSummary(legislatorId),
  ]);
  if (!profile) notFound();

  const member = profile.currentMembership;
  const finance = profile.campaignFinance;
  const priorCycleFinance = profile.priorCycleFinance;
  const historicalFilings = profile.historicalOfficialFilings;
  const financeSource = finance?.contributions?.sourceUrl
    ?? finance?.expenditures?.sourceUrl
    ?? finance?.independentExpenditures?.sourceUrl;

  return (
    <main className={styles.shell}>


      <section className={styles.hero}>
        <div>
          <span className={styles.kicker}>Legislator profile</span>
          <h1>{profile.name}</h1>
          <p className={styles.heroMeta}>
            {member
              ? `${member.title} · ${member.chamberName} · District ${member.district}`
              : 'Minnesota legislative profile'}
          </p>
          <div className={styles.heroBadges}>
            {member ? <span className={styles.badge}>{member.party}</span> : null}
            {member ? <span className={styles.badge}>District {member.district}</span> : null}
            <span className={styles.badge}>{profile.voteSummary.recordedVotes} roll calls recorded</span>
            {profile.evidence.length > 0 ? <span className={styles.badge}>Public records</span> : null}
            {profile.memberPrimaryEvidence.length > 0 ? <span className={styles.badge}>Member publications</span> : null}
          </div>
        </div>
        <div className={styles.heroAside}>
          {member?.sourceUrl ? <a href={member.sourceUrl} target="_blank" rel="noreferrer">Official legislator page ↗</a> : null}
          {financeSource ? <a href={financeSource} target="_blank" rel="noreferrer">Campaign finance source ↗</a> : null}
          <Link href="/dashboard/legislators">← Back to chamber directory</Link>
        </div>
      </section>

      <section className={styles.metrics} aria-label="Legislator vote metrics">
        <article className={styles.metricCard}>
          <span>Recorded roll calls</span>
          <strong>{profile.voteSummary.recordedVotes}</strong>
          <small>{profile.voteSummary.passageVotes} final-passage votes</small>
        </article>
        <article className={styles.metricCard}>
          <span>Yes votes on passage</span>
          <strong>{percent(profile.voteSummary.yesRate)}</strong>
          <small>{profile.voteSummary.yesVotes} Yes · {profile.voteSummary.noVotes} No</small>
        </article>
        <article className={styles.metricCard}>
          <span>Party alignment</span>
          <strong>{percent(profile.voteSummary.partyAlignment)}</strong>
          <small>{profile.voteSummary.partyAlignedVotes}/{profile.voteSummary.partyComparableVotes} comparable roll calls</small>
        </article>
        <article className={styles.metricCard}>
          <span>Primary issue areas</span>
          <strong>{issueSummaries.length}</strong>
          <small>Excludes uncategorized bills</small>
        </article>
      </section>

      <section className={styles.exploreSection} aria-labelledby="profile-explore-heading">
        <div className={styles.exploreHeading}>
          <div><span className={styles.kicker}>Explore this legislator</span><h2 id="profile-explore-heading">Profile sections</h2></div>
          <nav className={styles.profileJump} aria-label="Jump to profile details">
            <a href="#issue-intelligence">Issues</a>
            <a href="#source-evidence">Evidence</a>
            <a href="#campaign-finance">Finance</a>
            <a href="#service-history">Service history</a>
          </nav>
        </div>
        <div className={styles.exploreGrid}>
          {legislatorProfileLinks(legislatorId).map(item=>(
            <Link className={styles.exploreCard} key={item.key} href={item.href}>
              <div><strong>{item.title}</strong><p>{item.description}</p></div>
              <span aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      </section>

      {gambling ? (
        <Link href={`/dashboard/legislators/${legislatorId}/gambling`} className={gamblingStyles.card}>
          <div className={gamblingStyles.heading}>
            <span>Policy focus</span>
            <h2>Gaming & gambling</h2>
            <p>{gambling.sportsBettingPosition}</p>
          </div>
          <div className={gamblingStyles.stats}>
            <div>
              <span>Stored direct gambling vote records</span>
              <strong>{gambling.directVotes}</strong>
              <small>{gambling.latestVoteOn ? `latest ${date(gambling.latestVoteOn)}` : 'no stored direct vote record'}</small>
            </div>
            <div>
              <span>Tribal gaming alignment</span>
              <strong>{gambling.tribalGamingAlignment.score ?? '—'}</strong>
              <small>{gambling.tribalGamingAlignment.score === undefined ? 'No rating available' : `${gambling.tribalGamingAlignment.confidence} confidence`}</small>
            </div>
            <div>
              <span>Rating sources</span>
              <strong>{gambling.tribalGamingAlignment.signals.length}</strong>
              <small>{gambling.tribalGamingAlignment.observedWeight.toFixed(2)} evidence weight</small>
            </div>
            <span className={gamblingStyles.open}>View gambling profile →</span>
          </div>
        </Link>
      ) : null}

      <div className={styles.profileGrid}>
        <div className={styles.mainStack}>
          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Policy issues</span>
                <h2 id="issue-intelligence">Voting by issue</h2>
              </div>
              <span>Voting patterns, party differences and public statements.</span>
            </header>
            {issueSummaries.length > 0 ? (
              <div className={issueStyles.summaryList}>
                {issueSummaries.map((issue) => {
                  const peer = issue.strongestCrossParty;
                  return (
                    <Link
                      className={issueStyles.summaryCard}
                      href={`/dashboard/legislators/${legislatorId}/issues/${encodeURIComponent(issue.area)}`}
                      key={issue.area}
                    >
                      <div className={issueStyles.summaryTop}>
                        <div className={issueStyles.identity}>
                          <strong>{issueName(issue.area)}</strong>
                          <span>{issue.rollCallVotes} roll calls · {issue.distinctBills} bills · latest {date(issue.latestVoteOn)}</span>
                        </div>
                        <div className={issueStyles.yesRate}>
                          {percent(issue.yesRate)}
                          <small>Yes votes</small>
                        </div>
                      </div>

                      <div className={issueStyles.bar} aria-label={`${percent(issue.yesRate)} Yes votes`}>
                        <span style={{ width: `${Math.round((issue.yesRate ?? 0) * 100)}%` }} />
                      </div>

                      <div className={issueStyles.stats}>
                        <div className={issueStyles.stat}>
                          <span>Party alignment</span>
                          <strong>{percent(issue.partyAlignment)}</strong>
                        </div>
                        <div className={issueStyles.stat}>
                          <span>Votes against party</span>
                          <strong>{issue.partyBreaks}</strong>
                        </div>
                        <div className={issueStyles.stat}>
                          <span>Closest margin</span>
                          <strong>{issue.closestMargin ?? '—'}</strong>
                        </div>
                        <div className={issueStyles.stat}>
                          <span>Public records</span>
                          <strong>{issue.evidenceCount}</strong>
                        </div>
                      </div>

                      <div className={issueStyles.signalRow}>
                        {issue.partyBreaks > 0 ? (
                          <span className={issueStyles.signalStrong}>
                            {issue.partyBreaks} party break{issue.partyBreaks === 1 ? '' : 's'} worth reviewing
                          </span>
                        ) : (
                          <span className={issueStyles.signal}>No recorded votes against party</span>
                        )}
                        {issue.closestMargin !== undefined && issue.closestMargin <= 3 ? (
                          <span className={issueStyles.signalStrong}>Close chamber vote in record</span>
                        ) : null}
                        {issue.evidenceCount > 0 ? (
                          <span className={issueStyles.signalEvidence}>
                            {issue.evidenceCount} sourced item{issue.evidenceCount === 1 ? '' : 's'}
                          </span>
                        ) : null}
                      </div>

                      {peer ? (
                        <div className={issueStyles.crossParty}>
                          <span>Strongest current-session cross-party overlap: {peer.name} ({peer.party} · {peer.district})</span>
                          <strong>{percent(peer.agreement)} · {peer.sharedVotes} shared</strong>
                        </div>
                      ) : (
                        <div className={issueStyles.crossParty}>
                          <span>No other-party comparison with at least 8 shared votes</span>
                          <strong className={issueStyles.openCue}>View issue profile →</strong>
                        </div>
                      )}
                    </Link>
                  );
                })}
              </div>
            ) : (
              <p className={styles.note}>No categorized bill votes available.</p>
            )}
            <p className={styles.note}>
              Issue categories are derived from bill titles. Yes votes is descriptive, not an ideology or support score. Party alignment compares each vote with the member’s party majority on that roll call; cross-party overlap is descriptive co-voting, not evidence of coordination.
            </p>
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Voting alignment</span>
                <h2>Closest voting partners</h2>
              </div>
              <span>Current-session recorded roll calls</span>
            </header>
            {profile.closestAlignments.length > 0 ? (
              <div className={styles.alignmentList}>
                {profile.closestAlignments.map((peer) => (
                  <Link href={`/dashboard/legislators/${peer.legislatorId}`} className={styles.alignmentRow} key={peer.membershipId}>
                    <div className={styles.alignmentIdentity}>
                      <strong>{peer.name}</strong>
                      <span>{peer.party} · District {peer.district} · {peer.sharedVotes} shared votes</span>
                    </div>
                    <span className={styles.alignmentScore}>{percent(peer.agreement)}</span>
                  </Link>
                ))}
              </div>
            ) : <p className={styles.note}>Not enough shared current-session roll calls to calculate alignment.</p>}
            <p className={styles.note}>Similar votes do not establish coordination.</p>
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Close votes</span>
                <h2>Closest passage votes</h2>
              </div>
              <span>Smallest Yes–No margins first</span>
            </header>
            {profile.notableVotes.length > 0 ? (
              <div className={styles.voteList}>
                {profile.notableVotes.map((vote) => (
                  <div className={styles.voteRow} key={vote.voteEventId}>
                    <span className={`${styles.voteChoice} ${vote.choice === 'nay' ? styles.no : ''}`}>{vote.choice === 'yea' ? 'YES' : 'NO'}</span>
                    <div className={styles.voteIdentity}>
                      <strong>{vote.identifier ?? 'Recorded passage vote'}</strong>
                      <span>{vote.title ?? 'Bill title unavailable'} · {date(vote.occurredOn)}</span>
                    </div>
                    <div className={styles.voteTally}>{vote.yeaCount}–{vote.nayCount}<br />margin {vote.margin}</div>
                  </div>
                ))}
              </div>
            ) : <p className={styles.note}>No recorded passage votes are available.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Member publications</span>
                <h2>Statements & legislative updates</h2>
              </div>
              <Link href={`/dashboard/legislators/${legislatorId}/evidence?family=member_primary_article`} className={styles.sourceLink}>Browse member publications →</Link>
            </header>
            {profile.memberPrimaryEvidence.length > 0 ? (
              <div className={styles.evidenceList}>
                {profile.memberPrimaryEvidence.map((item, index) => (
                  <article className={styles.evidenceItem} key={`member-primary-${item.sourceUrl}-${index}`}>
                    <div className={styles.evidenceMeta}>
                      <span>member primary</span>
                      {item.publishedAt ? <span>{date(item.publishedAt)}</span> : null}
                      <span>{sourceKind(item.sourceQuality)}</span>
                    </div>
                    <strong>{item.claim.replace(/^Member-primary publication:\s*/i, '')}</strong>
                    {item.excerpt ? <p>“{item.excerpt}”</p> : null}
                    <a href={item.sourceUrl} target="_blank" rel="noreferrer" className={styles.sourceLink}>Open publication ↗</a>
                  </article>
                ))}
              </div>
            ) : (
              <p className={styles.note}>No member publications available.</p>
            )}
            <p className={styles.note}>Statements published by the member or their office. They are not independently verified.</p>
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Public records</span>
                <h2 id="source-evidence">Public evidence</h2>
              </div>
              <Link href={`/dashboard/legislators/${legislatorId}/evidence`} className={styles.sourceLink}>View all evidence →</Link>
            </header>
            {profile.evidence.length > 0 ? (
              <div className={styles.evidenceList}>
                {profile.evidence.map((item, index) => (
                  <article className={styles.evidenceItem} key={`${item.sourceUrl}-${index}`}>
                    <div className={styles.evidenceMeta}>
                      <span>{sourceKind(item.kind)}</span>
                      {item.stance ? <span>{item.stance}</span> : null}
                      <span>{sourceKind(item.sourceQuality)}</span>
                      {item.publishedAt ? <span>{isCampaignFinanceSourceKind(item.sourceKind)
                        ? `Stored evidence date ${date(item.publishedAt)} (not verified exact-report publication)`
                        : date(item.publishedAt)}</span> : null}
                      {isCampaignFinanceSourceKind(item.sourceKind) ? <span>Financial context · historical public-by unverified</span> : null}
                    </div>
                    <strong>{item.claim}</strong>
                    {item.excerpt ? <p>“{item.excerpt}”</p> : null}
                    <a href={item.sourceUrl} target="_blank" rel="noreferrer" className={styles.sourceLink}>Open source ↗</a>
                  </article>
                ))}
              </div>
            ) : (
              <p className={styles.note}>No other public records available.</p>
            )}
          </section>
        </div>

        <aside className={styles.sideStack}>
          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Cross-party overlap</span>
                <h3>Closest voting partners in other parties</h3>
              </div>
            </header>
            {profile.crossPartyAlignments.length > 0 ? (
              <div className={styles.alignmentList}>
                {profile.crossPartyAlignments.map((peer) => (
                  <Link href={`/dashboard/legislators/${peer.legislatorId}`} className={styles.alignmentRow} key={peer.membershipId}>
                    <div className={styles.alignmentIdentity}>
                      <strong>{peer.name}</strong>
                      <span>{peer.party} · {peer.district} · {peer.sharedVotes} shared</span>
                    </div>
                    <span className={styles.alignmentScore}>{percent(peer.agreement)}</span>
                  </Link>
                ))}
              </div>
            ) : <p className={styles.note}>No cross-party comparison is available yet.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Official campaign finance records</span>
                <h3 id="campaign-finance">Historical CFB filings (2021–25)</h3>
              </div>
            </header>
            {historicalFilings ? (
              <>
                <p className={styles.note}>
                  The Campaign Finance Board lists {historicalFilings.observedVersions} filing versions
                  {' '}({historicalFilings.originalVersions} original reports and {historicalFilings.amendedVersions} amendments)
                  for this senator's committee. {historicalFilings.downloadedVersions} report-version PDFs have been retrieved.
                  {historicalFilings.downloadedVersions === historicalFilings.observedVersions
                    ? ' Each listed version has an official PDF and an estimated public release date.'
                    : ' Other versions link to the CFB, even if a PDF is unavailable.'}
                  {historicalFilings.officialNameLink === 'documented_official_name_variant'
                    ? ' The CFB uses a longer or shorter version of the senator’s name.'
                    : ''}
                </p>
                <div className={styles.financeList}>
                  {[...historicalFilings.filings].reverse().slice(0, 8).map((filing) => (
                    <div className={styles.financeItem} key={filing.id}>
                      <strong>{officialFilingDisplayTitle(filing)}</strong>
                      <span>{officialFilingReviewLabel(filing) ?? officialFilingStatusLabel(filing.status)}</span>
                          <span>{officialFilingEstimatedAvailabilityLabel(filing)}</span>
                      <a href={filing.url} target="_blank" rel="noreferrer" className={styles.sourceLink}>Open CFB filing ↗</a>
                    </div>
                  ))}
                </div>
                {historicalFilings.observedVersions > 8 ? (
                  <details>
                    <summary className={styles.note}>Show {historicalFilings.observedVersions - 8} earlier indexed versions</summary>
                    <div className={styles.financeList}>
                      {[...historicalFilings.filings].slice(0, -8).reverse().map((filing) => (
                        <div className={styles.financeItem} key={filing.id}>
                          <strong>{officialFilingDisplayTitle(filing)}</strong>
                          <span>{officialFilingReviewLabel(filing) ?? officialFilingStatusLabel(filing.status)}</span>
                          <span>{officialFilingEstimatedAvailabilityLabel(filing)}</span>
                          <a href={filing.url} target="_blank" rel="noreferrer" className={styles.sourceLink}>Open CFB filing ↗</a>
                        </div>
                      ))}
                    </div>
                  </details>
                ) : null}
                <a href={historicalFilings.viewerUrl} target="_blank" rel="noreferrer" className={styles.sourceLink}>
                  View this committee on the CFB website ↗
                </a>
                <p className={styles.note}>
                  Scanned or hard-to-read PDFs still count as official indexed filings. Amendments are
                  separate versions, not extra contributions to add together. The report year alone does
                  not establish when a particular version was public, or whether every required filing is here.
                  Where Board-stamped dates conflict, the later printed date is used only
                  for research review; the original stamp and historical public-by remain unchanged. Estimated available dates are day-level context,
                  respect report disclosure rules, and never silently rewrite existing stored prediction eligibility.
                </p>
              </>
            ) : (
              <p className={styles.note}>
                No historical Senate CFB filing is linked to this legislator in the reviewed 2021–25 inventory.
              </p>
            )}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Campaign finance</span>
                <h3>Recent 2025–26 CFB-derived activity</h3>
              </div>
            </header>
            {finance ? (
              <>
                <p className={styles.note}>{finance.committeeName}</p>
                <div className={styles.financeSummary}>
                  <div>
                    <span>Candidate committee receipts</span>
                    <strong>{money(finance.contributions?.totalAmount)}</strong>
                  </div>
                  <div>
                    <span>Candidate committee spending</span>
                    <strong>{money(finance.expenditures?.totalAmount)}</strong>
                  </div>
                  <div>
                    <span>Independent expenditures</span>
                    <strong>{money(finance.independentExpenditures?.totalAmount)}</strong>
                  </div>
                </div>
                {finance.contributions?.topContributors.length ? (
                  <div className={styles.financeList}>
                    {finance.contributions.topContributors.slice(0, 6).map((item) => (
                      <div className={styles.financeItem} key={`${item.name}-${item.amount}`}>
                        <strong>{item.name}</strong>
                        <span>{money(item.amount)} · {item.count} disclosed receipt{item.count === 1 ? '' : 's'}{item.type ? ` · ${item.type}` : ''}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
                {finance.expenditures?.topPayees.length ? (
                  <>
                    <p className={styles.note}>Top candidate-committee payees</p>
                    <div className={styles.financeList}>
                      {finance.expenditures.topPayees.slice(0, 5).map((item) => (
                        <div className={styles.financeItem} key={`${item.name}-${item.amount}`}>
                          <strong>{item.name}</strong>
                          <span>{money(item.amount)} · {item.count} item{item.count === 1 ? '' : 's'}{item.type ? ` · ${item.type}` : ''}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
                {finance.independentExpenditures?.topSpenders.length ? (
                  <>
                    <p className={styles.note}>Top independent spenders affecting this candidate</p>
                    <div className={styles.financeList}>
                      {finance.independentExpenditures.topSpenders.slice(0, 5).map((item) => (
                        <div className={styles.financeItem} key={`${item.name}-${item.amount}`}>
                          <strong>{item.name}</strong>
                          <span>{money(item.amount)}{item.direction ? ` · ${item.direction}` : ''}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
                <p className={styles.note}>Totals summarize CFB activity, not audited filing balances. Independent spending is by third parties, separate from candidate contributions. A disclosed employer does not mean that employer gave the contribution. Financial context is not evidence of how a legislator will vote.</p>
              </>
            ) : <p className={styles.note}>No 2025–26 finance records available.</p>}
          </section>

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Earlier election cycles</span>
                <h3>Stored prior-cycle finance eligibility (under audit)</h3>
              </div>
            </header>
            {priorCycleFinance.length > 0 ? (
              <div className={styles.financeList}>
                {priorCycleFinance.map((cycle) => (
                  <div className={styles.financeItem} key={cycle.sourceSession}>
                    <strong>{cycle.sourceSession}</strong>
                    <span>
                      {cycle.contributionRows} contribution rows · {money(cycle.contributionAmount)} receipts
                      {' · '}{cycle.expenditureRows} expenditure rows · {money(cycle.expenditureAmount)} spending
                      {' · '}{cycle.independentExpenditureRows} IE rows · {money(cycle.independentExpenditureAmount)}
                    </span>
                    <span>
                      Stored availability labels {cycle.earliestProvenAvailableOn ? 'from ' + date(cycle.earliestProvenAvailableOn) : ''}
                      {cycle.latestProvenAvailableOn ? ' through ' + date(cycle.latestProvenAvailableOn) : ''} · not certified PDF public-by
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className={styles.note}>No earlier finance records meet the current review criteria.</p>
            )}
            <p className={styles.note}>
              Prior-cycle rows stay attached to their original membership and are shown separately from current-cycle totals.
              These amounts use existing stored pre-cutoff eligibility labels, some of which have not passed independent exact filing-version publication verification.
              They are not a certificate that the original or amended PDF was publicly accessible at the historical cutoff. Transaction dates, report dates,
              Board receipts and release floors cannot substitute for a dated exact-version publication proof. This label correction does not modify stored eligibility or forecasts.
            </p>
          </section>

          {profile.unifiedEvidence ? (
            <section className={styles.panel} aria-labelledby="unified-stage2-evidence">
              <header className={styles.panelHeader}>
                <div>
                  <span className={styles.kicker}>Unified evidence contract ({profile.unifiedEvidence.contractVersion})</span>
                  <h3 id="unified-stage2-evidence">Stage 2 evidence coverage</h3>
                </div>
              </header>
              <p className={styles.note}>
                {profile.unifiedEvidence.total.toLocaleString('en-US')} total records ({profile.unifiedEvidence.canonicalDbCount.toLocaleString('en-US')} canonical DB &amp; senate_evidence_v · {profile.unifiedEvidence.verifiedReceiptCount.toLocaleString('en-US')} verified receipts) · shared with forecast shadow inputs.
              </p>
              <div className={styles.financeSummary}>
                <div>
                  <span>Floor &amp; committee votes</span>
                  <strong>{profile.unifiedEvidence.countsByFamily.floor_vote + profile.unifiedEvidence.countsByFamily.committee_vote}</strong>
                </div>
                <div>
                  <span>Authorship, statements &amp; web</span>
                  <strong>{profile.unifiedEvidence.countsByFamily.authorship + profile.unifiedEvidence.countsByFamily.statement + profile.unifiedEvidence.countsByFamily.website}</strong>
                </div>
                <div>
                  <span>Questionnaires, scorecards &amp; roles</span>
                  <strong>{profile.unifiedEvidence.countsByFamily.questionnaire_scorecard + profile.unifiedEvidence.countsByFamily.testimony_role}</strong>
                </div>
                <div>
                  <span>Finance, municipal &amp; context</span>
                  <strong>{profile.unifiedEvidence.countsByFamily.campaign_finance + profile.unifiedEvidence.countsByFamily.municipal + profile.unifiedEvidence.countsByFamily.context}</strong>
                </div>
              </div>
              {profile.unifiedEvidence.recentRecords.length > 0 ? (
                <div className={styles.financeList}>
                  {profile.unifiedEvidence.recentRecords
                    .slice(0, 10)
                    .map((item) => (
                      <div className={styles.financeItem} key={item.key}>
                        <strong>{item.label}</strong>
                        <span>
                          {sourceKind(item.family)}
                          {item.origin === 'verified_receipt' ? ' · verified receipt' : ' · canonical DB'}
                          {item.choice ? ` · ${item.choice.toUpperCase()}` : ''}
                          {item.usableAfter ? ` · ${date(item.usableAfter)}` : ''}
                          {item.sourceUrl ? (
                            <>
                              {' · '}
                              <a href={item.sourceUrl} target="_blank" rel="noreferrer">Source ↗</a>
                            </>
                          ) : null}
                        </span>
                      </div>
                    ))}
                </div>
              ) : null}
              {profile.unifiedEvidence.stage2Receipts?.source === 'bundle' ? (
                <p className={styles.note}>The newest records come from the reviewed file bundle. They are not in the database yet.</p>
              ) : null}
              <p className={styles.note}>
                <Link href={`/dashboard/legislators/${legislatorId}/evidence#unified-stage2`}>
                  Open full unified Stage 2 evidence explorer →
                </Link>
              </p>
            </section>
          ) : (
            <p className={styles.note} role="alert">The unified evidence for this member could not be loaded. Reload to try again.</p>
          )}

          <section className={styles.panel}>
            <header className={styles.panelHeader}>
              <div>
                <span className={styles.kicker}>Service history</span>
                <h3 id="service-history">Recorded legislative terms</h3>
              </div>
            </header>
            <div className={styles.membershipList}>
              {profile.memberships.map((membership) => (
                <div className={styles.membershipRow} key={membership.membershipId}>
                  <strong>{membership.sessionName}</strong>
                  <span>{membership.chamberName} · {membership.party} · District {membership.district}{membership.current ? ' · current' : ''}</span>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}

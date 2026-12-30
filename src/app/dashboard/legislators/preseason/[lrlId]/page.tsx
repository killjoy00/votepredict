import Link from 'next/link';
import {ProjectedGamblingResearchMember} from '@/app/dashboard/gambling/research-coverage';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { archiveParams, certifiedRecountFor, districtFor, DISTRICT_OBSERVATION_DATE, DISTRICT_SOURCE_URL, isIncoming,
  PREVIEW_ARCHIVE_SQL, PREVIEW_DATE, previewRoster, reviewPreviewArchive, groupPolicyObservations, countPoliciesWithoutClearPosition, type ArchiveRow } from '@/legislators/preseason-preview';
import { historicalVotes,HISTORICAL_VOTES_SQL,historicalVoteParams,type HistoricalRow } from '@/legislators/preseason-historical-votes';
import {GOVERNMENT_ORIGINALS_SQL,governmentOriginalParams,reviewGovernmentOriginals} from '@/legislators/preseason-government-originals';
import {OLSON_RETAINED_ORIGINALS_SQL,reviewRetainedOlsonProfile,type OlsonOriginalRow} from '@/legislators/preseason-olson-retained';
import { lookupPreseasonHistoryLink } from '@/legislators/preseason-history-link';
import { educationOriginalHref } from '@/legislators/preseason-education-original';
import {governmentOriginalHref} from '@/legislators/preseason-original-link';
import styles from '../../legislators.module.css';
import preview from '../preview.module.css';
import {OLSON_STATE_ORIGINALS_SQL,olsonStateOriginalParams,type OlsonStateOriginalRow} from '@/legislators/preseason-olson-state-retained';
import {OLSON_GAMBLING_ORIGINALS_SQL,olsonGamblingOriginalParams,type OlsonGamblingOriginalRow} from '@/legislators/preseason-olson-gambling-retained';
import OlsonDecisionBrowser from '../olson-decision-browser';
import {OlsonReviewedDecisions,reviewOlsonForDisplay} from '../olson-reviewed-decisions';
import MinnesotaVoteBrowser from '../minnesota-vote-browser';
import MinnesotaPairedBrowser from '../minnesota-paired-browser';
import {isMinnesotaPairedMember,readMinnesotaPairedVotes,withoutPairedLegacy} from '@/legislators/preseason-minnesota-paired-reader';
import {sampledMinnesotaDisplay,recoveredMinnesotaDisplay,sampledEmptyMessage,hasDisputedTally} from '@/legislators/preseason-minnesota-display';
import {filterUnifiedMinnesotaEvidence,loadProjectedMinnesotaReceipts} from '@/evidence/minnesota-unified-evidence';

export const dynamic='force-dynamic';
const money=(v:number|undefined)=>v===undefined?'Not verified':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
const pct=(v:number|null|undefined)=>typeof v==='number'?(v*100).toFixed(1)+'%':'Not available';
const label=(s:string)=>s.replaceAll('_',' ');

export default async function PreseasonDossier({params,searchParams}:{params:Promise<{lrlId:string}>,searchParams:Promise<{uq?:string,upage?:string}>}) {
  await requireOwner();
  const {lrlId}=await params;
  const member=previewRoster().find(m=>m.lrlId===lrlId);
  if(!member)notFound();
  const district=districtFor(member);
  const certifiedRecount=certifiedRecountFor(member);
  const canonical=await lookupPreseasonHistoryLink(async()=>(await pool.query<{id:string}>(`
    SELECT l.id FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id
    WHERE j.slug='us-mn' AND l.external_key=$1 LIMIT 2
  `,['lrl:'+member.lrlId])).rows);
  // Archive availability is independent of the pinned roster; fail visibly
  // without falling back to leads or claiming zero evidence.
  let archive:ReturnType<typeof reviewPreviewArchive>|undefined;
  try{
    const rows=(await pool.query<ArchiveRow>(PREVIEW_ARCHIVE_SQL,archiveParams(member.lrlId))).rows;
    archive=reviewPreviewArchive(member,rows);
  }catch{
    // Do not disclose database credentials or raw query errors in the UI.
  }
  let history:ReturnType<typeof historicalVotes>|undefined;
  try{
    const rows=(await pool.query<HistoricalRow>(HISTORICAL_VOTES_SQL,historicalVoteParams(member.lrlId))).rows;
    history=historicalVotes(member,rows);
  }catch{
    // This separate receipt inventory must not hide the exact-source dossiers.
  }
  let recovered:ReturnType<typeof reviewGovernmentOriginals>|undefined;
  let expandedOlson:ReturnType<typeof reviewRetainedOlsonProfile>;
  try{
    if(isIncoming(member)){
      const params=governmentOriginalParams(member.lrlId);
      const isOlson=member.lrlId==='15701';
      const rows=(params[0] as string[]).length?(await pool.query<OlsonOriginalRow>(isOlson?OLSON_RETAINED_ORIGINALS_SQL:GOVERNMENT_ORIGINALS_SQL,params)).rows:[];
      recovered=reviewGovernmentOriginals(member,rows);
      if(isOlson){
        const documents=recovered.documents;
        let stateRows:OlsonStateOriginalRow[]=[];
        try{
          stateRows=(await pool.query<OlsonStateOriginalRow>(OLSON_STATE_ORIGINALS_SQL,olsonStateOriginalParams())).rows;
        }catch{
          // Preserve the independently verified prior nine if the state batch is unavailable.
        }
        let gamblingRows:OlsonGamblingOriginalRow[]=[];
        try{gamblingRows=(await pool.query<OlsonGamblingOriginalRow>(OLSON_GAMBLING_ORIGINALS_SQL,olsonGamblingOriginalParams())).rows;}catch{
          // Withhold only the new three-journal batch, retain prior independently bound originals.
        }
        expandedOlson=reviewOlsonForDisplay(()=>reviewRetainedOlsonProfile(member,rows,documents,stateRows,gamblingRows));
      }
    }
  }catch{
    // Never present a source as retained when its independent linkage fails.
  }
  const originalSampleCount=history?.votes.length??0;
  let paired:Awaited<ReturnType<typeof readMinnesotaPairedVotes>>;
  const pairedMember=isIncoming(member)&&isMinnesotaPairedMember(member.lrlId);
  if(pairedMember){
    try{
      paired=await readMinnesotaPairedVotes(pool,member.lrlId);
      if(paired){
        if(history)history={...history,votes:withoutPairedLegacy(member.lrlId,history.votes,paired.votes)};
        if(recovered)recovered={...recovered,choices:withoutPairedLegacy(member.lrlId,recovered.choices,paired.votes)};
      }
    }catch{
      // Preserve existing lower-tier records and mark paired evidence unavailable.
    }
  }
  const educationSource=archive?.policies.find(p=>p.sourceKind==='published_candidate_questionnaire'&&educationOriginalHref(member.lrlId,p.source))?.source;
  const educationHref=educationSource?educationOriginalHref(member.lrlId,educationSource):undefined;
  const projected=await loadProjectedMinnesotaReceipts(pool, 'lrl:'+member.lrlId);
  if(!projected)notFound();
  const unifiedReceipts=projected.summary;
  const search=await searchParams;
  const matches=filterUnifiedMinnesotaEvidence(unifiedReceipts.recentRecords,{
    query:typeof search.uq==='string'?search.uq:'',page:Number(search.upage)||1,pageSize:25,
  });
  const dossierPath='/dashboard/legislators/preseason/'+member.lrlId;
  const pageHref=(page:number)=>dossierPath+'?'+new URLSearchParams({uq:matches.query,upage:String(page)})+'#unified-stage2';
  return (
    <main className={styles.shell}>
      <nav className={preview.nav} aria-label="Workspace navigation">
        <Link prefetch={false} href="/dashboard/legislators/preseason">← 2027 profiles</Link>
        <Link prefetch={false} href="/dashboard/legislators">Legislator directory</Link>
        {canonical.state==='linked'?<Link prefetch={false} href={'/dashboard/legislators/'+canonical.id}>Legislative history</Link>:null}
      </nav>
      <section className={preview.hero}>
        <span className={styles.kicker}>Projected 2027 member</span>
        <h1>{member.name}</h1>
        <p>{member.seat.replace(':',' · District ')} · {member.party} · {isIncoming(member)?'Incoming member':'Returning member'}</p>
        <p>Roster as of {PREVIEW_DATE} · {label(member.basis)} · {label(member.oathDateStatus)}. Not a confirmed seating record.</p>
        <a href={member.sourceUrl} target="_blank" rel="noreferrer">Legislative Reference Library ↗</a>
        {canonical.state==='linked'?<p><Link prefetch={false} href={'/dashboard/legislators/'+canonical.id}>View prior legislative service →</Link></p>:<p>{canonical.state==='unavailable'?'Legislative history link temporarily unavailable.':canonical.state==='ambiguous'?'Legislative history link withheld: identity match is ambiguous.':'No verified link to an existing legislative profile. This does not rule out earlier service.'}</p>}
      </section>
      <nav className={preview.overview} aria-label="Profile sections">
        <a href="#district"><span>Election context</span><strong>{certifiedRecount?`${certifiedRecount.winnerPercent.toFixed(2)}%`:district?.status==='reported_tally'?pct(district.leaderShare):'Unavailable'}</strong><small>{certifiedRecount?'Certified recount result →':'Reported vote share →'}</small></a>
        <a href="#gambling-research"><span>Gambling research</span><strong>13 topics</strong><small>Historical evidence →</small></a>
        <a href="#policy"><span>Policy positions</span><strong>{archive?archive.policies.length:'Unavailable'}</strong><small>Candidate statements →</small></a>
        <a href="#finance"><span>Finance reports</span><strong>{archive?archive.finances.length:'Unavailable'}</strong><small>Official filings →</small></a>
        {unifiedReceipts.total>0?<a href="#unified-stage2"><span>Unified Stage 2 receipts</span><strong>{unifiedReceipts.total}</strong><small>Verified cross-module records →</small></a>:null}
        {pairedMember?<a href="#paired-votes"><span>Paired historical votes</span><strong>{paired?paired.votes.length:'Unavailable'}</strong><small>Reviewed historical questions →</small></a>:null}
        <a href="#prior-votes"><span>{originalSampleCount>(history?.votes.length??0)?'Additional sampled votes':'Prior votes'}</span><strong>{history?history.votes.length:'Unavailable'}</strong><small>Sampled voting records →</small></a>
        {isIncoming(member)?<a href="#government-originals"><span>Recovered originals</span><strong>{recovered?recovered.houseDocuments+recovered.documents.length:'Unavailable'}</strong><small>Retained source documents →</small></a>:null}
      </nav>
      <section id="district" className={preview.panel}>
        <span className={styles.kicker}>Election and district context</span>
        <h2>{certifiedRecount?'2026 certified recount district results':'2026 reported district results'}</h2>
        {certifiedRecount?(
          <>
            <div className={preview.metrics}>
              <div><span>Certified winner vote share</span><strong>{certifiedRecount.winnerPercent.toFixed(2)}%</strong><small>{certifiedRecount.winnerVotes.toLocaleString('en-US')} votes ({certifiedRecount.winner})</small></div>
              <div><span>Total district votes</span><strong>{certifiedRecount.totalVotes.toLocaleString('en-US')}</strong><small>{certifiedRecount.candidates.length} ballot lines</small></div>
              <div><span>Certified recount margin</span><strong>+{certifiedRecount.marginVotes.toLocaleString('en-US')} votes</strong><small>{certifiedRecount.marginPercent.toFixed(4)} pp over {certifiedRecount.runnerUp ?? 'runner-up'}</small></div>
            </div>
            <p className={preview.note}>State Canvassing Board certified recount result (canvassed {certifiedRecount.canvassedOn}, recount completed {certifiedRecount.recountCompletedOn}). SHA-256: <code>{certifiedRecount.sourceSha256.slice(0,12)}</code></p>
            <a href={certifiedRecount.sourceUrl} target="_blank" rel="noreferrer">Open official MN SOS certified results file ↗</a>
          </>
        ):district?.status==='reported_tally'?(
          <>
            <div className={preview.metrics}>
              <div><span>Reported candidate vote share</span><strong>{pct(district.leaderShare)}</strong><small>{district.leaderVotes?.toLocaleString('en-US')} candidate votes</small></div>
              <div><span>Reported district votes</span><strong>{district.totalVotes?.toLocaleString('en-US')??'—'}</strong><small>{district.namedCandidateCount} named candidates</small></div>
              <div><span>Margin over named opponent</span><strong>{typeof district.namedOpponentMarginPercentagePoints==='number'?district.namedOpponentMarginPercentagePoints.toFixed(1)+' pp':'—'}</strong><small>{district.uncontested?'No named opponent':'Reported, not certified'}</small></div>
            </div>
            <p className={preview.note}>District results as reported on {DISTRICT_OBSERVATION_DATE}; final certification is not verified here.</p>
            <a href={DISTRICT_SOURCE_URL} target="_blank" rel="noreferrer">Open official district-results source ↗</a>
          </>
        ):(
          <>
            <p>Reported result unavailable: {district?.reason?label(district.reason):'no reviewed result available'}.</p>
            <p className={preview.note}>District results as reported on {DISTRICT_OBSERVATION_DATE}; final certification is not verified here.</p>
            <a href={DISTRICT_SOURCE_URL} target="_blank" rel="noreferrer">Open official district-results source ↗</a>
          </>
        )}
      </section>
      <section id="gambling-research" className={preview.panel}><span className={styles.kicker}>Historical research · reference only</span><h2>Gambling evidence</h2><ProjectedGamblingResearchMember id={member.lrlId} seat={member.seat} party={member.party}/><p><Link prefetch={false} href={'/dashboard/gambling?view=members&session=2027-2028-projected&q='+encodeURIComponent(member.name)}>Open gambling member research →</Link></p></section>
      {!archive?<>
        <section id="policy" className={preview.panel}><h2>Candidate policy records temporarily unavailable</h2><p>Reviewed candidate statements could not be loaded. This does not imply a position.</p></section>
        <section id="finance" className={preview.panel}><h2>Campaign finance temporarily unavailable</h2><p>Official filing reviews could not be loaded. Amounts are unknown, not zero.</p></section>
      </>:(
        <>
          <section id="policy" className={preview.panel}>
            <span className={styles.kicker}>Reviewed candidate statements</span>
            <h2>Candidate policy positions</h2>
            <p>Statements and questionnaire answers attributed to the candidate. They are not legislative votes or model inputs.</p>
            {!archive.policies.length?<p>No reviewed statements available. This does not imply a position.</p>:(
              <>
                <div className={preview.metrics}>
                  <div><span>Reviewed statements</span><strong>{archive.policies.length}</strong><small>Separate source statements</small></div>
                  <div><span>Topics covered</span><strong>{new Set(archive.policies.map(p=>p.topic)).size}</strong><small>Distinct topics</small></div>
                  <div><span>No clear position</span><strong>{countPoliciesWithoutClearPosition(archive.policies)}</strong><small>Mixed, general or undecided statements</small></div>
                </div>
                {groupPolicyObservations(archive.policies).map(group=>(
                  <section key={group.kind} className={preview.records}>
                    <h3>{group.label} ({group.count})</h3>
                    {group.topics.map((topic,index)=>(
                      <details key={topic.topic} className={preview.record} open={index===0}>
                        <summary><strong>{label(topic.topic)}</strong> · {topic.observations.length} statement(s)</summary>
                        {topic.observations.map(item=>(
                          <article key={item.key}>
                            <p><strong>{item.nonDirectional?'No clear position':label(item.direction)}</strong>{item.paraphrase?' · '+item.paraphrase:''}</p>
                            {item.clarification?<p><strong>Review note:</strong> {item.clarification}</p>:null}
                            {item.exactQuote?<p><q>{item.exactQuote}</q></p>:null}
                            <p className={preview.note}>Source: {item.locator} · Observed {item.observedAt.slice(0,10)} · Reviewed {item.reviewedOn.slice(0,10)}</p>
                            <a href={item.source} target="_blank" rel="noreferrer">Publisher source ↗</a>
                            {educationHref&&educationSource===item.source&&item.sourceKind==='published_candidate_questionnaire'?<p><a href={educationHref}>Open verified retained PDF (owner only)</a></p>:null}
                            {item.homepageSource?<p className={preview.note}>Attribution verified via <a href={item.homepageSource} target="_blank" rel="noreferrer">campaign website</a>.</p>:null}
                            {item.filingProof?<p className={preview.note}>Campaign domain verified in the <a href={item.filingProof.url} target="_blank" rel="noreferrer">state candidate filings</a> for District 13B.</p>:null}
                            <details className={preview.note}><summary>Source verification details</summary><p>Original SHA-256: <code>{item.bodySha}</code></p><p>Review SHA-256: <code>{item.reviewSha}</code></p><p>Review status: {label(item.reviewStatus)}</p></details>
                          </article>
                        ))}
                      </details>
                    ))}
                  </section>
                ))}
              </>
            )}
          </section>
          <section id="finance" className={preview.panel}>
            <span className={styles.kicker}>Official filings</span>
            <h2>Campaign finance</h2>
            {!archive.finances.length?<p>No verified filings available.</p>:(
              <div className={preview.records}>{archive.finances.map(item=>(
                <article key={item.key} className={preview.record}>
                  <h3>Candidate committee {item.registration}</h3>
                  <p>{item.filingVersion??'Filing version unavailable'}</p>
                  <div className={preview.metrics}>
                    <div><span>Reported receipts</span><strong>{money(item.receiptsCents)}</strong><small>Total from filing</small></div>
                    <div><span>Reported expenditures &amp; disbursements</span><strong>{money(item.detail?.disbursementsCents)}</strong><small>Cash, unpaid bills and in-kind</small></div>
                    <div><span>Ending cash balance</span><strong>{money(item.detail?.endingCashCents)}</strong><small>Verified against filing</small></div>
                    <div><span>Reported outstanding loan balance</span><strong>{money(item.detail?.reportedLoansCents)}</strong><small>Reported total, not independently audited</small></div>
                  </div>
                  {item.detail?<details className={preview.note}>
                    <summary>Filing details and verification</summary>
                    <p>Cash receipts: {money(item.detail.cashReceiptsCents)} · In-kind receipts: {money(item.detail.inKindReceiptsCents)}</p>
                    <p>Cash disbursements: {money(item.detail.cashDisbursementsCents)} · Unpaid bills: {money(item.detail.unpaidBillsCents)} · In-kind disbursements: {money(item.detail.inKindDisbursementsCents)}</p>
                    <p>Beginning cash: {money(item.detail.beginningCashCents)} · Reviewed: {item.detail.reviewedAt.slice(0,10)}</p>
                    <p>Review SHA-256: <code>{item.detail.key}</code></p>
                  </details>:<p className={preview.note}>Additional totals have not been verified. Missing amounts are unknown, not zero.</p>}
                  <p>Coverage: {item.periodStart??'Unknown'} to {item.periodEnd??'Unknown'} · Board received {item.received??'Unknown'} · Observed {item.observedAt.slice(0,10)}</p>
                  <a href={item.reportUrl} target="_blank" rel="noreferrer">Open official filing ↗</a>
                  <details className={preview.note}><summary>PDF verification details</summary><code>{item.bodySha}</code></details>
                </article>
              ))}</div>
            )}
            <p className={preview.note}>Totals are verified against the filing, not independently audited transactions. Filing dates do not establish public release dates. Finance records do not establish policy positions.</p>
          </section>
          {archive.held?<p className={preview.note}>{archive.held} record(s) excluded because identity or source verification is incomplete.</p>:null}
        </>
      )}
          {pairedMember?<section id="paired-votes" className={preview.panel}>
            <span className={styles.kicker}>Paired historical originals · reference only</span>
            <h2>Reviewed Minnesota House voting records</h2>
            {!paired?<p>Paired evidence is temporarily unavailable. The separate lower-tier records below may still be available.</p>:<>
              <div className={preview.metrics}>
                <div><span>Exact retained pairs</span><strong>{paired.votes.length} / {paired.planned}</strong><small>Planned frozen candidates, not all prior votes</small></div>
                <div><span>Prior strong / reviewed staged</span><strong>{paired.votes.filter(v=>v.priorSemantic==='prior-strong').length} / {paired.votes.filter(v=>v.priorSemantic==='reviewed-staged').length}</strong><small>Inherited review scopes, not new independent certification</small></div>
              </div>
              <p className={preview.note}>Each named choice is bound to an exact retained roll-call and journal original, the previously reviewed question and outcome, and the accepted receipt checkpoint. Publisher vote date is shown; legislative sitting date may differ. These are historical reference records, not forecasts, current policy positions, or newly admitted official votes. Exact canonical overlaps are removed from the lower-tier lists; remaining lower-tier records can still overlap one another.</p>
              <MinnesotaPairedBrowser records={paired.votes} memberId={member.lrlId}/>
            </>}
          </section>:null}
          <section id="prior-votes" className={preview.panel}>
            <span className={styles.kicker}>Sampled historical House votes</span>
            <h2>Prior legislative voting records</h2>
            {!history?<p>Prior voting records are temporarily unavailable.</p>:!history.votes.length?<p>{sampledEmptyMessage(originalSampleCount)}</p>:(
              <>
                <div className={preview.metrics}>
                  <div><span>Reviewed prior votes</span><strong>{history.votes.length}</strong><small>Sampled prior sessions only</small></div>
                  <div><span>Recorded Yes / No</span><strong>{history.votes.filter(v=>v.choice==='yea').length} / {history.votes.filter(v=>v.choice==='nay').length}</strong><small>Not a voting rate or a forecast</small></div>
                </div>
                <MinnesotaVoteBrowser records={sampledMinnesotaDisplay(history.votes)} evidenceKind="sampled"/>
              </>
            )}
            {history?.held?<p className={preview.note}>{history.held} historical record(s) excluded by source or duplicate checks.</p>:null}
            <p className={preview.note}>These sampled records are for reference only; the original capture retained only checksums. Earlier motion and action-type labels are withheld because source review found cross-roll attribution errors. Recovered originals, where available, appear separately below. They are excluded from official vote totals and forecasting.</p>
          </section>
          {isIncoming(member)?<section id="government-originals" className={preview.panel}>
            <span className={styles.kicker}>Historical government sources</span>
            <h2>Recovered original voting records</h2>
            {!recovered?<p>Original verification is temporarily unavailable.</p>:<>
              <p>{recovered.choices.length} existing named Minnesota House choices from the legacy collection of {recovered.houseDocuments} retained source document(s). These can overlap the sampled historical records above; do not add the counts. Zero reviewed choices does not mean no prior service.</p>
              <p className={preview.note}>The named choice and date match the retained roll call.{recovered.choices.some(v=>hasDisputedTally(member.lrlId,v.key))?' The House journal gives a different tally for SF4062 on page 12416, so that tally is withheld.':''} Exact motion text, substantive topic and outcome require further review. These records are excluded from forecasts.</p>
              <MinnesotaVoteBrowser records={recoveredMinnesotaDisplay(recovered.choices)} evidenceKind="recovered" originalMemberId={member.lrlId}/>
              <h3>Retained government source documents</h3>
              {!recovered.documents.length?<p>No retained reviewed-source originals available for this category.</p>:recovered.documents.map(d=><details className={preview.record} key={d.sourceUrl}><summary><strong>{d.publisher}</strong> · Pages {d.pages.join('–')}</summary>
                <p><a href={d.sourceUrl} target="_blank" rel="noreferrer">Official source ↗</a> · <a href={governmentOriginalHref(member.lrlId,d.receiptSha)}>Download verified retained PDF (owner only)</a> · {label(d.purpose)}. Source acquisition only; no individual choice or complete service claim is inferred.</p>
                <p className={preview.note}>Original SHA-256: <code>{d.bodySha}</code> · Receipt SHA-256: <code>{d.receiptSha}</code></p>
              </details>)}
              {recovered.held?<p className={preview.note}>{recovered.held} source record(s) excluded by provenance or duplicate checks.</p>:null}
            </>}
            {member.lrlId==='15701'?<OlsonReviewedDecisions result={expandedOlson} noteClassName={preview.note}
              renderDecisions={records=><OlsonDecisionBrowser records={records} originalMemberId={member.lrlId}/>}/>:null}
          </section>:null}
          {unifiedReceipts.total>0?<section id="unified-stage2" className={preview.panel}>
            <span className={styles.kicker}>Unified Stage 2 contract ({unifiedReceipts.contractVersion})</span>
            <h2>Verified Stage 2 evidence receipts</h2>
            <p className={preview.note}>Search the sources shared with the forecast readers. Reviewed campaign and questionnaire records are for research only and carry no forecast weight.</p>
            {'archiveUnavailable' in projected && projected.archiveUnavailable ? <p role="status">Policy archive unavailable in search. Other verified records are still shown.</p> : null}
            <div className={preview.metrics}>
              <div><span>Total verified receipts</span><strong>{unifiedReceipts.total}</strong><small>Deduplicated across sources</small></div>
              <div><span>Floor &amp; committee rolls</span><strong>{unifiedReceipts.countsByFamily.floor_vote+unifiedReceipts.countsByFamily.committee_vote}</strong><small>Official verified rolls</small></div>
              <div><span>Authorship, statements &amp; web</span><strong>{unifiedReceipts.countsByFamily.authorship+unifiedReceipts.countsByFamily.statement+unifiedReceipts.countsByFamily.website}</strong><small>Direct &amp; archived records</small></div>
              <div><span>Finance, questionnaires &amp; local</span><strong>{unifiedReceipts.countsByFamily.campaign_finance+unifiedReceipts.countsByFamily.questionnaire_scorecard+unifiedReceipts.countsByFamily.municipal}</strong><small>CFB, questionnaires &amp; municipal</small></div>
            </div>
            <form method="get" action={dossierPath+'#unified-stage2'}>
              <label>Search verified receipts <input name="uq" type="search" maxLength={120} defaultValue={matches.query} /></label>{' '}
              <button type="submit">Search</button>{' '}<Link prefetch={false} href={dossierPath+'#unified-stage2'}>Reset</Link>
            </form>
            <p>{matches.total} matching receipts · Page {matches.page} of {matches.pageCount}</p>
            {matches.pageCount>1 && <nav aria-label="Verified receipt pages">
              {matches.page>1 && <Link prefetch={false} href={pageHref(matches.page-1)}>← Previous</Link>}{' '}
              {matches.page<matches.pageCount && <Link prefetch={false} href={pageHref(matches.page+1)}>Next →</Link>}
            </nav>}
            {matches.rows.map(item=>(
              <details className={preview.record} key={item.key}>
                <summary><strong>{item.label}</strong> · {label(item.family)}{item.choice?' · '+item.choice.toUpperCase():''}</summary>
                {item.excerpt?<p>{item.excerpt}</p>:null}
                <p className={preview.note}>Usable after: {item.usableAfter?item.usableAfter.slice(0,10):'Not recorded'}{item.sourceUrl?<> · <a href={item.sourceUrl} target="_blank" rel="noreferrer">Verified source ↗</a></>:null}</p>
              </details>
            ))}
          </section>:null}
    </main>
  );
}

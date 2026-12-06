import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { archiveParams, districtFor, DISTRICT_OBSERVATION_DATE, DISTRICT_SOURCE_URL, isIncoming,
  PREVIEW_ARCHIVE_SQL, PREVIEW_DATE, previewRoster, reviewPreviewArchive, groupPolicyObservations, type ArchiveRow } from '@/legislators/preseason-preview';
import { historicalVotes,HISTORICAL_VOTES_SQL,historicalVoteParams,type HistoricalRow } from '@/legislators/preseason-historical-votes';
import {GOVERNMENT_ORIGINALS_SQL,governmentOriginalParams,reviewGovernmentOriginals,type GovernmentOriginalRow} from '@/legislators/preseason-government-originals';
import { lookupPreseasonHistoryLink } from '@/legislators/preseason-history-link';
import { educationOriginalHref } from '@/legislators/preseason-education-original';
import styles from '../../legislators.module.css';
import preview from '../preview.module.css';

export const dynamic='force-dynamic';
const money=(v:number|undefined)=>v===undefined?'Not verified':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
const pct=(v:number|null|undefined)=>typeof v==='number'?(v*100).toFixed(1)+'%':'Not available';
const label=(s:string)=>s.replaceAll('_',' ');

export default async function PreseasonDossier({params}:{params:Promise<{lrlId:string}>}) {
  await requireOwner();
  const {lrlId}=await params;
  const member=previewRoster().find(m=>m.lrlId===lrlId);
  if(!member)notFound();
  const district=districtFor(member);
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
  try{
    if(isIncoming(member)){
      const params=governmentOriginalParams(member.lrlId);
      const rows=(params[0] as string[]).length?(await pool.query<GovernmentOriginalRow>(GOVERNMENT_ORIGINALS_SQL,params)).rows:[];
      recovered=reviewGovernmentOriginals(member,rows);
    }
  }catch{
    // Never present a source as retained when its independent linkage fails.
  }
  const educationSource=archive?.policies.find(p=>p.sourceKind==='published_candidate_questionnaire'&&educationOriginalHref(member.lrlId,p.source))?.source;
  const educationHref=educationSource?educationOriginalHref(member.lrlId,educationSource):undefined;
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
        <a href="#district"><span>Election context</span><strong>{district?.status==='reported_tally'?pct(district.leaderShare):'Unavailable'}</strong><small>Reported vote share →</small></a>
        <a href="#policy"><span>Policy positions</span><strong>{archive?archive.policies.length:'Unavailable'}</strong><small>Candidate statements →</small></a>
        <a href="#finance"><span>Finance reports</span><strong>{archive?archive.finances.length:'Unavailable'}</strong><small>Official filings →</small></a>
        <a href="#prior-votes"><span>Prior votes</span><strong>{history?history.votes.length:'Unavailable'}</strong><small>Sampled voting records →</small></a>
        {isIncoming(member)?<a href="#government-originals"><span>Recovered originals</span><strong>{recovered?recovered.houseDocuments+recovered.documents.length:'Unavailable'}</strong><small>Retained source documents →</small></a>:null}
      </nav>
      <section id="district" className={preview.panel}>
        <span className={styles.kicker}>Election and district context</span>
        <h2>2026 reported district results</h2>
        {district?.status==='reported_tally'?(
          <div className={preview.metrics}>
            <div><span>Reported candidate vote share</span><strong>{pct(district.leaderShare)}</strong><small>{district.leaderVotes?.toLocaleString('en-US')} candidate votes</small></div>
            <div><span>Reported district votes</span><strong>{district.totalVotes?.toLocaleString('en-US')??'—'}</strong><small>{district.namedCandidateCount} named candidates</small></div>
            <div><span>Margin over named opponent</span><strong>{typeof district.namedOpponentMarginPercentagePoints==='number'?district.namedOpponentMarginPercentagePoints.toFixed(1)+' pp':'—'}</strong><small>{district.uncontested?'No named opponent':'Reported, not certified'}</small></div>
          </div>
        ):<p>Reported result unavailable: {district?.reason?label(district.reason):'no reviewed result available'}.</p>}
        <p className={preview.note}>District results as reported on {DISTRICT_OBSERVATION_DATE}; final certification is not verified here.</p>
        <a href={DISTRICT_SOURCE_URL} target="_blank" rel="noreferrer">Open official district-results source ↗</a>
      </section>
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
                  <div><span>No clear position</span><strong>{archive.policies.filter(p=>p.nonDirectional).length}</strong><small>Mixed or general statements</small></div>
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
          <section id="prior-votes" className={preview.panel}>
            <span className={styles.kicker}>Sampled historical House votes</span>
            <h2>Prior legislative voting records</h2>
            {!history?<p>Prior voting records are temporarily unavailable.</p>:!history.votes.length?<p>No reviewed historical votes available. Earlier service or votes may be missing.</p>:(
              <>
                <div className={preview.metrics}>
                  <div><span>Reviewed prior votes</span><strong>{history.votes.length}</strong><small>Sampled prior sessions only</small></div>
                  <div><span>Recorded Yes / No</span><strong>{history.votes.filter(v=>v.choice==='yea').length} / {history.votes.filter(v=>v.choice==='nay').length}</strong><small>Not a voting rate or a forecast</small></div>
                </div>
                {Array.from(new Set(history.votes.map(v=>v.priorSession))).map(session=>(
                  <details className={preview.record} key={session}>
                    <summary><strong>House {session}</strong> · {history.votes.filter(v=>v.priorSession===session).length} named records</summary>
                    <div className={preview.records}>{history.votes.filter(v=>v.priorSession===session).map(v=>(
                      <article key={v.key} className={preview.record}>
                        <h3>{v.billIdentifier} · {v.choice==='yea'?'Yes':'No'}</h3>
                        <p className={preview.note}>{v.occurredOn} · Prior district {v.priorDistrict} · Printed name {v.sourceName} · Journal page {v.journalPage} · Printed tally {v.yeaCount} Yes / {v.nayCount} No</p>
                        <p className={preview.note}>Question, action type and outcome not independently verified. Do not infer passage or a policy position from this named choice.</p>
                        <p><a href={v.sourceUrl} target="_blank" rel="noreferrer">Open official historical roll call ↗</a> · <a href={v.identityUrl} target="_blank" rel="noreferrer">LRL prior-service identity ↗</a></p>
                        <details className={preview.note}><summary>Source verification details</summary>
                          <p>Earlier observed source checksum: <code>{v.bodySha}</code></p><p>Observed {v.observedAt}</p>
                          <p>Document checksum: <code>{v.documentSha}</code></p><p>Review checksum: <code>{v.reviewSha}</code></p><p>Collection checksum: <code>{v.manifestSha}</code></p>
                        </details>
                      </article>
                    ))}</div>
                  </details>
                ))}
              </>
            )}
            {history?.held?<p className={preview.note}>{history.held} historical record(s) excluded by source or duplicate checks.</p>:null}
            <p className={preview.note}>These sampled records are for reference only; the original capture retained only checksums. Earlier motion and action-type labels are withheld because source review found cross-roll attribution errors. Recovered originals, where available, appear separately below. They are excluded from official vote totals and forecasting.</p>
          </section>
          {isIncoming(member)?<section id="government-originals" className={preview.panel}>
            <span className={styles.kicker}>Historical government sources</span>
            <h2>Recovered original voting records</h2>
            {!recovered?<p>Original verification is temporarily unavailable.</p>:<>
              <p>{recovered.choices.length} existing named Minnesota House choices replayed against {recovered.houseDocuments} retained source document(s). These can overlap the sampled historical records above; do not add the counts. Zero reviewed choices does not mean no prior service.</p>
              <p className={preview.note}>Named choice, date and printed tally matched. Exact motion text, substantive topic and outcome require further review; no forecasting use.</p>
              {recovered.choices.map(v=><details className={preview.record} key={v.key}><summary><strong>{v.bill} · {v.choice==='yea'?'Yes':'No'}</strong> · {v.date}</summary>
                <p>{v.session} · Minnesota House {v.district} · Historical party {v.party} · Journal page {v.page} · Printed tally {v.yeas} Yes / {v.nays} No</p>
                <p><a href={v.sourceUrl} target="_blank" rel="noreferrer">Official roll call ↗</a> · {v.exactByteMatch?'Original matches earlier checksum':'Publisher response changed; named choice replay matched'}</p>
                <p className={preview.note}>Original SHA-256: <code>{v.bodySha}</code> · Receipt SHA-256: <code>{v.receiptSha}</code></p>
              </details>)}
              {member.lrlId==='15701'?<><h3>Reviewed Michigan House votes</h3>
              <p>Historical district 55 · Republican · 2011–12. These are historical questions, not 2027 positions.</p>
              {recovered.michiganReviewUnavailable?<p>Michigan question review is temporarily unavailable.</p>:<p>{recovered.michiganChoices.length} of {recovered.michiganReviewedCount} reviewed individual floor choices linked to exact retained originals.{recovered.michiganWithheld?' '+recovered.michiganWithheld+' reviewed choice(s) withheld pending source or provenance checks.':''} This is a bounded review, not complete legislative service.</p>}
              {recovered.michiganChoices.map(v=><details className={preview.record} key={v.key}><summary><strong>{v.bill} · {v.choice==='yea'?'Yes':'No'}</strong> · {v.date} · {v.questionKind}</summary>
                <p>{v.question} · {v.topic}</p><p>Roll {v.roll} · Printed tally {v.yeas} Yes / {v.nays} No · {v.outcome} · Journal {v.journalNumber}, pages {v.firstPrintedPage}–{v.lastPrintedPage}</p>
                <p><a href={v.sourceUrl+'#page='+v.firstPdfPage} target="_blank" rel="noreferrer">Official named roll call ↗</a></p>
                <p className={preview.note}>Exact retained original SHA-256: <code>{v.bodySha256}</code> · Receipt SHA-256: <code>{v.receiptSha}</code>. Question and topic are reviewed paraphrases; not a vote on every provision or a current position. No forecasting use.</p>
              </details>)}</>:null}
              <h3>Retained government source documents</h3>
              {!recovered.documents.length?<p>No retained reviewed-source originals available for this category.</p>:recovered.documents.map(d=><details className={preview.record} key={d.sourceUrl}><summary><strong>{d.publisher}</strong> · Pages {d.pages.join('–')}</summary>
                <p><a href={d.sourceUrl} target="_blank" rel="noreferrer">Official source ↗</a> · {label(d.purpose)}. Source acquisition only; no individual choice or complete service claim is inferred.</p>
                <p className={preview.note}>Original SHA-256: <code>{d.bodySha}</code> · Receipt SHA-256: <code>{d.receiptSha}</code></p>
              </details>)}
              {recovered.held?<p className={preview.note}>{recovered.held} source record(s) excluded by provenance or duplicate checks.</p>:null}
            </>}
          </section>:null}
    </main>
  );
}

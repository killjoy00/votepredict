import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import { archiveParams, districtFor, DISTRICT_OBSERVATION_DATE, DISTRICT_SOURCE_URL, isIncoming,
  PREVIEW_ARCHIVE_SQL, PREVIEW_DATE, previewRoster, reviewPreviewArchive, groupPolicyObservations, type ArchiveRow } from '@/legislators/preseason-preview';
import { historicalVotes,HISTORICAL_VOTES_SQL,historicalVoteParams,type HistoricalRow } from '@/legislators/preseason-historical-votes';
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
  const canonical=(await pool.query<{id:string}>(`
    SELECT l.id FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id
    WHERE j.slug='us-mn' AND l.external_key=$1
  `,['lrl:'+member.lrlId])).rows[0];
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
  return (
    <main className={styles.shell}>
      <nav className={preview.nav} aria-label="Workspace navigation">
        <Link href="/dashboard/legislators/preseason">← 2027 preview</Link>
        <Link href="/dashboard/legislators">Legislator directory</Link>
        {canonical?<Link href={'/dashboard/legislators/'+canonical.id}>Existing person profile</Link>:null}
      </nav>
      <section className={preview.hero}>
        <span className={styles.kicker}>Projected 2027 membership · not sworn-in</span>
        <h1>{member.name}</h1>
        <p>{member.seat.replace(':',' · District ')} · {member.party} · {isIncoming(member)?'Incoming research cohort':'Continuing research cohort'}</p>
        <p>Roster observation: {PREVIEW_DATE} · {label(member.basis)} · {label(member.oathDateStatus)}. Not a confirmed active membership.</p>
        <a href={member.sourceUrl} target="_blank" rel="noreferrer">Open linked Legislative Reference Library identity ↗</a>
        {canonical?<p><Link href={'/dashboard/legislators/'+canonical.id}>Browse existing legislative history by exact LRL identity →</Link></p>:<p>No canonical person record is currently linked by exact LRL identity. The preview does not create one.</p>}
      </section>
      <nav className={preview.overview} aria-label="Dossier sections">
        <a href="#district"><span>Election context</span><strong>{district?.status==='reported_tally'?pct(district.leaderShare):'Unavailable'}</strong><small>Reported vote share →</small></a>
        <a href="#policy"><span>Policy observations</span><strong>{archive?archive.policies.length:'Unavailable'}</strong><small>Reviewed source statements →</small></a>
        <a href={archive?"#finance":"#policy"}><span>Finance reports</span><strong>{archive?archive.finances.length:'Unavailable'}</strong><small>Displayable official filings →</small></a>
        <a href="#prior-votes"><span>Historical receipts</span><strong>{history?history.votes.length:'Unavailable'}</strong><small>Sampled prior votes →</small></a>
      </nav>
      <section id="district" className={preview.panel}>
        <span className={styles.kicker}>Election and district context</span>
        <h2>2026 reported district results</h2>
        {district?.status==='reported_tally'?(
          <div className={preview.metrics}>
            <div><span>Reported candidate vote share</span><strong>{pct(district.leaderShare)}</strong><small>{district.leaderVotes?.toLocaleString('en-US')} candidate votes</small></div>
            <div><span>Reported district votes</span><strong>{district.totalVotes?.toLocaleString('en-US')??'—'}</strong><small>{district.namedCandidateCount} named candidates</small></div>
            <div><span>Named opponent margin</span><strong>{typeof district.namedOpponentMarginPercentagePoints==='number'?district.namedOpponentMarginPercentagePoints.toFixed(1)+' pp':'—'}</strong><small>{district.uncontested?'No named opponent':'Reported snapshot, not certified'}</small></div>
          </div>
        ):<p>Reported tally withheld: {district?.reason?label(district.reason):'no matching reviewed record'}. No estimate is substituted.</p>}
        <p className={preview.note}>Official downloadable district results observed {DISTRICT_OBSERVATION_DATE}; final certified tallies are not established by this checkpoint. Vote share is district election context, not a forecast or policy measure.</p>
        <a href={DISTRICT_SOURCE_URL} target="_blank" rel="noreferrer">Open official district-results source ↗</a>
      </section>
      {!archive?<section id="policy" className={preview.panel}><h2>Archived research temporarily unavailable</h2><p>The roster and district checkpoint are still available. The archive could not be read or exceeded its display integrity limit. No zero-coverage claim is made.</p></section>:(
        <>
          <section id="policy" className={preview.panel}>
            <span className={styles.kicker}>Exact-source reviewed · non-serving</span>
            <h2>Candidate policy observations</h2>
            <p>Exact-source reviewed candidate statements and questionnaire responses. These are attributed policy observations, not legislative votes, independent corroboration, or admitted model evidence. Repeated topics are separate source observations, not votes or independent positions.</p>
            {!archive.policies.length?<p>No matching exact-reviewed observations are displayable in this preview. Other archive leads or held reviews may exist; absence is not a candidate position.</p>:(
              <>
                <div className={preview.metrics}>
                  <div><span>Reviewed observations</span><strong>{archive.policies.length}</strong><small>Separate source statements</small></div>
                  <div><span>Distinct reviewed topics</span><strong>{new Set(archive.policies.map(p=>p.topic)).size}</strong><small>Exact stored topic labels</small></div>
                  <div><span>Non-directional observations</span><strong>{archive.policies.filter(p=>p.nonDirectional).length}</strong><small>Conflict, general context or no proposal</small></div>
                </div>
                {groupPolicyObservations(archive.policies).map(group=>(
                  <section key={group.kind} className={preview.records}>
                    <h3>{group.label} ({group.count})</h3>
                    {group.topics.map((topic,index)=>(
                      <details key={topic.topic} className={preview.record} open={index===0}>
                        <summary><strong>{label(topic.topic)}</strong> · {topic.observations.length} source observation(s)</summary>
                        {topic.observations.map(item=>(
                          <article key={item.key}>
                            <p><strong>{item.nonDirectional?'Non-directional — no position inferred':label(item.direction)}</strong>{item.paraphrase?' · '+item.paraphrase:''}</p>
                            {item.clarification?<p><strong>Review qualification:</strong> {item.clarification}</p>:null}
                            <p className={preview.note}>Source locator: {item.locator} · Observed {item.observedAt.slice(0,10)} · Reviewed {item.reviewedOn.slice(0,10)}</p>
                            <a href={item.source} target="_blank" rel="noreferrer">Open original publisher ↗</a>
                            {item.homepageSource?<p className={preview.note}>Attribution verified via <a href={item.homepageSource} target="_blank" rel="noreferrer">separate named campaign homepage</a>.</p>:null}
                            <details className={preview.note}><summary>Source and review provenance</summary><p>Original SHA-256: <code>{item.bodySha}</code></p><p>Review SHA-256: <code>{item.reviewSha}</code></p><p>Review status: {label(item.reviewStatus)}</p></details>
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
            <span className={styles.kicker}>Official report inventory · non-serving</span>
            <h2>Campaign-finance reports</h2>
            {!archive.finances.length?<p>No matching report receipt is displayable. This is not evidence of no filing or contributions.</p>:(
              <div className={preview.records}>{archive.finances.map(item=>(
                <article key={item.key} className={preview.record}>
                  <h3>Candidate committee {item.registration}</h3>
                  <div className={preview.metrics}>
                    <div><span>Reported receipts</span><strong>{money(item.receiptsCents)}</strong><small>Arithmetic-verified printed total</small></div>
                    <div><span>Reported expenditures &amp; disbursements</span><strong>{money(item.detail?.disbursementsCents)}</strong><small>Cash, unpaid bills and in-kind</small></div>
                    <div><span>Ending cash balance</span><strong>{money(item.detail?.endingCashCents)}</strong><small>Verified cash equation</small></div>
                    <div><span>Reported outstanding loan balance</span><strong>{money(item.detail?.reportedLoansCents)}</strong><small>Printed aggregate, not audited debt schedule</small></div>
                  </div>
                  {item.detail?<details className={preview.note}>
                    <summary>Verified report components and review lineage</summary>
                    <p>Cash receipts: {money(item.detail.cashReceiptsCents)} · In-kind receipts: {money(item.detail.inKindReceiptsCents)}</p>
                    <p>Cash disbursements: {money(item.detail.cashDisbursementsCents)} · Unpaid bills: {money(item.detail.unpaidBillsCents)} · In-kind disbursements: {money(item.detail.inKindDisbursementsCents)}</p>
                    <p>Beginning cash: {money(item.detail.beginningCashCents)} · Exact-summary review: {item.detail.reviewedAt.slice(0,10)}</p>
                    <p>Review SHA-256: <code>{item.detail.key}</code></p>
                  </details>:<p className={preview.note}>No uniquely bound V2 exact-summary validation is displayable for this report. Missing financial fields are not zero.</p>}
                  <p>Coverage: {item.periodStart??'Unknown'} to {item.periodEnd??'Unknown'} · Board received {item.received??'Unknown'} · Observed {item.observedAt.slice(0,10)}</p>
                  <a href={item.reportUrl} target="_blank" rel="noreferrer">Open official filing ↗</a>
                  <details className={preview.note}><summary>Retained PDF SHA-256</summary><code>{item.bodySha}</code></details>
                </article>
              ))}</div>
            )}
            <p className={preview.note}>No receipt is interpreted as a policy position. V2 exact-original validations supply additional fields only when report identity, PDF, review lineage and the stored arithmetic checks agree. Totals describe the printed filing, not transactions reconciled independently or a candidate’s policy positions. Filing dates are not proof of historical public availability.</p>
          </section>
          {archive.held?<p className={preview.note}>{archive.held} selected metadata record(s) withheld by the preview identity/provenance checks. This is not an archive-wide coverage count.</p>:null}
        </>
      )}
          <section id="prior-votes" className={preview.panel}>
            <span className={styles.kicker}>Older House roll-call receipts · review only</span>
            <h2>Prior legislative voting records</h2>
            {!history?<p>Older historical receipts are temporarily unavailable.</p>:!history.votes.length?<p>No eligible historical pilot receipts are displayable for this person. This does not imply no earlier service or votes.</p>:(
              <>
                <div className={preview.metrics}>
                  <div><span>Archived named-vote receipts</span><strong>{history.votes.length}</strong><small>Sampled prior sessions only</small></div>
                  <div><span>Recorded Yes / No</span><strong>{history.votes.filter(v=>v.choice==='yea').length} / {history.votes.filter(v=>v.choice==='nay').length}</strong><small>Not a voting rate or a forecast</small></div>
                </div>
                {Array.from(new Set(history.votes.map(v=>v.priorSession))).map(session=>(
                  <details className={preview.record} key={session}>
                    <summary><strong>House {session}</strong> · {history.votes.filter(v=>v.priorSession===session).length} named records</summary>
                    <div className={preview.records}>{history.votes.filter(v=>v.priorSession===session).map(v=>(
                      <article key={v.key} className={preview.record}>
                        <h3>{v.billIdentifier} · {v.choice==='yea'?'Yes':'No'}</h3>
                        <p>{v.motionText}</p><p className={preview.note}>{v.occurredOn} · Prior district {v.priorDistrict} · Printed name {v.sourceName} · {label(v.voteKind)} · Journal page {v.journalPage} · Printed tally {v.yeaCount} Yes / {v.nayCount} No</p>
                        <p><a href={v.sourceUrl} target="_blank" rel="noreferrer">Open official historical roll call ↗</a> · <a href={v.identityUrl} target="_blank" rel="noreferrer">LRL prior-service identity ↗</a></p>
                        <details className={preview.note}><summary>Historical receipt provenance</summary>
                          <p>Original response digest (body not retained): <code>{v.bodySha}</code></p><p>Observed {v.observedAt}</p>
                          <p>Document receipt SHA-256: <code>{v.documentSha}</code></p><p>Named review SHA-256: <code>{v.reviewSha}</code></p><p>Pilot manifest SHA-256: <code>{v.manifestSha}</code></p>
                        </details>
                      </article>
                    ))}</div>
                  </details>
                ))}
              </>
            )}
            {history?.held?<p className={preview.note}>{history.held} historical receipt(s) withheld by provenance or duplicate checks.</p>:null}
            <p className={preview.note}>These are review-only records from a bounded historical collection pilot. Original response bodies were not retained, so these are not exact-original validations. Do not combine them with canonical voting-history totals, infer missing votes, link them to 2027 bills, or treat the sample as complete coverage or model evidence.</p>
          </section>
    </main>
  );
}

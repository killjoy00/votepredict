import { pool } from '@/lib/db';
import { loadBillContext } from '@/evidence/stage2-followup';
import Link from 'next/link';
import { requireOwner } from '@/lib/auth/guard';
import { readVerifiedMinnesotaBillReceipts } from '@/evidence/minnesota-unified-evidence';
import { loadComparisonWorkspace, type WorkspaceData } from '@/bills/compare-data';
import { COMPARE_ROUTE, comparisonHref, safeSource, direction, withComparisonOwner, type CompareParams, type VersionMeta } from '@/bills/compare-selection';
import { ComparisonViewer } from './viewer';
import styles from './compare.module.css';

export const dynamic='force-dynamic';
function versionName(v:VersionMeta){return v.version_key.replace(/\s+/g,' ').trim();}
function VersionSource({version}:{version:VersionMeta}){
  const text=safeSource(version.text_url),source=safeSource(version.source_url);
  return <span className={styles.sourceLinks}>{text?<a href={text} target="_blank" rel="noreferrer">Bill text ↗</a>:null}{source&&source!==text?<a href={source} target="_blank" rel="noreferrer">Source ↗</a>:null}{!text&&!source?<small>No source link</small>:null}</span>;
}
export default async function BillComparisonPage({searchParams}:{searchParams:Promise<CompareParams>}){
  const data=await withComparisonOwner(requireOwner,searchParams,async(params):Promise<WorkspaceData>=>{
    try{return await loadComparisonWorkspace(params);}
    catch{return {sessions:[],matches:[],q:'',session:'',versions:[],error:'Bill data could not be loaded. Please try again.'};}
  });
  const {bill,versions,left,right,comparison,originals}=data;
  const available=versions.filter(v=>v.has_text);
  const distinctHashes=new Set(available.map(v=>v.text_hash).filter(Boolean));
  const knownDuplicates=available.length-distinctHashes.size-available.filter(v=>!v.text_hash).length;
  const billReceipts=bill?readVerifiedMinnesotaBillReceipts(bill.identifier,{sessionSlug:bill.session_slug}):null;
  const context = bill ? await loadBillContext(pool, bill.session_slug, bill.identifier, Date.now()) : [];
  const hasBillReceipts=Boolean(billReceipts&&(billReceipts.rolls.length>0||billReceipts.houseCommitteeRolls.length>0||billReceipts.authoredSessions.length>0||billReceipts.hearingStatementCount>0||billReceipts.recoveredMinuteDocuments.length>0));
  return <main className={styles.shell}>
    <header className={styles.hero}><span className={styles.kicker}>Bill research</span><h1>Bill version comparison</h1><p>Compare bill versions side by side. Changes in wording are not legal conclusions.</p></header>
    <section className={styles.panel} aria-labelledby="find-bill">
      <div className={styles.sectionHeader}><div><span className={styles.kicker}>1. Search</span><h2 id="find-bill">Find legislation</h2></div><span>All sessions</span></div>
      <form className={styles.form} action={COMPARE_ROUTE} method="get">
        <label>Bill number or title<input type="search" name="q" defaultValue={data.q} maxLength={160} placeholder="e.g. HF778 or sports betting"/></label>
        <label>Legislative session<select name="session" defaultValue={data.session}><option value="">All sessions</option>{data.sessions.map(s=><option key={s.id} value={s.slug}>{s.name} ({s.slug})</option>)}</select></label>
        <button type="submit">Find bills</button>
      </form>
      {data.q||data.session?<div className={styles.results} tabIndex={0} role="region" aria-label="Bill search results"><p className={styles.note}>{data.matches.length===40?'Showing the first 40 matches. Refine your search for more.':data.matches.length+' matching bills.'}</p>{data.matches.map(b=><Link prefetch={false} key={b.id} href={comparisonHref(b.id,undefined,undefined,data.q,data.session)} className={styles.result}><div><strong>{b.identifier}</strong><small>{b.session_slug}</small><span>{b.title}</span></div><span className={styles.pill}>{b.text_count>=2?b.text_count+' versions with text':b.text_count===1?'One version with text':'No bill text'}{b.version_count>b.text_count?' · '+(b.version_count-b.text_count)+' missing':''}</span></Link>)}</div>:<p className={styles.note}>Search by bill number, title or session.</p>}
    </section>
    {data.error?<p className={styles.notice} role="alert">{data.error}</p>:null}
    {bill?<section className={styles.panel} aria-labelledby="select-versions">
      <div className={styles.sectionHeader}><div><span className={styles.kicker}>2. Select versions · {bill.session_slug}</span><h2 id="select-versions">{bill.identifier} — {bill.title}</h2></div>{safeSource(bill.source_url)?<a href={safeSource(bill.source_url)} target="_blank" rel="noreferrer">Official bill ↗</a>:null}</div>
      <p className={styles.note}>{versions.length} version record{versions.length!==1?'s':''} · {available.length} with bill text{knownDuplicates>0?' · '+knownDuplicates+' duplicate text record(s)':''}. Some version labels refer to identical text.</p>
      {context.length>0?<details className={styles.inventory}>
        <summary>Official bill documents and testimony ({context.length})</summary>
        <p className={styles.note}>Introductions, summaries and fiscal notes are labeled separately. Testimony excerpts may be partial. Written submissions do not establish attendance. Dates show when the source was captured.</p>
        {context.map(row=><article key={row.key} className={styles.versionRow}>
          <div><strong>{row.label}</strong><p>{row.excerpt}</p>
            <small>Observed {row.fetchedAtUtc.slice(0,10)} UTC · {row.locator} · {row.contextSource==='db'?'Database':'Source bundle'}</small>
          </div>
          {safeSource(row.sourceUrl)?<a href={safeSource(row.sourceUrl)} target="_blank" rel="noreferrer">Official source ↗</a>:null}
        </article>)}
      </details>:null}
      {hasBillReceipts&&billReceipts?<details className={styles.inventory} open><summary>Stage 2 verified bill receipts ({billReceipts.rolls.length+billReceipts.houseCommitteeRolls.length} roll{billReceipts.rolls.length+billReceipts.houseCommitteeRolls.length===1?'':'s'}{billReceipts.authoredSessions.length?' · authored '+billReceipts.authoredSessions.join(', '):''}{billReceipts.recoveredMinuteDocuments.length?' · '+billReceipts.recoveredMinuteDocuments.length+' recovered minute PDF':''})</summary>{billReceipts.rolls.map(r=><article key={r.key} className={styles.versionRow}><div><strong>{r.date} · {r.kind==='floor_vote'?'Floor roll':'Committee roll'} ({r.tally})</strong><small>{r.session} · {r.question}</small></div><span className={styles.sourceLinks}><a href={r.sourceUrl} target="_blank" rel="noreferrer">Verified source ↗</a></span></article>)}{billReceipts.houseCommitteeRolls.map(r=><article key={r.rollKey} className={styles.versionRow}><div><strong>{r.meetingOn??r.postedOn??'Date unknown'} · House {r.committeeName} ({r.printedAyes??'?'}–{r.printedNays??'?'})</strong><small>{r.billIdentifiers.join(', ')} · {r.motion}</small></div><span className={styles.sourceLinks}><a href={r.sourceUrl} target="_blank" rel="noreferrer">Official record ↗</a></span></article>)}{billReceipts.recoveredMinuteDocuments.map(doc=><article key={doc.contentSha256} className={styles.versionRow}><div><strong>{doc.hearingDate} · {doc.committeeName}</strong><small>Official LRL recovered committee minutes · SHA {doc.contentSha256.slice(0,12)}</small></div><span className={styles.sourceLinks}><a href={doc.sourceUrl} target="_blank" rel="noreferrer">Minutes PDF ↗</a></span></article>)}</details>:null}
      {available.length<2?<p className={styles.notice}>{available.length===1?'Only one version has text. Comparison requires two.':'No bill text available.'} Other versions may be missing.</p>:null}
      <form action={COMPARE_ROUTE} method="get" className={styles.form}>
        <input type="hidden" name="bill" value={bill.id}/>
        {data.q?<input type="hidden" name="q" value={data.q}/>:null}{data.session?<input type="hidden" name="session" value={data.session}/>:null}
        <label>From version<select name="from" required defaultValue={left?.id??''}><option value="">Select a version</option>{versions.map(v=><option key={v.id} value={v.id} disabled={!v.has_text}>{versionName(v)} · {v.published_on??'Date unknown'}{v.has_text?'':' · Text missing'}</option>)}</select></label>
        <label>To version<select name="to" required defaultValue={right?.id??''}><option value="">Select a different version</option>{versions.map(v=><option key={v.id} value={v.id} disabled={!v.has_text}>{versionName(v)} · {v.published_on??'Date unknown'}{v.has_text?'':' · Text missing'}</option>)}</select></label>
        <button type="submit" disabled={available.length<2}>Compare versions</button>
      </form>
      <details className={styles.inventory} open={!comparison}><summary>All versions ({versions.length})</summary>{versions.length===0?<p>No versions listed.</p>:versions.map(v=><article key={v.id} className={styles.versionRow}><div><strong>{versionName(v)}</strong><small>{v.published_on??'Date unknown'} · {v.has_text?v.chars.toLocaleString('en-US')+' characters':'Missing text'}{v.text_hash?' · hash '+v.text_hash.slice(0,12):''}</small></div><VersionSource version={v}/></article>)}</details>
      {available.length>=2&&!left&&!right&&!data.error?<p className={styles.note}>Select two versions; their order is not clear from the recorded dates.</p>:null}
    </section>:null}
    {bill&&left&&right&&comparison&&originals?<section className={styles.comparison} aria-label="Version comparison">
      <div className={styles.panel}><div className={styles.sectionHeader}><div><span className={styles.kicker}>3. Review changes</span><h2>{direction(left,right)}</h2></div><Link prefetch={false} className={styles.secondary} href={comparisonHref(bill.id,right.id,left.id,data.q,data.session)}>⇄ Reverse direction</Link></div>
        <div className={styles.editions}>{[left,right].map((v,i)=><article key={v.id}><span className={styles.kicker}>{i===0?'From version':'To version'}</span><strong>{versionName(v)}</strong><small>{v.published_on??'Publication date unknown'}</small><VersionSource version={v}/></article>)}</div>
        {left.text_hash&&left.text_hash===right.text_hash?<p className={styles.note}>Both versions have identical recorded text.</p>:null}
      </div>
      <ComparisonViewer key={left.id+':'+right.id} comparison={comparison} originals={originals} shareHref={comparisonHref(bill.id,left.id,right.id)}/>
    </section>:null}
  </main>;
}

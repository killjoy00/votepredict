import Link from 'next/link';
import { requireOwner } from '@/lib/auth/guard';
import { loadComparisonWorkspace, type WorkspaceData } from '@/bills/compare-data';
import { COMPARE_ROUTE, comparisonHref, safeSource, direction, withComparisonOwner, type CompareParams, type VersionMeta } from '@/bills/compare-selection';
import { ComparisonViewer } from './viewer';
import styles from './compare.module.css';

export const dynamic='force-dynamic';
function versionName(v:VersionMeta){return v.version_key.replace(/\s+/g,' ').trim();}
function VersionSource({version}:{version:VersionMeta}){
  const text=safeSource(version.text_url),source=safeSource(version.source_url);
  return <span className={styles.sourceLinks}>{text?<a href={text} target="_blank" rel="noreferrer">Stored text source ↗</a>:null}{source&&source!==text?<a href={source} target="_blank" rel="noreferrer">Provenance ↗</a>:null}{!text&&!source?<small>No source URL stored</small>:null}</span>;
}
export default async function BillComparisonPage({searchParams}:{searchParams:Promise<CompareParams>}){
  const data=await withComparisonOwner(requireOwner,searchParams,async(params):Promise<WorkspaceData>=>{
    try{return await loadComparisonWorkspace(params);}
    catch{return {sessions:[],matches:[],q:'',session:'',versions:[],error:'Stored bill data could not be loaded. Retry the request; no source acquisition was started.'};}
  });
  const {bill,versions,left,right,comparison,originals}=data;
  const available=versions.filter(v=>v.has_text);
  const distinctHashes=new Set(available.map(v=>v.text_hash).filter(Boolean));
  const knownDuplicates=available.length-distinctHashes.size-available.filter(v=>!v.text_hash).length;
  return <main className={styles.shell}>
    <header className={styles.nav}><Link className={styles.brand} href="/dashboard"><span>VP</span> VotePredict</Link><nav aria-label="Workspace navigation"><Link href="/dashboard">Workspace</Link><Link href="/dashboard/gambling">Gambling intelligence</Link><Link href="/dashboard/legislators">Legislators</Link></nav></header>
    <header className={styles.hero}><span className={styles.kicker}>Legislative intelligence / bill research</span><h1>Bill version comparison</h1><p>See exactly what changed between stored legislative texts, with source provenance and aligned sections. This is a textual comparison, not a legal interpretation or a forecast.</p></header>
    <section className={styles.panel} aria-labelledby="find-bill">
      <div className={styles.sectionHeader}><div><span className={styles.kicker}>01 / Discover</span><h2 id="find-bill">Find legislation</h2></div><span>All stored sessions</span></div>
      <form className={styles.form} action={COMPARE_ROUTE} method="get">
        <label>Bill number or title<input type="search" name="q" defaultValue={data.q} maxLength={160} placeholder="e.g. HF778 or sports betting"/></label>
        <label>Legislative session<select name="session" defaultValue={data.session}><option value="">All sessions</option>{data.sessions.map(s=><option key={s.id} value={s.slug}>{s.name} ({s.slug})</option>)}</select></label>
        <button type="submit">Find bills</button>
      </form>
      {data.q||data.session?<div className={styles.results}><p className={styles.note}>{data.matches.length===40?'First 40 matches; narrow the search for more precise results.':data.matches.length+' matching bills.'}</p>{data.matches.map(b=><Link key={b.id} href={comparisonHref(b.id,undefined,undefined,data.q,data.session)} className={styles.result}><div><strong>{b.identifier}</strong><small>{b.session_slug}</small><span>{b.title}</span></div><span className={styles.pill}>{b.text_count>=2?b.text_count+' stored text records':b.text_count===1?'One text record':'No stored text'}{b.version_count>b.text_count?' · '+(b.version_count-b.text_count)+' missing':''}</span></Link>)}</div>:<p className={styles.note}>Search by bill identifier, title or session. Only existing records are queried.</p>}
    </section>
    {data.error?<p className={styles.notice} role="alert">{data.error}</p>:null}
    {bill?<section className={styles.panel} aria-labelledby="select-versions">
      <div className={styles.sectionHeader}><div><span className={styles.kicker}>02 / Select editions · {bill.session_slug}</span><h2 id="select-versions">{bill.identifier} — {bill.title}</h2></div>{safeSource(bill.source_url)?<a href={safeSource(bill.source_url)} target="_blank" rel="noreferrer">Official bill ↗</a>:null}</div>
      <p className={styles.note}>{versions.length} version record{versions.length!==1?'s':''} · {available.length} with stored text{knownDuplicates>0?' · '+knownDuplicates+' additional record(s) share a stored text hash':''}. Dates and labels are stored metadata; duplicate aliases are not necessarily different editions.</p>
      {available.length<2?<p className={styles.notice}>{available.length===1?'Only one stored text is available; a two-version comparison is not possible.':'No comparable stored text is available for this bill.'} Missing editions require separate evidence work; no ingestion is triggered here.</p>:null}
      <form action={COMPARE_ROUTE} method="get" className={styles.form}>
        <input type="hidden" name="bill" value={bill.id}/>
        {data.q?<input type="hidden" name="q" value={data.q}/>:null}{data.session?<input type="hidden" name="session" value={data.session}/>:null}
        <label>From / baseline<select name="from" required defaultValue={left?.id??''}><option value="">Select a version</option>{versions.map(v=><option key={v.id} value={v.id} disabled={!v.has_text}>{versionName(v)} · {v.published_on??'Date unknown'}{v.has_text?'':' · Text missing'}</option>)}</select></label>
        <label>To / comparison<select name="to" required defaultValue={right?.id??''}><option value="">Select a different version</option>{versions.map(v=><option key={v.id} value={v.id} disabled={!v.has_text}>{versionName(v)} · {v.published_on??'Date unknown'}{v.has_text?'':' · Text missing'}</option>)}</select></label>
        <button type="submit" disabled={available.length<2}>Compare versions</button>
      </form>
      <details className={styles.inventory} open={!comparison}><summary>All stored version records ({versions.length})</summary>{versions.length===0?<p>No version metadata stored.</p>:versions.map(v=><article key={v.id} className={styles.versionRow}><div><strong>{versionName(v)}</strong><small>{v.published_on??'Publication date unavailable'} · {v.has_text?v.chars.toLocaleString('en-US')+' characters':'Missing text'}{v.text_hash?' · hash '+v.text_hash.slice(0,12):''}</small></div><VersionSource version={v}/></article>)}</details>
      {available.length>=2&&!left&&!right&&!data.error?<p className={styles.note}>Choose two editions explicitly. Stored dates or aliases do not establish an unambiguous default comparison.</p>:null}
    </section>:null}
    {bill&&left&&right&&comparison&&originals?<section className={styles.comparison} aria-label="Version comparison">
      <div className={styles.panel}><div className={styles.sectionHeader}><div><span className={styles.kicker}>03 / Review changes</span><h2>{direction(left,right)}</h2></div><Link className={styles.secondary} href={comparisonHref(bill.id,right.id,left.id,data.q,data.session)}>⇄ Reverse direction</Link></div>
        <div className={styles.editions}>{[left,right].map((v,i)=><article key={v.id}><span className={styles.kicker}>{i===0?'From / baseline':'To / comparison'}</span><strong>{versionName(v)}</strong><small>{v.published_on??'Publication date unknown'}</small><VersionSource version={v}/></article>)}</div>
        {left.text_hash&&left.text_hash===right.text_hash?<p className={styles.note}>Both records share the same stored text hash. Review the actual textual result below.</p>:null}
      </div>
      <ComparisonViewer key={left.id+':'+right.id} comparison={comparison} originals={originals} shareHref={comparisonHref(bill.id,left.id,right.id)}/>
    </section>:null}
  </main>;
}

import Link from 'next/link';
import {requireOwner} from '@/lib/auth/guard';
import {pool} from '@/lib/db';
import {UNIFIED_MN_EVIDENCE_FAMILIES,extractLrlId,loadMinnesotaUnifiedMemberEvidence,type UnifiedMinnesotaEvidenceSummary} from '@/evidence/minnesota-unified-evidence';
import {publicSourceUrl} from '@/legislators/voting-record';
import {COMPARISON_PEOPLE_SQL,SHARED_VOTES_SQL,comparePeople,compareFilters,comparisonTerms,comparableScope,compareSummary,filterSharedVotes,comparisonPage,compareQuery,compareResult,type ComparisonPerson,type SharedVote,type CompareParams} from '@/legislators/comparison';
import styles from '../[legislatorId]/votes/voting-record.module.css';

export const dynamic='force-dynamic';
function label(v:string|null){return v==='yea'?'Yes':v==='nay'?'No':v===null?'Unknown / conflicting':v.replaceAll('_',' ');}
function percent(v:number|undefined){return v===undefined?'—':(v*100).toFixed(1)+'%';}
export default async function ComparePage({searchParams}:{searchParams:Promise<CompareParams>}){
  await requireOwner();
  const params=await searchParams;
  const client=await pool.connect();
  let data:{people:ComparisonPerson[];rows:SharedVote[];leftUnified:UnifiedMinnesotaEvidenceSummary|null;rightUnified:UnifiedMinnesotaEvidenceSummary|null};
  try{
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const people=(await client.query<ComparisonPerson>(COMPARISON_PEOPLE_SQL)).rows;
    const selected=comparePeople(params,people);
    const rows=selected.left&&selected.right?(await client.query<SharedVote>(SHARED_VOTES_SQL,[selected.left.id,selected.right.id])).rows:[];
    let leftUnified:UnifiedMinnesotaEvidenceSummary|null=null;
    let rightUnified:UnifiedMinnesotaEvidenceSummary|null=null;
    if(selected.left&&selected.right){
      const keyRes=await client.query<{id:string;external_key:string|null}>("SELECT id::text, external_key FROM legislators WHERE id = ANY($1::uuid[])",[[selected.left.id,selected.right.id]]);
      const keyById=new Map(keyRes.rows.map(r=>[r.id,r.external_key]));
      [leftUnified,rightUnified]=await Promise.all([
        loadMinnesotaUnifiedMemberEvidence(client,{legislatorId:selected.left.id,lrlId:extractLrlId(keyById.get(selected.left.id)),memberName:selected.left.name,maxRecent:8}),
        loadMinnesotaUnifiedMemberEvidence(client,{legislatorId:selected.right.id,lrlId:extractLrlId(keyById.get(selected.right.id)),memberName:selected.right.name,maxRecent:8}),
      ]);
    }
    data={people,rows,leftUnified,rightUnified};
  }finally{
    try{await client.query('ROLLBACK');}finally{client.release();}
  }
  const {people,rows,leftUnified,rightUnified}=data;
  const {left,right,duplicate}=comparePeople(params,people);
  const f=compareFilters(params,left?.id??'',right?.id??'',rows);
  const terms=comparisonTerms(rows),s=compareSummary(comparableScope(rows,f)),page=comparisonPage(filterSharedVotes(rows,f),f.page);
  const route='/dashboard/legislators/compare';
  return <main className={styles.shell}>
    <nav className={styles.nav} aria-label="Workspace navigation"><Link href="/dashboard/legislators">← Legislator directory</Link></nav>
    <header className={styles.hero}><span className={styles.kicker}>Voting comparison</span><h1>Compare legislators</h1>
      <p>Compare two legislators on roll calls where both have a recorded vote and inspect Stage 2 unified evidence coverage side by side.</p>
    </header>
    <section className={styles.panel}>
      <h2>Choose legislators and vote type</h2>
      <form method="get" action={route} className={styles.filters}>
        <label>First legislator<select name="left" defaultValue={left?.id??''} required><option value="">Select a legislator</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Second legislator<select name="right" defaultValue={right?.id??''} required><option value="">Select a different legislator</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Vote scope<select name="scope" defaultValue={f.scope}><option value="noncommittee">Non-committee roll calls</option><option value="passage">Passage events only</option><option value="committee">Verified committee votes only</option><option value="all">All verified roll calls</option></select></label>
        <label>Shared session and chamber<select name="term" defaultValue={f.term}><option value="all">All shared terms</option>{terms.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
        <label>Show choices<select name="result" defaultValue={f.result}><option value="all">All shared records</option><option value="agree">Agreed</option><option value="differ">Differed</option><option value="unknown">Other / conflicting</option></select></label>
        <label>Search bill or motion<input name="q" type="search" defaultValue={f.q} maxLength={160}/></label>
        <div className={styles.actions}><button type="submit">Compare</button><Link href={route}>Reset</Link></div>
      </form>
      {duplicate?<p>Choose two different legislators.</p>:null}
    </section>
    {left&&right?<><section className={styles.panel}>
      <span className={styles.kicker}>Voting comparison</span><h2>{left.name} vs. {right.name}</h2>
      <div className={styles.nav}><Link href={'/dashboard/legislators/'+left.id}>Open {left.name}’s profile</Link><Link href={'/dashboard/legislators/'+left.id+'/evidence'}>{left.name}’s Stage 2 evidence</Link><Link href={'/dashboard/legislators/'+right.id}>Open {right.name}’s profile</Link><Link href={'/dashboard/legislators/'+right.id+'/evidence'}>{right.name}’s Stage 2 evidence</Link></div>
      <div className={styles.metrics}>
        <div><span>Shared roll calls</span><strong>{s.shared}</strong><small>{s.n} with two unambiguous binary choices</small></div>
        <div><span>Agreement</span><strong>{percent(s.agreement)}</strong><small>{s.agree} of {s.n} comparable</small></div>
        <div><span>Different Yes/No votes</span><strong>{s.differ}</strong><small>{s.unknown} other or conflicting shared records excluded</small></div>
        <div><span>Yes votes</span><strong>{s.leftYes} / {s.rightYes}</strong><small>{left.name} / {right.name}; same denominator {s.n}</small></div>
      </div>
      <p className={styles.note}>Totals use the selected term and vote type, before search filters. Similar votes, especially procedural votes, do not establish shared policy positions.</p>
    </section>
    {leftUnified&&rightUnified?<section className={styles.panel}>
      <span className={styles.kicker}>Stage 2 unified evidence · {leftUnified.contractVersion}</span>
      <h2>Evidence coverage comparison</h2>
      <div className={styles.metrics}>
        <div><span>{left.name} total items</span><strong>{leftUnified.total}</strong><small>{leftUnified.canonicalDbCount} DB · {leftUnified.verifiedReceiptCount} verified receipts</small></div>
        <div><span>{right.name} total items</span><strong>{rightUnified.total}</strong><small>{rightUnified.canonicalDbCount} DB · {rightUnified.verifiedReceiptCount} verified receipts</small></div>
        {UNIFIED_MN_EVIDENCE_FAMILIES.filter(fam=>leftUnified.countsByFamily[fam]>0||rightUnified.countsByFamily[fam]>0).slice(0,6).map(fam=>(
          <div key={fam}><span>{fam.replaceAll('_',' ')}</span><strong>{leftUnified.countsByFamily[fam]} / {rightUnified.countsByFamily[fam]}</strong><small>{left.name} / {right.name}</small></div>
        ))}
      </div>
    </section>:null}
    <section className={styles.panel}><h2>Shared voting record</h2>
      <p className={styles.count}>{page.total?'Showing '+(page.offset+1)+'–'+(page.offset+page.rows.length)+' of '+page.total+' shared records':'No shared votes match. Check whether both served in the same chamber and term.'}</p>
      <div className={styles.records}>{page.rows.map(r=>{
        const source=publicSourceUrl(r.source_url),result=compareResult(r);
        return <article className={styles.record} key={r.event_id}>
          <div className={styles.recordTop}><span>{r.session_name} · {r.chamber_name} · {r.occurred_on}</span><strong className={styles.neutral}>{result==='agree'?'Agreed':result==='differ'?'Differed':'Not comparable'}</strong></div>
          <h3>{r.bill_identifier??'Bill not linked'}{r.bill_title?' · '+r.bill_title:''}</h3>
          <p>{r.motion_excerpt}{r.motion_truncated?'…':''}</p>
          <div className={styles.recordMeta}><span><strong>{left.name}: {label(r.left_choice)}</strong>{r.left_party?' · '+r.left_party:''}</span><span><strong>{right.name}: {label(r.right_choice)}</strong>{r.right_party?' · '+r.right_party:''}</span><span>{r.committee?'Committee event':r.is_passage?'Passage event':r.vote_kind}</span></div>
          {source?<a href={source} target="_blank" rel="noreferrer">Open roll-call source ↗</a>:<span>Source link unavailable</span>}
        </article>;
      })}</div>
      <nav className={styles.pagination} aria-label="Shared vote pages">{page.page>1?<Link href={route+compareQuery(f,page.page-1)}>← Previous</Link>:<span>Previous</span>}<span>Page {page.page} of {page.pages}</span>{page.page<page.pages?<Link href={route+compareQuery(f,page.page+1)}>Next →</Link>:<span>Next</span>}</nav>
    </section></>:null}
  </main>;
}

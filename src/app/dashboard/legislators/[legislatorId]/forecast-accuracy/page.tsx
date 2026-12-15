import Link from 'next/link';
import {notFound} from 'next/navigation';
import {requireOwner} from '@/lib/auth/guard';
import {pool} from '@/lib/db';
import {publicSourceUrl} from '@/legislators/voting-record';
import {MEMBER_ACCURACY_SQL,accuracyFilters,accuracyRows,accuracySummary,accuracyStatus,accuracyPage,accuracyQuery,validProbability,type AccuracyRow,type AccuracyParams} from '@/legislators/forecast-accuracy';
import styles from '../votes/voting-record.module.css';

export const dynamic='force-dynamic';
function pct(v:number|undefined|null){return v==null?'—':(v*100).toFixed(1)+'%';}
function decimal(v:number|undefined){return v===undefined?'—':v.toFixed(4);}
const statusLabel={scored:'Scored',missing_prediction:'No stored pre-vote prediction',cannot_predict:'Cannot predict / probability unavailable',unknown_outcome:'No unambiguous binary outcome'};
export default async function ForecastAccuracyPage({params,searchParams}:{params:Promise<{legislatorId:string}>;searchParams:Promise<AccuracyParams>}){
  const user=await requireOwner();
  const {legislatorId}=await params;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(legislatorId))notFound();
  const client=await pool.connect();
  let identity:{name:string}|undefined,rows:AccuracyRow[]=[];
  try{
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    identity=(await client.query<{name:string}>("SELECT l.name FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn' WHERE l.id=$1",[legislatorId])).rows[0];
    if(identity)rows=(await client.query<AccuracyRow>(MEMBER_ACCURACY_SQL,[legislatorId,user.id])).rows;
  }finally{try{await client.query('ROLLBACK');}finally{client.release();}}
  if(!identity)notFound();
  const f=accuracyFilters(await searchParams,rows),filtered=accuracyRows(rows,f),s=accuracySummary(filtered),result=accuracyPage(filtered,f.page);
  const available=rows.filter(r=>r.research_mode===f.mode),models=[...new Set(available.flatMap(r=>r.model_version?[r.model_version]:[]))].sort();
  const terms=new Map(available.map(r=>[r.membership_id,r.session_name+' · '+r.chamber_name]));
  const path='/dashboard/legislators/'+legislatorId,route=path+'/forecast-accuracy';
  return <main className={styles.shell}>
    <nav className={styles.nav} aria-label="Workspace navigation"><Link href={path}>← Legislator profile</Link><Link href={path+'/votes'}>Voting record</Link><Link href="/dashboard/forecasts">Saved forecasts</Link></nav>
    <header className={styles.hero}><span className={styles.kicker}>Forecast accuracy</span><h1>{identity.name}</h1>
      <p>How accurately did saved forecasts predict this legislator’s votes? Only forecasts made before the vote are included.</p>
      <div className={styles.metrics}>
        <div><span>Predictions scored</span><strong>{s.n}</strong><small>Of {s.records} eligible stored records</small></div>
        <div><span>Vote accuracy</span><strong>{pct(s.accuracy)}</strong><small>{s.correct} correct of {s.n}; 50% threshold</small></div>
        <div><span>Brier score</span><strong>{decimal(s.brier)}</strong><small>Probability error; lower is better</small></div>
        <div><span>Log loss</span><strong>{decimal(s.logloss)}</strong><small>Probability accuracy; lower is better</small></div>
      </div>
      {s.n===0?<p><strong>No predictions scored yet.</strong> Accuracy is available once saved predictions have matching official outcomes.</p>:s.n<20?<p><strong>Limited sample.</strong> Too few predictions for a reliable accuracy assessment.</p>:null}
    </header>
    <section className={styles.panel}>
      <h2>Forecast selection</h2><form method="get" action={route} className={styles.filters}>
        <label>Research mode<select name="mode" defaultValue={f.mode}><option value="quick">Quick</option><option value="deep">Deep</option></select></label>
        <label>Model version<select name="model" defaultValue={f.model}><option value="all">All versions (mixed)</option>{models.map(m=><option key={m}>{m}</option>)}</select></label>
        <label>Membership<select name="term" defaultValue={f.term}><option value="all">All eligible terms</option>{[...terms].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
        <div className={styles.actions}><button type="submit">Apply filters</button><Link href={route}>Reset</Link></div>
      </form>
      <p className={styles.note}>Excluded from scored metrics: {s.missing} missing pre-vote predictions, {s.cannot} cannot-predict or unavailable probabilities, {s.unknown} unknown/nonbinary outcomes. These categories are mutually exclusive. No missing value is treated as zero.</p>
      <details className={styles.method}><summary>How forecasts are scored</summary><p>The latest revision saved before the vote date (UTC) is used for each matching passage vote and research mode. Only unambiguous Yes/No outcomes and verified term matches qualify. Quick and Deep are scored separately. These results do not determine model acceptance.</p></details>
    </section>
    <section className={styles.panel}><h2>Probability calibration</h2>
      {s.n===0?<p>No data for calibration.</p>:<div className={styles.tableWrap} role="region" aria-label="Calibration bins" tabIndex={0}><table className={styles.table}><thead><tr><th>Predicted Yes range</th><th>Votes scored</th><th>Mean prediction</th><th>Observed Yes share</th></tr></thead><tbody>{s.bins.map(b=><tr key={b.low}><td>{Math.round(b.low*100)}–{Math.round(b.high*100)}%{b.high<1?' (upper exclusive)':''}</td><td>{b.n}</td><td>{pct(b.meanPrediction)}</td><td>{pct(b.observedYes)}</td></tr>)}</tbody></table></div>}
      <p className={styles.note}>Five probability ranges. Small samples are not reliable.</p>
    </section>
    <section className={styles.panel}><h2>Prediction history</h2>
      <p>{result.total?'Showing '+(result.offset+1)+'–'+(result.offset+result.rows.length)+' of '+result.total+' records':'No eligible predictions match.'}</p>
      <div className={styles.records}>{result.rows.map(r=>{
        const source=publicSourceUrl(r.source_url),status=accuracyStatus(r);
        return <article className={styles.record} key={r.event_id+':'+r.research_mode}>
          <div className={styles.recordTop}><span>{r.session_name} · {r.chamber_name} · {r.occurred_on}</span><strong className={styles.neutral}>{statusLabel[status]}</strong></div>
          <h3>{r.bill_identifier} · {r.bill_title}</h3><div className={styles.recordMeta}><span>Predicted Yes: {validProbability(r.yes_probability)?pct(r.yes_probability):'—'}</span><span>Actual: {r.actual_choice==='yea'?'Yes':r.actual_choice==='nay'?'No':r.actual_choice??'Unknown / conflicting'}</span><span>{r.model_version??'Version not recorded'} · r{r.revision_number}</span><span>Generated {r.generated_at} UTC</span></div>
          <div className={styles.nav}><Link href={'/dashboard/forecasts/'+r.forecast_id}>Open saved forecast</Link>{source?<a href={source} target="_blank" rel="noreferrer">Open official outcome ↗</a>:null}</div>
        </article>;
      })}</div>
      <nav className={styles.pagination} aria-label="Prediction history pages">{result.page>1?<Link href={route+accuracyQuery(f,result.page-1)}>← Previous</Link>:<span>Previous</span>}<span>Page {result.page} of {result.pages}</span>{result.page<result.pages?<Link href={route+accuracyQuery(f,result.page+1)}>Next →</Link>:<span>Next</span>}</nav>
    </section>
  </main>;
}

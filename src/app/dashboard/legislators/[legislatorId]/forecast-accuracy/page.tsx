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
    identity=(await client.query<{name:string}>('SELECT name FROM legislators WHERE id=$1',[legislatorId])).rows[0];
    if(identity)rows=(await client.query<AccuracyRow>(MEMBER_ACCURACY_SQL,[legislatorId,user.id])).rows;
  }finally{try{await client.query('ROLLBACK');}finally{client.release();}}
  if(!identity)notFound();
  const f=accuracyFilters(await searchParams,rows),filtered=accuracyRows(rows,f),s=accuracySummary(filtered),result=accuracyPage(filtered,f.page);
  const available=rows.filter(r=>r.research_mode===f.mode),models=[...new Set(available.flatMap(r=>r.model_version?[r.model_version]:[]))].sort();
  const terms=new Map(available.map(r=>[r.membership_id,r.session_name+' · '+r.chamber_name]));
  const path='/dashboard/legislators/'+legislatorId,route=path+'/forecast-accuracy';
  return <main className={styles.shell}>
    <nav className={styles.nav} aria-label="Workspace navigation"><Link href={path}>← Legislator profile</Link><Link href={path+'/votes'}>Voting record</Link><Link href="/dashboard/forecasts">Saved forecasts</Link></nav>
    <header className={styles.hero}><span className={styles.kicker}>Legislator intelligence · prospective forecast accuracy</span><h1>{identity.name}</h1>
      <p>How well have your saved, genuinely pre-vote forecasts predicted this legislator’s recorded binary choices? Quick and Deep are separate; retrospective training or replay scores never enter this view.</p>
      <div className={styles.metrics}>
        <div><span>Scored event predictions</span><strong>{s.n}</strong><small>Of {s.records} eligible stored records</small></div>
        <div><span>Binary accuracy</span><strong>{pct(s.accuracy)}</strong><small>{s.correct} correct of {s.n}; 50% threshold</small></div>
        <div><span>Brier score</span><strong>{decimal(s.brier)}</strong><small>Mean squared probability error; lower is better</small></div>
        <div><span>Log loss</span><strong>{decimal(s.logloss)}</strong><small>Mean negative log likelihood; lower is better</small></div>
      </div>
      {s.n===0?<p><strong>No eligible scored predictions yet.</strong> No accuracy or calibration estimate is available until saved pre-vote predictions have official matched outcomes.</p>:s.n<20?<p><strong>Limited sample.</strong> These descriptive results are not a reliable individual calibration or model-quality conclusion.</p>:null}
    </header>
    <section className={styles.panel}>
      <h2>Forecast selection</h2><form method="get" action={route} className={styles.filters}>
        <label>Research mode<select name="mode" defaultValue={f.mode}><option value="quick">Quick</option><option value="deep">Deep</option></select></label>
        <label>Model version<select name="model" defaultValue={f.model}><option value="all">All versions (mixed)</option>{models.map(m=><option key={m}>{m}</option>)}</select></label>
        <label>Membership<select name="term" defaultValue={f.term}><option value="all">All eligible terms</option>{[...terms].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
        <div className={styles.actions}><button type="submit">Apply filters</button><Link href={route}>Reset</Link></div>
      </form>
      <p className={styles.note}>Excluded from scored metrics: {s.missing} missing pre-vote predictions, {s.cannot} cannot-predict or unavailable probabilities, {s.unknown} unknown/nonbinary outcomes. These categories are mutually exclusive. No missing value is treated as zero.</p>
      <details className={styles.method}><summary>Eligibility and methodology</summary><p>Use the latest revision per exact resolved passage event and research mode, selected before checking this member’s prediction or outcome. Forecast, revision generation/storage and prediction storage must precede the UTC vote calendar date. Same-day, later, wrong-target and other-owner records do not qualify. The person must have exactly one matching stored membership for that session/chamber. A conflicting or nonbinary linked vote is not scored. Quick and Deep are never pooled; model-version filters may reduce the sample. This is a descriptive profile view, not the frozen prospective acceptance scorecard or an authorization to change the model.</p></details>
    </section>
    <section className={styles.panel}><h2>Observed calibration</h2>
      {s.n===0?<p>No data for calibration.</p>:<div className={styles.tableWrap} role="region" aria-label="Calibration bins" tabIndex={0}><table className={styles.table}><thead><tr><th>Predicted Yes range</th><th>Scored votes</th><th>Mean prediction</th><th>Observed Yes share</th></tr></thead><tbody>{s.bins.map(b=><tr key={b.low}><td>{Math.round(b.low*100)}–{Math.round(b.high*100)}%{b.high<1?' (upper exclusive)':''}</td><td>{b.n}</td><td>{pct(b.meanPrediction)}</td><td>{pct(b.observedYes)}</td></tr>)}</tbody></table></div>}
      <p className={styles.note}>Five fixed probability bins; empty bins are unavailable. Small bins are descriptive, not calibration evidence.</p>
    </section>
    <section className={styles.panel}><h2>Resolved prediction history</h2>
      <p>{result.total?'Showing '+(result.offset+1)+'–'+(result.offset+result.rows.length)+' of '+result.total+' records':'No eligible stored records for these filters.'}</p>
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

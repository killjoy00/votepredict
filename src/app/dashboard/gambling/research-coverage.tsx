import {projectedGamblingCoverage,projectedGamblingMember} from '@/gambling/projected-research-coverage';
import {publicSourceUrl} from '@/legislators/voting-record';
import styles from './workspace.module.css';

const topicName=(s:string)=>s.replaceAll('_',' ');
export function ProjectedGamblingResearchOverview(){
 const r=projectedGamblingCoverage();
 return <section aria-label="Research coverage of projected Minnesota members">
  <h3>Historical gambling research coverage · December 14, 2026</h3>
  <p className={styles.note}>Research snapshot, not live production admission, current positions or forecast inputs. Direct evidence is scoped to a specific historical proposal, statement or action; it is not a support or opposition score. One record can address several topics.</p>
  <div className={styles.metrics}><article><span>Members with direct evidence</span><strong>{r.covered}/{r.members}</strong></article><article><span>Member/topic cells with direct evidence</span><strong>{r.direct}/{r.denominator}</strong></article><article><span>Incoming members with direct evidence</span><strong>{r.incoming.covered}/{r.incoming.members}</strong></article><article><span>Incoming members without direct evidence</span><strong>{r.gaps.length}</strong></article></div>
  <p className={styles.note}>{r.gaps.filter(m=>m.targeted).length} of {r.gaps.length} incoming gaps received targeted individual review; {r.gaps.filter(m=>m.access==='readable_limited'||m.access==='inaccessible').length} had limited or inaccessible campaign sources. Reviewed does not mean exhaustive.</p>
  <details className={styles.detail}><summary>Coverage by topic, chamber, party and cohort</summary><div className={styles.detailBody}>
   <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Scrollable topic coverage"><table className={styles.table}><thead><tr><th>Topic</th><th>All / {r.members}</th><th>Recent / {r.members}</th><th>Incoming / {r.incoming.members}</th></tr></thead><tbody>{r.topics.map(t=><tr key={t.topic}><td>{topicName(t.topic)}</td><td>{t.direct}</td><td>{t.recent}</td><td>{t.incoming}</td></tr>)}</tbody></table></div>
   <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Scrollable cohort coverage"><table className={styles.table}><thead><tr><th>Group</th><th>Members with direct evidence</th><th>Direct topic cells</th><th>Recent topic cells</th></tr></thead><tbody>{r.groups.map(g=><tr key={g.label}><td>{g.label}</td><td>{g.covered}/{g.members}</td><td>{g.direct}/{g.members*r.topics.length}</td><td>{g.recent}</td></tr>)}</tbody></table></div>
  </div></details>
 </section>;
}
export function ProjectedGamblingResearchMember({id,seat,party}:{id:string;seat:string;party:string}){
 const r=projectedGamblingMember(id,seat,party);
 if(!r)return <p className={styles.note}>Historical gambling research snapshot unavailable for this identity.</p>;
 return <details className={styles.detail}><summary>Gambling research · {r.direct}/{r.topics.length} topics with direct evidence</summary><div className={styles.detailBody}>
  <p className={styles.note}>Historical research only · {r.recent} topics with direct evidence from 2023–26. Current position unknown. Not a vote count or production admission.{r.targeted?' Targeted individual review completed; campaign source access: '+topicName(r.targeted.access)+'.':''}</p>
  <ul>{r.topics.map(t=><li key={t.topic}><strong>{topicName(t.topic)}:</strong> {t.label}</li>)}</ul>
  {r.references.length?<><h4>Exact reviewed historical questions and local actions</h4>{r.references.map(ref=><div key={ref.key} className={styles.record}><strong>{ref.proposal} · {ref.date} · {ref.choice==='yea'?'Yes':'No'}</strong><span>{ref.category==='direct'?'Substantive proposal or local ordinance':ref.category==='procedural'?'Procedural motion — not a proposal position':'Specific permit context only'}</span><p>{ref.scope}</p>{ref.question?<span>{ref.question}</span>:null}{ref.outcome?<span>{ref.outcome}{ref.tally?' · '+ref.tally:''}</span>:null}{ref.sources.map(s=>{const safe=publicSourceUrl(s.url);return safe?<a key={s.url} href={safe} target="_blank" rel="noreferrer">{s.label} ↗</a>:null;})}<small>{ref.originalsRetained?'Journal original independently retained; reference only.':'Public original reviewed; permanent retention not verified. No retained download claim.'}</small></div>)}</>:null}
 </div></details>;
}

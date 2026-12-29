import Link from 'next/link';
import {notFound} from 'next/navigation';
import {requireOwner} from '@/lib/auth/guard';
import {pool} from '@/lib/db';
import {extractLrlId,filterUnifiedMinnesotaEvidence,readVerifiedMinnesotaReceiptBridge} from '@/evidence/minnesota-unified-evidence';
import {VOTING_TERMS_SQL,publicSourceUrl,type VotingTerm} from '@/legislators/voting-record';
import {ACCEPTED_COMMITTEE_SQL,RAW_COMMITTEE_SQL,normalizeCommitteeRecords,committeeFilters,filterCommitteeRecords,committeeSummary,committeePage,committeeQuery,choiceCategory,tallyCategory,type CommitteeParams,type CommitteeRecord} from '@/legislators/committee-record';
import styles from '../votes/voting-record.module.css';

export const dynamic='force-dynamic';
async function loadCommittee(id:string){
  const client=await pool.connect();
  try{
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const identity=(await client.query<{name:string;external_key:string|null}>("SELECT l.name, l.external_key FROM legislators l JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn' WHERE l.id=$1",[id])).rows[0];
    if(!identity)return;
    const terms=(await client.query<VotingTerm>(VOTING_TERMS_SQL,[id])).rows;
    const accepted=(await client.query<CommitteeRecord>(ACCEPTED_COMMITTEE_SQL,[id])).rows;
    const raw=(await client.query<CommitteeRecord>(RAW_COMMITTEE_SQL,[id])).rows;
    return {identity,terms,rows:normalizeCommitteeRecords([...accepted,...raw])};
  }finally{
    try{await client.query('ROLLBACK');}finally{client.release();}
  }
}
function termLabel(t:VotingTerm|undefined){return t?t.session_name+' · '+t.chamber_name+' · District '+t.district+' · '+t.party:'Recorded term';}
function voteLabel(c:string|null){return c==='yea'?'Yes':c==='nay'?'No':c===null?'Conflicting records':'Recorded '+c.replaceAll('_',' ');}
function tallyLabel(c:boolean|null){return c===true?'Parser names match tally':c===false?'Names do not match tally':'Tally match not recorded';}
export default async function CommitteePage({params,searchParams}:{params:Promise<{legislatorId:string}>;searchParams:Promise<CommitteeParams>}){
  await requireOwner();
  const {legislatorId}=await params;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(legislatorId))notFound();
  const data=await loadCommittee(legislatorId);
  if(!data)notFound();
  const {identity,terms,rows}=data;
  const lrlId=extractLrlId(identity.external_key);
  const unifiedCommittee=lrlId?filterUnifiedMinnesotaEvidence(readVerifiedMinnesotaReceiptBridge(lrlId,{memberName:identity.name}),{family:'committee_vote',pageSize:25}):null;
  const f=committeeFilters(await searchParams,terms,rows);
  const accepted=committeeSummary(rows,'accepted'),raw=committeeSummary(rows,'raw');
  const result=committeePage(filterCommitteeRecords(rows,f),f.page);
  const termMap=new Map(terms.map(t=>[t.membership_id,t]));
  const committees=[...new Set(rows.flatMap(r=>r.family===f.family&&r.committee?[r.committee]:[]))].sort();
  const path='/dashboard/legislators/'+legislatorId,route=path+'/committee-votes';
  const rawMode=f.family==='raw';
  return <main className={styles.shell}>
    <nav className={styles.nav} aria-label="Workspace navigation">
      <Link href={path}>← Legislator profile</Link><Link href={path+'/votes'}>Voting record</Link><Link href={path+'/activity'}>Legislative activity</Link><Link href={path+'/evidence?ufamily=committee_vote#unified-stage2'}>Unified evidence</Link><Link href="/dashboard/legislators">All legislators</Link>
    </nav>
    <header className={styles.hero}>
      <span className={styles.kicker}>Committee votes</span>
      <h1>{identity.name}</h1>
      <p>Committee roll calls across canonical database records and Stage 2 verified House &amp; Senate committee receipts.</p>
      <div className={styles.metrics}>
        <div><span>Votes in voting history</span><strong>{accepted.total}</strong><small>{accepted.yea} Yes · {accepted.nay} No · {accepted.other+accepted.conflicts} other/conflicting</small></div>
        <div><span>Committees in voting history</span><strong>{accepted.committees}</strong><small>Distinct committees</small></div>
        <div><span>Additional source records</span><strong>{raw.total}</strong><small>May overlap with voting history</small></div>
        <div><span>Stage 2 verified receipts</span><strong>{unifiedCommittee?.total??0}</strong><small>House &amp; Senate verified committee rolls</small></div>
      </div>
      <p className={styles.note}>Do not add these totals: records may overlap across canonical DB and Stage 2 verified receipts. Missing records do not imply absence from a vote.</p>
    </header>
    {unifiedCommittee&&unifiedCommittee.rows.length>0?<section className={styles.panel} aria-labelledby="unified-committee-heading">
      <span className={styles.kicker}>Stage 2 verified committee receipts</span>
      <h2 id="unified-committee-heading">Verified House &amp; Senate committee roll-call receipts ({unifiedCommittee.total})</h2>
      <div className={styles.records}>{unifiedCommittee.rows.map(r=>(
        <article className={styles.record} key={r.key}>
          <div className={styles.recordTop}><span>{r.sessionSlug??'Minnesota Legislature'} · {r.billIdentifier??'Committee action'}</span><strong className={r.choice==='yea'?styles.yes:r.choice==='nay'?styles.no:styles.neutral}>{voteLabel(r.choice)}</strong></div>
          <h3>{r.label}</h3>
          {r.excerpt?<p>{r.excerpt}</p>:null}
          <div className={styles.recordMeta}><span>{r.usableAfter?.slice(0,10)??'Date not recorded'}</span>{r.sourceSha256?<span>SHA {r.sourceSha256.slice(0,12)}</span>:null}</div>
          {r.sourceUrl?<a href={r.sourceUrl} target="_blank" rel="noreferrer">Open verified source ↗</a>:null}
        </article>
      ))}</div>
    </section>:null}
    <section className={styles.panel} aria-labelledby="committee-heading">
      <span className={styles.kicker}>{rawMode?'Source records · not included in voting history':'Included committee votes'}</span>
      <h2 id="committee-heading">{rawMode?'Additional committee source records':'Committee voting history'}</h2>
      <nav className={styles.nav} aria-label="Committee source families"><Link href={route} aria-current={!rawMode?'page':undefined}>Accepted records ({accepted.total})</Link><Link href={route+'?family=raw'} aria-current={rawMode?'page':undefined}>Raw observations ({raw.total})</Link></nav>
      <form method="get" action={route} className={styles.filters}>
        <input type="hidden" name="family" value={f.family}/>
        <label>Search bill, motion or committee<input type="search" name="q" maxLength={160} defaultValue={f.q}/></label>
        <label>Membership<select name="term" defaultValue={f.term}><option value="all">All memberships</option>{terms.map(t=><option key={t.membership_id} value={t.membership_id}>{termLabel(t)}</option>)}</select></label>
        <label>Committee<select name="committee" defaultValue={f.committee}><option value="all">All committees</option>{committees.map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Recorded choice<select name="choice" defaultValue={f.choice}><option value="all">All choices</option><option value="yea">Yes</option><option value="nay">No</option><option value="other">Other</option><option value="conflict">Conflicting records</option></select></label>
        {rawMode?<label>Tally match<select name="tally" defaultValue={f.tally}><option value="all">All statuses</option><option value="matched">Names match tally</option><option value="mismatch">Names do not match</option><option value="unknown">Unknown</option></select></label>:null}
        <div className={styles.actions}><button type="submit">Apply filters</button><Link href={route+(rawMode?'?family=raw':'')}>Reset</Link></div>
      </form>
      <p className={styles.count}>{result.total?'Showing '+(result.offset+1)+'–'+(result.offset+result.rows.length)+' of '+result.total+' records':'No matching records.'}</p>
      <div className={styles.records}>{result.rows.map(r=>{
        const source=publicSourceUrl(r.source_url),category=choiceCategory(r.choice);
        return <article className={styles.record} key={r.family+':'+r.membership_id+':'+r.record_key}>
          <div className={styles.recordTop}><span>{termLabel(termMap.get(r.membership_id))}</span><strong className={category==='yea'?styles.yes:category==='nay'?styles.no:styles.neutral}>{rawMode?'Raw: ':''}{voteLabel(r.choice)}</strong></div>
          <h3>{r.committee??'Committee label not recorded'} · {r.bill_identifier??'Bill not linked'}{r.bill_title?' · '+r.bill_title:''}</h3>
          <p>{r.motion_excerpt??'Motion text not recorded'}{r.motion_truncated?'…':''}</p>
          <div className={styles.recordMeta}><span>{r.occurred_on??'Date not recorded'}</span><span>{r.vote_kind??'Motion type not recorded'}</span><span>Printed tally: {r.yea_count??'—'} Yes / {r.nay_count??'—'} No</span>{r.journal_page?<span>Page {r.journal_page}</span>:null}{rawMode?<span>{tallyLabel(r.names_match_tally)}</span>:null}<span>{r.source_kind.replaceAll('_',' ')}</span></div>
          {source?<a href={source} target="_blank" rel="noreferrer">Open source ↗</a>:<span>Source link unavailable</span>}
        </article>;
      })}</div>
      <nav className={styles.pagination} aria-label="Committee record pages">
        {result.page>1?<Link href={route+committeeQuery(f,result.page-1)}>← Previous</Link>:<span>Previous</span>}<span>Page {result.page} of {result.pages}</span>{result.page<result.pages?<Link href={route+committeeQuery(f,result.page+1)}>Next →</Link>:<span>Next</span>}
      </nav>
      <p className={styles.note}>Duplicates are grouped and conflicting choices are unknown. Additional source records are excluded from voting totals. Missing records do not imply absence from a vote.</p>
    </section>
  </main>;
}

/** Compare only the same exact stored roll call, never unmatched aggregate rates. */
export interface ComparisonPerson {id:string;name:string}
export interface SharedVote {
  event_id:string;session_name:string;chamber_name:string;session_id:string;chamber_id:string;
  occurred_on:string;bill_identifier:string|null;bill_title:string|null;vote_kind:string;motion_excerpt:string;
  motion_truncated:boolean;source_url:string;source_kind:string;is_passage:boolean;committee:boolean;
  left_choice:string|null;right_choice:string|null;left_party:string|null;right_party:string|null;
}
export const COMPARISON_PEOPLE_SQL=`
  SELECT DISTINCT l.id,l.name FROM legislators l
  JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn'
  JOIN memberships m ON m.legislator_id=l.id
  JOIN legislative_sessions s ON s.id=m.session_id AND s.jurisdiction_id=j.id
  JOIN chambers c ON c.id=m.chamber_id AND c.jurisdiction_id=j.id
  ORDER BY l.name,l.id
`;
// A single exact person/event row is comparable only when its membership
// and choice are unambiguous. The two people must share the SAME vote_event,
// not just a bill identifier or date. No unlinked named ballots are used.
export const SHARED_VOTES_SQL=`
  WITH subjects AS (
    SELECT m.legislator_id,m.id AS membership_id,m.session_id,m.chamber_id,m.party
      FROM memberships m
      JOIN legislators l ON l.id=m.legislator_id
      JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn'
      JOIN legislative_sessions s ON s.id=m.session_id AND s.jurisdiction_id=j.id
      JOIN chambers c ON c.id=m.chamber_id AND c.jurisdiction_id=j.id
     WHERE m.legislator_id IN ($1::uuid,$2::uuid) AND $1::uuid<>$2::uuid
  ), named AS (
    SELECT t.legislator_id,v.id AS event_id,
      CASE WHEN count(DISTINCT t.membership_id)=1 AND count(DISTINCT mv.choice)=1 THEN min(mv.choice) END AS choice,
      CASE WHEN count(DISTINCT t.membership_id)=1 THEN min(t.party) END AS party
      FROM subjects t
      JOIN member_votes mv ON mv.membership_id=t.membership_id
      JOIN vote_events v ON v.id=mv.vote_event_id AND v.session_id=t.session_id AND v.chamber_id=t.chamber_id
     GROUP BY t.legislator_id,v.id
  )
  SELECT v.id AS event_id,s.name AS session_name,c.name AS chamber_name,v.session_id,v.chamber_id,
         v.occurred_on::text,b.identifier AS bill_identifier,b.title AS bill_title,v.vote_kind,
         left(v.motion_text,500) AS motion_excerpt,length(v.motion_text)>500 AS motion_truncated,
         sd.source_url,sd.source_kind,v.is_passage,
         sd.source_kind IN ('senate_committee_minutes','senate_committee_minutes_html','senate_committee_minutes_pdf') AS committee,
         a.choice AS left_choice,z.choice AS right_choice,a.party AS left_party,z.party AS right_party
    FROM named a JOIN named z ON z.event_id=a.event_id AND z.legislator_id=$2
    JOIN vote_events v ON v.id=a.event_id
    JOIN legislative_sessions s ON s.id=v.session_id
    JOIN chambers c ON c.id=v.chamber_id
    JOIN source_documents sd ON sd.id=v.source_document_id
    LEFT JOIN bills b ON b.id=v.bill_id AND b.session_id=v.session_id
   WHERE a.legislator_id=$1
   ORDER BY v.occurred_on DESC,v.id DESC
`;

export type CompareParams=Record<string,string|string[]|undefined>;
export type CompareFilters={left:string;right:string;term:string;scope:'noncommittee'|'all'|'passage'|'committee';result:'all'|'agree'|'differ'|'unknown';q:string;page:number};
function scalar(v:string|string[]|undefined){return typeof v==='string'?v:'';}
export function comparePeople(params:CompareParams,people:readonly ComparisonPerson[]){
  const a=scalar(params.left),b=scalar(params.right);
  const left=people.find(p=>p.id===a),right=people.find(p=>p.id===b&&p.id!==a);
  return {left,right,duplicate:!!a&&a===b};
}
export function sharedTerm(r:SharedVote){return r.session_id+':'+r.chamber_id;}
export function comparisonTerms(rows:SharedVote[]){
  const terms=new Map<string,{id:string;label:string}>();
  for(const r of rows){const id=sharedTerm(r);if(!terms.has(id))terms.set(id,{id,label:r.session_name+' · '+r.chamber_name});}
  return [...terms.values()];
}
function binary(v:string|null){return v==='yea'||v==='nay';}
export function compareResult(r:SharedVote):'agree'|'differ'|'unknown'{
  return binary(r.left_choice)&&binary(r.right_choice)?r.left_choice===r.right_choice?'agree':'differ':'unknown';
}
export function compareFilters(p:CompareParams,left:string,right:string,rows:SharedVote[]):CompareFilters{
  const term=scalar(p.term),scope=scalar(p.scope),result=scalar(p.result),page=scalar(p.page);
  return {left,right,term:comparisonTerms(rows).some(t=>t.id===term)?term:'all',
    scope:scope==='all'||scope==='passage'||scope==='committee'?scope:'noncommittee',
    result:result==='agree'||result==='differ'||result==='unknown'?result:'all',
    q:scalar(p.q).trim().slice(0,160),page:/^\d{1,6}$/.test(page)?Math.max(1,Number(page)):1};
}
export function comparableScope(rows:SharedVote[],f:CompareFilters){
  return rows.filter(r=>(f.term==='all'||sharedTerm(r)===f.term)&&
    (f.scope==='all'||f.scope==='committee'&&r.committee||f.scope==='passage'&&r.is_passage&&!r.committee||f.scope==='noncommittee'&&!r.committee));
}
export function compareSummary(rows:SharedVote[]){
  const agree=rows.filter(r=>compareResult(r)==='agree').length,differ=rows.filter(r=>compareResult(r)==='differ').length;
  const n=agree+differ,comparable=rows.filter(r=>compareResult(r)!=='unknown');
  return {shared:rows.length,agree,differ,unknown:rows.length-n,n,agreement:n?agree/n:undefined,
    leftYes:comparable.filter(r=>r.left_choice==='yea').length,rightYes:comparable.filter(r=>r.right_choice==='yea').length};
}
export function filterSharedVotes(rows:SharedVote[],f:CompareFilters){
  const q=f.q.toLowerCase().replace(/\s+/g,' ');
  return comparableScope(rows,f).filter(r=>(f.result==='all'||compareResult(r)===f.result)&&
    (!q||[r.bill_identifier,r.bill_title,r.motion_excerpt,r.occurred_on,r.vote_kind].filter(Boolean).join(' ').toLowerCase().replace(/\s+/g,' ').includes(q)||
      (!!r.bill_identifier&&r.bill_identifier.toLowerCase().replace(/\s+/g,'')===q.replace(/\s+/g,''))));
}
export function comparisonPage(rows:SharedVote[],request:number){
  const size=30,pages=Math.max(1,Math.ceil(rows.length/size)),page=Math.max(1,Math.min(pages,request)),offset=(page-1)*size;
  return {rows:rows.slice(offset,offset+size),total:rows.length,page,pages,offset};
}
export function compareQuery(f:CompareFilters,page:number){
  const p=new URLSearchParams();
  for(const k of ['left','right','term','scope','result','q'] as const)if(f[k]&&!(f[k]==='all'&&(k==='term'||k==='result'))&&!(k==='scope'&&f[k]==='noncommittee'))p.set(k,f[k]);
  if(page>1)p.set('page',String(page));return p.toString()?'?'+p.toString():'';
}

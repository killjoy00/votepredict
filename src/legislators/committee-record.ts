/** Descriptive, read-only historical committee ledger. Never a forecasting feature. */
export interface CommitteeRecord {
  family:'accepted'|'raw';
  record_key:string;
  membership_id:string;
  occurred_on:string|null;
  committee:string|null;
  bill_identifier:string|null;
  bill_title:string|null;
  vote_kind:string|null;
  motion_excerpt:string|null;
  motion_truncated:boolean|null;
  choice:string|null;
  yea_count:number|null;
  nay_count:number|null;
  source_kind:string;
  source_url:string;
  journal_page:string|null;
  names_match_tally:boolean|null;
}

export const ACCEPTED_COMMITTEE_SQL = `
  WITH target AS (
    SELECT m.id AS membership_id, v.id AS event_id,
           CASE WHEN count(DISTINCT mv.choice)=1 THEN min(mv.choice) END AS choice
      FROM memberships m
      JOIN member_votes mv ON mv.membership_id=m.id
      JOIN vote_events v ON v.id=mv.vote_event_id AND v.session_id=m.session_id AND v.chamber_id=m.chamber_id
      JOIN source_documents sd ON sd.id=v.source_document_id
       AND sd.session_id=v.session_id AND sd.chamber_id=v.chamber_id
      JOIN chambers c ON c.id=m.chamber_id AND c.slug='senate'
     WHERE m.legislator_id=$1
       AND sd.source_kind IN ('senate_committee_minutes','senate_committee_minutes_html','senate_committee_minutes_pdf')
       AND v.is_passage IS FALSE
     GROUP BY m.id,v.id
  )
  SELECT 'accepted'::text AS family,t.event_id::text AS record_key,t.membership_id,v.occurred_on::text,
         COALESCE(NULLIF(sd.metadata->>'committeeName',''),
                  NULLIF(sd.metadata#>>'{rawPrepassageVotes,hearing,committeeName}',''),
                  NULLIF(sd.metadata#>>'{rawPrepassageVotes,committeeName}','')) AS committee,
         b.identifier AS bill_identifier,b.title AS bill_title,v.vote_kind,
         left(v.motion_text,500) AS motion_excerpt,length(v.motion_text)>500 AS motion_truncated,
         t.choice,v.yea_count,v.nay_count,sd.source_kind,sd.source_url,v.journal_page,
         NULL::boolean AS names_match_tally
    FROM target t
    JOIN vote_events v ON v.id=t.event_id
    JOIN source_documents sd ON sd.id=v.source_document_id
    LEFT JOIN bills b ON b.id=v.bill_id AND b.session_id=v.session_id
   ORDER BY v.occurred_on DESC NULLS LAST,v.id DESC,t.membership_id
`;

// Raw observations have a different identity and trust boundary. Do not add
// these counts to accepted events or deduplicate across the families by text.
export const RAW_COMMITTEE_SQL = `
  WITH target AS MATERIALIZED (
    SELECT DISTINCT mm.source_document_id,mm.record_ordinal,m.id AS membership_id,m.session_id,s.slug AS session_slug
      FROM memberships m
      JOIN legislative_sessions s ON s.id=m.session_id
      JOIN chambers c ON c.id=m.chamber_id AND c.slug='senate'
      JOIN senate_raw_vote_member_mentions mm ON mm.membership_id=m.id AND mm.role='voter'
      JOIN source_documents sd ON sd.id=mm.source_document_id AND sd.session_id=m.session_id AND sd.chamber_id=m.chamber_id
     WHERE m.legislator_id=$1
  ), choices AS (
    SELECT t.source_document_id,t.record_ordinal,t.membership_id,t.session_id,t.session_slug,
           CASE WHEN count(DISTINCT mv.choice)=1 THEN min(mv.choice) END AS choice
      FROM target t
      JOIN senate_raw_member_votes_v mv ON mv.source_document_id=t.source_document_id AND mv.record_ordinal=t.record_ordinal
        AND mv.membership_id=t.membership_id
     GROUP BY t.source_document_id,t.record_ordinal,t.membership_id,t.session_id,t.session_slug
  )
  SELECT 'raw'::text AS family,t.source_document_id::text||':'||t.record_ordinal::text AS record_key,
         t.membership_id,r.occurred_on::text,NULLIF(r.committee,'') AS committee,
         COALESCE(b.identifier,r.bill_identifier_raw) AS bill_identifier,b.title AS bill_title,r.vote_kind,
         left(r.motion_text,500) AS motion_excerpt,length(r.motion_text)>500 AS motion_truncated,
         t.choice,r.yea_count,r.nay_count,r.source_type AS source_kind,r.source_url,
         NULL::text AS journal_page,r.names_match_tally
    FROM choices t
    JOIN senate_raw_vote_records_v r ON r.source_document_id=t.source_document_id
      AND r.record_ordinal=t.record_ordinal AND r.session_slug=t.session_slug
    LEFT JOIN bills b ON b.id=r.bill_id AND b.session_id=t.session_id
   WHERE r.venue='committee' AND r.method='roll_call'
   ORDER BY r.occurred_on DESC NULLS LAST,t.source_document_id,t.record_ordinal,t.membership_id
`;

export type CommitteeParams=Record<string,string|string[]|undefined>;
export type CommitteeFilters={family:'accepted'|'raw';term:string;committee:string;choice:string;tally:string;q:string;page:number};
function scalar(v:string|string[]|undefined){return typeof v==='string'?v:'';}
export function normalizeCommitteeRecords(rows:CommitteeRecord[]){
  const grouped=new Map<string,CommitteeRecord>();
  for(const r of rows){
    const key=[r.family,r.membership_id,r.record_key].join(':');
    const prior=grouped.get(key);
    if(!prior){grouped.set(key,{...r});continue;}
    // A repeated identity with conflicting choices is explicitly unknown.
    if(prior.choice!==r.choice)prior.choice=null;
    if(prior.names_match_tally!==r.names_match_tally)prior.names_match_tally=null;
  }
  return [...grouped.values()];
}
export function committeeFilters(params:CommitteeParams,terms:readonly {membership_id:string}[],rows:CommitteeRecord[]):CommitteeFilters{
  const family=scalar(params.family)==='raw'?'raw':'accepted';
  const term=scalar(params.term),committee=scalar(params.committee),choice=scalar(params.choice),tally=scalar(params.tally),page=scalar(params.page);
  return {family,term:terms.some(t=>t.membership_id===term)?term:'all',
    committee:rows.some(r=>r.family===family&&r.committee===committee)?committee:'all',
    choice:['yea','nay','other','conflict'].includes(choice)?choice:'all',
    tally:family==='raw'&&['matched','mismatch','unknown'].includes(tally)?tally:'all',
    q:scalar(params.q).trim().slice(0,160),page:/^\d{1,6}$/.test(page)?Math.max(1,Number(page)):1};
}
export function choiceCategory(choice:string|null){
  return choice===null?'conflict':choice==='yea'||choice==='nay'?choice:'other';
}
export function tallyCategory(v:boolean|null){return v===true?'matched':v===false?'mismatch':'unknown';}
export function filterCommitteeRecords(rows:CommitteeRecord[],f:CommitteeFilters){
  const q=f.q.toLowerCase().replace(/\s+/g,' ');
  return rows.filter(r=>r.family===f.family&&(f.term==='all'||r.membership_id===f.term)&&
    (f.committee==='all'||r.committee===f.committee)&&(f.choice==='all'||choiceCategory(r.choice)===f.choice)&&
    (f.tally==='all'||tallyCategory(r.names_match_tally)===f.tally)&&
    (!q||[r.bill_identifier,r.bill_title,r.motion_excerpt,r.occurred_on,r.committee,r.vote_kind].filter(Boolean).join(' ').toLowerCase().replace(/\s+/g,' ').includes(q)||
      (!!r.bill_identifier&&r.bill_identifier.toLowerCase().replace(/\s+/g,'')===q.replace(/\s+/g,''))));
}
export function committeeSummary(rows:CommitteeRecord[],family:CommitteeRecord['family']){
  const r=rows.filter(x=>x.family===family);
  return {total:r.length,yea:r.filter(x=>x.choice==='yea').length,nay:r.filter(x=>x.choice==='nay').length,
    other:r.filter(x=>choiceCategory(x.choice)==='other').length,conflicts:r.filter(x=>x.choice===null).length,
    matched:r.filter(x=>x.names_match_tally===true).length,committees:new Set(r.flatMap(x=>x.committee?.trim()?[x.committee.trim().toLowerCase()]:[])).size};
}
export const COMMITTEE_PAGE_SIZE=30;
export function committeePage(rows:CommitteeRecord[],requestedPage:number){
  const pages=Math.max(1,Math.ceil(rows.length/COMMITTEE_PAGE_SIZE));
  const page=Math.min(pages,Math.max(1,requestedPage)),offset=(page-1)*COMMITTEE_PAGE_SIZE;
  return {rows:rows.slice(offset,offset+COMMITTEE_PAGE_SIZE),total:rows.length,page,pages,offset};
}
export function committeeQuery(f:CommitteeFilters,page:number){
  const params=new URLSearchParams();
  if(f.family==='raw')params.set('family','raw');
  for(const key of ['term','committee','choice','tally','q'] as const)if(f[key]&&f[key]!=='all')params.set(key,f[key]);
  if(page>1)params.set('page',String(page));
  const s=params.toString();return s?'?'+s:'';
}

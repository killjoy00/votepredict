import { pool } from '@/lib/db';
import type { Pool } from 'pg';
import { MAX_DOCUMENT_CHARS, compareBillText, type Comparison } from './compare';
import { one, validId, selectPair, type CompareParams, type VersionMeta } from './compare-selection';

type Session={id:string;slug:string;name:string};
type Bill={id:string;identifier:string;title:string;session_slug:string;session_name:string;source_url:string|null};
type SearchResult=Bill&{version_count:number;text_count:number};
type Original={id:string;raw_text:string|null};
export type WorkspaceData={
  sessions:Session[];matches:SearchResult[];q:string;session:string;bill?:Bill;
  versions:VersionMeta[];left?:VersionMeta;right?:VersionMeta;
  comparison?:Comparison;originals?:{before:string;after:string};error?:string;
};
// Official Minnesota text is stored in two places. Captures add the engrossments and
// conference reports that bill_versions lacks. Amendments are not versions of a bill.
// One version can have several captures, some truncated, so the longest text wins.
const VERSIONS=(bill:string)=>`(
  SELECT id,version_key,published_at,text_url,source_url,text_hash,raw_text FROM bill_versions WHERE bill_id=${bill}
  UNION ALL
  SELECT id,CASE WHEN label=source_locator THEN 'Version '||trim(both '/' from replace(label,'versions/','')) ELSE label END,
         published_at,url,url,text_hash,raw_text FROM (
    SELECT DISTINCT ON (c.family,c.source_locator) c.id,c.source_locator,c.source_url url,c.raw_text,
           min(c.printed_label) FILTER (WHERE c.printed_label<>c.source_locator) OVER w printed,
           coalesce(min(c.printed_label) FILTER (WHERE c.printed_label<>c.source_locator) OVER w,c.source_locator) label,
           (min(c.posted_on) OVER w)::timestamp AT TIME ZONE 'UTC' published_at,c.extracted_text_sha256::text text_hash
      FROM senate_official_bill_text_captures c
     WHERE c.bill_id=${bill} AND c.family<>'amendment'
    WINDOW w AS (PARTITION BY c.family,c.source_locator)
     ORDER BY c.family,c.source_locator,char_length(c.raw_text) DESC,c.fetched_at DESC,c.id) capture
   WHERE NOT EXISTS (SELECT 1 FROM bill_versions v WHERE v.bill_id=${bill} AND v.raw_text ~ '[^[:space:]]'
     AND (v.text_url=capture.url OR v.raw_text=capture.raw_text
       OR lower(split_part(v.version_key,E'\\n',1))=lower(capture.printed)))
)`;
export async function loadComparisonWorkspace(params:CompareParams,database:Pick<Pool,'connect'>=pool,jurisdictionSlug='us-mn'):Promise<WorkspaceData> {
  const q=one(params.q).slice(0,160),requestedSession=one(params.session).slice(0,100);
  const billId=one(params.bill),from=one(params.from),to=one(params.to);
  const data:WorkspaceData={sessions:[],matches:[],q,session:'',versions:[]};
  const client=await database.connect();
  let before:string|undefined,after:string|undefined;
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '12s'");
    data.sessions=(await client.query<Session>('SELECT s.id,s.slug,s.name FROM legislative_sessions s JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE j.slug=$1 ORDER BY s.starts_on DESC NULLS LAST,s.slug DESC,s.id',[jurisdictionSlug])).rows;
    data.session=data.sessions.some(s=>s.slug===requestedSession)?requestedSession:'';
    if(q||data.session) {
      const escaped=q.replace(/[\\%_]/g,m=>'\\'+m);
      // Limit bills first, then count stored-text rows only for that bounded set.
      data.matches=(await client.query<SearchResult>(
        `WITH matched AS (SELECT b.id,b.identifier,b.title,b.source_url,s.slug session_slug,s.name session_name,s.starts_on FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE j.slug=$6 AND ($1='' OR s.slug=$1) AND ($2='' OR b.identifier ILIKE $3 OR b.title ILIKE $3 OR replace(b.identifier,' ','') ILIKE $4) ORDER BY (lower(replace(b.identifier,' ',''))=lower($5)) DESC,s.starts_on DESC NULLS LAST,b.identifier,b.id LIMIT 40) SELECT m.id,m.identifier,m.title,m.source_url,m.session_slug,m.session_name,v.version_count,v.text_count FROM matched m CROSS JOIN LATERAL (SELECT count(*)::int version_count,count(*) FILTER(WHERE raw_text ~ '[^[:space:]]')::int text_count FROM ${VERSIONS('m.id')} stored) v ORDER BY (lower(replace(m.identifier,' ',''))=lower($5)) DESC,m.starts_on DESC NULLS LAST,m.identifier,m.id`,
        [data.session,q,'%'+escaped+'%','%'+escaped.replace(/\s/g,'')+'%',q.replace(/\s/g,''),jurisdictionSlug]
      )).rows;
    }
    if(['bill','from','to'].some(key=>Array.isArray(params[key]))) {data.error='Supply a single bill and one identifier per version.';return data;}
    if(!billId) {
      if(from||to)data.error='Select a bill before choosing its versions.';
      return data;
    }
    if(!validId(billId)) {data.error='Invalid bill identifier.';return data;}
    data.bill=(await client.query<Bill>('SELECT b.id,b.identifier,b.title,b.source_url,s.slug session_slug,s.name session_name FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE b.id=$1::uuid AND j.slug=$2',[billId,jurisdictionSlug])).rows[0];
    if(!data.bill){data.error='This bill is not in the stored corpus.';return data;}
    data.versions=(await client.query<VersionMeta>(
      `SELECT id,version_key,to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD') published_on,text_url,source_url,text_hash,(raw_text ~ '[^[:space:]]') has_text,coalesce(char_length(raw_text),0) chars FROM ${VERSIONS('$1::uuid')} stored ORDER BY published_at ASC NULLS LAST,substring(version_key from '^(?:Version )?([0-9]+)')::int NULLS FIRST,version_key,id`,[billId]
    )).rows;
    const pair=selectPair(data.versions,from,to);
    data.left=pair.left;data.right=pair.right;data.error=pair.error;
    if(!pair.left||!pair.right)return data;
    if(pair.left.chars>MAX_DOCUMENT_CHARS||pair.right.chars>MAX_DOCUMENT_CHARS){
      data.error='A selected version exceeds the comparison size limit. Open the official source instead.';return data;
    }
    const texts=(await client.query<Original>(`SELECT id,raw_text FROM ${VERSIONS('$1::uuid')} stored WHERE id=ANY($2::uuid[])`,[billId,[pair.left.id,pair.right.id]])).rows;
    before=texts.find(x=>x.id===pair.left!.id)?.raw_text??undefined;
    after=texts.find(x=>x.id===pair.right!.id)?.raw_text??undefined;
    if(!before?.trim()||!after?.trim()){data.error='A selected version has no comparable stored text.';return data;}
  } finally {
    try{await client.query('ROLLBACK');}finally{client.release();}
  }
  // Release the database connection before CPU-bound comparison.
  if(before!==undefined&&after!==undefined) {
    try{data.comparison=compareBillText(before,after);data.originals={before,after};}
    catch(error){data.error=error instanceof Error?error.message:'Unable to compare these documents.';}
  }
  return data;
}

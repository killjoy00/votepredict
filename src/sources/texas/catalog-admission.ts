import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PoolClient } from 'pg';
import { getTexasRegularSession } from './sessions';

export const FILED_PLAN_SHA = '959075949d66bcc3e3e379e2254c8064ca6aa04d78763482ba7a1a862b2e71c3';
const ORIGINAL_RUN = 49415116106;
const ORIGINAL_ARTIFACT = 16819119623;
const PLAN_ARTIFACT = 16831245940;
const REPORTS = [
  ['87R','HB',4671,'3a5e71a3da8cb15c9169c02f39d907500ca6b6d365a5a75460c46e52d7df0255',4703588,'2026-12-14T23:03:24.657721+00:00','7/7/2021'],
  ['87R','SB',2256,'d42815b5d070f898f7ef437d1fc4a45227d5e7ca542dfc2fee4f43f8a9306b94',1945618,'2026-12-14T23:03:26.936346+00:00','7/7/2021'],
  ['88R','HB',5413,'03dad7af07620da5dcb309d47f52f5e40b7f820fef5864212065ecdbc86d1ee0',5534776,'2026-12-14T23:03:54.751939+00:00','5/30/2023'],
  ['88R','SB',2633,'920cc9ab1e2e417c136107aed0f9e03f4b9169558f2febbaa80a5506d1e929be',2316319,'2026-12-14T23:03:57.492150+00:00','5/30/2023'],
  ['89R','HB',5644,'bc6a5c3c6c69b2ef85406492dd65808e565550eca8a664b777e7d1da9407f95c',5100483,'2026-12-14T23:04:24.882732+00:00','7/9/2025'],
  ['89R','SB',3075,'ec9bdc3bd89d9f08fbc4415ca9cdc3e373a804239135838ed5159284ef9ca2c2',2613596,'2026-12-14T23:04:27.528297+00:00','7/9/2025'],
] as const;

type CatalogRow = {
  session:string; chamber:string; bill:string; caption:string; number:number;
  displayedAuthors:string; displayedSponsors:string|null; reportedLastAction:string;
  reportDate:string; reportBillUrl:string; historySourceUrl:string;
  filedReportSha256:string; filedReportUrl:string;
};
type VerifiedCatalog = { rows:CatalogRow[]; planSha256:string; planOriginal:Buffer; reportOriginals:ReadonlyMap<string,Buffer> };
const sha=(body:Buffer)=>createHash('sha256').update(body).digest('hex');
const reportUrl=(s:string,c:string)=>'ftp://ftp.legis.state.tx.us/bills/'+s.toLowerCase()+'/reports/'+(c==='HB'?'house':'senate')+'filed.htm';

/** This is the exact independently reconstructed 23,692-bill plan, not a
 * general-purpose loader for arbitrary uploaded JSON. Keep the original bytes. */
export function verifyTexasFiledCatalog(directory:string):VerifiedCatalog {
  const bytes=readFileSync(join(directory,'bill-plan.json'));
  if(sha(bytes)!==FILED_PLAN_SHA)throw Error('Texas catalog plan fingerprint mismatch');
  const rows=JSON.parse(bytes.toString('utf8')) as CatalogRow[];
  if(!Array.isArray(rows)||rows.length!==23692)throw Error('Texas catalog denominator mismatch');
  const observed=new Set<string>();
  const reportOriginals=new Map<string,Buffer>();
  for(const [session,chamber,count,digest,size,,reportDate] of REPORTS) {
    const body=readFileSync(join(directory,'filed-originals',digest+'.html'));
    if(body.length!==size||sha(body)!==digest)throw Error('Texas filed-report original fingerprint mismatch');
    reportOriginals.set(digest,body);
    const scope=rows.filter(r=>r.session===session&&r.chamber===chamber);
    if(scope.length!==count)throw Error('Texas catalog chamber denominator mismatch');
    for(const row of scope) {
      const key=session+':'+row.bill;
      const expectedLink='http://capitol.texas.gov/BillLookup/History.aspx?LegSess='+session+'&Bill='+row.bill;
      if(observed.has(key)||!Number.isSafeInteger(row.number)||row.number<1||row.bill!==chamber+row.number||
         !row.caption.trim()||row.filedReportSha256!==digest||row.filedReportUrl!==reportUrl(session,chamber)||
         row.reportDate!==reportDate||row.reportBillUrl!==expectedLink)
        throw Error('Texas catalog bill binding mismatch');
      observed.add(key);
    }
  }
  if(observed.size!==rows.length)throw Error('Unrecognized Texas scope');
  return {rows,planSha256:FILED_PLAN_SHA,planOriginal:bytes,reportOriginals};
}

/** Store original entity bytes in the existing immutable content archive.
 * No forecast observation, evidence item, or feature is created. */
async function retainCatalogOriginal(client:PoolClient,body:Buffer,expected:string,mediaType:string){
  if(sha(body)!==expected)throw Error('Texas original fingerprint mismatch before retention');
  await client.query('INSERT INTO evidence_content_blobs(sha256,body,media_type) VALUES($1,$2,$3) ON CONFLICT(sha256) DO NOTHING',[expected,body,mediaType]);
  const stored=(await client.query<{bytes:number;verified:boolean;media_type:string}>(
    "SELECT octet_length(body)::int AS bytes,encode(sha256(body),'hex')=sha256 AS verified,media_type FROM evidence_content_blobs WHERE sha256=$1",[expected])).rows;
  if(stored.length!==1||stored[0].bytes!==body.length||!stored[0].verified||stored[0].media_type!==mediaType)throw Error('Immutable Texas original readback mismatch');
}
async function oneId(client:PoolClient,sql:string,params:unknown[]):Promise<string> {
  const r=await client.query<{id:string}>(sql,params);
  if(r.rows.length!==1)throw Error('Texas database scope could not be resolved uniquely');
  return r.rows[0].id;
}

/** Deliberately insert-only and transaction-scoped. Caller must decide commit
 * after the existing database admission and cross-state gates are satisfied.
 * Current checked-in CLI only rehearses on disposable PostgreSQL. */
export async function applyTexasFiledCatalog(client:PoolClient,catalog:VerifiedCatalog) {
  if(catalog.planSha256!==FILED_PLAN_SHA||catalog.rows.length!==23692||sha(catalog.planOriginal)!==FILED_PLAN_SHA||catalog.reportOriginals.size!==6)throw Error('Unverified Texas catalog');
  // Do not trust mutable caller-provided parsed objects without rechecking the pinned original.
  if(JSON.stringify(catalog.rows)!==JSON.stringify(JSON.parse(catalog.planOriginal.toString('utf8'))))throw Error('Parsed catalog differs from exact original');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('texas-filed-catalog-v1'))");
  await client.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-tx','Texas','US') ON CONFLICT(slug) DO NOTHING");
  const jurisdiction=await oneId(client,"SELECT id::text FROM jurisdictions WHERE slug='us-tx' AND name='Texas' AND country_code='US'",[]);
  await retainCatalogOriginal(client,catalog.planOriginal,FILED_PLAN_SHA,'application/vnd.votepredict.texas-filed-bill-plan+json');
  let inserted=0;
  for(const [session,chamber,count,digest,size,retrievedAt,reportDate] of REPORTS) {
    const meta=getTexasRegularSession(session);
    const chamberSlug=chamber==='HB'?'house':'senate';
    const chamberName=chamber==='HB'?'Texas House of Representatives':'Texas Senate';
    const kind=chamber==='HB'?'lower':'upper';
    const sessionName=meta.legislature+'th Texas Legislature, Regular Session';
    await client.query("INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on,is_current) VALUES($1,$2,$3,$4,$5,false) ON CONFLICT(jurisdiction_id,slug) DO NOTHING",[jurisdiction,meta.slug,sessionName,meta.convenesOn,meta.adjournsOn]);
    const sid=await oneId(client,"SELECT id::text FROM legislative_sessions WHERE jurisdiction_id=$1 AND slug=$2 AND starts_on=$3 AND ends_on=$4 AND NOT is_current",[jurisdiction,meta.slug,meta.convenesOn,meta.adjournsOn]);
    await client.query("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,$2,$3,$4) ON CONFLICT(jurisdiction_id,slug) DO NOTHING",[jurisdiction,chamberSlug,chamberName,kind]);
    const cid=await oneId(client,"SELECT id::text FROM chambers WHERE jurisdiction_id=$1 AND slug=$2 AND kind=$3",[jurisdiction,chamberSlug,kind]);
    const url=reportUrl(session,chamber);
    const original=catalog.reportOriginals.get(digest);
    if(!original||original.length!==size)throw Error('Missing exact filed-report body');
    await retainCatalogOriginal(client,original,digest,'text/html');
    await client.query("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,fetched_at,content_sha256,metadata) VALUES($1,$2,$3,'texas_filed_bill_report',$4,$5,$6,$7::jsonb) ON CONFLICT(source_url,content_sha256) DO NOTHING",[jurisdiction,sid,cid,url,retrievedAt,digest,JSON.stringify({bytes:size,reportDate,originalRun:ORIGINAL_RUN,originalArtifact:ORIGINAL_ARTIFACT,planArtifact:PLAN_ARTIFACT,retainedBodySha256:digest,retainedPlanSha256:FILED_PLAN_SHA,modelEligible:false})]);
    const sourceId=await oneId(client,"SELECT id::text FROM source_documents WHERE jurisdiction_id=$1 AND session_id=$2 AND chamber_id=$3 AND source_kind='texas_filed_bill_report' AND source_url=$4 AND content_sha256=$5 AND metadata->>'retainedBodySha256'=$5 AND metadata->>'retainedPlanSha256'=$6",[jurisdiction,sid,cid,url,digest,FILED_PLAN_SHA]);
    const scope=catalog.rows.filter(r=>r.session===session&&r.chamber===chamber);
    if(scope.length!==count)throw Error('Texas catalog count changed');
    for(let offset=0;offset<scope.length;offset+=500) {
      const records=scope.slice(offset,offset+500).map(r=>({identifier:r.bill,title:r.caption,source_url:r.reportBillUrl,metadata:{texasFiledCatalog:{planSha256:FILED_PLAN_SHA,sourceDocumentId:sourceId,reportSha256:digest,reportDate,displayedAuthors:r.displayedAuthors,displayedSponsors:r.displayedSponsors,reportedLastAction:r.reportedLastAction,historySourceUrl:r.historySourceUrl,scope:'filed_report_metadata_only',modelEligible:false}}}));
      const result=await client.query("INSERT INTO bills(session_id,originating_chamber_id,identifier,title,source_url,metadata) SELECT $1,$2,r.identifier,r.title,r.source_url,r.metadata FROM jsonb_to_recordset($3::jsonb) r(identifier text,title text,source_url text,metadata jsonb) ON CONFLICT(session_id,identifier) DO NOTHING",[sid,cid,JSON.stringify(records)]);
      inserted+=result.rowCount??0;
      // Existing rows may later contain more verified information. Never
      // overwrite them; fail if their original catalog bindings disagree.
      const verified=await client.query<{n:number}>(`SELECT count(*)::int AS n FROM jsonb_to_recordset($3::jsonb) r(identifier text,title text,source_url text,metadata jsonb) JOIN bills b ON b.session_id=$1 AND b.identifier=r.identifier AND b.originating_chamber_id=$2 WHERE b.metadata->'texasFiledCatalog'=r.metadata->'texasFiledCatalog' AND b.title=r.title AND b.source_url=r.source_url`,[sid,cid,JSON.stringify(records)]);
      if(verified.rows[0].n!==records.length)throw Error('Existing Texas bill conflicts with catalog admission');
    }
  }
  const result=await client.query<{n:number}>(`SELECT count(*)::int AS n FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE j.slug='us-tx' AND s.slug IN('87r','88r','89r') AND b.metadata#>>'{texasFiledCatalog,planSha256}'=$1`,[FILED_PLAN_SHA]);
  if(result.rows[0].n!==23692)throw Error('Texas catalog readback mismatch');
  return {inserted,verified:result.rows[0].n};
}

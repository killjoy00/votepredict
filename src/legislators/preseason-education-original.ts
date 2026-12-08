import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import leads from '../../docs/evaluation/source-proof/2027-education-questionnaire-leads-20261127.json';
import {isIncoming,previewRoster,ROSTER_SHA} from './preseason-preview';

const RECEIPT='application/vnd.votepredict.2027-preseason-source-review+json';
const EVENT='application/vnd.votepredict.2027-preseason-archive-event+json';
const KIND='published_education_questionnaire_pdf';
const MAX_PDF=2*1024*1024;
const MAX_METADATA=128*1024;
const PDF_URL=/^https:\/\/www\.edmnvotes\.org\/wp-content\/uploads\/2026\/(?:07|09)\/[A-Za-z0-9-]+\.pdf$/;
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const isSha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
type Obj=Record<string,unknown>;
const obj=(v:unknown):Obj|undefined=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:undefined;
export type EducationReviewTarget={lrlId:string;seat:string;name:string;sourceUrl:string;batch:'education-1'|'education-2'};
export type BlobRow={sha256:string;media_type:string;body:Buffer};

export function educationReviewTargets():EducationReviewTarget[]{
  const members=previewRoster();
  if(leads.schemaVersion!=='2027-education-questionnaire-leads-v1'||leads.session!=='2027-2028'||leads.rosterSha256!==ROSTER_SHA||
    leads.publisher!=='Education Minnesota'||leads.indexUrl!=='https://www.edmnvotes.org/voter-guide/'||
    leads.matchedLinks!==32||leads.sources.length!==32||leads.rawBodyRetained!==false||leads.servingEligible!==false||
    leads.canonicalWriteAllowed!==false||leads.modelWeight!==0||new Set(leads.sources.map(s=>s.lrlId)).size!==32||
    new Set(leads.sources.map(s=>s.url)).size!==32)throw Error('education_review_inventory');
  return [...leads.sources].sort((a,b)=>Number(a.lrlId)-Number(b.lrlId)).map((s,i)=>{
    const m=members.find(m=>m.lrlId===s.lrlId&&m.seat===s.seat&&m.name===s.name&&m.electionName===s.electionName);
    const district=s.seat.split(':')[1].padStart(s.seat.startsWith('house:')?3:2,'0');
    if(!m||!isIncoming(m)||!PDF_URL.test(s.url)||!new URL(s.url).pathname.split('/').pop()?.startsWith(district+'-')||
      s.rawBodyRetained!==false||s.semanticReviewVerified!==false)throw Error('education_review_target');
    return {lrlId:s.lrlId,seat:s.seat,name:s.name,sourceUrl:s.url,batch:i<16?'education-1':'education-2'};
  });
}
// Link only the member's exact pinned publisher URL; the private route
// still independently checks authorization, ledger, digest and PDF bytes.
export function educationOriginalHref(lrlId:string,sourceUrl:string):string|undefined{
  try{
    const target=educationReviewTargets().find(t=>t.lrlId===lrlId&&t.sourceUrl===sourceUrl);
    return target?'/api/legislators/preseason/'+target.lrlId+'/education-original':undefined;
  }catch{return undefined;}
}
function checkedMetadata(row:BlobRow,type:string):Obj|undefined{
  if(row.media_type!==type||!Buffer.isBuffer(row.body)||row.body.length<1||row.body.length>MAX_METADATA||
    !isSha(row.sha256)||hash(row.body)!==row.sha256)return;
  try{return obj(JSON.parse(row.body.toString('utf8')));}catch{return;}
}
export function educationReceipt(target:EducationReviewTarget,rows:BlobRow[]){
  if(rows.length!==1)return;
  const r=checkedMetadata(rows[0],RECEIPT);
  if(!r||r.schemaVersion!=='2027-preseason-source-review-v1'||r.session!=='2027-2028'||
    r.rosterSha256!==ROSTER_SHA||r.lrlId!==target.lrlId||r.seat!==target.seat||r.sourceUrl!==target.sourceUrl||
    r.sourceKind!==KIND||r.publisher!=='Education Minnesota'||r.identityNameMentioned!==true||
    r.rawBodyRetained!==true||r.reviewRequired!==true||r.servingEligible!==false||r.canonicalWriteAllowed!==false||
    r.modelWeight!==0||r.claimedPublicationAt!==null||!isSha(r.bodySha256)||typeof r.runId!=='string'||
    !/^\d{1,20}:1$/.test(r.runId)||typeof r.bodyBytes!=='number'||!Number.isSafeInteger(r.bodyBytes)||
    r.bodyBytes<300||r.bodyBytes>MAX_PDF||typeof r.observedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(r.observedAt)||
    !Number.isFinite(Date.parse(r.observedAt)))return;
  return {receiptSha:rows[0].sha256,sourceSha:r.bodySha256,bytes:r.bodyBytes,runId:r.runId,observedAt:r.observedAt};
}
type Receipt=NonNullable<ReturnType<typeof educationReceipt>>;
export function educationLedger(target:EducationReviewTarget,receipt:Receipt,rows:BlobRow[]):boolean{
  if(rows.length!==2)return false;
  const events=rows.map(r=>checkedMetadata(r,EVENT));
  const start=events.find(e=>e?.state==='started'),end=events.find(e=>e?.state==='completed'||e?.state==='partial_failure');
  if(!start||!end||!events.every(e=>e?.schemaVersion==='2027-preseason-archive-event-v1'&&e.runId===receipt.runId&&e.batch===target.batch)||
    start.auth!=='existing-protected-neon-role-switch'||typeof start.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(start.day)||
    end.day!==start.day)return false;
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(receipt.observedAt));
  if(start.day!==day)return false;
  const s=obj(end.summary);
  const validCount=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=16;
  return !!s&&s.batch===target.batch&&s.targets===16&&s.attempted===16&&validCount(s.rawBodiesRetained)&&s.rawBodiesRetained>0&&
    validCount(s.membersObserved)&&s.membersObserved===s.rawBodiesRetained&&validCount(s.previouslyArchived)&&validCount(s.failed)&&
    s.rawBodiesRetained+s.previouslyArchived+s.failed===16&&s.servingEvidenceCreated===0&&
    (end.state==='completed'?s.failed===0:s.failed>0);
}
export function verifiedEducationPdf(receipt:Receipt,rows:BlobRow[]):Buffer|undefined{
  if(rows.length!==1)return;
  const row=rows[0];
  if(row.media_type!=='application/pdf'||!Buffer.isBuffer(row.body)||row.sha256!==receipt.sourceSha||
    row.body.length!==receipt.bytes||row.body.length<300||row.body.length>MAX_PDF||
    row.body.subarray(0,5).toString('ascii')!=='%PDF-'||hash(row.body)!==receipt.sourceSha)return;
  return row.body;
}
// Caller must authenticate the owner before opening this narrowly scoped reader.
// No source re-fetch, arbitrary digest, writes, logs or serving-evidence admission.
export async function readEducationOriginal(pool:Pick<Pool,'connect'>,id:string){
  if(!/^\d{1,8}$/.test(id))return;
  const target=educationReviewTargets().find(t=>t.lrlId===id);
  if(!target)return;
  const client=await pool.connect();
  let begun=false;
  try{
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
    await client.query("SET LOCAL statement_timeout='5s'");
    const receipts=(await client.query<BlobRow>(
      "WITH metadata AS MATERIALIZED (SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=$2) SELECT sha256,media_type,body FROM metadata WHERE convert_from(body,'UTF8')::jsonb->>'lrlId'=$3 AND convert_from(body,'UTF8')::jsonb->>'sourceKind'=$4 ORDER BY sha256 LIMIT 2",
      [RECEIPT,MAX_METADATA,id,KIND])).rows;
    const receipt=educationReceipt(target,receipts);
    if(!receipt)return;
    const events=(await client.query<BlobRow>(
      "WITH metadata AS MATERIALIZED (SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=$2) SELECT sha256,media_type,body FROM metadata WHERE convert_from(body,'UTF8')::jsonb->>'runId'=$3 ORDER BY sha256 LIMIT 3",
      [EVENT,MAX_METADATA,receipt.runId])).rows;
    if(!educationLedger(target,receipt,events))return;
    const originals=(await client.query<BlobRow>(
      "SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=$1 AND media_type='application/pdf' AND octet_length(body)=$2 AND octet_length(body)<=$3 LIMIT 2",
      [receipt.sourceSha,receipt.bytes,MAX_PDF])).rows;
    const pdf=verifiedEducationPdf(receipt,originals);
    return pdf?{pdf,sourceSha:receipt.sourceSha,receiptSha:receipt.receiptSha}:undefined;
  }finally{
    try{if(begun)await client.query('ROLLBACK');}finally{client.release();}
  }
}

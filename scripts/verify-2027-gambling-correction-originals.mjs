// Exact original pins from the existing #1792 capture manifest, not a new archive lane.
import {createHash} from 'node:crypto';
import {buildCorrectionPlan} from './plan-2027-gambling-roll-correction.mjs';
export const MARKER='VOTEPREDICT_GAMBLING_ROLL_PREFLIGHT_V1';
const receiptType='application/vnd.votepredict.2027-preseason-gambling-original-review+json';
const eventType='application/vnd.votepredict.2027-preseason-archive-event+json';
const proofBlob='598a1932c598a93ad007bfff526d1ce62186ce70';
const rosterSha='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const auth='existing-protected-neon-role-switch';
const batch='gambling-original-1';
const hash=b=>createHash('sha256').update(b).digest('hex');
const validHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export function exactOriginalPins(){
 const plan=buildCorrectionPlan();
 const p=[{...plan[0].source,retainedUrl:'https://www.mnsenate.gov/journals/2023-2024/20240519119.pdf',file:'sf2219-senate-journal-20240519.pdf'},
 {...plan[2].source,retainedUrl:'https://www.mnsenate.gov/journals/2025-2026/20250423023.pdf',file:'sf3414-senate-journal-20250423.pdf'}];
 if(plan[0].source.sha256!==plan[1].source.sha256||plan[2].source.sha256!==plan[3].source.sha256||new Set(p.map(x=>x.sha256)).size!==2||p.reduce((n,x)=>n+x.bytes,0)!==31374970)throw Error('ORIGINAL_PIN_SCOPE');
 return p;
}
export function assertProtectedRollPreflight(env,event){
 const lines=String(event?.head_commit?.message??'').split(/\r?\n/);
 if(env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_RUN_ATTEMPT!=='1'||env.VOTEPREDICT_GAMBLING_ROLL_PREFLIGHT!=='1'||!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??'')||event.after!==env.GITHUB_SHA||event.head_commit?.id!==env.GITHUB_SHA||event.forced!==false||event.deleted!==false||lines.filter(x=>x===MARKER).length!==1||lines.some(x=>/^VOTEPREDICT_[A-Z0-9_]+(?:=.*)?$/.test(x)&&x!==MARKER))throw Error('PROTECTED_ROLL_PREFLIGHT_CONTEXT');
}
// Actual stored bytes are hashed in memory; no body or private metadata is returned.
export function verifyOriginalRows(pins,bodyRows,receiptRows,eventRows){
 const decoded=(rows,type)=>rows.map(row=>{
  if(row.media_type!==type||!Buffer.isBuffer(row.body)||row.body.length>2097152||!validHash(row.sha256)||hash(row.body)!==row.sha256)throw Error('RECEIPT_OR_EVENT_FINGERPRINT');
  return {sha256:row.sha256,value:JSON.parse(row.body.toString('utf8'))};
 });
 const receipts=decoded(receiptRows,receiptType),events=decoded(eventRows,eventType);
 const reports=pins.map(p=>{
  const bodies=bodyRows.filter(b=>b.sha256===p.sha256);
  const matches=receipts.filter(r=>r.value.bodySha256===p.sha256||r.value.sourceUrl===p.retainedUrl);
  const issues=[];
  if(bodies.length!==1||bodies[0].media_type!=='application/pdf'||!Buffer.isBuffer(bodies[0].body)||bodies[0].body.length!==p.bytes||hash(bodies[0].body)!==p.sha256)issues.push('exact_original_missing_or_mismatch');
  if(matches.length!==1){issues.push('exact_receipt_missing_or_ambiguous');return {sha256:p.sha256,issues};}
  const {value:v,sha256:receiptSha256}=matches[0];
  if(v.schemaVersion!=='2027-preseason-gambling-original-review-v1'||v.ownerIssue!==1696||v.rosterSha256!==rosterSha||v.proofBlob!==proofBlob||v.sourceUrl!==p.retainedUrl||v.bodySha256!==p.sha256||v.bodyBytes!==p.bytes||v.batch!==batch||v.publicCaptureRunId!==49377101512||v.publicCaptureArtifactId!==16802123168||v.publicCaptureFile!==p.file||v.sourceMediaType!=='application/pdf'||v.rawBodyRetained!==true||v.reviewRequired!==true||v.semanticCertification!==false||v.servingEligible!==false||v.canonicalWriteAllowed!==false||v.modelWeight!==0||!/^\d{1,20}:1$/.test(v.runId??'')||!Number.isFinite(Date.parse(v.observedAt))||!Number.isFinite(Date.parse(v.importedAt)))issues.push('receipt_scope_or_flags_mismatch');
  const ledger=events.filter(e=>e.value.runId===v.runId||e.value.batch===batch);
  const started=ledger.filter(e=>e.value.state==='started'),completed=ledger.filter(e=>e.value.state==='completed');
  const s=completed[0]?.value.summary;
  if(ledger.length!==2||started.length!==1||completed.length!==1||ledger.some(e=>e.value.schemaVersion!=='2027-preseason-archive-event-v1'||e.value.runId!==v.runId||e.value.batch!==batch||e.value.auth!==auth||e.value.day!==started[0]?.value.day)||s?.batch!==batch||s?.targets!==2||s?.rawBodiesRetained!==2||s?.previouslyArchived!==0||s?.failed!==0||s?.newVotesInserted!==0||s?.servingEvidenceCreated!==0||s?.bytes!==31374970)issues.push('archive_ledger_missing_or_mismatch');
  return {sha256:p.sha256,receiptSha256,issues};
 });
 return {originalRetentionVerified:reports.length===2&&reports.every(r=>r.issues.length===0),reports};
}
export async function readCorrectionOriginals(client){
 const pins=exactOriginalPins();
 const {rows:bodyRows}=await client.query('SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=ANY($1::text[])',[pins.map(p=>p.sha256)]);
 // Scope the receipt and event inventory to this archive batch and the two exact pins.
 const {rows:receiptRows}=await client.query(`SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=2097152 AND (convert_from(body,'UTF8')::jsonb->>'bodySha256'=ANY($2::text[]) OR convert_from(body,'UTF8')::jsonb->>'sourceUrl'=ANY($3::text[])) LIMIT 10`,[receiptType,pins.map(p=>p.sha256),pins.map(p=>p.retainedUrl)]);
 const {rows:eventRows}=await client.query(`SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=2097152 AND convert_from(body,'UTF8')::jsonb->>'batch'=$2 LIMIT 10`,[eventType,batch]);
 if(receiptRows.length===10||eventRows.length===10)throw Error('ORIGINAL_RECEIPT_LEDGER_LIMIT');
 return verifyOriginalRows(pins,bodyRows,receiptRows,eventRows);
}

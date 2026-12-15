// Exact 17-source retention plan, independently read back in a primary READ ONLY snapshot.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseGamblingCapture,GAMBLING_CAPTURE_FILE,GAMBLING_RECEIPT} from '../src/operations/2027-preseason-gambling-original-archive.js';
import {assertArchiveDailySlot,HISTORICAL_DAILY_BATCH_LIMIT,PRESEASON_EVENT_TYPE} from '../src/operations/2027-preseason-evidence-archive.js';
const hash=b=>createHash('sha256').update(b).digest('hex');
const proof='598a1932c598a93ad007bfff526d1ce62186ce70';
const roster='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
export function archivePlan(){return parseGamblingCapture(readFileSync('docs/evaluation/source-proof/'+GAMBLING_CAPTURE_FILE,'utf8'));}
export function classifyArchiveBatch(group,bodies,receiptRows,eventRows,prior){
 const decode=(rows,type)=>rows.map(r=>{if(r.media_type!==type||!Buffer.isBuffer(r.body)||r.body.length>2097152||hash(r.body)!==r.sha256)throw Error('ARCHIVE_LEDGER_FINGERPRINT');return {sha256:r.sha256,v:JSON.parse(r.body.toString('utf8'))};});
 const receipts=decode(receiptRows,GAMBLING_RECEIPT),events=decode(eventRows,PRESEASON_EVENT_TYPE);
 const reports=group.pins.map(p=>{
  const b=bodies.filter(r=>r.sha256===p.sha256),matches=receipts.filter(r=>r.v.bodySha256===p.sha256||r.v.sourceUrl===p.url),issues=[];
  if(b.length!==1||b[0].media_type!==(p.content_type==='application/pdf'?'application/pdf':'application/octet-stream')||!Buffer.isBuffer(b[0].body)||b[0].body.length!==p.bytes||hash(b[0].body)!==p.sha256)issues.push('original_missing_or_mismatch');
  if(matches.length!==1)return {sha256:p.sha256,issues:[...issues,'receipt_missing_or_ambiguous']};
  const {v,sha256:receiptSha256}=matches[0];
  if(v.schemaVersion!=='2027-preseason-gambling-original-review-v1'||v.ownerIssue!==1696||v.rosterSha256!==roster||v.proofBlob!==proof||v.sourceUrl!==p.url||v.originalRequestedUrl!==(p.originalRequestedUrl??p.url)||v.sourceMediaType!==p.content_type||v.bodySha256!==p.sha256||v.bodyBytes!==p.bytes||v.batch!==group.id||v.publicCaptureRunId!==p.runId||v.publicCaptureArtifactId!==p.artifactId||v.publicCaptureFile!==p.name||v.observedAt!==new Date(p.captured_at).toISOString()||!Number.isFinite(Date.parse(v.importedAt))||v.rawBodyRetained!==true||v.reviewRequired!==true||v.semanticCertification!==false||v.servingEligible!==false||v.canonicalWriteAllowed!==false||v.modelWeight!==0||!/^\d{1,20}:1$/.test(v.runId??''))issues.push('receipt_scope_or_flags_mismatch');
  const start=events.filter(e=>e.v.state==='started'),end=events.filter(e=>e.v.state==='completed'),s=end[0]?.v.summary;
  if(events.length!==2||start.length!==1||end.length!==1||events.some(e=>e.v.schemaVersion!=='2027-preseason-archive-event-v1'||e.v.runId!==v.runId||e.v.batch!==group.id||e.v.auth!=='existing-protected-neon-role-switch'||e.v.day!==start[0]?.v.day)||s?.batch!==group.id||s?.targets!==group.pins.length||s?.rawBodiesRetained!==group.pins.length||s?.bytes!==group.bytes||s?.failed!==0||s?.previouslyArchived!==0||s?.newVotesInserted!==0||s?.servingEvidenceCreated!==0)issues.push('terminal_ledger_mismatch');
  return {sha256:p.sha256,receiptSha256,issues};
 });
 const complete=reports.every(p=>p.issues.length===0)&&prior.bodies===group.pins.length&&prior.receipts===group.pins.length&&prior.events===2&&bodies.length===group.pins.length&&receipts.length===group.pins.length;
 const empty=prior.bodies===0&&prior.receipts===0&&prior.events===0&&bodies.length===0&&receiptRows.length===0&&eventRows.length===0;
 return {batch:group.id,expectedSources:group.pins.length,expectedBytes:group.bytes,prior,state:complete?'retained_verified':empty?'absent_verified':'conflict_or_incomplete',retained:complete?group.pins.length:0,reports};
}
export async function readArchivePreflight(client){
 const plan=archivePlan();
 const {rows:[clock]}=await client.query("SELECT (now() AT TIME ZONE 'America/Chicago')::date::text AS day, (SELECT count(*)::int FROM pg_locks WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND objsubid=1 AND classid::bigint=((hashtext('votepredict-2027-preseason-archive')::bigint >> 32) & 4294967295) AND objid::bigint=(hashtext('votepredict-2027-preseason-archive')::bigint & 4294967295)) AS active_locks");
 if(!clock||!/^\d{4}-\d{2}-\d{2}$/.test(clock.day))throw Error('ARCHIVE_CLOCK');
 let starts=null,slotAvailable=false;
 try{starts=await assertArchiveDailySlot(client,plan.groups[0].id,clock.day);slotAvailable=true;}catch(e){if(e?.message!=='Preseason archive daily slot unavailable')throw e;}
 const results=[];
 for(const group of plan.groups){
  const hashes=group.pins.map(p=>p.sha256),urls=group.pins.flatMap(p=>[p.url,...(p.originalRequestedUrl?[p.originalRequestedUrl]:[])]);
  const {rows:[prior]}=await client.query(`WITH j AS MATERIALIZED (
 SELECT media_type,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs
 WHERE media_type LIKE 'application/vnd.votepredict.%+json' AND octet_length(body)<=2097152
 ) SELECT (SELECT count(*)::int FROM evidence_content_blobs WHERE sha256=ANY($1::text[])) AS bodies,
 (SELECT count(*)::int FROM j WHERE (v->>'rawBodyRetained'='true' OR media_type=$3) AND
 (v->>'sourceUrl'=ANY($2::text[]) OR v->'receipt'->>'url'=ANY($2::text[]) OR v->'receipt'->>'sourceUrl'=ANY($2::text[]) OR v->>'url'=ANY($2::text[]))) AS receipts,
 (SELECT count(*)::int FROM j WHERE media_type=$4 AND v->>'batch'=$5) AS events`,[hashes,urls,GAMBLING_RECEIPT,PRESEASON_EVENT_TYPE,group.id]);
  const {rows:bodies}=await client.query('SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=ANY($1::text[]) AND octet_length(body)<=33554432',[hashes]);
  const {rows:receipts}=await client.query(`SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=2097152 AND (convert_from(body,'UTF8')::jsonb->>'bodySha256'=ANY($2::text[]) OR convert_from(body,'UTF8')::jsonb->>'sourceUrl'=ANY($3::text[]) OR convert_from(body,'UTF8')::jsonb->>'batch'=$4) LIMIT 32`,[GAMBLING_RECEIPT,hashes,urls,group.id]);
  const {rows:events}=await client.query(`SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072 AND convert_from(body,'UTF8')::jsonb->>'batch'=$2 LIMIT 8`,[PRESEASON_EVENT_TYPE,group.id]);
  if(receipts.length===32||events.length===8)throw Error('ARCHIVE_PREFLIGHT_ROW_LIMIT');
  results.push(classifyArchiveBatch(group,bodies,receipts,events,prior));
 }
 const eligible=slotAvailable&&clock.active_locks===0&&results.every(r=>r.state!=='conflict_or_incomplete')?results.find(r=>r.state==='absent_verified')?.batch??null:null;
 return {day:clock.day,starts,slotAvailable,dailyLimit:HISTORICAL_DAILY_BATCH_LIMIT,activeArchiveLocks:clock.active_locks,batches:results,eligibleNextBatch:eligible,verifiedRetainedSources:results.reduce((n,r)=>n+r.retained,0),writeReady:false};
}

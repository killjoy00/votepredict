import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import type {PoolClient} from 'pg';
import {ARCHIVE_MARKER} from './2027-preseason-existing-neon-archive';
import {assertArchiveDailySlot,governmentArchiveTerminalEvent,PRESEASON_EVENT_TYPE,PRESEASON_LIMITS} from './2027-preseason-evidence-archive';
import {storeBlob} from './2027-daily-collection';

// One exact municipal group; do not expand the two state-gambling batches or acquisition limits.
export const BLAINE_BATCH='blaine-municipal-original-1';
export const BLAINE_MARKER='VOTEPREDICT_PRESEASON_BLAINE_MUNICIPAL_ORIGINAL_V1';
export const BLAINE_RECEIPT='application/vnd.votepredict.2027-preseason-blaine-original-review+json';
const CANDIDATE='2027-gambling-blaine-ford-candidate-20261214.json';
const REVIEW='2027-gambling-blaine-ford-reviewed-20261214.json';
const CANDIDATE_BLOB='ac2b22ead1f329eedb21b8106689969aa4f5dc26';
const REVIEW_BLOB='0b7a515aefc8743bcf7aecbc2987f0645b13efd5';
const ZIP_BLOB='b348cd0c55f30e093dfc1e2b55002b3024bba5b5';
const ZIP_SHA='295efda55b03494a75db9822aa77545403fd8067f11b85f302769e2aa81de6a8';
const AUTH='existing-protected-neon-role-switch';
const TOTAL=20368020;
const hash=(raw:Buffer)=>createHash('sha256').update(raw).digest('hex');
const gitBlob=(raw:Buffer)=>createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
type Pin=Readonly<{id:string;name:string;fileId:number;url:string;sha256:string;bytes:number;pages:readonly number[]}>;
type Plan=Readonly<{pins:readonly Pin[];bytes:number}>;
type Capture=Readonly<{pin:Pin;raw:Buffer}>;
type DB=Pick<PoolClient,'query'>;
const validPlans=new WeakSet<Plan>();
const pinnedIds=[4437,2727,2693,2752];
export function parseBlainePlan(candidateRaw:Buffer,reviewRaw:Buffer):Plan{
 if(gitBlob(candidateRaw)!==CANDIDATE_BLOB||gitBlob(reviewRaw)!==REVIEW_BLOB)throw Error('BLAINE_MANIFEST_PIN');
 const candidate=JSON.parse(candidateRaw.toString('utf8')),review=JSON.parse(reviewRaw.toString('utf8'));
 if(candidate.issue!==1696||review.issue!==1696||candidate.member.lrlId!=='15691'||candidate.member.seat!=='senate:32'||!isDeepStrictEqual(candidate.member,review.member)||review.candidateBlob!==CANDIDATE_BLOB||review.researchSemanticVerified!==true||review.productionAdmissionVerified!==false||review.originalRetentionVerified!==false||review.sourceCapture.runId!==49448484209||review.sourceCapture.artifactId!==16837321743||review.sourceCapture.totalOriginalBytes!==TOTAL)throw Error('BLAINE_REVIEW_SCOPE');
 const pins:Pin[]=candidate.originals.map((p:Pin)=>{
  if(!pinnedIds.includes(p.fileId)||p.url!=='https://blainemn.api.civicclerk.com/v1/Meetings/GetMeetingFileStream(fileId='+p.fileId+',plainText=false)'||!/^blaine-\d{8}-(?:minutes|packet)\.pdf$/.test(p.name)||!/^[a-f0-9]{64}$/.test(p.sha256)||!Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>PRESEASON_LIMITS.maxBytes||!Array.isArray(p.pages)||!p.pages.length||p.pages.some(n=>!Number.isSafeInteger(n)||n<1)||review.sourceCapture.originals.filter((x:{id:string;sha256:string;bytes:number;localHashRecomputed:boolean;pages:number[]})=>x.id===p.id&&x.sha256===p.sha256&&x.bytes===p.bytes&&x.localHashRecomputed&&isDeepStrictEqual(x.pages,p.pages)).length!==1)throw Error('BLAINE_SOURCE_PIN');
  return Object.freeze({...p,pages:Object.freeze([...p.pages])});
 });
 if(pins.length!==4||pins.reduce((n,p)=>n+p.bytes,0)!==TOTAL||TOTAL>PRESEASON_LIMITS.maxBytes||['id','fileId','name','url','sha256'].some(k=>new Set(pins.map(p=>p[k as keyof Pin])).size!==4))throw Error('BLAINE_INVENTORY');
 const plan=Object.freeze({pins:Object.freeze(pins),bytes:TOTAL});validPlans.add(plan);return plan;
}
export const blainePlan=()=>parseBlainePlan(readFileSync('docs/evaluation/source-proof/'+CANDIDATE),readFileSync('docs/evaluation/source-proof/'+REVIEW));
function checked(plan:Plan){if(!validPlans.has(plan))throw Error('BLAINE_PLAN_SCOPE');}
export function selectBlaineBatch(eventName:string|undefined,event:Record<string,unknown>){
 const message=(event.head_commit as {message?:unknown}|undefined)?.message;
 const lines=typeof message==='string'?message.split(/\r?\n/):[];
 const selectors=lines.filter(l=>l.startsWith('VOTEPREDICT_PRESEASON_BATCH='));
 const dispatch=(event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch;
 if(!lines.some(l=>l===BLAINE_MARKER||l.startsWith('VOTEPREDICT_PRESEASON_BATCH=blaine-'))&&!(typeof dispatch==='string'&&dispatch.startsWith('blaine-')))return null;
 const expected=[ARCHIVE_MARKER,BLAINE_MARKER,'VOTEPREDICT_PRESEASON_BATCH='+BLAINE_BATCH];
 if(eventName!=='push'||selectors.length!==1||expected.some(l=>lines.filter(x=>x===l).length!==1)||lines.some(l=>/^VOTEPREDICT_[A-Z0-9_]+(?:=.*)?$/.test(l)&&!expected.includes(l)))throw Error('BLAINE_APPROVAL');
 return BLAINE_BATCH;
}
function verifyBody(p:Pin,raw:Buffer){
 if(!Buffer.isBuffer(raw)||raw.length!==p.bytes||hash(raw)!==p.sha256||raw.subarray(0,5).toString('ascii')!=='%PDF-'||!raw.subarray(-4096).includes(Buffer.from('%%EOF')))throw Error('BLAINE_BODY_FINGERPRINT');
}
export function loadBlaineStage(plan:Plan,directory:string):readonly Capture[]{
 checked(plan);
 const dir=lstatSync(directory);
 if(!dir.isDirectory()||dir.isSymbolicLink())throw Error('BLAINE_STAGE_DIR');
 const expected=[...plan.pins.map(p=>p.name),'capture-manifest.json'].sort();
 if(!isDeepStrictEqual(readdirSync(directory).sort(),expected))throw Error('BLAINE_STAGE_INVENTORY');
 const manifestPath=join(directory,'capture-manifest.json'),ms=lstatSync(manifestPath);
 if(!ms.isFile()||ms.isSymbolicLink()||ms.size>65536)throw Error('BLAINE_STAGE_MANIFEST');
 const m=JSON.parse(readFileSync(manifestPath,'utf8'));
 if(m.schema!=='2027-gambling-blaine-keyless-staging-v1'||m.issue!==1696||m.sourceCandidateBlob!==CANDIDATE_BLOB||m.sourceReviewBlob!==REVIEW_BLOB||m.archiveBlob!==ZIP_BLOB||m.archiveSha256!==ZIP_SHA||m.totalBytes!==TOTAL||m.sourceCapture.run!==49448484209||m.sourceCapture.artifact!==16837321743||m.sourceCapture.observedAt!==null||m.originalRetentionVerified!==false||m.productionAdmissionVerified!==false||m.servingEligible!==false||m.canonicalWriteAllowed!==false||m.modelWeight!==0||!isDeepStrictEqual(m.originals,plan.pins.map(p=>({...p,contentType:'application/pdf'}))))throw Error('BLAINE_STAGE_MANIFEST');
 return Object.freeze(plan.pins.map(pin=>{
  const path=join(directory,pin.name),stat=lstatSync(path);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==pin.bytes)throw Error('BLAINE_STAGE_LENGTH');
  const raw=readFileSync(path);verifyBody(pin,raw);return Object.freeze({pin,raw});
 }));
}
async function priorCounts(client:DB,plan:Plan,runId:string|null){
 const {rows:[prior]}=await client.query<{bodies:number;receipts:number;events:number}>(String.raw`WITH j AS MATERIALIZED (
 SELECT media_type,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs
 WHERE media_type LIKE 'application/vnd.votepredict.%+json' AND octet_length(body)<=2097152
 ) SELECT (SELECT count(*)::int FROM evidence_content_blobs WHERE sha256=ANY($1::text[])) AS bodies,
 (SELECT count(*)::int FROM j WHERE (v->>'rawBodyRetained'='true' OR media_type=$3) AND
 (v->>'sourceUrl'=ANY($2::text[]) OR v->'receipt'->>'url'=ANY($2::text[]) OR v->'receipt'->>'sourceUrl'=ANY($2::text[]) OR v->>'url'=ANY($2::text[]) OR v->>'bodySha256'=ANY($1::text[]) OR v->'receipt'->>'bodySha256'=ANY($1::text[]) OR (media_type=$3 AND v->>'batch'=$5))) AS receipts,
 (SELECT count(*)::int FROM j WHERE media_type=$4 AND (v->>'batch'=$5 OR v->>'runId'=$6)) AS events`,[plan.pins.map(p=>p.sha256),plan.pins.map(p=>p.url),BLAINE_RECEIPT,PRESEASON_EVENT_TYPE,BLAINE_BATCH,runId]);
 if(!prior)throw Error('BLAINE_PRIOR_COUNTS');return prior;
}
const receiptFields=(p:Pin,runId:string)=>({schemaVersion:'2027-preseason-blaine-original-review-v1',ownerIssue:1696,memberId:'15691',seat:'senate:32',proofBlob:CANDIDATE_BLOB,reviewBlob:REVIEW_BLOB,archiveBlob:ZIP_BLOB,archiveSha256:ZIP_SHA,sourceUrl:p.url,sourceMediaType:'application/pdf',bodySha256:p.sha256,bodyBytes:p.bytes,sourceFileId:p.fileId,sourceFile:p.name,batch:BLAINE_BATCH,runId,publicCaptureRunId:49448484209,publicCaptureArtifactId:16837321743,artifactCreatedAt:'2026-12-15T02:39:37Z',observedAt:null,observationPrecision:'artifact_creation_only',rawBodyRetained:true,reviewRequired:true,semanticCertification:false,productionAdmissionVerified:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0});
const summaryFields=()=>({batch:BLAINE_BATCH,targets:4,attempted:0,bytes:TOTAL,rawBodiesRetained:4,previouslyArchived:0,failed:0,newVotesInserted:0,servingEvidenceCreated:0});
export async function archiveBlaineBatch(client:DB,plan:Plan,day:string,runId:string,captured:readonly Capture[]){
 checked(plan);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'2026-12-15'||day>='2027-01-12'||!/^\d{1,20}:1$/.test(runId)||captured.length!==4||captured.some((c,i)=>c.pin!==plan.pins[i]))throw Error('BLAINE_ARCHIVE_SCOPE');
 for(const c of captured)verifyBody(c.pin,c.raw);
 // Caller must own the existing shared restricted transaction and lock.
 await assertArchiveDailySlot(client,BLAINE_BATCH,day);
 const prior=await priorCounts(client,plan,runId);
 if(prior.bodies!==0||prior.receipts!==0||prior.events!==0)throw Error('BLAINE_ALREADY_RETAINED_OR_REVIEW_REQUIRED');
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:BLAINE_BATCH,state:'started',auth:AUTH})),PRESEASON_EVENT_TYPE,true);
 const rows=[];
 for(const c of captured){
  const bodySha256=await storeBlob(client,c.raw,'application/pdf',true);
  if(bodySha256!==c.pin.sha256)throw Error('BLAINE_BODY_READBACK');
  const receiptSha256=await storeBlob(client,Buffer.from(JSON.stringify({...receiptFields(c.pin,runId),importedAt:new Date().toISOString()})),BLAINE_RECEIPT,true);
  rows.push({sourceUrl:c.pin.url,bodySha256,bodyBytes:c.pin.bytes,receiptSha256});
 }
 const summary=summaryFields();
 await storeBlob(client,Buffer.from(JSON.stringify(governmentArchiveTerminalEvent(runId,day,summary))),PRESEASON_EVENT_TYPE,true);
 return {summary,rows};
}
type BlobRow={sha256:string;media_type:string;body:Buffer};
function decode(row:BlobRow,type:string,max:number){
 if(row.media_type!==type||!Buffer.isBuffer(row.body)||row.body.length>max||hash(row.body)!==row.sha256)throw Error('BLAINE_RECEIPT_FINGERPRINT');
 return JSON.parse(row.body.toString('utf8'));
}
// SELECT-only independent verification in the existing primary read-only transaction.
export async function readBlaineArchiveState(client:DB,plan:Plan){
 checked(plan);
 const prior=await priorCounts(client,plan,null);
 const hashes=plan.pins.map(p=>p.sha256),urls=plan.pins.map(p=>p.url);
 const {rows:bodies}=await client.query<BlobRow>('SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=ANY($1::text[]) AND octet_length(body)<=33554432',[hashes]);
 const {rows:receiptRows}=await client.query<BlobRow>(String.raw`SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=2097152 AND (convert_from(body,'UTF8')::jsonb->>'bodySha256'=ANY($2::text[]) OR convert_from(body,'UTF8')::jsonb->>'sourceUrl'=ANY($3::text[]) OR convert_from(body,'UTF8')::jsonb->>'batch'=$4) LIMIT 9`,[BLAINE_RECEIPT,hashes,urls,BLAINE_BATCH]);
 const {rows:eventRows}=await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072 AND convert_from(body,'UTF8')::jsonb->>'batch'=$2 LIMIT 5",[PRESEASON_EVENT_TYPE,BLAINE_BATCH]);
 if(prior.bodies===0&&prior.receipts===0&&prior.events===0&&!bodies.length&&!receiptRows.length&&!eventRows.length)return {batch:BLAINE_BATCH,state:'absent_verified',expectedSources:4,expectedBytes:TOTAL,prior,reports:[]};
 if(prior.bodies!==4||prior.receipts!==4||prior.events!==2||bodies.length!==4||receiptRows.length!==4||eventRows.length!==2)throw Error('BLAINE_ARCHIVE_CONFLICT');
 const events=eventRows.map(r=>decode(r,PRESEASON_EVENT_TYPE,131072)),start=events.find(v=>v.state==='started'),end=events.find(v=>v.state==='completed');
 if(!start||!end||!/^\d{1,20}:1$/.test(start.runId)||!/^\d{4}-\d{2}-\d{2}$/.test(start.day)||!isDeepStrictEqual(start,{schemaVersion:'2027-preseason-archive-event-v1',runId:start.runId,day:start.day,batch:BLAINE_BATCH,state:'started',auth:AUTH})||!isDeepStrictEqual(end,governmentArchiveTerminalEvent(start.runId,start.day,summaryFields())))throw Error('BLAINE_LEDGER_SCOPE');
 const receipts=receiptRows.map(r=>({hash:r.sha256,value:decode(r,BLAINE_RECEIPT,2097152)}));
 const reports=plan.pins.map(p=>{
  const original=bodies.find(b=>b.sha256===p.sha256);
  if(!original||original.media_type!=='application/pdf')throw Error('BLAINE_ORIGINAL_MISSING');
  verifyBody(p,original.body);
  const matching=receipts.filter(r=>r.value.bodySha256===p.sha256||r.value.sourceUrl===p.url);
  if(matching.length!==1)throw Error('BLAINE_RECEIPT_SCOPE');
  const {importedAt,...fields}=matching[0].value;
  if(!Number.isFinite(Date.parse(importedAt))||!isDeepStrictEqual(fields,receiptFields(p,start.runId)))throw Error('BLAINE_RECEIPT_SCOPE');
  return {sha256:p.sha256,bytes:p.bytes,receiptSha256:matching[0].hash};
 });
 return {batch:BLAINE_BATCH,state:'retained_verified',expectedSources:4,expectedBytes:TOTAL,prior,reports,ledgerSha256:eventRows.map(r=>r.sha256)};
}

import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import type {PoolClient} from 'pg';
import {storeBlob} from './2027-daily-collection';
import {assertArchiveDailySlot,governmentArchiveTerminalEvent,PRESEASON_EVENT_TYPE,PRESEASON_LIMITS} from './2027-preseason-evidence-archive';
import {ARCHIVE_MARKER} from './2027-preseason-existing-neon-archive';

// Owner #1696: exact completed public captures, not an open URL acquisition lane.
export const GAMBLING_CAPTURE_FILE='2027-gambling-priority-public-originals-capture-20261214.json';
export const GAMBLING_CAPTURE_BLOB='598a1932c598a93ad007bfff526d1ce62186ce70';
export const GAMBLING_MARKER='VOTEPREDICT_PRESEASON_GAMBLING_ORIGINAL_V1';
export const GAMBLING_RECEIPT='application/vnd.votepredict.2027-preseason-gambling-original-review+json';
const AUTH='existing-protected-neon-role-switch';
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const validHash=(s:string)=>/^[a-f0-9]{64}$/.test(s);
const digest=(raw:Buffer)=>createHash('sha256').update(raw).digest('hex');
const validPlans=new WeakSet<Plan>();
const batchNames=['gambling-original-1','gambling-original-2'] as const;
export type GamblingBatch=typeof batchNames[number];
type Pin=Readonly<{name:string;url:string;originalRequestedUrl?:string;sha256:string;bytes:number;content_type:string;artifactId:number;runId:number;captured_at:string}>;
type Group=Readonly<{id:GamblingBatch;artifactId:number;runId:number;bytes:number;pins:readonly Pin[]}>;
type Plan=Readonly<{groups:readonly Group[]}>;
type Capture=Readonly<{pin:Pin;raw:Buffer}>;
const batches=[
 {id:batchNames[0],artifactId:16802123168,runId:49377101512,bytes:31374970,count:2},
 {id:batchNames[1],artifactId:16802167818,runId:49376891196,bytes:19406177,count:15}
] as const;
export function parseGamblingCapture(raw:string):Plan{
 const buf=Buffer.from(raw,'utf8');
 if(createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex')!==GAMBLING_CAPTURE_BLOB)throw Error('GAMBLING_MANIFEST_PIN');
 const doc=JSON.parse(raw) as {schema:string;captures:Pin[];counts:{captured:number;bytes:number}};
 if(doc.schema!=='2027-gambling-priority-public-originals-capture-v1'||doc.counts.captured!==17||doc.counts.bytes!==50781147||doc.captures.length!==17)throw Error('GAMBLING_MANIFEST_SCOPE');
 const pins=doc.captures.map(p=>{
  const u=new URL(p.url);
  const alias=p.originalRequestedUrl?new URL(p.originalRequestedUrl):null;
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!['www.house.mn.gov','www.mnsenate.gov','www.revisor.mn.gov'].includes(u.hostname)||
     !/^[a-z0-9-]+\.(?:html|pdf)$/.test(p.name)||!validHash(p.sha256)||!Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>PRESEASON_LIMITS.maxBytes||
     !Number.isFinite(Date.parse(p.captured_at))||p.content_type!==(p.name.endsWith('.pdf')?'application/pdf':'text/html')||
     (alias&&(alias.protocol!=='https:'||alias.hostname!=='www.senate.mn'||u.hostname!=='www.mnsenate.gov'||alias.username||alias.password||alias.port||alias.hash||alias.search||alias.pathname!==u.pathname)))
    throw Error('GAMBLING_MANIFEST_SOURCE');
  return Object.freeze({...p});
 });
 for(const key of ['name','url','sha256'] as const)if(new Set(pins.map(p=>p[key])).size!==17)throw Error('GAMBLING_MANIFEST_DUPLICATE');
 const groups=batches.map(b=>{
  const selected=pins.filter(p=>p.artifactId===b.artifactId&&p.runId===b.runId);
  if(selected.length!==b.count||selected.reduce((n,p)=>n+p.bytes,0)!==b.bytes||b.bytes>PRESEASON_LIMITS.maxBytes||selected.length>PRESEASON_LIMITS.sources)throw Error('GAMBLING_MANIFEST_BATCH');
  return Object.freeze({id:b.id,artifactId:b.artifactId,runId:b.runId,bytes:b.bytes,pins:Object.freeze(selected)});
 });
 if(groups.flatMap(g=>g.pins).length!==17)throw Error('GAMBLING_MANIFEST_PARTITION');
 const plan=Object.freeze({groups:Object.freeze(groups)});validPlans.add(plan);return plan;
}
function groupFor(plan:Plan,id:string):Group{
 const group=validPlans.has(plan)?plan.groups.find(g=>g.id===id):undefined;
 if(!group)throw Error('GAMBLING_BATCH_SCOPE');
 return group;
}
export function selectGamblingBatch(eventName:string|undefined,event:Record<string,unknown>):GamblingBatch|null{
 const message=(event.head_commit as {message?:unknown}|undefined)?.message;
 const lines=typeof message==='string'?message.split(/\r?\n/):[];
 const selectors=lines.filter(l=>l.startsWith('VOTEPREDICT_PRESEASON_BATCH='));
 const dispatch=(event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch;
 if(!lines.includes(GAMBLING_MARKER)&&!selectors.some(l=>l.startsWith('VOTEPREDICT_PRESEASON_BATCH=gambling-'))&&!(typeof dispatch==='string'&&dispatch.startsWith('gambling-')))return null;
 const id=selectors[0]?.slice('VOTEPREDICT_PRESEASON_BATCH='.length);
 if(eventName!=='push'||!batchNames.includes(id as GamblingBatch)||selectors.length!==1||
    lines.filter(l=>l===ARCHIVE_MARKER).length!==1||lines.filter(l=>l===GAMBLING_MARKER).length!==1||
    lines.some(l=>/^VOTEPREDICT_[A-Z0-9_]+(?:=.*)?$/.test(l)&&![ARCHIVE_MARKER,GAMBLING_MARKER,selectors[0]].includes(l)))
  throw Error('GAMBLING_ARCHIVE_APPROVAL');
 return id as GamblingBatch;
}
function verify(pin:Pin,raw:Buffer){
 if(raw.length!==pin.bytes||digest(raw)!==pin.sha256)throw Error('GAMBLING_BODY_FINGERPRINT');
 if(pin.content_type==='application/pdf'){
  if(raw.subarray(0,5).toString('ascii')!=='%PDF-'||!raw.subarray(-4096).includes(Buffer.from('%%EOF')))throw Error('GAMBLING_PDF_SIGNATURE');
 }else if(!/<html\b|<!doctype html\b/i.test(raw.subarray(0,4096).toString('utf8')))throw Error('GAMBLING_HTML_SIGNATURE');
}
// Extracted by the fixed GitHub artifact action, never execute or parse untrusted HTML.
export function loadGamblingBatch(plan:Plan,id:string,directory:string):readonly Capture[]{
 const group=groupFor(plan,id);
 const dir=lstatSync(directory);
 if(!dir.isDirectory()||dir.isSymbolicLink())throw Error('GAMBLING_ARTIFACT_DIRECTORY');
 const expected=[...group.pins.map(p=>p.name),'capture-manifest.json'].sort();
 const actual=readdirSync(directory).sort();
 if(actual.length!==expected.length||actual.some((n,i)=>n!==expected[i]))throw Error('GAMBLING_ARTIFACT_INVENTORY');
 const captures=group.pins.map(pin=>{
  const path=join(directory,pin.name),stat=lstatSync(path);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==pin.bytes)throw Error('GAMBLING_ARTIFACT_LENGTH');
  const raw=readFileSync(path);verify(pin,raw);
  return Object.freeze({pin,raw});
 });
 return Object.freeze(captures);
}
export async function archiveGamblingBatch(client:Pick<PoolClient,'query'>,plan:Plan,id:string,day:string,runId:string,captured:readonly Capture[]){
 const group=groupFor(plan,id);
 if(day<'2026-12-14'||day>='2027-01-12'||!/^\d{1,20}:1$/.test(runId)||captured.length!==group.pins.length||captured.some((c,i)=>c.pin!==group.pins[i])||captured.reduce((n,c)=>n+c.raw.length,0)!==group.bytes)throw Error('GAMBLING_ARCHIVE_SCOPE');
 for(const c of captured)verify(c.pin,c.raw);
 // Existing restricted transaction / shared advisory lock must surround this call.
 await assertArchiveDailySlot(client,id,day);
 const urls=group.pins.flatMap(p=>[p.url,...(p.originalRequestedUrl?[p.originalRequestedUrl]:[])]);
 const prior=(await client.query<{bodies:number;receipts:number;events:number}>(String.raw`
 WITH j AS MATERIALIZED (
   SELECT media_type,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs
   WHERE media_type LIKE 'application/vnd.votepredict.%+json' AND octet_length(body)<=2097152
 )
 SELECT (SELECT count(*)::int FROM evidence_content_blobs WHERE sha256=ANY($1::text[])) AS bodies,
 (SELECT count(*)::int FROM j WHERE (v->>'rawBodyRetained'='true' OR media_type=$3) AND
   (v->>'sourceUrl'=ANY($2::text[]) OR v->'receipt'->>'url'=ANY($2::text[]) OR v->'receipt'->>'sourceUrl'=ANY($2::text[]) OR v->>'url'=ANY($2::text[]))) AS receipts,
 (SELECT count(*)::int FROM j WHERE media_type=$4 AND (v->>'batch'=$5 OR v->>'runId'=$6)) AS events
 `,[group.pins.map(p=>p.sha256),urls,GAMBLING_RECEIPT,PRESEASON_EVENT_TYPE,id,runId])).rows[0];
 if(!prior||prior.bodies!==0||prior.receipts!==0||prior.events!==0)throw Error('GAMBLING_ALREADY_RETAINED_OR_REVIEW_REQUIRED');
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:id,state:'started',auth:AUTH})),PRESEASON_EVENT_TYPE,true);
 const rows:Array<{sourceUrl:string;bodySha256:string;bodyBytes:number;receiptSha256:string}>=[];
 for(const c of captured){
  const p=c.pin,storedMedia=p.content_type==='application/pdf'?'application/pdf':'application/octet-stream';
  const bodySha256=await storeBlob(client,c.raw,storedMedia,true);
  const receipt={schemaVersion:'2027-preseason-gambling-original-review-v1',ownerIssue:1696,rosterSha256:ROSTER_SHA,proofBlob:GAMBLING_CAPTURE_BLOB,
   sourceUrl:p.url,originalRequestedUrl:p.originalRequestedUrl??p.url,sourceKind:p.content_type==='application/pdf'?'official_gambling_pdf':'official_gambling_html',
   sourceMediaType:p.content_type,bodySha256,bodyBytes:p.bytes,batch:id,runId,observedAt:new Date(p.captured_at).toISOString(),importedAt:new Date().toISOString(),
   publicCaptureRunId:p.runId,publicCaptureArtifactId:p.artifactId,publicCaptureFile:p.name,rawBodyRetained:true,reviewRequired:true,semanticCertification:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  const receiptSha256=await storeBlob(client,Buffer.from(JSON.stringify(receipt)),GAMBLING_RECEIPT,true);
  rows.push({sourceUrl:p.url,bodySha256,bodyBytes:p.bytes,receiptSha256});
 }
 const summary={batch:id,targets:group.pins.length,attempted:0,bytes:group.bytes,rawBodiesRetained:rows.length,previouslyArchived:0,failed:0,newVotesInserted:0,servingEvidenceCreated:0};
 await storeBlob(client,Buffer.from(JSON.stringify(governmentArchiveTerminalEvent(runId,day,summary))),PRESEASON_EVENT_TYPE,true);
 return {summary,rows};
}

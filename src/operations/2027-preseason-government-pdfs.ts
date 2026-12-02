import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {assertPublicHost} from '@/evidence/public-http';
import {PRESEASON_LIMITS,type PreseasonTarget,type PreseasonBudget,type PreseasonReceipt} from './2027-preseason-evidence-archive';
export const GOVERNMENT_PDF_KIND='historical_government_document_pdf';
export const GOVERNMENT_PDF_BATCH='government-document-1';
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const ALLOWED_HOSTS=new Set(['corcoranmn.granicus.com','www.hawley.k12.mn.us','meetings.boardbook.org','mccmeetings.blob.core.usgovcloudapi.net','www.legislature.mi.gov','legislature.mi.gov','regents.umn.edu','richfieldmn.gov','www.richfieldmn.gov','www.ci.stcloud.mn.us','cms5.revize.com','cms2.revize.com','www.washingtoncountymn.gov','www.bentoncountymn.gov']);
const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
type Person={lrlId:string;seat:string;name:string;electionName:string};
type Lead=Person&{publisher:string;url:string;pages:[number,number];printedName:string;anchors:string[];purpose:'named_vote_leads'|'service_only'|'service_identity_review';identitySourceUrl:string};
type Manifest={schemaVersion:string;ownerIssue:number;rosterSha256:string;status:string;sources:Lead[]};
export type GovernmentPdfTarget=PreseasonTarget&{lead:Lead};
export function buildGovernmentPdfTargets(rosterRaw:string,cohort:{summary:{rosterSha256:string};targets:Person[]},manifest:Manifest){
 const roster=JSON.parse(rosterRaw) as {session:string;members:Person[]};
 if(digest(rosterRaw)!==ROSTER_SHA||cohort.summary.rosterSha256!==ROSTER_SHA||cohort.targets.length!==51||roster.session!=='2027-2028'||roster.members.length!==201||
 manifest.schemaVersion!=='2027-incoming-government-pdf-leads-v1'||manifest.ownerIssue!==1697||manifest.rosterSha256!==ROSTER_SHA||manifest.status!=='source_acquisition_only_no_verified_vote_claim'||manifest.sources.length!==26||new Set(manifest.sources.map(s=>s.url)).size!==26)throw Error('GOVERNMENT_PDF_MANIFEST');
 return manifest.sources.map(s=>{
  const p=roster.members.find(m=>m.lrlId===s.lrlId&&m.seat===s.seat&&m.name===s.name&&m.electionName===s.electionName);
  if(!p||!cohort.targets.some(m=>m.lrlId===s.lrlId&&m.seat===s.seat&&m.name===s.name)||s.identitySourceUrl!=='https://www.lrl.mn.gov/legdb/fulldetail?ID='+s.lrlId)throw Error('GOVERNMENT_PDF_IDENTITY_SCOPE');
  const u=new URL(s.url);
  if(u.href!==s.url||u.protocol!=='https:'||!ALLOWED_HOSTS.has(u.hostname)||u.username||u.password||u.port||u.hash||
     !s.publisher||s.publisher.length>100||!Array.isArray(s.pages)||s.pages.length!==2||!s.pages.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=120)||s.pages[1]<s.pages[0]||s.pages[1]-s.pages[0]>20||
     !s.printedName||s.printedName.length>100||!Array.isArray(s.anchors)||!s.anchors.length||s.anchors.length>4||s.anchors.some(x=>!x||x.length>100)||!['named_vote_leads','service_only','service_identity_review'].includes(s.purpose))throw Error('GOVERNMENT_PDF_SOURCE_SCOPE');
  return {...p,url:s.url,kind:GOVERNMENT_PDF_KIND,publisher:s.publisher,rosterSha256:ROSTER_SHA,lead:s};
 });
}
const normalize=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
export function validateGovernmentPdfText(text:string,lead:Lead){
 const clean=normalize(text);
 const name=normalize(lead.printedName);
 // Exact printed-token boundary, not a named choice or legal identity proof.
 const escaped=name.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&');
 if(!new RegExp('(?:^|[^\\p{L}\\p{N}])'+escaped+'(?:$|[^\\p{L}\\p{N}])','u').test(clean))throw Error('GOVERNMENT_PDF_PRINTED_NAME_NOT_LOCATED');
 if(lead.anchors.some(a=>!clean.includes(normalize(a))))throw Error('GOVERNMENT_PDF_CONTEXT_NOT_LOCATED');
}
export async function fetchGovernmentPdf(target:GovernmentPdfTarget,budget:PreseasonBudget,runId:string,approved:readonly GovernmentPdfTarget[],fetcher:typeof fetch=fetch){
 if(!approved.some(p=>isDeepStrictEqual(p,target))||target.kind!==GOVERNMENT_PDF_KIND||target.rosterSha256!==ROSTER_SHA)throw Error('GOVERNMENT_PDF_SCOPE');
 if(budget.requests>=PRESEASON_LIMITS.sources||budget.bytes>=PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=PRESEASON_LIMITS.runMs)throw Error('GOVERNMENT_PDF_BUDGET');
 const url=new URL(target.url);await assertPublicHost(url);budget.requests++;
 const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded government original review',accept:'application/pdf'},signal:AbortSignal.timeout(Math.max(1,Math.min(PRESEASON_LIMITS.timeoutMs,PRESEASON_LIMITS.runMs-(Date.now()-budget.started))))});
 if(r.status!==200||r.url!==target.url||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/pdf'){await r.body?.cancel();throw Error('GOVERNMENT_PDF_HTTP_TYPE_OR_URL');}
 const max=Math.min(PRESEASON_LIMITS.maxPageBytes,PRESEASON_LIMITS.maxBytes-budget.bytes);
 if(!r.body||Number(r.headers.get('content-length')??0)>max){await r.body?.cancel();throw Error('GOVERNMENT_PDF_SIZE');}
 const chunks:Uint8Array[]=[];let size=0;const reader=r.body.getReader();
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;budget.bytes+=part.value.byteLength;if(size>max){await reader.cancel();throw Error('GOVERNMENT_PDF_SIZE');}chunks.push(part.value);}}finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks),observedAt=new Date().toISOString();
 if(raw.length<300||raw.subarray(0,5).toString('ascii')!=='%PDF-')throw Error('GOVERNMENT_PDF_MAGIC');
 const dir=mkdtempSync(join(tmpdir(),'votepredict-government-'));
 try{
  const file=join(dir,'source.pdf');writeFileSync(file,raw,{mode:0o600});
  const text=execFileSync('pdftotext',['-f',String(target.lead.pages[0]),'-l',String(target.lead.pages[1]),'-layout',file,'-'],{encoding:'utf8',timeout:6000,maxBuffer:400000,stdio:['ignore','pipe','ignore']});
  validateGovernmentPdfText(text,target.lead);
 }finally{rmSync(dir,{recursive:true,force:true});}
 const receipt:PreseasonReceipt={schemaVersion:'2027-preseason-source-review-v1',session:'2027-2028',runId,rosterSha256:target.rosterSha256,lrlId:target.lrlId,seat:target.seat,sourceUrl:target.url,sourceKind:target.kind,publisher:target.publisher,observedAt,bodySha256:digest(raw),bodyBytes:raw.length,claimedPublicationAt:null,identityNameMentioned:true,rawBodyRetained:false,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
 return {receipt,raw};
}

type ProbeRow={lrlId:string;sourceUrl:string;state:string;bodySha256?:string;bodyBytes?:number;rawBodyRetained:false;namedVoteVerified:false};
type Probe={schemaVersion:string;ownerIssue:number;sourceHead:string;workflowRunId:string;jobId:string;rosterSha256:string;summary:{attempted:number;bytes:number;located:number;targets:number;rawBodyRetained:number;newVotesInserted:number};results:ProbeRow[];rawBodyRetained:boolean;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number};
export type ApprovedGovernmentPdf=GovernmentPdfTarget&{expectedBodySha256:string;expectedBodyBytes:number};
export function selectGovernmentPdfTargets(targets:GovernmentPdfTarget[],probe:Probe):ApprovedGovernmentPdf[]{
 if(probe.schemaVersion!=='2027-incoming-government-pdf-probe-v1'||probe.ownerIssue!==1697||probe.sourceHead!=='0b6d49c7d82e95d45b087c5e3333d0bf2f51df23'||probe.workflowRunId!=='46942768859'||probe.jobId!=='143683228202'||probe.rosterSha256!==ROSTER_SHA||
  probe.rawBodyRetained!==false||probe.servingEligible!==false||probe.canonicalWriteAllowed!==false||probe.modelWeight!==0||
  targets.length!==26||probe.results.length!==26||new Set(probe.results.map(r=>r.sourceUrl)).size!==26||
  probe.summary.targets!==26||probe.summary.attempted!==26||probe.summary.located!==18||probe.summary.rawBodyRetained!==0||probe.summary.newVotesInserted!==0||
  !Number.isSafeInteger(probe.summary.bytes)||probe.summary.bytes<1||probe.summary.bytes>PRESEASON_LIMITS.maxBytes)throw Error('GOVERNMENT_PDF_PROBE_SCOPE');
 const held=new Set(['GOVERNMENT_PDF_SIZE','GOVERNMENT_PDF_HTTP_TYPE_OR_URL','SOURCE_UNAVAILABLE_OR_UNVERIFIED','GOVERNMENT_PDF_PRINTED_NAME_NOT_LOCATED']);
 const approved:ApprovedGovernmentPdf[]=[];
 for(const r of probe.results){
  const t=targets.find(t=>t.url===r.sourceUrl&&t.lrlId===r.lrlId);
  if(!t||r.rawBodyRetained!==false||r.namedVoteVerified!==false)throw Error('GOVERNMENT_PDF_PROBE_IDENTITY');
  if(r.state==='publisher_pdf_context_located'){
   if(!/^[a-f0-9]{64}$/.test(r.bodySha256??'')||typeof r.bodyBytes!=='number'||!Number.isSafeInteger(r.bodyBytes)||r.bodyBytes<300||r.bodyBytes>PRESEASON_LIMITS.maxPageBytes)throw Error('GOVERNMENT_PDF_PROBE_DIGEST');
   approved.push({...t,expectedBodySha256:r.bodySha256!,expectedBodyBytes:r.bodyBytes});
  }else if(!held.has(r.state)||r.bodySha256!==undefined||r.bodyBytes!==undefined)throw Error('GOVERNMENT_PDF_PROBE_HOLD');
 }
 if(approved.length!==18)throw Error('GOVERNMENT_PDF_PROBE_COUNT');
 return approved;
}
export function assertGovernmentPdfCapture(target:ApprovedGovernmentPdf,receipt:PreseasonReceipt){
 if(receipt.sourceUrl!==target.url||receipt.lrlId!==target.lrlId||receipt.bodySha256!==target.expectedBodySha256||receipt.bodyBytes!==target.expectedBodyBytes)throw Error('GOVERNMENT_PDF_BODY_CHANGED_SINCE_PROBE');
}

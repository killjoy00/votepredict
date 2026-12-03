import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {PoolClient} from 'pg';
import {storeBlob} from './2027-daily-collection';
import {ARCHIVE_MARKER} from './2027-preseason-existing-neon-archive';
import {assertPublicHost,canonicalPublicUrl,decodePublicTextBytes} from '@/evidence/public-http';
import {PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,PRESEASON_RECEIPT_TYPE,type PreseasonBudget} from './2027-preseason-evidence-archive';

export const GAMBLING_ORIGINAL_BATCH='gambling-original-1';
export function selectGamblingOriginalBatch(eventName:string|undefined,event:Record<string,unknown>){
 const selector='VOTEPREDICT_PRESEASON_BATCH=';
 if(eventName==='workflow_dispatch'){
  if((event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch===GAMBLING_ORIGINAL_BATCH)throw Error('GAMBLING_ORIGINAL_MARKED_PUSH_REQUIRED');
  return null;
 }
 if(eventName!=='push')return null;
 const message=(event.head_commit as {message?:unknown}|undefined)?.message;
 if(typeof message!=='string')return null;
 const lines=message.split(/\r?\n/),selections=lines.filter(l=>l.startsWith(selector));
 if(selections.length>1)throw Error('GAMBLING_ORIGINAL_AMBIGUOUS_BATCH');
 const value=selections[0]?.slice(selector.length);
 if(!value?.startsWith('gambling-original-'))return null;
 if(value!==GAMBLING_ORIGINAL_BATCH||lines.filter(l=>l.includes(ARCHIVE_MARKER)).length!==1||!lines.includes(ARCHIVE_MARKER))
  throw Error('GAMBLING_ORIGINAL_MARKED_PUSH_REQUIRED');
 return GAMBLING_ORIGINAL_BATCH;
}
export function assertGamblingOriginalDay(day:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'2026-12-05'||day>='2027-01-12')
  throw Error('GAMBLING_ORIGINAL_DAY_GATE');
}
export const GAMBLING_ORIGINAL_TYPE='application/vnd.votepredict.2027-preseason-gambling-original-review+json';
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const HOSTS=new Set(['www.am1100theflag.com','ivoterguide.com','weststpaulreader.com','assets.mnsenate.gov','www.house.mn.gov','www.senate.mn','www.lrl.mn.gov','www.revisor.mn.gov']);
const sha=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
type Target={id:string;url:string;format:'html'|'pdf';reviewRefs:string[];contextAnchors:string[];expectedBodySha256?:string;expectedBodyBytes?:number;priorMetadataCount:number;sharedOriginalRetainedAtPreflight:false};
type Queue={schemaVersion:string;ownerIssue:number;rosterSha256:string;reviewedOn:string;batch:string;status:string;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number;sourceReceiptOnly:boolean;semanticReviewRequired:boolean;sources:Target[];excluded:Array<{url:string;reason:string}>};
const refPattern=/^(?:V(?:[1-9]|1[0-9])|HF2000-2024-(?:03-21-A21|04-30-A(?:28|31|33))|statement:[0-9]{5}:[0-3])$/;
export function parseGamblingOriginalQueue(raw:string,rosterRaw:string,ledgerRaw:string){
 const q=JSON.parse(raw) as Queue,roster=JSON.parse(rosterRaw),ledger=JSON.parse(ledgerRaw);
 if(digest(rosterRaw)!==ROSTER_SHA||roster.session!=='2027-2028'||roster.members.length!==201||
  ledger.rosterSha256!==ROSTER_SHA||q.schemaVersion!=='2027-gambling-original-source-queue-v1'||q.ownerIssue!==1696||q.rosterSha256!==ROSTER_SHA||q.reviewedOn!=='2026-12-02'||
  q.batch!==GAMBLING_ORIGINAL_BATCH||q.status!=='bounded_source_acquisition_queue_not_production_approval'||q.servingEligible!==false||q.canonicalWriteAllowed!==false||q.modelWeight!==0||
  q.sourceReceiptOnly!==true||q.semanticReviewRequired!==true||!Array.isArray(q.sources)||q.sources.length!==PRESEASON_LIMITS.sources||
  new Set(q.sources.map(s=>s.url)).size!==q.sources.length||!Array.isArray(q.excluded)||q.excluded.length!==5)throw Error('GAMBLING_ORIGINAL_QUEUE_SCOPE');
 const blocked=new Set(q.excluded.map(x=>x.url));
 if(blocked.size!==5||q.excluded.some(x=>typeof x.reason!=='string'||!x.reason))throw Error('GAMBLING_ORIGINAL_QUEUE_EXCLUSIONS');
 const getEvent=(ref:string)=>ledger.sourceEvents.find((e:{id:string})=>e.id===ref);
 for(const [i,s] of q.sources.entries()){
  const u=new URL(s.url);
  if(s.id!=='G'+String(i+1).padStart(2,'0')||u.href!==s.url||canonicalPublicUrl(s.url)!==s.url||u.protocol!=='https:'||!HOSTS.has(u.hostname)||u.username||u.password||u.hash||u.port||u.search||blocked.has(s.url)||
   !['html','pdf'].includes(s.format)||(s.format==='pdf')!==u.pathname.toLowerCase().endsWith('.pdf')||s.sharedOriginalRetainedAtPreflight!==false||
   !Number.isSafeInteger(s.priorMetadataCount)||s.priorMetadataCount<0||!Array.isArray(s.reviewRefs)||s.reviewRefs.length<1||s.reviewRefs.length>4||new Set(s.reviewRefs).size!==s.reviewRefs.length||
   s.reviewRefs.some(x=>!refPattern.test(x))||!Array.isArray(s.contextAnchors)||s.contextAnchors.length>4||s.contextAnchors.some(a=>typeof a!=='string'||a.length<2||a.length>120))throw Error('GAMBLING_ORIGINAL_TARGET');
  const pinned=s.expectedBodySha256!==undefined||s.expectedBodyBytes!==undefined;
  if(pinned?(!sha(s.expectedBodySha256)||s.format!=='pdf'||!Number.isSafeInteger(s.expectedBodyBytes)||s.expectedBodyBytes!<300||s.expectedBodyBytes!>PRESEASON_LIMITS.maxPageBytes||s.contextAnchors.length!==0):s.contextAnchors.length===0)throw Error('GAMBLING_ORIGINAL_PROOF');
  for(const ref of s.reviewRefs){
   let bound=false;
   if(ref.startsWith('statement:')){
    const [,id,n]=ref.split(':');
    const member=ledger.members.find((m:{lrlId:string})=>m.lrlId===id);
    const statement=member?.publicSearchReview?.statements?.[Number(n)];
    bound=!!statement&&statement.sourceUrl===s.url&&!statement.sourceProof?.bodySha256&&id!=='15667'&&roster.members.some((m:{lrlId:string;name:string;seat:string})=>m.lrlId===id&&m.name===member.name&&m.seat===member.seat);
   }else if(ref.startsWith('HF2000-')){
    const v=ledger.newPublisherRollReviews.reviews.find((r:{id:string})=>r.id===ref);
    bound=!!v&&[v.sourceUrl,v.amendmentUrl,v.baseUrl,v.priorAdoptedAmendmentUrl].includes(s.url);
   }else{
    const e=getEvent(ref),p=e?.proposalReview;
    bound=!!p&&[e.source_url,p.sourceUrl,p.versionUrl,p.amendedTextUrl,p.amendmentUrl,p.priorAdoptedAmendmentUrl,p.baseUrl].includes(s.url);
    if(pinned)bound=bound&&e.exactPaperReference?.verifiedOriginalSha256===s.expectedBodySha256&&e.exactPaperReference?.verifiedOriginalBytes===s.expectedBodyBytes;
   }
   if(!bound)throw Error('GAMBLING_ORIGINAL_REVIEW_BINDING');
  }
 }
 if(q.sources.filter(s=>s.expectedBodySha256).length!==3||q.sources.filter(s=>s.reviewRefs.some(r=>r.startsWith('statement:'))).length!==8)throw Error('GAMBLING_ORIGINAL_QUEUE_COUNTS');
 return q.sources;
}
function normalized(s:string){
 return s.normalize('NFKC').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim().toLowerCase();
}
function htmlVisibleText(raw:Buffer,mediaType:string){
 return decodePublicTextBytes(raw,mediaType).replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|template|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]+>/g,' ');
}
// Capture original bytes, never infer a named vote or a candidate position
// from these document context anchors. The later semantic review must bind
// a candidate answer or exact question and all named choices independently.
export function verifyGamblingOriginal(target:Target,raw:Buffer,contentType:string,pdfText?:string){
 const type=contentType.split(';')[0].trim().toLowerCase(),bodySha256=digest(raw),bodyBytes=raw.length;
 if(bodyBytes<1||bodyBytes>PRESEASON_LIMITS.maxPageBytes)throw Error('GAMBLING_ORIGINAL_SIZE');
 if(target.format==='pdf'){
  if(type!=='application/pdf'||bodyBytes<300||raw.subarray(0,5).toString('ascii')!=='%PDF-')throw Error('GAMBLING_ORIGINAL_MIME');
 }else if(!['text/html','application/xhtml+xml'].includes(type))throw Error('GAMBLING_ORIGINAL_MIME');
 if(target.expectedBodySha256){
  if(bodySha256!==target.expectedBodySha256||bodyBytes!==target.expectedBodyBytes)throw Error('GAMBLING_ORIGINAL_HASH_MISMATCH');
 }else{
  const text=normalized(target.format==='pdf'?(pdfText??''):htmlVisibleText(raw,contentType));
  if(text.length<40||target.contextAnchors.some(a=>!text.includes(normalized(a))))throw Error('GAMBLING_ORIGINAL_CONTEXT_NOT_LOCATED');
 }
 return {bodySha256,bodyBytes,originalType:target.format==='pdf'?'application/pdf':'application/octet-stream',priorExactHashMatched:!!target.expectedBodySha256,contextOnly:true as const,semanticReviewRequired:true as const};
}
export async function fetchGamblingOriginal(target:Target,approved:readonly Target[],budget:PreseasonBudget,extractPdfText:(raw:Buffer)=>string,fetcher:typeof fetch=fetch){
 if(!approved.some(a=>isDeepStrictEqual(a,target)))throw Error('GAMBLING_ORIGINAL_NOT_APPROVED');
 const url=new URL(target.url);
 if(url.protocol!=='https:'||!HOSTS.has(url.hostname)||url.port||url.username||url.password||url.hash||url.search)throw Error('GAMBLING_ORIGINAL_SOURCE_URL');
 if(budget.requests>=PRESEASON_LIMITS.sources||budget.bytes>=PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=PRESEASON_LIMITS.runMs)throw Error('GAMBLING_ORIGINAL_BUDGET');
 await assertPublicHost(url);
 budget.requests++;
 const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded gambling original review',accept:target.format==='pdf'?'application/pdf':'text/html,application/xhtml+xml'},signal:AbortSignal.timeout(Math.max(1,Math.min(PRESEASON_LIMITS.timeoutMs,PRESEASON_LIMITS.runMs-(Date.now()-budget.started))))});
 if(r.status!==200||r.url!==target.url||!r.body){await r.body?.cancel();throw Error('GAMBLING_ORIGINAL_HTTP_OR_URL');}
 const max=Math.min(PRESEASON_LIMITS.maxPageBytes,PRESEASON_LIMITS.maxBytes-budget.bytes);
 if(Number(r.headers.get('content-length')??0)>max){await r.body.cancel();throw Error('GAMBLING_ORIGINAL_SIZE');}
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;budget.bytes+=part.value.byteLength;if(size>max){await reader.cancel();throw Error('GAMBLING_ORIGINAL_SIZE');}chunks.push(part.value);}}
 finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks),type=r.headers.get('content-type')??'',observedAt=new Date().toISOString();
 // Do not invoke PDF tooling on an invalid or unexpected response.
 if(target.format==='pdf'&&(type.split(';')[0].trim().toLowerCase()!=='application/pdf'||raw.subarray(0,5).toString('ascii')!=='%PDF-'))throw Error('GAMBLING_ORIGINAL_MIME');
 const text=target.format==='pdf'&&!target.expectedBodySha256?extractPdfText(raw):undefined;
 return {raw,observedAt,proof:verifyGamblingOriginal(target,raw,type,text)};
}

// Call only inside the existing restricted role-switch transaction, after
// current-main/marker/CI gates and fresh coordination. Never a standalone job.
type Captured={target:Target;data:Awaited<ReturnType<typeof fetchGamblingOriginal>>};
type Failure={sourceUrl:string;state:string};
export async function collectGamblingOriginalBatch(targets:readonly Target[],budget:PreseasonBudget,extractPdfText:(raw:Buffer)=>string,capture=fetchGamblingOriginal){
 if(targets.length!==PRESEASON_LIMITS.sources||new Set(targets.map(t=>t.url)).size!==targets.length)
  throw Error('GAMBLING_ORIGINAL_COLLECTION_SCOPE');
 const captured:Captured[]=[],failures:Failure[]=[];
 for(const target of targets){
  try{captured.push({target,data:await capture(target,targets,budget,extractPdfText)});}
  catch(e){
   const message=e instanceof Error?e.message:'';
   failures.push({sourceUrl:target.url,state:/^GAMBLING_ORIGINAL_[A-Z_]+$/.test(message)?message:/timeout|aborted/i.test(message)?'TIMEOUT':'SOURCE_UNAVAILABLE_OR_UNVERIFIED'});
  }
 }
 return {captured,failures};
}
const otherReceiptTypes=[PRESEASON_RECEIPT_TYPE,GAMBLING_ORIGINAL_TYPE,'application/vnd.votepredict.2027-preseason-house-original-review+json'];
export async function archiveGamblingOriginalBatch(client:Pick<PoolClient,'query'>,targets:readonly Target[],captured:Captured[],failures:Failure[],budget:PreseasonBudget,day:string,runId:string){
 if(targets.length!==PRESEASON_LIMITS.sources||new Set(targets.map(x=>x.url)).size!==targets.length||captured.length+failures.length!==targets.length||
  new Set([...captured.map(x=>x.target.url),...failures.map(x=>x.sourceUrl)]).size!==targets.length||
  captured.some(x=>!targets.some(t=>isDeepStrictEqual(t,x.target)))||failures.some(x=>!targets.some(t=>t.url===x.sourceUrl)||!/^GAMBLING_ORIGINAL_[A-Z_]+$|^SOURCE_UNAVAILABLE_OR_UNVERIFIED$|^TIMEOUT$/.test(x.state))||
  !/^\d{1,20}:1$/.test(runId)||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<'2026-12-05'||day>='2027-01-12'||budget.requests>PRESEASON_LIMITS.sources||budget.bytes>PRESEASON_LIMITS.maxBytes)throw Error('GAMBLING_ORIGINAL_BATCH_SCOPE');
 const dayNow=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 if(dayNow!==day)throw Error('GAMBLING_ORIGINAL_DAY');
 // Every capture must still bind the observed raw bytes. Context review is
 // deliberately not a verified choice or a policy admission.
 for(const {target,data} of captured){
  if(data.proof.bodySha256!==digest(data.raw)||data.proof.bodyBytes!==data.raw.length||data.raw.length<1||data.raw.length>PRESEASON_LIMITS.maxPageBytes||
    data.proof.originalType!==(target.format==='pdf'?'application/pdf':'application/octet-stream')||
    (target.format==='pdf'&&(data.raw.length<300||data.raw.subarray(0,5).toString('ascii')!=='%PDF-'))||
    data.proof.contextOnly!==true||data.proof.semanticReviewRequired!==true||data.proof.priorExactHashMatched!==!!target.expectedBodySha256||
    (target.expectedBodySha256&&(data.proof.bodySha256!==target.expectedBodySha256||data.proof.bodyBytes!==target.expectedBodyBytes))||
    !Number.isFinite(Date.parse(data.observedAt))||Math.abs(Date.now()-Date.parse(data.observedAt))>300000)throw Error('GAMBLING_ORIGINAL_CAPTURE_BINDING');
 }
 const starts=(await client.query<{count:number}>("SELECT count(*)::int AS count FROM evidence_content_blobs WHERE media_type=$1 AND accepted_at>=($2::date::timestamp AT TIME ZONE 'America/Chicago') AND accepted_at<(($2::date+1)::timestamp AT TIME ZONE 'America/Chicago') AND convert_from(body,'UTF8')::jsonb->>'state'='started'",[PRESEASON_EVENT_TYPE,day])).rows[0]?.count;
 if(starts!==0)throw Error('One preseason archive batch per day');
 const prior=(await client.query<{url:string;bodySha256:string;bodyBytes:string;verified:boolean}>("SELECT j.value->>'sourceUrl' AS url,j.value->>'bodySha256' AS \"bodySha256\",j.value->>'bodyBytes' AS \"bodyBytes\", (j.receipt_valid AND EXISTS(SELECT 1 FROM evidence_content_blobs b WHERE b.sha256=j.value->>'bodySha256' AND encode(sha256(b.body),'hex')=b.sha256 AND octet_length(b.body)::text=j.value->>'bodyBytes')) AS verified FROM (SELECT encode(sha256(body),'hex')=sha256 AS receipt_valid,convert_from(body,'UTF8')::jsonb AS value FROM evidence_content_blobs WHERE media_type=ANY($1::text[])) j WHERE j.value->>'sourceUrl'=ANY($2::text[]) LIMIT 1001",[otherReceiptTypes,targets.map(t=>t.url)])).rows;
 if(prior.length>1000||prior.some(r=>{
  const t=targets.find(t=>t.url===r.url);
  return !r.verified||!t||(t.expectedBodySha256!==undefined&&(r.bodySha256!==t.expectedBodySha256||r.bodyBytes!==String(t.expectedBodyBytes)));
 }))throw Error('GAMBLING_ORIGINAL_PRIOR_INVENTORY');
 const existing=new Set(prior.map(r=>r.url));
 const actionable=captured.filter(x=>!existing.has(x.target.url));
 if(!actionable.length)throw Error('GAMBLING_ORIGINAL_NO_NEW_CAPTURE');
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:GAMBLING_ORIGINAL_BATCH,state:'started',auth:'existing-protected-neon-role-switch'})),PRESEASON_EVENT_TYPE,true);
 const rows:Array<{sourceUrl:string;state:string;receiptSha256?:string;bodySha256?:string;bodyBytes?:number}>=[];
 for(const {target,data} of captured){
  if(existing.has(target.url)){rows.push({sourceUrl:target.url,state:'previously_archived'});continue;}
  await storeBlob(client,data.raw,data.proof.originalType,target.format==='pdf');
  const receipt={schemaVersion:'2027-preseason-gambling-original-review-v1',ownerIssue:1696,session:'2027-2028',rosterSha256:ROSTER_SHA,runId,batch:GAMBLING_ORIGINAL_BATCH,sourceId:target.id,sourceUrl:target.url,reviewRefs:target.reviewRefs,observedAt:data.observedAt,bodySha256:data.proof.bodySha256,bodyBytes:data.proof.bodyBytes,originalType:data.proof.originalType,priorExactHashMatched:data.proof.priorExactHashMatched,rawBodyRetained:true,contextOnly:true,semanticReviewRequired:true,namedVoteVerified:false,statementVerified:false,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  const receiptSha256=await storeBlob(client,Buffer.from(JSON.stringify(receipt)),GAMBLING_ORIGINAL_TYPE,true);
  const accepted=(await client.query<{accepted_at:Date}>('SELECT accepted_at FROM evidence_content_blobs WHERE sha256=$1',[receiptSha256])).rows[0]?.accepted_at;
  if(!accepted||Math.abs(accepted.getTime()-Date.parse(data.observedAt))>300000)throw Error('GAMBLING_ORIGINAL_ACCEPTANCE_CLOCK');
  rows.push({sourceUrl:target.url,state:'archived_semantic_review_required',receiptSha256,bodySha256:data.proof.bodySha256,bodyBytes:data.proof.bodyBytes});
 }
 for(const failure of failures)rows.push(existing.has(failure.sourceUrl)?{sourceUrl:failure.sourceUrl,state:'previously_archived'}:failure);
 const retained=rows.filter(r=>r.state==='archived_semantic_review_required').length,previouslyArchived=rows.filter(r=>r.state==='previously_archived').length;
 const summary={batch:GAMBLING_ORIGINAL_BATCH,targets:targets.length,attempted:budget.requests,bytes:budget.bytes,rawBodiesRetained:retained,previouslyArchived,failed:rows.length-retained-previouslyArchived,newVotesInserted:0,newPolicyObservations:0,servingEvidenceCreated:0};
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:GAMBLING_ORIGINAL_BATCH,state:summary.failed?'partial_failure':'completed',summary})),PRESEASON_EVENT_TYPE,true);
 return {rows,summary};
}

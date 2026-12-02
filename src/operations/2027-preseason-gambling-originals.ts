import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {assertPublicHost,canonicalPublicUrl,decodePublicTextBytes} from '@/evidence/public-http';
import {PRESEASON_LIMITS,type PreseasonBudget} from './2027-preseason-evidence-archive';

export const GAMBLING_ORIGINAL_BATCH='gambling-original-1';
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
   !['html','pdf'].includes(s.format)||s.format==='pdf'!==u.pathname.toLowerCase().endsWith('.pdf')||s.sharedOriginalRetainedAtPreflight!==false||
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

import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {PoolClient} from 'pg';
import {assertPublicHost} from '@/evidence/public-http';
import {PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,assertArchiveDailySlot,governmentArchiveTerminalEvent,type PreseasonBudget} from './2027-preseason-evidence-archive';
import {ARCHIVE_MARKER} from './2027-preseason-existing-neon-archive';
import {storeBlob} from './2027-daily-collection';

export const SUPPLEMENTAL_QUEUE_BLOB='a0f91bf10bde89827be7ddc30c4f45463f682e1b';
export const SUPPLEMENTAL_MARKER='VOTEPREDICT_PRESEASON_SUPPLEMENTAL_ORIGINAL_V1';
export const SUPPLEMENTAL_RECEIPT_TYPE='application/vnd.votepredict.2027-preseason-supplemental-original-review+json';
export const SUPPLEMENTAL_BATCHES=['supplemental-original-1','supplemental-original-2','supplemental-original-3','supplemental-original-4'] as const;
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const sha=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const int=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
export type SupplementalPin={kind:'mn_corroborating_journal'|'mi_previously_held_journal';sourceUrl:string;bodySha256:string;bodyBytes:number;choiceKeys:string[]};
export type SupplementalBatch={id:typeof SUPPLEMENTAL_BATCHES[number];sources:SupplementalPin[];bodyBytes:number;referencedChoiceCount:number};
const expected=[
 ['mn-journal-review-1',29,30155027,243],
 ['mn-journal-review-2',29,23655265,88],
 ['mn-journal-review-3',23,18355138,29],
 ['mi-journal-review-1',11,604133,4],
] as const;
const isBatch=(s:unknown):s is SupplementalBatch['id']=>typeof s==='string'&&SUPPLEMENTAL_BATCHES.some(b=>b===s);
const isPdf=(p:SupplementalPin)=>p.sourceUrl.endsWith('.pdf');
function validPin(p:SupplementalPin){
 if(!p||!sha(p.bodySha256)||!int(p.bodyBytes,300,PRESEASON_LIMITS.maxPageBytes)||!Array.isArray(p.choiceKeys)||new Set(p.choiceKeys).size!==p.choiceKeys.length)throw Error('SUPPLEMENTAL_PIN');
 const mn=p.kind==='mn_corroborating_journal',mi=p.kind==='mi_previously_held_journal';
 if(!(mn&&/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/(?:2013-14|2017-18|2019-20|2021-22)\/J\d{7}\.(?:htm|pdf)$/.test(p.sourceUrl)&&p.choiceKeys.length>0&&p.choiceKeys.every(k=>/^(?:15393|15496|15524):\d+:[HS]F\d+:\d{4}-\d{2}-\d{2}:(?:\d+|no-journal):\d+$/.test(k))||
      mi&&/^https:\/\/www\.legislature\.mi\.gov\/documents\/2011-2012\/Journal\/House\/pdf\/201[12]-HJ-\d{2}-\d{2}-\d{3}\.pdf$/.test(p.sourceUrl)&&p.choiceKeys.every(k=>/^MI:House:201[12]-\d{2}-\d{2}:(?:\d+|committee:\d+:\d+)$/.test(k))))throw Error('SUPPLEMENTAL_SOURCE_SCOPE');
}
export function parseSupplementalOriginalPlan(raw:string,frozen:readonly {url:string;sha:string}[]){
 if(createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex')!==SUPPLEMENTAL_QUEUE_BLOB)throw Error('SUPPLEMENTAL_QUEUE_PIN');
 const q=JSON.parse(raw) as {schemaVersion:string;ownerIssue:number;groups:Array<{reviewGroup:string;sourceCount:number;bodyBytes:number;referencedChoiceCount:number;sources:SupplementalPin[]}>;reviewRequired:boolean;activationAllowed:boolean;rawBodiesRetained:number;newVotesInserted:number;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number};
 if(q.schemaVersion!=='2027-preseason-supplemental-original-review-v1'||q.ownerIssue!==1697||q.reviewRequired!==true||q.activationAllowed!==false||q.rawBodiesRetained!==0||q.newVotesInserted!==0||q.servingEligible!==false||q.canonicalWriteAllowed!==false||q.modelWeight!==0||q.groups.length!==4||frozen.length!==1181)throw Error('SUPPLEMENTAL_QUEUE_SCOPE');
 const urls=new Set(frozen.map(p=>p.url)),hashes=new Set(frozen.map(p=>p.sha)),choices=new Set<string>();
 if(urls.size!==1181||hashes.size!==1181||frozen.some(p=>!sha(p.sha)))throw Error('SUPPLEMENTAL_FROZEN_SCOPE');
 const out=q.groups.map((g,i)=>{
  const [name,n,bytes,keys]=expected[i];
  if(g.reviewGroup!==name||g.sourceCount!==n||g.sources.length!==n||g.bodyBytes!==bytes||g.referencedChoiceCount!==keys||g.sources.reduce((n,p)=>n+p.bodyBytes,0)!==bytes||g.sources.reduce((n,p)=>n+p.choiceKeys.length,0)!==keys||n>PRESEASON_LIMITS.sources||bytes>PRESEASON_LIMITS.maxBytes)throw Error('SUPPLEMENTAL_GROUP_SCOPE');
  for(const p of g.sources){
   validPin(p);
   if(p.kind!==(i===3?'mi_previously_held_journal':'mn_corroborating_journal')||urls.has(p.sourceUrl)||hashes.has(p.bodySha256))throw Error('SUPPLEMENTAL_DUPLICATE_OR_KIND');
   urls.add(p.sourceUrl);hashes.add(p.bodySha256);
   for(const k of p.choiceKeys){if(choices.has(k))throw Error('SUPPLEMENTAL_DUPLICATE_KEY');choices.add(k);}
  }
  return {id:SUPPLEMENTAL_BATCHES[i],sources:g.sources,bodyBytes:g.bodyBytes,referencedChoiceCount:g.referencedChoiceCount};
 });
 if(Number(urls.size)!==1273||Number(hashes.size)!==1273||choices.size!==364||out.reduce((n,b)=>n+b.bodyBytes,0)!==72769563)throw Error('SUPPLEMENTAL_COUNTS');
 return out;
}
export function selectSupplementalOriginalBatch(eventName:string|undefined,event:Record<string,unknown>){
 const msg=(event.head_commit as {message?:unknown}|undefined)?.message;
 const lines=typeof msg==='string'?msg.split(/\r?\n/):[];
 const selectors=lines.filter(s=>s.startsWith('VOTEPREDICT_PRESEASON_BATCH='));
 const markers=lines.filter(s=>s===SUPPLEMENTAL_MARKER);
 const input=eventName==='workflow_dispatch'?(event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch:selectors[0]?.slice('VOTEPREDICT_PRESEASON_BATCH='.length);
 if(!(typeof input==='string'&&input.startsWith('supplemental-original-'))&&!markers.length)return null;
 if(eventName!=='push'||!isBatch(input)||selectors.length!==1||markers.length!==1||lines.filter(l=>l===ARCHIVE_MARKER).length!==1||lines.some(l=>/^VOTEPREDICT_PRESEASON_HOUSE\d+_EXACT_RETRY_V1$/.test(l)||l==='VOTEPREDICT_GAMBLING_FINANCE_READONLY_V1'||l==='VOTEPREDICT_OLSON_GAMBLING_CLOSEOUT_20261213'))throw Error('SUPPLEMENTAL_APPROVAL');
 return input;
}
export function verifySupplementalCapture(pin:SupplementalPin,raw:Buffer){
 validPin(pin);
 if(raw.length!==pin.bodyBytes||digest(raw)!==pin.bodySha256||(isPdf(pin)&&raw.subarray(0,5).toString('ascii')!=='%PDF-'))throw Error('SUPPLEMENTAL_FINGERPRINT');
}
export async function captureSupplementalOriginal(pin:SupplementalPin,batch:SupplementalBatch,budget:PreseasonBudget,fetcher:typeof fetch=fetch){
 if(!batch.sources.some(p=>isDeepStrictEqual(p,pin)))throw Error('SUPPLEMENTAL_PIN_SCOPE');
 validPin(pin);
 if(budget.requests>=PRESEASON_LIMITS.sources||budget.bytes+pin.bodyBytes>PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=PRESEASON_LIMITS.runMs)throw Error('SUPPLEMENTAL_BUDGET');
 const url=new URL(pin.sourceUrl);await assertPublicHost(url);budget.requests++;
 const mime=isPdf(pin)?'application/pdf':'text/html';
 const response=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded supplemental historical originals','accept':mime,'accept-encoding':'identity'},signal:AbortSignal.timeout(Math.max(1,Math.min(PRESEASON_LIMITS.timeoutMs,PRESEASON_LIMITS.runMs-(Date.now()-budget.started))))});
 const length=response.headers.get('content-length'),encoding=response.headers.get('content-encoding');
 if(response.status!==200||response.url!==pin.sourceUrl||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==mime||(encoding&&encoding!=='identity')||(length!==null&&Number(length)!==pin.bodyBytes)||!response.body){await response.body?.cancel();throw Error('SUPPLEMENTAL_HTTP_PIN');}
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;budget.bytes+=x.value.byteLength;if(size>pin.bodyBytes||budget.bytes>PRESEASON_LIMITS.maxBytes){await reader.cancel();throw Error('SUPPLEMENTAL_SIZE');}chunks.push(x.value);}}finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks);verifySupplementalCapture(pin,raw);return {raw,observedAt:new Date().toISOString()};
}
type Capture={pin:SupplementalPin;data:{raw:Buffer;observedAt:string}};
type Failure={sourceUrl:string;state:string};
export async function archiveSupplementalOriginalBatch(client:Pick<PoolClient,'query'>,batch:SupplementalBatch,approved:readonly SupplementalBatch[],day:string,runId:string,captured:Capture[],failures:Failure[],budget:PreseasonBudget){
 if(!isBatch(batch.id)||!approved.some(b=>isDeepStrictEqual(b,batch))||day<'2026-12-06'||day>='2027-01-12'||!/^\d{1,20}:1$/.test(runId)||!captured.length||captured.length+failures.length!==batch.sources.length||!int(budget.requests,captured.length,batch.sources.length)||!int(budget.bytes,captured.reduce((n,c)=>n+c.data.raw.length,0),PRESEASON_LIMITS.maxBytes))throw Error('SUPPLEMENTAL_ARCHIVE_SCOPE');
 const pins=new Map(batch.sources.map(p=>[p.sourceUrl,p])),observed=[...captured.map(c=>c.pin.sourceUrl),...failures.map(f=>f.sourceUrl)];
 if(pins.size!==batch.sources.length||new Set(observed).size!==pins.size||observed.some(u=>!pins.has(u))||captured.some(c=>!isDeepStrictEqual(c.pin,pins.get(c.pin.sourceUrl))))throw Error('SUPPLEMENTAL_BATCH_MEMBERSHIP');
 for(const c of captured){
  verifySupplementalCapture(c.pin,c.data.raw);
  if(!Number.isFinite(Date.parse(c.data.observedAt))||Math.abs(Date.now()-Date.parse(c.data.observedAt))>300000)throw Error('SUPPLEMENTAL_CLOCK');
 }
 await assertArchiveDailySlot(client,batch.id,day);
 const prerequisite=(await client.query<{ok:boolean}>(String.raw`
 WITH events AS MATERIALIZED (SELECT sha256,body,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072)
 SELECT EXISTS(SELECT 1 FROM events e WHERE e.sha256='cc52353c3b0d4cb77396d0c1a4bb6504c7d5537294af5fd735a70455cdcb0e75' AND encode(sha256(e.body),'hex')=e.sha256 AND e.v->>'batch'='government-document-1' AND e.v->>'auth'='existing-protected-neon-role-switch' AND e.v->>'state'='completed' AND e.v->'summary'->>'failed'='0' AND e.v->'summary'->>'targets'='18'
 AND (e.v->'summary'->>'rawBodiesRetained')::int+(e.v->'summary'->>'previouslyArchived')::int=18
 AND EXISTS(SELECT 1 FROM events s WHERE s.sha256='890ed4ed48b28000d66e1c44dfc4272a9932c5d43f0eca1cd465f332b22a4ec5' AND s.v->>'state'='started' AND s.v->>'runId'=e.v->>'runId' AND s.v->>'batch'=e.v->>'batch' AND s.v->>'day'=e.v->>'day' AND s.v->>'auth'='existing-protected-neon-role-switch' AND encode(sha256(s.body),'hex')=s.sha256)) AS ok`,[PRESEASON_EVENT_TYPE])).rows[0]?.ok;
 if(prerequisite!==true)throw Error('SUPPLEMENTAL_FIRST_TRANCHE_GATE');
 // The entire selected scope must still be unretained. Any partial retry
 // needs a separately reviewed exact recovery; do not reacquire successes.
 const prior=(await client.query<{bodies:number;receipts:number}>(String.raw`
 WITH receipts AS MATERIALIZED (SELECT convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=ANY($3::text[]) AND octet_length(body)<=131072)
 SELECT (SELECT count(*)::int FROM evidence_content_blobs WHERE sha256=ANY($1::text[])) bodies,
 (SELECT count(*)::int FROM receipts WHERE v->>'sourceUrl'=ANY($2::text[])) receipts`,[batch.sources.map(p=>p.bodySha256),[...pins.keys()],['application/vnd.votepredict.2027-preseason-state-original-review+json','application/vnd.votepredict.2027-preseason-house-original-review+json','application/vnd.votepredict.2027-preseason-source-review+json',SUPPLEMENTAL_RECEIPT_TYPE]])).rows[0];
 if(!prior||prior.bodies!==0||prior.receipts!==0)throw Error('SUPPLEMENTAL_PREVIOUSLY_RETAINED');
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:batch.id,state:'started',auth:'existing-protected-neon-role-switch'})),PRESEASON_EVENT_TYPE,true);
 const rows:Array<{sourceUrl:string;state:string;bodySha256?:string;bodyBytes?:number;receiptSha256?:string}>=[];
 for(const c of captured){
  const p=c.pin;
  await storeBlob(client,c.data.raw,isPdf(p)?'application/pdf':'application/octet-stream',isPdf(p));
  const receipt={schemaVersion:'2027-preseason-supplemental-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,proofBlob:SUPPLEMENTAL_QUEUE_BLOB,sourceUrl:p.sourceUrl,sourceKind:p.kind,bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,referencedChoiceKeys:p.choiceKeys,batch:batch.id,runId,observedAt:c.data.observedAt,rawBodyRetained:true,reviewRequired:true,semanticCertification:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  const receiptSha256=await storeBlob(client,Buffer.from(JSON.stringify(receipt)),SUPPLEMENTAL_RECEIPT_TYPE,true);
  rows.push({sourceUrl:p.sourceUrl,state:'archived_review_required',bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,receiptSha256});
 }
 rows.push(...failures);
 const summary={batch:batch.id,targets:batch.sources.length,attempted:budget.requests,bytes:budget.bytes,rawBodiesRetained:captured.length,previouslyArchived:0,failed:failures.length,newVotesInserted:0,servingEvidenceCreated:0};
 await storeBlob(client,Buffer.from(JSON.stringify(governmentArchiveTerminalEvent(runId,day,summary))),PRESEASON_EVENT_TYPE,true);
 return {rows,summary};
}

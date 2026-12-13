import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {PoolClient} from 'pg';
import {assertPublicHost} from '@/evidence/public-http';
import {PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,assertArchiveDailySlot,governmentArchiveTerminalEvent,type PreseasonBudget} from './2027-preseason-evidence-archive';
import {ARCHIVE_MARKER} from './2027-preseason-existing-neon-archive';
import {SUPPLEMENTAL_MARKER,SUPPLEMENTAL_RECEIPT_TYPE} from './2027-preseason-supplemental-original-archive';
import {storeBlob} from './2027-daily-collection';

// #1757 review-only manifest is immutable. Separate selectors/receipt family
// from #1758; nothing in this implementation confers execution approval.
export const ADDITIONAL_MN_QUEUE_BLOB='a08fbcc25d4f310b46e0ee92375f8f2ca7aef7f0';
export const ADDITIONAL_MN_MARKER='VOTEPREDICT_PRESEASON_ADDITIONAL_MN_ORIGINAL_V1';
export const ADDITIONAL_MN_RECEIPT_TYPE='application/vnd.votepredict.2027-preseason-additional-mn-original-review+json';
export const ADDITIONAL_MN_BATCHES=['additional-mn-original-1','additional-mn-original-2','additional-mn-original-3','additional-mn-original-4','additional-mn-original-5','additional-mn-original-6'] as const;
const expected=[[29,33500862,616],[29,27515923,336],[29,25842224,220],[29,27938690,122],[29,16137099,42],[2,373841,2]] as const;
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const AUTH='existing-protected-neon-role-switch';
const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const sha=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const int=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const key=(s:unknown):s is string=>typeof s==='string'&&/^(?:15393|15496|15524):\d+:[HS]F\d+:\d{4}-\d{2}-\d{2}:(?:\d+|no-journal):\d+$/.test(s);
type FrozenPin={url:string;sha:string};
export type AdditionalMnPin={kind:'mn_corroborating_journal';sourceUrl:string;bodySha256:string;bodyBytes:number;choiceKeys:string[];baselineChoiceKeys:string[]};
export type AdditionalMnBatch={id:typeof ADDITIONAL_MN_BATCHES[number];sources:AdditionalMnPin[];bodyBytes:number;referencedChoiceCount:number};
const isBatch=(s:unknown):s is AdditionalMnBatch['id']=>typeof s==='string'&&ADDITIONAL_MN_BATCHES.some(b=>b===s);
const isPdf=(p:AdditionalMnPin)=>p.sourceUrl.endsWith('.pdf');
function validPin(p:AdditionalMnPin){
 if(!p||p.kind!=='mn_corroborating_journal'||!/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/(?:2013-14|2017-18|2019-20|2021-22)\/J\d{7}\.(?:htm|pdf)$/.test(p.sourceUrl)||!sha(p.bodySha256)||!int(p.bodyBytes,300,PRESEASON_LIMITS.maxPageBytes)||!Array.isArray(p.choiceKeys)||!p.choiceKeys.length||!p.choiceKeys.every(key)||new Set(p.choiceKeys).size!==p.choiceKeys.length||!Array.isArray(p.baselineChoiceKeys)||p.baselineChoiceKeys.length!==0)throw Error('ADDITIONAL_MN_PIN');
}
function validateGroup(b:AdditionalMnBatch){
 if(!isBatch(b.id))throw Error('ADDITIONAL_MN_BATCH');
 const [n,bytes,keys]=expected[ADDITIONAL_MN_BATCHES.indexOf(b.id)];
 if(b.sources.length!==n||b.bodyBytes!==bytes||b.referencedChoiceCount!==keys||n>PRESEASON_LIMITS.sources||bytes>PRESEASON_LIMITS.maxBytes||b.sources.reduce((a,p)=>a+p.bodyBytes,0)!==bytes||b.sources.reduce((a,p)=>a+p.choiceKeys.length,0)!==keys||new Set(b.sources.map(p=>p.sourceUrl)).size!==n||new Set(b.sources.map(p=>p.bodySha256)).size!==n||new Set(b.sources.flatMap(p=>p.choiceKeys)).size!==keys)throw Error('ADDITIONAL_MN_GROUP_SCOPE');
 for(const p of b.sources)validPin(p);
}
export function parseAdditionalMnOriginalPlan(raw:string,frozen:readonly FrozenPin[],house:readonly FrozenPin[]):AdditionalMnBatch[]{
 if(createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex')!==ADDITIONAL_MN_QUEUE_BLOB)throw Error('ADDITIONAL_MN_QUEUE_PIN');
 const q=JSON.parse(raw) as {schemaVersion:string;ownerIssue:number;counts:Record<string,number>;limitsUnchanged:Record<string,number>;excludedFrozenHouseDetails:Array<{sourceUrl:string;bodySha256:string;bodyBytes:number;choiceKeys:string[];disposition:string}>;groups:Array<{reviewGroup:string;sourceCount:number;bodyBytes:number;referencedChoiceCount:number;sources:AdditionalMnPin[]}>;reviewRequired:boolean;activationAllowed:boolean;rawBodiesRetained:number;newVotesInserted:number;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number};
 if(q.schemaVersion!=='2027-additional-mn-original-review-v1'||q.ownerIssue!==1697||q.reviewRequired!==true||q.activationAllowed!==false||q.rawBodiesRetained!==0||q.newVotesInserted!==0||q.servingEligible!==false||q.canonicalWriteAllowed!==false||q.modelWeight!==0||q.groups.length!==6||!isDeepStrictEqual(q.counts,{sourceOwnerProposals:257,overlappingFrozenHouseDetails:110,newJournalSources:147,reviewGroups:6,bytes:131308639,referencedChoiceKeys:1338})||!isDeepStrictEqual(q.limitsUnchanged,{sources:PRESEASON_LIMITS.sources,maxPageBytes:PRESEASON_LIMITS.maxPageBytes,maxBytes:PRESEASON_LIMITS.maxBytes}))throw Error('ADDITIONAL_MN_QUEUE_SCOPE');
 const urls=new Set(frozen.map(p=>p.url)),hashes=new Set(frozen.map(p=>p.sha)),houseMap=new Map(house.map(p=>[p.url,p.sha])),frozenMap=new Map(frozen.map(p=>[p.url,p.sha]));
 if(frozen.length!==1273||urls.size!==1273||hashes.size!==1273||frozen.some(p=>!sha(p.sha))||house.length!==179||houseMap.size!==179||new Set(house.map(p=>p.sha)).size!==179||house.some(p=>frozenMap.get(p.url)!==p.sha))throw Error('ADDITIONAL_MN_FROZEN_SCOPE');
 if(q.excludedFrozenHouseDetails.length!==110||new Set(q.excludedFrozenHouseDetails.map(p=>p.sourceUrl)).size!==110||new Set(q.excludedFrozenHouseDetails.map(p=>p.bodySha256)).size!==110||q.excludedFrozenHouseDetails.some(p=>p.disposition!=='REUSE_FROZEN_HOUSE_QUEUE_NO_NEW_ACQUISITION'||houseMap.get(p.sourceUrl)!==p.bodySha256||!int(p.bodyBytes,300,PRESEASON_LIMITS.maxPageBytes)||!Array.isArray(p.choiceKeys)||!p.choiceKeys.length||!p.choiceKeys.every(key)))throw Error('ADDITIONAL_MN_EXCLUDED_DETAIL');
 const choices=new Set<string>();
 const out=q.groups.map((g,i)=>{
  if(g.reviewGroup!=='mn-additional-journal-review-'+(i+1)||g.sourceCount!==expected[i][0])throw Error('ADDITIONAL_MN_GROUP_SCOPE');
  const b:AdditionalMnBatch={id:ADDITIONAL_MN_BATCHES[i],sources:g.sources,bodyBytes:g.bodyBytes,referencedChoiceCount:g.referencedChoiceCount};
  validateGroup(b);
  for(const p of b.sources){
   if(urls.has(p.sourceUrl)||hashes.has(p.bodySha256))throw Error('ADDITIONAL_MN_DUPLICATE_PIN');
   urls.add(p.sourceUrl);hashes.add(p.bodySha256);
   for(const k of p.choiceKeys){if(choices.has(k))throw Error('ADDITIONAL_MN_DUPLICATE_KEY');choices.add(k);}
  }
  return b;
 });
 if(Number(urls.size)!==1420||Number(hashes.size)!==1420||choices.size!==1338||out.reduce((n,b)=>n+b.bodyBytes,0)!==131308639)throw Error('ADDITIONAL_MN_COUNTS');
 return out;
}
export function selectAdditionalMnOriginalBatch(eventName:string|undefined,event:Record<string,unknown>){
 const msg=(event.head_commit as {message?:unknown}|undefined)?.message;
 const lines=typeof msg==='string'?msg.split(/\r?\n/):[];
 const selectors=lines.filter(s=>s.startsWith('VOTEPREDICT_PRESEASON_BATCH='));
 const markers=lines.filter(s=>s===ADDITIONAL_MN_MARKER);
 const input=eventName==='workflow_dispatch'?(event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch:selectors[0]?.slice('VOTEPREDICT_PRESEASON_BATCH='.length);
 if(!(typeof input==='string'&&input.startsWith('additional-mn-original-'))&&!markers.length)return null;
 if(eventName!=='push'||!isBatch(input)||selectors.length!==1||markers.length!==1||lines.filter(l=>l===ARCHIVE_MARKER).length!==1||lines.some(l=>/^VOTEPREDICT_PRESEASON_HOUSE\d+_EXACT_RETRY_V1$/.test(l)||l===SUPPLEMENTAL_MARKER||l==='VOTEPREDICT_GAMBLING_FINANCE_READONLY_V1'||l==='VOTEPREDICT_OLSON_GAMBLING_CLOSEOUT_20261213'))throw Error('ADDITIONAL_MN_APPROVAL');
 return input;
}
export function verifyAdditionalMnCapture(pin:AdditionalMnPin,raw:Buffer){
 validPin(pin);
 if(raw.length!==pin.bodyBytes||digest(raw)!==pin.bodySha256||(isPdf(pin)&&raw.subarray(0,5).toString('ascii')!=='%PDF-'))throw Error('ADDITIONAL_MN_FINGERPRINT');
}
export async function captureAdditionalMnOriginal(pin:AdditionalMnPin,batch:AdditionalMnBatch,budget:PreseasonBudget,fetcher:typeof fetch=fetch){
 if(!batch.sources.some(p=>isDeepStrictEqual(p,pin)))throw Error('ADDITIONAL_MN_PIN_SCOPE');
 validPin(pin);
 if(budget.requests>=PRESEASON_LIMITS.sources||budget.bytes+pin.bodyBytes>PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=PRESEASON_LIMITS.runMs)throw Error('ADDITIONAL_MN_BUDGET');
 const url=new URL(pin.sourceUrl);await assertPublicHost(url);budget.requests++;
 const mime=isPdf(pin)?'application/pdf':'text/html';
 const response=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded additional Minnesota historical originals','accept':mime,'accept-encoding':'identity'},signal:AbortSignal.timeout(Math.max(1,Math.min(PRESEASON_LIMITS.timeoutMs,PRESEASON_LIMITS.runMs-(Date.now()-budget.started))))});
 const length=response.headers.get('content-length'),encoding=response.headers.get('content-encoding');
 if(response.status!==200||response.url!==pin.sourceUrl||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==mime||(encoding&&encoding!=='identity')||(length!==null&&Number(length)!==pin.bodyBytes)||!response.body){await response.body?.cancel();throw Error('ADDITIONAL_MN_HTTP_PIN');}
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;budget.bytes+=x.value.byteLength;if(size>pin.bodyBytes||budget.bytes>PRESEASON_LIMITS.maxBytes){await reader.cancel();throw Error('ADDITIONAL_MN_SIZE');}chunks.push(x.value);}}finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks);verifyAdditionalMnCapture(pin,raw);return {raw,observedAt:new Date().toISOString()};
}
type Summary={batch:string;targets:number;attempted:number;bytes:number;rawBodiesRetained:number;previouslyArchived:number;failed:number;newVotesInserted:number;servingEvidenceCreated:number};
type Event={schemaVersion:string;runId:string;day:string;batch:string;state:string;auth:string;summary?:Summary};
type Receipt={schemaVersion:string;ownerIssue:number;rosterSha256:string;proofBlob:string;sourceUrl:string;sourceKind:string;bodySha256:string;bodyBytes:number;referencedChoiceKeys:string[];batch:string;runId:string;observedAt:string;rawBodyRetained:boolean;reviewRequired:boolean;semanticCertification:boolean;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number};
function receiptMatches(v:Receipt,p:AdditionalMnPin,batch:string,runId:string){
 return v.schemaVersion==='2027-preseason-additional-mn-original-review-v1'&&v.ownerIssue===1697&&v.rosterSha256===ROSTER_SHA&&v.proofBlob===ADDITIONAL_MN_QUEUE_BLOB&&v.sourceUrl===p.sourceUrl&&v.sourceKind===p.kind&&v.bodySha256===p.bodySha256&&v.bodyBytes===p.bodyBytes&&isDeepStrictEqual(v.referencedChoiceKeys,p.choiceKeys)&&v.batch===batch&&v.runId===runId&&Number.isFinite(Date.parse(v.observedAt))&&v.rawBodyRetained===true&&v.reviewRequired===true&&v.semanticCertification===false&&v.servingEligible===false&&v.canonicalWriteAllowed===false&&v.modelWeight===0;
}
export async function assertAdditionalMnPredecessor(client:Pick<PoolClient,'query'>,batch:AdditionalMnBatch,approved:readonly AdditionalMnBatch[]){
 const index=ADDITIONAL_MN_BATCHES.indexOf(batch.id);
 if(index<0||approved.length!==6||!isDeepStrictEqual(approved[index],batch))throw Error('ADDITIONAL_MN_PREDECESSOR_SCOPE');
 // Exact immutable government-document-1 and final House baseline terminal pairs.
 // This checks source retention, not independent sign-off; operation-specific
 // independent terminal clearance remains a required external preflight.
 const prerequisite=(await client.query<{ok:boolean}>("SELECT count(*)=4 AND bool_and(encode(sha256(body),'hex')=sha256 AND convert_from(body,'UTF8')::jsonb->>'auth'='existing-protected-neon-role-switch') AS ok FROM evidence_content_blobs WHERE media_type=$1 AND sha256=ANY($2::text[])",[PRESEASON_EVENT_TYPE,['890ed4ed48b28000d66e1c44dfc4272a9932c5d43f0eca1cd465f332b22a4ec5','cc52353c3b0d4cb77396d0c1a4bb6504c7d5537294af5fd735a70455cdcb0e75','a1fda913e278a54460b29f87ec013e198822d4adc72fb32e9276b29b26c1c815','3e0c99b2ad8646180fdc265e7a9cae7fae4575e5461032427497e967921476b0']])).rows[0]?.ok;
 if(prerequisite!==true)throw Error('ADDITIONAL_MN_FIRST_TRANCHE_GATE');
 if(index===0)return;
 const prev=approved[index-1];validateGroup(prev);
 const events=(await client.query<{v:Event;ok:boolean}>("SELECT convert_from(body,'UTF8')::jsonb v,encode(sha256(body),'hex')=sha256 AS ok FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072 AND convert_from(body,'UTF8')::jsonb->>'batch'=$2 LIMIT 3",[PRESEASON_EVENT_TYPE,prev.id])).rows;
 const start=events.find(e=>e.v.state==='started'),terminal=events.find(e=>e.v.state==='completed'||e.v.state==='partial_failure');
 const s=terminal?.v.summary;
 if(events.length!==2||!start?.ok||!terminal?.ok||!s||start.v.auth!==AUTH||terminal.v.auth!==AUTH||start.v.schemaVersion!=='2027-preseason-archive-event-v1'||start.v.runId!==terminal.v.runId||start.v.day!==terminal.v.day||start.v.batch!==prev.id||terminal.v.batch!==prev.id||s.batch!==prev.id||s.targets!==prev.sources.length||s.previouslyArchived!==0||s.rawBodiesRetained<1||!int(s.attempted,s.rawBodiesRetained,prev.sources.length)||!int(s.bytes,1,prev.bodyBytes)||s.newVotesInserted!==0||!isDeepStrictEqual(terminal.v,governmentArchiveTerminalEvent(terminal.v.runId,terminal.v.day,s)))throw Error('ADDITIONAL_MN_PREDECESSOR_TERMINAL');
 const prior=(await client.query<{v:Receipt;ok:boolean;original_ok:boolean}>("WITH r AS (SELECT body,sha256,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072) SELECT r.v,encode(sha256(r.body),'hex')=r.sha256 AS ok,EXISTS(SELECT 1 FROM evidence_content_blobs b WHERE b.sha256=r.v->>'bodySha256' AND encode(sha256(b.body),'hex')=b.sha256 AND octet_length(b.body)::text=r.v->>'bodyBytes') AS original_ok FROM r WHERE r.v->>'batch'=$2 LIMIT 30",[ADDITIONAL_MN_RECEIPT_TYPE,prev.id])).rows;
 const pins=new Map(prev.sources.map(p=>[p.sourceUrl,p]));
 if(prior.length!==s.rawBodiesRetained||new Set(prior.map(p=>p.v.sourceUrl)).size!==prior.length||prior.some(p=>{const pin=pins.get(p.v.sourceUrl);return !pin||!p.ok||!p.original_ok||!receiptMatches(p.v,pin,prev.id,terminal.v.runId);}))throw Error('ADDITIONAL_MN_PREDECESSOR_RECEIPTS');
}
type Capture={pin:AdditionalMnPin;data:{raw:Buffer;observedAt:string}};
type Failure={sourceUrl:string;state:string};
export async function archiveAdditionalMnOriginalBatch(client:Pick<PoolClient,'query'>,batch:AdditionalMnBatch,approved:readonly AdditionalMnBatch[],day:string,runId:string,captured:Capture[],failures:Failure[],budget:PreseasonBudget){
 validateGroup(batch);
 if(approved.length!==6||!isDeepStrictEqual(approved[ADDITIONAL_MN_BATCHES.indexOf(batch.id)],batch)||day<'2026-12-06'||day>='2027-01-12'||!/^\d{1,20}:1$/.test(runId)||!captured.length||captured.length+failures.length!==batch.sources.length||!int(budget.requests,captured.length,batch.sources.length)||!int(budget.bytes,captured.reduce((n,c)=>n+c.data.raw.length,0),PRESEASON_LIMITS.maxBytes))throw Error('ADDITIONAL_MN_ARCHIVE_SCOPE');
 const pins=new Map(batch.sources.map(p=>[p.sourceUrl,p])),observed=[...captured.map(c=>c.pin.sourceUrl),...failures.map(f=>f.sourceUrl)];
 if(new Set(observed).size!==pins.size||observed.some(u=>!pins.has(u))||captured.some(c=>!isDeepStrictEqual(c.pin,pins.get(c.pin.sourceUrl))))throw Error('ADDITIONAL_MN_BATCH_MEMBERSHIP');
 for(const c of captured){verifyAdditionalMnCapture(c.pin,c.data.raw);if(!Number.isFinite(Date.parse(c.data.observedAt))||Math.abs(Date.now()-Date.parse(c.data.observedAt))>300000)throw Error('ADDITIONAL_MN_CLOCK');}
 await assertArchiveDailySlot(client,batch.id,day);
 await assertAdditionalMnPredecessor(client,batch,approved);
 // Fail closed on any already retained body, receipt or conflicting URL.
 // Partial failures need separately reviewed exact recovery, never blind retries.
 const prior=(await client.query<{bodies:number;receipts:number}>( "WITH r AS MATERIALIZED (SELECT convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=ANY($3::text[]) AND octet_length(body)<=131072) SELECT (SELECT count(*)::int FROM evidence_content_blobs WHERE sha256=ANY($1::text[])) bodies,(SELECT count(*)::int FROM r WHERE coalesce(v->>'sourceUrl',v->'receipt'->>'url')=ANY($2::text[])) receipts",[batch.sources.map(p=>p.bodySha256),[...pins.keys()],['application/vnd.votepredict.2027-preseason-state-original-review+json','application/vnd.votepredict.2027-preseason-house-original-review+json','application/vnd.votepredict.2027-preseason-source-review+json','application/vnd.votepredict.2027-preseason-historical-vote-document+json',SUPPLEMENTAL_RECEIPT_TYPE,ADDITIONAL_MN_RECEIPT_TYPE]])).rows[0];
 if(!prior||prior.bodies!==0||prior.receipts!==0)throw Error('ADDITIONAL_MN_PREVIOUSLY_RETAINED');
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:batch.id,state:'started',auth:AUTH})),PRESEASON_EVENT_TYPE,true);
 const rows:Array<{sourceUrl:string;state:string;bodySha256?:string;bodyBytes?:number;receiptSha256?:string}>=[];
 for(const c of captured){
  const p=c.pin;
  await storeBlob(client,c.data.raw,isPdf(p)?'application/pdf':'application/octet-stream',isPdf(p));
  const receipt:Receipt={schemaVersion:'2027-preseason-additional-mn-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,proofBlob:ADDITIONAL_MN_QUEUE_BLOB,sourceUrl:p.sourceUrl,sourceKind:p.kind,bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,referencedChoiceKeys:p.choiceKeys,batch:batch.id,runId,observedAt:c.data.observedAt,rawBodyRetained:true,reviewRequired:true,semanticCertification:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  const receiptSha256=await storeBlob(client,Buffer.from(JSON.stringify(receipt)),ADDITIONAL_MN_RECEIPT_TYPE,true);
  rows.push({sourceUrl:p.sourceUrl,state:'archived_review_required',bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,receiptSha256});
 }
 rows.push(...failures);
 const summary:Summary={batch:batch.id,targets:batch.sources.length,attempted:budget.requests,bytes:budget.bytes,rawBodiesRetained:captured.length,previouslyArchived:0,failed:failures.length,newVotesInserted:0,servingEvidenceCreated:0};
 await storeBlob(client,Buffer.from(JSON.stringify(governmentArchiveTerminalEvent(runId,day,summary))),PRESEASON_EVENT_TYPE,true);
 return {rows,summary};
}

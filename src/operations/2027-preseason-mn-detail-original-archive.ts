import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {PoolClient} from 'pg';
import {assertPublicHost} from '@/evidence/public-http';
import {PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,MN_DETAIL_SOURCE_LIMIT,isMnDetailArchiveBatch,assertArchiveDailySlot,governmentArchiveTerminalEvent,type PreseasonBudget} from './2027-preseason-evidence-archive';
import {ARCHIVE_MARKER} from './2027-preseason-existing-neon-archive';
import {STATE_ORIGINAL_RECEIPT_TYPE,verifyStateOriginalCapture,type StateOriginalPin,type StateOriginalBatch} from './2027-preseason-state-original-archive';
import {storeBlob} from './2027-daily-collection';

// A finite owner-approved re-packetization, not a general increase in source limits.
// The byte, fingerprint, role, clock, cutoff, and daily-start guards remain unchanged.
export const MN_DETAIL_PLAN_BLOB='eaa3ac5b45d9c32d2d2fa26979bb6f5841ab05fa';
export const MN_DETAIL_MARKER='VOTEPREDICT_PRESEASON_MN_DETAIL_ORIGINAL_V1';
export const MN_DETAIL_BATCHES=Array.from({length:9},(_,i)=>'mn-detail-original-'+(i+1));
export const MN_DETAIL_CAPTURE_MS=180000;
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const EXPECTED=[[75,9011673,517,69],[75,7445694,201,39],[75,6850846,150,0],[75,6907606,106,43],[75,6604319,75,0],[75,6578629,75,0],[75,6854455,70,56],[75,6814236,0,185],[54,4743874,0,64]] as const;
const key=(x:unknown):x is string=>typeof x==='string'&&/^(15393|15496|15524):\d+:[HS]F\d+:\d{4}-\d{2}-\d{2}:(?:\d+|no-journal):\d+$/.test(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
type DetailEntry={detailPinIndex:number;source:StateOriginalPin;frozenBatch:string;manifestLinkedKeys:string[];sharedBodyReviewKeys:string[];knownGamblingKeys:string[];linkedJournalSourceIndices:number[]};
export type MnDetailBatch={id:string;entries:DetailEntry[];bodyBytes:number;manifestKeys:number;sharedKeys:number};
function validPin(p:StateOriginalPin): asserts p is StateOriginalPin & {target:Extract<StateOriginalPin['target'],{kind:'mn'}>}{
 if(!p||p.target.kind!=='mn'||!/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=\d+&BillNumber=[HS]F\d+$/.test(p.target.sourceUrl)||!(/^[a-f0-9]{64}$/.test(p.bodySha256))||!integer(p.bodyBytes,300,PRESEASON_LIMITS.maxPageBytes)||!p.target.members.length||p.target.members.some(m=>!['15393','15496','15524'].includes(m)))throw Error('MN_DETAIL_PIN');
}
function validateBatch(b:MnDetailBatch){
 const i=MN_DETAIL_BATCHES.indexOf(b.id);
 if(i<0)throw Error('MN_DETAIL_BATCH');
 const [n,bytes,manifest,shared]=EXPECTED[i];
 if(b.entries.length!==n||n>MN_DETAIL_SOURCE_LIMIT||b.bodyBytes!==bytes||b.bodyBytes>PRESEASON_LIMITS.maxBytes||b.manifestKeys!==manifest||b.sharedKeys!==shared||b.entries.reduce((s,e)=>s+e.source.bodyBytes,0)!==bytes||b.entries.reduce((s,e)=>s+e.manifestLinkedKeys.length,0)!==manifest||b.entries.reduce((s,e)=>s+e.sharedBodyReviewKeys.length,0)!==shared||new Set(b.entries.map(e=>e.source.target.sourceUrl)).size!==n||new Set(b.entries.map(e=>e.source.bodySha256)).size!==n)throw Error('MN_DETAIL_BATCH_SCOPE');
 for(const e of b.entries)validPin(e.source);
}
export function parseMnDetailPlan(raw:string,frozen:readonly StateOriginalBatch[]):MnDetailBatch[]{
 if(createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex')!==MN_DETAIL_PLAN_BLOB)throw Error('MN_DETAIL_PLAN_PIN');
 const q=JSON.parse(raw) as {schemaVersion:unknown;ownerIssue:number;summary:{frozenDetailPins:number;missingPositiveKeys:number;manifestLinkedKeys:number;sharedBodyReviewKeys:number;proposedBatches:number;bytes:number};batches:Array<{sources:DetailEntry[]}>;activationAllowed:boolean;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number};
 if(q.schemaVersion!==1||q.ownerIssue!==1697||q.activationAllowed!==false||q.servingEligible!==false||q.canonicalWriteAllowed!==false||q.modelWeight!==0||q.batches.length!==23||q.summary.frozenDetailPins!==654||q.summary.missingPositiveKeys!==1650||q.summary.manifestLinkedKeys!==1194||q.summary.sharedBodyReviewKeys!==456||q.summary.proposedBatches!==23||q.summary.bytes!==61811332)throw Error('MN_DETAIL_PLAN_SCOPE');
 const inventory=new Map(frozen.flatMap(b=>b.sources.map(p=>[p.target.sourceUrl,{id:b.id,p}] as const)));
 if(frozen.length!==35||inventory.size!==1002)throw Error('MN_DETAIL_FROZEN_SCOPE');
 const entries=q.batches.flatMap(b=>b.sources);
 const urls=new Set<string>(),hashes=new Set<string>(),keys=new Set<string>();
 for(const e of entries){
  const p=e.source;validPin(p);
  const match=inventory.get(p.target.sourceUrl);
  if(!match||match.id!==e.frozenBatch||!isDeepStrictEqual(match.p,p)||urls.has(p.target.sourceUrl)||hashes.has(p.bodySha256))throw Error('MN_DETAIL_FROZEN_PIN');
  urls.add(p.target.sourceUrl);hashes.add(p.bodySha256);
  for(const k of [...e.manifestLinkedKeys,...e.sharedBodyReviewKeys]){
   if(!key(k)||keys.has(k)||!p.target.members.includes(k.split(':')[0]))throw Error('MN_DETAIL_KEY_SCOPE');
   keys.add(k);
  }
  if(e.knownGamblingKeys.some(k=>!e.manifestLinkedKeys.includes(k)&&!e.sharedBodyReviewKeys.includes(k)))throw Error('MN_DETAIL_GAMBLING_SCOPE');
 }
 if(entries.length!==654||urls.size!==654||hashes.size!==654||keys.size!==1650)throw Error('MN_DETAIL_COUNTS');
 const out=MN_DETAIL_BATCHES.map((id,i)=>{
  const batch=entries.slice(i*MN_DETAIL_SOURCE_LIMIT,(i+1)*MN_DETAIL_SOURCE_LIMIT);
  const b={id,entries:batch,bodyBytes:batch.reduce((n,e)=>n+e.source.bodyBytes,0),manifestKeys:batch.reduce((n,e)=>n+e.manifestLinkedKeys.length,0),sharedKeys:batch.reduce((n,e)=>n+e.sharedBodyReviewKeys.length,0)};
  validateBatch(b);return b;
 });
 if(out.reduce((n,b)=>n+b.bodyBytes,0)!==61811332)throw Error('MN_DETAIL_BYTES');
 return out;
}
export function selectMnDetailBatch(eventName:string|undefined,event:Record<string,unknown>){
 const message=(event.head_commit as {message?:unknown}|undefined)?.message;
 const lines=typeof message==='string'?message.split(/\r?\n/):[];
 const selectors=lines.filter(s=>s.startsWith('VOTEPREDICT_PRESEASON_BATCH='));
 const markers=lines.filter(s=>s===MN_DETAIL_MARKER);
 const input=eventName==='workflow_dispatch'?(event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch:selectors[0]?.slice('VOTEPREDICT_PRESEASON_BATCH='.length);
 if(!(typeof input==='string'&&input.startsWith('mn-detail-original-'))&&!markers.length)return null;
 if(eventName!=='push'||typeof input!=='string'||!isMnDetailArchiveBatch(input)||selectors.length!==1||markers.length!==1||lines.filter(l=>l===ARCHIVE_MARKER).length!==1||lines.some(l=>/^VOTEPREDICT_PRESEASON_HOUSE\d+_EXACT_RETRY_V1$/.test(l)||['VOTEPREDICT_GAMBLING_FINANCE_READONLY_V1','VOTEPREDICT_OLSON_GAMBLING_CLOSEOUT_20261213','VOTEPREDICT_PRESEASON_SUPPLEMENTAL_ORIGINAL_V1','VOTEPREDICT_PRESEASON_ADDITIONAL_MN_ORIGINAL_V1'].includes(l)))throw Error('MN_DETAIL_APPROVAL');
 return input;
}
export async function captureMnDetailOriginal(entry:DetailEntry,batch:MnDetailBatch,budget:PreseasonBudget,fetcher:typeof fetch=fetch,hostCheck:typeof assertPublicHost=assertPublicHost){
 if(!batch.entries.some(e=>isDeepStrictEqual(e,entry)))throw Error('MN_DETAIL_CAPTURE_SCOPE');
 const p=entry.source;validPin(p);
 if(budget.requests>=MN_DETAIL_SOURCE_LIMIT||budget.bytes+p.bodyBytes>PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=MN_DETAIL_CAPTURE_MS)throw Error('MN_DETAIL_BUDGET');
 const url=new URL(p.target.sourceUrl);await hostCheck(url);budget.requests++;
 const response=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded public historical state-legislature research',accept:'text/html'},signal:AbortSignal.timeout(Math.max(1,Math.min(PRESEASON_LIMITS.timeoutMs,MN_DETAIL_CAPTURE_MS-(Date.now()-budget.started))))});
 // Match the existing state-discovery GET representation; a compressed wire length
 // is not the decoded body length. The decoded bytes must still match the exact pin.
 const length=response.headers.get('content-length');
 if(response.status!==200||response.url!==p.target.sourceUrl||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='text/html'||(length!==null&&(!Number.isFinite(Number(length))||Number(length)>PRESEASON_LIMITS.maxPageBytes))||!response.body){await response.body?.cancel();throw Error('MN_DETAIL_HTTP_PIN');}
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;budget.bytes+=x.value.byteLength;if(size>p.bodyBytes||budget.bytes>PRESEASON_LIMITS.maxBytes){await reader.cancel();throw Error('MN_DETAIL_SIZE');}chunks.push(x.value);}}finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks);verifyStateOriginalCapture(p,raw);return {raw,observedAt:new Date().toISOString()};
}
type Capture={entry:DetailEntry;data:{raw:Buffer;observedAt:string}};
type Failure={sourceUrl:string;state:string};
const receiptTypes=[STATE_ORIGINAL_RECEIPT_TYPE,'application/vnd.votepredict.2027-preseason-house-original-review+json','application/vnd.votepredict.2027-preseason-source-review+json','application/vnd.votepredict.2027-preseason-historical-vote-document+json','application/vnd.votepredict.2027-preseason-supplemental-original-review+json','application/vnd.votepredict.2027-preseason-additional-mn-original-review+json'];
// Recheck absence under the existing restricted write transaction lock.
// An external primary read-only preflight is required before activation.
export async function assertMnDetailUnretained(client:Pick<PoolClient,'query'>,batch:MnDetailBatch){
 validateBatch(batch);
 const prior=(await client.query<{bodies:number;receipts:number}>("WITH r AS MATERIALIZED (SELECT convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=ANY($3::text[]) AND octet_length(body)<=131072) SELECT (SELECT count(*)::int FROM evidence_content_blobs WHERE sha256=ANY($1::text[])) bodies,(SELECT count(*)::int FROM r WHERE coalesce(v->>'sourceUrl',v->'receipt'->>'url')=ANY($2::text[])) receipts",[batch.entries.map(e=>e.source.bodySha256),batch.entries.map(e=>e.source.target.sourceUrl),receiptTypes])).rows[0];
 if(!prior||prior.bodies!==0||prior.receipts!==0)throw Error('MN_DETAIL_PREVIOUSLY_RETAINED');
}
export async function archiveMnDetailBatch(client:Pick<PoolClient,'query'>,batch:MnDetailBatch,approved:readonly MnDetailBatch[],day:string,runId:string,captured:Capture[],failures:Failure[],budget:PreseasonBudget){
 validateBatch(batch);
 if(approved.length!==9||!isDeepStrictEqual(approved[MN_DETAIL_BATCHES.indexOf(batch.id)],batch)||day<'2026-12-06'||day>='2027-01-12'||!/^\d{1,20}:1$/.test(runId)||!captured.length||captured.length+failures.length!==batch.entries.length||!integer(budget.requests,captured.length,batch.entries.length)||!integer(budget.bytes,captured.reduce((n,c)=>n+c.data.raw.length,0),PRESEASON_LIMITS.maxBytes))throw Error('MN_DETAIL_ARCHIVE_SCOPE');
 const expected=new Map(batch.entries.map(e=>[e.source.target.sourceUrl,e]));
 const observed=[...captured.map(c=>c.entry.source.target.sourceUrl),...failures.map(f=>f.sourceUrl)];
 if(new Set(observed).size!==expected.size||observed.some(u=>!expected.has(u))||captured.some(c=>!isDeepStrictEqual(expected.get(c.entry.source.target.sourceUrl),c.entry)))throw Error('MN_DETAIL_MEMBERSHIP');
 for(const c of captured){verifyStateOriginalCapture(c.entry.source,c.data.raw);if(!Number.isFinite(Date.parse(c.data.observedAt))||Math.abs(Date.now()-Date.parse(c.data.observedAt))>300000)throw Error('MN_DETAIL_CLOCK');}
 await assertArchiveDailySlot(client,batch.id,day);
 const prereq=(await client.query<{ok:boolean}>("SELECT count(*)=4 AND bool_and(encode(sha256(body),'hex')=sha256 AND convert_from(body,'UTF8')::jsonb->>'auth'='existing-protected-neon-role-switch') AS ok FROM evidence_content_blobs WHERE media_type=$1 AND sha256=ANY($2::text[])",[PRESEASON_EVENT_TYPE,['890ed4ed48b28000d66e1c44dfc4272a9932c5d43f0eca1cd465f332b22a4ec5','cc52353c3b0d4cb77396d0c1a4bb6504c7d5537294af5fd735a70455cdcb0e75','a1fda913e278a54460b29f87ec013e198822d4adc72fb32e9276b29b26c1c815','3e0c99b2ad8646180fdc265e7a9cae7fae4575e5461032427497e967921476b0']])).rows[0]?.ok;
 if(prereq!==true)throw Error('MN_DETAIL_PREDECESSOR');
 await assertMnDetailUnretained(client,batch);
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:batch.id,state:'started',auth:'existing-protected-neon-role-switch'})),PRESEASON_EVENT_TYPE,true);
 const rows:Array<{sourceUrl:string;state:string;bodySha256?:string;bodyBytes?:number;receiptSha256?:string}>=[];
 for(const c of captured){
  const p=c.entry.source;
  await storeBlob(client,c.data.raw,'application/octet-stream',false);
  // Keep the existing state-original receipt schema for compatibility with prior readers.
  // This receipt attests retention, not semantic certification or admission.
  const receipt={schemaVersion:'2027-state-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,sourceUrl:p.target.sourceUrl,sourceKind:'minnesota_house_vote_detail_html',target:p.target,batch:batch.id,runId,observedAt:c.data.observedAt,bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,discoveryRunId:p.sourceRunId,locatedNamedChoiceCandidates:p.candidates,unresolvedChoicesOrRolls:p.held,rawBodyRetained:true,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  const receiptSha256=await storeBlob(client,Buffer.from(JSON.stringify(receipt)),STATE_ORIGINAL_RECEIPT_TYPE,true);
  rows.push({sourceUrl:p.target.sourceUrl,state:'archived_review_required',bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,receiptSha256});
 }
 rows.push(...failures);
 const summary={batch:batch.id,targets:batch.entries.length,attempted:budget.requests,bytes:budget.bytes,rawBodiesRetained:captured.length,previouslyArchived:0,failed:failures.length,newVotesInserted:0,servingEvidenceCreated:0};
 await storeBlob(client,Buffer.from(JSON.stringify(governmentArchiveTerminalEvent(runId,day,summary))),PRESEASON_EVENT_TYPE,true);
 return {rows,summary};
}

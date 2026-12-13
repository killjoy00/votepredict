import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {PoolClient} from 'pg';
import {PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,governmentArchiveTerminalEvent,assertArchiveDailySlot,type PreseasonBudget} from './2027-preseason-evidence-archive';
import {fetchStateDiscoveryBody,type StateDiscoveryTarget} from './2027-preseason-state-vote-discovery';
import {storeBlob} from './2027-daily-collection';

export const STATE_ORIGINAL_RECEIPT_TYPE='application/vnd.votepredict.2027-preseason-state-original-review+json';
export const OLSON_GAMBLING_CLOSEOUT_BATCH='state-original-olson-gambling-closeout';
export const OLSON_GAMBLING_CLOSEOUT_MARKER='VOTEPREDICT_OLSON_GAMBLING_CLOSEOUT_20261213';
export const STATE_ORIGINAL_END='2027-01-12'; // original exclusive Chicago cutoff restored
export const STATE_ORIGINAL_BATCHES=Array.from({length:35},(_,i)=>'state-original-'+(i+1));
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const sha=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
export const isStateOriginalBatch=(x:unknown):x is string=>typeof x==='string'&&(STATE_ORIGINAL_BATCHES.includes(x)||x===OLSON_GAMBLING_CLOSEOUT_BATCH);
export type StateOriginalPin={target:StateDiscoveryTarget;bodySha256:string;bodyBytes:number;candidates:number;held:number;priority:'named'|'hold'|'no_named_choice';sourceRunId:string};
export type StateOriginalBatch={id:string;sources:StateOriginalPin[];bodyBytes:number;candidates:number;held:number};
// A finite priority subset of the immutable 35-batch plan, not new discovery.
// Keep the original inventory unchanged: future broad batches must not reacquire these pins.
const OLSON_GAMBLING_PINS:StateOriginalPin[]=[
 {
  "target": {
   "kind": "mi",
   "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2011-HJ-09-07-066.pdf",
   "year": 2011,
   "number": 66,
   "date": "2011-09-07",
   "printedFirstPage": 2121
  },
  "bodySha256": "1e71ec3632850d1606b10e694629903b4d9cbfea55137433cc39e63daeeb6541",
  "bodyBytes": 62448,
  "candidates": 6,
  "held": 0,
  "priority": "named",
  "sourceRunId": "47573315938"
 },
 {
  "target": {
   "kind": "mi",
   "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-05-30-054.pdf",
   "year": 2012,
   "number": 54,
   "date": "2012-05-30",
   "printedFirstPage": 1007
  },
  "bodySha256": "75e9b3d3f1e3a649af92a094b54211d8c37ef804473e9e71295e058bc3aaa28f",
  "bodyBytes": 694971,
  "candidates": 18,
  "held": 0,
  "priority": "named",
  "sourceRunId": "47573315938"
 },
 {
  "target": {
   "kind": "mi",
   "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-11-08-073.pdf",
   "year": 2012,
   "number": 73,
   "date": "2012-11-08",
   "printedFirstPage": 2247
  },
  "bodySha256": "b4bf946046da2ce3361dbf46bb4e44d18b541bb98562d994253dded1df0c3796",
  "bodyBytes": 86962,
  "candidates": 2,
  "held": 0,
  "priority": "named",
  "sourceRunId": "47573315938"
 }
];
function assertOlsonGamblingScope(batch:StateOriginalBatch){
 if(batch.id!==OLSON_GAMBLING_CLOSEOUT_BATCH||!isDeepStrictEqual(batch.sources,OLSON_GAMBLING_PINS)||batch.bodyBytes!==844381||batch.candidates!==26||batch.held!==0)throw Error('STATE_ORIGINAL_OLSON_GAMBLING_SCOPE');
}
export function buildOlsonGamblingCloseoutBatch(batches:readonly StateOriginalBatch[]):StateOriginalBatch{
 const inventory=batches.flatMap(b=>b.sources);
 const sources=OLSON_GAMBLING_PINS.map(p=>{
  const matches=inventory.filter(x=>x.target.sourceUrl===p.target.sourceUrl);
  if(matches.length!==1||!isDeepStrictEqual(matches[0],p))throw Error('STATE_ORIGINAL_OLSON_GAMBLING_PIN');
  return matches[0];
 });
 const batch={id:OLSON_GAMBLING_CLOSEOUT_BATCH,sources,bodyBytes:844381,candidates:26,held:0};
 assertOlsonGamblingScope(batch);
 return batch;
}
type Proof={ownerIssue:number;workflowRunId:string;rawBodiesRetained:number;newVotesInserted:number;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number;shards:Array<{records:Array<{target:StateDiscoveryTarget;bodySha256:string;bodyBytes:number;namedChoiceCandidates:number;holds?:unknown[];locatorHolds?:unknown[];rawBodyRetained:boolean;admittedChoices:number}>;holds:Array<{target:StateDiscoveryTarget;state:string}>}>};
export function parseStateOriginalPlan(raw:string,index:readonly StateDiscoveryTarget[],proofs:readonly string[]){
 const plan=JSON.parse(raw) as {schemaVersion:string;ownerIssue:number;rosterSha256:string;activationAllowed:boolean;rawBodiesRetained:number;newVotesInserted:number;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number;batches:StateOriginalBatch[];sourceHolds:Array<{target:StateDiscoveryTarget;state:string}>};
 if(plan.schemaVersion!=='2027-state-original-acquisition-plan-v1'||plan.ownerIssue!==1697||plan.rosterSha256!==ROSTER_SHA||plan.activationAllowed!==false||plan.rawBodiesRetained!==0||plan.newVotesInserted!==0||plan.servingEligible!==false||plan.canonicalWriteAllowed!==false||plan.modelWeight!==0||plan.batches.length!==35||plan.sourceHolds.length!==11||index.length!==1013||proofs.length!==6)throw Error('STATE_ORIGINAL_PLAN_SCOPE');
 const indexed=new Map(index.map(t=>[t.sourceUrl,t])),actual=new Map<string,StateOriginalPin>();const sourceHolds=new Map<string,string>();
 for(const rawProof of proofs){
  const p=JSON.parse(rawProof) as Proof;
  if(p.ownerIssue!==1697||p.rawBodiesRetained!==0||p.newVotesInserted!==0||p.servingEligible!==false||p.canonicalWriteAllowed!==false||p.modelWeight!==0||!/^\d{1,20}$/.test(p.workflowRunId))throw Error('STATE_ORIGINAL_PROOF_SCOPE');
  for(const s of p.shards){
   for(const r of s.records){
    if(actual.has(r.target.sourceUrl)||!isDeepStrictEqual(indexed.get(r.target.sourceUrl),r.target)||!sha(r.bodySha256)||!integer(r.bodyBytes,300,PRESEASON_LIMITS.maxPageBytes)||!integer(r.namedChoiceCandidates,0,3000)||r.rawBodyRetained!==false||r.admittedChoices!==0)throw Error('STATE_ORIGINAL_PROOF_SOURCE');
    const held=(r.holds?.length??0)+(r.locatorHolds?.length??0);
    actual.set(r.target.sourceUrl,{target:r.target,bodySha256:r.bodySha256,bodyBytes:r.bodyBytes,candidates:r.namedChoiceCandidates,held,priority:r.namedChoiceCandidates?'named':held?'hold':'no_named_choice',sourceRunId:p.workflowRunId});
   }
   for(const h of s.holds){
    if(!isDeepStrictEqual(indexed.get(h.target.sourceUrl),h.target))throw Error('STATE_ORIGINAL_HOLD_SCOPE');
    sourceHolds.set(h.target.sourceUrl,h.state);
   }
  }
 }
 if(actual.size!==1002||indexed.size!==1013)throw Error('STATE_ORIGINAL_PROOF_COUNT');
 const seen=new Set<string>();let rank=0,candidates=0,held=0;
 const ranks={named:0,hold:1,no_named_choice:2};
 for(const [i,b] of plan.batches.entries()){
  if(b.id!==STATE_ORIGINAL_BATCHES[i]||!integer(b.sources.length,1,PRESEASON_LIMITS.sources)||b.bodyBytes!==b.sources.reduce((n,s)=>n+s.bodyBytes,0)||b.bodyBytes>PRESEASON_LIMITS.maxBytes||b.candidates!==b.sources.reduce((n,s)=>n+s.candidates,0)||b.held!==b.sources.reduce((n,s)=>n+s.held,0))throw Error('STATE_ORIGINAL_BATCH_SCOPE');
  for(const pin of b.sources){
   if(seen.has(pin.target.sourceUrl)||!isDeepStrictEqual(actual.get(pin.target.sourceUrl),pin)||ranks[pin.priority]<rank)throw Error('STATE_ORIGINAL_PIN_SCOPE');
   seen.add(pin.target.sourceUrl);rank=ranks[pin.priority];candidates+=pin.candidates;held+=pin.held;
  }
 }
 for(const h of plan.sourceHolds){
  if(seen.has(h.target.sourceUrl)||!isDeepStrictEqual(indexed.get(h.target.sourceUrl),h.target)||sourceHolds.get(h.target.sourceUrl)!==h.state||h.target.kind!=='mi')throw Error('STATE_ORIGINAL_HOLD_SCOPE');
  seen.add(h.target.sourceUrl);
 }
 if(seen.size!==1013||candidates!==3654||held!==160)throw Error('STATE_ORIGINAL_INVENTORY_SCOPE');
 return plan.batches;
}
// Exactly one explicitly reviewed selector, through the existing main
// archive marker or manual dispatch. The outer exact-main/CI gate is unchanged.
export function selectStateOriginalBatch(eventName:string|undefined,event:Record<string,unknown>):string|null{
 let input:unknown;
 if(eventName==='workflow_dispatch'){
  input=(event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch;
  if(typeof input==='string'&&input.startsWith('state-original-')&&(event.inputs as {archive?:unknown}).archive?.toString()!=='true')throw Error('STATE_ORIGINAL_APPROVAL');
 }else if(eventName==='push'){
  const msg=(event.head_commit as {message?:string}|undefined)?.message??'';
  const markers=msg.split(/\r?\n/).filter(l=>l.startsWith('VOTEPREDICT_PRESEASON_BATCH='));
  if(markers.length>1)throw Error('STATE_ORIGINAL_AMBIGUOUS');
  input=markers[0]?.slice('VOTEPREDICT_PRESEASON_BATCH='.length);
  if(typeof input==='string'&&input.startsWith('state-original-')&&!msg.includes('VOTEPREDICT_PRESEASON_ORIGINAL_ARCHIVE_20261126'))throw Error('STATE_ORIGINAL_APPROVAL');
 }
 if(typeof input!=='string'||!input.startsWith('state-original-'))return null;
 if(!isStateOriginalBatch(input))throw Error('STATE_ORIGINAL_APPROVAL');
 if(input===OLSON_GAMBLING_CLOSEOUT_BATCH){
  const message=(event.head_commit as {message?:string}|undefined)?.message??'';
  if(eventName!=='push'||message.split(/\r?\n/).filter(l=>l===OLSON_GAMBLING_CLOSEOUT_MARKER).length!==1)throw Error('STATE_ORIGINAL_OLSON_GAMBLING_APPROVAL');
 }
 return input;
}
export function verifyStateOriginalCapture(pin:StateOriginalPin,raw:Buffer){
 if(raw.length!==pin.bodyBytes||raw.length<300||raw.length>PRESEASON_LIMITS.maxPageBytes||digest(raw)!==pin.bodySha256||(pin.target.kind==='mi'&&raw.subarray(0,5).toString('ascii')!=='%PDF-'))throw Error('STATE_ORIGINAL_FINGERPRINT');
 return {bodySha256:pin.bodySha256,bodyBytes:pin.bodyBytes};
}
export async function captureStateOriginal(pin:StateOriginalPin,batch:StateOriginalBatch,budget:PreseasonBudget){
 if(batch.id===OLSON_GAMBLING_CLOSEOUT_BATCH)assertOlsonGamblingScope(batch);
 if(!batch.sources.some(x=>isDeepStrictEqual(x,pin)))throw Error('STATE_ORIGINAL_PIN_SCOPE');
 const captured=await fetchStateDiscoveryBody(pin.target,budget,batch.sources.map(x=>x.target));
 verifyStateOriginalCapture(pin,captured.body);
 return {raw:captured.body,observedAt:new Date().toISOString()};
}
type Capture={pin:StateOriginalPin;data:{raw:Buffer;observedAt:string}};
type Failure={sourceUrl:string;state:string};
export async function archiveStateOriginalBatch(client:Pick<PoolClient,'query'>,batch:StateOriginalBatch,day:string,runId:string,captured:Capture[],failures:Failure[],budget:PreseasonBudget){
 if(!isStateOriginalBatch(batch.id)||day<'2026-12-06'||day>=STATE_ORIGINAL_END||!/^\d{1,20}:1$/.test(runId)||!integer(batch.sources.length,1,PRESEASON_LIMITS.sources)||batch.bodyBytes!==batch.sources.reduce((n,s)=>n+s.bodyBytes,0)||batch.bodyBytes>PRESEASON_LIMITS.maxBytes||captured.length+failures.length!==batch.sources.length||budget.requests>PRESEASON_LIMITS.sources||budget.bytes>PRESEASON_LIMITS.maxBytes)throw Error('STATE_ORIGINAL_ARCHIVE_SCOPE');
 if(batch.id===OLSON_GAMBLING_CLOSEOUT_BATCH){
  assertOlsonGamblingScope(batch);
  if(captured.length!==3||failures.length!==0||budget.requests!==3||budget.bytes!==844381)throw Error('STATE_ORIGINAL_OLSON_GAMBLING_INCOMPLETE');
 }
 const expected=new Map(batch.sources.map(s=>[s.target.sourceUrl,s]));
 const observed=[...captured.map(c=>c.pin.target.sourceUrl),...failures.map(f=>f.sourceUrl)];
 if(expected.size!==batch.sources.length||new Set(observed).size!==batch.sources.length||observed.some(url=>!expected.has(url))||captured.some(c=>!isDeepStrictEqual(expected.get(c.pin.target.sourceUrl),c.pin)))throw Error('STATE_ORIGINAL_BATCH_MEMBERSHIP');
 // Validate all captures before the first write.
 for(const c of captured){
  verifyStateOriginalCapture(c.pin,c.data.raw);
  if(!Number.isFinite(Date.parse(c.data.observedAt))||Math.abs(Date.now()-Date.parse(c.data.observedAt))>300000)throw Error('STATE_ORIGINAL_CLOCK');
 }
 await assertArchiveDailySlot(client,batch.id,day);
 const first=(await client.query<{ok:boolean}>(String.raw`
 WITH events AS MATERIALIZED (SELECT sha256,body,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072)
 SELECT EXISTS(SELECT 1 FROM events e WHERE encode(sha256(e.body),'hex')=e.sha256 AND e.v->>'batch'='government-document-1' AND e.v->>'auth'='existing-protected-neon-role-switch' AND e.v->>'state'='completed'
 AND e.v->'summary'->>'failed'='0' AND e.v->'summary'->>'targets'='18'
 AND (e.v->'summary'->>'rawBodiesRetained')::int+(e.v->'summary'->>'previouslyArchived')::int=18
 AND EXISTS(SELECT 1 FROM events s WHERE s.v->>'state'='started' AND s.v->>'runId'=e.v->>'runId' AND s.v->>'batch'=e.v->>'batch' AND s.v->>'day'=e.v->>'day' AND s.v->>'auth'='existing-protected-neon-role-switch' AND encode(sha256(s.body),'hex')=s.sha256)) AS ok`,[PRESEASON_EVENT_TYPE])).rows[0]?.ok;
 if(first!==true)throw Error('STATE_ORIGINAL_FIRST_TRANCHE_GATE');
 if(batch.id===OLSON_GAMBLING_CLOSEOUT_BATCH){
  // Inside the existing restricted transaction/advisory lock: exact independently
  // reconciled predecessor; no duplicate bodies or receipts in any historical lane.
  const predecessor=(await client.query<{count:number}>("SELECT count(*)::int AS count FROM evidence_content_blobs WHERE sha256=ANY($1::text[]) AND media_type=$2 AND encode(sha256(body),'hex')=sha256",[['70c30eeaf0de42ef0173f3eb3d8a56cab5c1131576f35fbc296adb0368bfd6fc','7220c0b665511c9f11ab92e9c170cb201d3e3c5cd1a293b11e90b02600c7dfbb'],PRESEASON_EVENT_TYPE])).rows[0];
  if(predecessor?.count!==2)throw Error('STATE_ORIGINAL_OLSON_GAMBLING_PREDECESSOR');
  const prior=(await client.query<{bodies:number;receipts:number}>(String.raw`
   WITH r AS MATERIALIZED (SELECT convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=ANY($3::text[]) AND octet_length(body)<=131072)
   SELECT (SELECT count(*)::int FROM evidence_content_blobs WHERE sha256=ANY($1::text[])) bodies,
   (SELECT count(*)::int FROM r WHERE coalesce(v->>'sourceUrl',v->'receipt'->>'url')=ANY($2::text[])) receipts`,
   [batch.sources.map(p=>p.bodySha256),[...expected.keys()],[
    STATE_ORIGINAL_RECEIPT_TYPE,'application/vnd.votepredict.2027-preseason-source-review+json','application/vnd.votepredict.2027-preseason-house-original-review+json','application/vnd.votepredict.2027-preseason-historical-vote-document+json','application/vnd.votepredict.2027-preseason-supplemental-original-review+json','application/vnd.votepredict.2027-preseason-additional-mn-original-review+json']])).rows[0];
  if(!prior||prior.bodies!==0||prior.receipts!==0)throw Error('STATE_ORIGINAL_OLSON_GAMBLING_PRIOR');
 }
 // Query only this finite batch, not the whole growing history. A previous
 // receipt counts only if its exact original and linked terminal event match.
 const previous=(await client.query<{source_url:string;value:unknown;ok:boolean;original_ok:boolean;terminal_ok:boolean}>(String.raw`
 WITH receipts AS (SELECT sha256,body,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072),
 events AS (SELECT sha256,body,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=$3 AND octet_length(body)<=131072)
 SELECT r.v->>'sourceUrl' AS source_url,r.v AS value,encode(sha256(r.body),'hex')=r.sha256 AS ok,
 EXISTS(SELECT 1 FROM evidence_content_blobs b WHERE b.sha256=r.v->>'bodySha256' AND encode(sha256(b.body),'hex')=b.sha256 AND octet_length(b.body)::text=r.v->>'bodyBytes') AS original_ok,
 EXISTS(SELECT 1 FROM events e WHERE e.v->>'runId'=r.v->>'runId' AND e.v->>'batch'=r.v->>'batch' AND e.v->>'state' IN ('completed','partial_failure') AND e.v->>'auth'='existing-protected-neon-role-switch' AND e.v->'summary'->>'newVotesInserted'='0' AND e.v->'summary'->>'servingEvidenceCreated'='0' AND encode(sha256(e.body),'hex')=e.sha256 AND EXISTS(SELECT 1 FROM events s WHERE s.v->>'state'='started' AND s.v->>'runId'=e.v->>'runId' AND s.v->>'batch'=e.v->>'batch' AND s.v->>'day'=e.v->>'day' AND s.v->>'auth'='existing-protected-neon-role-switch' AND encode(sha256(s.body),'hex')=s.sha256)) AS terminal_ok
 FROM receipts r WHERE r.v->>'sourceUrl'=ANY($2::text[]) LIMIT 30`,[STATE_ORIGINAL_RECEIPT_TYPE,[...expected.keys()],PRESEASON_EVENT_TYPE])).rows;
 if(previous.length>batch.sources.length||new Set(previous.map(p=>p.source_url)).size!==previous.length)throw Error('STATE_ORIGINAL_DUPLICATE_RECEIPT');
 for(const p of previous){
  const pin=expected.get(p.source_url),v=p.value as Record<string,unknown>|null;
  if(!pin||!v||!p.ok||!p.original_ok||!p.terminal_ok||v.schemaVersion!=='2027-state-original-review-v1'||v.ownerIssue!==1697||v.rosterSha256!==ROSTER_SHA||v.bodySha256!==pin.bodySha256||v.bodyBytes!==pin.bodyBytes||v.rawBodyRetained!==true||v.reviewRequired!==true||v.servingEligible!==false||v.canonicalWriteAllowed!==false||v.modelWeight!==0)throw Error('STATE_ORIGINAL_PRIOR_RECEIPT');
 }
 const existing=new Set(previous.map(p=>p.source_url));
 if(!captured.some(c=>!existing.has(c.pin.target.sourceUrl)))throw Error('STATE_ORIGINAL_NO_NEW_ORIGINALS');
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:batch.id,state:'started',auth:'existing-protected-neon-role-switch'})),PRESEASON_EVENT_TYPE,true);
 const rows:Array<{sourceUrl:string;state:string;bodySha256?:string;bodyBytes?:number;receiptSha256?:string}>=[];
 for(const c of captured){
  const p=c.pin,url=p.target.sourceUrl;
  if(existing.has(url)){rows.push({sourceUrl:url,state:'previously_archived'});continue;}
  await storeBlob(client,c.data.raw,p.target.kind==='mi'?'application/pdf':'application/octet-stream',p.target.kind==='mi');
  const receipt={schemaVersion:'2027-state-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,sourceUrl:url,sourceKind:p.target.kind==='mi'?'michigan_house_journal_pdf':'minnesota_house_vote_detail_html',target:p.target,batch:batch.id,runId,observedAt:c.data.observedAt,bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,discoveryRunId:p.sourceRunId,locatedNamedChoiceCandidates:p.candidates,unresolvedChoicesOrRolls:p.held,rawBodyRetained:true,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  const receiptSha256=await storeBlob(client,Buffer.from(JSON.stringify(receipt)),STATE_ORIGINAL_RECEIPT_TYPE,true);
  rows.push({sourceUrl:url,state:'archived_review_required',bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,receiptSha256});
 }
 for(const f of failures)rows.push(existing.has(f.sourceUrl)?{sourceUrl:f.sourceUrl,state:'previously_archived'}:f);
 const rawBodiesRetained=rows.filter(r=>r.state==='archived_review_required').length,previouslyArchived=rows.filter(r=>r.state==='previously_archived').length;
 const summary={batch:batch.id,targets:batch.sources.length,attempted:budget.requests,bytes:budget.bytes,rawBodiesRetained,previouslyArchived,failed:rows.length-rawBodiesRetained-previouslyArchived,newVotesInserted:0,servingEvidenceCreated:0};
 await storeBlob(client,Buffer.from(JSON.stringify(governmentArchiveTerminalEvent(runId,day,summary))),PRESEASON_EVENT_TYPE,true);
 return {rows,summary};
}

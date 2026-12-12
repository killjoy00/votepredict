import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {normalizeMemberName,parseHouseVoteDetailHtml} from '@/sources/minnesota/house-votes';
import {PRESEASON_LIMITS,type PreseasonBudget,PRESEASON_EVENT_TYPE,governmentArchiveTerminalEvent,assertArchiveDailySlot} from './2027-preseason-evidence-archive';
import {storeBlob} from './2027-daily-collection';
import {assertHouse3RetryPin,HOUSE3_REPLAY_BLOB} from './2027-preseason-house3-exact-retry';
import {assertHouse6RetryPin,HOUSE6_REPLAY_BLOB} from './2027-preseason-house6-exact-retry';

const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const SHA=/^[a-f0-9]{64}$/;
const URL=/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=(239|246|249|257)&BillNumber=([HS]F[0-9]+)$/;
const sessions:Record<string,string>={'239':'2013-2014','246':'2017-2018','249':'2019-2020','257':'2021-2022'};
const targets:Record<string,Record<string,{name:string;district:string;from:string;to:string}>>={
 '239':{'15393':{name:'Dorholt',district:'14B',from:'2013-01-08',to:'2014-12-31'}},
 '246':{'15496':{name:'Munson',district:'23B',from:'2018-02-20',to:'2018-12-31'}},
 '249':{'15496':{name:'Munson',district:'23B',from:'2019-01-08',to:'2020-12-31'},'15524':{name:'Cantrell',district:'56A',from:'2019-01-08',to:'2020-12-31'}},
 '257':{'15496':{name:'Munson',district:'23B',from:'2021-01-04',to:'2022-12-31'}},
};
const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
type Vote={lrlId?:string;district?:string;session?:string;reviewSha?:string;reviewHashVerified?:boolean;batch?:string;url:string;eventKey:string;date:string;journalPage:string;motion:string;voteKind:string;sourceName:string;choice:'yea'|'nay';yeas:number;nays:number;oldBodySha?:string};
export type HouseRecoveryDocument={url:string;session:string;oldBodySha:string;oldBodyBytes?:number;receiptSha?:string;receiptHashVerified?:boolean;batch?:string;parsedEvents?:number;namedCount:number;exactOriginalPresent:false;lrlId?:string;district?:string;votes:Vote[]};
type Manifest={schemaVersion:string;ownerIssue:number;rosterSha256:string;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number;counts:{receiptDocuments:number;receiptVotes:number;canonicalDocuments:number;canonicalVotes:number;exactOriginalsPresent:number};receiptDocuments:HouseRecoveryDocument[];canonicalDocuments:HouseRecoveryDocument[]};
export const GOVERNMENT_HOUSE_BATCHES=['government-house-1','government-house-2','government-house-3','government-house-4','government-house-5','government-house-6','government-house-7'] as const;
export const HOUSE_ORIGINAL_TYPE='application/vnd.votepredict.2027-preseason-house-original-review+json';
type Batch=(typeof GOVERNMENT_HOUSE_BATCHES)[number];
const date=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const count=(n:number,min=0,max=134)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const bill=(s:string)=>s.replace(/^([HS]F)0+(\d+)$/,'$1$2');
const normalize=(s:string)=>s.replace(/\s+/g,' ').trim();
function validSource(d:HouseRecoveryDocument){
 const m=URL.exec(d.url);if(!m||sessions[m[1]]!==d.session||!SHA.test(d.oldBodySha)||d.exactOriginalPresent!==false||!count(d.namedCount,0,1000)||!Array.isArray(d.votes)||d.votes.length!==d.namedCount)throw Error('HOUSE_ORIGINAL_SOURCE_SCOPE');
 const [_,key,id]=m;const seen=new Set<string>();
 if(d.receiptSha!==undefined){
  if(key==='257'||!SHA.test(d.receiptSha)||d.receiptHashVerified!==true||!['2026-11-26-incoming-historical-votes-v1','2026-11-26-incoming-historical-votes-v2'].includes(d.batch??'')||!count(d.oldBodyBytes??0,1,PRESEASON_LIMITS.maxPageBytes)||!count(d.parsedEvents??0,1,1000))throw Error('HOUSE_ORIGINAL_RECEIPT_SCOPE');
 }else if(key!=='257'||d.lrlId!=='15496'||d.district!=='23B')throw Error('HOUSE_ORIGINAL_CANONICAL_SCOPE');
 for(const v of d.votes){
  const lrlId=v.lrlId??d.lrlId??'',term=targets[key]?.[lrlId];
  if(!term||v.sourceName!==term.name||(v.district??d.district)!==term.district||v.url!==d.url||!date(v.date)||v.date<term.from||v.date>term.to||
     !/^\d+$/.test(v.journalPage)||!v.eventKey.startsWith(key+':'+bill(id)+':'+v.date+':'+v.journalPage+':')||!/^\d+$/.test(v.eventKey.split(':').at(-1)??'')||
     !v.motion||v.motion.length>32768||!['passage','amendment','motion','procedural','other'].includes(v.voteKind)||!['yea','nay'].includes(v.choice)||
     !count(v.yeas)||!count(v.nays)||v.yeas+v.nays>134||(v.choice==='yea'?v.yeas:v.nays)===0||
     (d.receiptSha!==undefined?(!SHA.test(v.reviewSha??'')||v.reviewHashVerified!==true||v.batch!==d.batch||v.session!==d.session):v.oldBodySha!==d.oldBodySha))throw Error('HOUSE_ORIGINAL_VOTE_SCOPE');
  const k=lrlId+':'+v.eventKey;if(seen.has(k))throw Error('HOUSE_ORIGINAL_DUPLICATE_VOTE');seen.add(k);
 }
 return {key,id:bill(id)};
}
export function parseHouseRecoveryManifest(raw:string){
 const p=JSON.parse(raw) as Manifest;
 if(p.schemaVersion!=='2027-incoming-house-original-recovery-baseline-v1'||p.ownerIssue!==1697||p.rosterSha256!==ROSTER_SHA||p.servingEligible!==false||p.canonicalWriteAllowed!==false||p.modelWeight!==0||
   p.counts.receiptDocuments!==34||p.counts.receiptVotes!==131||p.counts.canonicalDocuments!==145||p.counts.canonicalVotes!==402||p.counts.exactOriginalsPresent!==0||
   p.receiptDocuments.length!==34||p.canonicalDocuments.length!==145||p.receiptDocuments.reduce((a,b)=>a+b.namedCount,0)!==131||p.canonicalDocuments.reduce((a,b)=>a+b.namedCount,0)!==402)throw Error('HOUSE_ORIGINAL_MANIFEST_SCOPE');
 const all=[...p.receiptDocuments,...p.canonicalDocuments];
 if(p.receiptDocuments.some(d=>!d.receiptSha)||p.canonicalDocuments.some(d=>d.receiptSha)||new Set(all.map(d=>d.url)).size!==179)throw Error('HOUSE_ORIGINAL_MANIFEST_DUPLICATE');
 for(const d of all)validSource(d);
 const keys=all.flatMap(d=>d.votes.map(v=>(v.lrlId??d.lrlId)+':'+v.eventKey));
 if(new Set(keys).size!==533)throw Error('HOUSE_ORIGINAL_MANIFEST_VOTE_DUPLICATE');
 // Explicit gambling handoff first, then earlier receipt documents; larger
 // document coverage first within each group, URL tie-break deterministic.
 const priority=(d:HouseRecoveryDocument)=>/SessionKey=257&BillNumber=(?:HF3545|HF0778)$/.test(d.url)?0:d.receiptSha?1:2;
 all.sort((a,b)=>priority(a)-priority(b)||b.namedCount-a.namedCount||a.url.localeCompare(b.url));
 return Object.fromEntries(GOVERNMENT_HOUSE_BATCHES.map((batch,i)=>[batch,all.slice(i*PRESEASON_LIMITS.sources,(i+1)*PRESEASON_LIMITS.sources)])) as Record<Batch,HouseRecoveryDocument[]>;
}
export function selectGovernmentHouseBatch(eventName:string|undefined,event:Record<string,unknown>):Batch|null{
 let value:unknown;
 if(eventName==='workflow_dispatch')value=(event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch;
 else if(eventName==='push'){
  const message=(event.head_commit as {message?:unknown}|undefined)?.message;
  if(typeof message!=='string')return null;
  const lines=message.split(/\r?\n/).filter(line=>line.startsWith('VOTEPREDICT_PRESEASON_BATCH='));
  if(lines.length>1)throw Error('Ambiguous archive batch selection');
  value=lines[0]?.slice('VOTEPREDICT_PRESEASON_BATCH='.length);
 }
 if(typeof value!=='string'||!value.startsWith('government-house-'))return null;
 if(!GOVERNMENT_HOUSE_BATCHES.includes(value as Batch))throw Error('Unknown government House batch');
 return value as Batch;
}

/** #1697, recovery of only the 14 terminal tranche-2 failures. The reviewed
 * public replay is pinned by its exact Git blob identity; the source bytes,
 * all prior choices, and both prior/current motion fingerprints must agree.
 * This retains original evidence, not journal question/outcome certification. */
export const HOUSE2_RETRY_PROOF_BLOB='97518ce7717b17d558d8810246f26bc69ab6b24c';
export const HOUSE2_RETRY_MARKER='VOTEPREDICT_PRESEASON_HOUSE2_EXACT_RETRY_V1';
type MotionComparison={eventKey:string;panelEventKey?:string;fields:string[];priorMotionSha256:string;currentMotionSha256:string;priorMotionLength:number;currentMotionLength:number};
export type HouseRetryPin={house3?:true;house6?:true;sourceUrl:string;bodySha256:string;bodyBytes:number;legacyParsedEvents:number;comparisons:ReadonlyMap<string,MotionComparison>};
export function parseHouse2RetryProof(raw:string,targets:HouseRecoveryDocument[]){
 if(createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex')!==HOUSE2_RETRY_PROOF_BLOB)throw Error('HOUSE_RETRY_PROOF_PIN');
 const p=JSON.parse(raw) as {schemaVersion:string;ownerIssue:number;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number;summary:{targets:number;matched:number;legacyMotionMismatches:number;legacyVoteKindMismatches:number;holds:number};sources:Array<{
 sourceUrl:string;bodySha256:string;priorBodySha256:string;bodyBytes:number;exactByteMatch:boolean;legacyParseError:boolean;legacyParsedEvents:number;legacyComparisons:MotionComparison[];priorChoices:number;matched:number;sourcePanelHolds:unknown[];rawBodyRetained:boolean;archiveAdmissionAllowed:boolean;servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number}>};
 if(p.schemaVersion!=='2027-minnesota-failed-tranche2-exact-replay-v1'||p.ownerIssue!==1697||p.servingEligible!==false||p.canonicalWriteAllowed!==false||p.modelWeight!==0||
 p.summary.targets!==14||p.summary.matched!==183||p.summary.legacyMotionMismatches!==48||p.summary.legacyVoteKindMismatches!==2||p.summary.holds!==0||p.sources.length!==14||targets.length!==29)throw Error('HOUSE_RETRY_PROOF_SCOPE');
 const out=new Map<string,HouseRetryPin>();let choices=0,motion=0,kind=0;
 for(const s of p.sources){
  const d=targets.find(t=>t.url===s.sourceUrl);
  if(!d||out.has(s.sourceUrl)||d.receiptSha||s.bodySha256!==d.oldBodySha||s.priorBodySha256!==d.oldBodySha||!count(s.bodyBytes,1,PRESEASON_LIMITS.maxPageBytes)||
    s.exactByteMatch!==true||s.legacyParseError!==false||s.rawBodyRetained!==false||s.archiveAdmissionAllowed!==false||s.servingEligible!==false||s.canonicalWriteAllowed!==false||s.modelWeight!==0||
    s.priorChoices!==d.votes.length||s.matched!==d.votes.length||s.sourcePanelHolds.length!==0||s.legacyComparisons.length!==d.votes.length)throw Error('HOUSE_RETRY_SOURCE_PIN');
  const comparisons=new Map(s.legacyComparisons.map(c=>[c.eventKey,c]));
  if(comparisons.size!==d.votes.length)throw Error('HOUSE_RETRY_EVENT_PIN');
  for(const v of d.votes){
   const c=comparisons.get(v.eventKey);
   if(!c||c.priorMotionSha256!==digest(v.motion)||c.priorMotionLength!==v.motion.length||!SHA.test(c.currentMotionSha256)||!count(c.currentMotionLength,1,32768)||
    new Set(c.fields).size!==c.fields.length||c.fields.some(f=>!['motionText','voteKind'].includes(f))||
    (c.fields.includes('motionText')!==(c.priorMotionSha256!==c.currentMotionSha256))||c.fields.includes('voteKind')&&!c.fields.includes('motionText'))throw Error('HOUSE_RETRY_EVENT_PIN');
   choices++;motion+=Number(c.fields.includes('motionText'));kind+=Number(c.fields.includes('voteKind'));
  }
  out.set(s.sourceUrl,{sourceUrl:s.sourceUrl,bodySha256:s.bodySha256,bodyBytes:s.bodyBytes,legacyParsedEvents:s.legacyParsedEvents,comparisons});
 }
 if(choices!==183||motion!==48||kind!==2)throw Error('HOUSE_RETRY_PROOF_COUNTS');
 return out;
}
export function assertPinnedHouseRetryMotion(pin:HouseRetryPin,v:Vote,e:{motionText:string;voteKind:string}){
 const c=pin.comparisons.get(v.eventKey);
 const fields=[...(e.voteKind!==v.voteKind?['voteKind']:[]),...(normalize(e.motionText)!==normalize(v.motion)?['motionText']:[])];
 if(!c||c.priorMotionSha256!==digest(v.motion)||c.currentMotionSha256!==digest(e.motionText)||c.priorMotionLength!==v.motion.length||c.currentMotionLength!==e.motionText.length||
   fields.slice().sort().join(',')!==c.fields.slice().sort().join(','))throw Error('HOUSE_RETRY_MOTION_PIN');
 return fields.length>0;
}

export function verifyHouseOriginal(d:HouseRecoveryDocument,raw:Buffer,retryPin?:HouseRetryPin){
 const {key,id}=validSource(d);if(!raw.length||raw.length>PRESEASON_LIMITS.maxPageBytes)throw Error('HOUSE_ORIGINAL_SIZE');
 if(retryPin?.house3&&retryPin.house6)throw Error('HOUSE_RETRY_SCOPE');
 if(retryPin?.house3)assertHouse3RetryPin(d,retryPin);
 if(retryPin?.house6)assertHouse6RetryPin(d,retryPin);
 const originalSha=digest(raw),exactByteMatch=originalSha===d.oldBodySha;
 if(exactByteMatch&&d.oldBodyBytes!==undefined&&d.oldBodyBytes!==raw.length)throw Error('HOUSE_ORIGINAL_SIZE_MISMATCH');
 if(retryPin&&(!exactByteMatch||retryPin.sourceUrl!==d.url||retryPin.bodySha256!==originalSha||retryPin.bodyBytes!==raw.length||retryPin.comparisons.size!==d.votes.length))throw Error('HOUSE_RETRY_BODY_PIN');
 const events=parseHouseVoteDetailHtml({html:raw.toString('utf8'),sessionKey:key,sourceUrl:d.url});
 if(!events.length||(d.parsedEvents!==undefined&&events.length!==d.parsedEvents)||(retryPin&&events.length!==retryPin.legacyParsedEvents)||new Set(events.map(e=>e.externalKey)).size!==events.length)throw Error('HOUSE_ORIGINAL_EVENT_SCOPE');
 for(const e of events){
  if(e.sourceUrl!==d.url||e.billIdentifier!==id||!e.journalPage||!date(e.occurredOn)||!e.externalKey.startsWith(key+':'+id+':'+e.occurredOn+':'+e.journalPage+':')||
   !count(e.yeaCount)||!count(e.nayCount)||e.memberVotes.length!==e.yeaCount+e.nayCount||e.memberVotes.filter(v=>v.choice==='yea').length!==e.yeaCount||e.memberVotes.filter(v=>v.choice==='nay').length!==e.nayCount||
   new Set(e.memberVotes.map(v=>v.normalizedName)).size!==e.memberVotes.length)throw Error('HOUSE_ORIGINAL_TALLY_OR_IDENTITY');
 }
 if(!d.votes.length&&!exactByteMatch)throw Error('HOUSE_ORIGINAL_EMPTY_RECEIPT_CHANGED');
 let motionParityExceptions=0;
 for(const v of d.votes){
  const panelKey=(retryPin?.house3||retryPin?.house6)?retryPin.comparisons.get(v.eventKey)?.panelEventKey:v.eventKey;
  const e=events.find(e=>e.externalKey===panelKey);
  if(!e||e.occurredOn!==v.date||e.journalPage!==v.journalPage||e.yeaCount!==v.yeas||e.nayCount!==v.nays)throw Error('HOUSE_ORIGINAL_MOTION_MISMATCH');
  if(retryPin){if(assertPinnedHouseRetryMotion(retryPin,v,e))motionParityExceptions++;}
  else if(e.voteKind!==v.voteKind||normalize(e.motionText)!==normalize(v.motion))throw Error('HOUSE_ORIGINAL_MOTION_MISMATCH');
  const choices=e.memberVotes.filter(m=>m.normalizedName===normalizeMemberName(v.sourceName));
  if(choices.length!==1||choices[0].sourceName!==v.sourceName||choices[0].choice!==v.choice)throw Error('HOUSE_ORIGINAL_CHOICE_MISMATCH');
 }
 return {originalSha,bodyBytes:raw.length,exactByteMatch,events:events.length,verifiedChoices:d.votes.length,motionParityExceptions};
}
export async function fetchHouseOriginal(d:HouseRecoveryDocument,budget:PreseasonBudget,fetcher:typeof fetch=fetch,retryPin?:HouseRetryPin){
 validSource(d);
 if(budget.requests>=PRESEASON_LIMITS.sources||budget.bytes>=PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=PRESEASON_LIMITS.runMs)throw Error('HOUSE_ORIGINAL_BUDGET');
 budget.requests++;
 const r=await fetcher(d.url,{method:'GET',headers:{'user-agent':'VotePredict/2.0 bounded government vote original recovery',accept:'text/html'},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(Math.min(PRESEASON_LIMITS.timeoutMs,Math.max(1,PRESEASON_LIMITS.runMs-(Date.now()-budget.started))))});
 if(r.status!==200||r.url!==d.url||!r.body||!(r.headers.get('content-type')??'').includes('text/html')){await r.body?.cancel();throw Error('HOUSE_ORIGINAL_HTTP_OR_MIME');}
 const max=Math.min(PRESEASON_LIMITS.maxPageBytes,PRESEASON_LIMITS.maxBytes-budget.bytes);
 if(Number(r.headers.get('content-length')??0)>max){await r.body.cancel();throw Error('HOUSE_ORIGINAL_SIZE');}
 const chunks:Uint8Array[]=[];let size=0;const reader=r.body.getReader();
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;budget.bytes+=part.value.byteLength;if(size>max){await reader.cancel();throw Error('HOUSE_ORIGINAL_SIZE');}chunks.push(part.value);}}finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks),proof=verifyHouseOriginal(d,raw,retryPin);
 return {raw,proof,observedAt:new Date().toISOString()};
}
export async function retainHouseOriginal(client:Pick<PoolClient,'query'>,d:HouseRecoveryDocument,raw:Buffer,observedAt:string,runId:string,retryPin?:HouseRetryPin){
 const proof=verifyHouseOriginal(d,raw,retryPin);
 const {key}=validSource(d);
 if(!/^\d{1,20}:1$/.test(runId)||!Number.isFinite(Date.parse(observedAt))||Math.abs(Date.now()-Date.parse(observedAt))>300000)throw Error('HOUSE_ORIGINAL_CLOCK');
 // Require exact still-retained prior receipt on older-pilot documents.
 if(d.receiptSha){
  const r=(await client.query<{ok:boolean}>("SELECT EXISTS(SELECT 1 FROM evidence_content_blobs WHERE sha256=$1 AND media_type='application/vnd.votepredict.2027-preseason-historical-vote-document+json' AND encode(sha256(body),'hex')=sha256 AND convert_from(body,'UTF8')::jsonb->'receipt'->>'url'=$2 AND convert_from(body,'UTF8')::jsonb->'receipt'->>'bodySha256'=$3) AS ok",[d.receiptSha,d.url,d.oldBodySha])).rows[0];
  if(!r?.ok)throw Error('HOUSE_ORIGINAL_PRIOR_RECEIPT_MISSING');
  for(const v of d.votes){
   const q=(await client.query<{ok:boolean}>("SELECT EXISTS(SELECT 1 FROM evidence_content_blobs WHERE sha256=$1 AND media_type='application/vnd.votepredict.2027-preseason-historical-vote-review+json' AND encode(sha256(body),'hex')=sha256 AND convert_from(body,'UTF8')::jsonb->>'externalKey'=$2 AND convert_from(body,'UTF8')::jsonb->>'lrlId'=$3 AND convert_from(body,'UTF8')::jsonb->>'choice'=$4) AS ok",[v.reviewSha,v.eventKey,v.lrlId,v.choice])).rows[0];
   if(!q?.ok)throw Error('HOUSE_ORIGINAL_PRIOR_REVIEW_MISSING');
  }
 }
 const duplicate=(await client.query<{n:number}>("SELECT count(*)::int n FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'sourceUrl'=$2",[HOUSE_ORIGINAL_TYPE,d.url])).rows[0]?.n;
 if(duplicate!==0)throw Error('HOUSE_ORIGINAL_ALREADY_REVIEWED');
 await storeBlob(client,raw,'application/octet-stream');
 const receipt={schemaVersion:'2027-preseason-house-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,session:d.session,sourceUrl:d.url,priorBodySha256:d.oldBodySha,priorDocumentReceiptSha256:d.receiptSha??null,observedAt,runId,bodySha256:proof.originalSha,bodyBytes:proof.bodyBytes,exactByteMatch:proof.exactByteMatch,verifiedChoices:d.votes.map(v=>({lrlId:v.lrlId??d.lrlId,eventKey:v.eventKey,choice:v.choice,occurredOn:v.date,journalPage:v.journalPage,yeas:v.yeas,nays:v.nays,storedMotionSha256:digest(v.motion),historicalDistrict:targets[key][v.lrlId??d.lrlId??''].district,historicalOffice:'Minnesota House',historicalParty:(v.lrlId??d.lrlId)==='15496'?'R':'DFL',priorReviewSha256:v.reviewSha??null})),rawBodyRetained:true,storedMotionParityOnly:!retryPin,...(retryPin?{motionCompatibility:{schemaVersion:retryPin.house6?'2027-house6-exact-retention-v1':retryPin.house3?'2027-house3-exact-retention-v1':'2027-house2-exact-retention-v1',proofBlob:retryPin.house6?HOUSE6_REPLAY_BLOB:retryPin.house3?HOUSE3_REPLAY_BLOB:HOUSE2_RETRY_PROOF_BLOB,scope:'exact_original_and_named_choice_tally_only',motionParityExceptions:proof.motionParityExceptions,questionAndOutcomeReviewRequired:true,...((retryPin.house3||retryPin.house6)?{eventAliases:d.votes.filter(v=>retryPin.comparisons.get(v.eventKey)?.panelEventKey!==v.eventKey).map(v=>({canonicalEventKey:v.eventKey,publisherPanelEventKey:retryPin.comparisons.get(v.eventKey)!.panelEventKey}))}:{})}}:{}),exactMotionTextVerified:false,motionReviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,availableBeforeObservationProved:false};
 const receiptSha=await storeBlob(client,Buffer.from(JSON.stringify(receipt)),HOUSE_ORIGINAL_TYPE,true);
 return {receiptSha,...proof};
}
export async function archiveGovernmentHouseBatch(client:Pick<PoolClient,'query'>,batch:Batch,targets:HouseRecoveryDocument[],day:string,runId:string,captured:Array<{target:HouseRecoveryDocument;data:Awaited<ReturnType<typeof fetchHouseOriginal>>}>,failures:Array<{sourceUrl:string;state:string}>,budget:PreseasonBudget,retryPins?:ReadonlyMap<string,HouseRetryPin>){
 if(targets.length<1||targets.length>PRESEASON_LIMITS.sources||captured.length+failures.length!==targets.length||new Set([...captured.map(x=>x.target.url),...failures.map(x=>x.sourceUrl)]).size!==targets.length)throw Error('HOUSE_ORIGINAL_BATCH_SCOPE');
 const expected=new Set(targets.map(t=>t.url));
 if(expected.size!==targets.length||captured.some(x=>!expected.has(x.target.url)||!targets.some(t=>t===x.target))||failures.some(x=>!expected.has(x.sourceUrl)))throw Error('HOUSE_ORIGINAL_BATCH_MEMBERSHIP');
 await assertArchiveDailySlot(client,batch,day);
 const prior=(await client.query<{url:string}>("SELECT DISTINCT convert_from(body,'UTF8')::jsonb->>'sourceUrl' AS url FROM evidence_content_blobs WHERE media_type=$1 LIMIT 1001",[HOUSE_ORIGINAL_TYPE])).rows;
 if(prior.length>1000)throw Error('HOUSE_ORIGINAL_PRIOR_BOUND');
 const existing=new Set(prior.map(x=>x.url));
 if(retryPins){
  // Under the existing restricted advisory transaction, require the exact
  // prior successes and all failed targets still unretained.
  const house3=batch==='government-house-3',house6=batch==='government-house-6';
  const priorRun=house6?'48685912814:1':house3?'48336878307:1':'47679095516:1',retryCount=house6?1:house3?3:14,priorCount=house6?28:house3?26:15;
  if((!house3&&!house6&&batch!=='government-house-2')||retryPins.size!==retryCount||targets.length!==29||[...retryPins.values()].some(p=>Boolean(p.house3)!==house3||Boolean(p.house6)!==house6)||captured.some(c=>!retryPins.has(c.target.url))||budget.requests!==retryCount||targets.some(t=>existing.has(t.url)===retryPins.has(t.url)))throw Error('HOUSE_RETRY_LIVE_SCOPE');
  const good=targets.filter(t=>!retryPins.has(t.url));
  if(house3){
   const held=targets.filter(t=>retryPins.has(t.url));
   for(const t of held)assertHouse3RetryPin(t,retryPins.get(t.url)!);
   const already=(await client.query<{n:number}>('SELECT count(*)::int n FROM evidence_content_blobs WHERE sha256=ANY($1::text[])',[held.map(t=>t.oldBodySha)])).rows[0]?.n;
   if(already!==0)throw Error('HOUSE3_RETRY_PRIOR_BODY');
   const terminal=(await client.query<{n:number}>(String.raw`
SELECT count(*)::int n FROM evidence_content_blobs WHERE media_type=$1 AND sha256=ANY($2::text[]) AND encode(sha256(body),'hex')=sha256`,[PRESEASON_EVENT_TYPE,['4ed569c7067c0cb32c73335a488f10f41b027bbb08826fee8a57770f72ed20b0','13d494715f78bf82b7edbc49a628378fca29624ac460e7593010fc8cbf30f1e0']])).rows[0]?.n;
   if(terminal!==2)throw Error('HOUSE3_RETRY_PRIOR_TERMINAL');
  }
  if(house6){
   const held=targets.filter(t=>retryPins.has(t.url));
   if(held.length!==1)throw Error('HOUSE6_RETRY_SCOPE');
   assertHouse6RetryPin(held[0],retryPins.get(held[0].url)!);
   const already=(await client.query<{n:number}>('SELECT count(*)::int n FROM evidence_content_blobs WHERE sha256=$1',[held[0].oldBodySha])).rows[0]?.n;
   if(already!==0)throw Error('HOUSE6_RETRY_PRIOR_BODY');
   const terminal=(await client.query<{n:number}>(String.raw`
SELECT count(*)::int n FROM evidence_content_blobs WHERE media_type=$1 AND sha256=ANY($2::text[]) AND encode(sha256(body),'hex')=sha256`,[PRESEASON_EVENT_TYPE,['076071c049c3c88c4f5a4bdb4b1a3a9378b1d3d0e49cd769a4d65043ffb9a402','370068432a5d874d3a9732183580c30fc90757d199a41d8ec0f9ca25919545ec']])).rows[0]?.n;
   if(terminal!==2)throw Error('HOUSE6_RETRY_PRIOR_TERMINAL');
  }
  const checked=(await client.query<{n:number}>(String.raw`
 WITH wanted AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS w(url text,sha text,choices int)),
 receipts AS (SELECT sha256,body,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=$2 AND octet_length(body)<=131072),
 events AS (SELECT sha256,body,convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs WHERE media_type=$3 AND octet_length(body)<=131072)
 SELECT count(*)::int n FROM wanted w WHERE (SELECT count(*) FROM receipts r WHERE r.v->>'sourceUrl'=w.url)=1 AND EXISTS(SELECT 1 FROM receipts r WHERE r.v->>'sourceUrl'=w.url AND r.v->>'runId'=$4 AND r.v->>'bodySha256'=w.sha AND r.v->>'priorBodySha256'=w.sha AND r.v->>'rawBodyRetained'='true' AND r.v->>'servingEligible'='false' AND r.v->>'canonicalWriteAllowed'='false' AND r.v->>'modelWeight'='0' AND jsonb_array_length(r.v->'verifiedChoices')=w.choices AND encode(sha256(r.body),'hex')=r.sha256 AND EXISTS(SELECT 1 FROM evidence_content_blobs b WHERE b.sha256=w.sha AND octet_length(b.body)::text=r.v->>'bodyBytes' AND encode(sha256(b.body),'hex')=b.sha256))
 AND EXISTS(SELECT 1 FROM events e WHERE e.v->>'runId'=$4 AND e.v->>'batch'=$5 AND e.v->>'state'='partial_failure' AND e.v->'summary'->>'rawBodiesRetained'=$6 AND e.v->'summary'->>'failed'=$7 AND encode(sha256(e.body),'hex')=e.sha256 AND EXISTS(SELECT 1 FROM events s WHERE s.v->>'runId'=e.v->>'runId' AND s.v->>'batch'=e.v->>'batch' AND s.v->>'day'=e.v->>'day' AND s.v->>'state'='started' AND encode(sha256(s.body),'hex')=s.sha256))`,[JSON.stringify(good.map(t=>({url:t.url,sha:t.oldBodySha,choices:t.namedCount}))),HOUSE_ORIGINAL_TYPE,PRESEASON_EVENT_TYPE,priorRun,batch,String(priorCount),String(retryCount)])).rows[0]?.n;
  if(checked!==priorCount)throw Error('HOUSE_RETRY_PRIOR_RECEIPT');
 }
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch,state:'started',auth:'existing-protected-neon-role-switch'})),PRESEASON_EVENT_TYPE,true);
 const rows:Array<{sourceUrl:string;state:string;receiptSha?:string;bodySha256?:string;bodyBytes?:number;exactByteMatch?:boolean;verifiedChoices?:number}>=[];
 for(const {target,data} of captured){
  if(existing.has(target.url)){rows.push({sourceUrl:target.url,state:'previously_archived'});continue;}
  const p=await retainHouseOriginal(client,target,data.raw,data.observedAt,runId,retryPins?.get(target.url));
  rows.push({sourceUrl:target.url,state:'archived_existing_choices_verified',receiptSha:p.receiptSha,bodySha256:p.originalSha,bodyBytes:p.bodyBytes,exactByteMatch:p.exactByteMatch,verifiedChoices:p.verifiedChoices});
 }
 for(const f of failures)rows.push(existing.has(f.sourceUrl)?{sourceUrl:f.sourceUrl,state:'previously_archived'}:f);
 const retained=rows.filter(r=>r.state==='archived_existing_choices_verified');
 const previouslyArchived=rows.filter(r=>r.state==='previously_archived').length;
 const summary={batch,targets:targets.length,attempted:budget.requests,bytes:budget.bytes,rawBodiesRetained:retained.length,previouslyArchived,failed:rows.length-retained.length-previouslyArchived,verifiedExistingChoices:retained.reduce((n,r)=>n+(r.verifiedChoices??0),0),newVotesInserted:0,servingEvidenceCreated:0};
 await storeBlob(client,Buffer.from(JSON.stringify(governmentArchiveTerminalEvent(runId,day,summary))),PRESEASON_EVENT_TYPE,true);
 return {rows,summary};
}

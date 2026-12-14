import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {assertPublicHost} from '@/evidence/public-http';
import {storeBlob} from './2027-daily-collection';
import {assertArchiveDailySlot,governmentArchiveTerminalEvent,isMnOversizeArchiveBatch,PRESEASON_EVENT_TYPE,PRESEASON_LIMITS,PRESEASON_RECEIPT_TYPE,type PreseasonBudget} from './2027-preseason-evidence-archive';
import {ARCHIVE_MARKER} from './2027-preseason-existing-neon-archive';

export const MN_OVERSIZE_PLAN_FILE='2027-mn-oversize-original-plan-20261214.json';
export const MN_OVERSIZE_PLAN_BLOB='fca5ea32d39e2f29a2e175a03a1443de0f102115';
export const MN_OVERSIZE_MARKER='VOTEPREDICT_PRESEASON_MN_OVERSIZE_ORIGINAL_V1';
export const MN_OVERSIZE_RECEIPT='application/vnd.votepredict.2027-preseason-mn-oversize-original-review+json';
const EXCEPTION_CEILING=12*1024*1024;
const CAPTURE_MS=180000;
const AUTH='existing-protected-neon-role-switch';
const SCHEMA='mn-oversize-original-plan-v1';
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const RECEIPT_TYPES=[PRESEASON_RECEIPT_TYPE,MN_OVERSIZE_RECEIPT,...['state-original','preseason-house-original','preseason-supplemental-original','preseason-additional-mn-original'].map(x=>'application/vnd.votepredict.2027-'+x+'-review+json'),'application/vnd.votepredict.2027-preseason-historical-vote-document+json'];
const sha=(s:string)=>/^[a-f0-9]{64}$/.test(s);
const digest=(raw:Buffer)=>createHash('sha256').update(raw).digest('hex');
const unique=<T>(a:readonly T[])=>new Set(a).size===a.length;

type Pin=Readonly<{url:string;sha256:string;bytes:number;kind:'journal'|'detail';retain:boolean}>;
type Group=Readonly<{id:string;indices:readonly number[];bytes:number}>;
type Route=Readonly<{key:string;tier:string;baseline:boolean;detail:number;journal:number;choice:'yea'|'nay';yeas:number;nays:number}>;
type Plan=Readonly<{schemaVersion:string;activationAllowed:boolean;predecessorLedger:readonly string[];pins:readonly Pin[];groups:readonly Group[];rows:readonly Route[]}>;
type Capture={pin:Pin;raw:Buffer;observedAt:string};
const verifiedPlans=new WeakSet<Plan>();
export const oversizeMedia=(pin:Pin)=>pin.kind==='journal'?'application/pdf':'application/octet-stream';

export function parseMnOversizePlan(raw:string):Plan{
 if(createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex')!==MN_OVERSIZE_PLAN_BLOB)throw Error('MN_OVERSIZE_PLAN_PIN');
 const p=JSON.parse(raw) as Plan;
 if(p.schemaVersion!==SCHEMA||p.activationAllowed!==false||p.pins.length!==130||p.rows.length!==586||p.groups.length!==4||
    p.predecessorLedger.length!==18||!p.predecessorLedger.every(sha)||!unique(p.predecessorLedger)||
    !unique(p.pins.map(s=>s.url))||!unique(p.pins.map(s=>s.sha256))||!unique(p.rows.map(r=>r.key)))throw Error('MN_OVERSIZE_PLAN_SCOPE');
 for(const s of p.pins){
  const pdf=s.kind==='journal';
  if(!sha(s.sha256)||!Number.isSafeInteger(s.bytes)||typeof s.retain!=='boolean'||
    (pdf?(!s.retain||s.bytes<=PRESEASON_LIMITS.maxPageBytes||s.bytes>EXCEPTION_CEILING||!/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/\d{4}-\d{2}\/J\d{7}\.pdf$/.test(s.url)):
      (s.kind!=='detail'||s.bytes<300||s.bytes>PRESEASON_LIMITS.maxPageBytes||!/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=\d+&BillNumber=[HS]F\d+$/.test(s.url))))throw Error('MN_OVERSIZE_SOURCE_SCOPE');
  Object.freeze(s);
 }
 for(const r of p.rows){
  const key=r.key.match(/^(?:15393|15496|15524):(\d+):([HS]F\d+):\d{4}-\d{2}-\d{2}:\d+:\d+$/);
  const detail=p.pins[r.detail];
  const detailQuery=detail?.kind==='detail'?new URL(detail.url).searchParams:null;
  // Preserve the literal publisher URL; only compare zero-padding for the bill identity.
  if(!key||r.tier!=='CLEARED_STAGED'||!['yea','nay'].includes(r.choice)||typeof r.baseline!=='boolean'||
    !Number.isSafeInteger(r.yeas)||!Number.isSafeInteger(r.nays)||r.yeas<0||r.nays<0||p.pins[r.journal]?.kind!=='journal'||
    detailQuery?.get('SessionKey')!==key[1]||detailQuery.get('BillNumber')?.replace(/^([HS]F)0+(?=\d)/,'$1')!==key[2])throw Error('MN_OVERSIZE_ROUTE_SCOPE');
  Object.freeze(r);
 }
 for(const [i,g] of p.groups.entries()){
  if(g.id!=='mn-oversize-original-'+(i+1)||!g.indices.length||g.indices.length>PRESEASON_LIMITS.sources||
    !g.indices.every(n=>Number.isSafeInteger(n)&&p.pins[n]?.retain)||g.bytes>PRESEASON_LIMITS.maxBytes||
    g.bytes!==g.indices.reduce((n,j)=>n+p.pins[j].bytes,0))throw Error('MN_OVERSIZE_BATCH_SCOPE');
  Object.freeze(g.indices);Object.freeze(g);
 }
 const indices=p.groups.flatMap(g=>g.indices);
 if(indices.length!==60||!unique(indices)||p.pins.filter(s=>s.retain).length!==60||
    p.pins.filter(s=>s.kind==='journal').length!==27||p.rows.filter(r=>r.baseline).length!==143||
    p.groups.reduce((n,g)=>n+g.bytes,0)!==100166136||new Set(p.rows.flatMap(r=>[r.detail,r.journal])).size!==p.pins.length)throw Error('MN_OVERSIZE_PLAN_COUNTS');
 Object.freeze(p.pins);Object.freeze(p.rows);Object.freeze(p.groups);Object.freeze(p.predecessorLedger);Object.freeze(p);
 verifiedPlans.add(p);
 return p;
}
function batchPins(plan:Plan,id:string){
 const group=plan.groups.find(g=>g.id===id);
 if(!verifiedPlans.has(plan)||!group)throw Error('MN_OVERSIZE_BATCH_SCOPE');
 return {group,pins:group.indices.map(i=>plan.pins[i])};
}
export function selectMnOversizeBatch(eventName:string|undefined,event:Record<string,unknown>){
 const message=(event.head_commit as {message?:unknown}|undefined)?.message;
 const lines=typeof message==='string'?message.split(/\r?\n/):[];
 const selectors=lines.filter(l=>l.startsWith('VOTEPREDICT_PRESEASON_BATCH='));
 const input=eventName==='workflow_dispatch'?(event.inputs as {archive_batch?:unknown}|undefined)?.archive_batch:selectors[0]?.split('=')[1];
 if(!lines.includes(MN_OVERSIZE_MARKER)&&!selectors.some(l=>l.startsWith('VOTEPREDICT_PRESEASON_BATCH=mn-oversize-'))&&!(typeof input==='string'&&input.startsWith('mn-oversize-')))return null;
 if(eventName!=='push'||typeof input!=='string'||!isMnOversizeArchiveBatch(input)||selectors.length!==1||
    selectors[0]!=='VOTEPREDICT_PRESEASON_BATCH='+input||lines.filter(l=>l===ARCHIVE_MARKER).length!==1||lines.filter(l=>l===MN_OVERSIZE_MARKER).length!==1||
    lines.some(l=>/^VOTEPREDICT_[A-Z0-9_]+(?:=.*)?$/.test(l)&&![ARCHIVE_MARKER,MN_OVERSIZE_MARKER,selectors[0]].includes(l)))throw Error('MN_OVERSIZE_APPROVAL');
 return input;
}
function verify(pin:Pin,raw:Buffer){
 if(raw.length!==pin.bytes||digest(raw)!==pin.sha256||(pin.kind==='journal'&&raw.subarray(0,5).toString('ascii')!=='%PDF-'))throw Error('MN_OVERSIZE_FINGERPRINT');
}

export async function captureMnOversizeOriginal(plan:Plan,id:string,urlString:string,budget:PreseasonBudget,fetcher:typeof fetch=fetch,hostCheck:typeof assertPublicHost=assertPublicHost):Promise<Capture>{
 const {pins,group}=batchPins(plan,id);
 const pin=pins.find(s=>s.url===urlString);
 if(!pin)throw Error('MN_OVERSIZE_SOURCE_SCOPE');
 if(budget.requests>=pins.length||budget.bytes+pin.bytes>group.bytes||Date.now()-budget.started>=CAPTURE_MS)throw Error('MN_OVERSIZE_BUDGET');
 const url=new URL(pin.url);
 await hostCheck(url);
 budget.requests++;
 const pdf=pin.kind==='journal';
 const mime=pdf?'application/pdf':'text/html';
 const remaining=CAPTURE_MS-(Date.now()-budget.started);
 if(remaining<=0)throw Error('MN_OVERSIZE_BUDGET');
 const response=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{
  'user-agent':'VotePredict/2.0 bounded Minnesota historical originals',accept:mime,...(pdf?{'accept-encoding':'identity'}:{})
 },signal:AbortSignal.timeout(Math.min(PRESEASON_LIMITS.timeoutMs,remaining))});
 const length=response.headers.get('content-length');
 const encoding=response.headers.get('content-encoding')?.toLowerCase();
 if(response.status!==200||response.url!==pin.url||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==mime||
    (pdf&&encoding&&encoding!=='identity')||(length!==null&&(!/^\d+$/.test(length)||(pdf?Number(length)!==pin.bytes:Number(length)>PRESEASON_LIMITS.maxPageBytes)))||!response.body){
  await response.body?.cancel();throw Error('MN_OVERSIZE_HTTP_PIN');
 }
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];
 let size=0;
 try{
  for(;;){
   const part=await reader.read();
   if(part.done)break;
   size+=part.value.byteLength;budget.bytes+=part.value.byteLength;
   if(size>pin.bytes||budget.bytes>group.bytes){await reader.cancel();throw Error('MN_OVERSIZE_SIZE');}
   chunks.push(part.value);
  }
 }finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks);verify(pin,raw);
 return {pin,raw,observedAt:new Date().toISOString()};
}

export async function archiveMnOversizeBatch(client:Pick<PoolClient,'query'>,plan:Plan,id:string,day:string,runId:string,captured:readonly Capture[],budget:PreseasonBudget){
 const {group,pins}=batchPins(plan,id);
 if(day<'2026-12-15'||day>='2027-01-12'||!/^[0-9]{1,20}:1$/.test(runId)||captured.length!==pins.length||
    budget.requests!==pins.length||budget.bytes!==group.bytes||captured.some((c,i)=>c.pin!==pins[i]))throw Error('MN_OVERSIZE_ARCHIVE_SCOPE');
 for(const c of captured){
  verify(c.pin,c.raw);
  if(!Number.isFinite(Date.parse(c.observedAt))||Math.abs(Date.now()-Date.parse(c.observedAt))>300000)throw Error('MN_OVERSIZE_CLOCK');
 }
 await assertArchiveDailySlot(client,id,day);
 const prior=(await client.query<{ok:boolean}>("SELECT count(*)=18 AND bool_and(encode(sha256(body),'hex')=sha256 AND convert_from(body,'UTF8')::jsonb->>'auth'=$3) AS ok FROM evidence_content_blobs WHERE media_type=$1 AND sha256=ANY($2::text[])",[PRESEASON_EVENT_TYPE,plan.predecessorLedger,AUTH])).rows[0];
 if(prior?.ok!==true)throw Error('MN_OVERSIZE_PREDECESSOR');
 const exists=(await client.query<{bodies:number;receipts:number;events:number}>(`
 WITH receipts AS MATERIALIZED (
   SELECT convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs
   WHERE media_type=ANY($3::text[]) AND octet_length(body)<=131072
 ), events AS MATERIALIZED (
   SELECT convert_from(body,'UTF8')::jsonb v FROM evidence_content_blobs
   WHERE media_type=$4 AND octet_length(body)<=131072
 )
 SELECT (SELECT count(*)::int FROM evidence_content_blobs WHERE sha256=ANY($1::text[])) bodies,
 (SELECT count(*)::int FROM receipts WHERE coalesce(v->>'sourceUrl',v->'receipt'->>'url')=ANY($2::text[])) receipts,
 (SELECT count(*)::int FROM events WHERE v->>'batch'=$5) events
 `,[pins.map(p=>p.sha256),pins.map(p=>p.url),RECEIPT_TYPES,PRESEASON_EVENT_TYPE,id])).rows[0];
 if(!exists||exists.bodies!==0||exists.receipts!==0||exists.events!==0)throw Error('MN_OVERSIZE_ALREADY_RETAINED');
 await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:id,state:'started',auth:AUTH})),PRESEASON_EVENT_TYPE,true);
 for(const c of captured){
  const pin=c.pin;
  await storeBlob(client,c.raw,oversizeMedia(pin),pin.kind==='journal');
  const receipt={schemaVersion:'2027-preseason-mn-oversize-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,proofBlob:MN_OVERSIZE_PLAN_BLOB,
   sourceUrl:pin.url,sourceKind:pin.kind==='journal'?'mn_corroborating_journal':'minnesota_house_vote_detail_html',bodySha256:pin.sha256,bodyBytes:pin.bytes,
   batch:id,runId,observedAt:c.observedAt,rawBodyRetained:true,reviewRequired:true,semanticCertification:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  await storeBlob(client,Buffer.from(JSON.stringify(receipt)),MN_OVERSIZE_RECEIPT,true);
 }
 const summary={batch:id,targets:pins.length,attempted:budget.requests,bytes:budget.bytes,rawBodiesRetained:pins.length,previouslyArchived:0,failed:0,newVotesInserted:0,servingEvidenceCreated:0};
 await storeBlob(client,Buffer.from(JSON.stringify(governmentArchiveTerminalEvent(runId,day,summary))),PRESEASON_EVENT_TYPE,true);
 return summary;
}

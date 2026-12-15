import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import type {Pool,PoolClient} from 'pg';

// Owner-only reference display foundation, never canonical/serving evidence.
// The accepted checkpoint is a ceiling, NOT a substitute for fresh DB bindings.
// Future acquisition does not expand this reader until a new accepted checkpoint
// is explicitly pinned. The same existing frozen originals are reused.
const ROOT='docs/evaluation/source-proof';
const CONTRACT='2027-mn-retained-acceptance-contract-20261213.json';
const CHECKPOINT='2027-mn-retained-acceptance-batch9-actual-20261214.json';
const ROW_SQL='2027-mn-full-frozen-plan-row-receipt-readback-20261213.sql';
const HASHES={contract:'09e7ca211e46158161590b6410fb38cdcf81ba7b',checkpoint:'e4c01a529cc943e835322c8287072b1941769385',sql:'41dc500359fcd18ab4297289bd3f469bd2b84bc1'};
const MAX_ORIGINAL=2097152;
const MEMBERS=new Set(['15393','15496','15524']);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
type Pin={batch:string;url:string;sha256:string;bytes:number;receipt:string|null;run:string|null};
type Tuple={key:string;canonical:string;publisherPanel:string;baseline:boolean;manifestListed:boolean;detail:number;journal:number;proofInput:number;proofRow:number;detailIndex:number;journalIndex:number;detailBatch:string;journalBatch:string;priorSemantic:'prior-strong'|'reviewed-staged';question:string;outcome:string;choice:'yea'|'nay';yeas:number;nays:number;printedPages:number[];namedDigest:string;contextDigest:string;contextKind:string;aliasReview:string|null;layoutBlock:number|null};
type PairRow={key:string;canonical:string;baseline:boolean;manifest_listed:boolean;detail_pin:number;journal_pin:number;proof_input:number;proof_row:number;detail_receipt:string;journal_receipt:string;detail_run_id:string;journal_run_id:string;detail_start_sha:string;detail_terminal_sha:string;journal_start_sha:string;journal_terminal_sha:string;detail_batch:string;journal_batch:string};
type SqlPin={b:string;k:string;u:string;h:string;n:number;[k:string]:unknown};
type SqlRoute={d:number;j:number;b:boolean;m:boolean;k:string;canonical:string;detailPin:number;journalPin:number;proofInput:number;proofRow:number};
type Frozen={pins:Pin[];tuples:Map<string,Tuple>;expected:PairRow[];sqlPins:SqlPin[];routes:Map<string,SqlRoute>;query:string;observedAt:string;planned:Map<string,number>};
type Client=Pick<PoolClient,'query'>;
function requireExact(condition:unknown,message:string):asserts condition{if(!condition)throw Error('Minnesota paired reader: '+message);}
function pinned(name:string,digest:string){
 const bytes=readFileSync(join(process.cwd(),ROOT,name));
 requireExact(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===digest,'immutable artifact mismatch');
 return bytes.toString('utf8');
}
// Keep the acceptance SQL and its exact Git pin unchanged. These scoped query
// rewrites only precompute predicates, remove unrelated URLs/run IDs and replace
// the correlated unique-receipt count with its equivalent window count. Never
// filter on a *known* receipt digest before the all-receipts duplicate check.
function optimizeScopedQuery(input:string){
 let sql=input;
 function replaceExact(before:string,after:string,expected=1){
  const parts=sql.split(before);
  requireExact(parts.length===expected+1,'scoped query rewrite shape');
  sql=parts.join(after);
 }
 replaceExact("receipts AS MATERIALIZED (SELECT sha256,media_type,body,convert_from(body,'UTF8')::jsonb v","receipt_values AS MATERIALIZED (SELECT sha256,media_type,body,convert_from(body,'UTF8')::jsonb v");
 replaceExact("events AS MATERIALIZED (SELECT sha256,body,convert_from(body,'UTF8')::jsonb v","receipts AS MATERIALIZED (SELECT sha256,media_type,v,coalesce(v->>'sourceUrl',v->'receipt'->>'url') AS source_url,encode(sha256(body),'hex')=sha256 AS hash_valid FROM receipt_values WHERE coalesce(v->>'sourceUrl',v->'receipt'->>'url') IN (SELECT u FROM pins)),\nevent_values AS MATERIALIZED (SELECT sha256,body,convert_from(body,'UTF8')::jsonb v");
 replaceExact("checked AS MATERIALIZED (","events AS MATERIALIZED (SELECT sha256,v,encode(sha256(body),'hex')=sha256 AS hash_valid FROM event_values WHERE v->>'runId' IN (SELECT v->>'runId' FROM receipts)),\nchecked AS MATERIALIZED (");
 replaceExact("encode(sha256(r.body),'hex')=r.sha256","r.hash_valid",3);
 replaceExact("encode(sha256(s.body),'hex')=s.sha256","s.hash_valid",2);
 replaceExact("encode(sha256(t.body),'hex')=t.sha256","t.hash_valid",2);
 replaceExact("coalesce(r.v->>'sourceUrl',r.v->'receipt'->>'url')=p.u","r.source_url=p.u");
 replaceExact("unique_receipts AS MATERIALIZED (SELECT * FROM verified_receipts v WHERE (SELECT count(*) FROM verified_receipts w WHERE w.i=v.i)=1)","unique_receipts AS MATERIALIZED (SELECT * FROM (SELECT v.*,count(*) OVER (PARTITION BY i) AS match_count FROM verified_receipts v) counted WHERE match_count=1)");
 return sql;
}

let frozen:Frozen|undefined;
function load():Frozen{
 if(frozen)return frozen;
 const c=JSON.parse(pinned(CONTRACT,HASHES.contract)) as {schemaVersion:string;rows:Tuple[];pins:Pin[]};
 const s=JSON.parse(pinned(CHECKPOINT,HASHES.checkpoint)) as {schemaVersion:string;results:{rows:unknown[];totalRowCount:number;truncated:boolean}[]};
 const source=pinned(ROW_SQL,HASHES.sql);
 requireExact(c.schemaVersion==='mn-retained-acceptance-contract-v1'&&s.schemaVersion==='mn-retained-acceptance-readback-v1','schema');
 const expected=s.results[6].rows as PairRow[];
 requireExact(c.rows.length===2297&&c.pins.length===1074&&expected.length===2297&&s.results[6].truncated===false&&s.results[6].totalRowCount===2297,'frozen denominators');
 const meta=s.results[1].rows[0] as {observed_at:string};
 const start=source.indexOf('WITH pins AS MATERIALIZED (');
 const pm="jsonb_array_elements('",rm="jsonb_to_recordset('";
 const p0=source.indexOf(pm,start)+pm.length,p1=source.indexOf("'::jsonb) WITH ORDINALITY",p0);
 const r0=source.indexOf(rm,p1)+rm.length,r1=source.indexOf("'::jsonb) z(",r0);
 const end=source.lastIndexOf(';\nROLLBACK;');
 requireExact(start>=0&&p0>start&&p1>p0&&r0>p1&&r1>r0&&end>r1,'pinned SQL shape');
 const sqlPins=JSON.parse(source.slice(p0,p1).replaceAll("''","'")) as SqlPin[];
 const routeRows=JSON.parse(source.slice(r0,r1).replaceAll("''","'")) as SqlRoute[];
 const separator='\n), routes AS MATERIALIZED';
 const query=optimizeScopedQuery((source.slice(start,p0-1)+'$1'+source.slice(p1+1,r0-1)+'$2'+source.slice(r1+1,end)).replace(separator,'\n WHERE p.h IS NOT NULL'+separator));
 requireExact(query.includes('WHERE p.h IS NOT NULL')&&sqlPins.length===c.pins.length&&routeRows.length===c.rows.length,'query scope');
 const tuples=new Map(c.rows.map(x=>[x.key,x])),routes=new Map(routeRows.map(x=>[x.k,x]));
 requireExact(tuples.size===2297&&routes.size===2297&&new Set(expected.map(x=>x.canonical)).size===2297&&new Set(expected.map(x=>x.key)).size===2297,'unique keys');
 for(let i=0;i<c.pins.length;i++){const a=c.pins[i],b=sqlPins[i];requireExact(a.url===b.u&&a.sha256===b.h&&a.bytes===b.n&&a.batch===b.b&&a.bytes>0&&a.bytes<=MAX_ORIGINAL&&sha(a.sha256),'source pin parity');}
 const planned=new Map<string,number>();
 for(const t of c.rows){
  const r=routes.get(t.key);
  requireExact(r&&isDeepStrictEqual([r.d,r.j,r.b,r.m,r.canonical,r.detailPin,r.journalPin,r.proofInput,r.proofRow],[t.detailIndex,t.journalIndex,t.baseline,t.manifestListed,t.canonical,t.detail,t.journal,t.proofInput,t.proofRow]),'frozen route parity');
  const member=t.key.split(':')[0];requireExact(MEMBERS.has(member),'member scope');planned.set(member,(planned.get(member)??0)+1);
 }
 for(const r of expected){
  const t=tuples.get(r.key);
  requireExact(t&&isDeepStrictEqual([r.canonical,r.baseline,r.manifest_listed,r.detail_pin,r.journal_pin,r.proof_input,r.proof_row,r.detail_batch,r.journal_batch],[t.canonical,t.baseline,t.manifestListed,t.detail,t.journal,t.proofInput,t.proofRow,t.detailBatch,t.journalBatch]),'checkpoint route parity');
  for(const v of [r.detail_receipt,r.journal_receipt,r.detail_start_sha,r.detail_terminal_sha,r.journal_start_sha,r.journal_terminal_sha])requireExact(sha(v),'receipt or ledger digest');
 }
 frozen={pins:c.pins,tuples,expected,sqlPins,routes,query,observedAt:meta.observed_at,planned};
 return frozen;
}
export function isMinnesotaPairedMember(id:string){return MEMBERS.has(id);}
function scope(id:string,receipt?:string){
 requireExact(MEMBERS.has(id),'member scope');
 const f=load();
 let rows=f.expected.filter(r=>r.key.startsWith(id+':'));
 if(receipt!==undefined){requireExact(sha(receipt),'receipt scope');rows=rows.filter(r=>r.detail_receipt===receipt||r.journal_receipt===receipt).slice(0,1);}
 const routes=rows.map(r=>f.routes.get(r.key)!);
 const indexes=new Set(routes.flatMap(r=>[r.d,r.j]));
 // Keep the immutable ordinal indexing without transmitting unrelated pin metadata.
 const pins=f.sqlPins.map((p,i)=>indexes.has(i)?p:{});
 return {f,rows,routes,parameters:[JSON.stringify(pins),JSON.stringify(routes)]};
}
export function minnesotaPairedQuery(id:string,receipt?:string){
 const x=scope(id,receipt);
 return {sql:x.f.query,parameters:x.parameters,expectedCount:x.rows.length};
}
function exactRows(expected:readonly PairRow[],actual:readonly PairRow[]){
 requireExact(actual.length===expected.length,'unexpected paired row count');
 const keys=new Map(expected.map(x=>[x.key,x])),seen=new Set<string>();
 for(const r of actual){
  requireExact(!seen.has(r.key)&&keys.has(r.key)&&isDeepStrictEqual(r,keys.get(r.key)),'missing, duplicate or changed live receipt/route');
  seen.add(r.key);
 }
}
type Original={sourceUrl:string;bodySha:string;receiptSha:string;bytes:number;runId:string;startSha:string;terminalSha:string};
export type MinnesotaPairedVote={key:string;publisherPanel:string;bill:string;publisherDate:string;sessionKey:string;page:string;choice:'yea'|'nay';yeas:number;nays:number;question:string;outcome:string;printedPages:number[];namedDigest:string;contextDigest:string;baseline:boolean;priorSemantic:'prior-strong'|'reviewed-staged';sharedSource:boolean;aliasReview:string|null;layoutBlock:number|null;detail:Original;journal:Original};
function original(p:Pin,receiptSha:string,runId:string,startSha:string,terminalSha:string):Original{
 return {sourceUrl:p.url,bodySha:p.sha256,receiptSha,bytes:p.bytes,runId,startSha,terminalSha};
}
export function projectMinnesotaPairedVotes(id:string,actual:readonly PairRow[]){
 const {f,rows}=scope(id);
 exactRows(rows,actual);
 const votes=actual.map(r=>{
  const t=f.tuples.get(r.key)!;
  const [sessionKey,bill,publisherDate,page]=t.publisherPanel.split(':');
  return {key:t.canonical,publisherPanel:t.publisherPanel,bill,publisherDate,sessionKey,page,choice:t.choice,yeas:t.yeas,nays:t.nays,question:t.question,outcome:t.outcome,printedPages:t.printedPages,namedDigest:t.namedDigest,contextDigest:t.contextDigest,baseline:t.baseline,priorSemantic:t.priorSemantic,sharedSource:!t.manifestListed,aliasReview:t.aliasReview,layoutBlock:t.layoutBlock,
   detail:original(f.pins[t.detailIndex],r.detail_receipt,r.detail_run_id,r.detail_start_sha,r.detail_terminal_sha),
   journal:original(f.pins[t.journalIndex],r.journal_receipt,r.journal_run_id,r.journal_start_sha,r.journal_terminal_sha)} satisfies MinnesotaPairedVote;
 }).sort((a,b)=>b.publisherDate.localeCompare(a.publisherDate)||a.key.localeCompare(b.key));
 return {votes,planned:f.planned.get(id)!,checkpointObservedAt:f.observedAt,servingEligible:false as const,independentCertification:false as const};
}
async function primary(client:Client){
 const r=await client.query<{db:string;read_only:string;isolation:string;replica:boolean}>("SELECT current_database() AS db,current_setting('transaction_read_only') AS read_only,current_setting('transaction_isolation') AS isolation,pg_is_in_recovery() AS replica");
 requireExact(r.rows.length===1&&r.rows[0].db==='votepredict'&&r.rows[0].read_only==='on'&&r.rows[0].isolation==='repeatable read'&&r.rows[0].replica===false,'primary read-only binding');
}
// Caller must authorize owner first. No writes, external fetch or fallback to fixture.
export async function readMinnesotaPairedVotes(pool:Pick<Pool,'connect'>,id:string){
 if(!isMinnesotaPairedMember(id))return;
 const x=scope(id),client=await pool.connect();let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL statement_timeout='10s'");
  await primary(client);
  const r=await client.query<PairRow>(x.f.query,x.parameters);
  return projectMinnesotaPairedVotes(id,r.rows);
 }finally{try{if(begun)await client.query('ROLLBACK');}finally{client.release();}}
}
export function isMinnesotaPairedReceipt(id:string,receipt:string){
 return isMinnesotaPairedMember(id)&&sha(receipt)&&load().expected.some(r=>r.key.startsWith(id+':')&&(r.detail_receipt===receipt||r.journal_receipt===receipt));
}
// Caller already owns a bounded read-only transaction and owner auth.
// Recheck both sources of one member-specific accepted pair, not arbitrary blobs.
export async function selectMinnesotaPairedOriginal(client:Client,id:string,receipt:string){
 if(!isMinnesotaPairedReceipt(id,receipt))return;
 const x=scope(id,receipt);
 await primary(client);
 const r=await client.query<PairRow>(x.f.query,x.parameters);
 exactRows(x.rows,r.rows);
 const row=r.rows[0],t=x.f.tuples.get(row.key)!;
 const p=x.f.pins[row.detail_receipt===receipt?t.detailIndex:t.journalIndex];
 return {bodySha:p.sha256,receiptSha:receipt,bytes:p.bytes,mediaType:p.url.endsWith('.pdf')?'application/pdf' as const:'application/octet-stream' as const};
}
// The legacy key is the original canonical event key, not the retry publisher
// panel ordinal. Never suppress a different legacy vote by guessing at aliases.
export function withoutPairedLegacy<T extends {key:string}>(id:string,rows:readonly T[],paired:readonly MinnesotaPairedVote[]){
 const keys=new Set(paired.map(v=>v.key));
 return rows.filter(r=>{
  const key=r.key.replace(/^\d{4}-\d{4}:/,'');
  return !keys.has(key.startsWith(id+':')?key:id+':'+key);
 });
}

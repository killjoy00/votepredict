import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Offline only. The caller must obtain a genuine fresh primary read-only snapshot
// by executing the two pinned SQL queries together. This is not a source reader,
// admission command, deployment approval, or proof of independent certification.
export const ROOT='docs/evaluation/source-proof/';
export const CONTRACT_PATH=ROOT+'2027-mn-retained-acceptance-contract-20261213.json';
export const FIXTURE_PATH=ROOT+'2027-mn-retained-acceptance-checkpoint-20261213.json';
export const AGGREGATE_PATH=ROOT+'2027-mn-full-frozen-plan-exact-readback-20261213.sql';
export const ROW_PATH=ROOT+'2027-mn-full-frozen-plan-row-receipt-readback-20261213.sql';
const CONTRACT_SHA='09e7ca211e46158161590b6410fb38cdcf81ba7b';
const AGGREGATE_SHA='6fc47c845c950b5c193acbdb434ced7b68f09c90';
const ROW_SHA='41dc500359fcd18ab4297289bd3f469bd2b84bc1';
type Pin={batch:string;url:string;sha256:string;bytes:number;receipt:string|null;run:string|null};
type Tuple={key:string;canonical:string;publisherPanel:string;baseline:boolean;manifestListed:boolean;detail:number;journal:number;proofInput:number;proofRow:number;detailIndex:number;journalIndex:number;detailBatch:string;journalBatch:string;priorSemantic:'prior-strong'|'reviewed-staged';question:string;outcome:string;choice:string;yeas:number;nays:number;printedPages:number[];namedDigest:string;contextDigest:string;aliasReview:string|null;layoutBlock:number|null};
export type Contract={schemaVersion:string;aggregateSql:string;rowSql:string;pins:Pin[];rows:Tuple[];baseline:{key:string;canonical:string;detailPin:number;route:string}[];held:{key:string;reason:string}[];unresolved:{key:string;disposition:string}[];unresolvedCount:number};
type Batch={b:string;pins:number;expected_bytes:number;bodies:number;body_valid:number;receipt_urls:number;exact_pairs:number};
type Ledger={batch:string;day:string;run_id:string;state:string;auth:string;sha256:string;hash_valid:boolean;summary:null|{batch:string;targets:number;attempted:number;bytes:number;failed:number;rawBodiesRetained:number;previouslyArchived:number;newVotesInserted:number;servingEvidenceCreated:number}};
type DataRow=Record<string,unknown>;
export type Readback={schemaVersion:string;aggregateSql:string;rowSql:string;results:{rows:DataRow[];totalRowCount:number;truncated:boolean}[]};
function gitBlobSha(path:string){const b=readFileSync(path);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');}
export function loadContract():Contract{
 assert.equal(gitBlobSha(CONTRACT_PATH),CONTRACT_SHA,'contract blob');
 assert.equal(gitBlobSha(AGGREGATE_PATH),AGGREGATE_SHA,'aggregate SQL blob');
 assert.equal(gitBlobSha(ROW_PATH),ROW_SHA,'row SQL blob');
 return JSON.parse(readFileSync(CONTRACT_PATH,'utf8')) as Contract;
}
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const run=(v:unknown):v is string=>typeof v==='string'&&/^\d{1,20}:1$/.test(v);
const unique=<T>(values:T[],n:number,label:string)=>{assert.equal(values.length,n,label+' length');assert.equal(new Set(values).size,n,label+' distinct');};
const sum=(a:number[])=>a.reduce((x,y)=>x+y,0);
function calendarDay(day:unknown):day is string{
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
 const date=new Date(day+'T00:00:00Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;
}
function snapshotTime(value:unknown){
 assert(typeof value==='string','snapshot timestamp');
 // Require an unambiguous instant. Accept ISO timestamps and PostgreSQL UTC offsets.
 const m=/^(\d{4}-\d{2}-\d{2})[T ]((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?)(Z|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)$/.exec(value);
 assert(m&&calendarDay(m[1]),'snapshot timestamp');
 const offset=m[3].length===3?m[3]+':00':m[3];
 const instant=new Date(m[1]+'T'+m[2]+offset);
 assert(Number.isFinite(instant.getTime()),'snapshot timestamp');
 return instant;
}
const members=['15393','15496','15524'];
export function checkReadback(c:Contract,s:Readback){
 assert.equal(c.schemaVersion,'mn-retained-acceptance-contract-v1');
 assert.equal(c.aggregateSql,AGGREGATE_SHA);assert.equal(c.rowSql,ROW_SHA);
 assert.equal(s.schemaVersion,'mn-retained-acceptance-readback-v1');
 assert.equal(s.aggregateSql,c.aggregateSql);assert.equal(s.rowSql,c.rowSql);
 unique(c.rows.map(x=>x.key),2297,'frozen keys');
 unique(c.rows.map(x=>x.canonical),2297,'canonical keys');
 unique(c.rows.map(x=>x.key.split(':')[0]+':'+x.publisherPanel),2297,'member/publisher panel');
 unique(c.pins.map(x=>x.url),1074,'source URLs');
 unique(c.baseline.map(x=>x.key),533,'baseline keys');
 unique([...c.rows,...c.held,...c.unresolved].map(x=>x.key),3042,'complete partition');
 assert.equal(c.held.length,605);assert.equal(c.unresolved.length,140);assert.equal(c.unresolvedCount,140);
 assert.equal(c.rows.filter(x=>x.priorSemantic==='prior-strong').length,2044);
 assert.equal(c.rows.filter(x=>x.priorSemantic==='reviewed-staged').length,253);
 assert.equal(c.rows.filter(x=>x.baseline).length,388);
 const baselineMap=new Map(c.baseline.map(x=>[x.key,x]));
 const heldKeys=new Set(c.held.map(x=>x.key));
 const unresolvedKeys=new Set(c.unresolved.map(x=>x.key));
 const planned=new Map(c.rows.map(x=>[x.key,x]));
 for(const x of c.rows){
   assert(members.includes(x.key.split(':')[0]));assert.equal(x.baseline,baselineMap.has(x.key));
   assert.equal(x.canonical,baselineMap.get(x.key)?.canonical??x.key);
   assert.equal(c.pins[x.detailIndex].batch,x.detailBatch);assert.equal(c.pins[x.journalIndex].batch,x.journalBatch);
   assert(x.question.trim()&&x.outcome.trim()&&['yea','nay'].includes(x.choice));assert(hash(x.namedDigest)&&hash(x.contextDigest));
   assert(Number.isInteger(x.yeas)&&Number.isInteger(x.nays)&&x.yeas>=0&&x.nays>=0&&x.yeas+x.nays>0);
   assert(x.printedPages.length===2&&x.printedPages.every(Number.isInteger));
 }
 for(const x of c.baseline){
   assert.equal(c.pins[x.detailPin].batch,'existing-detail');
   assert.equal(x.route==='routed',planned.has(x.key));
   assert(planned.has(x.key)||heldKeys.has(x.key)||unresolvedKeys.has(x.key));
 }
 assert.equal(s.results.length,7,'readback statements');
 for(const result of s.results){assert.equal(result.truncated,false,'no truncated result');assert.equal(result.rows.length,result.totalRowCount,'readback count');}
 assert.equal(s.results[0].rows.length,0);
 const single=(i:number)=>{assert.equal(s.results[i].rows.length,1);return s.results[i].rows[0];};
 const meta=single(1),daily=single(2);
 assert.equal(meta.read_only,'on');assert.equal(meta.isolation,'repeatable read');assert.equal(meta.replica,false);assert.equal(meta.db,'votepredict');
 assert(typeof meta.observed_at==='string','snapshot timestamp');
 const observed=snapshotTime(meta.observed_at);
 assert(typeof daily.chicago_day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(daily.chicago_day));
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(observed);
 const part=(name:string)=>parts.find(x=>x.type===name)?.value;
 assert.equal(daily.chicago_day,[part('year'),part('month'),part('day')].join('-'));
 assert(typeof daily.starts==='number'&&Number.isInteger(daily.starts)&&daily.starts>=0&&daily.starts<=10);
 assert.equal(daily.unreconciled,0);assert.equal(single(4).hash_valid_predecessor_events,4);assert.equal(single(5).granted_archive_locks,0);
 const census=s.results[3].rows;
 assert(census.every(x=>['batch','ledger','pair_coverage'].includes(String(x.section))),'unexpected census section');
 const batches=census.filter(x=>x.section==='batch').map(x=>x.result as Batch);
 const ledgers=census.filter(x=>x.section==='ledger').map(x=>x.result as Ledger);
 const pairCounts=census.filter(x=>x.section==='pair_coverage').map(x=>x.result as DataRow);
 assert.equal(pairCounts.length,1);
 const pinBatches=new Map<string,Pin[]>();
 for(const p of c.pins){assert(hash(p.sha256)&&Number.isInteger(p.bytes)&&p.bytes>0);const xs=pinBatches.get(p.batch)??[];xs.push(p);pinBatches.set(p.batch,xs);}
 unique(batches.map(x=>x.b),pinBatches.size,'batch census');
 const full=new Set<string>();
 const existingRuns=new Set(c.pins.filter(p=>p.batch==='existing-detail').map(p=>p.run));
 const startsByDay=new Map<string,number>();
 const terminalByBatch=new Map<string,{start:Ledger;terminal:Ledger}>();
 for(const batch of batches){
   const ps=pinBatches.get(batch.b);assert(ps,'unknown batch '+batch.b);
   assert.equal(batch.pins,ps.length);assert.equal(batch.expected_bytes,sum(ps.map(p=>p.bytes)));
   assert(batch.exact_pairs===0||batch.exact_pairs===ps.length,'partial batch '+batch.b);
   for(const v of [batch.bodies,batch.body_valid,batch.receipt_urls])assert.equal(v,batch.exact_pairs,'inexact batch '+batch.b);
   const events=ledgers.filter(e=>e.batch===batch.b);
   if(batch.exact_pairs===0){assert.equal(events.length,0,'unexpected event '+batch.b);continue;}
   full.add(batch.b);
   if(batch.b==='existing-detail'){assert.equal(events.length,0);continue;}
   assert.equal(events.length,2,'ledger event count '+batch.b);
   const start=events.find(e=>e.state==='started'),terminal=events.find(e=>e.state==='completed');assert(start&&terminal,'terminal success required '+batch.b);
   for(const e of events){assert(e.hash_valid===true&&hash(e.sha256)&&run(e.run_id));assert.equal(e.auth,'existing-protected-neon-role-switch');}
   assert.equal(start.run_id,terminal.run_id);assert.equal(start.day,terminal.day);assert.notEqual(start.sha256,terminal.sha256);
   // The census covers only the planned batches. Other starts can count toward the daily total.
   assert(!existingRuns.has(start.run_id),'planned batch reused an existing detail run');
   assert(calendarDay(start.day),'invalid ledger day');
   assert(start.day<=daily.chicago_day,'ledger day after snapshot');
   const count=(startsByDay.get(start.day)??0)+1;
   assert(count<=(start.day===daily.chicago_day?daily.starts:10),'ledger starts exceed daily count');
   startsByDay.set(start.day,count);
   assert.equal(start.summary,null);
   const t=terminal.summary;assert(t,'terminal summary');
   assert.equal(t.batch,batch.b);assert.equal(t.targets,ps.length);assert.equal(t.attempted,ps.length);assert.equal(t.rawBodiesRetained,ps.length);
   assert.equal(t.bytes,batch.expected_bytes);assert.equal(t.failed,0);assert.equal(t.previouslyArchived,0);assert.equal(t.newVotesInserted,0);assert.equal(t.servingEvidenceCreated,0);
   terminalByBatch.set(batch.b,{start,terminal});
 }
 assert.equal(ledgers.length,terminalByBatch.size*2,'orphan ledger');
 unique(ledgers.map(x=>x.sha256),ledgers.length,'ledger hashes');
 unique([...terminalByBatch.values()].map(x=>x.start.run_id),terminalByBatch.size,'ledger run IDs');
 assert(full.has('existing-detail'));
 for(const [b] of pinBatches)if(b.includes('journal')||b.startsWith('supplemental-original-')||b.startsWith('additional-mn-original-'))assert(full.has(b),'all journals must be terminal');
 let gap=false;
 for(let i=1;i<=9;i++){const b='mn-detail-original-'+i;if(!full.has(b))gap=true;else assert(!gap,'detail sequence gap');}
 const expected=c.rows.filter(x=>full.has(x.detailBatch)&&full.has(x.journalBatch));
 const expectedKeys=new Set(expected.map(x=>x.key));
 const rows=s.results[6].rows;
 unique(rows.map(x=>x.key),expected.length,'actual paired keys');
 unique(rows.map(x=>x.canonical),expected.length,'actual canonical keys');
 // Pre-existing detail runs are outside the batch census. Each run still has one
 // start and terminal event, including historical partial failures.
 const eventsByRun=new Map<string,string>();
 const runByEvent=new Map<string,string>();
 function bindEvents(runId:string,start:string,terminal:string){
   const pair=start+':'+terminal;
   const previous=eventsByRun.get(runId);
   assert(previous===undefined||previous===pair,'inconsistent ledger events for run');
   eventsByRun.set(runId,pair);
   for(const digest of [start,terminal]){
     const owner=runByEvent.get(digest);
     assert(owner===undefined||owner===runId,'ledger event reused across runs');
     runByEvent.set(digest,runId);
   }
 }
 for(const {start,terminal} of terminalByBatch.values())bindEvents(start.run_id,start.sha256,terminal.sha256);
 const pinBindings=new Map<number,string>();
 const receiptPins=new Map<string,number>();
 function bind(index:number,receipt:unknown,runId:unknown,start:unknown,terminal:unknown){
   assert(hash(receipt)&&hash(start)&&hash(terminal)&&run(runId),'receipt/ledger binding shape');assert.notEqual(start,terminal);
   const p=c.pins[index];assert(p);
   if(p.batch==='existing-detail'){assert.equal(receipt,p.receipt);assert.equal(runId,p.run);}
   else{const e=terminalByBatch.get(p.batch);assert(e);assert.equal(runId,e.start.run_id);assert.equal(start,e.start.sha256);assert.equal(terminal,e.terminal.sha256);}
   bindEvents(runId,start,terminal);
   const binding=[receipt,runId,start,terminal].join(':');
   if(pinBindings.has(index))assert.equal(pinBindings.get(index),binding,'inconsistent source receipt');else pinBindings.set(index,binding);
   if(receiptPins.has(receipt))assert.equal(receiptPins.get(receipt),index,'receipt used for different source');else receiptPins.set(receipt,index);
 }
 for(const x of rows){
   assert(typeof x.key==='string'&&expectedKeys.has(x.key),'unplanned or premature row');
   const e=planned.get(x.key);assert(e);
   assert.deepEqual([x.canonical,x.baseline,x.manifest_listed,x.detail_pin,x.journal_pin,x.proof_input,x.proof_row,x.detail_batch,x.journal_batch],
     [e.canonical,e.baseline,e.manifestListed,e.detail,e.journal,e.proofInput,e.proofRow,e.detailBatch,e.journalBatch],'row tuple '+x.key);
   bind(e.detailIndex,x.detail_receipt,x.detail_run_id,x.detail_start_sha,x.detail_terminal_sha);
   bind(e.journalIndex,x.journal_receipt,x.journal_run_id,x.journal_start_sha,x.journal_terminal_sha);
 }
 const baseline=expected.filter(x=>x.baseline).length,listed=expected.filter(x=>x.manifestListed).length;
 assert.deepEqual(pairCounts[0],{planned:2297,baseline,expanded:expected.length-baseline,exact_pairs:expected.length,shared_review:expected.length-listed,manifest_listed:listed},'aggregate and row parity');
 const byMember=Object.fromEntries(members.map(id=>{const m=expected.filter(x=>x.key.startsWith(id+':'));return[id,{paired:m.length,baseline:m.filter(x=>x.baseline).length,expanded:m.filter(x=>!x.baseline).length}];}));
 return {status:'PASS_RETAINED_PAIR_PROOF_ALIGNMENT_ONLY',observedAt:meta.observed_at,chicagoDay:daily.chicago_day,starts:daily.starts,paired:expected.length,pendingPairs:2297-expected.length,baselinePaired:baseline,baselineWithheld:533-baseline,expandedPaired:expected.length-baseline,manifestListed:listed,sharedReview:expected.length-listed,priorStrong:expected.filter(x=>x.priorSemantic==='prior-strong').length,priorReviewedStaged:expected.filter(x=>x.priorSemantic==='reviewed-staged').length,byMember,positiveHeld:605,unresolvedHeld:140,activationAllowed:false,servingEligible:false,canonicalWriteAllowed:false,independentCertification:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const input=process.argv[2];assert(input,'usage: node --import tsx scripts/check-2027-mn-retained-acceptance.ts <readback.json>');const c=loadContract();const s=JSON.parse(readFileSync(input,'utf8')) as Readback;console.log(JSON.stringify(checkReadback(c,s),null,2));}
 catch(e){console.error('MN acceptance check blocked:',e instanceof Error?e.message:String(e));process.exitCode=1;}
}

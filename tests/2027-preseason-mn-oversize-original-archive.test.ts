import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {ARCHIVE_MARKER} from '../src/operations/2027-preseason-existing-neon-archive';
import {governmentArchiveTerminalEvent,historicalArchiveBatch,PRESEASON_LIMITS,validateArchiveDailySlot} from '../src/operations/2027-preseason-evidence-archive';
import {archiveMnOversizeBatch,captureMnOversizeOriginal,MN_OVERSIZE_MARKER,MN_OVERSIZE_PLAN_FILE,parseMnOversizePlan,selectMnOversizeBatch} from '../src/operations/2027-preseason-mn-oversize-original-archive';
const raw=readFileSync('docs/evaluation/source-proof/'+MN_OVERSIZE_PLAN_FILE,'utf8');
const plan=parseMnOversizePlan(raw);
const [group]=plan.groups;
const batch=group.id;
const pdf=plan.pins[group.indices[0]];
const literal='VOTEPREDICT_PRESEASON_BATCH='+batch;
const event=(...lines:string[])=>({head_commit:{message:lines.join('\n')}});
const budget=()=>({started:Date.now(),requests:0,bytes:0});
const noDns=async()=>undefined;
const noFetch:typeof fetch=async()=>{throw Error('unexpected fetch');};
const response=(body:Uint8Array<ArrayBuffer>|ReadableStream<Uint8Array<ArrayBuffer>>,headers:HeadersInit={'content-type':'application/pdf'},url=pdf.url)=>{
 const r=new Response(body,{headers});Object.defineProperty(r,'url',{value:url});return r;
};

test('oversize exception is a fixed, distinct 586-vote cohort and four bounded groups',()=>{
 assert.equal(PRESEASON_LIMITS.maxPageBytes,2*1024*1024);
 assert.equal(PRESEASON_LIMITS.maxBytes,32*1024*1024);
 assert.equal(plan.rows.length,586);
 assert.equal(plan.rows.filter(r=>r.baseline).length,143);
 assert.equal(plan.pins.filter(s=>s.kind==='journal'&&s.retain).length,27);
 assert.equal(plan.pins.filter(s=>s.kind==='detail'&&s.retain).length,33);
 assert.equal(plan.pins.filter(s=>s.kind==='detail'&&!s.retain).length,70);
 assert.deepEqual(plan.groups.map(g=>g.indices.length),[12,13,18,17]);
 assert.deepEqual(plan.groups.map(g=>g.bytes),[25064703,25052739,25049703,24998991]);
 assert.equal(Math.max(...plan.pins.map(p=>p.bytes)),11263785);
 assert.ok(Object.isFrozen(group.indices));
 assert.throws(()=>parseMnOversizePlan(raw.replace('11263785','11263786')),/PLAN_PIN/);
});
test('only one exact push selector and matching approval markers can select this lane',()=>{
 const markers=[ARCHIVE_MARKER,MN_OVERSIZE_MARKER,literal];
 assert.equal(selectMnOversizeBatch('push',event('Separate reviewed activation',...markers)),batch);
 assert.equal(selectMnOversizeBatch('push',event('Prepare Minnesota draft')),null);
 assert.equal(selectMnOversizeBatch('push',event(ARCHIVE_MARKER,'VOTEPREDICT_PRESEASON_BATCH=mn-detail-original-1')),null);
 for(const bad of [
  event(MN_OVERSIZE_MARKER,literal),event(ARCHIVE_MARKER,literal),event(...markers,literal),event(...markers,'VOTEPREDICT_PRESEASON_HOUSE6_EXACT_RETRY_V1'),
  event(...markers,MN_OVERSIZE_MARKER),event(ARCHIVE_MARKER,MN_OVERSIZE_MARKER,literal+'=another'),
  event(ARCHIVE_MARKER,MN_OVERSIZE_MARKER,'VOTEPREDICT_PRESEASON_BATCH=mn-oversize-original-5')
 ])assert.throws(()=>selectMnOversizeBatch('push',bad),/APPROVAL/);
 assert.throws(()=>selectMnOversizeBatch('workflow_dispatch',{inputs:{archive_batch:batch}}),/APPROVAL/);
 assert.throws(()=>selectMnOversizeBatch('pull_request',event(...markers)),/APPROVAL/);
});
test('only pinned, acquired in this group URLs can reach the network',async()=>{
 assert.equal(pdf.kind,'journal');
 for(const url of ['https://www.house.mn.gov/cco/journals/2017-18/J0000000.pdf',plan.pins[plan.groups[1].indices[0]].url,plan.pins.find(p=>!p.retain)!.url]){
  await assert.rejects(captureMnOversizeOriginal(plan,batch,url,budget(),noFetch,noDns),/SOURCE_SCOPE/);
 }
 await assert.rejects(captureMnOversizeOriginal({...plan},batch,pdf.url,budget(),noFetch,noDns),/BATCH_SCOPE/);
 const b=budget();b.started-=180001;
 await assert.rejects(captureMnOversizeOriginal(plan,batch,pdf.url,b,noFetch,noDns),/BUDGET/);
});
test('rejects changed URL, MIME, encoding, length, and changed bytes',async()=>{
 for(const r of [
  response(new Uint8Array(),{'content-type':'text/html'}),
  response(new Uint8Array(),{'content-type':'application/pdf','content-encoding':'gzip'}),
  response(new Uint8Array(),{'content-type':'application/pdf','content-length':String(pdf.bytes+1)}),
  response(new Uint8Array(),{'content-type':'application/pdf'},pdf.url+'?different=1')
 ])await assert.rejects(captureMnOversizeOriginal(plan,batch,pdf.url,budget(),async()=>r,noDns),/HTTP_PIN/);
 const changed=new Uint8Array(pdf.bytes);
 changed.set(Buffer.from('%PDF-'));
 await assert.rejects(captureMnOversizeOriginal(plan,batch,pdf.url,budget(),async(_url,init)=>{
  assert.equal(init?.redirect,'error');assert.equal(init?.credentials,'omit');
  assert.equal(new Headers(init?.headers).get('accept-encoding'),'identity');
  return response(changed,{'content-type':'application/pdf','content-length':String(pdf.bytes)});
 },noDns),/FINGERPRINT/);
});
test('enforces exact per-pin streaming max even without a Content-Length header',async()=>{
 let cancelled=false;
 const body=new ReadableStream<Uint8Array<ArrayBuffer>>({
  start(controller){controller.enqueue(new Uint8Array(pdf.bytes+1));},
  cancel(){cancelled=true;}
 });
 await assert.rejects(captureMnOversizeOriginal(plan,batch,pdf.url,budget(),async()=>response(body),noDns),/SIZE/);
 assert.ok(cancelled);
});
test('incomplete or early archive fails before any DB query; historical limits and no serving writes remain',async()=>{
 const db={query:async()=>{throw Error('unexpected query');}};
 await assert.rejects(archiveMnOversizeBatch(db,plan,batch,'2026-12-15','100:1',[],budget()),/ARCHIVE_SCOPE/);
 assert.equal(historicalArchiveBatch(batch),true);
 assert.equal(historicalArchiveBatch('mn-oversize-original-5'),false);
 for(const row of [{day:'2026-12-15',starts:10,unreconciled:0},{day:'2026-12-15',starts:1,unreconciled:1}]){
  assert.throws(()=>validateArchiveDailySlot(batch,row.day,row),/daily slot/);
 }
 const summary={batch,targets:12,rawBodiesRetained:12,previouslyArchived:0,failed:0,newVotesInserted:0,servingEvidenceCreated:0};
 assert.equal(governmentArchiveTerminalEvent('100:1','2026-12-15',summary).state,'completed');
 assert.throws(()=>governmentArchiveTerminalEvent('100:1','2026-12-15',{...summary,newVotesInserted:1}),/terminal summary/);
});

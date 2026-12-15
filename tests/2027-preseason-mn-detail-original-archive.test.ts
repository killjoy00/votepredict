import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {parseMnDetailPlan,selectMnDetailBatch,captureMnDetailOriginal,archiveMnDetailBatch,MN_DETAIL_MARKER} from '../src/operations/2027-preseason-mn-detail-original-archive';
import {PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,MN_DETAIL_SOURCE_LIMIT,governmentArchiveTerminalEvent,validateArchiveDailySlot} from '../src/operations/2027-preseason-evidence-archive';
import {ARCHIVE_MARKER} from '../src/operations/2027-preseason-existing-neon-archive';
import {STATE_ORIGINAL_RECEIPT_TYPE} from '../src/operations/2027-preseason-state-original-archive';
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
const raw=read('2027-minnesota-frozen-detail-priority-packets-20261213.json');
const frozen=JSON.parse(read('2027-state-original-acquisition-plan-20261205.json')).batches;
const groups=parseMnDetailPlan(raw,frozen);
test('exact 654 Minnesota-only frozen detail pins, nine bounded groups, unchanged ordinary limits',()=>{
 assert.equal(MN_DETAIL_SOURCE_LIMIT,75);assert.equal(PRESEASON_LIMITS.sources,29);
 assert.deepEqual(groups.map(b=>[b.entries.length,b.bodyBytes,b.manifestKeys,b.sharedKeys]),[[75,9011673,517,69],[75,7445694,201,39],[75,6850846,150,0],[75,6907606,106,43],[75,6604319,75,0],[75,6578629,75,0],[75,6854455,70,56],[75,6814236,0,185],[54,4743874,0,64]]);
 assert.equal(groups.flatMap(b=>b.entries).length,654);
 assert.equal(new Set(groups.flatMap(b=>b.entries.map(e=>e.source.bodySha256))).size,654);
 assert.ok(groups.every(b=>b.entries.every(e=>e.source.target.kind==='mn')));
 assert.throws(()=>parseMnDetailPlan(raw+' ',frozen),/PLAN_PIN/);
 const bad=structuredClone(frozen);const p=bad.flatMap((b:typeof frozen[number])=>b.sources).find((p:typeof groups[number]['entries'][number]['source'])=>p.target.sourceUrl===groups[0].entries[0].source.target.sourceUrl);p.bodySha256='a'.repeat(64);
 assert.throws(()=>parseMnDetailPlan(raw,bad),/FROZEN_PIN/);
});
test('explicit exact push marker only, never mixed or ordinary enlarged batch',()=>{
 const msg=ARCHIVE_MARKER+'\nVOTEPREDICT_PRESEASON_BATCH=mn-detail-original-1\n'+MN_DETAIL_MARKER;
 const event=(message:string)=>({head_commit:{message}});
 assert.equal(selectMnDetailBatch('push',event(msg)),'mn-detail-original-1');
 for(const m of [msg.replace(MN_DETAIL_MARKER,''),msg.replace(ARCHIVE_MARKER,''),msg.replace('original-1','original-10'),msg+'\n'+MN_DETAIL_MARKER,msg+'\nVOTEPREDICT_PRESEASON_BATCH=state-original-1',msg+'\nVOTEPREDICT_OLSON_GAMBLING_CLOSEOUT_20261213',msg+'\nVOTEPREDICT_PRESEASON_SUPPLEMENTAL_ORIGINAL_V1',msg+'\nVOTEPREDICT_PRESEASON_ADDITIONAL_MN_ORIGINAL_V1',msg+'\nVOTEPREDICT_GAMBLING_FINANCE_READONLY_V1'])assert.throws(()=>selectMnDetailBatch('push',event(m)),/MN_DETAIL_APPROVAL/);
 assert.throws(()=>selectMnDetailBatch('workflow_dispatch',{inputs:{archive:true,archive_batch:'mn-detail-original-1'}}),/MN_DETAIL_APPROVAL/);
 const summary={batch:'mn-detail-original-1',targets:75,rawBodiesRetained:75,previouslyArchived:0,failed:0,newVotesInserted:0,servingEvidenceCreated:0};
 assert.doesNotThrow(()=>governmentArchiveTerminalEvent('123:1','2026-12-13',summary));
 for(const batch of ['supplemental-original-1','additional-mn-original-1','state-original-1','government-house-1'])assert.throws(()=>governmentArchiveTerminalEvent('123:1','2026-12-13',{...summary,batch}));
 assert.throws(()=>governmentArchiveTerminalEvent('123:1','2026-12-13',{...summary,newVotesInserted:1}));
 assert.throws(()=>validateArchiveDailySlot('mn-detail-original-1','2026-12-13',{day:'2026-12-13',starts:10,unreconciled:0}));
 assert.throws(()=>validateArchiveDailySlot('mn-detail-original-1','2027-01-12',{day:'2027-01-12',starts:0,unreconciled:0}));
});
const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
// Use same counts/byte lengths as the exact group but synthetic distinct bodies.
const entries=structuredClone(groups[0].entries);
const bodies=entries.map((e,i)=>{const b=Buffer.alloc(e.source.bodyBytes,i+1);e.source.bodySha256=digest(b);return b;});
const batch={...groups[0],entries},approved=[batch,...groups.slice(1)];
test('75 simulated exact captures with original per-body, byte and time limits',async()=>{
 const budget={started:Date.now(),bytes:0,requests:0};let calls=0;
 const capture=async(e:typeof entries[number],i:number)=>captureMnDetailOriginal(e,batch,budget,(async()=>{calls++;const res=new Response(Uint8Array.from(bodies[i]),{status:200,headers:{'content-type':'text/html','content-length':String(bodies[i].length)}});Object.defineProperty(res,'url',{value:e.source.target.sourceUrl});return res;}) as typeof fetch,async()=>{});
 for(const [i,e] of entries.entries())await capture(e,i);
 assert.equal(calls,75);assert.equal(budget.requests,75);assert.equal(budget.bytes,9011673);
 await assert.rejects(capture(entries[0],0),/MN_DETAIL_BUDGET/);
 await assert.rejects(captureMnDetailOriginal({...entries[0],source:{...entries[0].source,bodySha256:'a'.repeat(64)}},batch,{started:Date.now(),bytes:0,requests:0},(async()=>{throw Error('unexpected request');}) as typeof fetch,async()=>{}),/MN_DETAIL_CAPTURE_SCOPE/);
});
test('75-source transaction retains originals and receipts only; prior receipt blocks every insert',async()=>{
 const captured=entries.map((entry,i)=>({entry,data:{raw:bodies[i],observedAt:new Date().toISOString()}})),budget={started:Date.now(),bytes:9011673,requests:75};
 let calls=0;const bad={query:async(sql:string)=>{assert.doesNotMatch(sql,/INSERT INTO/);return {rows:[[{day:'2026-12-13',starts:1,unreconciled:0},{ok:true},{bodies:0,receipts:1}][calls++]]};}} as unknown as Pick<PoolClient,'query'>;
 await assert.rejects(archiveMnDetailBatch(bad,batch,approved,'2026-12-13','123:1',captured,[],budget),/MN_DETAIL_PREVIOUSLY_RETAINED/);
 const stored=new Map<string,{body:Buffer,media:string}>();calls=0;
 const client={query:async(sql:string,params?:[string,Buffer,string])=>{
  calls++;if(calls<=3)return {rows:[[{day:'2026-12-13',starts:1,unreconciled:0},{ok:true},{bodies:0,receipts:0}][calls-1]]};
  if(sql.startsWith('INSERT INTO evidence_content_blobs')){const [sha,b,media]=params!;assert.equal(digest(b),sha);stored.set(sha,{body:b,media});return {rows:[]};}
  assert.match(sql,/SELECT sha256,media_type/);const sha=params![0],v=stored.get(sha)!;return {rows:[{sha256:sha,media_type:v.media,bytes:v.body.length,verified:true,accepted_at:new Date()}]};
 }} as unknown as Pick<PoolClient,'query'>;
 const result=await archiveMnDetailBatch(client,batch,approved,'2026-12-13','123:1',captured,[],budget);
 assert.equal(stored.size,152);assert.equal(result.summary.rawBodiesRetained,75);assert.equal(result.summary.newVotesInserted,0);assert.equal(result.summary.servingEvidenceCreated,0);
 const receipts=[...stored.values()].filter(v=>v.media===STATE_ORIGINAL_RECEIPT_TYPE).map(v=>JSON.parse(v.body.toString('utf8')));
 assert.equal(receipts.length,75);assert.ok(receipts.every(v=>v.servingEligible===false&&v.canonicalWriteAllowed===false&&v.modelWeight===0&&v.reviewRequired===true));
 const events=[...stored.values()].filter(v=>v.media===PRESEASON_EVENT_TYPE).map(v=>JSON.parse(v.body.toString('utf8')));
 assert.deepEqual(events.map(v=>v.state),['started','completed']);
});

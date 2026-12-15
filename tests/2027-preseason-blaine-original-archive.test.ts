import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import {ARCHIVE_MARKER} from '../src/operations/2027-preseason-existing-neon-archive';
import {BLAINE_BATCH,BLAINE_MARKER,blainePlan,parseBlainePlan,selectBlaineBatch,loadBlaineStage,archiveBlaineBatch} from '../src/operations/2027-preseason-blaine-original-archive';
import {historicalArchiveBatch,validateArchiveDailySlot,governmentArchiveTerminalEvent,PRESEASON_LIMITS,HISTORICAL_DAILY_BATCH_LIMIT} from '../src/operations/2027-preseason-evidence-archive';
const plan=blainePlan();
const selector='VOTEPREDICT_PRESEASON_BATCH='+BLAINE_BATCH;
const event=(...lines:string[])=>({head_commit:{message:lines.join('\n')}});
test('Blaine plan is only four pinned original bodies and exact review',()=>{
 assert.equal(plan.bytes,20368020);assert.equal(plan.pins.length,4);
 assert.deepEqual(plan.pins.map(p=>p.fileId),[4437,2727,2693,2752]);
 assert.equal(plan.pins.filter(p=>p.bytes>PRESEASON_LIMITS.maxPageBytes).length,1);
 assert.equal(PRESEASON_LIMITS.maxPageBytes,2097152);assert.equal(PRESEASON_LIMITS.maxBytes,33554432);
 const root='docs/evaluation/source-proof/';const c=readFileSync(root+'2027-gambling-blaine-ford-candidate-20261214.json'),r=readFileSync(root+'2027-gambling-blaine-ford-reviewed-20261214.json');
 assert.throws(()=>parseBlainePlan(Buffer.concat([c,Buffer.from('\n')]),r),/MANIFEST_PIN/);
 assert.throws(()=>parseBlainePlan(c,Buffer.concat([r,Buffer.from('\n')])),/MANIFEST_PIN/);
});
test('Blaine exact marked push only, same daily cap and zero serving writes',()=>{
 assert.equal(selectBlaineBatch('push',event(ARCHIVE_MARKER,BLAINE_MARKER,selector)),BLAINE_BATCH);
 assert.equal(selectBlaineBatch('push',event(ARCHIVE_MARKER,'VOTEPREDICT_PRESEASON_BATCH=gambling-original-2')),null);
 for(const lines of [[ARCHIVE_MARKER,selector],[ARCHIVE_MARKER,BLAINE_MARKER,selector,selector],[ARCHIVE_MARKER,BLAINE_MARKER,selector,'VOTEPREDICT_GAMBLING_ROLL_PREFLIGHT_V1'],[ARCHIVE_MARKER,BLAINE_MARKER,'VOTEPREDICT_PRESEASON_BATCH=blaine-municipal-original-2']])assert.throws(()=>selectBlaineBatch('push',event(...lines)),/APPROVAL/);
 assert.throws(()=>selectBlaineBatch('pull_request',event(ARCHIVE_MARKER,BLAINE_MARKER,selector)),/APPROVAL/);
 assert.throws(()=>selectBlaineBatch('workflow_dispatch',{inputs:{archive_batch:BLAINE_BATCH}}),/APPROVAL/);
 assert.equal(HISTORICAL_DAILY_BATCH_LIMIT,10);assert.ok(historicalArchiveBatch(BLAINE_BATCH));assert.ok(!historicalArchiveBatch('blaine-municipal-original-2'));
 validateArchiveDailySlot(BLAINE_BATCH,'2026-12-15',{day:'2026-12-15',starts:9,unreconciled:0});
 assert.throws(()=>validateArchiveDailySlot(BLAINE_BATCH,'2026-12-15',{day:'2026-12-15',starts:10,unreconciled:0}),/daily slot/);
 assert.throws(()=>validateArchiveDailySlot(BLAINE_BATCH,'2026-12-15',{day:'2026-12-15',starts:1,unreconciled:1}),/daily slot/);
 const summary={batch:BLAINE_BATCH,targets:4,rawBodiesRetained:4,previouslyArchived:0,failed:0,newVotesInserted:0,servingEvidenceCreated:0};
 assert.equal(governmentArchiveTerminalEvent('123:1','2026-12-15',summary).state,'completed');
 assert.throws(()=>governmentArchiveTerminalEvent('123:1','2026-12-15',{...summary,newVotesInserted:1}));
 assert.throws(()=>governmentArchiveTerminalEvent('123:1','2026-12-15',{...summary,servingEvidenceCreated:1}));
});
test('stage and capture inventory fail before SQL',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'blaine-stage-'));
 try{
  assert.throws(()=>loadBlaineStage(plan,dir),/STAGE_INVENTORY/);
  assert.throws(()=>loadBlaineStage({...plan},dir),/PLAN_SCOPE/);
  for(const p of plan.pins)writeFileSync(join(dir,p.name),'not original');
  writeFileSync(join(dir,'capture-manifest.json'),'{}');
  assert.throws(()=>loadBlaineStage(plan,dir),/STAGE_MANIFEST/);
  const db={query:async()=>{throw Error('unexpected SQL');}};
  await assert.rejects(archiveBlaineBatch(db,plan,'2026-12-15','1:1',[]),/ARCHIVE_SCOPE/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

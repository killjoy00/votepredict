import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {ARCHIVE_MARKER} from '../src/operations/2027-preseason-existing-neon-archive';
import {governmentArchiveTerminalEvent,historicalArchiveBatch,PRESEASON_LIMITS,validateArchiveDailySlot} from '../src/operations/2027-preseason-evidence-archive';
import {archiveGamblingBatch,loadGamblingBatch,parseGamblingCapture,selectGamblingBatch,GAMBLING_CAPTURE_FILE,GAMBLING_MARKER} from '../src/operations/2027-preseason-gambling-original-archive';
const raw=readFileSync('docs/evaluation/source-proof/'+GAMBLING_CAPTURE_FILE,'utf8');
const plan=parseGamblingCapture(raw);
const event=(...lines:string[])=>({head_commit:{message:lines.join('\n')}});
test('exact manifest partitions 17 original bytes into two bounded batches',()=>{
 assert.deepEqual(plan.groups.map(g=>[g.pins.length,g.bytes]),[[2,31374970],[15,19406177]]);
 assert.equal(plan.groups.flatMap(g=>g.pins).filter(p=>p.bytes>PRESEASON_LIMITS.maxPageBytes).length,5);
 assert.equal(PRESEASON_LIMITS.maxPageBytes,2097152);
 assert.equal(PRESEASON_LIMITS.maxBytes,33554432);
 assert.ok(plan.groups.every(g=>Object.isFrozen(g.pins)));
 assert.throws(()=>parseGamblingCapture(raw.replace('28283947','28283948')),/MANIFEST_PIN/);
 assert.throws(()=>parseGamblingCapture(raw+'\n'),/MANIFEST_PIN/);
});
test('only the two marked exact main pushes select the gambling archive',()=>{
 for(const group of plan.groups){
  const selector='VOTEPREDICT_PRESEASON_BATCH='+group.id;
  assert.equal(selectGamblingBatch('push',event(ARCHIVE_MARKER,GAMBLING_MARKER,selector)),group.id);
  assert.throws(()=>selectGamblingBatch('push',event(ARCHIVE_MARKER,selector)),/APPROVAL/);
  assert.throws(()=>selectGamblingBatch('push',event(ARCHIVE_MARKER,GAMBLING_MARKER,selector,selector)),/APPROVAL/);
  assert.throws(()=>selectGamblingBatch('pull_request',event(ARCHIVE_MARKER,GAMBLING_MARKER,selector)),/APPROVAL/);
  assert.throws(()=>selectGamblingBatch('workflow_dispatch',{inputs:{archive_batch:group.id}}),/APPROVAL/);
 }
 assert.equal(selectGamblingBatch('push',event('ordinary documentation')),null);
 assert.equal(selectGamblingBatch('push',event(ARCHIVE_MARKER,'VOTEPREDICT_PRESEASON_BATCH=mn-detail-original-1')),null);
 assert.throws(()=>selectGamblingBatch('push',event(ARCHIVE_MARKER,GAMBLING_MARKER,'VOTEPREDICT_PRESEASON_BATCH=gambling-original-3')),/APPROVAL/);
});
test('shared ten-start cap, no extra slot and zero serving/model promotion',()=>{
 for(const {id} of plan.groups){
  assert.ok(historicalArchiveBatch(id));
  validateArchiveDailySlot(id,'2026-12-14',{day:'2026-12-14',starts:9,unreconciled:0});
  assert.throws(()=>validateArchiveDailySlot(id,'2026-12-14',{day:'2026-12-14',starts:10,unreconciled:0}),/daily slot/);
  assert.throws(()=>validateArchiveDailySlot(id,'2026-12-14',{day:'2026-12-14',starts:1,unreconciled:1}),/daily slot/);
  const summary={batch:id,targets:1,rawBodiesRetained:1,previouslyArchived:0,failed:0,newVotesInserted:0,servingEvidenceCreated:0};
  assert.equal(governmentArchiveTerminalEvent('100:1','2026-12-14',summary).state,'completed');
  assert.throws(()=>governmentArchiveTerminalEvent('100:1','2026-12-14',{...summary,newVotesInserted:1}));
  assert.throws(()=>governmentArchiveTerminalEvent('100:1','2026-12-14',{...summary,servingEvidenceCreated:1}));
 }
 assert.equal(historicalArchiveBatch('gambling-original-3'),false);
});
test('missing or altered artifact inventory and incomplete captures fail before SQL',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'gambling-artifact-test-'));
 try{
  const group=plan.groups[0];
  assert.throws(()=>loadGamblingBatch(plan,group.id,dir),/INVENTORY/);
  writeFileSync(join(dir,'capture-manifest.json'),'{}');
  for(const p of group.pins)writeFileSync(join(dir,p.name),'not an original');
  assert.throws(()=>loadGamblingBatch(plan,group.id,dir),/LENGTH/);
  assert.throws(()=>loadGamblingBatch({...plan},group.id,dir),/BATCH_SCOPE/);
  const db={query:async()=>{throw Error('unexpected query');}};
  await assert.rejects(archiveGamblingBatch(db,plan,group.id,'2026-12-14','100:1',[]),/ARCHIVE_SCOPE/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

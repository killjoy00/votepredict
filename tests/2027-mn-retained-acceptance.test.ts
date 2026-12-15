import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkReadback,loadContract,FIXTURE_PATH,type Readback} from '../scripts/check-2027-mn-retained-acceptance.js';

const c=loadContract();
const live=()=>JSON.parse(readFileSync(FIXTURE_PATH,'utf8')) as Readback;
test('actual 647-pair checkpoint and all frozen denominators',()=>{
 const out=checkReadback(c,live());
 assert.equal(out.paired,647);assert.equal(out.baselinePaired,388);assert.equal(out.priorStrong,542);assert.equal(out.priorReviewedStaged,105);assert.equal(out.sharedReview,143);
 assert.deepEqual(out.byMember,{'15393':{paired:159,baseline:17,expanded:142},'15496':{paired:391,baseline:330,expanded:61},'15524':{paired:97,baseline:41,expanded:56}});
 assert.equal(out.positiveHeld,605);assert.equal(out.unresolvedHeld,140);assert.equal(out.servingEligible,false);
});
test('negative controls fail closed',()=>{
 const cases:Array<(s:Readback)=>void>=[
  s=>{s.results[1].rows[0].read_only='off';},
  s=>{s.results[2].rows[0].unreconciled=1;},
  s=>{s.results[2].rows[0].starts=11;},
  s=>{s.results[4].rows[0].hash_valid_predecessor_events=3;},
  s=>{s.results[5].rows[0].granted_archive_locks=1;},
  s=>{s.results[6].truncated=true;},
  s=>{s.results[6].rows.pop();s.results[6].totalRowCount--;},
  s=>{s.results[6].rows[1]=s.results[6].rows[0];},
  s=>{s.results[6].rows[0].detail_pin=999999;},
  s=>{s.results[6].rows[0].proof_row=999999;},
  s=>{s.results[6].rows[0].detail_receipt='0'.repeat(64);},
  s=>{s.results[6].rows[0].journal_terminal_sha='0'.repeat(64);},
  s=>{const x=s.results[3].rows.find(x=>x.section==='pair_coverage')!; (x.result as Record<string,unknown>).exact_pairs=646;},
  s=>{const x=s.results[3].rows.find(x=>x.section==='ledger'&&(x.result as Record<string,unknown>).state==='completed')!;((x.result as Record<string,unknown>).summary as Record<string,unknown>).newVotesInserted=1;},
  s=>{s.rowSql='wrong';},
 ];
 for(const mutate of cases){const s=live();mutate(s);assert.throws(()=>checkReadback(c,s));}
});
test('snapshot requires a real calendar instant and changes Chicago days at local midnight',()=>{
 const s=live(),meta=s.results[1].rows[0],daily=s.results[2].rows[0];
 for(const invalid of ['2027-02-30T12:00:00Z','2026-12-13T17:00:00','2026-12-13T24:00:00Z']){
  meta.observed_at=invalid;
  assert.throws(()=>checkReadback(c,s),/snapshot timestamp/);
 }
 meta.observed_at='2026-12-14T05:59:59.999Z';
 assert.equal(checkReadback(c,s).chicagoDay,'2026-12-13');
 meta.observed_at='2026-12-14T06:00:00Z';
 assert.throws(()=>checkReadback(c,s));
 daily.chicago_day='2026-12-14';
 daily.starts=0;
 for(const stamp of ['2026-12-14T06:00:00Z','2026-12-14 06:00:00.123456+00','2026-12-14T00:00:00-06:00']){
  meta.observed_at=stamp;
  assert.equal(checkReadback(c,s).chicagoDay,'2026-12-14');
 }
});
test('ledger days and starts must fit the snapshot, allowing other batches in the daily total',()=>{
 const original=live();
 const daily=original.results[2].rows[0];
 const starts=original.results[3].rows.filter(r=>r.section==='ledger'&&(r.result as {state:string}).state==='started');
 assert.equal(starts.length,9);
 assert.equal(daily.starts,10);
 daily.starts=9;
 assert.equal(checkReadback(c,original).paired,647);
 daily.starts=8;
 assert.throws(()=>checkReadback(c,original),/ledger starts exceed daily count/);
 for(const day of ['2026-12-14','2026-11-31','',null]){
  const s=live();
  for(const row of s.results[3].rows){
   const event=row.result as {batch:string;day:unknown};
   if(row.section==='ledger'&&event.batch==='additional-mn-original-1')event.day=day;
  }
  assert.throws(()=>checkReadback(c,s),/ledger day/);
 }
});
test('existing details sharing a run must agree on both events across distinct receipts',()=>{
 for(const field of ['detail_start_sha','detail_terminal_sha']){
  const s=live(),rows=s.results[6].rows;
  const first=rows[0],other=rows.find(r=>r.detail_run_id===first.detail_run_id&&r.detail_receipt!==first.detail_receipt);
  assert(other);
  for(const row of rows)if(row.detail_receipt===other.detail_receipt)row[field]='f'.repeat(64);
  assert.throws(()=>checkReadback(c,s),/inconsistent ledger events for run/);
 }
 const s=live(),rows=s.results[6].rows;
 for(const row of rows)if(row.detail_run_id===rows[0].detail_run_id)row.detail_start_sha=rows[0].journal_start_sha;
 assert.throws(()=>checkReadback(c,s),/ledger event reused across runs/);
});
// These are intentionally synthetic future captures, not production claims.
function simulate(n:number){
 const s=live(),census=s.results[3].rows,rows=s.results[6].rows;
 const hash=(x:string)=>createHash('sha256').update('synthetic-test:'+x).digest('hex');
 const batch=(name:string)=>census.find(x=>x.section==='batch'&&(x.result as Record<string,unknown>).b===name)!.result as Record<string,unknown>;
 const event=(name:string,state:string)=>census.find(x=>x.section==='ledger'&&(x.result as Record<string,unknown>).batch===name&&(x.result as Record<string,unknown>).state===state)!.result as Record<string,unknown>;
 const lookup=new Map(c.rows.map(x=>[x.key,x]));
 const bindings=new Map<number,{receipt:unknown;run:unknown;start:unknown;terminal:unknown}>();
 for(const x of rows){const e=lookup.get(String(x.key))!;bindings.set(e.detailIndex,{receipt:x.detail_receipt,run:x.detail_run_id,start:x.detail_start_sha,terminal:x.detail_terminal_sha});bindings.set(e.journalIndex,{receipt:x.journal_receipt,run:x.journal_run_id,start:x.journal_start_sha,terminal:x.journal_terminal_sha});}
 const binding=(index:number)=>{const old=bindings.get(index);if(old)return old;const p=c.pins[index];assert.notEqual(p.batch,'existing-detail');const a=event(p.batch,'started'),b=event(p.batch,'completed');const x={receipt:hash('receipt:'+index),run:a.run_id,start:a.sha256,terminal:b.sha256};bindings.set(index,x);return x;};
 for(let i=1;i<=n;i++){
  const name='mn-detail-original-'+i,b=batch(name),runId=String(50000000000+i)+':1';
  for(const field of ['bodies','body_valid','receipt_urls','exact_pairs'])b[field]=b.pins;
  for(const state of ['started','completed'])census.push({section:'ledger',result:{day:'2026-12-14',batch:name,state,run_id:runId,auth:'existing-protected-neon-role-switch',sha256:hash(name+state),hash_valid:true,summary:state==='started'?null:{batch:name,targets:b.pins,attempted:b.pins,bytes:b.expected_bytes,failed:0,rawBodiesRetained:b.pins,previouslyArchived:0,newVotesInserted:0,servingEvidenceCreated:0}}});
  for(const e of c.rows.filter(x=>x.detailBatch===name)){const d=binding(e.detailIndex),j=binding(e.journalIndex);rows.push({key:e.key,canonical:e.canonical,baseline:e.baseline,manifest_listed:e.manifestListed,detail_pin:e.detail,journal_pin:e.journal,proof_input:e.proofInput,proof_row:e.proofRow,detail_batch:e.detailBatch,journal_batch:e.journalBatch,detail_receipt:d.receipt,detail_run_id:d.run,detail_start_sha:d.start,detail_terminal_sha:d.terminal,journal_receipt:j.receipt,journal_run_id:j.run,journal_start_sha:j.start,journal_terminal_sha:j.terminal});}
 }
 const p=census.find(x=>x.section==='pair_coverage')!.result as Record<string,unknown>;
 p.exact_pairs=rows.length;p.baseline=rows.filter(x=>x.baseline===true).length;p.expanded=rows.length-Number(p.baseline);p.manifest_listed=rows.filter(x=>x.manifest_listed===true).length;p.shared_review=rows.length-Number(p.manifest_listed);
 s.results[1].rows[0].observed_at='2026-12-14T18:00:00.000Z';s.results[2].rows[0].chicago_day='2026-12-14';s.results[2].rows[0].starts=n;
 s.results[3].totalRowCount=census.length;s.results[6].totalRowCount=rows.length;
 return s;
}
test('a planned batch cannot borrow an existing detail run even with matching event hashes',()=>{
 const s=simulate(1),rows=s.results[6].rows,old=rows.find(r=>r.detail_batch==='existing-detail')!;
 for(const r of rows)if(r.detail_batch==='mn-detail-original-1'){
  r.detail_run_id=old.detail_run_id;
  r.detail_start_sha=old.detail_start_sha;
  r.detail_terminal_sha=old.detail_terminal_sha;
 }
 for(const row of s.results[3].rows){
  const event=row.result as Record<string,unknown>;
  if(row.section==='ledger'&&event.batch==='mn-detail-original-1'){
   event.run_id=old.detail_run_id;
   event.sha256=event.state==='started'?old.detail_start_sha:old.detail_terminal_sha;
  }
 }
 assert.throws(()=>checkReadback(c,s),/reused an existing detail run/);
});
test('a prior day cannot contain more than ten planned starts',()=>{
 const s=simulate(2);
 for(const row of s.results[3].rows){
  if(row.section==='ledger')(row.result as {day:string}).day='2026-12-13';
 }
 assert.throws(()=>checkReadback(c,s),/ledger starts exceed daily count/);
});
test('all nine synthetic future checkpoints agree with frozen projections',()=>{
 const projections=[1233,1473,1623,1772,1847,1922,2048,2233,2297];
 for(let i=1;i<=9;i++){const out=checkReadback(c,simulate(i));assert.equal(out.paired,projections[i-1]);assert.equal(out.baselinePaired,388);assert.equal(out.activationAllowed,false);}
});

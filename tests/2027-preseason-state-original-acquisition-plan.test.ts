import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PRESEASON_LIMITS} from '../src/operations/2027-preseason-evidence-archive';
import {buildStateDiscoveryShards} from '../src/operations/2027-preseason-state-vote-discovery';
const root='docs/evaluation/source-proof/';
const read=(name:string)=>readFileSync(root+name,'utf8');
const plan=JSON.parse(read('2027-state-original-acquisition-plan-20261205.json'));
const indexed=buildStateDiscoveryShards(read('2027-incoming-michigan-house-journal-index-20261202.json'),read('2027-incoming-house-session-inventory-20261203.json')).flatMap(s=>s.targets);
test('proposed original queue covers the exact indexed additional sources without duplicates or activation',()=>{
 assert.equal(plan.ownerIssue,1697);assert.equal(plan.activationAllowed,false);assert.equal(plan.servingEligible,false);assert.equal(plan.canonicalWriteAllowed,false);assert.equal(plan.rawBodiesRetained,0);assert.equal(plan.newVotesInserted,0);
 const sources=plan.batches.flatMap((b:any)=>b.sources);
 assert.equal(sources.length,1002);assert.equal(plan.sourceHolds.length,11);
 const all=[...sources,...plan.sourceHolds].map((s:any)=>s.target);
 assert.equal(new Set(all.map((t:any)=>t.sourceUrl)).size,1013);
 assert.deepEqual(all.map((t:any)=>JSON.stringify(t)).sort(),indexed.map(t=>JSON.stringify(t)).sort());
 assert.equal(sources.filter((s:any)=>s.priority==='named').length,809);
 assert.equal(sources.filter((s:any)=>s.priority==='hold').length,57);
 assert.equal(sources.filter((s:any)=>s.priority==='no_named_choice').length,136);
 for(const s of sources){assert.match(s.bodySha256,/^[a-f0-9]{64}$/);assert.ok(s.bodyBytes>=300&&s.bodyBytes<=PRESEASON_LIMITS.maxPageBytes);}
 assert.equal(sources.reduce((n:number,s:any)=>n+s.candidates,0),3654);
 assert.equal(sources.reduce((n:number,s:any)=>n+s.held,0),160);
});
test('every proposed tranche respects existing source and byte limits, and named choices precede hold-only documents',()=>{
 assert.equal(plan.batches.length,35);
 let low=false,nameds=0;
 for(const b of plan.batches){
  assert.ok(b.sources.length>0&&b.sources.length<=PRESEASON_LIMITS.sources);
  assert.equal(b.bodyBytes,b.sources.reduce((n:number,s:any)=>n+s.bodyBytes,0));assert.ok(b.bodyBytes<=PRESEASON_LIMITS.maxBytes);
  assert.equal(b.candidates,b.sources.reduce((n:number,s:any)=>n+s.candidates,0));
  assert.equal(b.held,b.sources.reduce((n:number,s:any)=>n+s.held,0));
  for(const s of b.sources){if(s.priority!=='named')low=true;else{assert.equal(low,false);nameds++;}}
 }
 assert.equal(nameds,809);assert.equal(plan.batches.filter((b:any)=>b.sources.some((s:any)=>s.priority==='named')).length,28);
 assert.equal(plan.totals.existingFrozenBatches+plan.batches.length-plan.totals.remainingCalendarSlotsBeforeCutoff,6);
});

test('every planned fingerprint and count is traceable to actual keyless discovery',()=>{
 const names=['2027-olson-remaining-journal-discovery-20261205.json',...['01-07','08-14','15-21','22-29'].map(n=>'2027-minnesota-state-discovery-'+n+'-20261205.json'),'2027-state-vote-exception-discovery-20261205.json'];
 const receipts=new Map<string,any>();
 for(const n of names){const d=JSON.parse(read(n));for(const shard of d.shards)for(const row of shard.records){assert.ok(!receipts.has(row.target.sourceUrl));receipts.set(row.target.sourceUrl,{row,run:d.workflowRunId});}}
 assert.equal(receipts.size,1002);
 for(const b of plan.batches)for(const s of b.sources){
  const r=receipts.get(s.target.sourceUrl);assert.ok(r);assert.deepEqual(s.target,r.row.target);
  assert.equal(s.bodySha256,r.row.bodySha256);assert.equal(s.bodyBytes,r.row.bodyBytes);assert.equal(s.sourceRunId,r.run);
  assert.equal(s.candidates,r.row.namedChoiceCandidates);assert.equal(s.held,(r.row.holds?.length??0)+(r.row.locatorHolds?.length??0));
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root='docs/evaluation/source-proof/';
const read=(n:string)=>JSON.parse(readFileSync(root+n,'utf8'));
const idx=read('2027-olson-profile-integration-index-20261206.json');
const handoff=read('2027-olson-operator-reconciliation-20261207.json');
const plan=read('2027-state-original-acquisition-plan-20261205.json');
const floor=[0,1,2,3].flatMap(i=>read('2027-olson-profile-floor-'+i+'-20261206.json').rows);
const committee=read('2027-olson-profile-committee-20261206.json').rows;
const nochoice=read('2027-olson-profile-nonchoices-20261206.json').rows;
const pinned=read('2027-olson-reviewed-floor-rolls-20261205.json').reviewed;
test('preserve all named Michigan decisions, distinct event keys, and explicit nonchoice/date limits',()=>{
 assert.equal(idx.ownerIssue,1697);assert.equal(idx.lrlId,'15701');assert.equal(idx.servingEligible,false);
 assert.equal(floor.length,1504);assert.equal(committee.length,252);assert.equal(nochoice.length,28);
 const keys=new Set<string>(),journals=new Map<string,any>(idx.journals.map((j:any)=>[j.sourceUrl,j]));
 assert.equal(journals.size,188);
 for(const j of idx.journals)assert.equal(j.servingEligible,false);
 const counts=new Map<string,{floor:number;committee:number;nonchoice:number}>();
 for(const [family,rows] of [['floor',floor],['committee',committee],['nonchoice',nochoice]] as const){
  for(const row of rows){
   assert.ok(!keys.has(row.eventKey));keys.add(row.eventKey);
   const j=journals.get(row.sourceUrl);assert.ok(j);
   for(const field of ['bodySha256','bodyBytes','date','journalNumber','originalRetained','retentionReceipt'])assert.deepEqual(row[field],j[field]);
   assert.equal(row.servingEligible,false);
   assert.ok(row.firstPdfPage>=1&&row.lastPdfPage>=row.firstPdfPage&&row.lastPdfPage<=j.pdfPages);
   assert.ok(row.firstPrintedPage>0&&row.lastPrintedPage>=row.firstPrintedPage);
   const c=counts.get(row.sourceUrl)??{floor:0,committee:0,nonchoice:0};c[family]++;counts.set(row.sourceUrl,c);
   if(family==='nonchoice')assert.equal(row.choice,null);
   else {assert.ok(['yea','nay'].includes(row.choice));assert.ok(row.question&&row.outcome);assert.equal(row.lrlId,'15701');}
   if(family==='committee'){assert.equal(row.meetingDate,null);assert.equal(row.reportedDate,j.date);}
  }
 }
 assert.equal(keys.size,1784);
 for(const j of idx.journals){
  const c=counts.get(j.sourceUrl)??{floor:0,committee:0,nonchoice:0};
  assert.deepEqual(c,{floor:j.namedFloor,committee:j.committeeChoices,nonchoice:j.noNamedChoiceMarkers});
 }
 const f=new Map<string,any>(floor.map((r:any)=>[r.eventKey,r]));assert.equal(pinned.length,216);
 for(const p of pinned){
  const r=f.get('MI:House:'+p.date+':'+p.roll);assert.ok(r);
  for(const field of ['bill','choice','yeas','nays','question','outcome','firstPrintedPage','lastPrintedPage','bodySha256','bodyBytes'])assert.deepEqual(r[field],p[field]);
 }
});
test('archive handoff reuses existing frozen sources and explicitly holds eleven supplemental pins',()=>{
 assert.equal(handoff.ownerIssue,1697);assert.equal(handoff.servingEligible,false);assert.equal(handoff.canonicalWriteAllowed,false);assert.equal(handoff.modelWeight,0);
 const frozen=new Map<string,any>();for(const batch of plan.batches)for(const s of batch.sources)frozen.set(s.target.sourceUrl,{...s,batch:batch.id});
 const holds=new Map<string,any>(plan.sourceHolds.map((s:any)=>[s.target.sourceUrl,s]));
 const byUrl=new Map<string,any>(idx.journals.map((j:any)=>[j.sourceUrl,j]));
 const named=new Set<string>();let old=0,planned=0,supplement=0,pendingNamed=0,plannedNamed=0,supplementNamed=0;
 assert.equal(handoff.rows.length,188);assert.equal(new Set(handoff.rows.map((j:any)=>j.sourceUrl)).size,188);
 for(const j of handoff.rows){
  const prior=byUrl.get(j.sourceUrl);assert.ok(prior);
  for(const k of ['bodySha256','bodyBytes','originalRetained','namedFloor','committeeChoices','noNamedChoiceMarkers'])assert.equal(j[k],prior[k]);
  assert.equal(j.namedKeys.length,j.namedFloor+j.committeeChoices);
  for(const k of j.namedKeys){assert.ok(!named.has(k));named.add(k);}
  assert.equal(j.servingEligible,false);
  if(!j.originalRetained&&j.namedKeys.length)pendingNamed++;
  if(j.disposition==='REUSE_VERIFIED_RECEIPT'){old++;assert.equal(j.originalRetained,true);assert.ok(j.retentionReceipt);assert.ok(!frozen.has(j.sourceUrl));}
  else if(j.disposition==='EXISTING_FROZEN_BATCH'){planned++;const p=frozen.get(j.sourceUrl);assert.ok(p);assert.equal(p.bodySha256,j.bodySha256);assert.equal(p.bodyBytes,j.bodyBytes);assert.equal(p.batch,j.frozenBatch);if(j.namedKeys.length)plannedNamed++;}
  else{supplement++;assert.equal(j.disposition,'OPERATOR_REVIEW_SUPPLEMENT_REQUIRED');assert.ok(!frozen.has(j.sourceUrl));assert.equal(holds.get(j.sourceUrl)?.state,j.previousHold);if(j.namedKeys.length)supplementNamed++;}
 }
 assert.deepEqual([old,planned,supplement,pendingNamed,plannedNamed,supplementNamed,named.size],[9,168,11,155,153,2,1756]);
 assert.equal(handoff.supplement.length,11);
 for(const row of handoff.supplement)assert.deepEqual(row,handoff.rows.find((j:any)=>j.sourceUrl===row.sourceUrl));
 const appendix=handoff.rows.find((j:any)=>j.sourceState==='indexed_administrative_appendix_no_named_markers');
 assert.ok(appendix);assert.equal(appendix.journalNumber,104);assert.equal(appendix.originalRetained,false);assert.equal(appendix.retentionReceipt,null);assert.deepEqual(appendix.namedKeys,[]);
 assert.ok(!idx.archiveQueue.some((j:any)=>j.sourceUrl===appendix.sourceUrl));
 assert.equal(handoff.supplement.reduce((n:number,j:any)=>n+j.namedKeys.length,0),4);
 assert.equal(idx.archiveQueue.length,155);
 assert.deepEqual(idx.archiveQueue.map((j:any)=>j.sourceUrl).sort(),handoff.rows.filter((j:any)=>!j.originalRetained&&j.namedKeys.length).map((j:any)=>j.sourceUrl).sort());
});

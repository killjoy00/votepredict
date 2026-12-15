import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateExecutionQueue,QUEUE_PATH} from '../src/evidence/2027-gambling-finance-execution-plan.js';
import {validateFinanceResultCensus as check} from '../src/evidence/2027-gambling-finance-result-census.js';
const read=(p:string)=>readFileSync(p,'utf8');
const plan=validateExecutionQueue(read(QUEUE_PATH),read('docs/evaluation/source-proof/2027-preseason-roster-20261126.json'),read('docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json'));
const flags={reviewRequired:true,verifiedTransactions:0,positionInferenceAllowed:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
function fixture(){
 const current=plan.current.map((ts,i)=>({shard:i+1,reports:ts.length,readOnly:true,verifiedTransactions:0,results:ts.map(t=>({
  lrlId:t.lrlId,registration:t.registration,originalSha256:t.originalSha256,reportUrl:t.reportUrl,
  pageCount:1,blankPages:0,hits:[],...flags,
  contributionBlockReview:{pageCount:1,ambiguousPages:0,candidates:[],holds:[],completeCoverage:false,visualCertifications:0,...flags}
 }))}));
 const historical=plan.historical.map((gs,i)=>({shard:i+1,originals:gs.length,readOnly:true,verifiedTransactions:0,visualCertifications:0,results:gs.map(g=>({
  originalSha256:g.sha,status:'original_hash_rechecked',bytes:300,pages:g.pages.map(p=>({
   page:p.page,extraction:'layout_text_replayed',cachePresent:true,targets:p.targets.map(t=>({
    legacyRowKey:t.legacyRowKey,requiredReview:t.requiredReview,locatorDigestMatches:t.locators.length,candidateMatches:0,candidateLineSha256:null,visualReviewRequired:true
   }))
  }))
 }))}));
 return {current,historical};
}
test('complete synthetic result census is not verification or evidence of absence',()=>{
 const f=fixture(),r=check(plan,f.current,f.historical);
 assert.equal(r.current.reports,201);assert.equal(r.historical.originals,59);assert.equal(r.historical.pages,69);
 assert.equal(r.historical.keys,90);assert.equal(r.historical.lineDigestMatches,94);
 assert.equal(r.verifiedTransactions,0);assert.equal(r.productionAdmissionAllowed,false);
});
test('reject missing/duplicate shard and member/filing substitution',()=>{
 let f=fixture();f.current.pop();assert.throws(()=>check(plan,f.current,f.historical),/FINANCE_RESULT_CURRENT_SHARD/);
 f=fixture();f.current[1].shard=1;assert.throws(()=>check(plan,f.current,f.historical),/FINANCE_RESULT_CURRENT_SHARD/);
 f=fixture();f.current[0].results[0].lrlId=f.current[0].results[1].lrlId;assert.throws(()=>check(plan,f.current,f.historical),/FINANCE_RESULT_REPORT_ID/);
 f=fixture();f.current[0].results[0].originalSha256='0'.repeat(64);assert.throws(()=>check(plan,f.current,f.historical),/FINANCE_RESULT_REPORT_PIN/);
});
test('reject unsupported verified or serving claims',()=>{
 const f=fixture();f.current[0].results[0].contributionBlockReview.verifiedTransactions=1;
 assert.throws(()=>check(plan,f.current,f.historical),/FINANCE_RESULT_CANDIDATE_FLAGS/);
});
test('explicit original hold preserves all keys without claiming replay',()=>{
 const f=fixture();const g=plan.historical[0][0];
 const original={originalSha256:g.sha,status:'original_integrity_hold',pages:g.pages.map(p=>({page:p.page,keys:p.targets.map(t=>t.legacyRowKey)}))};
 const files:unknown[]=structuredClone(f.historical);
 const first=files[0] as {results:unknown[]};first.results[0]=original;
 const r=check(plan,f.current,files);assert.equal(r.historical.originalHolds,1);assert.equal(r.historical.keys,90);
 original.pages[0].keys.pop();assert.throws(()=>check(plan,f.current,files),/FINANCE_RESULT_HELD_KEYS/);
});
test('reject historical locator substitution, invented digest, excessive match count',()=>{
 let f=fixture();f.historical[0].results[0].pages[0].targets[0].legacyRowKey='0'.repeat(64);
 assert.throws(()=>check(plan,f.current,f.historical),/FINANCE_RESULT_HISTORY_KEY/);
 f=fixture();f.historical[0].results[0].pages[0].targets[0].candidateMatches=1;
 assert.throws(()=>check(plan,f.current,f.historical),/FINANCE_RESULT_HISTORY_TARGET/);
 f=fixture();f.historical[0].results[0].pages[0].targets[0].locatorDigestMatches=1000;
 assert.throws(()=>check(plan,f.current,f.historical),/FINANCE_RESULT_HISTORY_TARGET/);
});
test('committed member coverage includes all exact current pins and every historical key once',()=>{
 const report=JSON.parse(read('docs/evaluation/source-proof/2027-gambling-finance-member-coverage-preflight-20261207.json'));
 assert.equal(report.decision,'BLOCKED');assert.equal(report.members.length,201);
 assert.equal(report.totals.all.historyLeadKeys,269);assert.equal(report.totals.all.noHistoricalScreenMatch,115);
 assert.equal(report.totals.incoming.members,51);assert.equal(report.totals.returning.members,150);
 const targets=new Map(plan.current.flat().map(x=>[x.lrlId,x]));
 const currentIds=new Set<string>(),keys=new Set<string>(),located=new Set<string>();
 for(const m of report.members){
  assert.ok(!currentIds.has(m.lrlId));currentIds.add(m.lrlId);
  const t=targets.get(m.lrlId);assert.ok(t);assert.equal(m.seat,t.seat);assert.equal(m.cohort,t.cohort);
  for(const k of ['originalSha256','reviewSha256','validationSha256','reportUrl','bytes'] as const)assert.equal(m.current[k],t[k]);
  assert.equal(m.current.itemizedStatus,'not_scanned');assert.equal(m.historical.verifiedTransactions,0);assert.equal(m.positionInferenceAllowed,false);
  for(const k of [...m.historical.strictTextKeys,...m.historical.geometryHoldKeys,...m.historical.missingOriginalKeys]){assert.ok(!keys.has(k));keys.add(k);}
  for(const k of [...m.historical.strictTextKeys,...m.historical.geometryHoldKeys])located.add(k);
 }
 assert.equal(keys.size,269);assert.equal(located.size,90);
 assert.deepEqual([...located].sort(),plan.historical.flatMap(gs=>gs.flatMap(g=>g.pages.flatMap(p=>p.targets.map(t=>t.legacyRowKey)))).sort());
});

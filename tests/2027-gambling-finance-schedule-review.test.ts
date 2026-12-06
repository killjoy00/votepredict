import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildGamblingFinanceScanPlan,locateFinanceScheduleLeads,verifyFinanceScanOriginal,ROSTER_SHA,REVIEW_TYPE,V2_TYPE,type FinanceTarget,type BlobRow} from '../src/evidence/2027-gambling-finance-schedule-review.js';

const read=(f:string)=>readFileSync('docs/evaluation/source-proof/'+f,'utf8');
test('retained finance scanner covers the pinned 201 members in bounded disjoint shards',()=>{
 const roster=read('2027-preseason-roster-20261126.json'),audit=read('2027-gambling-coverage-baseline-20261202.json');
 const plan=buildGamblingFinanceScanPlan(roster,audit);
 assert.equal(plan.length,11);assert.equal(plan.flat().length,201);
 assert.equal(new Set(plan.flat().map(t=>t.originalSha256)).size,201);
 assert.equal(plan.flat().filter(t=>t.cohort==='incoming').length,51);
 assert.ok(plan.every(s=>s.length<=20));
 assert.throws(()=>buildGamblingFinanceScanPlan(roster+' ',audit),/FINANCE_SCAN_ROSTER/);
 const j=JSON.parse(audit);j.members[0].financeContextReview.exact2026PreGeneralSummary.reportUrl+='&regnum=1234';
 assert.throws(()=>buildGamblingFinanceScanPlan(roster,JSON.stringify(j)),/FINANCE_SCAN_REFERENCE/);
});
test('locator preserves only page/line digests and exact candidate names, never positions',()=>{
 const r=locateFinanceScheduleLeads('Contributions received\nLeech Lake PAC 40889 10/01/2026 100.00\n12340889 unrelated\nPrivate Donor 123 Casino Lane\n\fDisbursements\nCampaign Fund of Canterbury Park\n40889\n\f');
 assert.equal(r.pageCount,2);
 assert.deepEqual(r.hits.map(h=>[h.page,h.line,h.match,h.pageHeading]),[[1,2,'name_and_registration_same_line','contribution_hint'],[2,2,'name_only','expenditure_hint'],[2,3,'registration_only','expenditure_hint']]);
 assert.equal(r.verifiedTransactions,0);assert.equal(r.positionInferenceAllowed,false);assert.equal(r.modelWeight,0);
 assert.ok(!JSON.stringify(r).includes('Private Donor'));assert.ok(!JSON.stringify(r).includes('100.00'));
 assert.throws(()=>locateFinanceScheduleLeads('  '),/FINANCE_SCAN_TEXT/);
});
test('exact PDF, receipt and V2 identity, version and hash lineage is required',()=>{
 const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
 const raw=Buffer.from('%PDF-'+'.'.repeat(400)),url='https://cfb.mn.gov/rptViewer/Main.php?do=viewPDF&downloadpdf=false&year=26&type=pcc&period=E&se=0&regnum=18558&amend=0';
 const t:FinanceTarget={lrlId:'15538',seat:'house:1A',cohort:'returning',registration:'18558',originalSha256:sha(raw),bytes:raw.length,reportUrl:url,reviewSha256:'',validationSha256:''};
 const flags={session:'2027-2028',rosterSha256:ROSTER_SHA,lrlId:t.lrlId,seat:t.seat,cohort:t.cohort,registrationNumber:t.registration,rawBodyRetained:true,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
 const reference={registrationNumber:t.registration,reportName:'2026 Pre-General Report',filingYear:2026,period:'E',amendment:0};
 const r=Buffer.from(JSON.stringify({...flags,schemaVersion:'2027-preseason-finance-report-review-v1',runId:'1:1',reference,sourceReceipt:{url,finalUrl:url,bodySha256:t.originalSha256,bodyBytes:t.bytes}}));t.reviewSha256=sha(r);
 const v={...flags,schemaVersion:'2027-preseason-finance-summary-validation-v2',sourceRunId:'1:1',reference,sourceBodySha256:t.originalSha256,sourceBodyBytes:t.bytes,priorReviewSha256:t.reviewSha256,detail:{aggregateScope:'printed_report_summary_not_transaction_reconciliation'}};
 const vb=Buffer.from(JSON.stringify(v));t.validationSha256=sha(vb);
 const rows:BlobRow[]=[{sha256:t.originalSha256,media_type:'application/pdf',body:raw},{sha256:t.reviewSha256,media_type:REVIEW_TYPE,body:r},{sha256:t.validationSha256,media_type:V2_TYPE,body:vb}];
 assert.deepEqual(verifyFinanceScanOriginal(t,rows),raw);
 assert.throws(()=>verifyFinanceScanOriginal(t,[...rows.slice(0,2),{...rows[2],body:Buffer.from('bad')}]),/FINANCE_SCAN_BLOB/);
 assert.throws(()=>verifyFinanceScanOriginal({...t,lrlId:'99999'},rows),/FINANCE_SCAN_LINEAGE/);
 const bad=Buffer.from(JSON.stringify({...v,reference:{...reference,amendment:1}})),badSha=sha(bad);
 assert.throws(()=>verifyFinanceScanOriginal({...t,validationSha256:badSha},[...rows.slice(0,2),{sha256:badSha,media_type:V2_TYPE,body:bad}]),/FINANCE_SCAN_REPORT_VERSION/);
});

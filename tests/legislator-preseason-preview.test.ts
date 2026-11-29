import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ROSTER_SHA,TYPES,previewRoster,filterPreview,isIncoming,districtFor,reviewPreviewArchive,type ArchiveRow } from '../src/legislators/preseason-preview.js';

test('pinned preview uses all 201 unique seats and exactly 51 incoming identities, no activation',()=>{
  assert.equal(createHash('sha256').update(readFileSync('docs/evaluation/source-proof/2027-preseason-roster-20261126.json')).digest('hex'),ROSTER_SHA);
  const all=previewRoster();
  assert.equal(all.length,201);
  assert.equal(all.filter(isIncoming).length,51);
  assert.equal(filterPreview({scope:'incoming'}).rows.length,51);
  assert.equal(filterPreview({chamber:'house'}).rows.length,134);
  assert.equal(filterPreview({chamber:'senate'}).rows.length,67);
  assert.equal(all.filter(m=>districtFor(m)?.status==='reported_tally').length,198);
});
const member=previewRoster().find(isIncoming)!;
const base={session:'2027-2028',rosterSha256:ROSTER_SHA,rosterStatus:'projected_not_activation_verified',lrlId:member.lrlId,seat:member.seat,memberName:member.name,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,reviewRequired:true,rawBodyRetained:true};
const digest='a'.repeat(64);
const url='https://example.org/policy';
const receipt={...base,schemaVersion:'2027-preseason-source-review-v1',sourceKind:'candidate_campaign_page',identityNameMentioned:true,sourceUrl:url,bodySha256:digest,bodyBytes:100,observedAt:'2026-11-28T12:00:00Z'};
const statement={topic:'education',direction:'supports_grants',paraphrase:'Support school grants.',sourceLocator:'Education',billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_position'};
const supplement={...base,schemaVersion:'2027-preseason-archived-policy-review-v1',sourceUrl:url,sourceReceiptSha256:'c'.repeat(64),sourceBodySha256:digest,sourceBodyBytes:100,observedAt:receipt.observedAt,reviewedOn:'2026-11-28',exactRawBodyMatchingReviewProved:true,statements:[statement]};
function row(value:unknown,overrides:Partial<ArchiveRow>={}):ArchiveRow{return{sha256:'b'.repeat(64),media_type:TYPES.supplement,value,original_present:true,receipt_value:receipt,prior_value:null,...overrides};}
test('policy preview requires exact source receipt, reviewed statement, pinned identity and non-serving flags',()=>{
  const result=reviewPreviewArchive(member,[row(supplement)]);
  assert.equal(result.policies.length,1);
  assert.equal(result.policies[0].bodySha,digest);
  assert.equal(result.held,0);
  for(const bad of [row({...supplement,seat:'house:99Z'}),row({...supplement,servingEligible:true}),row(supplement,{original_present:false}),row(supplement,{receipt_value:{...receipt,identityNameMentioned:false}}),row({...supplement,statements:[{...statement,voteChoice:'yea'}]})]){
    const r=reviewPreviewArchive(member,[bad]);assert.equal(r.policies.length,0);assert.equal(r.held,1);
  }
});
test('finance keeps null unverified amounts distinct from arithmetic-verified zero',()=>{
  const finance={...base,schemaVersion:'2027-preseason-finance-report-review-v1',cohort:'incoming',registrationNumber:'12345',reference:{registrationNumber:'12345',filingYear:2026},sourceReceipt:{bodySha256:digest,observedAt:'2026-11-28T12:00:00Z'},summary:{registrationNumber:'12345',reportUrl:'https://example.org/report',aggregateScope:'printed_report_summary_not_transaction_reconciliation',receiptCellsCents:[0,0,0],totalReceiptsCents:0}};
  const f=reviewPreviewArchive(member,[row(finance,{media_type:TYPES.finance})]);
  assert.equal(f.finances[0].receiptsCents,0);
  const bad=reviewPreviewArchive(member,[row({...finance,summary:{...finance.summary,receiptCellsCents:[0,0,1]}},{media_type:TYPES.finance})]);
  assert.equal(bad.finances[0].receiptsCents,undefined);
});

const reportKey='d'.repeat(64);
const originalFinance={...base,schemaVersion:'2027-preseason-finance-report-review-v1',runId:'46120750016:1',cohort:'incoming',registrationNumber:'12345',reference:{registrationNumber:'12345',filingYear:2026},sourceReceipt:{bodySha256:digest,bodyBytes:1200,observedAt:'2026-11-28T12:00:00Z'},summary:{registrationNumber:'12345',reportUrl:'https://example.org/report',aggregateScope:'printed_report_summary_not_transaction_reconciliation',receiptCellsCents:[700,300,1000],totalReceiptsCents:1000}};
const details={aggregateScope:'printed_report_summary_not_transaction_reconciliation',totalReceiptsCents:1000,cashReceiptsCents:700,inKindReceiptsCents:300,totalDisbursementsCents:600,cashDisbursementsCents:400,unpaidBillsDisbursementsCents:100,inKindDisbursementsCents:100,beginningCashBalanceCents:200,endingCashBalanceCents:500,reportedOutstandingLoanBalanceCents:0,diagnostics:{observedElectronicLayout:true,receiptsAgree:true,spendingArithmeticVerified:true,cashArithmeticVerified:true,loanArithmeticVerified:true}};
const v2={...base,schemaVersion:'2027-preseason-finance-summary-validation-v2',sourceRunId:originalFinance.runId,cohort:'incoming',registrationNumber:originalFinance.registrationNumber,reference:originalFinance.reference,priorReviewSha256:reportKey,sourceBodySha256:digest,sourceBodyBytes:1200,observedAt:originalFinance.sourceReceipt.observedAt,reviewedAt:'2026-11-28T15:00:00Z',previousValidationSha256:null,sourceCollectionEventSha256:'e'.repeat(64),validationLineage:'direct_from_archived_report_review',detail:details};
const event={schemaVersion:'2027-preseason-finance-collection-v1',session:'2027-2028',runId:originalFinance.runId,state:'committed',servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,inventory:{rosterSha256:ROSTER_SHA},summary:{mode:'--archive',canonicalWrites:0,modelChanges:0}};
const reportRow=row(originalFinance,{media_type:TYPES.finance,sha256:reportKey});
function detailRow(value:unknown=v2,overrides:Partial<ArchiveRow>={}):ArchiveRow{return row(value,{media_type:TYPES.financeDetail,lineage_value:event,lineage_type:TYPES.financeEvent,...overrides});}
test('finance detail binds original report, same PDF, committed collection event, reproduces cash and spend arithmetic',()=>{
  const f=reviewPreviewArchive(member,[detailRow(),reportRow]);
  assert.equal(f.held,0);
  assert.equal(f.finances[0].detail?.disbursementsCents,600);
  assert.equal(f.finances[0].detail?.endingCashCents,500);
  assert.equal(f.finances[0].detail?.reportedLoansCents,0);
  const wrong=reviewPreviewArchive(member,[reportRow,detailRow({...v2,detail:{...details,totalDisbursementsCents:601}})]);
  assert.equal(wrong.finances[0].detail?.disbursementsCents,undefined);
  assert.equal(wrong.finances[0].detail?.endingCashCents,undefined);
  assert.equal(wrong.finances[0].detail?.reportedLoansCents,0);
  for(const bad of [detailRow({...v2,sourceBodyBytes:1201}),detailRow({...v2,priorReviewSha256:'f'.repeat(64)}),detailRow({...v2,detail:{...details,cashReceiptsCents:699}}),detailRow(v2,{lineage_value:{...event,state:'started'}}),detailRow({...v2,servingEligible:true})]){
    const r=reviewPreviewArchive(member,[reportRow,bad]);assert.equal(r.finances[0].detail,undefined);assert.equal(r.held,1);
  }
});
test('finance detail supports initial V1 lineage and withholds conflicting V2 versions',()=>{
  const prior={...v2,schemaVersion:'2027-preseason-finance-summary-validation-v1',detail:{totalReceiptsCents:1000}};
  const initial={...v2,previousValidationSha256:'e'.repeat(64),sourceCollectionEventSha256:undefined,validationLineage:undefined};
  const first=detailRow(initial,{lineage_type:TYPES.financeDetailV1,lineage_value:prior});
  assert.equal(reviewPreviewArchive(member,[reportRow,first]).finances[0].detail?.endingCashCents,500);
  const duplicate=reviewPreviewArchive(member,[reportRow,first,{...first,sha256:'f'.repeat(64)}]);
  assert.equal(duplicate.finances[0].detail,undefined);
  assert.equal(duplicate.held,2);
});

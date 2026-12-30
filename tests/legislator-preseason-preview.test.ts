import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ROSTER_SHA,TYPES,previewRoster,filterPreview,isIncoming,districtFor,reviewPreviewArchive,groupPolicyObservations,countPoliciesWithoutClearPosition,type ArchiveRow } from '../src/legislators/preseason-preview.js';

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

const housingReceipt={...receipt,sourceKind:'published_candidate_questionnaire'};
const housingStatement={...statement,representation:'reviewer_paraphrase_of_candidate_response',questionNumber:4,directionalCandidate:false,direction:'conflicting_context'};
const housingPrior={...base,schemaVersion:'2027-preseason-housing-questionnaire-review-v1',sourceKind:'published_candidate_questionnaire',sourceUrl:url,statements:[housingStatement]};
const housingValidation={...base,schemaVersion:'2027-preseason-exact-policy-validation-v1',batch:'2026-11-27-housing-original-validation-v1',identityAndAttribution:'candidate_named_answer_and_district_verified_in_context',sourceUrl:url,sourceReceiptSha256:'c'.repeat(64),sourceBodySha256:digest,sourceBodyBytes:100,priorReviewSha256:'d'.repeat(64),observedAt:receipt.observedAt,reviewedOn:'2026-11-28',exactRawBodyMatchingReviewProved:true,validations:[{statementIndex:0,topic:housingStatement.topic,direction:housingStatement.direction,sourceLocator:'Q4 answer',status:'supported_non_directional_conflict',clarification:'Conflicting language; do not infer a position.'}]};
const housingRow=row(housingValidation,{media_type:TYPES.validation,receipt_value:housingReceipt,prior_value:housingPrior});
test('verified housing answers retain the question locator, qualification and non-directional status',()=>{
  const p=reviewPreviewArchive(member,[housingRow]).policies;
  assert.equal(p.length,1);
  assert.equal(p[0].nonDirectional,true);
  assert.equal(p[0].sourceKind,'published_candidate_questionnaire');
  assert.equal(p[0].locator,'Q4 answer');
  assert.equal(groupPolicyObservations(p)[0].count,1);
  for(const bad of [row({...housingValidation,batch:'other'},{...housingRow,value:{...housingValidation,batch:'other'}}),{...housingRow,prior_value:{...housingPrior,statements:[{...housingStatement,questionNumber:9}]}},{...housingRow,prior_value:{...housingPrior,sourceKind:'candidate_campaign_page'}}]){
    assert.equal(reviewPreviewArchive(member,[bad]).policies.length,0);
  }
});
test('profile counts explicitly undecided supported responses without rewriting labels or conditional directions',()=>{
  const undecidedStatement={...housingStatement,direction:'undecided',directionalCandidate:true};
  const undecidedValidation={...housingValidation,validations:[{...housingValidation.validations[0],direction:'undecided',status:'supported',clarification:null}]};
  const result=reviewPreviewArchive(member,[row(undecidedValidation,{...housingRow,value:undecidedValidation,prior_value:{...housingPrior,statements:[undecidedStatement]}})]);
  assert.equal(result.held,0);
  assert.equal(result.policies.length,1);
  const undecided=result.policies[0];
  assert.equal(undecided.direction,'undecided');
  assert.equal(undecided.nonDirectional,false);
  assert.equal(undecided.reviewStatus,'supported');
  assert.equal(countPoliciesWithoutClearPosition([undecided]),1);
  assert.equal(countPoliciesWithoutClearPosition([
    undecided,
    {...undecided,nonDirectional:true,direction:'conflicting_context'},
    {...undecided,nonDirectional:true},
    {...undecided,direction:'open_to_discussion'},
    {...undecided,direction:'conditional_support'},
    {...undecided,direction:'supports_grants'},
  ]),3);
  const page=readFileSync('src/app/dashboard/legislators/preseason/[lrlId]/page.tsx','utf8');
  assert.ok(page.includes('countPoliciesWithoutClearPosition(archive.policies)'));
  assert.ok(page.includes("item.nonDirectional?'No clear position':label(item.direction)"));
});
test('duplicate exact validations of one prior review do not inflate policy counts',()=>{
  const result=reviewPreviewArchive(member,[housingRow,{...housingRow,sha256:'f'.repeat(64)}]);
  assert.equal(result.policies.length,0);assert.equal(result.held,2);
});
const issueReceipt={...receipt,runId:'46153502912:1',identityNameMentioned:false};
const home={sourceRunId:'46266927525:1',sourceUrl:'https://example.org/',sourceReceiptSha256:'e'.repeat(64),sourceBodySha256:'f'.repeat(64),sourceBodyBytes:200,observedAt:'2026-11-29T12:00:00Z',identityName:member.name,seatLabel:member.seat,verifiedSameOriginPolicyLink:true,verifiedNamedHomepageAndDistrict:true,identityNameFromFrozenRoster:true};
const homeReceipt={...receipt,runId:home.sourceRunId,sourceUrl:home.sourceUrl,bodySha256:home.sourceBodySha256,bodyBytes:home.sourceBodyBytes,observedAt:home.observedAt};
const campaignPrior={...base,schemaVersion:'2027-preseason-browser-policy-review-v1',sourceKind:'candidate_campaign_page',sourceUrl:url,statements:[statement]};
const paired={...housingValidation,batch:'2026-11-29-pilot-3-exact-policy-review-c',identityAndAttribution:'candidate_campaign_and_projected_seat_binding_verified_with_separate_exact_homepage',originalIdentityNameMentioned:false,homepageAttribution:home,reviewedOn:'2026-11-29',validations:[{statementIndex:0,topic:statement.topic,direction:statement.direction,sourceLocator:'Issue paragraph',status:'supported',clarification:null}]};
const pairedRow=row(paired,{media_type:TYPES.validation,receipt_value:issueReceipt,prior_value:campaignPrior,homepage_receipt:homeReceipt,homepage_original_present:true});
test('paired homepage attribution must retain both receipts, exact same-origin link and named seat proof',()=>{
  assert.equal(reviewPreviewArchive(member,[pairedRow]).policies[0].homepageSource,home.sourceUrl);
  for(const bad of [{...pairedRow,homepage_original_present:false},{...pairedRow,homepage_receipt:{...homeReceipt,lrlId:'wrong'}},{...pairedRow,value:{...paired,homepageAttribution:{...home,verifiedSameOriginPolicyLink:false}}},{...pairedRow,value:{...paired,homepageAttribution:{...home,sourceUrl:'https://other.example/'}}}]){
    assert.equal(reviewPreviewArchive(member,[bad]).policies.length,0);
  }
});
test('only the named early contextual attribution batches can accept a failed literal-name heuristic without a homepage',()=>{
  const early={...paired,homepageAttribution:undefined,originalIdentityNameMentioned:undefined,batch:'2026-11-26-archived-policy-validation-v1',identityAndAttribution:'candidate_response_or_campaign_position_verified_in_context'};
  const earlyRow={...pairedRow,value:early};
  assert.equal(reviewPreviewArchive(member,[earlyRow]).policies.length,1);
  assert.equal(reviewPreviewArchive(member,[{...earlyRow,value:{...early,batch:'unreviewed-future-batch'}}]).policies.length,0);
});

test('Chicago review date is not falsely earlier than a same-evening UTC archive timestamp',()=>{
  const observedAt='2026-11-27T04:44:33.300Z';
  const corrected={...supplement,observedAt,reviewedOn:'2026-11-26'};
  const fixture=row(corrected,{receipt_value:{...receipt,observedAt}});
  assert.equal(reviewPreviewArchive(member,[fixture]).policies.length,1);
  assert.equal(reviewPreviewArchive(member,[{...fixture,value:{...corrected,reviewedOn:'2026-11-25'}}]).policies.length,0);
});

test('exact education PDF review displays candidate text only for pinned member, source, question and run',()=>{
 const m=previewRoster().find(p=>p.lrlId==='15679')!;
 const source='https://www.edmnvotes.org/wp-content/uploads/2026/07/41A-Cole-Birkeland.pdf';
 const identity={...base,lrlId:m.lrlId,seat:m.seat,memberName:m.name};
 const edReceipt={...receipt,...identity,sourceUrl:source,sourceKind:'published_education_questionnaire_pdf',publisher:'Education Minnesota',runId:'46446775696:1'};
 const v={...supplement,...identity,batch:'2026-12-02-incoming-education-closeout',sourceUrl:source,sourceKind:edReceipt.sourceKind,publisher:edReceipt.publisher,sourceRunId:edReceipt.runId,sourceClaimedDate:null,sourceScreeningYear:2026,reviewMethod:'manual_visual_review_exact_pdf_page_instructions_and_embedded_glyphs',reviewedOn:'2026-12-02',statements:[{...statement,pageNumber:6,questionNumber:10,sourceLocator:'Page 6, Q10 candidate-written answer',exactQuote:'Exact candidate answer.'}]};
 const valid=row(v,{receipt_value:edReceipt});
 assert.equal(reviewPreviewArchive(m,[valid]).policies[0].exactQuote,'Exact candidate answer.');
 assert.equal(reviewPreviewArchive(m,[valid]).policies[0].sourceKind,'published_candidate_questionnaire');
 for(const bad of [row({...v,reviewMethod:'unreviewed'},{receipt_value:edReceipt}),row({...v,sourceRunId:'1:1'},{receipt_value:edReceipt}),row({...v,statements:[{...v.statements[0],pageNumber:2}]},{receipt_value:edReceipt}),row(v,{receipt_value:{...edReceipt,identityNameMentioned:false}}),row(v,{receipt_value:edReceipt,original_present:false})])assert.equal(reviewPreviewArchive(m,[bad]).policies.length,0);
 assert.equal(reviewPreviewArchive(m,[valid,{...valid,sha256:'f'.repeat(64)}]).policies.length,0);
});

test('finance labels only report versions corroborated by amendment index and filed report name',()=>{
 const review=(reference:Record<string,unknown>)=>reviewPreviewArchive(member,[row({...originalFinance,reference:{...originalFinance.reference,...reference}},{media_type:TYPES.finance})]).finances[0];
 assert.equal(review({amendment:0,reportName:'2026 Pre-General Report'}).filingVersion,'2026 Pre-General Report');
 assert.equal(review({amendment:3,reportName:'2026 Pre-General Report - Amendment #3'}).filingVersion,'2026 Pre-General Report - Amendment #3');
 for(const reference of [{},{amendment:1,reportName:'2026 Pre-General Report'},{amendment:-1,reportName:'2026 Pre-General Report - Amendment #-1'},{amendment:'2',reportName:'2026 Pre-General Report - Amendment #2'}]){
   const result=review(reference);assert.equal(result.filingVersion,undefined);assert.equal(result.receiptsCents,1000);
 }
});

test('the campaign filing confirmation is a separate, strict availability boundary', async()=>{
  const {projectedPolicyContext}=await import('../src/evidence/minnesota-unified-evidence');
  const [policy]=reviewPreviewArchive(member,[row(supplement)]).policies;
  const checkedAt='2026-12-30T00:55:24Z';
  const p={...policy,filingProof:{url:'https://example.org/filing',checkedAt}};
  const at=Date.parse(checkedAt);
  for(const shift of [-1,0,1]){
    const result=projectedPolicyContext(member.lrlId,[p],at+shift);
    assert.equal(result.length,shift===1?1:0);
    if(shift===1){
      assert.equal(result[0].usableAfter,new Date(at).toISOString());
      assert.equal(result[0].policyReview?.modelWeight,0);
      assert.equal(result[0].stance,null);
    }
  }
  assert.equal(projectedPolicyContext(member.lrlId,[{...p,filingProof:{...p.filingProof,checkedAt:'invalid'}}],null).length,0);
  const legacy={...statement,representation:'reviewer_paraphrase_of_candidate_campaign_position'};
  assert.equal(reviewPreviewArchive(member,[row({...supplement,statements:[legacy]})]).held,1);
  assert.equal(reviewPreviewArchive(member,[row(supplement,{receipt_value:{...receipt,identityNameMentioned:false}})]).held,1);
});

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

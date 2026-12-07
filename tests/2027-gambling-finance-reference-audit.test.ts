import test from 'node:test';
import assert from 'node:assert/strict';
import {auditHistoricalFinanceReferences as audit,type HistoricalReferenceRow} from '../src/evidence/2027-gambling-finance-reference-audit.js';
import {classifyFinanceScheduleHeading as classify} from '../src/evidence/2027-gambling-finance-schedule-classification.js';
import {reviewFinanceContributionBlocks as review} from '../src/evidence/2027-gambling-finance-transaction-candidates.js';
import {readFileSync} from 'node:fs';

const id=(c:string)=>c.repeat(64);
const row=(over:Partial<HistoricalReferenceRow>={}):HistoricalReferenceRow=>({
  legacyRowKey:id('a'),filerRegistration:'17373',counterpartyRegistration:'30750',
  legacyDate:'2025-01-13',legacyAmountCents:25000,receiptType:'Contribution',locators:[],...over
});
const loc=(period='YE',amendment=0,digest='b',line=6)=>({
  reportVersionId:'17373:25:pcc:'+period+':0:'+amendment,originalSha256:id(digest),
  page:7,transactionLine:line,transactionLineSha256:id('d'),amendment,
  sourceUrl:'https://cfb.mn.gov/rptViewer/Main.php?do=viewPDF&downloadpdf=false&year=25&type=pcc&period='+period+'&se=0&regnum=17373&amend='+amendment
});
test('amendment aliases and repeated periods preserve one historical key and physical identity',()=>{
  const r=audit([row({locators:[loc(),loc('YE',1),loc('C',0,'c')]})]);
  assert.equal(r.historicalKeys,1);assert.equal(r.referenceCount,3);
  assert.equal(r.distinctPhysicalLocations,2);assert.equal(r.redundantPhysicalReferences,1);
  assert.equal(r.crossAmendmentKeys.length,1);assert.equal(r.crossPeriodKeys.length,1);
  assert.equal(r.authoritativeAmendmentSelected,false);assert.equal(r.verifiedTransactions,0);
  assert.equal(r.canonicalWriteAllowed,false);assert.equal(r.positionInferenceAllowed,false);
});
test('identical economics are not a unique transaction identity',()=>{
  const r=audit([row({locators:[loc()]}),row({legacyRowKey:id('f'),locators:[loc('YE',0,'b',7)]})]);
  assert.equal(r.historicalKeys,2);assert.equal(r.sameEconomicsKeyGroups.length,1);
  assert.equal(r.sameEconomicsKeyGroups[0].length,2);assert.equal(r.distinctPhysicalLocations,2);
});
test('same key at two physical rows in one version is explicit ambiguity',()=>{
  const r=audit([row({locators:[loc(),loc('YE',0,'b',7)]})]);
  assert.deepEqual(r.ambiguousWithinVersionKeys,[id('a')]);
});
test('reject contradictory row identity, physical attribution, report version bytes and URL',()=>{
  assert.throws(()=>audit([row(),row()]),/FINANCE_REFERENCE_KEY/);
  assert.throws(()=>audit([row({legacyDate:'2025-02-30'})]),/FINANCE_REFERENCE_KEY/);
  assert.throws(()=>audit([row({locators:[loc()]}),row({legacyRowKey:id('f'),locators:[loc()]})]),/FINANCE_REFERENCE_PHYSICAL_CONFLICT/);
  assert.throws(()=>audit([row({locators:[loc(),{...loc(),transactionLineSha256:id('e')}]})]),/FINANCE_REFERENCE_PHYSICAL_CONFLICT/);
  assert.throws(()=>audit([row({locators:[loc(),loc('YE',0,'c')]})]),/FINANCE_REFERENCE_VERSION_CONFLICT/);
  assert.throws(()=>audit([row({locators:[{...loc(),sourceUrl:loc().sourceUrl+'&amend=1'}]})]),/FINANCE_REFERENCE_SOURCE/);
  assert.throws(()=>audit([row({locators:[{...loc(),amendment:1}]})]),/FINANCE_REFERENCE_LOCATOR/);
  assert.throws(()=>audit([row({locators:[{...loc(),sourceUrl:loc().sourceUrl.replace('regnum=17373','regnum=17374')}]})]),/FINANCE_REFERENCE_SOURCE/);
});
test('missing sources remain missing, not zero contributions',()=>{
  const r=audit([row()]);assert.deepEqual(r.missingKeys,[id('a')]);assert.equal(r.locatedKeys,0);assert.equal(r.verifiedTransactions,0);
});
test('explicit headings separate money direction and transaction class',()=>{
  for(const [label,kind,direction] of [
    ['Schedule A1 - Contributions from political committees','contribution_received','incoming'],
    ['Schedule B2A - Contributions made to state candidates','contribution_made','outgoing'],
    ['Schedule B1 - CE - Campaign Expenditures','campaign_expenditure','outgoing'],
    ['Schedule B1 - NCD - Noncampaign Disbursements','noncampaign_disbursement','outgoing'],
    ['Approved expenditures','approved_expenditure','outgoing'],
    ['Independent expenditures','independent_expenditure','outgoing'],
    ['Contribution refunds received','refund_received','incoming'],
    ['Contribution refunds paid','refund_paid','outgoing'],
    ['Transfers received','transfer_received','incoming'],
    ['Transfers made','transfer_made','outgoing']
  ]) { const r=classify(label);assert.equal(r?.kind,kind);assert.equal(r?.direction,direction);assert.equal(r?.reviewRequired,true); }
  assert.equal(classify('Independent expenditures')?.requiresBeneficiaryProof,true);
});
test('bare codes, mixed titles, instructions, ambiguous refunds, and contradictory schedule directions held',()=>{
  for(const label of ['Schedule A1','Schedule B1 - CE','Contributions','Instructions for Schedule A1 - Contributions Received','Contributions and expenditures','Refunds','Transfers','Schedule A1 - Contributions made','Schedule B1 - Contributions received','Noncampaign disbursements including refunds'])
    assert.equal(classify(label),null,label);
});
test('A1 parser cannot classify outgoing, refund or mixed heading rows as contributions received',()=>{
  const org='Prairie Island Indian Community PAC (30555)';
  const body=[org,'Date Cash In kind Total','01/13/2025 250 0 250'].join('\n');
  for(const h of ['Schedule A1 - Contributions made','Schedule B1 - Contributions made','Refunds received','Schedule A1 - Contributions received\nTransfers made','Schedule A1 - Contributions received\nSchedule A1 - Contributions made','Schedule A1 - Contributions received\nSchedule A1','Schedule A1 - Contributions received\nContribution refunds']) {
    assert.equal(review(h+'\n'+body).candidates.length,0,h);
  }
});
test('pinned audit checkpoint: 269 keys and complete reference/alias counts',()=>{
  const file='docs/evaluation/source-proof/2027-gambling-finance-reference-audit-20261206.json';
  // The pinned historical disposition is on a separate evidence branch.
  // Check the committed privacy-minimized summary (not original bytes).
  const r=JSON.parse(readFileSync(file,'utf8'));
  assert.equal(r.counts.historicalKeys,269);assert.equal(r.counts.locatedKeys,90);
  assert.equal(r.counts.referenceCount,226);assert.equal(r.counts.distinctPhysicalLocations,218);
  assert.equal(r.counts.redundantPhysicalReferences,8);assert.equal(r.counts.distinctReportVersions,148);
  assert.equal(r.counts.distinctReportFamilies,77);assert.equal(r.counts.multiAmendmentFamilies,40);
  assert.equal(r.counts.repeatedKeys,59);assert.equal(r.counts.crossPeriodKeys,21);assert.equal(r.counts.crossAmendmentKeys,56);
  assert.equal(r.counts.ambiguousWithinVersionKeys,0);assert.equal(r.counts.sameEconomicsKeyGroups,0);
  assert.equal(r.aliasGroups.length,5);assert.equal(r.aliasGroups.reduce((s:number,g:{references:number})=>s+g.references-1,0),8);
  assert.equal(r.verifiedTransactions,0);
});

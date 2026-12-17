import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const original='https://example.org/policies';
function website(capture:string,id='id-web'){
  const sourceUrl='https://web.archive.org/web/'+capture.replace(/\D/g,'').slice(0,14)+'id_/'+original;
  return {id,sourceHash:'a'.repeat(64),sourceUrl,sourceKind:'wayback_campaign_site',sourceMembershipId:'old-m',
    legislatorId:'L',billId:null,excerpt:'A retained literal sentence.',publishedAt:capture,fetchedAt:'2026-10-19T00:00:00Z',
    extractionVersion:'senate-864-literal-website-observed-asof-v1',
    sourceMetadata:{originalUrl:original,archiveCapturedAt:capture,availabilityProof:'archived_original_html_plus_cdx_research_ledger',
      originalCdxSha1Base32:'A'.repeat(32)},
    metadata:{originalUrl:original,archiveUrl:sourceUrl,archiveCapturedAt:capture,asOfEligible:true,mechanicallyActionable:false,
      availabilityProof:'original_site_html_cdx_index_in_existing_research',experimentalWebsiteTextForHistoricalEvaluation:true}};
}
const finance={id:'id-finance',sourceHash:'f'.repeat(64),sourceUrl:'https://cfb.mn.gov/sample',
  sourceKind:'campaign_finance',sourceMembershipId:'old-m',legislatorId:'L',billId:null,excerpt:'Unneeded raw details',
  publishedAt:'2025-01-31T00:00:00Z',fetchedAt:'2025-02-03T00:00:00Z',sourceMetadata:{},
  metadata:{subtype:'candidate_contribution_record',filerRegistrationNumber:'12345',rowKey:'b'.repeat(64),year:'2024',
    transactionDate:'2024-12-10',amount:'12.30',asOfEligible:true,transactionDateIsAvailability:false,
    historicalFinanceIndependentVerification:'authenticated_source_bytes_exact_row',
    historicalFinanceProofType:'official_report_exact_version',historicalFinanceProofDigest:'c'.repeat(64),
    historicalFinanceVerifiedPublicByOn:'2025-02-02',historicalFinanceExactReportVersionId:'12345:24:pcc:YE:0:0',
    historicalFinanceStatutoryFloorOn:'2025-02-01'}};
const scoped={legislatorId:'L',lrlId:'99999',identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
function preview(rows:unknown[],cutoff:string,holds:unknown[]=[]){
  const query=async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[scoped]:
    q.includes('AS "sourceHash"')?rows:q.includes('count(*)::int AS count')?holds:[]});
  return previewRetainedMinnesotaInput({query} as never,{membershipId:'new-m',billId:'target-bill',cutoff});
}

test('archived website literal enters by exact clock and source; duplicate or later proof does not change the old model payload',async()=>{
  const captured=website('2024-01-02T00:00:00.000Z');
  const fake={...website('2023-01-02T00:00:00.000Z','bad-capture'),sourceUrl:'https://example.org/not-archive'};
  const cutoff='2024-03-01T00:00:00.000Z';
  const baseline=await preview([captured],cutoff);
  const result=await preview([fake,website('2024-03-02T00:00:00.000Z','later'),captured],cutoff);
  assert.equal(result.modelJson,baseline.modelJson);
  assert.equal(result.modelInput.observations.length,1);
  const [w]=result.modelInput.observations;
  assert.equal(w.family,'candidate_website_text');
  assert.equal(w.proposalKey,null);
  assert.equal(w.choice,null);
  assert.equal(w.websiteCapture?.originalUrl,original);
  const at=await preview([captured],'2024-01-02T00:00:00.000Z');
  assert.deepEqual(at.modelInput.observations,[]);
  assert.ok(result.audit.some(r=>r.reason==='source_conflict'));
});
test('historical transactions require exact independent proof; source holds and raw contributor details stay out of model bytes',async()=>{
  const holds=[{subtype:'candidate_expenditure_record',count:4500}];
  const noProof={...finance,id:'bad',metadata:{...finance.metadata,historicalFinanceProofDigest:null}};
  const before=await preview([finance,noProof],'2025-02-02T20:00:00.000Z',holds);
  assert.deepEqual(before.modelInput.observations,[]);
  const after=await preview([finance,noProof],'2025-02-03T00:00:00.000Z',holds);
  const [x]=after.modelInput.observations;
  assert.equal(after.modelInput.observations.length,1);
  assert.equal(x.financeTransaction?.amountCents,1230);
  assert.equal(x.proposalKey,null);
  assert.equal(x.choice,null);
  assert.doesNotMatch(after.modelJson,/4500|Unneeded raw details|public_timing_unproved|retained-unproved/);
  assert.equal(after.audit.find(a=>a.key.startsWith('retained-unproved:'))?.count,4500);
});

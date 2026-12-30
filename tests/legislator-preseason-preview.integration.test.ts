import { loadProjectedMinnesotaReceipts, filterUnifiedMinnesotaEvidence } from '../src/evidence/minnesota-unified-evidence';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { ROSTER_SHA,TYPES,previewRoster,isIncoming,PREVIEW_ARCHIVE_SQL,archiveParams,reviewPreviewArchive,type ArchiveRow } from '../src/legislators/preseason-preview.js';

const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('preseason archive SQL reads only pinned member metadata, supports actual octet-stream storage, requires retained original',{skip:!url},async()=>{
  if(!['localhost','127.0.0.1'].includes(new URL(url!).hostname))throw Error('Requires disposable local PostgreSQL');
  const pool=new Pool({connectionString:url,max:1});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const member=previewRoster().find(isIncoming)!;
    const other=previewRoster().find(m=>m.lrlId!==member.lrlId)!;
    const base={session:'2027-2028',rosterSha256:ROSTER_SHA,rosterStatus:'projected_not_activation_verified',lrlId:member.lrlId,seat:member.seat,memberName:member.name,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,reviewRequired:true,rawBodyRetained:true};
    const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
    async function store(body:Buffer,media:string){
      const sha=digest(body);
      await client.query('INSERT INTO evidence_content_blobs(sha256,body,media_type) VALUES($1,$2,$3)',[sha,body,media]);
      return sha;
    }
    async function json(value:unknown,media:string){return store(Buffer.from(JSON.stringify(value)),media);}
    const raw=Buffer.from('<html><body>Synthetic test original '+process.pid+' '+Date.now()+'</body></html>');
    const bodySha=await store(raw,'application/octet-stream');
    // Binary unrelated rows must not be decoded as review JSON.
    await store(Buffer.from([255,254,0,128,123,17,48,2]),'application/octet-stream');
    const source='https://example.org/policy';
    const observed='2026-11-28T12:00:00Z';
    const receipt=await json({...base,schemaVersion:'2027-preseason-source-review-v1',sourceKind:'candidate_campaign_page',identityNameMentioned:true,sourceUrl:source,bodySha256:bodySha,bodyBytes:raw.length,observedAt:observed},TYPES.receipt);
    const supplement={...base,schemaVersion:'2027-preseason-archived-policy-review-v1',sourceUrl:source,sourceReceiptSha256:receipt,sourceBodySha256:bodySha,sourceBodyBytes:raw.length,observedAt:observed,reviewedOn:'2026-11-28',exactRawBodyMatchingReviewProved:true,statements:[{topic:'education',direction:'supports_grants',paraphrase:'Support school grants.',sourceLocator:'Education',billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_position'}]};
    const good=await json(supplement,TYPES.supplement);
    await json({...supplement,lrlId:other.lrlId,seat:other.seat,memberName:other.name},TYPES.supplement);
    await json({...supplement,sourceBodySha256:'f'.repeat(64)},TYPES.supplement);
    await json({...supplement,sourceBodyBytes:raw.length+1},TYPES.supplement);
    const rows=(await client.query<ArchiveRow>(PREVIEW_ARCHIVE_SQL,archiveParams(member.lrlId))).rows;
    assert.equal(rows.length,3);
    assert.equal(rows.find(r=>r.sha256===good)?.original_present,true);
    const result=reviewPreviewArchive(member,rows);
    assert.equal(result.policies.length,1);
    assert.equal(result.held,2);
    assert.equal(result.policies[0].bodySha,bodySha);
    const projectedKey = 'lrl:'+member.lrlId;
    const asOf = '2026-11-29T06:00:00.001Z';
    const read = async (key:string, at:string) =>
      (await loadProjectedMinnesotaReceipts(client,key,at))!.summary.recentRecords;
    for(const before of ['2026-11-29T05:59:59.999Z','2026-11-29T06:00:00Z']){
      assert(!(await read(projectedKey,before)).some(r=>r.policyReview));
    }
    assert(!(await read('lrl:'+other.lrlId,asOf)).some(r=>r.policyReview));
    const projected = await read(projectedKey,asOf);
    const valid = projected.filter(r=>r.policyReview);
    assert.equal(valid.length,1);
    assert.equal(valid[0].policyReview?.reviewSha,good);
    assert.equal(valid[0].policyReview?.servingEligible,false);
    assert.equal(valid[0].policyReview?.modelWeight,0);
    assert.equal(valid[0].stance,null);
    assert.equal(valid[0].choice,null);
    assert.deepEqual(filterUnifiedMinnesotaEvidence(projected,{query:'school grants'}).rows,valid);
    for(const readPage of [loadQuickRuntimeUnifiedEvidencePage,loadQuickShadowUnifiedEvidencePage,loadDeepRuntimeUnifiedEvidencePage]){
      const result=await readPage({jurisdiction:'us-mn',projectedKey,asOf,limit:500},client);
      assert.equal(result.servesProbabilityWeights,false);
      assert.deepEqual(result.items,projected);
    }
    const pdf=Buffer.from('%PDF-synthetic report fixture '+process.pid+' '+Date.now());
    const pdfSha=await store(pdf,'application/pdf');
    const reference={registrationNumber:'12345',filingYear:2026};
    const finance={...base,schemaVersion:'2027-preseason-finance-report-review-v1',runId:'12345:1',cohort:'incoming',registrationNumber:'12345',reference,sourceReceipt:{bodySha256:pdfSha,bodyBytes:pdf.length,observedAt:observed},summary:{registrationNumber:'12345',reportUrl:'https://example.org/report',aggregateScope:'printed_report_summary_not_transaction_reconciliation',receiptCellsCents:[700,300,1000],totalReceiptsCents:1000}};
    const reportSha=await json(finance,TYPES.finance);
    const eventSha=await json({schemaVersion:'2027-preseason-finance-collection-v1',session:'2027-2028',runId:finance.runId,state:'committed',servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,inventory:{rosterSha256:ROSTER_SHA},summary:{mode:'--archive',canonicalWrites:0,modelChanges:0}},TYPES.financeEvent);
    const detailSha=await json({...base,schemaVersion:'2027-preseason-finance-summary-validation-v2',sourceRunId:finance.runId,cohort:'incoming',registrationNumber:'12345',reference,priorReviewSha256:reportSha,sourceBodySha256:pdfSha,sourceBodyBytes:pdf.length,observedAt:observed,reviewedAt:'2026-11-28T15:00:00Z',previousValidationSha256:null,sourceCollectionEventSha256:eventSha,validationLineage:'direct_from_archived_report_review',detail:{aggregateScope:'printed_report_summary_not_transaction_reconciliation',totalReceiptsCents:1000,cashReceiptsCents:700,inKindReceiptsCents:300,totalDisbursementsCents:600,cashDisbursementsCents:400,unpaidBillsDisbursementsCents:100,inKindDisbursementsCents:100,beginningCashBalanceCents:200,endingCashBalanceCents:500,reportedOutstandingLoanBalanceCents:0,diagnostics:{observedElectronicLayout:true,receiptsAgree:true,spendingArithmeticVerified:true,cashArithmeticVerified:true,loanArithmeticVerified:true}}},TYPES.financeDetail);
    const expanded=(await client.query<ArchiveRow>(PREVIEW_ARCHIVE_SQL,archiveParams(member.lrlId))).rows;
    assert.equal(expanded.find(r=>r.sha256===detailSha)?.lineage_type,TYPES.financeEvent);
    const dossier=reviewPreviewArchive(member,expanded);
    assert.equal(dossier.finances[0].key,reportSha);
    assert.equal(dossier.finances[0].detail?.key,detailSha);
    assert.equal(dossier.finances[0].detail?.endingCashCents,500);
    assert.equal(dossier.finances[0].detail?.reportedLoansCents,0);
    // Separate exact housing review schema and the prior questionnaire metadata
    // are present in the actual archive; verify the SQL can join that family.
    const questionReceipt=await json({...base,schemaVersion:'2027-preseason-source-review-v1',sourceKind:'published_candidate_questionnaire',identityNameMentioned:true,sourceUrl:'https://example.org/questionnaire',bodySha256:bodySha,bodyBytes:raw.length,observedAt:observed},TYPES.receipt);
    const priorQuestion=await json({...base,schemaVersion:'2027-preseason-housing-questionnaire-review-v1',sourceKind:'published_candidate_questionnaire',sourceUrl:'https://example.org/questionnaire',statements:[{topic:'housing',direction:'no_specific_proposal',paraphrase:'No specific proposal.',questionNumber:5,directionalCandidate:false,billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_response'}]},TYPES.housingPrior);
    const questionReview=await json({...base,schemaVersion:'2027-preseason-exact-policy-validation-v1',batch:'2026-11-27-housing-original-validation-v1',identityAndAttribution:'candidate_named_answer_and_district_verified_in_context',sourceUrl:'https://example.org/questionnaire',sourceReceiptSha256:questionReceipt,sourceBodySha256:bodySha,sourceBodyBytes:raw.length,priorReviewSha256:priorQuestion,observedAt:observed,reviewedOn:'2026-11-28',exactRawBodyMatchingReviewProved:true,validations:[{statementIndex:0,topic:'housing',direction:'no_specific_proposal',sourceLocator:'Q5 answer',status:'supported_non_directional_no_proposal',clarification:'No specific proposal.'}]},TYPES.validation);
    const policyRows=(await client.query<ArchiveRow>(PREVIEW_ARCHIVE_SQL,archiveParams(member.lrlId))).rows;
    const policyResult=reviewPreviewArchive(member,policyRows);
    assert.equal(policyResult.policies.find(p=>p.reviewSha===questionReview)?.nonDirectional,true);
    assert.equal(policyResult.policies.find(p=>p.reviewSha===questionReview)?.sourceKind,'published_candidate_questionnaire');
  }finally{
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});

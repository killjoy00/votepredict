import assert from 'node:assert/strict';
import test from 'node:test';
import {GAMBLING_POLICY_PINS,GAMBLING_POLICY_BATCH,GAMBLING_POLICY_METHOD,GAMBLING_POLICY_REVIEWED_ON,GAMBLING_POLICY_MARKER,gamblingPolicySelected,gamblingPolicyStatement} from '../src/evidence/2027-gambling-policy-pins.js';
import {bindRetainedGamblingPolicy,gamblingPolicyPlan,verifyGamblingAnswer,assertNoPriorGamblingAdmission} from '../src/operations/2027-preseason-gambling-policy-review.js';
import {digest,POLICY_PRIOR_TYPE,POLICY_VALIDATION_TYPE} from '../src/operations/2027-preseason-exact-policy-review.js';
import {PRESEASON_EVENT_TYPE,PRESEASON_RECEIPT_TYPE} from '../src/operations/2027-preseason-evidence-archive.js';
import {previewRoster,reviewPreviewArchive,TYPES,ROSTER_SHA,type ArchiveRow} from '../src/legislators/preseason-preview.js';

const [claussen,janigo,cumings]=GAMBLING_POLICY_PINS;
const cl='<div class="mb-9"><p class="text-bold">I support the expansion of gambling in my state.</p><div class="answer"><p>Strongly Disagree</p></div></div>';
const ja='<p class="wp-block-paragraph">Kristy has been a relentless advocate of charitable gambling tax cuts for veterans service organizations. small, local charities deserve meaningful tax cuts.</p>';
const cu='<h3 class="wp-block-heading">4. Do you support legalizing sports betting?</h3><ul><li><strong>Todd Podgorski:</strong> No.</li><li><strong>Paul Cumings:</strong> I have reservations.&nbsp; We have seen deceptive marketing techniques.&nbsp; Any approach moving forward must contain consumer and health protections.</li></ul><h3>5. Next question?</h3>';
test('exact scope and distinct activation marker, no generic same-source permission',()=>{
 assert.equal(gamblingPolicyPlan().length,3);
 assert.ok(gamblingPolicySelected('reviewed commit\n\n'+GAMBLING_POLICY_MARKER));
 assert.ok(!gamblingPolicySelected(GAMBLING_POLICY_MARKER+' extra'));
 assert.ok(!gamblingPolicySelected(GAMBLING_POLICY_MARKER+'\n'+GAMBLING_POLICY_MARKER));
 assert.ok(!gamblingPolicySelected(GAMBLING_POLICY_MARKER+'\nVOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT_EDUCATION_20261202'));
});
test('quote must be a single candidate answer in the specific reviewed question or paragraph',()=>{
 for(const [p,html] of [[claussen,cl],[janigo,ja],[cumings,cu]] as const){
  assert.doesNotThrow(()=>verifyGamblingAnswer(p,html));
  assert.throws(()=>verifyGamblingAnswer(p,'<script>'+html+'</script>'));
  assert.throws(()=>verifyGamblingAnswer(p,html+html));
  assert.throws(()=>verifyGamblingAnswer(p,html.replace(p.statement.exactQuote,'Different answer.')));
 }
 assert.throws(()=>verifyGamblingAnswer(claussen,cl.replace('Strongly Disagree','Choose not to answer')));
 assert.throws(()=>verifyGamblingAnswer(cumings,cu.replace('Paul Cumings:','Todd Podgorski:')));
 assert.throws(()=>verifyGamblingAnswer(cumings,cu.replace('4. Do you support legalizing sports betting?','4. Do you support another proposal?')));
 assert.throws(()=>verifyGamblingAnswer(cumings,cu.replace('I have reservations.','I support it.')));
});
const jsonBlob=(type:string,v:unknown)=>rawBlob(type,JSON.stringify(v));
function rawBlob(media_type:string,raw:string){const body=Buffer.from(raw);return {media_type,body,sha256:digest(body)};}
const scope=(p:typeof claussen)=>({session:'2027-2028',rosterSha256:ROSTER_SHA,rosterStatus:'projected_not_activation_verified',lrlId:p.lrlId,seat:p.seat,memberName:p.memberName,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,reviewRequired:true,rawBodyRetained:true});
const previousStatement={topic:'synthetic_prior_topic',direction:'support',paraphrase:'Synthetic prior response for regression.',sourceLocator:'Prior answer',billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_position'};
const priorValue=(p:typeof claussen)=>({...scope(p),schemaVersion:'2027-preseason-browser-policy-review-v1',sourceKind:p.sourceKind,sourceUrl:p.sourceUrl,statements:[previousStatement]});
const receiptValue=(p:typeof claussen)=>({...scope(p),schemaVersion:'2027-preseason-source-review-v1',runId:p.sourceRunId,sourceUrl:p.sourceUrl,sourceKind:p.sourceKind,publisher:p.publisher,identityNameMentioned:true,bodySha256:p.sourceBodySha256,bodyBytes:p.sourceBodyBytes,observedAt:p.observedAt,claimedPublicationAt:p.claimedPublicationAt});
const validationValue=(p:typeof claussen)=>({...scope(p),schemaVersion:'2027-preseason-exact-policy-validation-v1',batch:'2026-11-26-archived-policy-validation-v1',sourceUrl:p.sourceUrl,sourceReceiptSha256:p.sourceReceiptSha256,sourceBodySha256:p.sourceBodySha256,sourceBodyBytes:p.sourceBodyBytes,priorReviewSha256:p.priorReviewSha256,observedAt:p.observedAt,reviewedOn:'2026-11-26',exactRawBodyMatchingReviewProved:true,validations:[{topic:previousStatement.topic,direction:previousStatement.direction,statementIndex:0,status:'supported',sourceLocator:'Prior answer'}]});
test('synthetic exact-source transaction fixture permits only new topic on intact original and prior ledger',()=>{
 const original=rawBlob('application/octet-stream',cl);
 let p={...claussen,sourceBodySha256:original.sha256,sourceBodyBytes:original.body.length};
 const receipt=jsonBlob(PRESEASON_RECEIPT_TYPE,receiptValue(p));
 const prior=jsonBlob(POLICY_PRIOR_TYPE,priorValue(p));
 p={...p,sourceReceiptSha256:receipt.sha256,priorReviewSha256:prior.sha256,priorReviewSha256s:[prior.sha256]};
 const validation=jsonBlob(POLICY_VALIDATION_TYPE,validationValue(p));
 p={...p,priorValidationSha256:validation.sha256};
 // Tiny exact archived run-event fixtures, not candidate source originals.
 const events=[
 rawBlob(PRESEASON_EVENT_TYPE,'{"schemaVersion":"2027-preseason-archive-event-v1","runId":"45941461152:1","day":"2026-11-26","state":"started","auth":"existing-protected-neon-role-switch"}'),
 rawBlob(PRESEASON_EVENT_TYPE,'{"schemaVersion":"2027-preseason-archive-event-v1","runId":"45941461152:1","day":"2026-11-26","state":"partial_failure","summary":{"targets":29,"attempted":29,"bytes":4376225,"rawBodiesRetained":23,"membersObserved":20,"previouslyArchived":0,"failed":6,"servingEvidenceCreated":0}}')
 ];
 const record=bindRetainedGamblingPolicy(p,receipt,original,[prior],validation,events);
 assert.deepEqual(record.statements,[gamblingPolicyStatement(claussen)]);
 assert.equal(record.servingEligible,false);assert.equal(record.canonicalWriteAllowed,false);assert.equal(record.modelWeight,0);
 assert.throws(()=>bindRetainedGamblingPolicy(p,receipt,{...original,body:Buffer.from(cl+' ')},[prior],validation,events));
 assert.throws(()=>bindRetainedGamblingPolicy({...p,seat:'house:99Z'},receipt,original,[prior],validation,events));
 assert.throws(()=>bindRetainedGamblingPolicy(p,receipt,original,[prior,prior],validation,events));
 assert.throws(()=>bindRetainedGamblingPolicy(p,receipt,original,[],validation,events));
 assert.throws(()=>bindRetainedGamblingPolicy(p,receipt,original,[prior],{...validation,body:Buffer.from('{}')},events));
 assert.throws(()=>bindRetainedGamblingPolicy(p,receipt,original,[prior],validation,events.slice(0,1)));
 const duplicate=jsonBlob(POLICY_PRIOR_TYPE,{...priorValue(p),statements:[{...previousStatement,topic:p.statement.topic}]});
 assert.throws(()=>bindRetainedGamblingPolicy({...p,priorReviewSha256:duplicate.sha256,priorReviewSha256s:[duplicate.sha256]},receipt,original,[duplicate],validation,events),/gambling_duplicate_or_bad_prior/);
});
test('profile uses the same pinned source and prior exact validation; never counts conditional sports answer as unconditional support',()=>{
 for(const p of GAMBLING_POLICY_PINS){
  const member=previewRoster().find(m=>m.lrlId===p.lrlId)!;
  const receipt=receiptValue(p),prior=priorValue(p);
  const older:ArchiveRow={sha256:p.priorValidationSha256,media_type:TYPES.validation,value:{...validationValue(p),reviewedOn:GAMBLING_POLICY_REVIEWED_ON},original_present:true,receipt_value:receipt,prior_value:prior};
  const value={...scope(p),schemaVersion:'2027-preseason-archived-policy-review-v1',batch:GAMBLING_POLICY_BATCH,reviewMethod:GAMBLING_POLICY_METHOD,sourceUrl:p.sourceUrl,sourceKind:p.sourceKind,publisher:p.publisher,sourceRunId:p.sourceRunId,sourceReceiptSha256:p.sourceReceiptSha256,sourceBodySha256:p.sourceBodySha256,sourceBodyBytes:p.sourceBodyBytes,sourceClaimedDate:p.sourceClaimedDate,observedAt:p.observedAt,reviewedOn:GAMBLING_POLICY_REVIEWED_ON,priorReviewSha256:p.priorReviewSha256,priorValidationSha256:p.priorValidationSha256,priorObservationReviewSha256s:p.priorReviewSha256s,exactRawBodyMatchingReviewProved:true,statements:[gamblingPolicyStatement(p)]};
  const row:ArchiveRow={sha256:'a'.repeat(64),media_type:TYPES.supplement,value,original_present:true,receipt_value:receipt,prior_value:prior};
  const accepted=reviewPreviewArchive(member,[row,older]).policies.find(v=>v.topic===p.statement.topic);
  assert.equal(accepted?.exactQuote,p.statement.exactQuote);
  assert.equal(accepted?.nonDirectional,!p.statement.directionalCandidate);
  for(const bad of [{...row,original_present:false},{...row,value:{...value,sourceBodySha256:'d'.repeat(64)}},{...row,value:{...value,statements:[{...gamblingPolicyStatement(p),direction:'support_legalization'}]}},{...row,value:{...value,modelWeight:1}}]){
   assert.equal(reviewPreviewArchive(member,[bad,older]).policies.filter(v=>v.topic===p.statement.topic).length,0);
  }
  assert.equal(reviewPreviewArchive(member,[row]).policies.length,0);
  assert.equal(reviewPreviewArchive(member,[row,older,{...row,sha256:'b'.repeat(64)}]).policies.filter(v=>v.topic===p.statement.topic).length,0);
 }
});

test('repeat admission fails closed if any prior batch record exists or inventory is ambiguous',async()=>{
 for(const rows of [[{n:1}],[{n:3}],[],[{n:0},{n:0}],[{n:'0'}]]){
  const db={query:async()=>({rows})} as any;
  await assert.rejects(assertNoPriorGamblingAdmission(db),/gambling_batch_already_present_or_unknown/);
 }
 const db={query:async(sql:string,params:string[])=>{
  assert.match(sql,/SELECT count\(\*\)::int/);
  assert.equal(params[0],TYPES.supplement);
  assert.equal(params[1],GAMBLING_POLICY_BATCH);
  return {rows:[{n:0}]};
 }} as any;
 await assert.doesNotReject(assertNoPriorGamblingAdmission(db));
});

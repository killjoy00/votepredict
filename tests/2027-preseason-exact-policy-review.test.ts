import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {policyReviewManifest,bindPolicyReview,digest,selectedPolicyReviewFile,POLICY_MARKER,POLICY_MARKER_B,POLICY_MARKER_C,POLICY_PILOT2_RUN,POLICY_PILOT3_RUN,bindHomepageAttributedPolicyReview} from '../src/operations/2027-preseason-exact-policy-review.js';
const root='docs/evaluation/source-proof/';
const roster=readFileSync(root+'2027-preseason-roster-20261126.json','utf8'),pilot=JSON.parse(readFileSync(root+'2027-incoming-evidence-pilot-20261126-part1.json','utf8'));
const raw=readFileSync(root+'2027-pilot-2-exact-policy-review-a-20261128.json','utf8');
test('review manifest binds nine frozen incoming identities and 41 observations',()=>{
 const {m,observations}=policyReviewManifest(raw,roster,pilot);
 assert.equal(m.records.length,9);assert.equal(observations,41);
 assert.equal(m.records.flatMap((r:any)=>r.validations).filter((v:any)=>v.status==='supported_with_clarification').length,3);
 const d=JSON.parse(raw);d.records[0].validations[0].statementIndex=9;
 assert.throws(()=>policyReviewManifest(JSON.stringify(d),roster,pilot));
 const duplicate=JSON.parse(raw);duplicate.records.push(duplicate.records[0]);assert.throws(()=>policyReviewManifest(JSON.stringify(duplicate),roster,pilot));
});
test('exact source hashes, statement order and non-serving flags enforced',()=>{
 const {m}=policyReviewManifest(raw,roster,pilot),r=structuredClone(m.records[0]),source=Buffer.from('synthetic campaign source');
 const flags={session:m.session,rosterSha256:m.rosterSha256,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,reviewRequired:true};
 const s={...flags,schemaVersion:'2027-preseason-source-review-v1',runId:m.sourceRunId,lrlId:r.lrlId,seat:r.seat,sourceUrl:r.sourceUrl,sourceKind:'candidate_campaign_page',identityNameMentioned:true,rawBodyRetained:true,bodySha256:digest(source),bodyBytes:source.length,observedAt:r.observedAt};
 const p={...flags,schemaVersion:'2027-preseason-browser-policy-review-v1',lrlId:r.lrlId,seat:r.seat,memberName:r.memberName,sourceUrl:r.sourceUrl,sourceKind:'candidate_campaign_page',rosterStatus:'projected_not_activation_verified',statements:r.validations.map((v:any)=>({topic:v.topic,billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_position',direction:'support'}))};
 const receipt=Buffer.from(JSON.stringify(s)),prior=Buffer.from(JSON.stringify(p));
 Object.assign(r,{sourceReceiptSha256:digest(receipt),priorReviewSha256:digest(prior),sourceBodySha256:digest(source),sourceBodyBytes:source.length});
 const v=bindPolicyReview(m,r,receipt,prior,source);assert.equal(v.validations.length,6);assert.equal(v.modelWeight,0);assert.equal(v.newPolicyObservationCount,0);
 assert.throws(()=>bindPolicyReview(m,r,receipt,prior,Buffer.from('different')));
 const bad=Buffer.from(JSON.stringify({...s,servingEligible:true}));assert.throws(()=>bindPolicyReview(m,{...r,sourceReceiptSha256:digest(bad)},bad,prior,source));
 const badPrior=Buffer.from(JSON.stringify({...p,statements:[{...p.statements[0],topic:'wrong'},...p.statements.slice(1)]}));assert.throws(()=>bindPolicyReview(m,{...r,priorReviewSha256:digest(badPrior)},receipt,badPrior,source));
});

test('second reviewed batch has two records, ten observations, and explicitly selected marker',()=>{
 const {m,observations}=policyReviewManifest(readFileSync(root+selectedPolicyReviewFile(POLICY_MARKER_B),'utf8'),roster,pilot);
 assert.equal(m.records.length,2);assert.equal(observations,10);
 assert.equal(m.records.flatMap((r:any)=>r.validations).filter((v:any)=>v.status==='supported_with_clarification').length,1);
 assert.equal(selectedPolicyReviewFile(POLICY_MARKER),'2027-pilot-2-exact-policy-review-a-20261128.json');
 assert.throws(()=>selectedPolicyReviewFile('ordinary commit'));
 assert.throws(()=>selectedPolicyReviewFile(POLICY_MARKER+'\n'+POLICY_MARKER_B));
 assert.throws(()=>selectedPolicyReviewFile(POLICY_MARKER_B+'\n'+POLICY_MARKER_B));
 assert.throws(()=>selectedPolicyReviewFile(POLICY_MARKER_B+' extra'));
});

test('C selects three direct and four separate homepage-attributed reviews, not A/B',()=>{
 const {m,observations}=policyReviewManifest(readFileSync(root+selectedPolicyReviewFile(POLICY_MARKER_C),'utf8'),roster,pilot);
 assert.equal(m.records.length,7);assert.equal(observations,26);assert.equal(m.records.filter((r:any)=>!!r.homepageAttribution).length,4);
 assert.throws(()=>selectedPolicyReviewFile(POLICY_MARKER_B+'\n'+POLICY_MARKER_C));
 const bad=structuredClone(m);bad.records.find((r:any)=>r.homepageAttribution).homepageAttribution.identityName='Wrong Person';
 assert.throws(()=>policyReviewManifest(JSON.stringify(bad),roster,pilot));
});
test('separately retained homepage proves exact same-origin attribution and link; direct full-name requirement unchanged',()=>{
 const {m}=policyReviewManifest(readFileSync(root+selectedPolicyReviewFile(POLICY_MARKER_C),'utf8'),roster,pilot),r=structuredClone(m.records.find((x:any)=>x.homepageAttribution));
 const h=r.homepageAttribution,flags={session:m.session,rosterSha256:m.rosterSha256,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,reviewRequired:true};
 const source=Buffer.from('synthetic issue content'),home=Buffer.from('<title>'+h.identityName+' '+h.seatLabel+'</title><a href="'+new URL(r.sourceUrl).pathname+'">Issues</a>');
 const s={...flags,schemaVersion:'2027-preseason-source-review-v1',runId:POLICY_PILOT2_RUN,lrlId:r.lrlId,seat:r.seat,sourceUrl:r.sourceUrl,sourceKind:'candidate_campaign_page',identityNameMentioned:false,rawBodyRetained:true,bodySha256:digest(source),bodyBytes:source.length,observedAt:r.observedAt};
 const q={...s,runId:POLICY_PILOT3_RUN,sourceUrl:h.sourceUrl,identityNameMentioned:true,bodySha256:digest(home),bodyBytes:home.length,observedAt:h.observedAt};
 const p={...flags,schemaVersion:'2027-preseason-browser-policy-review-v1',lrlId:r.lrlId,seat:r.seat,memberName:r.memberName,sourceUrl:r.sourceUrl,sourceKind:'candidate_campaign_page',rosterStatus:'projected_not_activation_verified',statements:r.validations.map((v:any)=>({topic:v.topic,billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_position',direction:'support'}))};
 const receipt=Buffer.from(JSON.stringify(s)),prior=Buffer.from(JSON.stringify(p)),homeReceipt=Buffer.from(JSON.stringify(q));
 Object.assign(r,{sourceReceiptSha256:digest(receipt),priorReviewSha256:digest(prior),sourceBodySha256:digest(source),sourceBodyBytes:source.length});
 Object.assign(h,{sourceReceiptSha256:digest(homeReceipt),sourceBodySha256:digest(home),sourceBodyBytes:home.length});
 const v=bindHomepageAttributedPolicyReview(m,r,receipt,prior,source,homeReceipt,home);
 assert.equal(v.validations.length,4);assert.equal(v.originalIdentityNameMentioned,false);assert.equal(v.homepageAttribution.verifiedSameOriginPolicyLink,true);assert.equal(v.modelWeight,0);
 assert.throws(()=>bindPolicyReview(m,r,receipt,prior,source));
 assert.throws(()=>bindHomepageAttributedPolicyReview(m,r,receipt,prior,source,homeReceipt,Buffer.from('tampered')));
 const noLink=Buffer.from('<title>'+h.identityName+' '+h.seatLabel+'</title><script><a href="'+new URL(r.sourceUrl).pathname+'">Issues</a></script>');
 const nq=Buffer.from(JSON.stringify({...q,bodySha256:digest(noLink),bodyBytes:noLink.length}));
 assert.throws(()=>bindHomepageAttributedPolicyReview(m,{...r,homepageAttribution:{...h,sourceReceiptSha256:digest(nq),sourceBodySha256:digest(noLink),sourceBodyBytes:noLink.length}},receipt,prior,source,nq,noLink));
});

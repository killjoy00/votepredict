import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
// @ts-expect-error Existing JS evidence replay intentionally has no declarations.
import {loadVerifiedBlaineResearch} from '../scripts/plan-2027-gambling-blaine-overlay.mjs';
// @ts-expect-error Research-only JS projection.
import {planOwnerReviewedSeifert} from '../scripts/plan-2027-gambling-seifert-owner-overlay.mjs';
const read=()=>JSON.parse(readFileSync('docs/evaluation/source-proof/2027-gambling-seifert-owner-reviewed-video-20261215.json','utf8'));
test('one owner-reviewed charitable statement extends separate research counts only',()=>{
 const base=loadVerifiedBlaineResearch(),before=JSON.stringify(base),r=planOwnerReviewedSeifert(base,read());
 assert.deepEqual(r.independentlyVerified,{direct:797,recent:552,covered:164,incomingDirect:35,incomingCovered:14,incomingGap:37});
 assert.deepEqual(r.ownerReviewedInclusive,{direct:798,recent:553,covered:165,incomingDirect:36,incomingCovered:15,incomingGap:36});
 assert.equal(r.topic,'charitable');assert.equal(r.historicalDirection,'support');assert.equal(r.electronicPulltabs,'unknown');
 assert.equal(r.presentPosition,'unknown');assert.equal(r.productionAdmissionVerified,false);assert.equal(r.servingEligible,false);assert.equal(r.modelWeight,0);assert.equal(JSON.stringify(base),before);
});
test('owner reviewed does not mean transcript, electronic position, or model admission verified',()=>{
 const base=loadVerifiedBlaineResearch();
 for(const change of [
  (r:any)=>{r.interpretation.electronicPulltabs='support';},
  (r:any)=>{r.proposedAdditionalDirectTopics.push('electronic_pulltabs');},
  (r:any)=>{r.ownerReview.candidateWordsVerified=true;},
  (r:any)=>{r.ownerReview.exactQuote='invented';},
  (r:any)=>{r.productionAdmissionVerified=true;},
  (r:any)=>{r.member.lrlId='15689';}
 ]){const r=read();change(r);assert.throws(()=>planOwnerReviewedSeifert(base,r));}
});

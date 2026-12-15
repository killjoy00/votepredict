import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {educationPolicyManifest,verifyReviewedEducationPage,educationCloseoutSelected,EDUCATION_CLOSEOUT_MARKER,EDUCATION_CLOSEOUT_FILE,bindEducationPolicy} from '../src/operations/2027-preseason-education-policy-review.js';
const raw=readFileSync('docs/evaluation/source-proof/'+EDUCATION_CLOSEOUT_FILE,'utf8');
test('closeout only selects two explicitly reviewed incoming identities and six new propositions',()=>{
 const m=educationPolicyManifest(raw);
 assert.equal(m.records.reduce((n,r)=>n+r.statements.length,0),6);
 assert.equal(educationCloseoutSelected('reviewed merge\n'+EDUCATION_CLOSEOUT_MARKER),true);
 assert.equal(educationCloseoutSelected(EDUCATION_CLOSEOUT_MARKER+'\n'+EDUCATION_CLOSEOUT_MARKER),false);
 assert.equal(educationCloseoutSelected(EDUCATION_CLOSEOUT_MARKER+' extra'),false);
 for(const patch of [{seat:'house:1A'},{pageNumber:2},{sourceRunId:'1:1'},{lrlId:'15667'}]){
  const bad=JSON.parse(raw);Object.assign(bad.records[0],patch);assert.throws(()=>educationPolicyManifest(JSON.stringify(bad)));
 }
});
test('review requires literal candidate quote, correct question and page identity, not a nearby question or guessed answer',()=>{
 const m=educationPolicyManifest(raw),r=m.records[0];
 const page=['2026 Minnesota Legislative Screening',r.memberName,'41A',r.questionAnchor,...r.statements.map(s=>s.exactQuote)].join('\n');
 assert.doesNotThrow(()=>verifyReviewedEducationPage(r,page));
 for(const bad of [page.replace(r.memberName,'Different Candidate'),page.replace('41A','41B'),page.replace(r.questionAnchor,'Q9.'),page.replace(r.statements[0].exactQuote,'No response')])assert.throws(()=>verifyReviewedEducationPage(r,bad));
});
test('admission fails closed without unique exact source receipt, even with reviewed manifest',async()=>{
 const m=educationPolicyManifest(raw);await assert.rejects(bindEducationPolicy(m,m.records[0],[],[],[],[]),/education_review_receipt/);
});

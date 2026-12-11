import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=n=>JSON.parse(readFileSync('docs/evaluation/source-proof/'+n,'utf8'));
test('v6 exact additive review partition, frozen source reuse and explicit discrepancies',()=>{
 const a=read('2027-minnesota-independent-review-unified-index-v5-20261211.json'),b=read('2027-minnesota-independent-review-unified-index-v6-20261211.json'),c=read('2027-minnesota-residual-candidate-census-v6-20261211.json'),p=read('2027-minnesota-dorholt-four-journal-review-20261211.json'),old=read('2027-minnesota-residual-candidate-census-v5-20261211.json'),sh=read('2027-minnesota-strong-original-source-handoff-20261209.json');
 assert.equal(b.rows.length,317);assert.equal(new Set(b.rows.map(x=>x.key)).size,317);assert.equal(b.sources.length,160);assert.equal(b.rows.filter(x=>x.baseline).length,117);assert.equal(b.summary.sourceDispositions.NEW_REVIEW_ONLY_PIN,10);
 assert.deepEqual(c.summary,{total:3042,strong:2044,reviewCandidates:317,held:681,baseline:533,baselineStrong:363,baselineReview:117,baselineHeld:53});assert.equal(Object.values(c.counts).reduce((x,y)=>x+y),3042);
 for(const r of a.rows)assert.deepEqual(b.rows.find(x=>x.key===r.key),r);
 for(const r of old.rows.filter(x=>!p.rows.some(y=>y.key===x.key)))assert.deepEqual(c.rows.find(x=>x.key===r.key),r);
 assert.equal(p.rows.length,17);assert.equal(p.summary.requests,8);assert.equal(p.summary.bytes,5541190);assert.equal(new Set(p.rows.map(x=>x.journal.url+'|'+x.selected.rollId)).size,17);
 for(const r of p.rows){const x=b.rows.find(x=>x.key===r.key);assert.equal(x.rosterSha256,r.panel.canonicalRosterSha256);assert.equal(x.journalContextSha256,r.selected.journalContextSha256);assert.equal(x.choice,r.selected.choices['15393']);assert.equal(x.servingEligible,false);assert.equal(x.canonicalWriteAllowed,false);assert.equal(x.newStrongPromotion,false);assert.equal(x.originalRetained,false);assert.equal(x.modelWeight,0);assert.equal(x.independentReviewRequired,true);assert.equal(c.rows.find(y=>y.key===x.key).disposition,'ADDITIONAL_DORHOLT_FOUR_CONTEXT_REVIEW_CANDIDATE');}
 for(const s of b.sources){const prev=a.sources.find(x=>x.kind===s.kind&&x.url===s.url);if(prev){const {choiceKeys,...q}=s,{choiceKeys:oldKeys,...oldPin}=prev;assert.deepEqual(q,oldPin);assert.ok(oldKeys.every(k=>choiceKeys.includes(k)));}else{assert.ok((s.kind==='detail'?sh.details:sh.journals).some(x=>x.sourceUrl===s.url&&x.bodySha256===s.sha256&&x.bodyBytes===s.bytes));assert.notEqual(s.disposition,'NEW_REVIEW_ONLY_PIN');}}
 for(const reason of ['IDENTICAL_ROSTER_NESTED_PARENT_PAIR','DUPLICATE_PUBLISHER_AMENDMENT_CODE','PUBLISHER_ACTOR_SPELLING'])assert.equal(p.rows.filter(x=>x.discrepancies.includes(reason)).length,2);
 const pair=p.rows.filter(x=>x.discrepancies.includes('IDENTICAL_ROSTER_NESTED_PARENT_PAIR'));assert.equal(pair[0].selected.canonicalRosterSha256,pair[1].selected.canonicalRosterSha256);assert.notEqual(pair[0].selected.rollId,pair[1].selected.rollId);assert.notEqual(pair[0].selected.question,pair[1].selected.question);
});

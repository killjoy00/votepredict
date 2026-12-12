import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=n=>JSON.parse(readFileSync('docs/evaluation/source-proof/'+n,'utf8'));
test('v5 exact additive review partition; no receipt, source pin, or strong tier change',()=>{
 const a=read('2027-minnesota-independent-review-unified-index-v4-20261211.json'),b=read('2027-minnesota-independent-review-unified-index-v5-20261211.json'),c=read('2027-minnesota-residual-candidate-census-v5-20261211.json'),p=read('2027-minnesota-five-manual-exact-review-20261211.json'),before=read('2027-minnesota-residual-candidate-census-v4-20261211.json');
 assert.equal(b.rows.length,300);assert.equal(new Set(b.rows.map(r=>r.key)).size,300);assert.equal(b.sources.length,156);assert.equal(b.rows.filter(r=>r.baseline).length,117);
 assert.deepEqual(c.summary,{total:3042,strong:2044,reviewCandidates:300,held:698,baseline:533,baselineStrong:363,baselineReview:117,baselineHeld:53});
 assert.equal(c.rows.length,3042);assert.equal(new Set(c.rows.map(r=>r.key)).size,3042);assert.equal(Object.values(c.counts).reduce((a,b)=>a+b),3042);
 for(const r of a.rows)assert.deepEqual(b.rows.find(x=>x.key===r.key),r);
 for(const r of before.rows.filter(x=>!p.rows.some(y=>y.key===x.key)))assert.deepEqual(c.rows.find(x=>x.key===r.key),r);
 assert.deepEqual(b.sources.map(({choiceKeys,...s})=>s),a.sources.map(({choiceKeys,...s})=>s));
 assert.equal(p.rows.length,5);assert.equal(p.summary.requests,4);assert.equal(p.summary.bytes,1631571);assert.equal(new Set(p.rows.map(r=>r.journal.url+'|'+r.selected.rollId)).size,5);
 for(const r of p.rows){const x=b.rows.find(x=>x.key===r.key);assert.equal(x.cohort,'manual-exact-munson');assert.equal(x.rosterSha256,r.panel.canonicalRosterSha256);assert.equal(x.journalContextSha256,r.selected.journalContextSha256);assert.equal(x.choice,r.selected.choice);assert.equal(x.yeas,r.selected.yeas);assert.equal(x.nays,r.selected.nays);assert.equal(x.baseline,false);assert.equal(x.servingEligible,false);assert.equal(x.canonicalWriteAllowed,false);assert.equal(x.originalRetained,false);assert.equal(x.newStrongPromotion,false);assert.equal(x.modelWeight,0);assert.equal(x.independentReviewRequired,true);assert.equal(c.rows.find(y=>y.key===x.key).disposition,'ADDITIONAL_MANUAL_EXACT_REVIEW_CANDIDATE');for(const kind of ['detail','journal'])assert.ok(b.sources.find(s=>s.kind===kind&&s.url===x[kind].url&&s.sha256===x[kind].sha256&&s.bytes===x[kind].bytes).choiceKeys.includes(x.key));}
 const minor=b.rows.find(x=>x.key==='15496:257:HF445:2021-02-10:375:1'),major=b.rows.find(x=>x.key==='15496:257:HF445:2021-02-10:376:1');assert.equal(minor.rosterSha256,major.rosterSha256);assert.notEqual(minor.detailPanelEventKey,major.detailPanelEventKey);assert.notEqual(minor.journalContextSha256,major.journalContextSha256);assert.notEqual(minor.question,major.question);
 const midnight=p.rows.filter(x=>x.bill==='HF9');assert.equal(midnight.length,4);assert.ok(midnight.every(x=>x.detailDate==='2021-07-01'&&x.legislativeDate==='2021-06-30'&&x.journal.url.endsWith('.htm')));assert.ok(midnight[0].selected.context.local.some(x=>x.text.includes('after 12:00 midnight')));
});

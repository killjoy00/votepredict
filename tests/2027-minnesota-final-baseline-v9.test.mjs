import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>JSON.parse(readFileSync('docs/evaluation/source-proof/'+p,'utf8'));
test('13-key page scope diagnostic: 12 exact in-range proposals and one explicit locator hold',()=>{
 const old=read('2027-minnesota-independent-review-unified-index-v8-20261211.json'),idx=read('2027-minnesota-independent-review-unified-index-v9-20261211.json'),c=read('2027-minnesota-residual-candidate-census-v9-20261211.json'),prior=read('2027-minnesota-residual-candidate-census-v8-20261211.json'),p=read('2027-minnesota-final-baseline-group-0-20261211.json');
 assert.equal(p.summary.requests,6);assert.equal(p.summary.bytes,3636518);assert.equal(p.rows.length,13);assert.equal(p.reviewProposals.length,12);assert.equal(p.heldKeys.length,1);const s=p.sources[0].pageScope;assert.equal(s.allHeadersVerified,true);assert.equal(s.headers,434);assert.equal(s.firstPrintedPage,6329);assert.equal(s.lastPrintedPage,6762);assert.equal(s.priorWholeBatchGate,false);assert.equal(s.locatorCoverage.filter(x=>!x.inVerifiedPrintedRange).length,1);
 assert.equal(idx.rows.length,342);assert.equal(idx.sources.length,172);assert.equal(idx.summary.independentlyReviewedStaged,330);assert.equal(idx.summary.pendingIndependentStagedReview,12);assert.equal(idx.summary.researchOnlyOversizedPins,5);assert.equal(idx.summary.incrementalNewAcquisitionPins,0);
 assert.deepEqual(c.summary,{total:3042,strong:2044,reviewCandidates:342,held:656,baseline:533,baselineStrong:363,baselineReview:138,baselineHeld:32});assert.equal(c.counts.BASELINE_PUBLISHER_LOCATOR_OUTSIDE_VERIFIED_PDF,1);
 for(const row of old.rows)assert.deepEqual(idx.rows.find(x=>x.key===row.key),row);
 for(const pin of old.sources)assert.deepEqual(idx.sources.find(x=>x.kind===pin.kind&&x.url===pin.url),pin);
 const keys=new Set(p.rows.map(x=>x.key));for(const row of prior.rows){const x=c.rows.find(y=>y.key===row.key);if(!keys.has(row.key))assert.deepEqual(x,row);else assert.equal(row.disposition,'SIZE_CAP_HOLD');}
 for(const r of p.reviewProposals){const x=idx.rows.find(y=>y.key===r.key),row=p.rows.find(y=>y.key===r.key);assert.equal(x.rosterSha256,row.panel.canonicalRosterSha256);assert.equal(x.choice,r.selected.choices[x.member]);assert.equal(x.journalContextSha256,r.selected.journalContextSha256);assert.equal(x.journalResearchOnlyAboveArchiveCap,true);assert.equal(x.servingEligible,false);assert.equal(x.canonicalWriteAllowed,false);assert.equal(x.newStrongPromotion,false);assert.equal(x.originalRetained,false);assert.equal(x.modelWeight,0);}
 const held=p.heldKeys[0];assert.equal(held.key,'15496:257:SF970:2021-04-22:6326:20');assert.equal(held.publisherPage,'6326');assert.deepEqual(held.verifiedPdfRange,[6329,6762]);assert.equal(idx.rows.some(x=>x.key===held.key),false);
});

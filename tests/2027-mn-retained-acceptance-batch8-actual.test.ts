import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkReadback,loadContract,type Readback} from '../scripts/check-2027-mn-retained-acceptance.js';

test('actual Dec 14 Minnesota cumulative batch 8 checkpoint passes hardened acceptance and preserves prior actual bindings',()=>{
 const raw=readFileSync('docs/evaluation/source-proof/2027-mn-retained-acceptance-batch8-actual-20261214.json');
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'667b5cf67a034305ffd493218550b84cd6c88c41');
 const snapshot=JSON.parse(raw.toString('utf8')) as Readback;
 const out=checkReadback(loadContract(),snapshot);
 assert.equal(out.status,'PASS_RETAINED_PAIR_PROOF_ALIGNMENT_ONLY');
 assert.equal(out.observedAt,'2026-12-14T18:25:05.731Z');
 assert.equal(out.starts,8);
 assert.equal(out.paired,2233);
 assert.equal(out.pendingPairs,64);
 assert.equal(out.baselinePaired,388);
 assert.equal(out.expandedPaired,1845);
 assert.equal(out.priorStrong,1991);
 assert.equal(out.priorReviewedStaged,242);
 assert.equal(out.sharedReview,535);
 assert.deepEqual(out.byMember,{"15393":{"paired":808,"baseline":17,"expanded":791},"15496":{"paired":1000,"baseline":330,"expanded":670},"15524":{"paired":425,"baseline":41,"expanded":384}});
 assert.equal(out.positiveHeld,605);
 assert.equal(out.unresolvedHeld,140);
 assert.equal(out.servingEligible,false);
 assert.equal(out.canonicalWriteAllowed,false);
 assert.equal(out.independentCertification,false);
 const prior=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-mn-retained-acceptance-batch2-actual-20261214.json','utf8')) as Readback;
 const byKey=new Map(snapshot.results[6].rows.map(row=>[row.key,row]));
 assert.equal(prior.results[6].rows.length,1473);
 for(const old of prior.results[6].rows)assert.deepEqual(byKey.get(old.key),old);
 const batchCounts:Record<string,number>={};
 for(const row of snapshot.results[6].rows){const batch=String(row.detail_batch);batchCounts[batch]=(batchCounts[batch]??0)+1;}
 assert.deepEqual(batchCounts,{'existing-detail':647,'mn-detail-original-1':586,'mn-detail-original-2':240,'mn-detail-original-3':150,'mn-detail-original-4':149,'mn-detail-original-5':75,'mn-detail-original-6':75,'mn-detail-original-7':126,'mn-detail-original-8':185});
});

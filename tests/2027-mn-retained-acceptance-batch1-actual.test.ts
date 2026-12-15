import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkReadback,loadContract,type Readback} from '../scripts/check-2027-mn-retained-acceptance.js';

test('actual Dec 14 Minnesota detail batch 1 readback passes hardened acceptance checker',()=>{
 const raw=readFileSync('docs/evaluation/source-proof/2027-mn-retained-acceptance-batch1-actual-20261214.json');
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'d248efe48a7011932050f62b4ef8711711b5d2df');
 const snapshot=JSON.parse(raw.toString('utf8')) as Readback;
 const out=checkReadback(loadContract(),snapshot);
 assert.equal(out.status,'PASS_RETAINED_PAIR_PROOF_ALIGNMENT_ONLY');
 assert.equal(out.observedAt,'2026-12-14T16:19:42.132Z');
 assert.equal(out.paired,1233);
 assert.equal(out.pendingPairs,1064);
 assert.equal(out.baselinePaired,388);
 assert.equal(out.expandedPaired,845);
 assert.equal(out.priorStrong,1067);
 assert.equal(out.priorReviewedStaged,166);
 assert.equal(out.sharedReview,212);
 assert.deepEqual(out.byMember,{'15393':{paired:343,baseline:17,expanded:326},'15496':{paired:659,baseline:330,expanded:329},'15524':{paired:231,baseline:41,expanded:190}});
 assert.equal(out.positiveHeld,605);
 assert.equal(out.unresolvedHeld,140);
 assert.equal(out.servingEligible,false);
 assert.equal(out.canonicalWriteAllowed,false);
 assert.equal(out.independentCertification,false);
});

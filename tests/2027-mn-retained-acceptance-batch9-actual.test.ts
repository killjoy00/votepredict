import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkReadback,loadContract,type Readback} from '../scripts/check-2027-mn-retained-acceptance.js';

test('final actual Minnesota nine-batch snapshot passes hardened acceptance and preserves every earlier binding',()=>{
 const raw=readFileSync('docs/evaluation/source-proof/2027-mn-retained-acceptance-batch9-actual-20261214.json');
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'e4c01a529cc943e835322c8287072b1941769385');
 const snapshot=JSON.parse(raw.toString('utf8')) as Readback;
 const out=checkReadback(loadContract(),snapshot);
 assert.equal(out.status,'PASS_RETAINED_PAIR_PROOF_ALIGNMENT_ONLY');
 assert.equal(out.observedAt,"2026-12-14T19:15:14.359Z");
 assert.equal(out.starts,9);
 assert.equal(out.paired,2297);
 assert.equal(out.pendingPairs,0);
 assert.equal(out.baselinePaired,388);
 assert.equal(out.baselineWithheld,145);
 assert.equal(out.expandedPaired,1909);
 assert.equal(out.priorStrong,2044);
 assert.equal(out.priorReviewedStaged,253);
 assert.equal(out.sharedReview,599);
 assert.deepEqual(out.byMember,{"15393":{"paired":845,"baseline":17,"expanded":828},"15496":{"paired":1015,"baseline":330,"expanded":685},"15524":{"paired":437,"baseline":41,"expanded":396}});
 assert.equal(out.positiveHeld,605);
 assert.equal(out.unresolvedHeld,140);
 assert.equal(out.servingEligible,false);
 assert.equal(out.canonicalWriteAllowed,false);
 assert.equal(out.independentCertification,false);
 const byKey=new Map(snapshot.results[6].rows.map(row=>[row.key,row]));
 for(const n of [1,2,8]){
  const prior=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-mn-retained-acceptance-batch'+n+'-actual-20261214.json','utf8')) as Readback;
  for(const old of prior.results[6].rows)assert.deepEqual(byKey.get(old.key),old);
 }
 const batchCounts:Record<string,number>={};
 for(const row of snapshot.results[6].rows){const batch=String(row.detail_batch);batchCounts[batch]=(batchCounts[batch]??0)+1;}
 assert.deepEqual(batchCounts,{'existing-detail':647,'mn-detail-original-1':586,'mn-detail-original-2':240,'mn-detail-original-3':150,'mn-detail-original-4':149,'mn-detail-original-5':75,'mn-detail-original-6':75,'mn-detail-original-7':126,'mn-detail-original-8':185,'mn-detail-original-9':64});
});

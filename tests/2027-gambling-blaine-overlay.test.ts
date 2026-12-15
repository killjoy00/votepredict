import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
test('Blaine candidate is deduplicated by member/topic and never alters admitted replay',()=>{
 const result=JSON.parse(execFileSync(process.execPath,['scripts/plan-2027-gambling-blaine-overlay.mjs'],{encoding:'utf8',timeout:30000}));
 assert.deepEqual(result.addedTopics,['charitable','tax_revenue_regulation']);
 assert.equal(result.proposed.direct,797);
 assert.equal(result.proposed.recent,552);
 assert.equal(result.proposed.incoming,35);
 assert.equal(result.proposed.covered,164);
 assert.equal(result.proposed.incomingCovered,14);
 assert.equal(result.proposed.incomingGap,37);
 assert.equal(result.productionAdmissionVerified,false);
 assert.equal(result.originalRetentionVerified,false);
 assert.equal(result.modelWeight,0);
});

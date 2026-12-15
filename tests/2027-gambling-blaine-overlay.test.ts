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

test('source-reviewed Blaine overlay admits only research and preserves original baseline',()=>{
 const out=execFileSync(process.execPath,['--input-type=module','-e',`import assert from 'node:assert/strict';import {loadResearchReplay} from './scripts/replay-2027-gambling-research.mjs';import {loadVerifiedBlaineResearch} from './scripts/plan-2027-gambling-blaine-overlay.mjs';const base=loadResearchReplay(),next=loadVerifiedBlaineResearch();assert.equal(base.summary.direct,795);assert.equal(next.summary.direct,797);assert.equal(next.summary.recent,552);assert.equal(next.summary.incoming,35);assert.equal(next.summary.incomingCovered,14);assert.equal(next.summary.distinctMemberRefs,1565);assert.equal(next.summary.ledgerOperations,523);const f=next.rows.find(r=>String(r.lrlId)==='15691');assert.equal(f.cells.charitable.refs.length,4);assert.equal(f.cells.tax_revenue_regulation.refs.length,2);assert.equal(f.cells.sports.refs.length,0);assert.equal(f.cells.safeguards.refs.length,0);assert.ok(Object.values(f.cells).every(c=>c.presentPosition==='unknown'&&c.productionAdmission==='not_certified'));assert.equal(next.originalRetentionVerified,false);assert.equal(next.productionAdmissionVerified,false);assert.equal(next.modelWeight,0);console.log('pass');`],{encoding:'utf8',timeout:30000});assert.equal(out.trim(),'pass');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
test('December 14 gambling evidence replay verifies exact source blobs, 517 changes, and all 201 identities',()=>{
 const r=JSON.parse(execFileSync(process.execPath,['scripts/replay-2027-gambling-research.mjs'],{encoding:'utf8',timeout:30000}));
 assert.deepEqual([r.summary.denominator,r.summary.direct,r.summary.recent,r.summary.incoming,r.summary.covered,r.summary.incomingCovered],[2613,795,550,33,163,13]);
 assert.deepEqual([r.summary.excludedV13,r.summary.reclassifiedV14,r.summary.reclassifiedV11,r.summary.reclassifiedV12,r.summary.ledgerOperations],[41,41,37,37,517]);
 assert.deepEqual([r.productionAdmissionVerified,r.servingEligible,r.canonicalWriteAllowed,r.modelWeight],[false,false,false,0]);
});
test('replay rejects altered choice, missing source pointer, and wrong roster identity',()=>{
 const output=execFileSync(process.execPath,['--input-type=module','-e',`import assert from 'node:assert/strict';import {readResearchInputs,replayGamblingResearch} from './scripts/replay-2027-gambling-research.mjs';const {ledger,inputs}=readResearchInputs();const a=structuredClone(ledger);a.operations.find(x=>x.op==='exclude').expected.choice='invalid';assert.throws(()=>replayGamblingResearch(a,inputs),/expected old reference/);const b=structuredClone(ledger);b.operations[0].source.pointer='missing';assert.throws(()=>replayGamblingResearch(b,inputs),/missing source pointer/);const c=structuredClone(ledger);c.members[0].seat='invalid';assert.throws(()=>replayGamblingResearch(c,inputs),/roster mismatch/);console.log('pass');`],{encoding:'utf8',timeout:30000});assert.equal(output.trim(),'pass');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRecoveredQueue,assessRecovered} from '../scripts/probe-2027-minnesota-recovered-roster-replay.mjs';
test('frozen recovered journal cohort contains 472 unique candidates and exact recovered pins',()=>{
 const batches=loadRecoveredQueue(),all=batches.flat();
 assert.equal(batches.length,16);assert.equal(all.length,472);
 assert.equal(new Set(all.map(({e})=>e.key)).size,472);
 assert.equal(all.filter(({e})=>e.detailPinRecovered).length,55);
 assert.equal(all.filter(({e})=>e.sourceFormat==='pdf').length,389);
 assert.equal(all.filter(({e})=>e.sourceFormat==='html').length,83);
 for(const b of batches)assert.ok(new Set(b.flatMap(({e})=>[e.detailSourceUrl,e.journalSourceUrl])).size<=15);
});
test('recovered evidence must exist and agree with the full exact roster and question',()=>{
 const hash='a'.repeat(64),r={rollId:'0:1',bill:'HF1',yeas:2,nays:1,choices:{15496:'yea'},firstPrintedPage:5,lastPrintedPage:5,question:'The question was taken on the passage of the bill and the roll was called.',outcome:'The bill was passed.',billAnchor:null,canonicalRosterSha256:hash,namedListSha256:'b'.repeat(64),journalContextSha256:'c'.repeat(64)};
 const t={lrlId:'15496',eventKey:'257:HF1:2021-02-01:5:1',bill:'HF1',choice:'yea',yeas:2,nays:1,detailPage:'5'};
 const p={description:'H.F. NO. 1 Passage',amendment:'',canonicalRosterSha256:hash};
 assert.throws(()=>assessRecovered(t,p,[r],[]),/MISSING_PRIOR_EVIDENCE/);
 const prior={...r,status:'RECOVERY_MACHINE_MATCH'};
 assert.equal(assessRecovered({...t,evidence:prior},p,[r],[]).status,'UNIQUE_FULL_ROSTER_AND_QUESTION_KIND');
 assert.equal(assessRecovered({...t,evidence:{...prior,question:'different'}},p,[r],[]).reason,'PRIOR_EVIDENCE_DIFFERS');
 assert.equal(assessRecovered({...t,evidence:prior},p,[r],[{...t,eventKey:'other',journalPage:'5'}]).reason,'OTHER_KNOWN_TUPLE_COMPETITOR');
});

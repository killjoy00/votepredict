import test from 'node:test';
import assert from 'node:assert/strict';
import {HOUSE_SESSION_INDEX_SCOPE,parseHouseSessionIndex} from '../src/operations/2027-preseason-house-session-index.js';
test('all four relevant regular and ten special-session native keys are distinct and term scoped',()=>{
 assert.equal(HOUSE_SESSION_INDEX_SCOPE.length,14);assert.equal(new Set(HOUSE_SESSION_INDEX_SCOPE.map(x=>x.key)).size,14);
 assert.equal(HOUSE_SESSION_INDEX_SCOPE.filter(x=>x.label.includes('Regular Session')).length,4);
 assert.equal(HOUSE_SESSION_INDEX_SCOPE.filter(x=>x.members.includes('15393' as never)).length,2);
 assert.equal(HOUSE_SESSION_INDEX_SCOPE.some(x=>String(x.key)==='2017'),false);
});
test('summary discovery preserves exact bill identifiers, counts excluded resolutions, rejects conflicting aliases',()=>{
 const raw=(items:unknown)=>Buffer.from(JSON.stringify(items));
 assert.deepEqual(parseHouseSessionIndex(raw([{Number:'HF0007'},{Number:'HF0007'},{Number:'SF2'},{Number:'HC1'},{Number:'unrecognized'},{Number:null}])),{summaryRows:6,billIdentifiers:['HF0007','SF2'],excludedResolutionCounts:{HC:1},unclassifiedRows:2});
 assert.throws(()=>parseHouseSessionIndex(raw([{Number:'HF7'},{Number:'HF0007'}])),/INDEX_IDENTIFIER_ALIAS_CONFLICT/);
 assert.throws(()=>parseHouseSessionIndex(raw({Number:'HF1'})),/INDEX_ROWS/);
});

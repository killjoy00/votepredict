import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {capturePartyOnlyComparator,scorePartyOnlyComparator} from '../src/evaluation/party-only-prospective.js';

const input={
 schemaVersion:'forecast-input-manifest-v1',asOf:'2027-02-01T12:00:00Z',modelConfig:{modelVersion:'member-eb-v1.2-decay180'},
 passageRule:{kind:'fixed',requiredYes:2},
 modelInputs:[
  {membershipId:'a',serving:{party:'R',global:{yes:8,total:10},partyHistory:{yes:1,total:2},memberHistory:{yes:0,total:100},analogueYesRate:0}},
  {membershipId:'b',serving:{party:'R',global:{yes:8,total:10},partyHistory:{yes:1,total:2},memberHistory:{yes:100,total:100},analogueYesRate:1}},
  {membershipId:'c',serving:{party:'DFL',global:{yes:8,total:10}}}
 ]
};
function capture(manifest:unknown=input,membershipIds=['a','b','c']){
 const manifestJson=JSON.stringify(manifest);return capturePartyOnlyComparator({revisionId:'revision',manifestJson,manifestSha256:createHash('sha256').update(manifestJson).digest('hex'),membershipIds,capturedAt:'2027-02-01T12:01:00Z'});
}
test('party-only comparator ignores member and analogue evidence, preserves fixed rule and exact denominator',()=>{
 const receipt=capture();
 assert.deepEqual(receipt.members.map(m=>[m.membershipId,m.probability]),[['a',0.5],['b',0.5],['c',0.8]]);
 assert.equal(receipt.expectedYes,1.8);
 assert.deepEqual(capture(),receipt);
 assert.throws(()=>capture(input,['a','a','c']),/denominator/);
 const changed=structuredClone(input);changed.modelInputs[1].serving.partyHistory={yes:2,total:2};
 assert.throws(()=>capture(changed),/Inconsistent party/);
 const result=scorePartyOnlyComparator(receipt,{revisionId:'revision',occurredOn:'2027-02-03',actualPassed:true,actualYes:2,pairs:[{membershipId:'a',outcome:1},{membershipId:'c',outcome:0}]});
 assert.equal(result.memberOutcomes,2);assert.equal(result.byParty.length,2);
 assert.throws(()=>scorePartyOnlyComparator({...receipt,expectedYes:4},{revisionId:'revision',occurredOn:'2027-02-03',actualPassed:true,actualYes:2,pairs:[{membershipId:'a',outcome:1}]}),/lineage mismatch/);
});

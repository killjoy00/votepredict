import assert from 'node:assert/strict';
import {test} from 'node:test';
import {legacyTallyLabel,sampledEmptyMessage} from '../src/legislators/preseason-minnesota-display';

test('fully covered samples and absent samples have distinct explanations',()=>{
 assert.match(sampledEmptyMessage(1),/All sampled votes are included/);
 assert.match(sampledEmptyMessage(0),/No sampled votes are available/);
});

test('only the disputed Munson SF4062 roll has its tally withheld, independent of paired data',()=>{
 const row={kind:'recovered' as const,key:'257:SF4062:2022-04-28:12416:3',yeas:68,nays:62};
 const notice=legacyTallyLabel(row,'15496');
 assert.match(notice,/roll call and journal disagree/);
 assert.doesNotMatch(notice,/68|62/);
 for(const panel of ['12411:1','12415:2','12417:4','12419:5','12420:6']){
  assert.match(legacyTallyLabel({...row,key:'257:SF4062:2022-04-28:'+panel},'15496'),/^Printed tally/);
 }
 assert.equal(legacyTallyLabel(row,'15524'),'Printed tally 68 Yes / 62 No');
 assert.match(legacyTallyLabel({...row,kind:'sampled'}),/^Printed tally/);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hasDisputedTally,sampledEmptyMessage} from '../src/legislators/preseason-minnesota-display';

test('fully covered samples and absent samples have distinct explanations',()=>{
 assert.match(sampledEmptyMessage(1),/All sampled votes are included/);
 assert.match(sampledEmptyMessage(0),/No sampled votes are available/);
});

test('only the disputed Munson SF4062 roll has its tally withheld, independent of paired data',()=>{
 const key='257:SF4062:2022-04-28:12416:3';
 assert.ok(hasDisputedTally('15496',key));
 assert.equal(hasDisputedTally('15524',key),false);
 assert.equal(hasDisputedTally(undefined,key),false);
 for(const panel of ['12411:1','12415:2','12417:4','12419:5','12420:6']){
  assert.equal(hasDisputedTally('15496','257:SF4062:2022-04-28:'+panel),false);
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {checkScope,targets,inspect} from '../scripts/probe-2027-minnesota-five-manual-exact.mjs';
import {canonicalRoster} from '../scripts/probe-2027-minnesota-journal-recovery.mjs';
test('frozen five held rows and four exact in-cap pins',()=>{checkScope();assert.equal(targets.length,5);assert.equal(new Set(targets.map(t=>t.key)).size,5);});
test('only exact full roster and printed span matches',()=>{
 const t={...targets[0],yeas:1,nays:1,pages:[375,375]};
 const texts=['Winkler moved to lay the minority report concerning H. F. No. 445 on the table.','The question was taken on the Winkler motion and the roll was called. There were 1 yeas and 1 nays as follows:','Those who voted in the affirmative were:','Smith','Those who voted in the negative were:','Munson','The motion prevailed.'];
 const p={issues:[],duplicatedPages:[],segments:[{id:0,blocks:texts.map(s=>({page:375,s}))}]};
 const good={canonicalRosterSha256:canonicalRoster(['Smith'],['Munson'])};
 assert.equal(inspect(p,t,good).matches.length,1);
 assert.equal(inspect(p,t,{canonicalRosterSha256:canonicalRoster(['Munson'],['Smith'])}).matches.length,0);
 assert.equal(inspect(p,{...t,pages:[375,376]},good).matches.length,0);
});

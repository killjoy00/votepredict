import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRoutedRolls,matchRoutedRows,buildQueue} from '../scripts/probe-2027-minnesota-routed-journal-rolls.mjs';
const blocks=(strings)=>strings.map(s=>({s,page:40}));
const roll=['H. F. No. 5, A bill for an act relating to education.','The bill was read for the third time and placed upon its final passage.','The question was taken on the passage of the bill and the roll was called. There were 1 yeas and 1 nays as follows:','Those who voted in the affirmative were:','Dorholt','Those who voted in the negative were:','Munson','The bill was passed and its title agreed to.'];
const target={lrlId:'15393',eventKey:'239:HF5:2013-01-24:40:1',date:'2013-01-24',bill:'HF5',journalPage:'40',choice:'yea',yeas:1,nays:1};
test('explicit local bill, full named rosters and question/outcome are required',()=>{
 const {rolls,stages}=parseRoutedRolls(blocks(roll));assert.equal(stages.explicitBill,1);assert.equal(rolls[0].choices['15393'],'yea');assert.equal(rolls[0].choices['15496'],'nay');assert.equal(rolls[0].choices['15524'],null);
 assert.equal(matchRoutedRows(rolls,[target])[0].status,'strict_machine_question_outcome_candidate');
 for(const changed of [{bill:'HF6'},{journalPage:'41'},{choice:'nay'},{yeas:2},{lrlId:'15524'}])assert.equal(matchRoutedRows(rolls,[{...target,...changed}])[0].status,'NO_STRICT_ROLL_MATCH');
});
test('duplicate event tuples and repeated same-member occurrences are held, two members on one roll are allowed',()=>{
 const {rolls}=parseRoutedRolls(blocks(roll));
 assert.equal(matchRoutedRows(rolls,[target,{...target,eventKey:'different'}])[0].status,'AMBIGUOUS_ROLL');
 assert.equal(matchRoutedRows([...rolls,{...rolls[0],rollBlock:99}],[target])[0].status,'AMBIGUOUS_ROLL');
 assert.equal(matchRoutedRows(rolls,[target,{...target,lrlId:'15496',choice:'nay'}]).filter(x=>x.status==='strict_machine_question_outcome_candidate').length,2);
});
test('previous roll context not borrowed, omitted outcome and disjoint-roster failure held',()=>{
 const s=roll.slice(2);assert.equal(parseRoutedRolls(blocks([...roll,...s])).rolls.length,1);
 assert.equal(parseRoutedRolls(blocks(roll.slice(0,-1))).rolls.length,0);
 assert.equal(parseRoutedRolls(blocks(roll.map(x=>x==='Munson'?'Dorholt':x))).rolls.length,0);
});
test('explicit excusal statement separates question from tally without treating absence as vote',()=>{
 const s=['The question was taken on the passage of the bill and the roll was called.','Pursuant to rule 2.05, Cantrell was excused from voting on final passage of H. F. No. 5.','There were 1 yeas and 1 nays as follows:',...roll.slice(3)];
 const {rolls}=parseRoutedRolls(blocks(s));assert.equal(rolls.length,1);assert.equal(rolls[0].choices['15524'],null);
});
test('reconstructs 3038 routed keys and preserves four unresolved keys',()=>{
 const {targets,unrouted}=buildQueue();assert.equal(unrouted.length,4);assert.equal(targets.reduce((n,x)=>n+x.targets.length,0),3038);assert.equal(new Set(targets.flatMap(x=>x.targets.map(y=>y.lrlId+':'+y.eventKey))).size,3038);
});

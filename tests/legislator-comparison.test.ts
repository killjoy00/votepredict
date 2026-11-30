import test from 'node:test';
import assert from 'node:assert/strict';
import {comparePeople,compareFilters,comparableScope,compareSummary,filterSharedVotes,comparisonPage,compareQuery,type SharedVote} from '../src/legislators/comparison.js';
const a:SharedVote={event_id:'a',session_name:'2025-26',chamber_name:'Senate',session_id:'s',chamber_id:'c',occurred_on:'2025-02-01',bill_identifier:'SF 12',bill_title:'Education',vote_kind:'amendment',motion_excerpt:'Amendment',motion_truncated:false,source_url:'https://example.org',source_kind:'journal',is_passage:false,committee:false,left_choice:'yea',right_choice:'nay',left_party:'DFL',right_party:'DFL'};
test('matched vote comparison excludes unknown choices and separates committee scope',()=>{
  const rows=[a,{...a,event_id:'b',right_choice:'yea'},{...a,event_id:'c',right_choice:null},{...a,event_id:'d',committee:true,right_choice:'yea'}];
  const f=compareFilters({},'one','two',rows);
  const summary=compareSummary(comparableScope(rows,f));
  assert.deepEqual(summary,{shared:3,agree:1,differ:1,unknown:1,n:2,agreement:0.5,leftYes:2,rightYes:1});
  assert.equal(compareSummary(comparableScope(rows,{...f,scope:'committee'})).agreement,1);
  assert.equal(compareSummary([]).agreement,undefined);
  const result=filterSharedVotes(rows,{...f,q:'SF12',result:'differ'});
  assert.equal(result.length,1);assert.equal(result[0].event_id,'a');
  assert.equal(comparisonPage(result,9).page,1);
  assert.ok(compareQuery({...f,scope:'all'},1).includes('scope=all'));
});
test('two valid distinct canonical people are required',()=>{
  const people=[{id:'1',name:'A'},{id:'2',name:'B'}];
  assert.equal(comparePeople({left:'1',right:'1'},people).duplicate,true);
  assert.equal(comparePeople({left:'1',right:'3'},people).right,undefined);
  assert.equal(comparePeople({left:'1',right:'2'},people).right?.name,'B');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { groupAuthorship, summarizeActivity, activityFilters, filterAuthorship, activityPage, activityQuery, type ActivityTerm, type AuthorReceipt, type RoleObservation } from '../src/legislators/activity.js';
const term: ActivityTerm = { membership_id:'m1',session_name:'2025-26',chamber:'senate',district:'1',party:'DFL' };
const next: ActivityTerm = {...term,membership_id:'m2',session_name:'2027-28'};
function receipt(overrides:Partial<AuthorReceipt>={}):AuthorReceipt {
  return {membership_id:'m1',bill_id:'b1',identifier:'SF 123',title:'Example education bill',introduced_at:null,recorded_source_passage:true,bill_source_url:null,family:'Revisor authorship snapshot',role:'Author (role unspecified)',record_type:'Listed at source snapshot',raw_name:'Example',match_method:'exact',added_on:null,removed_on:null,action_on:null,source_url:'https://example.org/',description:null,receipt_key:'r1',...overrides};
}
const role:RoleObservation = {membership_id:'m1',role:'chair',committee:'Education',senator_name:'Example',starts_on:null,ends_on:null,source_date:null,source_url:'https://example.org/',first_fetched_on:'2025-01-01',last_fetched_on:'2025-01-01',receipt_count:1};
test('group exact membership/bill IDs while preserving separate source and author-change receipts',()=>{
  const bills=groupAuthorship([receipt(),receipt({role:'chief',family:'Senate authorship inventory',receipt_key:'r2'}),receipt({role:'chief',record_type:'Struck as author',action_on:'2025-02-01',receipt_key:'r3'}),receipt({bill_id:'b2',recorded_source_passage:false}),receipt({membership_id:'m2',bill_id:'b3',recorded_source_passage:false})]);
  assert.equal(bills.length,3);
  assert.equal(bills[0].receipts.length,3);
  const [s,n]=summarizeActivity([term,next],bills,[role,{...role,role:'member',committee:'education',receipt_count:3},{...role,committee:null}]);
  assert.deepEqual([s.bills,s.chiefLabels,s.recordedPassage,s.committees,s.roleObservations],[2,1,1,1,3]);
  assert.deepEqual([n.bills,n.chiefLabels,n.recordedPassage,n.committees],[1,0,0,0]);
  const filters=activityFilters({term:'m1',type:'change',q:'SF123',page:'999'},[term,next]);
  assert.deepEqual(filterAuthorship(bills,filters).map(b=>b.billId),['b1']);
  assert.equal(activityPage(filterAuthorship(bills,filters),filters.page).page,1);
  assert.equal(activityQuery(filters,2),'?term=m1&type=change&q=SF123&page=2');
});
test('unknown filters and empty results do not invent labels or passage',()=>{
  const filters=activityFilters({term:'not-linked',type:'invalid',q:['x','y'],page:'-2'},[term]);
  assert.deepEqual(filters,{term:'all',type:'all',q:'',page:1});
  assert.equal(activityPage([],99).pages,1);
  const bills=groupAuthorship([receipt({recorded_source_passage:false})]);
  assert.equal(filterAuthorship(bills,{...filters,type:'chief'}).length,0);
  assert.equal(filterAuthorship(bills,{...filters,type:'passage'}).length,0);
  assert.equal(filterAuthorship(bills,{...filters,type:'change'}).length,0);
});

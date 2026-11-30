import test from 'node:test';
import assert from 'node:assert/strict';
import { countDirectoryScopes,directoryPage,directoryQuery,filterDirectory,parseDirectoryFilters,type DirectoryMembership } from '../src/legislators/directory.js';
function member(overrides:Partial<DirectoryMembership>={}):DirectoryMembership {
  return {legislator_id:'l1',membership_id:'m1',name:'Example Member',party:'DFL',district:'1A',title:'Representative',chamber_slug:'house',chamber_name:'House',session_slug:'2025-2026',session_name:'2025–26',starts_on:null,ends_on:null,status:'current',...overrides};
}
const rows=[member(),member({membership_id:'m2',session_slug:'2023-2024',session_name:'2023–24',status:'historical'}),member({legislator_id:'l2',membership_id:'m3',name:'Future Member',session_slug:'2027-2028',status:'future'}),member({legislator_id:'l3',membership_id:'m4',status:'non-current'})];
test('default directory is current only, all terms preserve membership vs person distinction',()=>{
  const filters=parseDirectoryFilters({},rows);
  assert.equal(filterDirectory(rows,filters).length,1);
  const all=directoryPage(filterDirectory(rows,{...filters,scope:'all'}),99);
  assert.deepEqual([all.total,all.people,all.page],[4,3,1]);
  assert.deepEqual(countDirectoryScopes(rows),{current:1,historical:1,future:1,'non-current':1});
});
test('explicit future and historical scopes, safe validated filter parameters, stable pages',()=>{
  const f=parseDirectoryFilters({scope:'future',q:'future member',term:'2027-2028',page:'99'},rows);
  assert.equal(filterDirectory(rows,f)[0]?.membership_id,'m3');
  assert.equal(directoryQuery(f,2),'?scope=future&term=2027-2028&q=future+member&page=2');
  assert.equal(filterDirectory(rows,parseDirectoryFilters({scope:'historical'},rows))[0]?.membership_id,'m2');
  const invalid=parseDirectoryFilters({scope:'bad',term:'bad',chamber:'bad',party:['DFL'],page:'-1'},rows);
  assert.deepEqual(invalid,{scope:'current',term:'all',chamber:'all',party:'all',q:'',page:1});
  assert.equal(directoryPage(Array.from({length:100},(_,i)=>member({membership_id:String(i)})),3).rows.length,4);
});

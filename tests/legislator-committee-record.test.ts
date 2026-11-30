import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCommitteeRecords,committeeFilters,filterCommitteeRecords,committeeSummary,committeePage,committeeQuery,type CommitteeRecord} from '../src/legislators/committee-record.js';
const a:CommitteeRecord={family:'accepted',record_key:'1',membership_id:'m',occurred_on:'2025-02-03',committee:'Education',bill_identifier:'SF 23',bill_title:'School funding',vote_kind:'amendment',motion_excerpt:'Motion to amend',motion_truncated:false,choice:'yea',yea_count:7,nay_count:3,source_kind:'senate_committee_minutes',source_url:'https://example.org/minutes',journal_page:null,names_match_tally:null};
const raw:CommitteeRecord={...a,family:'raw',names_match_tally:false};
test('committee ledger separates accepted and raw identities and holds conflicting choices',()=>{
  const r=normalizeCommitteeRecords([a,a,{...a,choice:'nay'},raw]);
  assert.equal(r.length,2);
  assert.equal(r[0].choice,null);
  assert.equal(committeeSummary(r,'accepted').total,1);
  assert.equal(committeeSummary(r,'accepted').conflicts,1);
  assert.equal(committeeSummary(r,'raw').total,1);
  assert.equal(committeeSummary(r,'raw').matched,0);
  assert.equal(a.choice,'yea');
});
test('filters preserve source family and literal search and clamp pages',()=>{
  const rows=[a,raw,{...raw,record_key:'2',names_match_tally:true}];
  const f=committeeFilters({family:'raw',q:'SF23',tally:'matched',term:'m',page:'99'},[{membership_id:'m'}],rows);
  const result=committeePage(filterCommitteeRecords(rows,f),f.page);
  assert.equal(result.total,1);
  assert.equal(result.rows[0].record_key,'2');
  assert.equal(result.page,1);
  assert.ok(committeeQuery(f,2).includes('family=raw'));
  const accepted=committeeFilters({family:'bad',tally:'matched',term:'wrong'},[],rows);
  assert.equal(accepted.tally,'all');
  assert.equal(filterCommitteeRecords(rows,accepted).length,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {accuracyFilters,accuracyRows,accuracySummary,accuracyStatus,type AccuracyRow} from '../src/legislators/forecast-accuracy.js';
const a:AccuracyRow={event_id:'1',forecast_id:'f',revision_id:'r',revision_number:1,research_mode:'quick',model_version:'m',generated_at:'2025-01-01',occurred_on:'2025-01-02',session_name:'2025',chamber_name:'House',membership_id:'member',bill_identifier:'HF 1',bill_title:'Bill',source_url:'https://example.org',prediction_present:true,yes_probability:0.8,actual_choice:'yea'};
test('accuracy excludes missing and unknown probabilities/outcomes and separates modes',()=>{
  const rows:AccuracyRow[]=[a,{...a,event_id:'2',yes_probability:0.2,actual_choice:'nay'},{...a,event_id:'3',yes_probability:null},{...a,event_id:'4',actual_choice:null},{...a,event_id:'5',prediction_present:false,yes_probability:null},{...a,event_id:'6',research_mode:'deep',actual_choice:'nay'}];
  const f=accuracyFilters({},rows),s=accuracySummary(accuracyRows(rows,f));
  assert.equal(s.n,2);assert.equal(s.accuracy,1);assert.ok(Math.abs(s.brier!-0.04)<1e-12);assert.equal(s.cannot,1);assert.equal(s.unknown,1);assert.equal(s.missing,1);
  assert.equal(s.bins.reduce((n,b)=>n+b.n,0),2);
  assert.equal(accuracySummary([]).accuracy,undefined);assert.equal(accuracySummary([]).brier,undefined);
  assert.equal(accuracyStatus({...a,yes_probability:NaN}),'cannot_predict');
  assert.equal(accuracySummary([a,{...a,yes_probability:0,actual_choice:'nay'}]).accuracy,1);
});

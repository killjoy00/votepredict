import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const asOf='2027-01-13T16:00:00Z', day='2027-01-12';
const start={schemaVersion:'2027-collection-event-v1',session:'2027-2028',day,runId:'123',state:'started',startedAt:'2027-01-12T16:00:00Z'};
const done={...start,schemaVersion:'2027-collection-report-v1',state:'completed_batch',finishedAt:'2027-01-12T16:01:00Z',counters:{requests:3,archived:3,failed:0}};
const retryStart={...start,runId:'124',startedAt:'2027-01-12T17:00:00Z'};
const retryDone={...done,runId:retryStart.runId,startedAt:retryStart.startedAt,finishedAt:'2027-01-12T17:01:00Z'};
const sample={verified:true,used:1,limit:10,observedAt:asOf,periodStart:'2027-01-01T00:00:00Z',periodEnd:'2027-02-01T00:00:00Z'};
const budget=Object.fromEntries(['vercelCpuHours','vercelMemoryGBHours','vercelInvocations','vercelTransferGB','neonCUHours','githubRunnerMinutes','aiUsd'].map(k=>[k,sample]));
const good={asOf,expectedDay:day,collectionExpected:true,receiptReadbackComplete:true,events:[start,done],budget};
const fixtures: [string,unknown,string,string][]=[
  ['successful bounded receipt',good,'PASS','COMPLETED'],
  ['missing',{...good,events:[]},'BLOCKED','MISSING'],
  ['interrupted',{...good,events:[start]},'BLOCKED','INTERRUPTED'],
  ['partial',{...good,events:[start,{...done,state:'partial_failure'}]},'BLOCKED','PARTIAL_FAILURE'],
  ['orphan',{...good,events:[done]},'BLOCKED','BLOCKED'],
  ['duplicate',{...good,events:[start,start,done]},'BLOCKED','BLOCKED'],
  ['duplicate terminal',{...good,events:[start,done,done]},'BLOCKED','BLOCKED'],
  ['unarchived responses',{...good,events:[start,{...done,counters:{requests:3,archived:2,failed:0}}]},'BLOCKED','BLOCKED'],
  ['incomplete readback',{...good,receiptReadbackComplete:false},'BLOCKED','UNVERIFIED'],
  ['not expected',{...good,collectionExpected:false,events:[]},'PASS','NOT_EXPECTED'],
  ['unexpected activity',{...good,collectionExpected:false},'BLOCKED','BLOCKED'],
  ['missing budget',{...good,budget:{}},'BLOCKED','COMPLETED'],
  ['stale budget',{...good,budget:{...budget,neonCUHours:{...sample,observedAt:'2027-01-11T16:00:00Z'}}},'BLOCKED','COMPLETED'],
  ['warning',{...good,budget:{...budget,vercelCpuHours:{...sample,used:7}}},'WARN','COMPLETED'],
  ['budget block',{...good,budget:{...budget,vercelCpuHours:{...sample,used:8.5}}},'BLOCKED','COMPLETED'],
  ['budget stop',{...good,budget:{...budget,vercelCpuHours:{...sample,used:10}}},'BLOCKED','COMPLETED'],
  ['second completion',{...good,events:[start,done,retryStart,retryDone]},'BLOCKED','BLOCKED'],
  ['overlap',{...good,events:[start,done,{...retryStart,startedAt:'2027-01-12T16:00:30Z'}]},'BLOCKED','BLOCKED'],
  ['nonoverlapping retry',{...good,events:[start,{...done,state:'partial_failure'},retryStart,retryDone]},'PASS','COMPLETED'],
  ['future day',{...good,expectedDay:'2027-01-14'},'BLOCKED','UNVERIFIED'],
  ['invalid day',{...good,expectedDay:'2027-02-30'},'BLOCKED','UNVERIFIED'],
  ['zero-budget spend',{...good,budget:{...budget,aiUsd:{...sample,used:1,limit:0}}},'BLOCKED','COMPLETED'],
];
for(const [name,input,status,collection] of fixtures){
  test('session ops monitor: '+name,()=>{
    const result=spawnSync(process.execPath,['scripts/inspect-session-operations.mjs'],{input:JSON.stringify(input),encoding:'utf8',timeout:5000});
    assert.ifError(result.error);
    const report=JSON.parse(result.stdout);
    assert.equal(report.status,status);
    assert.equal(report.collection,collection);
    assert.equal(report.authorization,false);
    assert.equal(result.status,status==='PASS'?0:status==='WARN'?1:2);
  });
}
test('session ops monitor: rejects invalid JSON without leaking input',()=>{
  const r=spawnSync(process.execPath,['scripts/inspect-session-operations.mjs'],{input:'invalid-secret-marker',encoding:'utf8',timeout:5000});
  assert.equal(r.status,2);
  assert.ok(!r.stdout.includes('invalid-secret-marker'));
  assert.ok(!r.stderr.includes('invalid-secret-marker'));
});

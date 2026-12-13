import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const asOf='2027-01-13T16:00:00Z', day='2027-01-12';
const start={schemaVersion:'2027-collection-event-v1',session:'2027-2028',day,runId:'123:1',state:'started',startedAt:'2027-01-12T16:00:00Z'};
const done={...start,schemaVersion:'2027-collection-report-v1',state:'completed_batch',finishedAt:'2027-01-12T16:01:00Z',counters:{requests:3,archived:3,failed:0,bytes:300}};
const retryStart={...start,runId:'124:1',startedAt:'2027-01-12T17:00:00Z'};
const retryDone={...done,runId:retryStart.runId,startedAt:retryStart.startedAt,finishedAt:'2027-01-12T17:01:00Z'};
const sample={verified:true,used:1,limit:10,observedAt:asOf,periodStart:'2027-01-01T00:00:00Z',periodEnd:'2027-02-01T00:00:00Z'};
const budget=Object.fromEntries(Object.entries({
  vercelCpuHours:['vercel-account','cpu-hours'],vercelProjectCpuHours:['votepredict-vercel','cpu-hours'],
  vercelMemoryGBHours:['vercel-account','GB-hours'],vercelInvocations:['vercel-account','count'],
  vercelCdnRequests:['vercel-account','count'],vercelTransferGB:['vercel-account','GB'],
  vercelOriginTransferGB:['vercel-account','GB'],neonCUHours:['votepredict-neon','CU-hours'],
  neonLogicalStorageGB:['votepredict-neon','GB'],neonTransferGB:['votepredict-neon','GB'],
  neonConnections:['votepredict-neon','count'],githubRunnerMinutes:['votepredict-github','minutes'],
  githubCollectorRunnerMinutes:['votepredict-collector','minutes'],aiUsd:['votepredict-ai','USD']
}).map(([k,[scope,unit]])=>[k,{...sample,scope,unit,periodKind:k.startsWith('vercel')?'rolling30d':'fixed',
  ...(k.startsWith('vercel')?{periodStart:'2026-12-14T16:00:00Z',periodEnd:asOf}:{})}]));
const good={asOf,expectedDay:day,collectionExpected:true,receiptReadbackComplete:true,receiptReadbackAt:asOf,events:[start,done],budget};
const summerAsOf='2027-07-13T05:10:00Z',summerDay='2027-07-12';
const summerStart={...start,day:summerDay,startedAt:'2027-07-12T05:00:00Z'};
const summerDone={...done,day:summerDay,startedAt:summerStart.startedAt,finishedAt:'2027-07-12T05:01:00Z'};
const summerBudget=Object.fromEntries(Object.entries(budget).map(([k,m])=>[k,{...m,observedAt:summerAsOf,
  periodStart:k.startsWith('vercel')?'2027-06-13T05:10:00Z':'2027-07-01T00:00:00Z',
  periodEnd:k.startsWith('vercel')?summerAsOf:'2027-08-01T00:00:00Z'}]));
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
  ['stale budget',{...good,budget:{...budget,neonCUHours:{...budget.neonCUHours,observedAt:'2027-01-11T16:00:00Z'}}},'BLOCKED','COMPLETED'],
  ['warning',{...good,budget:{...budget,vercelCpuHours:{...budget.vercelCpuHours,used:7}}},'WARN','COMPLETED'],
  ['budget block',{...good,budget:{...budget,vercelCpuHours:{...budget.vercelCpuHours,used:8.5}}},'BLOCKED','COMPLETED'],
  ['budget stop',{...good,budget:{...budget,vercelCpuHours:{...budget.vercelCpuHours,used:10}}},'BLOCKED','COMPLETED'],
  ['second completion',{...good,events:[start,done,retryStart,retryDone]},'BLOCKED','BLOCKED'],
  ['overlap',{...good,events:[start,done,{...retryStart,startedAt:'2027-01-12T16:00:30Z'}]},'BLOCKED','BLOCKED'],
  ['nonoverlapping retry',{...good,events:[start,{...done,state:'partial_failure'},retryStart,retryDone]},'PASS','COMPLETED'],
  ['future day',{...good,expectedDay:'2027-01-14'},'BLOCKED','UNVERIFIED'],
  ['invalid day',{...good,expectedDay:'2027-02-30'},'BLOCKED','UNVERIFIED'],
  ['start after success',{...good,events:[start,done,retryStart,{...retryDone,state:'partial_failure'}]},'BLOCKED','BLOCKED'],
  ['missing receipt readback time',{...good,receiptReadbackAt:undefined},'BLOCKED','UNVERIFIED'],
  ['receipt readback before Chicago day end',{...good,receiptReadbackAt:'2027-01-13T05:59:59Z'},'BLOCKED','UNVERIFIED'],
  ['receipt readback stale',{...good,expectedDay:'2027-01-11',receiptReadbackAt:'2027-01-12T15:59:59Z',events:[]},'BLOCKED','UNVERIFIED'],
  ['receipt recorded after readback',{...good,receiptReadbackAt:'2027-01-13T06:00:00Z',events:[{...start,startedAt:'2027-01-13T05:59:00Z'},{...done,startedAt:'2027-01-13T05:59:00Z',finishedAt:'2027-01-13T06:01:00Z'}]},'BLOCKED','BLOCKED'],
  ['summer Chicago midnight valid',{...good,asOf:summerAsOf,expectedDay:summerDay,receiptReadbackAt:summerAsOf,events:[summerStart,summerDone],budget:summerBudget},'PASS','COMPLETED'],
  ['summer UTC prior Chicago day',{...good,asOf:summerAsOf,expectedDay:summerDay,receiptReadbackAt:summerAsOf,events:[{...summerStart,startedAt:'2027-07-12T04:59:59Z'}],budget:summerBudget},'BLOCKED','BLOCKED'],
  ['current Chicago day',{...good,expectedDay:'2027-01-13'},'BLOCKED','UNVERIFIED'],
  ['impossible timestamp',{...good,asOf:'2027-02-30T16:00:00Z'},'BLOCKED','UNVERIFIED'],
  ['UTC date not Chicago day',{...good,events:[{...start,startedAt:'2027-01-12T05:59:59Z'}]},'BLOCKED','BLOCKED'],
  ['Chicago midnight valid',{...good,events:[{...start,startedAt:'2027-01-12T06:00:00Z'},{...done,startedAt:'2027-01-12T06:00:00Z',finishedAt:'2027-01-12T06:01:00Z'}]},'PASS','COMPLETED'],
  ['cross-midnight terminal',{...good,events:[{...start,startedAt:'2027-01-13T05:59:00Z'},{...done,startedAt:'2027-01-13T05:59:00Z',finishedAt:'2027-01-13T06:01:00Z'}]},'PASS','COMPLETED'],
  ['overduration',{...good,events:[start,{...done,finishedAt:'2027-01-12T16:12:01Z'}]},'BLOCKED','BLOCKED'],
  ['request cap',{...good,events:[start,{...done,counters:{...done.counters,requests:229,archived:229}}]},'BLOCKED','BLOCKED'],
  ['byte cap',{...good,events:[start,{...done,counters:{...done.counters,bytes:33554433}}]},'BLOCKED','BLOCKED'],
  ['wrong budget scope',{...good,budget:{...budget,vercelCpuHours:{...budget.vercelCpuHours,scope:'votepredict-vercel'}}},'BLOCKED','COMPLETED'],
  ['wrong budget unit',{...good,budget:{...budget,neonCUHours:{...budget.neonCUHours,unit:'minutes'}}},'BLOCKED','COMPLETED'],
  ['rolling period mismatch',{...good,budget:{...budget,vercelCpuHours:{...budget.vercelCpuHours,periodEnd:'2027-01-14T16:00:00Z'}}},'BLOCKED','COMPLETED'],
  ['fractional invocation',{...good,budget:{...budget,vercelInvocations:{...budget.vercelInvocations,used:1.5}}},'BLOCKED','COMPLETED'],
  ['zero-budget no spend',{...good,budget:{...budget,aiUsd:{...budget.aiUsd,used:0,limit:0}}},'PASS','COMPLETED'],
  ['zero-budget spend',{...good,budget:{...budget,aiUsd:{...budget.aiUsd,used:1,limit:0}}},'BLOCKED','COMPLETED'],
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

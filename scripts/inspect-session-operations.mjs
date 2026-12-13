// Offline advisory check only. No network, credentials, database or production actions.
import { readFileSync } from 'node:fs';
function inspectSessionOperations(input) {
  const metrics={
    vercelCpuHours:['vercel-account','cpu-hours'],vercelProjectCpuHours:['votepredict-vercel','cpu-hours'],
    vercelMemoryGBHours:['vercel-account','GB-hours'],vercelInvocations:['vercel-account','count'],
    vercelCdnRequests:['vercel-account','count'],vercelTransferGB:['vercel-account','GB'],
    vercelOriginTransferGB:['vercel-account','GB'],neonCUHours:['votepredict-neon','CU-hours'],
    neonLogicalStorageGB:['votepredict-neon','GB'],neonTransferGB:['votepredict-neon','GB'],
    neonConnections:['votepredict-neon','count'],githubRunnerMinutes:['votepredict-github','minutes'],
    githubCollectorRunnerMinutes:['votepredict-collector','minutes'],aiUsd:['votepredict-ai','USD']
  };
  const timestamp = v => {
    if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v))return NaN;
    const ms=Date.parse(v);
    if(!Number.isFinite(ms))return NaN;
    const [whole,fraction='']=v.slice(0,-1).split('.');
    return new Date(ms).toISOString()===whole+'.'+fraction.padEnd(3,'0')+'Z'?ms:NaN;
  };
  const validDay = d => typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d+'T00:00:00Z')) && new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
  const chicago = ms => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(ms).map(p=>[p.type,p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const asOf=timestamp(input?.asOf);
  const invalid=()=>({status:'BLOCKED',collection:'UNVERIFIED',findings:['INVALID_INPUT'],budget:[],authorization:false});
  if(!input || !Number.isFinite(asOf) || !validDay(input.expectedDay) || input.expectedDay>=chicago(asOf) || typeof input.collectionExpected!=='boolean' || typeof input.receiptReadbackComplete!=='boolean' || !Array.isArray(input.events) || input.events.length>20) return invalid();
  const readbackAt=timestamp(input.receiptReadbackAt);
  const receiptFresh=Number.isFinite(readbackAt)&&readbackAt<=asOf&&asOf-readbackAt<=86400000&&chicago(readbackAt)>input.expectedDay;
  const snapshotAt=receiptFresh?readbackAt:asOf;
  const findings=[];
  const add=code=>{if(!findings.includes(code))findings.push(code);};
  const runs=new Map();
  for(const e of input.events) {
    if(!e || e.day!==input.expectedDay || e.session!=='2027-2028' || typeof e.runId!=='string' || !/^[0-9]{1,20}:1$/.test(e.runId)) {add('INVALID_RECEIPT');continue;}
    const start=timestamp(e.startedAt);
    if(!Number.isFinite(start)||start>snapshotAt||chicago(start)!==e.day){add('INVALID_RECEIPT_TIME');continue;}
    const row=runs.get(e.runId)??{starts:[],terminals:[]};
    if(e.schemaVersion==='2027-collection-event-v1' && e.state==='started') row.starts.push(e);
    else if(e.schemaVersion==='2027-collection-report-v1' && ['completed_batch','partial_failure'].includes(e.state)){
      const end=timestamp(e.finishedAt);
      if(!Number.isFinite(end)||end<start||end>snapshotAt){add('INVALID_RECEIPT_TIME');continue;}
      if(end-start>12*60*1000)add('RUN_DURATION_EXCEEDED');
      const c=e.counters;
      if(!c||!['requests','archived','failed','bytes'].every(k=>Number.isSafeInteger(c[k])&&c[k]>=0)||
        c.requests>228||c.bytes>32*1024*1024||c.archived>c.requests||c.failed>c.requests||
        (e.state==='completed_batch'&&(c.failed!==0||c.requests===0||c.requests!==c.archived||c.bytes===0)))add('INVALID_COMPLETION_COUNTERS');
      row.terminals.push(e);
    }else {add('INVALID_RECEIPT');continue;}
    runs.set(e.runId,row);
  }
  let completed=0, started=0, interrupted=0, partial=0;
  const windows=[];
  for(const row of runs.values()){
    started+=row.starts.length;
    if(row.starts.length!==1||row.terminals.length>1){add('DUPLICATE_OR_ORPHAN_RECEIPT');continue;}
    const start=timestamp(row.starts[0].startedAt);
    if(!row.terminals.length){interrupted++;windows.push({start,end:snapshotAt});continue;}
    const end=row.terminals[0];
    if(end.startedAt!==row.starts[0].startedAt){add('MISMATCHED_RECEIPT');continue;}
    windows.push({start,end:timestamp(end.finishedAt),completed:end.state==='completed_batch'});
    if(end.state==='completed_batch')completed++;else partial++;
  }
  windows.sort((a,b)=>a.start-b.start);
  let latestEnd=-Infinity,successful=false;
  for(const w of windows){
    if(w.start<latestEnd)add('OVERLAPPING_OR_UNRESOLVED_RUN');
    if(successful)add('START_AFTER_SUCCESS');
    latestEnd=Math.max(latestEnd,w.end);
    if(w.completed)successful=true;
  }
  if(started>2||completed>1)add('RETRY_OR_COMPLETION_LIMIT_EXCEEDED');
  if(!input.collectionExpected && input.events.length)add('UNEXPECTED_COLLECTION');
  const invalidReceipts=findings.length>0;
  let collection='NOT_EXPECTED';
  if(!input.receiptReadbackComplete||!receiptFresh){collection='UNVERIFIED';if(!input.receiptReadbackComplete)add('RECEIPT_READBACK_INCOMPLETE');if(!receiptFresh)add('RECEIPT_READBACK_STALE_OR_INVALID');}
  else if(invalidReceipts)collection='BLOCKED';
  else if(input.collectionExpected){
    if(interrupted){collection='INTERRUPTED';add('COLLECTION_INTERRUPTED');}
    else if(completed===1){collection='COMPLETED';}
    else if(partial){collection='PARTIAL_FAILURE';add('COLLECTION_PARTIAL_FAILURE');}
    else {collection='MISSING';add('COLLECTION_MISSING');}
  }
  const budget=Object.entries(metrics).map(([metric,[scope,unit]])=>{
    const m=input.budget?.[metric];
    const observed=timestamp(m?.observedAt),start=timestamp(m?.periodStart),end=timestamp(m?.periodEnd);
    const rolling=scope.startsWith('vercel')||scope==='votepredict-vercel';
    const periodValid=rolling
      ?m?.periodKind==='rolling30d'&&end===observed&&end-start===30*86400000
      :m?.periodKind==='fixed'&&start<=observed&&observed<end&&asOf<end;
    if(!m||m.verified!==true||m.scope!==scope||m.unit!==unit||!periodValid||
      !Number.isFinite(observed)||!Number.isFinite(start)||!Number.isFinite(end)||start>=end||
      observed>asOf||asOf-observed>86400000||!Number.isFinite(m.used)||m.used<0||
      !Number.isFinite(m.limit)||m.limit<0||(unit==='count'&&(!Number.isSafeInteger(m.used)||!Number.isSafeInteger(m.limit))))return {metric,status:'UNVERIFIED'};
    const utilization=m.limit===0?(m.used===0?0:Infinity):m.used/m.limit;
    const status=utilization>=1?'STOP':utilization>=0.85?'BLOCKED':utilization>=0.7?'WARN':'OK';
    return {metric,status,utilization:Number.isFinite(utilization)?utilization:null};
  });
  let status='PASS';
  if(!['COMPLETED','NOT_EXPECTED'].includes(collection)||budget.some(b=>['STOP','BLOCKED','UNVERIFIED'].includes(b.status)))status='BLOCKED';
  else if(budget.some(b=>b.status==='WARN'))status='WARN';
  return {status,collection,findings,budget,authorization:false};
}
try {
  const raw=readFileSync(0);
  if(raw.length>256*1024) throw Error('Input too large');
  const result=inspectSessionOperations(JSON.parse(raw.toString('utf8')));
  console.log(JSON.stringify(result,null,2));
  if(result.status==='BLOCKED')process.exitCode=2;
  else if(result.status==='WARN')process.exitCode=1;
} catch {
  console.log(JSON.stringify({status:'BLOCKED',findings:['INVALID_INPUT'],authorization:false}));
  process.exitCode=2;
}

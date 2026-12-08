import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateExecutionQueue,QUEUE_PATH,assertGamblingFinanceReadOnlyApproval} from '../src/evidence/2027-gambling-finance-execution-plan.js';
const raw=readFileSync(QUEUE_PATH,'utf8'),roster=readFileSync('docs/evaluation/source-proof/2027-preseason-roster-20261126.json','utf8'),audit=readFileSync('docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json','utf8');
const parse=()=>JSON.parse(raw);
const verify=(q:unknown)=>validateExecutionQueue(JSON.stringify(q),roster,audit);
test('exact current and historical original queue remains bounded and disjoint',()=>{
 const p=validateExecutionQueue(raw,roster,audit);
 assert.equal(p.current.flat().length,201);assert.equal(p.current.length,11);
 assert.deepEqual(p.historical.map(s=>s.length),[20,20,19]);
 assert.equal(p.historical.flatMap(s=>s.flatMap(g=>g.pages)).length,69);
 assert.equal(p.summary.historicalTargets,90);assert.equal(p.summary.strict,52);assert.equal(p.summary.geometry,38);
 assert.equal(p.summary.verifiedTransactions,0);assert.equal(p.summary.visualCertifications,0);
});
test('fail closed on altered shard, duplicate key, wrong source identity and page count',()=>{
 let q=parse();q.currentShards[0].lrlIds.reverse();assert.throws(()=>verify(q),/FINANCE_EXEC_CURRENT_PIN/);
 q=parse();q.historicalPages[1].targets[0].legacyRowKey=q.historicalPages[0].targets[0].legacyRowKey;assert.throws(()=>verify(q),/FINANCE_EXEC_TARGET/);
 q=parse();q.historicalPages[0].targets[0].locators[0].sourceUrl+='&amend=9';assert.throws(()=>verify(q),/FINANCE_EXEC_SOURCE/);
 q=parse();q.historicalPages.pop();assert.throws(()=>verify(q),/FINANCE_EXEC_QUEUE/);
});
test('protected workflow cannot execute on PR or without fresh main marker and presecret test',()=>{
 const w=readFileSync('.github/workflows/2027-gambling-finance-readonly.yml','utf8');
 assert.match(w,/needs\.verify\.result == 'success'/);assert.match(w,/github\.ref == 'refs\/heads\/main'/);
 assert.match(w,/github\.event_name == 'push'/);assert.match(w,/github\.run_attempt == 1/);
 assert.match(w,/environment: evidence-readonly-sandbox/);
 assert.match(w,/grep -Fxq VOTEPREDICT_GAMBLING_FINANCE_READONLY_V1/);
 assert.match(w,/votepredict-2027-preseason-archive/);assert.match(w,/cancel-in-progress: false/);
 assert.doesNotMatch(w,/pull_request_target:|workflow_dispatch:/);
});

test('both finance read-only scripts require the same reviewed-main workflow identity and exact event marker',()=>{
 const sha='a'.repeat(40);
 const env={GITHUB_REPOSITORY:'killjoy00/votepredict',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',GITHUB_WORKFLOW_REF:'killjoy00/votepredict/.github/workflows/2027-gambling-finance-readonly.yml@refs/heads/main',VOTEPREDICT_GAMBLING_FINANCE_READONLY:'1',GITHUB_SHA:sha};
 const event={after:sha,head_commit:{id:sha,message:'Reviewed finance audit\nVOTEPREDICT_GAMBLING_FINANCE_READONLY_V1'},forced:false,deleted:false};
 assert.doesNotThrow(()=>assertGamblingFinanceReadOnlyApproval(env,event));
 for(const bad of [{GITHUB_REF:'refs/heads/other'},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_WORKFLOW_REF:'other'},{GITHUB_SHA:''},{VERCEL:'1'},{VOTEPREDICT_GAMBLING_FINANCE_READONLY:'0'}])assert.throws(()=>assertGamblingFinanceReadOnlyApproval({...env,...bad},event),/FINANCE_READONLY_APPROVAL/);
 for(const bad of [{...event,after:'b'.repeat(40)},{...event,forced:true},{...event,head_commit:{id:sha,message:'ordinary merge'}},{...event,head_commit:{id:sha,message:event.head_commit.message+'\nVOTEPREDICT_GAMBLING_FINANCE_READONLY_V1'}}])assert.throws(()=>assertGamblingFinanceReadOnlyApproval(env,bad),/FINANCE_READONLY_APPROVAL/);
 for(const path of ['scripts/run-2027-gambling-finance-readonly.ts','scripts/run-2027-gambling-finance-historical-replay.ts'])assert.match(readFileSync(path,'utf8'),/assertGamblingFinanceReadOnlyApproval\(process.env/);
});

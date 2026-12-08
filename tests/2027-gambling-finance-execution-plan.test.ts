import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateExecutionQueue,QUEUE_PATH} from '../src/evidence/2027-gambling-finance-execution-plan.js';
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

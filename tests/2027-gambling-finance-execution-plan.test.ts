import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateExecutionQueue,QUEUE_PATH,assertGamblingFinanceReadOnlyApproval,exactHistoricalLayoutShards,assertFinanceLayoutReplayMode,FINANCE_LAYOUT_REPLAY_MARKER,FINANCE_LAYOUT_BRIDGE_MARKER,FINANCE_BRIDGE_QUEUE,exactFinanceBridgeShards} from '../src/evidence/2027-gambling-finance-execution-plan.js';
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

test('targeted layout mode cannot repeat current or legacy geometry census',()=>{
 const shards=exactHistoricalLayoutShards(validateExecutionQueue(raw,roster,audit)),groups=shards.flat(),pages=groups.flatMap(g=>g.pages),targets=pages.flatMap(p=>p.targets);
 assert.equal(shards.length,3);assert.equal(groups.length,38);assert.equal(pages.length,46);assert.equal(targets.length,52);
 assert.equal(targets.reduce((n,t)=>n+t.locators.length,0),56);
 assert.ok(targets.every(t=>t.requiredReview==='strict_retained_page_text_match_visual_pending'));
 const event=(message:string)=>({head_commit:{message}});
 const base='VOTEPREDICT_GAMBLING_FINANCE_READONLY_V1',scoped=base+'\n'+FINANCE_LAYOUT_REPLAY_MARKER;
 assert.doesNotThrow(()=>assertFinanceLayoutReplayMode(event(base),false));
 assert.doesNotThrow(()=>assertFinanceLayoutReplayMode(event(scoped),true));
 assert.throws(()=>assertFinanceLayoutReplayMode(event(base),true),/FINANCE_LAYOUT_REPLAY_APPROVAL/);
 assert.throws(()=>assertFinanceLayoutReplayMode(event(scoped),false),/FINANCE_LAYOUT_REPLAY_APPROVAL/);
 assert.throws(()=>assertFinanceLayoutReplayMode(event(scoped+'\n'+FINANCE_LAYOUT_REPLAY_MARKER),true),/FINANCE_LAYOUT_REPLAY_APPROVAL/);
 const w=readFileSync('.github/workflows/2027-gambling-finance-readonly.yml','utf8');
 assert.match(w,/grep -Fxq VOTEPREDICT_PRESEASON_FINANCE_EXACT_LAYOUT_REPLAY_V1/);
 assert.match(w,/--layout-replay/);
});

test('bridge mode only selects the exact 43 unique cached locators, never duplicate holds or current census',()=>{
 const plan=validateExecutionQueue(raw,roster,audit),pin=readFileSync(FINANCE_BRIDGE_QUEUE,'utf8');
 const shards=exactFinanceBridgeShards(plan,pin),groups=shards.flat(),pages=groups.flatMap(g=>g.pages),targets=pages.flatMap(p=>p.targets);
 assert.equal(shards.length,3);assert.equal(groups.length,31);assert.equal(pages.length,36);
 assert.equal(new Set(targets.map(t=>t.legacyRowKey)).size,39);
 assert.equal(targets.reduce((n,t)=>n+t.locators.length,0),43);
 const key=(k:string,l:{reportVersionId:string;originalSha256:string;page:number;transactionLine:number;transactionLineSha256:string})=>JSON.stringify([k,l.reportVersionId,l.originalSha256,l.page,l.transactionLine,l.transactionLineSha256]);
 const packet=JSON.parse(pin),held=new Set(packet.locators.filter((l:{cachedMatchCount:number})=>l.cachedMatchCount>1).map((l:typeof packet.locators[number])=>key(l.legacyRowKey,l)));
 assert.equal(held.size,13);
 for(const t of targets){assert.equal(t.requiredReview,'strict_retained_page_text_match_visual_pending');for(const l of t.locators)assert.ok(!held.has(key(t.legacyRowKey,l)));}
 assert.throws(()=>exactFinanceBridgeShards(plan,pin+' '),/FINANCE_BRIDGE_QUEUE_PIN/);
 const event=(message:string)=>({head_commit:{message}});
 const base='VOTEPREDICT_GAMBLING_FINANCE_READONLY_V1',scoped=base+'\n'+FINANCE_LAYOUT_BRIDGE_MARKER;
 assert.doesNotThrow(()=>assertFinanceLayoutReplayMode(event(scoped),false,true));
 assert.throws(()=>assertFinanceLayoutReplayMode(event(scoped),false),/FINANCE_LAYOUT_REPLAY_APPROVAL/);
 assert.throws(()=>assertFinanceLayoutReplayMode(event(scoped),true),/FINANCE_LAYOUT_REPLAY_APPROVAL/);
 assert.throws(()=>assertFinanceLayoutReplayMode(event(base),false,true),/FINANCE_LAYOUT_REPLAY_APPROVAL/);
 assert.throws(()=>assertFinanceLayoutReplayMode(event(scoped+'\n'+FINANCE_LAYOUT_REPLAY_MARKER),false,true),/FINANCE_LAYOUT_REPLAY_APPROVAL/);
 assert.throws(()=>assertFinanceLayoutReplayMode(event(scoped+'\n'+FINANCE_LAYOUT_BRIDGE_MARKER),false,true),/FINANCE_LAYOUT_REPLAY_APPROVAL/);
 const w=readFileSync('.github/workflows/2027-gambling-finance-readonly.yml','utf8');
 assert.match(w,/grep -Fxq VOTEPREDICT_PRESEASON_FINANCE_LAYOUT_BRIDGE_V1/);
 assert.match(w,/--layout-bridge/);
});

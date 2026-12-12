import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
// @ts-expect-error -- standalone native ESM research helper; runtime contract exercised below.
import { preflight, validateScope, authorizeResidualPush } from '../scripts/1697-residual-offline-preflight.mjs';
// @ts-expect-error -- existing standalone native ESM bounded-fetch helper; mock fetch only.
import { fetchExact } from '../scripts/probe-2027-minnesota-final-baseline-groups.mjs';
const root='docs/evaluation/source-proof/2027-minnesota-';
const read=(n:string)=>JSON.parse(readFileSync(root+n+'.json','utf8'));
test('v14 independent clearance preserves all 851 source rows and pins, with exact residual partition',()=>{
 const {scopes,index,census,delta}=preflight();
 const prior=read('independent-review-unified-index-v13-20261212');
 assert.deepEqual(index.rows,prior.rows);assert.deepEqual(index.sources,prior.sources);
 assert.equal(census.summary.independentlyReviewedStaged,851);
 assert.equal(census.summary.independentHeldIncludingPending,147);
 assert.equal(census.summary.baselineIndependentlyReviewed,169);
 assert.equal(census.summary.baselineIndependentHeldIncludingPending,1);
 assert.deepEqual(scopes.map((s:any)=>[s.count,s.maxRequests,s.maxBytes]),[[14,2,2799416],[20,9,4637594],[16,16,3742708],[3,4,5184469]]);
 assert.equal(delta.rows.length,4);
});
test('residual context proposals exactly preserve pinned full roster, question, outcome, page and source; no review collision',()=>{
 const {delta,index,queue}=preflight();
 for(const x of delta.rows){
  const bytes=readFileSync(x.proof.path);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),x.proof.blob);
  const p=JSON.parse(bytes.toString('utf8')),r=p.rows.find((r:any)=>r.key===x.key),z=r.rosterMatches.find((z:any)=>z.rollId===x.rollId);
  assert.equal(p.source.pageScope.allHeadersVerified,true);assert.equal(r.sourceIdentityClean,true);assert.equal(r.rosterMatchesTruncated,false);assert.deepEqual(r.competingKeys,[]);
  assert.equal(z.canonicalRosterSha256,r.panel.canonicalRosterSha256);assert.equal(x.rosterSha256,z.canonicalRosterSha256);
  assert.equal(z.choices[x.member],x.choice);assert.equal(z.yeas,x.yeas);assert.equal(z.nays,x.nays);
  assert.deepEqual(x.journalPages,[z.firstPrintedPage,z.lastPrintedPage]);assert.equal(x.question,z.question);assert.equal(x.outcome,z.outcome);
  assert.equal(x.publisherPage,r.publisherPage);assert.equal(x.publisherDate,r.date);assert.deepEqual(x.detail,r.detail);assert.equal(x.journal.sha256,r.journal.sha256);
  assert.deepEqual(x.journalAnchor,z.context.anchor);assert.deepEqual(z.context.nearestBillReference.bills,[r.bill]);assert.deepEqual(z.context.otherBillReferences,[]);
  assert.equal(index.rows.some((y:any)=>y.key===x.key||y.member===x.member&&y.journal.url===x.journal.url&&(y.rollId===x.rollId||y.journalContextSha256===x.journalContextSha256)),false);
  const route=queue.find((q:any)=>q.htmlUrl===r.journal.url.replace(/\.pdf$/,'.htm'));
  const competing=route?.targets.filter((t:any)=>t.lrlId===x.member&&t.lrlId+':'+t.eventKey!==x.key&&t.bill===r.bill&&t.yeas===x.yeas&&t.nays===x.nays&&t.choice===x.choice&&(!t.journalPage||+t.journalPage>=x.journalPages[0]&&+t.journalPage<=x.journalPages[1]));
  assert.deepEqual(competing,[]);
  assert.equal(x.independentReviewRequired,true);assert.equal(x.canonicalWriteAllowed,false);
 }
});
test('finite residual scope rejects key substitution, changed pin, cross-group or expanded budgets without fetch',async()=>{
 const {plan,index,census,queue,scopes}=preflight();
 const g=plan.proposals[0];
 for(const mutate of [(x:any)=>{x.keys[0]=plan.proposals[1].keys[0]},(x:any)=>{x.pins[0].sha256='0'.repeat(64)},(x:any)=>{x.maxRequests++},(x:any)=>{x.maxBytes++},(x:any)=>{x.keys.push(x.keys[0])},(x:any)=>{x.pins[1]=plan.proposals[1].pins[1]}]){
  const v=structuredClone(g);mutate(v);assert.throws(()=>validateScope(v,plan,census,index,queue));
 }
 const s=scopes[0],other=scopes[1],url=s.pins[0].url,bad=()=>{throw Error('NETWORK_MUST_NOT_RUN')},b=()=>({bytes:0,requests:0,seen:new Set()});
 await assert.rejects(fetchExact(s,other.pins[0].url,b(),bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,url,{...b(),requests:s.maxRequests},bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,url,{...b(),bytes:s.maxBytes-s.pins[0].bytes+1},bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,url,{...b(),seen:new Set([url])},bad),/SOURCE_OR_BUDGET_SCOPE/);
});
test('residual one-shot guard denies later commit, retry, PR, secrets and changed workflow',()=>{
 const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40),ref='refs/heads/evidence/1697-mn-source-verification-checkpoint',repo='killjoy00/votepredict',workflow='.github/workflows/1697-residual-public-research.yml';
 const good=()=>({env:{GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'push',GITHUB_REF:ref,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',GITHUB_SHA:b},event:{repository:{full_name:repo},ref,before:a,after:b,head_commit:{id:b},created:false,deleted:false,forced:false,commits:[{id:b}]},head:b,parents:[a],changed:[workflow],expectedBefore:a,workflow});
 assert.equal(authorizeResidualPush(good()).head,b);
 for(const mutate of [(x:any)=>{x.event.before=b;x.event.after=c;x.event.head_commit.id=c;x.event.commits=[{id:c}];x.env.GITHUB_SHA=c;x.head=c;x.parents=[b]},(x:any)=>{x.env.GITHUB_RUN_ATTEMPT='2'},(x:any)=>{x.env.GITHUB_EVENT_NAME='pull_request'},(x:any)=>{x.env.NEON_API_KEY='fake'},(x:any)=>{x.changed.push('docs/extra.json')},(x:any)=>{x.event.commits.push({id:c})},(x:any)=>{x.event.forced=true},(x:any)=>{x.parents=[a,c]},(x:any)=>{x.env.GITHUB_REF='refs/heads/main'},(x:any)=>{x.head=c}]){const x=good();mutate(x);assert.throws(()=>authorizeResidualPush(x),/RESIDUAL_PUSH_GATE/)}
});

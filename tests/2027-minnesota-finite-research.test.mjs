import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizePush} from '../scripts/1697-finite-push-gate.mjs';
import {scopes,allowedScope,firstWave,remainingWave,joinChunks} from '../scripts/probe-2027-minnesota-finite-research.mjs';
import {fetchExact} from '../scripts/probe-2027-minnesota-final-baseline-groups.mjs';
const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40),ref='refs/heads/evidence/1697-mn-source-verification-checkpoint',repo='killjoy00/votepredict',workflow='.github/workflows/1697-finite-research-first.yml';
const good=()=>({env:{GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'push',GITHUB_REF:ref,GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',GITHUB_SHA:b},event:{repository:{full_name:repo},ref,before:a,after:b,head_commit:{id:b},created:false,deleted:false,forced:false,commits:[{id:b}]},head:b,parents:[a],changed:[workflow],expectedBefore:a,workflow});
test('exact first-attempt single push, checkout and changed workflow only',()=>assert.equal(authorizePush(good()).head,b));
test('negative controls: subsequent commit, old PR path retrigger, rerun, nonexact ref, wrong checkout, multipush and secret env',()=>{
 const cases=[
  x=>{x.event.before=b;x.event.after=c;x.event.head_commit.id=c;x.event.commits=[{id:c}];x.env.GITHUB_SHA=c;x.head=c;x.parents=[b]},
  x=>{x.env.GITHUB_EVENT_NAME='pull_request'},x=>{x.env.GITHUB_RUN_ATTEMPT='2'},x=>{x.env.GITHUB_REF='refs/heads/main'},x=>{x.head=c},
  x=>{x.event.forced=true},x=>{x.event.created=true},x=>{x.event.deleted=true},x=>{x.event.commits.push({id:c})},x=>{x.event.before=c},x=>{x.parents=[a,c]},x=>{x.changed.push('docs/proof.json')},x=>{x.changed=['docs/proof.json']},x=>{x.env.NEON_API_KEY='not-a-real-key'},x=>{x.env.DATABASE_URL_UNPOOLED='not-a-real-url'},x=>{x.event.head_commit.id=c}
 ];
 for(const mutate of cases){const x=good();mutate(x);assert.throws(()=>authorizePush(x),/FINITE_PUSH_GATE/)}
});
test('23 exact individually bounded, disjoint scopes: 516 nonbaseline plus eight baseline; first wave has 339 keys',()=>{
 const s=scopes();assert.equal(s.length,23);assert.equal(new Set(s.flatMap(x=>x.targets.map(t=>t.key))).size,524);
 assert.equal(s.filter(x=>firstWave.includes(x.id)).reduce((n,x)=>n+x.count,0),339);
 assert.deepEqual(s.filter(x=>x.id.startsWith('b')).map(x=>[x.count,x.maxRequests,x.maxBytes]),[[1,2,4079121],[1,2,2642827],[6,5,11631446]]);
 assert.equal(remainingWave.length,16);assert.throws(()=>allowedScope('g5','first'),/WAVE_SCOPE/);assert.throws(()=>allowedScope('b0','remaining'),/WAVE_SCOPE/);assert.throws(()=>allowedScope('g21','remaining'),/WAVE_SCOPE/);
});
test('cross-group, duplicate request and exhausted byte/request budgets rejected before any fetch',async()=>{
 const s=allowedScope('g1','first'),other=allowedScope('g2','first'),p=s.pins[0],bad=()=>{throw Error('NETWORK_MUST_NOT_RUN')};
 const budget=()=>({bytes:0,requests:0,seen:new Set()});
 for(const url of [other.pins[0].url,p.url+'?retry=1'])await assert.rejects(fetchExact(s,url,budget(),bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,p.url,{...budget(),requests:s.maxRequests},bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,p.url,{...budget(),bytes:s.maxBytes-p.bytes+1},bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,p.url,{...budget(),seen:new Set([p.url])},bad),/SOURCE_OR_BUDGET_SCOPE/);
});
test('chunk sequence must cover every physical page; no gaps, overlaps, missing window or partial identity',()=>{
 const chunk=pages=>({segments:[{pages,blocks:pages.map(page=>({page,s:'literal'}))}],issues:[],duplicatedPages:[],headers:pages.length,firstPrintedPage:pages[0]});
 assert.equal(joinChunks([chunk([100,101]),chunk([102,103])],4,101,102).segments[0].blocks.length,2);
 for(const chunks of [[chunk([100,101]),chunk([103,104])],[chunk([100,101]),chunk([101,102])],[chunk([100,101])],[{...chunk([100,101]),issues:['wrong date']},chunk([102,103])]])assert.throws(()=>joinChunks(chunks,4,101,102));
 assert.throws(()=>joinChunks([chunk([100,101]),chunk([102,103])],4,99,102),/CHUNK_COVERAGE/);
});

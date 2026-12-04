import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseGamblingOriginalQueue,verifyGamblingOriginal,archiveGamblingOriginalBatch,selectGamblingOriginalBatch,assertGamblingOriginalDay,collectGamblingOriginalBatch} from '../src/operations/2027-preseason-gambling-originals.js';

const read=(n:string)=>readFileSync('docs/evaluation/source-proof/'+n,'utf8');
const queueRaw=read('2027-gambling-original-source-queue-20261202.json');
const rosterRaw=read('2027-preseason-roster-20261126.json');
const ledgerRaw=read('2027-gambling-coverage-baseline-20261202.json');
const targets=parseGamblingOriginalQueue(queueRaw,rosterRaw,ledgerRaw);
const mutate=(fn:(x:any)=>void)=>{const q=JSON.parse(queueRaw);fn(q);return JSON.stringify(q);};
test('the bounded original acquisition queue binds 29 reviewed unique sources to the exact roster and audit, not new votes',()=>{
 assert.equal(targets.length,29);
 assert.equal(new Set(targets.map(t=>t.url)).size,29);
 assert.equal(targets.filter(t=>t.expectedBodySha256).length,3);
 assert.equal(targets.filter(t=>t.reviewRefs.some(r=>r.startsWith('statement:'))).length,8);
 const q=JSON.parse(queueRaw);
 for(const t of targets)assert.ok(!q.excluded.some((x:{url:string})=>x.url===t.url));
 for(const change of [
   (x:any)=>x.sources.push(x.sources[0]),
   (x:any)=>x.sources[0].url='https://localhost/secret',
   (x:any)=>x.sources[0].reviewRefs=['statement:15667:0'],
   (x:any)=>x.sources[0].reviewRefs=['V4'],
   (x:any)=>x.sources[10].expectedBodySha256='a'.repeat(64),
   (x:any)=>x.sources[10].expectedBodyBytes=28283947,
   (x:any)=>x.sources[0].sharedOriginalRetainedAtPreflight=true,
   (x:any)=>x.sources[0].contextAnchors=[],
   (x:any)=>x.canonicalWriteAllowed=true,
   (x:any)=>x.servingEligible=true,
   (x:any)=>x.modelWeight=1,
 ])assert.throws(()=>parseGamblingOriginalQueue(mutate(change),rosterRaw,ledgerRaw));
 assert.throws(()=>parseGamblingOriginalQueue(queueRaw,rosterRaw+' ',ledgerRaw));
});
test('original capture rejects missing visible context, misleading scripts, wrong MIME and size',()=>{
 const target=targets[0];
 const good=Buffer.from('<html><p>Austin Peterson discussed a casino proposal. This is sufficient source context for capture only.</p></html>');
 const proof=verifyGamblingOriginal(target,good,'text/html; charset=utf-8');
 assert.equal(proof.bodyBytes,good.length);
 assert.equal(proof.bodySha256,createHash('sha256').update(good).digest('hex'));
 assert.equal(proof.contextOnly,true);
 assert.equal(proof.semanticReviewRequired,true);
 assert.throws(()=>verifyGamblingOriginal(target,Buffer.from('<html><script>Austin Peterson casino proposal context inside script only.</script><p>Different public text.</p></html>'),'text/html'));
 assert.throws(()=>verifyGamblingOriginal(target,good,'application/pdf'));
 assert.throws(()=>verifyGamblingOriginal(target,Buffer.alloc(2097153),'text/html'));
});
test('historical exact PDF equality is a mandatory prerequisite when hash and size were previously verified',()=>{
 const original=Buffer.from('%PDF-'+ 'x'.repeat(400));
 const synthetic={...targets.find(t=>t.expectedBodySha256)!,expectedBodySha256:createHash('sha256').update(original).digest('hex'),expectedBodyBytes:original.length};
 assert.equal(verifyGamblingOriginal(synthetic,original,'application/pdf').priorExactHashMatched,true);
 assert.throws(()=>verifyGamblingOriginal(synthetic,Buffer.concat([original,Buffer.from('x')]),'application/pdf'),/HASH_MISMATCH/);
 assert.throws(()=>verifyGamblingOriginal(synthetic,original,'text/html'));
 const unpinned=targets.find(t=>t.format==='pdf'&&!t.expectedBodySha256)!;
 assert.throws(()=>verifyGamblingOriginal(unpinned,original,'application/pdf','Unrelated document without the required name or proposal context.'));
});
test('incomplete or unapproved batch fails before database operations',async()=>{
 let calls=0;
 const client={query:async()=>{calls++;throw Error('unexpected SQL');}} as any;
 await assert.rejects(archiveGamblingOriginalBatch(client,targets,[],[],{started:Date.now(),bytes:0,requests:0},'2026-12-02','12345:1'),/BATCH_SCOPE/);
 assert.equal(calls,0);
});

test('only the exact reviewed marked push selects the gambling tranche; other agents and ordinary pushes are untouched',()=>{
 const marker='VOTEPREDICT_PRESEASON_ORIGINAL_ARCHIVE_20261126',selector='VOTEPREDICT_PRESEASON_BATCH=';
 const event=(message:string)=>({head_commit:{message}});
 assert.equal(selectGamblingOriginalBatch('push',event('Reviewed activation\n'+marker+'\n'+selector+'gambling-original-1')),'gambling-original-1');
 for(const batch of ['initial','policy-closeout-1','government-document-1','government-house-1']){
  assert.equal(selectGamblingOriginalBatch('push',event(marker+'\n'+selector+batch)),null);
 }
 assert.equal(selectGamblingOriginalBatch('pull_request',event(marker+'\n'+selector+'gambling-original-1')),null);
 assert.equal(selectGamblingOriginalBatch('push',event('ordinary commit')),null);
 assert.throws(()=>selectGamblingOriginalBatch('workflow_dispatch',{inputs:{archive_batch:'gambling-original-1'}}));
 assert.throws(()=>selectGamblingOriginalBatch('push',event(selector+'gambling-original-1')));
 assert.throws(()=>selectGamblingOriginalBatch('push',event(marker+' extra\n'+selector+'gambling-original-1')));
 assert.throws(()=>selectGamblingOriginalBatch('push',event(marker+'\n'+selector+'gambling-original-2')));
 assert.throws(()=>selectGamblingOriginalBatch('push',event(marker+'\n'+selector+'gambling-original-1\n'+selector+'policy-closeout-1')));
 assert.throws(()=>assertGamblingOriginalDay('2026-12-03'));
 assert.throws(()=>assertGamblingOriginalDay('2026-12-04'));
 assert.doesNotThrow(()=>assertGamblingOriginalDay('2026-12-05'));
 assert.throws(()=>assertGamblingOriginalDay('2027-01-12'));
});
test('isolated keyless capture loop visits only the 29 approved URLs and records bounded failures without raw errors',async()=>{
 const seen:string[]=[];
 const budget={started:Date.now(),bytes:0,requests:0};
 const mock=async(target:typeof targets[number],approved:readonly typeof targets[number][])=>{
  assert.equal(approved,targets);seen.push(target.url);
  if(target.id==='G01')throw Error('GAMBLING_ORIGINAL_HTTP_OR_URL');
  if(target.id==='G02')throw Error('private error string');
  const raw=Buffer.from('synthetic source');
  return {raw,observedAt:new Date().toISOString(),proof:{bodySha256:createHash('sha256').update(raw).digest('hex'),bodyBytes:raw.length,originalType:'application/octet-stream',priorExactHashMatched:false,contextOnly:true as const,semanticReviewRequired:true as const}};
 };
 const result=await collectGamblingOriginalBatch(targets,budget,()=>'',mock);
 assert.deepEqual(seen,targets.map(t=>t.url));
 assert.equal(result.captured.length,27);
 assert.deepEqual(result.failures,[{sourceUrl:targets[0].url,state:'GAMBLING_ORIGINAL_HTTP_OR_URL'},{sourceUrl:targets[1].url,state:'SOURCE_UNAVAILABLE_OR_UNVERIFIED'}]);
 await assert.rejects(collectGamblingOriginalBatch(targets.slice(1),budget,()=>'',mock),/COLLECTION_SCOPE/);
});

test('isolated gambling runner preserves the policy closeout duplicate and exact-main checks inside the locked transaction',()=>{
 const runner=readFileSync('scripts/run-2027-preseason-existing-neon-archive.ts','utf8');
 assert.match(runner,/import \{[^\n]*assertPolicyCloseoutUnretained[^\n]*\} from '\.\.\/src\/operations\/2027-preseason-original-inventory\.js'/);
 const lockedPolicy=runner.slice(runner.indexOf('const prior=new Set(inventory.map(r=>r.url));'));
 assert.match(lockedPolicy,/if\(batch==='policy-closeout-1'\)\{\s*assertPolicyCloseoutUnretained\(targets,prior\);\s*await assert(?:CurrentArchiveMain|ExactMain)\(\);\s*\}/);
 assert.ok(lockedPolicy.indexOf('assertPolicyCloseoutUnretained(targets,prior);')<lockedPolicy.indexOf('await storeBlob(client,'));
});

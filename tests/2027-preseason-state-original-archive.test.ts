import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseStateOriginalPlan,selectStateOriginalBatch,verifyStateOriginalCapture,archiveStateOriginalBatch,STATE_ORIGINAL_END,type StateOriginalPin} from '../src/operations/2027-preseason-state-original-archive';
import {buildStateDiscoveryShards} from '../src/operations/2027-preseason-state-vote-discovery';
import type {PoolClient} from 'pg';
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
const raw=read('2027-state-original-acquisition-plan-20261205.json');
const index=buildStateDiscoveryShards(read('2027-incoming-michigan-house-journal-index-20261202.json'),read('2027-incoming-house-session-inventory-20261203.json')).flatMap(s=>s.targets);
const proof=['2027-olson-remaining-journal-discovery-20261205.json',...['01-07','08-14','15-21','22-29'].map(n=>'2027-minnesota-state-discovery-'+n+'-20261205.json'),'2027-state-vote-exception-discovery-20261205.json'].map(read);
test('only complete exact proof-bound inventory can be selected',()=>{
 const batches=parseStateOriginalPlan(raw,index,proof);assert.equal(batches.length,35);
 assert.equal(batches.flatMap(b=>b.sources).length,1002);assert.equal(batches[0].candidates,1081);
 const p=JSON.parse(raw);p.batches[0].sources[0].bodySha256='a'.repeat(64);
 assert.throws(()=>parseStateOriginalPlan(JSON.stringify(p),index,proof),/PIN_SCOPE/);
 const q=JSON.parse(raw);q.batches[0].sources[0].target.sourceUrl='https://example.com/';
 assert.throws(()=>parseStateOriginalPlan(JSON.stringify(q),index,proof),/PIN_SCOPE/);
 assert.equal(STATE_ORIGINAL_END,'2027-01-12');
});
test('new state batches accept only explicit dispatch or one reviewed marked push',()=>{
 assert.equal(selectStateOriginalBatch('workflow_dispatch',{inputs:{archive:true,archive_batch:'state-original-35'}}),'state-original-35');
 for(const inputs of [{archive:false,archive_batch:'state-original-1'},{archive:true,archive_batch:'state-original-36'},{archive:true,archive_batch:'state-original-01'}])assert.throws(()=>selectStateOriginalBatch('workflow_dispatch',{inputs}));
 const marked='VOTEPREDICT_PRESEASON_ORIGINAL_ARCHIVE_20261126\nVOTEPREDICT_PRESEASON_BATCH=state-original-1';
 assert.equal(selectStateOriginalBatch('push',{head_commit:{message:marked}}),'state-original-1');
 assert.throws(()=>selectStateOriginalBatch('push',{head_commit:{message:'VOTEPREDICT_PRESEASON_BATCH=state-original-1'}}));
 assert.throws(()=>selectStateOriginalBatch('push',{head_commit:{message:marked+'\nVOTEPREDICT_PRESEASON_BATCH=state-original-2'}}));
 assert.throws(()=>selectStateOriginalBatch('push',{head_commit:{message:marked.replace('state-original-1','state-original-36')}}));
 assert.equal(selectStateOriginalBatch('workflow_dispatch',{inputs:{archive:true,archive_batch:'government-house-1'}}),null);
});
const body=Buffer.from('<html>'+('x'.repeat(400))+'</html>');
const pin:StateOriginalPin={...parseStateOriginalPlan(raw,index,proof)[0].sources[0],bodySha256:createHash('sha256').update(body).digest('hex'),bodyBytes:body.length};
test('immutable original fingerprint cannot be substituted',()=>{
 assert.equal(verifyStateOriginalCapture(pin,body).bodyBytes,body.length);
 assert.throws(()=>verifyStateOriginalCapture(pin,Buffer.from(body.toString().replace('x','y'))),/FINGERPRINT/);
 assert.throws(()=>verifyStateOriginalCapture(pin,body.subarray(0,100)),/FINGERPRINT/);
});
test('shared daily gate and prior first tranche prevent any write',async()=>{
 const batch={id:'state-original-1',sources:[pin],bodyBytes:pin.bodyBytes,candidates:pin.candidates,held:pin.held},capture=[{pin,data:{raw:body,observedAt:new Date().toISOString()}}];
 for(const row of [{day:'2026-12-06',starts:10,unreconciled:0},{day:'2026-12-06',starts:3,unreconciled:1},{day:'2026-12-07',starts:0,unreconciled:0}]){
  let calls=0;
  const client={query:async(sql:string)=>{calls++;assert.ok(!sql.includes('INSERT INTO'));return {rows:[row]}}} as unknown as Pick<PoolClient,'query'>;
  await assert.rejects(archiveStateOriginalBatch(client,batch,'2026-12-06','123:1',capture,[],{started:Date.now(),requests:1,bytes:body.length}),/daily slot unavailable/);
  assert.equal(calls,1);
 }
 let calls=0;
 const client={query:async(sql:string)=>{calls++;assert.ok(!sql.includes('INSERT INTO'));return {rows:[calls===1?{day:'2026-12-06',starts:9,unreconciled:0}:{ok:false}]}}} as unknown as Pick<PoolClient,'query'>;
 await assert.rejects(archiveStateOriginalBatch(client,batch,'2026-12-06','123:1',capture,[],{started:Date.now(),requests:1,bytes:body.length}),/FIRST_TRANCHE_GATE/);
 assert.equal(calls,2);
});

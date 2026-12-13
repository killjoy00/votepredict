import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {parseSupplementalOriginalPlan,selectSupplementalOriginalBatch,verifySupplementalCapture,captureSupplementalOriginal,archiveSupplementalOriginalBatch,SUPPLEMENTAL_MARKER,SUPPLEMENTAL_RECEIPT_TYPE,type SupplementalPin,type SupplementalBatch} from '../src/operations/2027-preseason-supplemental-original-archive';
import {PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,governmentArchiveTerminalEvent,validateArchiveDailySlot} from '../src/operations/2027-preseason-evidence-archive';
import {ARCHIVE_MARKER} from '../src/operations/2027-preseason-existing-neon-archive';
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
const raw=read('2027-preseason-supplemental-original-review-20261208.json');
const house=JSON.parse(read('2027-incoming-house-original-recovery-baseline-20261202.json'));
const state=JSON.parse(read('2027-state-original-acquisition-plan-20261205.json'));
const frozen=[...house.receiptDocuments,...house.canonicalDocuments].map((p:{url:string;oldBodySha:string})=>({url:p.url,sha:p.oldBodySha})).concat(state.batches.flatMap((b:{sources:Array<{target:{sourceUrl:string};bodySha256:string}>})=>b.sources.map(p=>({url:p.target.sourceUrl,sha:p.bodySha256}))));
test('exact reviewed 92-pin manifest and frozen disjointness',()=>{
 const groups=parseSupplementalOriginalPlan(raw,frozen);
 assert.deepEqual(groups.map(g=>[g.sources.length,g.bodyBytes,g.referencedChoiceCount]),[[29,30155027,243],[29,23655265,88],[23,18355138,29],[11,604133,4]]);
 assert.equal(groups.flatMap(g=>g.sources).length,92);
 assert.equal(new Set(groups.flatMap(g=>g.sources.flatMap(p=>p.choiceKeys))).size,364);
 assert.throws(()=>parseSupplementalOriginalPlan(raw+' ',frozen),/QUEUE_PIN/);
 assert.throws(()=>parseSupplementalOriginalPlan(raw,frozen.slice(1)),/QUEUE_SCOPE/);
 const altered=structuredClone(frozen);altered[0].url=groups[0].sources[0].sourceUrl;
 assert.throws(()=>parseSupplementalOriginalPlan(raw,altered),/DUPLICATE_OR_KIND/);
 const changed=structuredClone(frozen);changed[0].sha=groups[0].sources[0].bodySha256;
 assert.throws(()=>parseSupplementalOriginalPlan(raw,changed),/DUPLICATE_OR_KIND/);
});
test('explicit push-only supplemental marker, exactly one selector, unchanged ten-start cutoff',()=>{
 const msg=ARCHIVE_MARKER+'\nVOTEPREDICT_PRESEASON_BATCH=supplemental-original-1\n'+SUPPLEMENTAL_MARKER;
 const event=(message:string)=>({head_commit:{message}});
 assert.equal(selectSupplementalOriginalBatch('push',event(msg)),'supplemental-original-1');
 for(const m of [msg.replace(SUPPLEMENTAL_MARKER,''),msg.replace(ARCHIVE_MARKER,''),msg.replace('original-1','original-5'),msg+'\n'+SUPPLEMENTAL_MARKER,msg+'\nVOTEPREDICT_PRESEASON_BATCH=government-house-6',msg+'\nVOTEPREDICT_PRESEASON_HOUSE6_EXACT_RETRY_V1',msg+'\nVOTEPREDICT_GAMBLING_FINANCE_READONLY_V1',msg+'\nVOTEPREDICT_OLSON_GAMBLING_CLOSEOUT_20261213'])assert.throws(()=>selectSupplementalOriginalBatch('push',event(m)),/SUPPLEMENTAL_APPROVAL/);
 assert.throws(()=>selectSupplementalOriginalBatch('workflow_dispatch',{inputs:{archive:true,archive_batch:'supplemental-original-1'}}),/SUPPLEMENTAL_APPROVAL/);
 assert.equal(selectSupplementalOriginalBatch('push',event(ARCHIVE_MARKER+'\nVOTEPREDICT_PRESEASON_BATCH=state-original-1')),null);
 assert.doesNotThrow(()=>validateArchiveDailySlot('supplemental-original-1','2026-12-11',{day:'2026-12-11',starts:9,unreconciled:0}));
 assert.throws(()=>validateArchiveDailySlot('supplemental-original-1','2026-12-11',{day:'2026-12-11',starts:10,unreconciled:0}));
 assert.throws(()=>validateArchiveDailySlot('supplemental-original-1','2027-01-12',{day:'2027-01-12',starts:0,unreconciled:0}));
 assert.throws(()=>governmentArchiveTerminalEvent('123:1','2026-12-11',{batch:'supplemental-original-1',targets:1,rawBodiesRetained:1,previouslyArchived:0,failed:0,newVotesInserted:1,servingEvidenceCreated:0}));
});
const body=Buffer.from('%PDF-'+('a'.repeat(400)));
const pin:SupplementalPin={kind:'mn_corroborating_journal',sourceUrl:'https://www.house.mn.gov/cco/journals/2021-22/J0426046.pdf',bodySha256:createHash('sha256').update(body).digest('hex'),bodyBytes:body.length,choiceKeys:['15496:257:HF2128:2021-04-26:6777:2']};
const batch:SupplementalBatch={id:'supplemental-original-1',sources:[pin],bodyBytes:body.length,referencedChoiceCount:1};
const budget=()=>({started:Date.now(),bytes:body.length,requests:1});
test('fingerprint, scope and budget drift cannot reach network or write',async()=>{
 verifySupplementalCapture(pin,body);
 assert.throws(()=>verifySupplementalCapture(pin,Buffer.from(body.toString().replace('a','b'))),/FINGERPRINT/);
 const bad=Buffer.from('xxxxx'+('a'.repeat(400)));
 assert.throws(()=>verifySupplementalCapture({...pin,bodySha256:createHash('sha256').update(bad).digest('hex')},bad),/FINGERPRINT/);
 let calls=0;const fetcher=(async()=>{calls++;throw Error('unexpected network')}) as typeof fetch;
 await assert.rejects(captureSupplementalOriginal({...pin,bodySha256:'a'.repeat(64)},batch,budget(),fetcher),/PIN_SCOPE/);
 await assert.rejects(captureSupplementalOriginal(pin,batch,{...budget(),requests:PRESEASON_LIMITS.sources},fetcher),/BUDGET/);
 assert.equal(calls,0);
});
test('restricted archive checks daily slot, exact predecessor and absence before any insert',async()=>{
 for(const [answers,error] of [
  [[{day:'2026-12-11',starts:10,unreconciled:0}],/daily slot unavailable/],
  [[{day:'2026-12-11',starts:1,unreconciled:0},{ok:false}],/FIRST_TRANCHE_GATE/],
  [[{day:'2026-12-11',starts:1,unreconciled:0},{ok:true},{bodies:1,receipts:0}],/PREVIOUSLY_RETAINED/],
  [[{day:'2026-12-11',starts:1,unreconciled:0},{ok:true},{bodies:0,receipts:1}],/PREVIOUSLY_RETAINED/],
 ] as const){
  let calls=0;
  const client={query:async(sql:string)=>{assert.doesNotMatch(sql,/INSERT INTO/);return {rows:[answers[calls++]]}}} as unknown as Pick<PoolClient,'query'>;
  await assert.rejects(archiveSupplementalOriginalBatch(client,batch,[batch],'2026-12-11','123:1',[{pin,data:{raw:body,observedAt:new Date().toISOString()}}],[],budget()),error);
  assert.equal(calls,answers.length);
 }
});
test('synthetic successful archive emits retention-only receipt and hash-bound terminal',async()=>{
 const stored=new Map<string,{body:Buffer;media:string}>();let calls=0;
 const client={query:async(sql:string,params?:[string,Buffer,string])=>{
  calls++;
  if(calls<=3)return {rows:[[{day:'2026-12-11',starts:1,unreconciled:0},{ok:true},{bodies:0,receipts:0}][calls-1]]};
  if(sql.startsWith('INSERT INTO evidence_content_blobs')){
   assert.ok(params);const [sha,body,media]=params;assert.equal(createHash('sha256').update(body).digest('hex'),sha);stored.set(sha,{body,media});return {rows:[]};
  }
  assert.match(sql,/SELECT sha256,media_type/);const sha=params![0],v=stored.get(sha)!;
  return {rows:[{sha256:sha,media_type:v.media,bytes:v.body.length,verified:true,accepted_at:new Date()}]};
 }} as unknown as Pick<PoolClient,'query'>;
 const result=await archiveSupplementalOriginalBatch(client,batch,[batch],'2026-12-11','123:1',[{pin,data:{raw:body,observedAt:new Date().toISOString()}}],[],budget());
 assert.equal(stored.size,4);assert.equal(result.summary.newVotesInserted,0);assert.equal(result.summary.servingEvidenceCreated,0);
 const receipt=[...stored.values()].find(v=>v.media===SUPPLEMENTAL_RECEIPT_TYPE)!;
 const json=JSON.parse(receipt.body.toString('utf8'));
 assert.deepEqual(json.referencedChoiceKeys,pin.choiceKeys);assert.equal(json.servingEligible,false);assert.equal(json.canonicalWriteAllowed,false);assert.equal(json.semanticCertification,false);assert.equal(json.modelWeight,0);
 const events=[...stored.values()].filter(v=>v.media===PRESEASON_EVENT_TYPE).map(v=>JSON.parse(v.body.toString('utf8')));
 assert.deepEqual(events.map(v=>v.state),['started','completed']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {parseAdditionalMnOriginalPlan,selectAdditionalMnOriginalBatch,verifyAdditionalMnCapture,captureAdditionalMnOriginal,assertAdditionalMnPredecessor,archiveAdditionalMnOriginalBatch,ADDITIONAL_MN_MARKER,ADDITIONAL_MN_RECEIPT_TYPE,type AdditionalMnPin,type AdditionalMnBatch} from '../src/operations/2027-preseason-additional-mn-original-archive';
import {parseSupplementalOriginalPlan,SUPPLEMENTAL_MARKER} from '../src/operations/2027-preseason-supplemental-original-archive';
import {ARCHIVE_MARKER} from '../src/operations/2027-preseason-existing-neon-archive';
import {PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,governmentArchiveTerminalEvent,validateArchiveDailySlot} from '../src/operations/2027-preseason-evidence-archive';
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
const raw=read('2027-additional-minnesota-original-review-20261211.json');
const h=JSON.parse(read('2027-incoming-house-original-recovery-baseline-20261202.json'));
const s=JSON.parse(read('2027-state-original-acquisition-plan-20261205.json'));
const house=[...h.receiptDocuments,...h.canonicalDocuments].map((p:{url:string;oldBodySha:string})=>({url:p.url,sha:p.oldBodySha}));
const frozen=house.concat(s.batches.flatMap((b:{sources:Array<{target:{sourceUrl:string};bodySha256:string}>})=>b.sources.map(p=>({url:p.target.sourceUrl,sha:p.bodySha256}))));
const supplemental=parseSupplementalOriginalPlan(read('2027-preseason-supplemental-original-review-20261208.json'),frozen);
const all=frozen.concat(supplemental.flatMap(b=>b.sources.map(p=>({url:p.sourceUrl,sha:p.bodySha256}))));
const groups=parseAdditionalMnOriginalPlan(raw,all,house);
test('immutable separate 147-journal plan excludes all 110 already frozen details',()=>{
 assert.deepEqual(groups.map(g=>[g.sources.length,g.bodyBytes,g.referencedChoiceCount]),[[29,33500862,616],[29,27515923,336],[29,25842224,220],[29,27938690,122],[29,16137099,42],[2,373841,2]]);
 assert.equal(groups.flatMap(g=>g.sources).length,147);
 assert.equal(new Set(groups.flatMap(g=>g.sources.flatMap(p=>p.choiceKeys))).size,1338);
 assert.throws(()=>parseAdditionalMnOriginalPlan(raw+' ',all,house),/QUEUE_PIN/);
 assert.throws(()=>parseAdditionalMnOriginalPlan(raw,all.slice(1),house),/FROZEN_SCOPE/);
 const bad=structuredClone(all);bad[1181].url=groups[0].sources[0].sourceUrl;
 assert.throws(()=>parseAdditionalMnOriginalPlan(raw,bad,house),/DUPLICATE_PIN/);
 const hash=structuredClone(all);hash[1181].sha=groups[0].sources[0].bodySha256;
 assert.throws(()=>parseAdditionalMnOriginalPlan(raw,hash,house),/DUPLICATE_PIN/);
 const excluded=JSON.parse(raw).excludedFrozenHouseDetails[0] as {sourceUrl:string;bodySha256:string};
 const badHouse=house.map(p=>p.url===excluded.sourceUrl?{...p,sha:'a'.repeat(64)}:p);
 const badFrozen=all.map(p=>p.url===excluded.sourceUrl?{...p,sha:'a'.repeat(64)}:p);
 assert.throws(()=>parseAdditionalMnOriginalPlan(raw,badFrozen,badHouse),/EXCLUDED_DETAIL/);
});
test('additional marker is push-only and cannot mix other protected operations',()=>{
 const event=(message:string)=>({head_commit:{message}});
 const msg=ARCHIVE_MARKER+'\nVOTEPREDICT_PRESEASON_BATCH=additional-mn-original-1\n'+ADDITIONAL_MN_MARKER;
 assert.equal(selectAdditionalMnOriginalBatch('push',event(msg)),'additional-mn-original-1');
 for(const m of [msg.replace(ADDITIONAL_MN_MARKER,''),msg.replace(ARCHIVE_MARKER,''),msg.replace('original-1','original-7'),msg+'\n'+ADDITIONAL_MN_MARKER,msg+'\nVOTEPREDICT_PRESEASON_BATCH=state-original-1',msg+'\n'+SUPPLEMENTAL_MARKER,msg+'\nVOTEPREDICT_GAMBLING_FINANCE_READONLY_V1',msg+'\nVOTEPREDICT_OLSON_GAMBLING_CLOSEOUT_20261213',msg+'\nVOTEPREDICT_PRESEASON_HOUSE6_EXACT_RETRY_V1'])assert.throws(()=>selectAdditionalMnOriginalBatch('push',event(m)),/ADDITIONAL_MN_APPROVAL/);
 assert.throws(()=>selectAdditionalMnOriginalBatch('workflow_dispatch',{inputs:{archive:true,archive_batch:'additional-mn-original-1'}}),/ADDITIONAL_MN_APPROVAL/);
 assert.equal(selectAdditionalMnOriginalBatch('push',event(ARCHIVE_MARKER+'\nVOTEPREDICT_PRESEASON_BATCH=supplemental-original-1')),null);
 assert.doesNotThrow(()=>validateArchiveDailySlot('additional-mn-original-6','2026-12-11',{day:'2026-12-11',starts:9,unreconciled:0}));
 assert.throws(()=>validateArchiveDailySlot('additional-mn-original-6','2026-12-11',{day:'2026-12-11',starts:10,unreconciled:0}));
 assert.throws(()=>validateArchiveDailySlot('additional-mn-original-6','2027-01-12',{day:'2027-01-12',starts:0,unreconciled:0}));
 assert.throws(()=>governmentArchiveTerminalEvent('123:1','2026-12-11',{batch:'additional-mn-original-1',targets:1,rawBodiesRetained:1,previouslyArchived:0,failed:0,newVotesInserted:1,servingEvidenceCreated:0}));
});
const body=Buffer.from('%PDF-'+'a'.repeat(995)),digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const sources:Array<AdditionalMnPin>=Array.from({length:29},(_,i)=>({kind:'mn_corroborating_journal',sourceUrl:'https://www.house.mn.gov/cco/journals/2021-22/J'+String(i+1).padStart(7,'0')+'.pdf',bodySha256:i===0?digest(body):digest('synthetic-'+i),bodyBytes:i===0?1000:Math.floor((33500862-1000)/28)+(i===28?(33500862-1000)%28:0),choiceKeys:Array.from({length:i===0?616-28:1},(_,j)=>'15496:257:HF'+(i+1)+':2021-04-26:6777:'+(j+1)),baselineChoiceKeys:[]}));
const batch:AdditionalMnBatch={id:'additional-mn-original-1',sources,bodyBytes:33500862,referencedChoiceCount:616};
const approved=[batch,...groups.slice(1)],pin=sources[0];
const budget=()=>({started:Date.now(),bytes:body.length,requests:29});
const captures=()=>[{pin,data:{raw:body,observedAt:new Date().toISOString()}}];
const failures=sources.slice(1).map(p=>({sourceUrl:p.sourceUrl,state:'SOURCE_UNAVAILABLE_OR_UNVERIFIED'}));
test('fingerprint, scope and budget drift fail before any GET',async()=>{
 verifyAdditionalMnCapture(pin,body);
 assert.throws(()=>verifyAdditionalMnCapture(pin,Buffer.from(body.toString().replace('a','b'))),/FINGERPRINT/);
 let calls=0;const fetcher=(async()=>{calls++;throw Error('unexpected network')}) as typeof fetch;
 await assert.rejects(captureAdditionalMnOriginal({...pin,bodySha256:'a'.repeat(64)},batch,budget(),fetcher),/PIN_SCOPE/);
 await assert.rejects(captureAdditionalMnOriginal(pin,batch,budget(),fetcher),/BUDGET/);
 assert.equal(calls,0);
});
test('ordered predecessor refuses missing terminal or receipts',async()=>{
 let calls=0;
 const client={query:async(sql:string)=>{assert.doesNotMatch(sql,/INSERT INTO/);return {rows:calls++===0?[{ok:true}]:[]};}} as unknown as Pick<PoolClient,'query'>;
 await assert.rejects(assertAdditionalMnPredecessor(client,groups[1],groups),/PREDECESSOR_TERMINAL/);
 assert.equal(calls,2);
});
test('archive rejects exhausted daily slot, missing exact predecessor or existing receipt before inserts',async()=>{
 for(const [answers,error] of [
  [[{day:'2026-12-11',starts:10,unreconciled:0}],/daily slot unavailable/],
  [[{day:'2026-12-11',starts:1,unreconciled:0},{ok:false}],/FIRST_TRANCHE_GATE/],
  [[{day:'2026-12-11',starts:1,unreconciled:0},{ok:true},{bodies:1,receipts:0}],/PREVIOUSLY_RETAINED/],
  [[{day:'2026-12-11',starts:1,unreconciled:0},{ok:true},{bodies:0,receipts:1}],/PREVIOUSLY_RETAINED/]
 ] as const){
  let calls=0;const client={query:async(sql:string)=>{assert.doesNotMatch(sql,/INSERT INTO/);return {rows:[answers[calls++]]};}} as unknown as Pick<PoolClient,'query'>;
  await assert.rejects(archiveAdditionalMnOriginalBatch(client,batch,approved,'2026-12-11','123:1',captures(),failures,budget()),error);
  assert.equal(calls,answers.length);
 }
});
test('partial capture emits separate retention-only immutable receipt, exact terminal, no admission',async()=>{
 const stored=new Map<string,{body:Buffer;media:string}>();let calls=0;
 const client={query:async(sql:string,params?:[string,Buffer,string])=>{
  calls++;
  if(calls<=3)return {rows:[[{day:'2026-12-11',starts:1,unreconciled:0},{ok:true},{bodies:0,receipts:0}][calls-1]]};
  if(sql.startsWith('INSERT INTO evidence_content_blobs')){
   assert.ok(params);const [sha,raw,media]=params;assert.equal(digest(raw),sha);stored.set(sha,{body:raw,media});return {rows:[]};
  }
  assert.match(sql,/SELECT sha256,media_type/);const sha=params![0],v=stored.get(sha)!;
  return {rows:[{sha256:sha,media_type:v.media,bytes:v.body.length,verified:true,accepted_at:new Date()}]};
 }} as unknown as Pick<PoolClient,'query'>;
 const result=await archiveAdditionalMnOriginalBatch(client,batch,approved,'2026-12-11','123:1',captures(),failures,budget());
 assert.equal(result.summary.rawBodiesRetained,1);assert.equal(result.summary.failed,28);assert.equal(result.summary.newVotesInserted,0);assert.equal(result.summary.servingEvidenceCreated,0);
 assert.equal(stored.size,4);
 const receipt=JSON.parse([...stored.values()].find(v=>v.media===ADDITIONAL_MN_RECEIPT_TYPE)!.body.toString('utf8'));
 assert.deepEqual(receipt.referencedChoiceKeys,pin.choiceKeys);assert.equal(receipt.servingEligible,false);assert.equal(receipt.canonicalWriteAllowed,false);assert.equal(receipt.semanticCertification,false);assert.equal(receipt.modelWeight,0);
 assert.deepEqual([...stored.values()].filter(v=>v.media===PRESEASON_EVENT_TYPE).map(v=>JSON.parse(v.body.toString('utf8')).state),['started','partial_failure']);
});

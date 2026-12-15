import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {educationReviewTargets,educationOriginalHref,educationReceipt,educationLedger,verifiedEducationPdf,readEducationOriginal,type BlobRow} from '../src/legislators/preseason-education-original.js';
import {ROSTER_SHA} from '../src/legislators/preseason-preview.js';
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const record=(media_type:string,v:unknown):BlobRow=>{const body=Buffer.from(JSON.stringify(v));return {body,media_type,sha256:sha(body)};};
const targets=educationReviewTargets(),target=targets[0];
const pdf=Buffer.from('%PDF-1.7\n'+'x'.repeat(400));
const original={body:pdf,media_type:'application/pdf',sha256:sha(pdf)};
const receiptType='application/vnd.votepredict.2027-preseason-source-review+json';
const eventType='application/vnd.votepredict.2027-preseason-archive-event+json';
const value={schemaVersion:'2027-preseason-source-review-v1',session:'2027-2028',runId:'123:1',rosterSha256:ROSTER_SHA,
  lrlId:target.lrlId,seat:target.seat,sourceUrl:target.sourceUrl,sourceKind:'published_education_questionnaire_pdf',
  publisher:'Education Minnesota',observedAt:'2026-11-30T15:14:00.000Z',bodySha256:original.sha256,bodyBytes:pdf.length,
  claimedPublicationAt:null,identityNameMentioned:true,rawBodyRetained:true,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
const receipt=record(receiptType,value);
const start={schemaVersion:'2027-preseason-archive-event-v1',runId:value.runId,day:'2026-11-30',batch:target.batch,state:'started',auth:'existing-protected-neon-role-switch'};
const end={schemaVersion:start.schemaVersion,runId:start.runId,day:start.day,batch:start.batch,state:'completed',summary:{batch:start.batch,targets:16,attempted:16,membersObserved:16,rawBodiesRetained:16,previouslyArchived:0,failed:0,servingEvidenceCreated:0}};
const events=[record(eventType,start),record(eventType,end)];
test('private review uses only 32 frozen incoming targets in two disjoint tranches',()=>{
  assert.equal(targets.length,32);assert.equal(targets.filter(x=>x.batch==='education-1').length,16);
  assert.equal(new Set(targets.map(t=>t.sourceUrl)).size,32);
});
test('exact original requires uniquely bound receipt, successful ledger and matching bytes',()=>{
  const r=educationReceipt(target,[receipt]);assert.ok(r);
  assert.equal(educationLedger(target,r,events),true);
  assert.deepEqual(verifiedEducationPdf(r,[original]),pdf);
  for(const patch of [{lrlId:'999999'},{seat:'house:1A'},{sourceUrl:'https://example.org/other.pdf'},{servingEligible:true},{modelWeight:1},{rawBodyRetained:false},{identityNameMentioned:false},{bodyBytes:2*1024*1024+1},{runId:'123:2'}])
    assert.equal(educationReceipt(target,[record(receiptType,{...value,...patch})]),undefined);
  assert.equal(educationReceipt(target,[receipt,receipt]),undefined);
  assert.equal(educationReceipt(target,[{...receipt,sha256:'f'.repeat(64)}]),undefined);
  assert.equal(educationLedger(target,r,[events[0]]),false);
  assert.equal(educationLedger(target,r,[events[0],record(eventType,{...end,batch:'education-2'})]),false);
  assert.equal(educationLedger(target,r,[events[0],record(eventType,{...end,summary:{...end.summary,servingEvidenceCreated:1}})]),false);
  assert.equal(verifiedEducationPdf(r,[{...original,body:Buffer.from(pdf.map(x=>x^1))}]),undefined);
  assert.equal(verifiedEducationPdf(r,[original,original]),undefined);
  assert.equal(verifiedEducationPdf(r,[{...original,media_type:'text/html'}]),undefined);
});
test('reader rejects arbitrary identity before connecting, checks exact data in read-only transaction and rolls back',async()=>{
  const sql:string[]=[];
  let released=false;
  const pool={connect:async()=>({query:async(q:string,values?:unknown[])=>{
    sql.push(q);
    if(q.startsWith('BEGIN')||q.startsWith('SET LOCAL')||q==='ROLLBACK')return {rows:[]};
    if(values?.[0]===receiptType)return {rows:[receipt]};
    if(values?.[0]===eventType)return {rows:events};
    if(values?.[0]===original.sha256)return {rows:[original]};
    throw Error('unexpected query');
  },release:()=>{released=true;}})} as unknown as Parameters<typeof readEducationOriginal>[0];
  assert.equal(await readEducationOriginal(pool,'../other'),undefined);assert.equal(sql.length,0);
  const result=await readEducationOriginal(pool,target.lrlId);assert.deepEqual(result?.pdf,pdf);
  assert.equal(sql[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal(sql.at(-1),'ROLLBACK');assert.equal(released,true);
});

test('profile link is scoped to exact pinned member and source, not an arbitrary original',()=>{
 assert.equal(educationOriginalHref(target.lrlId,target.sourceUrl),'/api/legislators/preseason/'+target.lrlId+'/education-original');
 assert.equal(educationOriginalHref(targets[1].lrlId,target.sourceUrl),undefined);
 assert.equal(educationOriginalHref(target.lrlId,target.sourceUrl+'?changed=1'),undefined);
 assert.equal(educationOriginalHref('../other',target.sourceUrl),undefined);
});

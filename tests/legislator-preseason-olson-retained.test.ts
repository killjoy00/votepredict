import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {OlsonReviewedDecisions,reviewOlsonForDisplay} from '../src/app/dashboard/legislators/preseason/olson-reviewed-decisions.js';
import {Pool} from 'pg';
import mapping from '../docs/evaluation/source-proof/2027-olson-retained-profile-display-20261212.json';
import pdfs from '../docs/evaluation/source-proof/2027-incoming-government-pdf-leads-20261202.json';
import {previewRoster,ROSTER_SHA} from '../src/legislators/preseason-preview.js';
import {governmentOriginalParams,reviewGovernmentOriginals} from '../src/legislators/preseason-government-originals.js';
import {selectGovernmentOriginal} from '../src/legislators/preseason-government-original-access.js';
import {reviewRetainedOlsonProfile,OLSON_RETAINED_ORIGINALS_SQL,type OlsonOriginalRow} from '../src/legislators/preseason-olson-retained.js';
import {storeBlob} from '../src/operations/2027-daily-collection.js';
import {PRESEASON_EVENT_TYPE,PRESEASON_RECEIPT_TYPE,governmentArchiveTerminalEvent} from '../src/operations/2027-preseason-evidence-archive.js';
const member=previewRoster().find(m=>m.lrlId==='15701')!;
const other=previewRoster().find(m=>m.lrlId==='15496')!;
const fixtures:OlsonOriginalRow[]=mapping.pins.map(p=>{
 const source=pdfs.sources.find(s=>s.lrlId===member.lrlId&&s.url===p.sourceUrl)!;
 return {receipt_sha:p.receiptSha,media_type:PRESEASON_RECEIPT_TYPE,receipt_hash_ok:true,original_ok:true,archive_completed:true,olson_exact_ledger:true,
 value:{schemaVersion:'2027-preseason-source-review-v1',session:'2027-2028',rosterSha256:ROSTER_SHA,lrlId:member.lrlId,seat:member.seat,
 sourceUrl:p.sourceUrl,sourceKind:'historical_government_document_pdf',publisher:source.publisher,bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,
 runId:mapping.ledger.runId,rawBodyRetained:true,reviewRequired:true,identityNameMentioned:true,claimedPublicationAt:null,
 servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}};
});
const review=(rows:OlsonOriginalRow[])=>reviewRetainedOlsonProfile(member,rows,reviewGovernmentOriginals(member,rows).documents);
function gitBlob(path:string){const data=readFileSync(path);return createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');}
test('actual reviewed seven-part handoff and exact nine-receipt mapping are immutable; fixture proofs display only 249 decisions',()=>{
 for(const b of mapping.sourceBlobs)assert.equal(gitBlob(b.path),b.sha,b.path);
 assert.equal(gitBlob('docs/evaluation/source-proof/2027-olson-retained-profile-display-20261212.json'),'4e664298e93d82c50c13c7a433a5845713f684ec');
 assert.deepEqual(new Set(governmentOriginalParams(member.lrlId)[0]),new Set(mapping.pins.map(p=>p.sourceUrl)));
 const result=review(fixtures)!;
 assert.equal(result?.state,'ready',result?.reason??'actual approved snapshot must validate');
 assert.equal(result.decisions.length,249);assert.equal(result.withheld,1507);assert.equal(result.nonchoiceMarkers,28);
 assert.equal(result.floorReviewed,1504);assert.equal(result.committeeReviewed,252);
 assert.equal(result.decisions.filter(d=>d.kind==='floor').length,216);assert.equal(result.decisions.filter(d=>d.kind==='committee').length,33);
 assert.equal(new Set(result.decisions.map(d=>d.key)).size,249);
 assert.ok(result.decisions.filter(d=>d.kind==='committee').every(d=>d.committee&&d.date));
 for(const p of mapping.pins){
  const visible=result.decisions.filter(d=>d.sourceUrl===p.sourceUrl);
  assert.equal(visible.filter(d=>d.kind==='floor').length,p.floor);assert.equal(visible.filter(d=>d.kind==='committee').length,p.committee);
  assert.ok(visible.every(d=>d.receiptSha===p.receiptSha&&d.bodySha256===p.bodySha256));
  assert.ok(selectGovernmentOriginal(member,p.sourceUrl,p.receiptSha,[fixtures.find(r=>r.receipt_sha===p.receiptSha)!]));
  assert.equal(selectGovernmentOriginal(other,p.sourceUrl,p.receiptSha,[fixtures.find(r=>r.receipt_sha===p.receiptSha)!]),undefined);
 }
 assert.equal(reviewRetainedOlsonProfile(other,fixtures,reviewGovernmentOriginals(member,fixtures).documents),undefined);
});
test('missing, duplicate, wrong identity or altered receipt/ledger proofs hold the affected journals without falling back or double-counting',()=>{
 const first=fixtures[1],p=mapping.pins[1],others=fixtures.filter(r=>r!==first),v=first.value as Record<string,unknown>;
 const expected=249-p.floor-p.committee;
 const none=review([])!;assert.equal(none.state,'ready');assert.equal(none.decisions.length,0);assert.equal(none.withheld,1756);
 for(const bad of [{...first,olson_exact_ledger:false},{...first,receipt_hash_ok:false},{...first,original_ok:false},{...first,archive_completed:false},
  {...first,receipt_sha:'f'.repeat(64)},...[
   {lrlId:'15496'},{seat:'wrong'},{sourceUrl:p.sourceUrl.replace('/house/','/House/')},{bodySha256:'f'.repeat(64)},{bodyBytes:1},
   {runId:'123:1'},{claimedPublicationAt:'2011-12-01'},{rawBodyRetained:false},{servingEligible:true},{canonicalWriteAllowed:true},{modelWeight:1}
  ].map(change=>({...first,value:{...v,...change}}))]){
  const result=review([...others,bad])!;
  assert.equal(result.state,'ready');assert.equal(result.decisions.length,expected);assert.equal(result.withheld,1756-expected);
 }
 const duplicated={...first,receipt_hash_ok:false};
 for(const rows of [[...fixtures,duplicated],[duplicated,...fixtures]]){
  const result=review(rows)!;assert.equal(result.state,'ready');assert.equal(result.decisions.length,expected);
 }
 const colliding={...first,value:{...v,sourceUrl:'https://example.org/unindexed.pdf'},receipt_hash_ok:false};
 assert.equal(review([...fixtures,colliding])?.decisions.length,expected);
 const docs=reviewGovernmentOriginals(member,fixtures).documents.filter(d=>d.sourceUrl!==p.sourceUrl);
 assert.equal(reviewRetainedOlsonProfile(member,fixtures,docs)?.decisions.length,expected);
});
test('Olson retained SQL requires the exact independently verified start and terminal pair in the original-reader snapshot',async()=>{
 const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
 if(!url)return;
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Requires disposable local PostgreSQL');
 const db=new Pool({connectionString:url,max:1}),client=await db.connect();
 try{
  await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now())');
  const store=async(value:unknown,type:string)=>storeBlob(client,Buffer.from(JSON.stringify(value)),type,true);
  const {runId,day,batch,summary}=mapping.ledger,sourceUrl=mapping.pins[0].sourceUrl;
  const raw=Buffer.from('%PDF-1.7\nDisposable fixture only'+'x'.repeat(320)),bodySha256=await storeBlob(client,raw,'application/pdf',true);
  await store({sourceUrl,sourceKind:'historical_government_document_pdf',bodySha256,bodyBytes:raw.length,runId},PRESEASON_RECEIPT_TYPE);
  const query=async()=>(await client.query<OlsonOriginalRow>(OLSON_RETAINED_ORIGINALS_SQL,[[sourceUrl],[PRESEASON_RECEIPT_TYPE],PRESEASON_EVENT_TYPE])).rows[0];
  const terminal=governmentArchiveTerminalEvent(runId,day,summary);
  const start={schemaVersion:terminal.schemaVersion,runId,day,batch,state:'started',auth:terminal.auth};
  assert.equal((await query()).olson_exact_ledger,false);
  await store({...start,day:'2026-12-05'},PRESEASON_EVENT_TYPE);
  await store({...terminal,summary:{...summary,bytes:summary.bytes+1}},PRESEASON_EVENT_TYPE);
  assert.equal((await query()).olson_exact_ledger,false);
  assert.equal(await store(terminal,PRESEASON_EVENT_TYPE),mapping.ledger.terminalSha);
  assert.equal((await query()).olson_exact_ledger,false);
  assert.equal(await store(start,PRESEASON_EVENT_TYPE),mapping.ledger.startSha);
  const result=await query();
  assert.equal(result.receipt_hash_ok,true);assert.equal(result.original_ok,true);assert.equal(result.archive_completed,true);assert.equal(result.olson_exact_ledger,true);
  await client.query('UPDATE evidence_content_blobs SET body=$2 WHERE sha256=$1',[mapping.ledger.startSha,Buffer.from(JSON.stringify({...start,day:'2026-12-05'}))]);
  assert.equal((await query()).olson_exact_ledger,false);
 }finally{client.release();await db.end();}
});

test('profile reviewed-decision section fails closed on unavailable, unapproved, invalid and thrown proof; ready-zero keeps all withheld',()=>{
 const ready=review(fixtures)!;
 const zero=review([])!;
 assert.equal(ready.state,'ready');
 let calls=0;
 const render=(result:ReturnType<typeof reviewRetainedOlsonProfile>)=>renderToStaticMarkup(createElement(OlsonReviewedDecisions,{
  result,renderDecisions:records=>{calls++;return createElement('div',{'data-testid':'reviewed-browser'},String(records.length));}
 }));
 for(const unavailable of [undefined,{...ready,state:'invalid' as const},{...ready,state:'not_approved' as const},
   reviewOlsonForDisplay(()=>{throw Error('simulated adapter failure');})]){
  const html=render(unavailable);
  assert.match(html,/temporarily unavailable/);
  assert.match(html,/All reviewed decisions are withheld/);
  assert.doesNotMatch(html,/reviewed-browser|linked to exact retained originals|simulated adapter failure/);
 }
 assert.equal(calls,0);
 const empty=render(zero);
 assert.match(empty,/0 of 1756 reviewed individual historical decisions/);
 assert.match(empty,/1756 reviewed named decisions withheld/);
 assert.match(empty,/28 unlisted markers are excluded/);
 assert.doesNotMatch(empty,/reviewed-browser|temporarily unavailable/);
 assert.equal(calls,0);
 const full=render(ready);
 assert.match(full,/249 of 1756/);assert.match(full,/216 floor, 33 committee/);
 assert.match(full,/1507 reviewed named decisions withheld/);assert.match(full,/reviewed-browser/);
 assert.equal(calls,1);
});

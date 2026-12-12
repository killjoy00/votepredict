import test from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {createHash} from 'node:crypto';
import house from '../docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json';
import {ROSTER_SHA} from '../src/legislators/preseason-preview.js';
import {readGovernmentOriginal} from '../src/legislators/preseason-government-original-access.js';
import {storeBlob} from '../src/operations/2027-daily-collection.js';
import {PRESEASON_EVENT_TYPE,PRESEASON_RECEIPT_TYPE,governmentArchiveTerminalEvent} from '../src/operations/2027-preseason-evidence-archive.js';
import {HOUSE_ORIGINAL_TYPE} from '../src/operations/2027-preseason-house-original-recovery.js';
import {GOVERNMENT_ORIGINALS_SQL} from '../src/legislators/preseason-government-originals.js';

test('historical terminal envelope matches receipt reader and rejects nonzero serving, missing start, invalid terminal summary',async()=>{
 const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
 if(!url)return;
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Requires disposable local PostgreSQL');
 const db=new Pool({connectionString:url,max:1}),client=await db.connect();
 try{
  await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now())');
  const store=async(value:unknown,type:string)=>storeBlob(client,Buffer.from(JSON.stringify(value)),type,true);
  for(const [i,batch,media,rawType] of [[1,'government-house-1',HOUSE_ORIGINAL_TYPE,'application/octet-stream'],[2,'government-document-1',PRESEASON_RECEIPT_TYPE,'application/pdf']] as const){
   const runId='124'+i+':1',day='2026-12-04',sourceUrl='https://example.org/original-'+i,raw=Buffer.from('test original '+i);
   const bodySha256=await storeBlob(client,raw,rawType,true);
   await store({sourceUrl,bodySha256,bodyBytes:raw.length,runId,...(i===2?{sourceKind:'historical_government_document_pdf'}:{storedMotionParityOnly:true})},media);
   const query=async()=>(await client.query<{receipt_hash_ok:boolean;original_ok:boolean;archive_completed:boolean}>(GOVERNMENT_ORIGINALS_SQL,[[sourceUrl],[HOUSE_ORIGINAL_TYPE,PRESEASON_RECEIPT_TYPE],PRESEASON_EVENT_TYPE])).rows[0];
   const summary={batch,targets:2,rawBodiesRetained:1,previouslyArchived:0,failed:1,servingEvidenceCreated:0,...(i===1?{newVotesInserted:0}:{})};
   assert.throws(()=>governmentArchiveTerminalEvent(runId,day,{...summary,servingEvidenceCreated:1}));
   assert.throws(()=>governmentArchiveTerminalEvent(runId,day,{...summary,failed:0}));
   const terminal=governmentArchiveTerminalEvent(runId,day,summary);
   const legacy={...terminal,auth:undefined};
   await store(legacy,PRESEASON_EVENT_TYPE);
   assert.equal((await query()).archive_completed,false);
   await store({schemaVersion:terminal.schemaVersion,runId,day,batch,state:'started',auth:terminal.auth},PRESEASON_EVENT_TYPE);
   assert.equal((await query()).archive_completed,false);
   await store(terminal,PRESEASON_EVENT_TYPE);
   const r=await query();assert.equal(r.receipt_hash_ok,true);assert.equal(r.original_ok,true);assert.equal(r.archive_completed,true);
  }
 }finally{client.release();await db.end();}
});

test('retry terminal envelope is restricted to the independently verified run and exact counters',async()=>{
 const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
 if(!url)return;
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Requires disposable local PostgreSQL');
 const db=new Pool({connectionString:url,max:1}),client=await db.connect();
 try{
  await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now())');
  const store=async(value:unknown,type:string)=>storeBlob(client,Buffer.from(JSON.stringify(value)),type,true);
  const runId='47992950853:1',day='2026-12-07',batch='government-house-2',sourceUrl='https://example.org/retry-original',raw=Buffer.from('retry fixture');
  const bodySha256=await storeBlob(client,raw,'application/octet-stream',true);
  await store({sourceUrl,bodySha256,bodyBytes:raw.length,runId,storedMotionParityOnly:false},HOUSE_ORIGINAL_TYPE);
  const query=async()=>(await client.query<{receipt_hash_ok:boolean;original_ok:boolean;archive_completed:boolean}>(GOVERNMENT_ORIGINALS_SQL,[[sourceUrl],[HOUSE_ORIGINAL_TYPE,PRESEASON_RECEIPT_TYPE],PRESEASON_EVENT_TYPE])).rows[0];
  const summary={batch,targets:29,attempted:14,bytes:2221543,rawBodiesRetained:14,previouslyArchived:15,failed:0,verifiedExistingChoices:183,newVotesInserted:0,servingEvidenceCreated:0};
  const terminal=governmentArchiveTerminalEvent(runId,day,summary);
  await store({schemaVersion:terminal.schemaVersion,runId,day,batch,state:'started',auth:terminal.auth},PRESEASON_EVENT_TYPE);
  assert.equal((await query()).archive_completed,false);
  for(const change of [{attempted:13},{verifiedExistingChoices:182},{newVotesInserted:1},{servingEvidenceCreated:1}]){
   await store({...terminal,summary:{...summary,...change}},PRESEASON_EVENT_TYPE);
   assert.equal((await query()).archive_completed,false);
  }
  await store({...terminal,state:'partial_failure',summary:{...summary,failed:1}},PRESEASON_EVENT_TYPE);
  assert.equal((await query()).archive_completed,false);
  await store(terminal,PRESEASON_EVENT_TYPE);
  const result=await query();
  assert.equal(result.receipt_hash_ok,true);
  assert.equal(result.original_ok,true);
  assert.equal(result.archive_completed,true);
  const otherRun='47992950854:1',otherSource='https://example.org/not-the-reviewed-retry';
  await store({sourceUrl:otherSource,bodySha256,bodyBytes:raw.length,runId:otherRun,storedMotionParityOnly:false},HOUSE_ORIGINAL_TYPE);
  await store({schemaVersion:terminal.schemaVersion,runId:otherRun,day,batch,state:'started',auth:terminal.auth},PRESEASON_EVENT_TYPE);
  await store({...terminal,runId:otherRun},PRESEASON_EVENT_TYPE);
  const other=(await client.query<{archive_completed:boolean}>(GOVERNMENT_ORIGINALS_SQL,[[otherSource],[HOUSE_ORIGINAL_TYPE,PRESEASON_RECEIPT_TYPE],PRESEASON_EVENT_TYPE])).rows[0];
  assert.equal(other.archive_completed,false);
 }finally{client.release();await db.end();}
});

test('owner historical reader reuses the actual disposable SQL and fails closed on missing/duplicate/altered proof',async()=>{
 const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
 if(!url)return;
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Requires disposable local PostgreSQL');
 const db=new Pool({connectionString:url,max:1}),client=await db.connect();
 try{
  await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now())');
  const store=async(value:unknown,type:string)=>storeBlob(client,Buffer.from(JSON.stringify(value)),type,true);
  const d=house.receiptDocuments.find(x=>x.votes.length===1&&x.votes[0].lrlId==='15393')!;
  const body=Buffer.from('<html>Disposable changed-response fixture; not an official original</html>');
  const bodySha256=await storeBlob(client,body,'application/octet-stream',true);
  const runId='123456789:1',day='2026-12-04',batch='government-house-1';
  const receipt={schemaVersion:'2027-preseason-house-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,session:d.session,sourceUrl:d.url,priorBodySha256:d.oldBodySha,priorDocumentReceiptSha256:d.receiptSha,bodySha256,bodyBytes:body.length,runId,exactByteMatch:false,verifiedChoices:d.votes.map(v=>({lrlId:v.lrlId,eventKey:v.eventKey,choice:v.choice,occurredOn:v.date,journalPage:v.journalPage,yeas:v.yeas,nays:v.nays,storedMotionSha256:createHash('sha256').update(v.motion).digest('hex'),historicalDistrict:v.district,historicalOffice:'Minnesota House',historicalParty:'DFL',priorReviewSha256:v.reviewSha})),rawBodyRetained:true,storedMotionParityOnly:true,exactMotionTextVerified:false,motionReviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,availableBeforeObservationProved:false};
  const receiptSha=await store(receipt,HOUSE_ORIGINAL_TYPE);
  const reader={connect:async()=>({query:client.query.bind(client),release:()=>{}})} as unknown as Parameters<typeof readGovernmentOriginal>[0];
  const read=(member='15393',sha=receiptSha)=>readGovernmentOriginal(reader,member,sha);
  assert.equal(await read(),undefined);
  const terminal=governmentArchiveTerminalEvent(runId,day,{batch,targets:1,rawBodiesRetained:1,previouslyArchived:0,failed:0,servingEvidenceCreated:0,newVotesInserted:0});
  await store({schemaVersion:terminal.schemaVersion,runId,day,batch,state:'started',auth:terminal.auth},PRESEASON_EVENT_TYPE);
  assert.equal(await read(),undefined);
  await store(terminal,PRESEASON_EVENT_TYPE);
  assert.deepEqual((await read())?.body,body);
  assert.equal(await read('15496'),undefined);
  assert.equal(await read('15393',bodySha256),undefined,'a raw blob hash must not work as a receipt');
  const duplicate=await store({...receipt,observedAt:'2026-12-04T18:00:00Z'},HOUSE_ORIGINAL_TYPE);
  assert.equal(await read(),undefined);
  await client.query('DELETE FROM evidence_content_blobs WHERE sha256=$1',[duplicate]);
  assert.deepEqual((await read())?.body,body);
  await client.query('UPDATE evidence_content_blobs SET body=$2 WHERE sha256=$1',[bodySha256,Buffer.alloc(body.length)]);
  assert.equal(await read(),undefined);
 }finally{client.release();await db.end();}
});

test('House-3 reader requires the exact independently reconciled start and terminal ledger hashes',async()=>{
 const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
 if(!url)return;
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Requires disposable local PostgreSQL');
 const db=new Pool({connectionString:url,max:1}),client=await db.connect();
 try{
  await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now())');
  const store=async(value:unknown,type:string)=>storeBlob(client,Buffer.from(JSON.stringify(value)),type,true);
  const runId='48877122671:1',day='2026-12-11',batch='government-house-3',sourceUrl='https://example.org/disposable-house3-receipt';
  const raw=Buffer.from('disposable fixture');
  const bodySha256=await storeBlob(client,raw,'application/octet-stream',true);
  await store({sourceUrl,bodySha256,bodyBytes:raw.length,runId,storedMotionParityOnly:false},HOUSE_ORIGINAL_TYPE);
  const query=async()=>(await client.query<{archive_completed:boolean}>(GOVERNMENT_ORIGINALS_SQL,[[sourceUrl],[HOUSE_ORIGINAL_TYPE,PRESEASON_RECEIPT_TYPE],PRESEASON_EVENT_TYPE])).rows[0].archive_completed;
  const summary={batch,targets:29,attempted:3,bytes:327747,rawBodiesRetained:3,previouslyArchived:26,failed:0,verifiedExistingChoices:9,newVotesInserted:0,servingEvidenceCreated:0};
  const terminal=governmentArchiveTerminalEvent(runId,day,summary);
  assert.equal(await query(),false);
  await store({schemaVersion:terminal.schemaVersion,runId,day:'2026-12-10',batch,state:'started',auth:terminal.auth},PRESEASON_EVENT_TYPE);
  await store({...terminal,summary:{...summary,verifiedExistingChoices:8}},PRESEASON_EVENT_TYPE);
  assert.equal(await query(),false);
  const endHash=await store(terminal,PRESEASON_EVENT_TYPE);
  assert.equal(endHash,'a0d9ee3535ffa6a5b00ee4aec11eb18f0611553059249101620bf7c498008a06');
  assert.equal(await query(),false);
  const startHash=await store({schemaVersion:terminal.schemaVersion,runId,day,batch,state:'started',auth:terminal.auth},PRESEASON_EVENT_TYPE);
  assert.equal(startHash,'617d080c6beb8dbebbf5ddd6a760663e438b5f3e9c7ff56018db6631da8a4574');
  assert.equal(await query(),true);
 }finally{client.release();await db.end();}
});

test('SF0026 reader requires the exact independently reconciled start and terminal ledger hashes',async()=>{
 const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
 if(!url)return;
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Requires disposable local PostgreSQL');
 const db=new Pool({connectionString:url,max:1}),client=await db.connect();
 try{
  await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now())');
  const store=async(value:unknown,type:string)=>storeBlob(client,Buffer.from(JSON.stringify(value)),type,true);
  const runId='48921114691:1',day='2026-12-11',batch='government-house-6',sourceUrl='https://example.org/disposable-house6-receipt';
  const raw=Buffer.from('disposable fixture');
  const bodySha256=await storeBlob(client,raw,'application/octet-stream',true);
  await store({sourceUrl,bodySha256,bodyBytes:raw.length,runId,storedMotionParityOnly:false},HOUSE_ORIGINAL_TYPE);
  const query=async()=>(await client.query<{archive_completed:boolean}>(GOVERNMENT_ORIGINALS_SQL,[[sourceUrl],[HOUSE_ORIGINAL_TYPE,PRESEASON_RECEIPT_TYPE],PRESEASON_EVENT_TYPE])).rows[0].archive_completed;
  const summary={batch,targets:29,attempted:1,bytes:99042,rawBodiesRetained:1,previouslyArchived:28,failed:0,verifiedExistingChoices:1,newVotesInserted:0,servingEvidenceCreated:0};
  const terminal=governmentArchiveTerminalEvent(runId,day,summary);
  assert.equal(await query(),false);
  await store({schemaVersion:terminal.schemaVersion,runId,day:'2026-12-10',batch,state:'started',auth:terminal.auth},PRESEASON_EVENT_TYPE);
  await store({...terminal,summary:{...summary,verifiedExistingChoices:2}},PRESEASON_EVENT_TYPE);
  assert.equal(await query(),false);
  const endHash=await store(terminal,PRESEASON_EVENT_TYPE);
  assert.equal(endHash,'3e0c99b2ad8646180fdc265e7a9cae7fae4575e5461032427497e967921476b0');
  assert.equal(await query(),false);
  const startHash=await store({schemaVersion:terminal.schemaVersion,runId,day,batch,state:'started',auth:terminal.auth},PRESEASON_EVENT_TYPE);
  assert.equal(startHash,'a1fda913e278a54460b29f87ec013e198822d4adc72fb32e9276b29b26c1c815');
  assert.equal(await query(),true);
 }finally{client.release();await db.end();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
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
   await store({sourceUrl,bodySha256,bodyBytes:raw.length,runId,...(i===2?{sourceKind:'historical_government_document_pdf'}:{})},media);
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

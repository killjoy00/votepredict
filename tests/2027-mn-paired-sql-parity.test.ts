import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {Pool} from 'pg';
import {minnesotaPairedQuery} from '../src/legislators/preseason-minnesota-paired-reader';

const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const houseType='application/vnd.votepredict.2027-preseason-house-original-review+json';
const journalType='application/vnd.votepredict.2027-preseason-additional-mn-original-review+json';
const legacyType='application/vnd.votepredict.2027-preseason-historical-vote-document+json';
const eventType='application/vnd.votepredict.2027-preseason-archive-event+json';
const roster='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const originalSql=()=>{
 const s=readFileSync('docs/evaluation/source-proof/2027-mn-full-frozen-plan-row-receipt-readback-20261213.sql','utf8');
 const start=s.indexOf('WITH pins AS MATERIALIZED ('),pm="jsonb_array_elements('",rm="jsonb_to_recordset('",p0=s.indexOf(pm,start)+pm.length,p1=s.indexOf("'::jsonb) WITH ORDINALITY",p0),r0=s.indexOf(rm,p1)+rm.length,r1=s.indexOf("'::jsonb) z(",r0),end=s.lastIndexOf(';\nROLLBACK;');
 assert(start>=0&&p0>start&&p1>p0&&r0>p1&&r1>r0&&end>r1);
 return (s.slice(start,p0-1)+'$1'+s.slice(p1+1,r0-1)+'$2'+s.slice(r1+1,end)).replace('\n), routes AS MATERIALIZED','\n WHERE p.h IS NOT NULL\n), routes AS MATERIALIZED');
};

test('optimized scoped SQL preserves full original receipt and ledger uniqueness checks on disposable PostgreSQL',async()=>{
 const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;if(!url)return;
 if(!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Requires disposable local PostgreSQL');
 const db=new Pool({connectionString:url,max:1}),client=await db.connect();
 try{
  await client.query('CREATE TEMP TABLE evidence_content_blobs (sha256 text PRIMARY KEY, body bytea NOT NULL, media_type text NOT NULL)');
  async function insert(media:string,body:Buffer,sha=digest(body)){
   await client.query('INSERT INTO evidence_content_blobs(sha256,body,media_type) VALUES($1,$2,$3)',[sha,body,media]);return sha;
  }
  const json=(media:string,value:unknown,sha?:string)=>insert(media,Buffer.from(JSON.stringify(value)),sha);
  const remove=(sha:string)=>client.query('DELETE FROM evidence_content_blobs WHERE sha256=$1',[sha]);
  const d=Buffer.from('<html>synthetic detail</html>'),j=Buffer.from('<html>synthetic journal</html>');
  const dh=await insert('application/octet-stream',d),jh=await insert('application/octet-stream',j);
  const key='15393:synthetic:HF1:2020-01-01:1:1';
  const p0={b:'existing-detail',k:'existing',u:'https://example.invalid/detail.htm',h:dh,n:d.length,m:houseType,r:'',run:'100:1'};
  const p1={b:'synthetic-journal',k:'journal',u:'https://example.invalid/journal.htm',h:jh,n:j.length,m:journalType,s:'synthetic-v1',p:'synthetic-proof',keys:[key]};
  const common={rawBodyRetained:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  const dr={...common,sourceUrl:p0.u,bodySha256:dh,bodyBytes:d.length,runId:p0.run};
  const jr={...common,sourceUrl:p1.u,bodySha256:jh,bodyBytes:j.length,runId:'200:1',batch:p1.b,schemaVersion:p1.s,ownerIssue:'1697',rosterSha256:roster,reviewRequired:true,observedAt:'2026-12-14T00:00:00Z',proofBlob:p1.p,sourceKind:'mn_corroborating_journal',referencedChoiceKeys:p1.keys,semanticCertification:false};
  p0.r=await json(houseType,dr);await json(journalType,jr);
  const start=(runId:string,batch:string)=>({runId,batch,day:'2026-12-14',state:'started',auth:'existing-protected-neon-role-switch'});
  const finish=(runId:string,batch:string)=>({...start(runId,batch),state:'completed',summary:{servingEvidenceCreated:0,newVotesInserted:0}});
  await json(eventType,start(p0.run,p0.b));await json(eventType,finish(p0.run,p0.b));
  await json(eventType,start(jr.runId,p1.b));const terminal=await json(eventType,finish(jr.runId,p1.b));
  const route={d:0,j:1,b:true,m:true,k:key,canonical:key,detailPin:0,journalPin:1,proofInput:0,proofRow:0};
  const params=[JSON.stringify([p0,p1]),JSON.stringify([route])];
  const optimized=minnesotaPairedQuery('15393').sql,original=originalSql();
  assert.match(optimized,/r\.source_url=p\.u/);assert.match(optimized,/count\(\*\) OVER \(PARTITION BY i\)/);
  async function parity(n:number){
   const a=(await client.query(original,params)).rows,b=(await client.query(optimized,params)).rows;
   assert.deepEqual(b,a);assert.equal(b.length,n);
   if(n)assert.equal(b[0].key,key);
  }
  await parity(1);
  // This legacy metadata-only receipt is the existing explicitly excluded sentinel.
  const sentinel=await json(legacyType,{sourceUrl:p0.u,schemaVersion:'2027-preseason-historical-vote-document-v1',rawBodyRetained:false,servingEligible:false,bodySha256:null,runId:null});
  await parity(1);
  // A second receipt is still counted even when its digest is not the pinned one.
  const dup=await json(houseType,{...dr,duplicate:true});await parity(0);await remove(dup);
  // Alternate nested URL and invalid-hash receipts cannot evade the count.
  const nested=await json(houseType,{receipt:{url:p0.u}});await parity(0);await remove(nested);
  const invalid=await json(houseType,{...dr,invalid:true},'0'.repeat(64));await parity(0);await remove(invalid);
  const dupStart=await json(eventType,{...start(jr.runId,p1.b),duplicate:true});await parity(0);await remove(dupStart);
  const dupEnd=await json(eventType,{...finish(jr.runId,p1.b),duplicate:true});await parity(0);await remove(dupEnd);
  await remove(terminal);await parity(0);await json(eventType,finish(jr.runId,p1.b));
  await client.query('UPDATE evidence_content_blobs SET body=$2 WHERE sha256=$1',[jh,Buffer.alloc(j.length,120)]);await parity(0);
  await client.query('UPDATE evidence_content_blobs SET body=$2 WHERE sha256=$1',[jh,j]);await parity(1);
  await remove(sentinel);await parity(1);
 }finally{client.release();await db.end();}
});

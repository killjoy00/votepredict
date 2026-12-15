import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {archiveGamblingBatch,loadGamblingBatch,parseGamblingCapture,GAMBLING_CAPTURE_FILE,GAMBLING_RECEIPT} from '../src/operations/2027-preseason-gambling-original-archive.js';
import {PRESEASON_EVENT_TYPE} from '../src/operations/2027-preseason-evidence-archive.js';

// Real original bytes, local CI Postgres only. Never production credentials.
async function main(){
 const local='postgresql://postgres:postgres@127.0.0.1:5432/votepredict';
 if(process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL!==local||!process.env.RUNNER_TEMP)throw Error('GAMBLING_LOCAL_TEST_ONLY');
 const plan=parseGamblingCapture(readFileSync('docs/evaluation/source-proof/'+GAMBLING_CAPTURE_FILE,'utf8'));
 const captures=plan.groups.map(g=>loadGamblingBatch(plan,g.id,process.env.RUNNER_TEMP+'/'+g.id));
 console.log('GAMBLING_ARTIFACT_BODY_CHECK '+JSON.stringify(plan.groups.map(g=>({id:g.id,targets:g.pins.length,bytes:g.bytes}))));
 const db=new Pool({connectionString:local,max:1});
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  await client.query("SET LOCAL statement_timeout='30s'");
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(let i=0;i<plan.groups.length;i++){
   const g=plan.groups[i],id=String(9000000000001+i)+':1';
   const r=await archiveGamblingBatch(client,plan,g.id,day,id,captures[i]);
   assert.equal(r.rows.length,g.pins.length);
   const read=(await client.query<{n:number}>("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE sha256=ANY($1::text[]) AND media_type=$2 AND encode(sha256(body),'hex')=sha256",[r.rows.map(x=>x.receiptSha256),GAMBLING_RECEIPT])).rows[0];
   assert.equal(read.n,g.pins.length);
   const events=(await client.query<{n:number}>("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'runId'=$2 AND encode(sha256(body),'hex')=sha256",[PRESEASON_EVENT_TYPE,id])).rows[0];
   assert.equal(events.n,2);
   await assert.rejects(archiveGamblingBatch(client,plan,g.id,day,id,captures[i]),/ALREADY_RETAINED/);
   console.log('GAMBLING_LOCAL_ARCHIVE_CHECK '+JSON.stringify(r.summary));
  }
 }finally{await client.query('ROLLBACK');client.release();await db.end();}
 console.log('GAMBLING_LOCAL_ARTIFACT_ARCHIVE_PASS 17 originals, 2 ledger pairs, duplicate retry rejected, rolled back');
}
main().catch(e=>{console.error(e instanceof Error?e.message:'GAMBLING_LOCAL_CHECK_FAILED');process.exitCode=1;});

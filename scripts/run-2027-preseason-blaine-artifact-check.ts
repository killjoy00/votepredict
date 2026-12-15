import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {archiveBlaineBatch,blainePlan,loadBlaineStage,readBlaineArchiveState} from '../src/operations/2027-preseason-blaine-original-archive.js';

// Keyless disposable DB only, using the actual four frozen original bodies.
async function main(){
 const local='postgresql://postgres:postgres@127.0.0.1:5432/votepredict';
 if(process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL!==local||!process.env.RUNNER_TEMP)throw Error('BLAINE_LOCAL_TEST_ONLY');
 const plan=blainePlan(),captures=loadBlaineStage(plan,process.env.RUNNER_TEMP+'/blaine-municipal-original-1');
 const pool=new Pool({connectionString:local,max:2});
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  await c.query("SET LOCAL statement_timeout='30s'");
  assert.equal((await c.query("SELECT pg_try_advisory_xact_lock(hashtext('votepredict-2027-preseason-archive')) AS locked")).rows[0].locked,true);
  const other=await pool.connect();
  try{
   await other.query('BEGIN');
   assert.equal((await other.query("SELECT pg_try_advisory_xact_lock(hashtext('votepredict-2027-preseason-archive')) AS locked")).rows[0].locked,false);
  }finally{await other.query('ROLLBACK');other.release();}
  const day=(await c.query("SELECT (now() AT TIME ZONE 'America/Chicago')::date::text AS day")).rows[0].day;
  assert.equal((await readBlaineArchiveState(c,plan)).state,'absent_verified');
  const bad=captures.map((x,i)=>i===0?{...x,raw:Buffer.from(x.raw).fill(0,0,1)}:x);
  await assert.rejects(archiveBlaineBatch(c,plan,day,'9000000000050:1',bad),/BODY_FINGERPRINT/);
  assert.equal((await readBlaineArchiveState(c,plan)).state,'absent_verified');
  const written=await archiveBlaineBatch(c,plan,day,'9000000000050:1',captures);
  const read=await readBlaineArchiveState(c,plan);
  assert.equal(read.state,'retained_verified');assert.equal(read.reports.length,4);
  assert.deepEqual(read.reports.map(x=>x.receiptSha256),written.rows.map(x=>x.receiptSha256));
  assert.equal(read.expectedBytes,20368020);assert.equal(read.ledgerSha256?.length,2);
  await assert.rejects(archiveBlaineBatch(c,plan,day,'9000000000051:1',captures),/ALREADY_RETAINED/);
  console.log('BLAINE_LOCAL_ARCHIVE_CHECK '+JSON.stringify(written.summary));
 }finally{await c.query('ROLLBACK');c.release();}
 try{
  const fresh=await pool.connect();
  try{await fresh.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal((await readBlaineArchiveState(fresh,plan)).state,'absent_verified');}
  finally{await fresh.query('ROLLBACK');fresh.release();}
 }finally{await pool.end();}
 console.log('BLAINE_LOCAL_ARTIFACT_ARCHIVE_PASS 4 originals, 4 receipts, 2 events, tamper/replay/lock denied, rollback verified');
}
main().catch(e=>{console.error(e instanceof Error?e.message:'BLAINE_LOCAL_CHECK_FAILED');process.exitCode=1;});

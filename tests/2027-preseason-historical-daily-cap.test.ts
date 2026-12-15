import test from 'node:test';
import assert from 'node:assert/strict';
import {validateArchiveDailySlot,historicalArchiveBatch,HISTORICAL_DAILY_BATCH_LIMIT,assertArchiveDailySlot} from '../src/operations/2027-preseason-evidence-archive';
import {Pool,type PoolClient} from 'pg';
const day='2026-12-06',row=(starts:number,unreconciled=0)=>({day,starts,unreconciled});
test('ten shared starts only for bounded historical batch IDs; other paths remain one per day',()=>{
 assert.equal(HISTORICAL_DAILY_BATCH_LIMIT,10);
 for(const batch of ['government-document-1','government-house-1','government-house-7','state-original-1','state-original-35']){
  assert.equal(historicalArchiveBatch(batch),true);
  for(let n=0;n<10;n++)assert.doesNotThrow(()=>validateArchiveDailySlot(batch,day,row(n)));
  assert.throws(()=>validateArchiveDailySlot(batch,day,row(10)));
  assert.throws(()=>validateArchiveDailySlot(batch,day,row(1,1)));
  assert.throws(()=>validateArchiveDailySlot(batch,day,{...row(0),day:'2026-12-07'}));
 }
 for(const b of ['policy-closeout-1','initial','education-2','government-house-8','state-original-36','state-original-01']){
  assert.equal(historicalArchiveBatch(b),false);assert.doesNotThrow(()=>validateArchiveDailySlot(b,day,row(0)));assert.throws(()=>validateArchiveDailySlot(b,day,row(1)));
 }
 assert.throws(()=>validateArchiveDailySlot('government-document-1','2026-12-05',{day:'2026-12-05',starts:0,unreconciled:0}));
 assert.throws(()=>validateArchiveDailySlot('state-original-1','2027-01-12',{day:'2027-01-12',starts:0,unreconciled:0}));
});
test('transaction guard reads shared day and terminal state rather than counting only selected batch',async()=>{
 let called=0;
 const c={query:async(sql:string,params:unknown[])=>{called++;assert.ok(sql.includes("FROM starts s"));assert.ok(sql.includes("partial_failure"));assert.ok(sql.includes("encode(sha256"));assert.equal(params[1],day);return {rows:[row(9)]}}} as unknown as Pick<PoolClient,'query'>;
 assert.equal(await assertArchiveDailySlot(c,'government-house-1',day),9);assert.equal(called,1);
});

test('historical ledger query binds the day as text and executes against actual disposable PostgreSQL',async t=>{
 const uri=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
 if(!uri){t.skip('disposable PostgreSQL not configured');return;}
 assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(uri).hostname));
 const db=new Pool({connectionString:uri,max:1});
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  // Execute the actual parameterized ledger query rather than a mock.
  // The fixture uses current database day so the test remains deterministic
  // when CI eventually runs outside the finite production approval window.
  const chicago=(await client.query<{day:string}>("SELECT (now() AT TIME ZONE 'America/Chicago')::date::text AS day")).rows[0].day;
  const starts=await assertArchiveDailySlot(client,'initial',chicago);
  assert.equal(starts,0);
 }finally{await client.query('ROLLBACK');client.release();await db.end();}
});

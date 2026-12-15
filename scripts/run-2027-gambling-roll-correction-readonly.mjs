// #1696: protected exact-main READ ONLY, never a correction writer.
import {readFileSync} from 'node:fs';
import {blainePlan,readBlaineArchiveState} from '../src/operations/2027-preseason-blaine-original-archive.js';
import {Pool} from 'pg';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {ARCHIVE_PROJECT,assertArchiveConnection} from '../src/operations/2027-preseason-existing-neon-archive.js';
import {readGamblingCorrectionSnapshot,buildCorrectionPlan} from './plan-2027-gambling-roll-correction.mjs';
import {assertProtectedRollPreflight,exactOriginalPins,readCorrectionOriginals} from './verify-2027-gambling-correction-originals.mjs';

import {archivePlan,readArchivePreflight} from './verify-2027-gambling-archive-preflight.mjs';

import {readCorrectionDependencies} from './verify-2027-gambling-correction-dependencies.mjs';
import {loadProductionRepairPin,verifyCompletedRepair} from './repair-2027-gambling-sr33.mjs';

async function main(){
 if(process.argv.length===3&&process.argv[2]==='--plan'){
  const p=buildCorrectionPlan();console.log(JSON.stringify({events:p.length,choices:p.reduce((n,r)=>n+r.choices.length,0),originals:exactOriginalPins().length,archiveSources:archivePlan().groups.reduce((n,g)=>n+g.pins.length,0),readOnly:true,writeReady:false}));return;
 }
 if(process.argv.length!==3||process.argv[2]!=='--read-only'||process.env.VOTEPREDICT_NEON_PROJECT_ID!==ARCHIVE_PROJECT||!process.env.NEON_API_KEY)throw Error('ROLL_PREFLIGHT_SCOPE');
 assertProtectedRollPreflight(process.env,JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH??'','utf8')));
 const target=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY,projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(target);
 const pool=new Pool({host:target.host,port:target.port,database:target.database,user:target.role,password:target.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  const client=await pool.connect();
  try{
   await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
   try{
    await client.query("SET LOCAL statement_timeout='15s'; SET LOCAL search_path=public; SET LOCAL TIME ZONE 'UTC'");
    const {rows}=await client.query("SELECT current_setting('transaction_read_only') AS read_only,current_setting('transaction_isolation') AS isolation,pg_is_in_recovery() AS recovery,now()::text AS snapshot");
    const row=rows[0];
    if(row?.read_only!=='on'||row.isolation!=='repeatable read'||row.recovery!==false)throw Error('ROLL_PREFLIGHT_READ_ONLY');
    const canonical=await readGamblingCorrectionSnapshot(client);
    const originals=await readCorrectionOriginals(client);
    const archive=await readArchivePreflight(client);
    const blaine=await readBlaineArchiveState(client,blainePlan());
    const dependencies=await readCorrectionDependencies(client);
    // Once SR33 exists, independently reverify the immutable correction receipt and all pinned rows.
    // The existing verifier is SELECT-only; this transaction remains READ ONLY and rolls back.
    const correction=dependencies.resolution.bill_id ? await verifyCompletedRepair(client,loadProductionRepairPin()) : null;
    await client.query('ROLLBACK');
    console.log(JSON.stringify({snapshot:row.snapshot,readOnly:true,primary:true,canonical,originals,archive,blaine,dependencies,correction,writeReady:false},null,2));
   }catch(e){await client.query('ROLLBACK');throw e;}
  }finally{client.release();}
 }finally{await pool.end();}
}
main().catch(()=>{console.error('Gambling roll preflight failed closed; no correction or retention success claimed.');process.exitCode=1;});

import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {ARCHIVE_PROJECT,ARCHIVE_OWNER,assertArchiveConnection} from '../src/operations/2027-preseason-existing-neon-archive.js';
import {loadProductionRepairPin,applySr33Repair,verifyCompletedRepair} from './repair-2027-gambling-sr33.mjs';
export const MARKER='VOTEPREDICT_GAMBLING_SR33_CORRECTION_V1';
const ensure=(v,m)=>{if(!v)throw Error(m);};
let phase='gate',committed=false,pool;
function gate(env,event){
 const lines=String(event?.head_commit?.message??'').split(/\r?\n/);
 ensure(env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&env.GITHUB_WORKFLOW_REF==='killjoy00/votepredict/.github/workflows/2027-gambling-sr33-correction.yml@refs/heads/main'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_EVENT_NAME==='push'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.VOTEPREDICT_GAMBLING_SR33_CI_VERIFIED==='1'&&event.repository?.full_name===env.GITHUB_REPOSITORY&&event.repository?.default_branch==='main'&&event.after===env.GITHUB_SHA&&event.head_commit?.id===env.GITHUB_SHA&&/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??'')&&event.forced===false&&event.deleted===false&&lines.filter(l=>l===MARKER).length===1&&!lines.some(l=>/^VOTEPREDICT_[A-Z0-9_]+(?:=.*)?$/.test(l)&&l!==MARKER)&&env.VOTEPREDICT_NEON_PROJECT_ID===ARCHIVE_PROJECT&&env.NEON_API_KEY&&env.GITHUB_TOKEN&&!env.VERCEL,'PROTECTED_CORRECTION_GATE');
}
async function exactMain(){
 const r=await fetch('https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main',{headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(10000)});
 ensure(r.ok&&(await r.json()).object?.sha===process.env.GITHUB_SHA,'EXACT_MAIN_CHANGED');
}
async function identity(c,readOnly){
 const {rows:[who]}=await c.query("SELECT current_database() AS db,current_user::text AS role,session_user::text AS login,current_setting('transaction_read_only') AS ro,current_setting('transaction_isolation') AS isolation,pg_is_in_recovery() AS recovery");
 ensure(who.db==='votepredict'&&who.role===ARCHIVE_OWNER&&who.login===ARCHIVE_OWNER&&who.recovery===false&&who.ro===(readOnly?'on':'off')&&who.isolation===(readOnly?'repeatable read':'serializable'),'PRIMARY_IDENTITY');
 const expected=readdirSync('migrations').filter(f=>/^\d{4}_[\w-]+\.sql$/.test(f)).sort().map(filename=>({filename,checksum:createHash('sha256').update(readFileSync('migrations/'+filename)).digest('hex')}));
 const {rows}=await c.query('SELECT filename,checksum FROM votepredict_schema_migrations ORDER BY filename');
 ensure(expected.length===37&&JSON.stringify(rows)===JSON.stringify(expected)&&createHash('sha256').update(JSON.stringify(expected)).digest('hex')==='4af9e53d3ae0ccf54abbd234a3daa105914e54c38adcf367cc78f7e384857441','SCHEMA_LEDGER_DRIFT');
}
async function main(){
 const pin=loadProductionRepairPin();
 if(process.argv.length===3&&process.argv[2]==='--plan'){console.log(JSON.stringify({events:4,choices:251,mutations:{resolutionInsert:1,eventAssociation:1,paperAssociation:1,linkFingerprint:1,receipt:1},sourceSnapshotArtifact:pin.sourceSnapshot.artifact,writeReady:false}));return;}
 ensure(process.argv.length===3&&process.argv[2]==='--apply','CORRECTION_MODE');
 gate(process.env,JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH??'','utf8')));await exactMain();
 phase='connection';const target=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY,projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});assertArchiveConnection(target);
 pool=new Pool({host:target.host,port:target.port,database:target.database,user:target.role,password:target.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000,application_name:'votepredict-1696-sr33-exact-repair'});
 phase='serializable';const c=await pool.connect();let result;
 try{
  await c.query('BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE READ WRITE');
  try{
   await c.query("SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s'; SET LOCAL search_path=public; SET LOCAL TIME ZONE 'UTC'");
   await identity(c,false);
   const {rows:[l]}=await c.query("SELECT pg_try_advisory_xact_lock(hashtext('votepredict-2027-preseason-archive')) AS archive,pg_try_advisory_xact_lock(hashtext('votepredict-senate-original-question-links')) AS paper");
   ensure(l.archive&&l.paper,'SHARED_LANE_LOCK');await exactMain();
   phase='scoped_correction';result=await applySr33Repair(c,pin);await exactMain();
   await c.query('COMMIT');committed=true;
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
 }finally{c.release(true);}
 phase='primary_readback';const read=await pool.connect();
 try{
  await read.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{await read.query("SET LOCAL statement_timeout='30s'; SET LOCAL search_path=public; SET LOCAL TIME ZONE 'UTC'");await identity(read,true);const verified=await verifyCompletedRepair(read,pin);ensure(verified.receiptSha256===result.receiptSha256,'POSTCOMMIT_RECEIPT_DRIFT');await exactMain();console.log('GAMBLING_SR33_CORRECTION '+JSON.stringify({...verified,transaction:result.status,primaryReadback:true,releaseChanged:false}));}finally{await read.query('ROLLBACK');}
 }finally{read.release(true);}
}
main().catch(e=>{console.error('GAMBLING_SR33_CORRECTION_HELD '+JSON.stringify({phase,committed,code:/^[A-Z0-9_]{3,80}$/.test(e?.message??'')?e.message:'SCOPED_FAILURE',sqlstate:/^[A-Z0-9]{5}$/.test(e?.code??'')?e.code:null}));process.exitCode=1;}).finally(async()=>{if(pool)await pool.end();});

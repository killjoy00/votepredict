/** No Vercel requests. No production entrypoint enabled in PR CI. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Pool,type PoolClient} from 'pg';
import schema from '../src/operations/release-schema.json';
import {migrationLedgerDigest} from '../src/operations/release-readiness';
import {assertArchiveConnection} from '../src/operations/2027-preseason-existing-neon-archive';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly';
import {assertCatalogDispatch,CATALOG_PROJECT,CATALOG_FINGERPRINT,type CatalogMode} from '../src/sources/texas/catalog-production-gate';
import {verifyTexasFiledCatalog} from '../src/sources/texas/catalog-admission';
import {transactTexasCatalog,readCommittedTexasCatalog} from '../src/sources/texas/catalog-transaction';
async function main(){
 const [mode,dir]=process.argv.slice(2);
 assert.ok(dir&&(mode==='plan'||mode==='commit'||mode==='readback')&&process.argv.length===4,'Expected plan|commit|readback and exact extracted archive directory');
 const catalog=verifyTexasFiledCatalog(dir);
 if(mode==='plan'){
  console.log(JSON.stringify({mode,planSha256:catalog.planSha256,bills:catalog.rows.length,originals:catalog.reportOriginals.size+1,production:false}));
  return;
 }
 const receipt=assertCatalogDispatch(process.env,JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH??'','utf8')),mode as CatalogMode);
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:CATALOG_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assert.equal(assertArchiveConnection(neon),CATALOG_FINGERPRINT,'Production target fingerprint mismatch');
 const pool=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 async function verifyTarget(client:PoolClient){
  await client.query("SET LOCAL search_path=public");
  const who=(await client.query("SELECT current_database() AS db,current_user::text AS role,session_user::text AS login,pg_is_in_recovery() AS replica")).rows[0];
  assert.deepEqual(who,{db:'votepredict',role:'votepredict_owner',login:'votepredict_owner',replica:false},'Wrong primary or role');
  const rows=(await client.query<{filename:string;checksum:string}>('SELECT filename,checksum FROM public.votepredict_schema_migrations ORDER BY filename LIMIT 1000')).rows;
  assert.equal(rows.length,schema.count,'Migration count mismatch');
  assert.equal(migrationLedgerDigest(rows),schema.sha256,'Migration checksum mismatch');
  // Coordinate with the existing protected archive lane as well as the catalog lock.
  const lock=(await client.query("SELECT pg_try_advisory_xact_lock(hashtext('votepredict-2027-preseason-archive')) AS locked")).rows[0];
  assert.equal(lock?.locked,true,'Protected archive lane busy');
 }
 try{
  if(mode==='commit'){
   const result=await transactTexasCatalog(pool,catalog,'commit',verifyTarget);
   console.log(JSON.stringify({receipt,phase:'commit_returned',result}));
  }
  // Separate pool connection and read-only snapshot; never retry a commit
  // automatically if the connection or post-commit verification fails.
  const verified=await readCommittedTexasCatalog(pool,catalog,verifyTarget);
  console.log(JSON.stringify({receipt,phase:'independent_readback',verified}));
 }finally{await pool.end()}
}
main().catch(()=>{console.error('Catalog operation failed or receipt incomplete. Stop; reconcile with readback before any further commit. No automatic retry.');process.exitCode=1});

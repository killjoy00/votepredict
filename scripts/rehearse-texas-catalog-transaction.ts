/** Keyless transaction rehearsal using exact permanently retained catalog. */
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {verifyTexasFiledCatalog} from '../src/sources/texas/catalog-admission';
import {transactTexasCatalog,readCommittedTexasCatalog} from '../src/sources/texas/catalog-transaction';

async function main(){
 const directory=process.argv[2];
 const connection=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
 if(!directory||!connection||!['localhost','127.0.0.1'].includes(new URL(connection).hostname))throw Error('Disposable PostgreSQL required');
 const catalog=verifyTexasFiledCatalog(directory);
 const db=new Pool({connectionString:connection,max:1});
 const target=async()=>{}; // This test never has a live target or credentials.
 try{
  const preview=await transactTexasCatalog(db,catalog,'rollback',target);
  assert.equal(preview.inserted,23692);assert.equal(preview.committed,false);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM jurisdictions WHERE slug='us-tx'")).rows[0].n,0);
  const apply=await transactTexasCatalog(db,catalog,'commit',target);
  assert.equal(apply.inserted,23692);assert.equal(apply.committed,true);
  const verified=await readCommittedTexasCatalog(db,catalog,target);
  assert.deepEqual(verified,{catalogBills:23692,sourceDocuments:6,immutableOriginals:7,metadataOnly:true});
  const again=await transactTexasCatalog(db,catalog,'commit',target);
  assert.equal(again.inserted,0);assert.equal(again.committed,true);
  // Failure of target validation must never fall through to an importer.
  await assert.rejects(transactTexasCatalog(db,catalog,'commit',async()=>{throw Error('wrong target fixture')}),/wrong target fixture/);
  await db.query("UPDATE bills SET title='conflicting title' WHERE id=(SELECT b.id FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE j.slug='us-tx' AND s.slug='87r' AND b.identifier='HB1')");
  await assert.rejects(transactTexasCatalog(db,catalog,'commit',target),/Existing Texas bill conflicts/);
  const title=(await db.query("SELECT b.title FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE j.slug='us-tx' AND s.slug='87r' AND b.identifier='HB1'")).rows[0].title;
  assert.equal(title,'conflicting title');
  console.log(JSON.stringify({preview,apply,verified,repeat:again,wrongTargetRejected:true,conflictRejected:true,production:false}));
 }finally{await db.end()}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Catalog transaction rehearsal failed');process.exitCode=1;});

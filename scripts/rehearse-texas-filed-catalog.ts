/** Rehearsal ONLY: full exact catalog, disposable local DB, always roll back. */
import { Pool } from 'pg';
import { verifyTexasFiledCatalog,applyTexasFiledCatalog } from '../src/sources/texas/catalog-admission';
import assert from 'node:assert/strict';

async function main(){
  const directory=process.argv[2];
  if(!directory)throw Error('Pass the verified filed-plan artifact directory');
  const catalog=verifyTexasFiledCatalog(directory);
  const connection=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
  if(!connection||!['127.0.0.1','localhost'].includes(new URL(connection).hostname))
    throw Error('Rehearsal requires disposable loopback PostgreSQL');
  const pool=new Pool({connectionString:connection,max:1});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout='90s'");
    const outsideBefore=(await client.query("SELECT j.slug,count(b.id)::int n FROM jurisdictions j LEFT JOIN legislative_sessions s ON s.jurisdiction_id=j.id LEFT JOIN bills b ON b.session_id=s.id WHERE j.slug<>'us-tx' GROUP BY j.slug ORDER BY j.slug")).rows;
    const currentBefore=(await client.query('SELECT id FROM legislative_sessions WHERE is_current ORDER BY id')).rows;
    const first=await applyTexasFiledCatalog(client,catalog);
    assert.deepEqual(first,{inserted:23692,verified:23692});
    const second=await applyTexasFiledCatalog(client,catalog);
    assert.deepEqual(second,{inserted:0,verified:23692});
    const scope=(await client.query("SELECT s.slug session,c.slug chamber,count(*)::int bills FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id JOIN chambers c ON c.id=b.originating_chamber_id AND c.jurisdiction_id=j.id WHERE j.slug='us-tx' GROUP BY s.slug,c.slug ORDER BY s.slug,c.slug")).rows;
    assert.deepEqual(scope,[
      {session:'87r',chamber:'house',bills:4671},{session:'87r',chamber:'senate',bills:2256},
      {session:'88r',chamber:'house',bills:5413},{session:'88r',chamber:'senate',bills:2633},
      {session:'89r',chamber:'house',bills:5644},{session:'89r',chamber:'senate',bills:3075}]);
    const evidence=(await client.query("SELECT count(*)::int n FROM source_documents sd JOIN jurisdictions j ON j.id=sd.jurisdiction_id WHERE j.slug='us-tx' AND sd.source_kind='texas_filed_bill_report'")).rows[0].n;
    assert.equal(evidence,6);
    const notAdmitted=(await client.query("SELECT count(*)::int n FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE j.slug='us-tx' AND (b.status IS NOT NULL OR b.introduced_at IS NOT NULL OR b.latest_action_at IS NOT NULL OR b.metadata#>>'{texasFiledCatalog,modelEligible}' IS DISTINCT FROM 'false')")).rows[0].n;
    assert.equal(notAdmitted,0);
    assert.deepEqual((await client.query("SELECT j.slug,count(b.id)::int n FROM jurisdictions j LEFT JOIN legislative_sessions s ON s.jurisdiction_id=j.id LEFT JOIN bills b ON b.session_id=s.id WHERE j.slug<>'us-tx' GROUP BY j.slug ORDER BY j.slug")).rows,outsideBefore);
    assert.deepEqual((await client.query('SELECT id FROM legislative_sessions WHERE is_current ORDER BY id')).rows,currentBefore);
    // Confirm a conflicting preexisting source-bound row is not overwritten.
    await client.query('SAVEPOINT catalog_conflict');
    await client.query("UPDATE bills SET title='fixture conflict' WHERE id=(SELECT b.id FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE j.slug='us-tx' AND s.slug='87r' AND b.identifier='HB1')");
    await assert.rejects(applyTexasFiledCatalog(client,catalog),/Existing Texas bill conflicts/);
    await client.query('ROLLBACK TO SAVEPOINT catalog_conflict');
    await client.query('ROLLBACK');
    const remaining=(await client.query("SELECT count(*)::int n FROM jurisdictions WHERE slug='us-tx'")).rows[0].n;
    assert.equal(remaining,0);
    console.log(JSON.stringify({first,second,scope,sourceDocuments:evidence,crossStateCountsUnchanged:true,currentSessionsUnchanged:true,conflictRejected:true,rolledBack:true,production:false}));
  }catch(error){
    await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{client.release();await pool.end();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Catalog rehearsal failed');process.exitCode=1;});

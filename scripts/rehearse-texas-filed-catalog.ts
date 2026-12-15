/** Rehearsal ONLY: full exact catalog, disposable local DB, always roll back. */
import { Pool } from 'pg';
import { verifyTexasFiledCatalog,applyTexasFiledCatalog } from '../src/sources/texas/catalog-admission';
import assert from 'node:assert/strict';
import {loadTexasBillCatalog} from '../src/sources/texas/catalog-browser';
import {FILED_PLAN_SHA} from '../src/sources/texas/catalog-admission';
import {loadTexasCatalogCoverage} from '../src/sources/texas/catalog-coverage';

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
    // Seed a real Minnesota collision with the same session slug, chamber,
    // identifier, and even a copied catalog marker. Jurisdiction, not a
    // convenient naming convention or metadata tag, must exclude it.
    const mn=(await client.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US') ON CONFLICT(slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id")).rows[0].id;
    const mnSession=(await client.query("INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,is_current) VALUES($1,'87r','Minnesota collision fixture','2021-01-01',true) RETURNING id",[mn])).rows[0].id;
    const mnChamber=(await client.query("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'house','House','lower') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id",[mn])).rows[0].id;
    await client.query("INSERT INTO bills(session_id,originating_chamber_id,identifier,title,metadata) VALUES($1,$2,'HB1','MINNESOTA CATALOG COLLISION',$3::jsonb)",[mnSession,mnChamber,JSON.stringify({texasFiledCatalog:{planSha256:FILED_PLAN_SHA,scope:'filed_report_metadata_only'}})]);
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
    const retained=(await client.query("SELECT count(*)::int AS n,count(*) FILTER (WHERE b.sha256=encode(sha256(b.body),'hex') AND octet_length(b.body)=(sd.metadata->>'bytes')::int)::int AS verified FROM source_documents sd JOIN jurisdictions j ON j.id=sd.jurisdiction_id JOIN evidence_content_blobs b ON b.sha256=sd.content_sha256 AND b.sha256=sd.metadata->>'retainedBodySha256' WHERE j.slug='us-tx' AND sd.source_kind='texas_filed_bill_report'")).rows[0];
    assert.deepEqual(retained,{n:6,verified:6});
    assert.equal((await client.query("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE sha256=$1 AND sha256=encode(sha256(body),'hex') AND octet_length(body)=$2",[FILED_PLAN_SHA,catalog.planOriginal.length])).rows[0].n,1);
    const coverage=await loadTexasCatalogCoverage(client as unknown as Pick<Pool,'query'>);
    assert.equal(coverage.admitted,23692);
    // Exercise the browser against the same real, uncommitted fixture data.
    const scopedPool={connect:async()=>({query:async(sql:string,params?:unknown[])=>{
      if(sql.startsWith('BEGIN TRANSACTION')||sql==='ROLLBACK'||sql.startsWith('SET LOCAL'))return {rows:[]};
      return client.query(sql,params);
    },release(){}})} as unknown as Pick<Pool,'connect'>;
    const all=await loadTexasBillCatalog({},scopedPool);
    assert.equal(all.total,23692);assert.equal(all.rows.length,30);assert.equal(all.pages,790);
    const firstHouse=await loadTexasBillCatalog({session:'87r',chamber:'house',q:'HB 1'},scopedPool);
    assert.equal(firstHouse.rows[0].identifier,'HB1');assert.equal(firstHouse.rows[0].session,'87r');assert.equal(firstHouse.rows[0].chamber,'house');assert.ok(!firstHouse.rows.some(b=>b.title==='MINNESOTA CATALOG COLLISION'));
    assert.equal((await loadTexasBillCatalog({session:'87r',chamber:'house'},scopedPool)).total,4671);
    const last=await loadTexasBillCatalog({page:'790'},scopedPool);
    assert.equal(last.rows.length,22);assert.equal(last.filters.page,790);
    assert.equal((await loadTexasBillCatalog({q:'MINNESOTA CATALOG COLLISION'},scopedPool)).total,0);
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
    const originalsRemaining=(await client.query("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE sha256=$1",[FILED_PLAN_SHA])).rows[0].n;
    assert.equal(originalsRemaining,0);
    console.log(JSON.stringify({first,second,scope,sourceDocuments:evidence,immutableOriginals:7,catalogBrowse:{total:all.total,pages:all.pages,firstPage:all.rows.length,lastPage:last.rows.length,texasOnly:true},crossStateCountsUnchanged:true,currentSessionsUnchanged:true,conflictRejected:true,rolledBack:true,production:false}));
  }catch(error){
    await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{client.release();await pool.end();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Catalog rehearsal failed');process.exitCode=1;});

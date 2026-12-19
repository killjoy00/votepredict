import assert from 'node:assert/strict';
import type {Pool,PoolClient} from 'pg';
import {applyTexasFiledCatalog,verifyTexasFiledCatalog,FILED_PLAN_SHA} from './catalog-admission';

type Catalog=ReturnType<typeof verifyTexasFiledCatalog>;
const EXPECTED_SCOPE=[
 {session:'87r',chamber:'house',bills:4671},{session:'87r',chamber:'senate',bills:2256},
 {session:'88r',chamber:'house',bills:5413},{session:'88r',chamber:'senate',bills:2633},
 {session:'89r',chamber:'house',bills:5644},{session:'89r',chamber:'senate',bills:3075},
];
const OUTSIDE_SQL="SELECT j.slug,count(b.id)::int AS bills FROM jurisdictions j LEFT JOIN legislative_sessions s ON s.jurisdiction_id=j.id LEFT JOIN bills b ON b.session_id=s.id WHERE j.slug<>'us-tx' GROUP BY j.slug ORDER BY j.slug";
const CURRENT_SQL="SELECT s.id::text FROM legislative_sessions s WHERE s.is_current ORDER BY s.id";
const TARGET_SQL="SELECT s.slug AS session,c.slug AS chamber,count(*)::int AS bills FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-tx' JOIN chambers c ON c.id=b.originating_chamber_id AND c.jurisdiction_id=j.id WHERE s.slug IN('87r','88r','89r') AND b.metadata#>>'{texasFiledCatalog,planSha256}'=$1 GROUP BY s.slug,c.slug ORDER BY s.slug,c.slug";
async function requireInitialCatalogScope(client:PoolClient){
  const rows=(await client.query<{current_sessions:number;memberships:number;forecasts:number;votes:number;evidence:number;versions:number}>(
   "WITH tx AS (SELECT id FROM jurisdictions WHERE slug='us-tx'), s AS (SELECT id FROM legislative_sessions WHERE jurisdiction_id IN(SELECT id FROM tx)), c AS (SELECT id FROM chambers WHERE jurisdiction_id IN(SELECT id FROM tx)), b AS (SELECT id FROM bills WHERE session_id IN(SELECT id FROM s)) SELECT (SELECT count(*)::int FROM legislative_sessions WHERE id IN(SELECT id FROM s) AND is_current) AS current_sessions,(SELECT count(*)::int FROM memberships WHERE session_id IN(SELECT id FROM s) OR chamber_id IN(SELECT id FROM c)) AS memberships,(SELECT count(*)::int FROM forecasts WHERE session_id IN(SELECT id FROM s) OR target_chamber_id IN(SELECT id FROM c) OR bill_id IN(SELECT id FROM b)) AS forecasts,(SELECT count(*)::int FROM vote_events WHERE session_id IN(SELECT id FROM s) OR chamber_id IN(SELECT id FROM c) OR bill_id IN(SELECT id FROM b)) AS votes,(SELECT count(*)::int FROM evidence_items ei WHERE ei.bill_id IN(SELECT id FROM b) OR ei.source_document_id IN(SELECT sd.id FROM source_documents sd WHERE sd.jurisdiction_id IN(SELECT id FROM tx))) AS evidence,(SELECT count(*)::int FROM bill_versions WHERE bill_id IN(SELECT id FROM b)) AS versions")).rows;
  assert.deepEqual(rows,[{current_sessions:0,memberships:0,forecasts:0,votes:0,evidence:0,versions:0}],'Initial Texas metadata-only admission is not eligible for this database state');
}
async function verifyReadback(client:PoolClient,catalog:Catalog){
  assert.deepEqual((await client.query(TARGET_SQL,[FILED_PLAN_SHA])).rows,EXPECTED_SCOPE,'Catalog chamber/session counts differ');
  const sources=(await client.query<{n:number;verified:number}>("SELECT count(*)::int AS n,count(*) FILTER(WHERE b.sha256=encode(sha256(b.body),'hex') AND octet_length(b.body)=(sd.metadata->>'bytes')::int AND sd.metadata->>'retainedPlanSha256'=$1)::int AS verified FROM source_documents sd JOIN jurisdictions j ON j.id=sd.jurisdiction_id AND j.slug='us-tx' JOIN evidence_content_blobs b ON b.sha256=sd.content_sha256 AND b.sha256=sd.metadata->>'retainedBodySha256' WHERE sd.source_kind='texas_filed_bill_report'",[FILED_PLAN_SHA])).rows[0];
  assert.deepEqual(sources,{n:6,verified:6});
  assert.equal((await client.query<{n:number}>("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE sha256=$1 AND sha256=encode(sha256(body),'hex') AND octet_length(body)=$2",[FILED_PLAN_SHA,catalog.planOriginal.length])).rows[0].n,1);
  const invalid=(await client.query<{n:number}>("SELECT count(*)::int AS n FROM bills b JOIN legislative_sessions s ON s.id=b.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-tx' WHERE b.metadata#>>'{texasFiledCatalog,planSha256}'=$1 AND (b.status IS NOT NULL OR b.introduced_at IS NOT NULL OR b.latest_action_at IS NOT NULL OR b.metadata#>>'{texasFiledCatalog,modelEligible}' IS DISTINCT FROM 'false')",[FILED_PLAN_SHA])).rows[0].n;
  assert.equal(invalid,0);
  await requireInitialCatalogScope(client);
  return {catalogBills:23692,sourceDocuments:6,immutableOriginals:7,metadataOnly:true};
}

/** Caller supplies a separately authorized and verified database connection.
 * No credential discovery, Vercel invocation, or implicit production activation.
 * Commit only on an explicit mode, after exact source/target/schema gates in
 * the protected entrypoint; the same transaction is exercised on disposable PG.
 */
export async function transactTexasCatalog(pool:Pick<Pool,'connect'>,catalog:Catalog,mode:'rollback'|'commit',verifyTarget:(client:PoolClient)=>Promise<void>){
  if(mode!=='rollback'&&mode!=='commit')throw Error('Unknown catalog admission mode');
  const client=await pool.connect();
  let committed=false,destroyed=false;
  try{
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE');
    await client.query("SET LOCAL statement_timeout='90s'");
    await client.query("SET LOCAL lock_timeout='4s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout='120s'");
    await verifyTarget(client);
    // Exact catalog writers cooperate on the advisory lock in the importer.
    // Reject initial-catalog admission if later Texas data has already arrived.
    await client.query("SELECT pg_advisory_xact_lock(hashtext('texas-filed-catalog-v1'))");
    await requireInitialCatalogScope(client);
    const outside=(await client.query(OUTSIDE_SQL)).rows;
    const current=(await client.query(CURRENT_SQL)).rows;
    const first=await applyTexasFiledCatalog(client,catalog);
    assert.ok(first.inserted>=0&&first.inserted<=23692&&first.verified===23692);
    const replay=await applyTexasFiledCatalog(client,catalog);
    assert.deepEqual(replay,{inserted:0,verified:23692});
    const readback=await verifyReadback(client,catalog);
    assert.deepEqual((await client.query(OUTSIDE_SQL)).rows,outside,'Outside-jurisdiction bill counts changed');
    assert.deepEqual((await client.query(CURRENT_SQL)).rows,current,'Current session set changed');
    await client.query(mode==='commit'?'COMMIT':'ROLLBACK');
    committed=mode==='commit';
    return {inserted:first.inserted,replayed:0,...readback,outsideCountsUnchanged:true,currentSessionsUnchanged:true,committed};
  }catch(error){
    if(!committed)try{await client.query('ROLLBACK')}catch{destroyed=true}
    throw error;
  }finally{client.release(destroyed)}
}

/** New connection and repeatable-read post-commit verification. */
export async function readCommittedTexasCatalog(pool:Pick<Pool,'connect'>,catalog:Catalog,verifyTarget:(client:PoolClient)=>Promise<void>){
  const client=await pool.connect();let destroyed=false;
  try{
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout='30s'");
    await verifyTarget(client);
    return await verifyReadback(client,catalog);
  }finally{
    try{await client.query('ROLLBACK')}catch{destroyed=true}
    client.release(destroyed);
    if(destroyed)throw Error('Read-only verification rollback failed');
  }
}

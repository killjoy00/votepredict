import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import { discoverExistingVotePredictNeonConnection } from '../src/operations/senate-media-neon-api-readonly';
import { admitTexasStage1Corpus } from '../src/sources/texas/corpus-admission';
import { verifyProjections, writeProjections } from './stage12-projections';

const sha = (body:string) => createHash('sha256').update(body).digest('hex');
const ledger = readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort().map(filename=>({
  filename, checksum:sha(readFileSync('migrations/'+filename,'utf8'))
}));
const search=['--commit-search','--rehearse-search'].includes(process.argv[2]);
const publications = ['--rehearse-publications','--commit-publications'].includes(process.argv[2]);
const review=['--rehearse-review','--commit-review'].includes(process.argv[2]);
const rehearsal = process.argv[2]==='--rehearse-search' || process.argv[2]==='--rehearse-review' || process.argv[2]==='--rehearse' || process.argv[2]==='--rehearse-publications';
let phase = 'guard';
function milestone(label:string) {
  phase = label;
  console.log('stage12', label);
}

async function requireHead() {
  const response = await fetch('https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main',{
    headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN},signal:AbortSignal.timeout(15000)});
  assert(response.ok && (await response.json()).object?.sha===process.env.GITHUB_SHA);
}

async function database() {
  const env = process.env;
  if (rehearsal) {
    const url = new URL(env.VOTEPREDICT_INTEGRATION_DATABASE_URL!);
    assert.equal(url.hostname,'127.0.0.1');
    assert.equal(url.protocol,'postgresql:');
    assert(!url.search && !url.hash && url.pathname==='/votepredict');
    return new Pool({connectionString:url.toString(),max:1});
  }
  assert.deepEqual(process.argv.slice(2),[search?'--commit-search':review?'--commit-review':publications?'--commit-publications':'--commit']);
  assert.equal(env.GITHUB_REPOSITORY,'killjoy00/votepredict');
  assert.equal(env.GITHUB_WORKFLOW_REF,'killjoy00/votepredict/.github/workflows/live-stage12.yml@refs/heads/main');
  assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
  assert.equal(env.GITHUB_EVENT_NAME,'push');
  assert.equal(env.GITHUB_REF,'refs/heads/main');
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!,'utf8'));
  assert.equal(event.before,search?'c384bcf19132d7b47cef2156a23b438295bea8dc':review?'ea38f377a40f28d549a85d25ce4917fd29d128fd':publications?'3537d9497a65bcc1b57a277aec22c30a9655fff4':'b0b4ef300b1aae38ca5a78bcf52d86e86b82b6b3');
  assert(event.after===env.GITHUB_SHA && event.after===event.head_commit.id && !event.forced && !event.deleted);
  assert(event.head_commit.message.includes(search?'ADMIT_SEARCH_20261229':review?'ADMIT_REVIEW_20261229':publications?'VERIFY_TX_PUBLICATIONS_20261229':'ADMIT_STAGE12_20261228'));
  assert.equal(env.VOTEPREDICT_NEON_PROJECT_ID,'long-sunset-19921337');
  await requireHead();
  const target=await discoverExistingVotePredictNeonConnection({apiKey:env.NEON_API_KEY!,
    projectId:env.VOTEPREDICT_NEON_PROJECT_ID,preferredDatabase:'votepredict',requirePrimary:true});
  assert.equal(target.branchId,'br-billowing-wave-aecfbwky');
  const host = target.host.toLowerCase().replace(/-pooler(?=\.)/,'');
  assert.equal(sha(JSON.stringify([host,String(target.port),target.database,target.role])),
    'c83b5c90959a206d07079762d50255adca7ba97b2e920a3c7ee70b4ce64425ba');
  return new Pool({host:target.host,port:target.port,database:target.database,user:target.role,
    password:target.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:15000});
}

async function assertLedger(db:PoolClient, length:number) {
  const rows=(await db.query('SELECT filename,checksum FROM votepredict_schema_migrations ORDER BY filename')).rows;
  assert.deepEqual(rows,ledger.slice(0,length));
}

async function baseline(db:PoolClient) {
  const {rows} = await db.query(`SELECT
    (SELECT count(*)::int FROM legislators WHERE jurisdiction_id=j.id) people,
    (SELECT count(*)::int FROM memberships m JOIN legislative_sessions s ON s.id=m.session_id WHERE s.jurisdiction_id=j.id) terms,
    (SELECT count(*)::int FROM bills b JOIN legislative_sessions s ON s.id=b.session_id WHERE s.jurisdiction_id=j.id) bills,
    (SELECT count(*)::int FROM member_votes m JOIN vote_events v ON v.id=m.vote_event_id
      JOIN legislative_sessions s ON s.id=v.session_id WHERE s.jurisdiction_id=j.id) ballots,
    (SELECT count(*)::int FROM evidence_items e JOIN source_documents d ON d.id=e.source_document_id WHERE d.jurisdiction_id=j.id) evidence,
    (SELECT count(*)::int FROM forecasts) forecasts,
    (SELECT count(*)::int FROM forecast_revisions) revisions,
    (SELECT count(*)::int FROM forecast_member_predictions) predictions,
    (SELECT array_agg(id ORDER BY id) FROM legislative_sessions WHERE is_current) current_sessions
    FROM jurisdictions j WHERE slug='us-mn'`);
  assert.equal(rows.length,1);
  return rows[0];
}

async function verify(db:PoolClient,before:unknown) {
  await assertLedger(db,head);
  assert.deepEqual(await baseline(db),before);
  await verifyProjections(db);
  const check=(await db.query(`SELECT
    (SELECT count(*)::int FROM member_votes m JOIN vote_events v ON v.id=m.vote_event_id
      JOIN legislative_sessions s ON s.id=v.session_id WHERE s.jurisdiction_id=j.id) votes,
    EXISTS(SELECT FROM member_votes m JOIN vote_events v ON v.id=m.vote_event_id
      JOIN legislative_sessions s ON s.id=v.session_id JOIN memberships t ON t.id=m.membership_id
      JOIN legislators l ON l.id=t.legislator_id WHERE s.jurisdiction_id<>l.jurisdiction_id) crossed_votes,
    EXISTS(SELECT FROM evidence_items e JOIN source_documents d ON d.id=e.source_document_id
      LEFT JOIN memberships t ON t.id=e.membership_id LEFT JOIN legislative_sessions s ON s.id=t.session_id
      LEFT JOIN bills b ON b.id=e.bill_id LEFT JOIN legislative_sessions bs ON bs.id=b.session_id
      WHERE s.jurisdiction_id<>d.jurisdiction_id OR bs.jurisdiction_id<>d.jurisdiction_id) crossed_evidence,
    EXISTS(SELECT FROM legislative_sessions WHERE jurisdiction_id=j.id AND is_current) active,
    (SELECT count(*)::int FROM texas_seat_holds WHERE jurisdiction_id=j.id AND NOT serving_eligible) pending
    FROM jurisdictions j WHERE slug='us-tx'`)).rows;
  assert.deepEqual(check,[{votes:1512925,crossed_votes:false,crossed_evidence:false,active:false,pending:31}]);
}

async function locked(db:PoolClient) {
  await db.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='180s'; SET LOCAL TIME ZONE 'UTC'");
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('stage12-20261228',0))");
  assert.equal((await db.query("SELECT FROM jurisdictions WHERE slug='us-tx'")).rowCount,0);
}

// The commit modes replay admissions made at migration 45 and stay pinned to it.
// Rehearsals run on a database migrated to the current head.
const head = rehearsal ? ledger.length : 45;

async function run() {
  assert(ledger.length>=45);
  const pool=await database();
  const db=await pool.connect();
  try {
    milestone('preflight');
    if (search) {
      const { admitSearch } = await import('./admit-state-search');
      await admitSearch(db,rehearsal,requireHead,()=>assertLedger(db,head),()=>baseline(db),milestone);
      return;
    }
    if (review) {
      const {reviewStage12}=await import('./review-stage12');
      await reviewStage12(db,rehearsal,requireHead,()=>assertLedger(db,head),()=>baseline(db),milestone);
      return;
    }
    if (publications) {
      const { recover } = await import('./recover-texas-publications');
      await recover(db,rehearsal,requireHead,()=>assertLedger(db,head),()=>baseline(db),milestone);
      return;
    }
    await locked(db);
    if (rehearsal) {
      await db.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US') ON CONFLICT DO NOTHING");
    }
    const before=await baseline(db);
    if (!rehearsal) {
      assert.equal((await db.query("SELECT current_database() db")).rows[0].db,'votepredict');
      assert.deepEqual([before.people,before.terms,before.bills,before.ballots,before.evidence],[292,612,31011,371885,344597]);
      await assertLedger(db,37);
      milestone('migrations');
      for (const row of ledger.slice(37,45)) {
        await db.query(readFileSync('migrations/'+row.filename,'utf8'));
        await db.query('INSERT INTO votepredict_schema_migrations(filename,checksum) VALUES($1,$2)',[row.filename,row.checksum]);
      }
      await assertLedger(db,head);
      // Release view locks before importing ballots. All data shares the next transaction.
      await db.query('COMMIT');
      await locked(db);
    }
    await assertLedger(db,head);
    milestone('corpus');
    const result=await admitTexasStage1Corpus(db);
    assert.deepEqual(result.reconciliation,{
      persistedLegislators:264,persistedMemberships:703,persistedSeatHolds:31,persistedBills:50850,
      persistedBillVersions:2243,persistedVoteEvents:32369,persistedMemberVotes:1512925,
      persistedEvidenceItems:15009,outsideTermMemberVotes:0
    });
    milestone('projections');
    await writeProjections(db);
    milestone('reconciliation');
    await verify(db,before);
    if (rehearsal) {
      await db.query('ROLLBACK');
      assert.equal((await db.query("SELECT FROM jurisdictions WHERE slug='us-tx'")).rowCount,0);
      milestone('rollback_verified');
    } else {
      await requireHead();
      await db.query('COMMIT');
      milestone('committed');
      await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await verify(db,before);
      await db.query('ROLLBACK');
      milestone('readback_verified');
    }
  } catch (error) {
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    db.release();
    await pool.end();
  }
}
run().catch(error=>{
  if (rehearsal) console.error(error);
  else console.error('stage12 stopped',phase,/^[0-9A-Z]{5}$/.test(error?.code)?error.code:'guard');
  process.exitCode=1;
});

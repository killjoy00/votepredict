/** Stage 2 receipt admission. --rehearse is local. --commit and --readback run only from stage2-production.yml. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import { admitStage2Receipts } from '../src/evidence/stage2-admission';
import { assertStage2Dispatch } from '../src/evidence/stage2-production-gate';
import { STAGE2_VINTAGE } from '../src/evidence/stage2-receipts';
import { discoverExistingVotePredictNeonConnection } from '../src/operations/senate-media-neon-api-readonly';
import { verifyStage2Receipts } from './stage2-verification';

const MIGRATION = '0046_stage2_receipts.sql';
const sha = (body: string) => createHash('sha256').update(body).digest('hex');
const ledger = readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()
  .map(filename => ({ filename, checksum: sha(readFileSync('migrations/' + filename, 'utf8')) }));
const mode = process.argv[2];
const rehearsal = mode === '--rehearse';
let phase = 'guard';
function milestone(label: string) {
  phase = label;
  console.log('stage2', label);
}

async function requireHead() {
  if (rehearsal) return;
  const response = await fetch('https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main', {
    headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN }, signal: AbortSignal.timeout(15000) });
  assert(response.ok && (await response.json()).object?.sha === process.env.GITHUB_SHA);
}

async function database(): Promise<Pool> {
  const env = process.env;
  if (rehearsal) {
    const url = new URL(env.VOTEPREDICT_INTEGRATION_DATABASE_URL ?? '');
    assert(url.hostname === '127.0.0.1' && url.protocol === 'postgresql:' && !url.search && !url.hash &&
      url.pathname === '/votepredict', 'Disposable local PostgreSQL required');
    return new Pool({ connectionString: url.href, max: 1 });
  }
  assert(process.argv.length === 3 && (mode === '--commit' || mode === '--readback'));
  assertStage2Dispatch(env, JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, 'utf8')), mode === '--commit' ? 'commit' : 'readback');
  await requireHead();
  const target = await discoverExistingVotePredictNeonConnection({ apiKey: env.NEON_API_KEY!,
    projectId: env.VOTEPREDICT_NEON_PROJECT_ID!, preferredDatabase: 'votepredict', requirePrimary: true });
  assert.equal(target.branchId, 'br-billowing-wave-aecfbwky');
  const host = target.host.toLowerCase().replace(/-pooler(?=\.)/, '');
  assert.equal(sha(JSON.stringify([host, String(target.port), target.database, target.role])),
    'c83b5c90959a206d07079762d50255adca7ba97b2e920a3c7ee70b4ce64425ba');
  return new Pool({ host: target.host, port: target.port, database: target.database, user: target.role,
    password: target.password, ssl: { rejectUnauthorized: true }, max: 1, connectionTimeoutMillis: 15000 });
}

async function appliedMigrations(db: PoolClient): Promise<number> {
  const { rows } = await db.query('SELECT filename,checksum FROM votepredict_schema_migrations ORDER BY filename');
  assert(ledger[45]?.filename === MIGRATION && (rows.length === 45 || rows.length === 46), 'Unexpected migration ledger');
  assert.deepEqual(rows, ledger.slice(0, rows.length));
  return rows.length;
}

// Everything admission must leave alone.
async function untouched(db: PoolClient) {
  return (await db.query(`SELECT j.slug,
    (SELECT count(*)::int FROM legislators WHERE jurisdiction_id=j.id) people,
    (SELECT count(*)::int FROM evidence_items e JOIN source_documents d ON d.id=e.source_document_id WHERE d.jurisdiction_id=j.id) evidence,
    (SELECT count(*)::int FROM forecasts) forecasts, (SELECT count(*)::int FROM forecast_revisions) revisions,
    (SELECT count(*)::int FROM forecast_member_predictions) predictions
    FROM jurisdictions j WHERE slug IN ('us-mn','us-tx') ORDER BY slug`)).rows;
}

const begin = async (db: PoolClient, statementTimeout: string) => {
  await db.query(`BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='${statementTimeout}'; SET LOCAL TIME ZONE 'UTC'`);
  await db.query("SELECT pg_advisory_xact_lock(hashtext('stage2-receipts-admission-v1'))");
};

async function migrate(db: PoolClient) {
  if (await appliedMigrations(db) === 46) return;
  milestone('migration');
  await db.query(readFileSync('migrations/' + MIGRATION, 'utf8'));
  await db.query('INSERT INTO votepredict_schema_migrations(filename,checksum) VALUES($1,$2)', [MIGRATION, ledger[45].checksum]);
  assert.equal(await appliedMigrations(db), 46);
}

// One transaction holds every scope, so readers see all stored rows or none.
async function admit(db: PoolClient) {
  for (const [state, scope] of [['us-mn', 'members'], ['us-tx', 'members'], ['us-tx', 'bills']] as const) {
    milestone(`admit_${state}_${scope}`);
    console.log(await admitStage2Receipts(db, state, scope));
  }
  milestone('verify');
  await verifyStage2Receipts(db);
}

async function run() {
  assert(['--rehearse', '--commit', '--readback'].includes(mode ?? ''), 'Choose --rehearse, --commit or --readback');
  const pool = await database();
  const db = await pool.connect();
  try {
    milestone('preflight');
    assert.equal((await db.query('SELECT current_database() db')).rows[0].db, 'votepredict');
    if (rehearsal) {
      await begin(db, '120s');
      await db.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US'),('us-tx','Texas','US') ON CONFLICT DO NOTHING");
      // Start where production is: one migration behind.
      await db.query('DROP TABLE stage2_receipts');
      await db.query('DELETE FROM votepredict_schema_migrations WHERE filename=$1', [MIGRATION]);
      const before = await untouched(db);
      await migrate(db);
      await admit(db);
      assert.deepEqual(await untouched(db), before);
      await db.query('ROLLBACK');
      assert.equal(await appliedMigrations(db), 46);
      assert.equal((await db.query('SELECT 1 FROM stage2_receipts WHERE vintage=$1 LIMIT 1', [STAGE2_VINTAGE])).rowCount, 0);
      milestone('rollback_verified');
      return;
    }
    if (mode === '--commit') {
      await begin(db, '30s');
      await migrate(db);
      await requireHead();
      await db.query('COMMIT');
      await begin(db, '120s');
      const before = await untouched(db);
      assert.equal(before.length, 2);
      await admit(db);
      assert.deepEqual(await untouched(db), before);
      await requireHead();
      await db.query('COMMIT');
      milestone('committed');
    }
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.equal(await appliedMigrations(db), 46);
    await verifyStage2Receipts(db);
    await db.query('ROLLBACK');
    milestone('readback_verified');
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release(true);
    await pool.end();
  }
}
run().catch(error => {
  // Never print connection details outside a local rehearsal.
  if (rehearsal) console.error(error);
  else console.error('stage2 stopped', phase, /^[0-9A-Z]{5}$/.test(error?.code) ? error.code : 'guard');
  process.exitCode = 1;
});

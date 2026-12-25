import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import {
  admitTexasProfilesAndFinance,
  buildPublicTexasProfileBundle,
  buildStage1TexasProfileFinanceBundle,
  validateTexasProfileInput,
  validateTexasTecFinanceInput,
  type TexasProfileFinanceBundle,
} from '../src/sources/texas/profile-finance-admission';

async function main() {
  const args = process.argv.slice(2);
  const commit = args.includes('--commit');
  const inspectOnly = args.includes('--inspect');
  const useStage1Corpus = args.includes('--stage1-corpus');
  const snapshotArg = args.find((a) => a.startsWith('--snapshot='))?.slice('--snapshot='.length);
  const usePublic = args.includes('--public-companion') || (!snapshotArg && !useStage1Corpus);

  const stage1Meta = useStage1Corpus ? buildStage1TexasProfileFinanceBundle() : null;
  const bundle: TexasProfileFinanceBundle = stage1Meta
    ? stage1Meta.bundle
    : usePublic
      ? buildPublicTexasProfileBundle()
      : (JSON.parse(readFileSync(snapshotArg!, 'utf8')) as TexasProfileFinanceBundle);

  for (const p of bundle.profiles) validateTexasProfileInput(p);
  for (const f of bundle.tecFinance ?? []) validateTexasTecFinanceInput(f);

  if (inspectOnly) {
    console.log(
      JSON.stringify(
        {
          mode: 'offline_inspect_validated',
          snapshotId: bundle.snapshotId,
          profiles: bundle.profiles.length,
          historicalTerms: bundle.historicalTerms?.length ?? 0,
          tecFinance: bundle.tecFinance?.length ?? 0,
          priorOffices: bundle.priorOffices?.length ?? 0,
          ...(stage1Meta ? { unresolvedFreshmenPendingLrlId: stage1Meta.unresolvedFreshmenPendingLrlId.length, vacantSeats: stage1Meta.vacantSeats } : {}),
        },
        null,
        2,
      ),
    );
    return;
  }

  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL is required');
  }

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    const summary = await admitTexasProfilesAndFinance(client, bundle);
    if (commit) {
      await client.query('COMMIT');
    } else {
      await client.query('ROLLBACK');
    }
    console.log(JSON.stringify({ mode: commit ? 'committed' : 'dry_run_rolled_back', snapshotId: bundle.snapshotId, summary }, null, 2));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

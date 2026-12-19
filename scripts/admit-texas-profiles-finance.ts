import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import {
  admitTexasProfilesAndFinance,
  buildPublicTexasProfileBundle,
  type TexasProfileFinanceBundle,
} from '../src/sources/texas/profile-finance-admission';

async function main() {
  const args = process.argv.slice(2);
  const commit = args.includes('--commit');
  const snapshotArg = args.find((a) => a.startsWith('--snapshot='))?.slice('--snapshot='.length);
  const usePublic = args.includes('--public-companion') || !snapshotArg;

  const bundle: TexasProfileFinanceBundle = usePublic
    ? buildPublicTexasProfileBundle()
    : (JSON.parse(readFileSync(snapshotArg!, 'utf8')) as TexasProfileFinanceBundle);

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

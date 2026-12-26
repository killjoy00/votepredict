import { Pool } from 'pg';
import {
  ALL_TEXAS_CORPUS_FAMILIES,
  admitTexasStage1Corpus,
  type TexasCorpusFamily,
} from '../src/sources/texas/corpus-admission';

function isRemoteHost(connectionString: string): boolean {
  try {
    const host = new URL(connectionString).hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
  } catch {
    return true;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const commit = args.includes('--commit');
  const allowRemoteWrite = args.includes('--allow-remote-write');
  const familiesArg = args.find((a) => a.startsWith('--families='))?.slice('--families='.length);
  const families: TexasCorpusFamily[] = familiesArg
    ? (familiesArg.split(',').map((s) => s.trim()).filter(Boolean) as TexasCorpusFamily[])
    : [...ALL_TEXAS_CORPUS_FAMILIES];

  for (const f of families) {
    if (!ALL_TEXAS_CORPUS_FAMILIES.includes(f)) {
      throw new Error(`Unsupported Texas corpus family: ${f}. Valid: ${ALL_TEXAS_CORPUS_FAMILIES.join(', ')}`);
    }
  }

  const maxFloorArg = args.find((a) => a.startsWith('--max-floor-votes='))?.slice('--max-floor-votes='.length);
  const maxCmteArg = args.find((a) => a.startsWith('--max-committee-votes='))?.slice('--max-committee-votes='.length);
  const maxWitArg = args.find((a) => a.startsWith('--max-witness-lists='))?.slice('--max-witness-lists='.length);

  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL is required');
  }
  if (commit && isRemoteHost(connectionString) && !allowRemoteWrite) {
    throw new Error(
      'Refusing to --commit Texas corpus admission to a remote database without explicit --allow-remote-write flag.',
    );
  }

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    const startedMs = Date.now();
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const summary = await admitTexasStage1Corpus(client, {
      families,
      maxFloorVotes: maxFloorArg ? Number(maxFloorArg) : undefined,
      maxCommitteeVotes: maxCmteArg ? Number(maxCmteArg) : undefined,
      maxWitnessLists: maxWitArg ? Number(maxWitArg) : undefined,
    });
    if (commit) {
      await client.query('COMMIT');
    } else {
      await client.query('ROLLBACK');
    }
    console.log(
      JSON.stringify(
        {
          mode: commit ? 'committed' : 'dry_run_rolled_back',
          durationMs: Date.now() - startedMs,
          summary,
        },
        null,
        2,
      ),
    );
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

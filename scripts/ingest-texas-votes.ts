import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import {
  parseTexasHouseJournalRecordVote,
  parseTexasSenateJournalRollCall,
  type ParsedTexasVoteEvent,
} from '../src/sources/texas/tlo-rollcall-parser';
import { ingestTexasVoteEvents } from '../src/sources/texas/vote-ingestion';
import type { TexasRegularSessionCode } from '../src/sources/texas/sessions';

interface RawVoteInputRecord {
  session: TexasRegularSessionCode;
  chamber: 'house' | 'senate';
  occurredOn: string;
  journalPage?: string | null;
  billIdentifierHint?: string | null;
  sourceUrl: string;
  rawText: string;
}

async function main() {
  const args = process.argv.slice(2);
  const inputPath = args.find((a) => a.startsWith('--input='))?.slice('--input='.length);
  const commit = args.includes('--commit');
  if (!inputPath) {
    throw new Error('Usage: tsx scripts/ingest-texas-votes.ts --input=<json-file> [--commit]');
  }

  const rawRecords = JSON.parse(readFileSync(inputPath, 'utf8')) as RawVoteInputRecord[];
  const parsed: ParsedTexasVoteEvent[] = rawRecords.map((rec) =>
    rec.chamber === 'house'
      ? parseTexasHouseJournalRecordVote(rec)
      : parseTexasSenateJournalRollCall(rec),
  );

  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    console.log(JSON.stringify({ mode: 'parse_only_no_db', parsedEvents: parsed.length, events: parsed.map((e) => ({ externalKey: e.externalKey, bill: e.billIdentifier, tally: `${e.yeaCount}-${e.nayCount}`, exactMatch: e.tallyMatchesParsedNames, members: e.members.length })) }, null, 2));
    return;
  }

  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    const summary = await ingestTexasVoteEvents(client, parsed);
    if (commit) await client.query('COMMIT');
    else await client.query('ROLLBACK');
    console.log(JSON.stringify({ mode: commit ? 'committed' : 'dry_run_rolled_back', summary }, null, 2));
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

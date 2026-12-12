import { ingestLrlMembershipSession } from '../src/operations/lrl-membership-ingest.js';
import { readOpeningRosterWorkflowApproval } from '../src/operations/2027-opening-roster-activation.js';
import {
  getMinnesotaHouseSession,
  MINNESOTA_HOUSE_HISTORICAL_SESSIONS,
} from '../src/sources/minnesota/sessions.js';

function argumentValue(args: string[], name: string): string | undefined {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL_UNPOOLED && !process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL is required');
  }

  const args = process.argv.slice(2);
  const requested = argumentValue(args, '--session');
  const sessions = requested
    ? [getMinnesotaHouseSession(requested)]
    : [...MINNESOTA_HOUSE_HISTORICAL_SESSIONS];

  for (const session of sessions) {
    console.log(`[${session.slug}] fetching authoritative membership records from Minnesota LRL`);
    const approval=session.slug==='2027-2028'?readOpeningRosterWorkflowApproval():undefined;
    const result = await ingestLrlMembershipSession(session,new Date(),approval);
    console.log(
      `[${session.slug}] persisted ${result.records} membership records (${result.house} House, ${result.senate} Senate)`,
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});

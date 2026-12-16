import { readMinnesotaHouseCommitteeEvidence } from '../src/evidence/forecast-evidence-access';

const [, , lrlId, bill, amendment, meetingOn, ...extra] = process.argv;
if (!lrlId || !bill || !amendment || !meetingOn || extra.length) {
  console.error('Usage: npm run -s data:evidence:mn-house-committee -- <LRL ID> <HF bill> <exact amendment> <YYYY-MM-DD>');
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(readMinnesotaHouseCommitteeEvidence({lrlId,bill,amendment,meetingOn}), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}

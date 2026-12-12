// Offline only: input is an approved pre-vote export of one sealed Quick
// revision, its exact membership IDs, and manifest digest. Never connects to a DB.
import { readFileSync, writeFileSync } from 'node:fs';
import { capturePartyOnlyComparator } from '../src/evaluation/party-only-prospective';
const [inputPath,outputPath]=process.argv.slice(2);
if(!inputPath||!outputPath)throw Error('Usage: node --import tsx scripts/capture-party-only-prospective-offline.ts input.json output.json');
const {revisionId,manifestJson,manifestSha256,membershipIds}=JSON.parse(readFileSync(inputPath,'utf8'));
const receipt=capturePartyOnlyComparator({revisionId,manifestJson,manifestSha256,membershipIds,capturedAt:new Date().toISOString()});
writeFileSync(outputPath,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
console.log(JSON.stringify({schemaVersion:receipt.schemaVersion,revisionId:receipt.revisionId,members:receipt.members.length,sha256:receipt.sha256}));

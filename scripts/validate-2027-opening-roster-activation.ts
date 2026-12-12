import { execFileSync } from 'node:child_process';
import { readOpeningRosterWorkflowApproval,verifyOpeningRosterMain } from '../src/operations/2027-opening-roster-activation.js';

async function main(){
  const approval=readOpeningRosterWorkflowApproval();
  const checkout=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',timeout:5000}).trim();
  await verifyOpeningRosterMain(process.env.VOTEPREDICT_OPENING_MAIN_SHA??'',checkout,process.env.GITHUB_TOKEN);
  console.log(JSON.stringify({openingRosterLedgerSha256:approval.expectedSha256,independentReview:approval.reviewReference,
    exactGreenCurrentMain:checkout,productionContact:false}));
}
main().catch(error=>{
  console.error(error instanceof Error?error.message:'Opening roster preflight failed closed');
  process.exitCode=1;
});

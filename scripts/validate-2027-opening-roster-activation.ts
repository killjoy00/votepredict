import { readOpeningRosterWorkflowApproval } from '../src/operations/2027-opening-roster-activation.js';
const approval=readOpeningRosterWorkflowApproval();
console.log(JSON.stringify({openingRosterLedgerSha256:approval.expectedSha256,independentReview:approval.reviewReference,productionContact:false}));

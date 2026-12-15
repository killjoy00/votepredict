import {HOUSE_SESSION_INDEX_SCOPE,probeHouseSessionIndex} from '../src/operations/2027-preseason-house-session-index.js';
import {PRESEASON_LIMITS} from '../src/operations/2027-preseason-evidence-archive.js';
async function main(){
 if(process.argv.length!==2||process.env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_HEAD_REF!=='evidence/1697-incoming-government-votes'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.NEON_API_KEY)throw Error('Keyless historical index probe gate');
 const budget={started:Date.now()-(PRESEASON_LIMITS.runMs-180000),bytes:0,requests:0};
 let successful=0;
 for(const scope of HOUSE_SESSION_INDEX_SCOPE){
  try{const result=await probeHouseSessionIndex(scope.key,budget);console.log('GOVERNMENT_HOUSE_INDEX '+JSON.stringify({...result,state:'index_fingerprinted'}));successful++;}
  catch(e){const m=e instanceof Error?e.message:'';console.log('GOVERNMENT_HOUSE_INDEX '+JSON.stringify({...scope,state:/^INDEX_[A-Z0-9_]+$/.test(m)?m:/timeout|aborted/i.test(m)?'TIMEOUT':'SOURCE_UNAVAILABLE_OR_UNVERIFIED',rawBodyRetained:false,namedChoicesVerified:false}));}
 }
 console.log('GOVERNMENT_HOUSE_INDEX_SUMMARY '+JSON.stringify({attempted:budget.requests,bytes:budget.bytes,successful,targets:HOUSE_SESSION_INDEX_SCOPE.length,rawBodiesRetained:0,newVotesInserted:0}));
}
main().catch(()=>{console.error('Keyless historical index probe failed closed');process.exitCode=1;});

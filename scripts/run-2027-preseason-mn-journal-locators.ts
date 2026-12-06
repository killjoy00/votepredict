import {readFileSync} from 'node:fs';
import {journalTargets,fetchJournal,crossmatchJournalPassages,type LocatorHold} from '../src/operations/2027-preseason-mn-journal-locators';
async function main(){
 if(process.argv.length!==2||process.env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_HEAD_REF!=='evidence/1697-michigan-floor-extraction'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.NEON_API_KEY||!(/^\d+$/.test(process.env.GITHUB_RUN_ID??'')))throw Error('KEYLESS_GATE');
 const data=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-state-vote-exception-discovery-20261205.json','utf8')) as {ownerIssue:number;shards:Array<{records:Array<{locatorHolds?:LocatorHold[]}>}>};
 const holds=data.shards.flatMap(s=>s.records.flatMap(r=>r.locatorHolds??[]));
 if(data.ownerIssue!==1697||holds.length!==88||new Set(holds.map(h=>h.eventKey)).size!==88||new Set(holds.map(h=>h.date)).size!==8||holds.some(h=>!journalTargets.some(t=>t.date===h.date)))throw Error('JOURNAL_HOLD_SCOPE');
 const budget={started:Date.now(),bytes:0,requests:0};let parsed=0,matches=0;
 // Do not repeat the three HTML downloads already held at the existing byte cap.
 const oversized=new Set(['2018-05-15','2018-05-19','2018-05-20']);
 for(const target of journalTargets){
  const held=holds.filter(h=>h.date===target.date);
  if(oversized.has(target.date)){console.log('MN_JOURNAL_HOLD '+JSON.stringify({target,holds:held.length,state:'PRIOR_JOURNAL_SIZE_HOLD',remaining:held.map(h=>h.eventKey),rawBodyRetained:false,newVotesInserted:0}));continue;}
  try{const captured=await fetchJournal(target,budget),r=crossmatchJournalPassages(captured.html,target,held);parsed++;matches+=r.matches.length;console.log('MN_JOURNAL_RESULT '+JSON.stringify({target,bodySha256:captured.bodySha256,bodyBytes:captured.bodyBytes,holds:held.length,...r}));}
  catch(e){const m=e instanceof Error?e.message:'';console.log('MN_JOURNAL_HOLD '+JSON.stringify({target,holds:held.length,state:/^JOURNAL_[A-Z_]+$/.test(m)?m:'SOURCE_UNAVAILABLE',remaining:held.map(h=>h.eventKey),rawBodyRetained:false,newVotesInserted:0}));}
 }
 console.log('MN_JOURNAL_SUMMARY '+JSON.stringify({targets:8,attempted:budget.requests,bytes:budget.bytes,parsed,holds:88,matches,remaining:88-matches,rawBodiesRetained:0,newVotesInserted:0}));
}
main().catch(()=>{console.error('Keyless journal crossmatch failed closed');process.exitCode=1});

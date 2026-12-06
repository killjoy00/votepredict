import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {journalTargets,fetchJournal,fetchJournalPdf,journalPdfAlternate,crossmatchJournalPassages,crossmatchJournalPdfPassages,type LocatorHold} from '../src/operations/2027-preseason-mn-journal-locators';
async function main(){
 if(process.argv.length!==2||process.env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_HEAD_REF!=='evidence/1697-michigan-floor-extraction'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.NEON_API_KEY||!(/^\d+$/.test(process.env.GITHUB_RUN_ID??'')))throw Error('KEYLESS_GATE');
 const data=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-state-vote-exception-discovery-20261205.json','utf8')) as {ownerIssue:number;shards:Array<{records:Array<{locatorHolds?:LocatorHold[]}>}>};
 const holds=data.shards.flatMap(s=>s.records.flatMap(r=>r.locatorHolds??[]));
 if(data.ownerIssue!==1697||holds.length!==88||new Set(holds.map(h=>h.eventKey)).size!==88||new Set(holds.map(h=>h.date)).size!==8||holds.some(h=>!journalTargets.some(t=>t.date===h.date)))throw Error('JOURNAL_HOLD_SCOPE');
 const prior=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-munson-journal-locator-recovery-20261205.json','utf8')) as {ownerIssue:number;records:Array<{target:{date:string};bodySha256:string;bodyBytes:number;matches:Array<{eventKey:string}>}>};
 const done=prior.records.flatMap(r=>r.matches.map(m=>m.eventKey));
 if(prior.ownerIssue!==1697||done.length!==24||new Set(done).size!==24||done.some(k=>!holds.some(h=>h.eventKey===k)))throw Error('JOURNAL_PRIOR_SCOPE');
 const pending=holds.filter(h=>!done.includes(h.eventKey));
 const budget={started:Date.now(),bytes:0,requests:0};let parsed=0,matches=0;
 for(const target of journalTargets){
  const held=pending.filter(h=>h.date===target.date);
  let temp:string|undefined;
  try{
   let result:ReturnType<typeof crossmatchJournalPassages>,captured:{sourceUrl:string;bodySha256:string;bodyBytes:number},format:'html'|'pdf'='html';
   if(journalPdfAlternate(target)){
    format='pdf';const pdf=await fetchJournalPdf(target,budget);
    temp=mkdtempSync(join(tmpdir(),'mn-journal-'));const path=join(temp,'journal.pdf');writeFileSync(path,pdf.raw,{mode:0o600});
    const layout=execFileSync('pdftotext',['-layout',path,'-'],{encoding:'utf8',timeout:10000,maxBuffer:4000000,stdio:['ignore','pipe','ignore']});
    result=crossmatchJournalPdfPassages(layout,target,held);captured=pdf;
   }else{
    const html=await fetchJournal(target,budget),pin=prior.records.find(r=>r.target.date===target.date);
    if(!pin||pin.bodySha256!==html.bodySha256||pin.bodyBytes!==html.bodyBytes)throw Error('JOURNAL_CHANGED_BODY');
    result=crossmatchJournalPassages(html.html,target,held);captured=html;
   }
   parsed++;matches+=result.matches.length;
   console.log('MN_JOURNAL_RESULT '+JSON.stringify({target,format,sourceUrl:captured.sourceUrl,bodySha256:captured.bodySha256,bodyBytes:captured.bodyBytes,holds:held.length,...result}));
  }catch(e){const m=e instanceof Error?e.message:'';console.log('MN_JOURNAL_HOLD '+JSON.stringify({target,sourceUrl:journalPdfAlternate(target)??target.url,holds:held.length,state:/^JOURNAL_[A-Z_]+$/.test(m)?m:'SOURCE_UNAVAILABLE',remaining:held.map(h=>h.eventKey),rawBodyRetained:false,newVotesInserted:0}));}
  finally{if(temp)rmSync(temp,{recursive:true,force:true});}
 }
 console.log('MN_JOURNAL_SUMMARY '+JSON.stringify({targets:8,attempted:budget.requests,bytes:budget.bytes,parsed,priorMatches:done.length,holds:pending.length,matches,remaining:pending.length-matches,rawBodiesRetained:0,newVotesInserted:0}));
}
main().catch(()=>{console.error('Keyless journal crossmatch failed closed');process.exitCode=1});

import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {PRESEASON_LIMITS} from '../src/operations/2027-preseason-evidence-archive.js';
import {buildGovernmentPdfTargets,selectGovernmentPdfTargets,assertGovernmentPdfCapture,fetchGovernmentPdf} from '../src/operations/2027-preseason-government-pdfs.js';
import {parseMichiganFloorRolls,correctMichiganPrintedFirstPage,type MichiganJournalScope} from '../src/operations/2027-preseason-michigan-floor-rolls.js';
type Indexed=MichiganJournalScope&{candidateUrl:string;urlStatus:string;keylessSha256?:string;keylessBytes?:number};
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
async function main(){
 if(process.argv.length!==2||process.env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_HEAD_REF!=='evidence/1697-michigan-floor-extraction'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.NEON_API_KEY||!(/^\d+$/.test(process.env.GITHUB_RUN_ID??'')))throw Error('KEYLESS_GATE');
 const roster=read('2027-preseason-roster-20261126.json'),pilot=JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json'));
 const approved=selectGovernmentPdfTargets(buildGovernmentPdfTargets(roster,pilot,JSON.parse(read('2027-incoming-government-pdf-leads-20261202.json'))),JSON.parse(read('2027-incoming-government-pdf-probe-20261202.json')));
 const index=JSON.parse(read('2027-incoming-michigan-house-journal-index-20261202.json')) as {ownerIssue:number;lrlId:string;journals:Indexed[]};
 const targets=approved.filter(t=>t.lrlId==='15701');
 if(index.ownerIssue!==1697||index.lrlId!=='15701'||index.journals.length!==188||targets.length!==9)throw Error('PINNED_SCOPE');
 const budget={started:Date.now()-(PRESEASON_LIMITS.runMs-180000),bytes:0,requests:0};let parsed=0,markers=0,candidates=0,held=0,unlisted=0;
 for(const target of targets){
  let dir:string|undefined;
  try{
   const rows=index.journals.filter(j=>j.candidateUrl===target.url&&j.urlStatus==='keyless_pdf_fingerprint_confirmed'&&j.keylessSha256===target.expectedBodySha256&&j.keylessBytes===target.expectedBodyBytes);
   if(rows.length!==1)throw Error('INDEX_PIN_MISMATCH');
   const j=rows[0],scope={year:j.year,number:j.number,date:j.date,printedFirstPage:j.printedFirstPage};
   const captured=await fetchGovernmentPdf(target,budget,process.env.GITHUB_RUN_ID+':1',approved);
   assertGovernmentPdfCapture(target,captured.receipt);
   dir=mkdtempSync(join(tmpdir(),'votepredict-michigan-floor-'));
   const file=join(dir,'original.pdf');writeFileSync(file,captured.raw,{mode:0o600});
   const layout=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8',timeout:10000,maxBuffer:4000000,stdio:['ignore','pipe','ignore']});
   const corrected=correctMichiganPrintedFirstPage(scope,target.url,captured.receipt.bodySha256,captured.receipt.bodyBytes);
   const result=parseMichiganFloorRolls(layout,corrected);
   parsed++;markers+=result.rollMarkers;candidates+=result.namedChoiceCandidates;held+=result.holds.length;unlisted+=result.noNamedChoice;
   // Only numeric locators, candidate choice/tallies, exact body/context
   // hashes and narrow bill hints. No source text, third-party names or PDF.
   console.log('MICHIGAN_FLOOR_PROBE '+JSON.stringify({sourceUrl:target.url,bodySha256:captured.receipt.bodySha256,bodyBytes:captured.receipt.bodyBytes,...result}));
  }catch(e){const msg=e instanceof Error?e.message:'';console.log('MICHIGAN_FLOOR_HOLD '+JSON.stringify({sourceUrl:target.url,state:/^(?:INDEX|JOURNAL|GOVERNMENT_PDF)_[A-Z0-9_]+$/.test(msg)?msg:'SOURCE_OR_LAYOUT_UNAVAILABLE',rawBodyRetained:false,admittedChoices:0}));}
  finally{if(dir)rmSync(dir,{recursive:true,force:true});}
 }
 console.log('MICHIGAN_FLOOR_SUMMARY '+JSON.stringify({targets:targets.length,attempted:budget.requests,bytes:budget.bytes,parsed,markers,candidates,held,unlisted,sourceHolds:targets.length-parsed,rawBodiesRetained:0,newVotesInserted:0}));
}
main().catch(()=>{console.error('Keyless historical Michigan floor extraction failed closed');process.exitCode=1;});

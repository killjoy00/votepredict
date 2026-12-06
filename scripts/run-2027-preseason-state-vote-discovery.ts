import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {PRESEASON_LIMITS} from '../src/operations/2027-preseason-evidence-archive.js';
import {buildStateDiscoveryShards,fetchStateDiscoveryBody,reviewMinnesotaDetail,type StateDiscoveryTarget} from '../src/operations/2027-preseason-state-vote-discovery.js';
import {parseMichiganFloorRolls,correctMichiganPrintedFirstPage} from '../src/operations/2027-preseason-michigan-floor-rolls.js';
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
async function main(){
 if(process.argv.length!==3||process.env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||process.env.GITHUB_EVENT_NAME!=='pull_request'||
    process.env.GITHUB_HEAD_REF!=='evidence/1697-michigan-floor-extraction'||process.env.GITHUB_RUN_ATTEMPT!=='1'||
    process.env.NEON_API_KEY||!(/^\d+$/.test(process.env.GITHUB_RUN_ID??'')))throw Error('KEYLESS_GATE');
 const shards=buildStateDiscoveryShards(read('2027-incoming-michigan-house-journal-index-20261202.json'),read('2027-incoming-house-session-inventory-20261203.json'));
 // Retry only the 66 explicitly held Minnesota sources and the three
 // Michigan journals with independently verified page-header differences.
 const all=shards.flatMap(s=>s.targets);
 const heldFiles=['01-07','08-14','15-21','22-29'];
 const held=heldFiles.flatMap(n=>(JSON.parse(read('2027-minnesota-state-discovery-'+n+'-20261205.json')) as {shards:Array<{holds:Array<{target:StateDiscoveryTarget;state:string}>}>}).shards.flatMap(s=>s.holds));
 if(held.length!==66||new Set(held.map(x=>x.target.sourceUrl)).size!==66||held.some(h=>h.state!=='DISCOVERY_MN_EVENT_SCOPE'||h.target.kind!=='mn'||!all.some(t=>JSON.stringify(t)===JSON.stringify(h.target))))throw Error('EXCEPTION_SCOPE');
 const corrected=all.filter(t=>t.kind==='mi'&&['2011-05-12','2011-05-31','2012-09-19'].includes(t.date));
 if(corrected.length!==3)throw Error('EXCEPTION_MI_SCOPE');
 const exceptions=[{id:'exception-mi',targets:corrected},...Array.from({length:Math.ceil(held.length/PRESEASON_LIMITS.sources)},(_,i)=>({id:'exception-mn-'+(i+1),targets:held.slice(i*PRESEASON_LIMITS.sources,(i+1)*PRESEASON_LIMITS.sources).map(h=>h.target)}))];
 const shard=[...shards,...exceptions].find(s=>s.id===process.argv[2]);
 if(!shard||!shard.targets.length||shard.targets.length>PRESEASON_LIMITS.sources)throw Error('DISCOVERY_SHARD');
 // This is a read-only, keyless source-discovery tranche, never a protected
 // archive transaction. Each shard retains the established source/byte/time
 // limits and only handles its disjoint portion of the finite indexed scope.
 const budget={started:Date.now()-(PRESEASON_LIMITS.runMs-180000),bytes:0,requests:0};
 let parsed=0,candidates=0,rollHolds=0,sourceHolds=0,markers=0;
 for(const target of shard.targets){
  let dir:string|undefined;
  try{
   const captured=await fetchStateDiscoveryBody(target,budget,shard.targets);
   let review;
   if(target.kind==='mi'){
    dir=mkdtempSync(join(tmpdir(),'votepredict-state-discovery-'));
    const file=join(dir,'journal.pdf');writeFileSync(file,captured.body,{mode:0o600});
    const layout=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8',timeout:10000,maxBuffer:4000000,stdio:['ignore','pipe','ignore']});
    const scope={year:target.year,number:target.number,date:target.date,printedFirstPage:target.printedFirstPage};
    if(shard.id==='exception-mi'){
     const pins:Record<string,[string,number]>={'2011-05-12':['94411e2622b7b79b1ec979910198f3079fc1ab037582a3cc0695d92dbb78bae6',150322],'2011-05-31':['ea40890fd1443d7348f83c87ff0b886fda3efa79ed5c37fde9b04ec1fb08d6e6',46051],'2012-09-19':['1ec1f4fe4e53ca3371571b819bed8513265d11b22613f372a632558d9c806459',142723]};
     const pin=pins[target.date];if(!pin||pin[0]!==captured.bodySha256||pin[1]!==captured.bodyBytes)throw Error('DISCOVERY_MI_PIN');
    }
    review=parseMichiganFloorRolls(layout,correctMichiganPrintedFirstPage(scope,target.sourceUrl,captured.bodySha256,captured.bodyBytes));
    rollHolds+=review.holds.length;markers+=review.rollMarkers;
   }else{
    review=reviewMinnesotaDetail(target,captured.body);
    markers+=review.parsedEvents;
   }
   parsed++;candidates+=review.namedChoiceCandidates;
   // Public numeric locators, digest, exact named choice, counts, bounded
   // identifiers and reasons only. No raw PDF, HTML, full names, or text.
   console.log('STATE_VOTE_DISCOVERY '+JSON.stringify({shard:shard.id,target,bodySha256:captured.bodySha256,bodyBytes:captured.bodyBytes,...review}));
  }catch(e){sourceHolds++;const m=e instanceof Error?e.message:'';console.log('STATE_VOTE_HOLD '+JSON.stringify({shard:shard.id,target,state:/^(?:JOURNAL|DISCOVERY)_[A-Z_]+$/.test(m)?m:'SOURCE_OR_PARSE_UNAVAILABLE',rawBodyRetained:false,admittedChoices:0}));}
  finally{if(dir)rmSync(dir,{recursive:true,force:true});}
 }
 console.log('STATE_VOTE_SUMMARY '+JSON.stringify({shard:shard.id,targets:shard.targets.length,attempted:budget.requests,bytes:budget.bytes,parsed,candidates,markers,rollHolds,sourceHolds,rawBodiesRetained:0,newVotesInserted:0}));
}
main().catch(()=>{console.error('Keyless state legislative discovery failed closed');process.exitCode=1;});

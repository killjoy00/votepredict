// #1697. Re-extract the same 201 successfully parsed official journals using
// the independent tally-first reader. Compare exact source pins, not merely
// matching tallies. Non-serving audit only, no canonical mutation.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls,matchRecovery} from './probe-2027-minnesota-journal-recovery.mjs';
const dir='docs/evaluation/source-proof/',read=n=>JSON.parse(readFileSync(dir+n,'utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex'),key=x=>x.lrlId+':'+x.eventKey;
function check(v,c){if(!v)throw Error(c)}
const fields=['bill','choice','yeas','nays','firstPrintedPage','lastPrintedPage','question','outcome','namedListSha256','journalContextSha256'];
export function classify(before,after){
 if(after.status!=='RECOVERY_MACHINE_MATCH'){
  return {status:before.status==='strict_machine_question_outcome_candidate'?'PRIOR_MATCH_NOT_CORROBORATED':after.status,priorStatus:before.status,reason:after.status,candidateCount:after.candidateCount};
 }
 if(before.status!=='strict_machine_question_outcome_candidate')return {status:'ADDITIONAL_MACHINE_CANDIDATE',priorStatus:before.status,...{evidence:after}};
 const differences=fields.filter(k=>before[k]!==after[k]);
 if(differences.length)return {status:'PARSER_DISAGREEMENT',priorStatus:before.status,differences,evidence:after};
 return {status:'TWO_PARSER_EXACT_AGREEMENT',priorStatus:before.status,sourcePinVerified:true,comparedFields:fields,question:after.question,outcome:after.outcome,firstPrintedPage:after.firstPrintedPage,lastPrintedPage:after.lastPrintedPage,namedListSha256:after.namedListSha256,journalContextSha256:after.journalContextSha256};
}
export function corroborationQueue(){
 const index=read('2027-minnesota-routed-journal-crossmatch-index-20261206.json');
 const shards=index.files.flatMap(f=>JSON.parse(readFileSync(f.path,'utf8')).shards),routes=new Map(buildQueue().targets.map(j=>[j.htmlUrl,j]));
 const all=shards.flatMap(s=>s.sources.map(src=>{
  const j=routes.get(src.sourceUrl),rows=s.rows.filter(x=>x.journalSourceUrl===src.sourceUrl);
  check(j&&j.targets.length===rows.length&&rows.every(x=>j.targets.some(t=>key(t)===key(x)))&&rows.every(x=>x.journalBodySha256===src.bodySha256&&x.journalBodyBytes===src.bodyBytes),'FROZEN_SOURCE_SCOPE');
  return {...j,pin:src,priorRows:rows};
 })).sort((a,b)=>a.htmlUrl.localeCompare(b.htmlUrl));
 check(all.length===201&&new Set(all.map(j=>j.htmlUrl)).size===201&&all.reduce((n,j)=>n+j.targets.length,0)===1775&&all.flatMap(j=>j.priorRows).filter(x=>x.status==='strict_machine_question_outcome_candidate').length===1398,'FROZEN_QUEUE_SCOPE');
 return all;
}
async function main(){
 check(process.argv.length===3&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const shard=Number(process.argv[2]),queue=corroborationQueue();check(Number.isInteger(shard)&&shard>=0&&shard<=8,'SHARD_SCOPE');
 const jobs=queue.slice(shard*24,(shard+1)*24);check(jobs.length>0&&jobs.length<=24,'SHARD_BUDGET');
 const budget={bytes:0},start=Date.now(),counts={};let processed=0,held=0;
 for(const j of jobs){
  try{
   check(Date.now()-start<180000&&budget.bytes<33554432,'BUDGET');
   const {raw,html}=await capture(j.htmlUrl,budget),digest=sha(raw);
   check(digest===j.pin.bodySha256&&raw.length===j.pin.bodyBytes,'SOURCE_PIN_DRIFT');
   const parsed=htmlSegments(html,j.date,j.day);check(parsed.issues.length===0&&parsed.duplicatedPages.length===0,'NEW_HEADER_ISSUE');
   const {rolls,stages}=extractRolls(parsed),now=matchRecovery(rolls,j.targets);
   const before=new Map(j.priorRows.map(x=>[key(x),x]));
   const rows=now.map(x=>({lrlId:x.lrlId,eventKey:x.eventKey,bill:x.bill,choice:x.choice,yeas:x.yeas,nays:x.nays,detailDate:x.detailDate,detailPage:x.detailPage,detailSourceUrl:x.detailSourceUrl,detailBodySha256:x.detailBodySha256,journalSourceUrl:j.htmlUrl,journalBodySha256:digest,journalBodyBytes:raw.length,legislativeDate:j.date,...classify(before.get(key(x)),x),originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,independentHumanReview:false}));
   // Journal rolls with explicit bill/context and a named in-term target are
   // discovery leads only if no existing tuple could correspond to the roll.
   const limits={'15393':['2013-01-08','2014-12-31'],'15524':['2019-01-08','2020-12-31'],'15496':['2018-02-20','2022-12-31']};
   const leads=rolls.flatMap(r=>Object.entries(r.choices).filter(([id,choice])=>choice&&r.bill&&j.date>=limits[id][0]&&j.date<=limits[id][1]&&!j.targets.some(t=>t.lrlId===id&&t.bill===r.bill&&t.yeas===r.yeas&&t.nays===r.nays&&t.choice===choice)).map(([lrlId,choice])=>({lrlId,choice,bill:r.bill,yeas:r.yeas,nays:r.nays,question:r.question,outcome:r.outcome,firstPrintedPage:r.firstPrintedPage,lastPrintedPage:r.lastPrintedPage,rollId:r.rollId,bodySha256:digest,bodyBytes:raw.length,journalContextSha256:r.journalContextSha256,journalSourceUrl:j.htmlUrl,legislativeDate:j.date,status:'POSSIBLE_UNINDEXED_JOURNAL_CHOICE_REQUIRES_DEDUP',servingEligible:false,canonicalWriteAllowed:false,modelWeight:0})));
   processed++;
   console.log('MNCORROBORATE_SOURCE '+JSON.stringify({sourceUrl:j.htmlUrl,bodySha256:digest,bodyBytes:raw.length,legislativeDate:j.date,day:j.day,targetCount:rows.length,stages,leadCount:leads.length}));
   for(const row of rows){counts[row.status]=(counts[row.status]??0)+1;console.log('MNCORROBORATE_ROW '+JSON.stringify(row))}
   for(const l of leads)console.log('MNCORROBORATE_LEAD '+JSON.stringify(l));
  }catch(e){held++;counts.SOURCE_HELD=(counts.SOURCE_HELD??0)+j.targets.length;console.log('MNCORROBORATE_HOLD '+JSON.stringify({sourceUrl:j.htmlUrl,state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',targets:j.priorRows.map(t=>({key:key(t),priorStatus:t.status})),expectedBodySha256:j.pin.bodySha256,expectedBodyBytes:j.pin.bodyBytes}))}
 }
 const targetCount=jobs.reduce((n,j)=>n+j.targets.length,0);
 check(processed+held===jobs.length&&Object.values(counts).reduce((n,v)=>n+v,0)===targetCount,'ACCOUNTING');
 console.log('MNCORROBORATE_SUMMARY '+JSON.stringify({shard,sources:jobs.length,processed,held,targetCount,counts,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Corroboration failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

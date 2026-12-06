// Keyless exact-byte semantic replay, #1697. Never archive or admit votes.
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { parseMichiganFloorRolls, correctMichiganPrintedFirstPage } from '../src/operations/2027-preseason-michigan-floor-rolls.ts';
const root='docs/evaluation/source-proof/';
const load=n=>JSON.parse(readFileSync(root+n,'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const fold=s=>s.normalize('NFKC').replace(/[‘’]/g,"'").replace(/[‐-–]/g,'-').replace(/\s+/g,' ').trim();
const marker=/^Roll Call No\.\s*(\d{1,4})(?:\s|$)/i, chair=/^In The Chair\s*:/i;
function question(context, hint, truncated){
 if(truncated||!hint)return null;
 const heading=/^(House|Senate) Bill No\.\s*(\d{1,5}), entitled$/i;
 let last=-1;
 for(let i=0;i<context.length;i++)if(heading.test(context[i]))last=i;
 if(last<0)return null;
 const h=heading.exec(context[last]), bill=(h[1].toLowerCase()==='house'?'HB':'SB')+h[2];
 if(bill!==hint)return null;
 const tail=context.slice(last+1).join(' ');
 const statute=/^A bill to amend (\d{4}) (?:\(Ex Sess\) )?PA (\d+), entitled/i.exec(tail);
 const topic=statute?'Amend '+statute[1]+' PA '+statute[2]:bill+' (bill-specific topic requires separate review)';
 // Explicit adjacent disposition, not a tally-derived outcome. Only recognize
 // ordinary final passage or concurrence; other questions remain held.
 const pass=/ Was read a third time and (passed|not passed), a majority of the members serving (voting|not voting) therefor, by yeas and nays, as follows:$/i.exec(' '+tail);
 if(pass && (pass[1].toLowerCase()==='passed')===(pass[2].toLowerCase()==='voting'))
  return {bill,question:'Third reading and passage',outcome:pass[1].toLowerCase()==='passed'?'Passed':'Failed',actionKind:'passage',topic};
 const con=/The question being on concurring in the substitute \((S-\d+)\) made to the bill by the Senate, The substitute \((S-\d+)\) was (concurred in|not concurred in), a majority of the members serving (voting|not voting) therefor, by yeas and nays, as follows:$/i.exec(tail);
 if(con&&con[1]===con[2]&&(con[3].toLowerCase()==='concurred in')===(con[4].toLowerCase()==='voting'))return {bill,question:'Concur in Senate substitute '+con[1],outcome:con[3].toLowerCase()==='concurred in'?'Concurred':'Not concurred',actionKind:'concurrence',topic};
 const amendment=/The question being on concurring in the amendment(s?) made to the bill by the Senate, The amendment(s?) (?:was|were) (concurred in|not concurred in), a majority of the members serving (voting|not voting) therefor, by yeas and nays, as follows:$/i.exec(tail);
 if(amendment&&amendment[1]===amendment[2]&&(amendment[3].toLowerCase()==='concurred in')===(amendment[4].toLowerCase()==='voting'))return {bill,question:'Concur in Senate amendment'+amendment[1],outcome:amendment[3].toLowerCase()==='concurred in'?'Concurred':'Not concurred',actionKind:'concurrence',topic};
 return null;
}
function contexts(layout,scope){
 const pages=layout.replace(/\r\n/g,'\n').split('\f');while(pages.length&&!pages.at(-1).trim())pages.pop();
 const dateLabel=new Intl.DateTimeFormat('en-US',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'}).format(new Date(scope.date));
 const flat=pages.flatMap((p,i)=>p.split('\n').map(text=>{const t=fold(text),printed=scope.printedFirstPage+i;return {text,pageHeader:t.includes('JOURNAL OF THE HOUSE')&&t.includes(dateLabel)&&new RegExp('\\bNo\\.?\\s*'+scope.number+'\\b').test(t)&&(t.startsWith(String(printed)+' ')||t.endsWith(' '+printed))};}));
 const out=new Map();
 for(let i=0;i<flat.length;i++){const m=marker.exec(flat[i].text.trim());if(!m)continue;let from=i-1;while(from>=0&&!chair.test(flat[from].text.trim())&&!marker.test(flat[from].text.trim()))from--;const start=Math.max(from+1,i-250);const lines=flat.slice(start,i).filter(l=>!l.pageHeader).map(l=>fold(l.text)).filter(Boolean);out.set(Number(m[1]),{lines,truncated:start!==from+1,digest:hash(lines.join('\n'))});}
 return out;
}
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
function selfTest(){
 const h='House Bill No. 42, entitled', title='A bill to amend 1949 PA 300, entitled "Michigan vehicle code," by amending section 12.';
 const p='Was read a third time and passed, a majority of the members serving voting therefor, by yeas and nays, as follows:';
 const c='The question being on concurring in the substitute (S-2) made to the bill by the Senate, The substitute (S-2) was concurred in, a majority of the members serving voting therefor, by yeas and nays, as follows:';
 check(question([h,title,p],'HB42',false)?.outcome==='Passed','TEST_PASS');
 check(question([h,title,p.replace('and passed','and not passed').replace('serving voting','serving not voting')],'HB42',false)?.outcome==='Failed','TEST_FAIL');
 check(question([h,title,c],'HB42',false)?.question==='Concur in Senate substitute S-2','TEST_CON');
 for(const [ctx,hint,trunc] of [[[h,title,p],'HB43',false],[[h,title,p],'HB42',true],[[h,title,'The motion prevailed, by yeas and nays, as follows:'],'HB42',false],[[h,title,p,'The question being on adoption of amendment,'],'HB42',false],[[h,title,c.replace('substitute (S-2) was','substitute (S-3) was')],'HB42',false],[[h,title,p.replace('serving voting','serving not voting')],'HB42',false]])check(question(ctx,hint,trunc)===null,'TEST_FAIL_CLOSED');
 console.log('OLSON_TESTS 9 passed');
}
selfTest();
if(process.argv.includes('--test'))process.exit(0);
check(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='olson-source-verification-1697-20261206'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL_UNPOOLED&&!process.env.DATABASE_URL,'KEYLESS_GATE');
const ledger=load('2027-olson-journal-coverage-20261206.json'), disc=load('2027-olson-remaining-journal-discovery-20261205.json'), index=load('2027-incoming-michigan-house-journal-index-20261202.json');
check(ledger.summary.otherNamedCandidatesPendingQuestionReview===1213&&ledger.journals.length===188&&disc.ownerIssue===1697&&index.ownerIssue===1697,'FROZEN_SCOPE');
const queue=ledger.journals.filter(j=>j.unreviewedNamedRolls.length).sort((a,b)=>b.unreviewedNamedRolls.length-a.unreviewedNamedRolls.length||a.date.localeCompare(b.date));
check(queue.length===142,'QUEUE_SIZE');
const shard=Number(process.argv[2]);check([0,1,2,3,4].includes(shard),'SHARD');
const targets=queue.slice(shard*29,(shard+1)*29);check(targets.length>0&&targets.length<=29,'TARGET_COUNT');
const records=disc.shards.flatMap(s=>s.records), started=Date.now();let bytes=0,attempted=0,matched=0,classified=0,sourceHolds=0,held=0;
for(const t of targets){
 let dir;
 try{
  const prior=records.find(j=>j.target.date===t.date), ix=index.journals.find(j=>j.date===t.date);check(prior&&ix&&prior.bodySha256===t.bodySha256&&prior.bodyBytes===t.bodyBytes&&prior.target.sourceUrl===t.sourceUrl,'PIN');
  const exact='https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/'+t.date.slice(0,4)+'-HJ-'+t.date.slice(5)+'-'+String(t.journalNumber).padStart(3,'0')+'.pdf';
  check(t.sourceUrl===exact&&t.bodyBytes<=2*1024*1024&&Date.now()-started<180000&&bytes+t.bodyBytes<=32*1024*1024,'SOURCE_BUDGET');
  attempted++;const response=await fetch(exact,{redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'application/pdf','user-agent':'VotePredict/2.0 bounded public historical state-legislature research'},signal:AbortSignal.timeout(Math.min(12000,180000-(Date.now()-started)))});
  check(response.ok&&response.url===exact&&response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/pdf'&&response.body,'SOURCE_HTTP');
  const reader=response.body.getReader(),parts=[];let size=0;
  try{for(;;){const v=await reader.read();if(v.done)break;size+=v.value.length;bytes+=v.value.length;if(size>t.bodyBytes||bytes>32*1024*1024){await reader.cancel();throw Error('SOURCE_SIZE');}parts.push(v.value)}}finally{reader.releaseLock()}
  const body=Buffer.concat(parts);check(body.length===t.bodyBytes&&hash(body)===t.bodySha256&&body.subarray(0,5).toString()==='%PDF-','SOURCE_HASH');
  dir=mkdtempSync(join(tmpdir(),'olson-replay-'));const file=join(dir,'original.pdf');writeFileSync(file,body,{mode:0o600});const layout=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8',timeout:10000,maxBuffer:4000000});
  const scope=correctMichiganPrintedFirstPage({year:ix.year,number:ix.number,date:ix.date,printedFirstPage:ix.printedFirstPage},t.sourceUrl,t.bodySha256,t.bodyBytes);
  const result=parseMichiganFloorRolls(layout,scope), ctx=contexts(layout,scope),rows=[];
  const compare=['roll','choice','yeas','nays','firstPdfPage','lastPdfPage','firstPrintedPage','lastPrintedPage','questionContextSha256','billHint'];
  for(const roll of t.unreviewedNamedRolls){
   const old=prior.records.find(r=>r.roll===roll), fresh=result.records.find(r=>r.roll===roll), context=ctx.get(roll);
   if(!old||!fresh||!context||!compare.every(k=>old[k]===fresh[k])||context.digest!==old.questionContextSha256){held++;rows.push({roll,state:'PINNED_CHOICE_OR_CONTEXT_MISMATCH'});continue;}
   matched++;const semantic=question(context.lines,old.billHint,context.truncated);
   if(!semantic){held++;rows.push({roll,state:'QUESTION_REVIEW_REQUIRED'});continue;}
   classified++;rows.push({roll,state:'EXPLICIT_QUESTION_CANDIDATE',...semantic,choice:fresh.choice,yeas:fresh.yeas,nays:fresh.nays,firstPdfPage:fresh.firstPdfPage,lastPdfPage:fresh.lastPdfPage,firstPrintedPage:fresh.firstPrintedPage,lastPrintedPage:fresh.lastPrintedPage,questionContextSha256:fresh.questionContextSha256});
  }
  console.log('OLSON_REPLAY '+JSON.stringify({date:t.date,journalNumber:t.journalNumber,sourceUrl:t.sourceUrl,bodySha256:t.bodySha256,bodyBytes:t.bodyBytes,rows,originalRetained:false,servingEligible:false}));
 }catch(e){sourceHolds++;const s=e instanceof Error?e.message:'';console.log('OLSON_HOLD '+JSON.stringify({date:t.date,sourceUrl:t.sourceUrl,state:/^(?:PIN|SOURCE_[A-Z_]+|JOURNAL_[A-Z_]+)$/.test(s)?s:'SOURCE_OR_LAYOUT_UNAVAILABLE',rolls:t.unreviewedNamedRolls}));}
 finally{if(dir)rmSync(dir,{recursive:true,force:true});}
}
console.log('OLSON_SUMMARY '+JSON.stringify({shard,targets:targets.length,attempted,bytes,matched,classified,held,sourceHolds,rawBodiesRetained:0,admittedChoices:0}));

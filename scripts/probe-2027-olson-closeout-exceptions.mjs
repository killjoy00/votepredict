// #1697: bounded public Michigan journal closeout. No archive or serving writes.
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root='docs/evaluation/source-proof/';
const load=n=>JSON.parse(readFileSync(root+n,'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const fold=s=>s.normalize('NFKC').replace(/[‘’]/g,"'").replace(/[‐‑–]/g,'-').replace(/\s+/g,' ').trim();
const fail=(ok,m)=>{if(!ok)throw Error(m)};
const marker=/^Roll Call No\.\s*(\d{1,4})(?:\s|$)/i;
const chair=/^In The Chair\s*:/i;
const att=/^([\p{L}][\p{L}'.-]*(?:,\s*[A-Z]\.)?)\s*[—–-]\s*(?:present|excused|absent|e\/d\/s)$/iu;
const billHead=/^(House|Senate) (Bill|Resolution|Concurrent Resolution|Joint Resolution)(?: No\.)?\s*(\d{1,5}|[A-Z]{1,2})(?:[.,:;]|\s|$)/i;
const billId=m=>(m[1].toLowerCase()==='house'?'H':'S')+({bill:'B',resolution:'R','concurrent resolution':'CR','joint resolution':'JR'}[m[2].toLowerCase()])+m[3];
const pagesOf=s=>s.replace(/\r\n/g,'\n').split('\f').filter((p,i,arr)=>i<arr.length-1||p.trim());
const rosterFrom=s=>new Set(pagesOf(s)[0].split('\n').flatMap(l=>l.trim().split(/ {2,}|\t+/)).map(fold).map(l=>att.exec(l)?.[1]).filter(Boolean));
const uniqOlson=r=>r.has('Olson')&&[...r].filter(n=>/^Olson(?:,|$)/.test(n)).length===1;
function getNames(line,roster){
 const s=fold(line);
 if(!s)return [];
 // Unique dictionary segmentation; handles merged columns, never guesses unknown names.
 const memo=new Map();
 function split(rest){if(!rest)return [[]];if(memo.has(rest))return memo.get(rest);const ans=[];for(const n of roster){if(rest===n)ans.push([n]);else if(rest.startsWith(n+' '))for(const a of split(rest.slice(n.length+1))){ans.push([n,...a]);if(ans.length>1)break;}if(ans.length>1)break;}memo.set(rest,ans);return ans;}
 const ans=split(s);return ans.length===1?ans[0]:null;
}
function journalLayout(layout,t,ix){
 const pages=pagesOf(layout), dateLabel=new Intl.DateTimeFormat('en-US',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'}).format(new Date(t.date));
 fail(pages.length&&pages.length<=450,'PAGE_COUNT');
 const header=/JOURNAL OF THE HOUSE/i, num=new RegExp('\\bNo\\.?\\s*'+t.journalNumber+'\\b','i');
 const flat=[],printed=[];
 for(let i=0;i<pages.length;i++){
  const lines=pages[i].split('\n');const hs=lines.map(fold).filter(l=>header.test(l)&&num.test(l)&&l.includes(dateLabel));
  const vals=hs.map(l=>/^\s*(\d{1,5})\s+JOURNAL OF THE HOUSE/i.exec(l)?.[1]??/JOURNAL OF THE HOUSE\s+(\d{1,5})$/i.exec(l)?.[1]).filter(Boolean).map(Number);
  printed.push(vals.length===1?vals[0]:null);
  lines.forEach((raw,line)=>{const text=fold(raw);flat.push({raw,text,p:i+1,line:line+1,header:header.test(text)&&num.test(text)&&text.includes(dateLabel)});});
 }
 const first=pages[0], identity=new RegExp('^\\s*No\\.\\s*'+t.journalNumber+'\\s*$','m').test(first)&&first.includes(dateLabel)&&first.includes('REGULAR SESSION OF '+t.year);
 // Cover or two independently numbered headers; do not infer identity from URL.
 const special=t.date==='2011-12-31'&&first.includes(dateLabel)&&new RegExp('No\\.?\\s*'+t.journalNumber+'\\b','i').test(first)&&/House of Representatives|Journal of the House/i.test(first);fail(identity||special||printed.filter(x=>x!==null).length>=2,'JOURNAL_IDENTITY');
 if(printed[0]===null&&identity&&printed[1]!==null)printed[0]=printed[1]-1;
 if(printed[0]===null&&identity&&pages.length===1)printed[0]=ix.printedFirstPage;
 const lines=flat.filter(l=>l.text&&!l.header);
 return {lines,printed,identity,first};
}
function classify(ctx,lastBill){
 const heading=ctx.map((l,i)=>({m:billHead.exec(l.text),i})).filter(x=>x.m).at(-1);
 const namedRefs=ctx.flatMap((l,i)=>[...l.text.matchAll(/\b(House|Senate) (Bill|Resolution|Concurrent Resolution|Joint Resolution)(?: No\.)?\s*(\d{1,5}|[A-Z]{1,2})(?=[.,:;\s]|$)/g)].map(m=>({m,i,loc:{pdfPage:l.p,line:l.line},text:l.text.slice(0,350)})));
 const bill=heading?billId(heading.m):lastBill;
 const tail=ctx.slice(heading?heading.i+1:0);
 const final=tail.slice(-5).map(x=>x.text).join(' ');
 const anchor=heading?heading.i:-1;
 const title=heading?ctx.slice(anchor+1,anchor+5).map(x=>x.text).join(' ').match(/^A bill to amend (\d{4}) (?:\(Ex Sess\) )?PA (\d+)/i):null;
 const topic=title?'Amend '+title[1]+' PA '+title[2]:bill??null;
 const outcomeLine=tail.at(-1)?.text??'';
 const explicit=tail.slice(-8).map(x=>x.text).join(' ');
 const versionMatches=[...tail.join(' ').matchAll(/\b(?:substitute|substituted)\s*\(([HS]-\d+)\)/gi)].map(m=>m[1]);
 const base={bill,topic,billAnchor:heading?{pdfPage:ctx[anchor].p,line:ctx[anchor].line}:null,versionHint:versionMatches.at(-1)??null,contextSha256:hash(ctx.map(l=>l.text).join('\n')),questionLocator:tail.length?{firstPdfPage:tail[Math.max(0,tail.length-8)].p,lastPdfPage:tail.at(-1).p,firstLine:tail[Math.max(0,tail.length-8)].line,lastLine:tail.at(-1).line}:null};
 // Capture only question/disposition language immediately preceding the marker.
 // No named vote lists or unrelated opening-day roster/address text in logs.
 const safe=tail.slice(-10).filter(x=>/\b(?:question being|was read a third time|bill was (?:then )?(?:passed|not passed)|motion (?:prevailed|did not prevail)|amendment(?:s)? (?:was|were)|substitute \([HS]-\d+\) was|moved (?:that|to)|judgment of the Chair|by yeas and nays|majority of the members|two-thirds of the members|voting therefor|elected|resolution was adopted|reconsider)\b/i.test(x.text)).map(x=>x.text).join(' ').slice(-1200);
 const out={...base,questionExcerpt:safe,classification:null,explicitProposalReferences:namedRefs.slice(-6).map(x=>({bill:billId(x.m),locator:x.loc,text:x.text})),questionTail:tail.slice(-12).map(x=>({pdfPage:x.p,line:x.line,text:x.text})).filter(x=>x.text.length<=350&&!/\b(?:present|excused|absent)\s*[—–-]|\b\d{4,}\s+\w+\s+(?:street|road|avenue|drive|lane)\b/i.test(x.text))};
 if(!/by yeas and nays,? as follows:$/i.test(explicit))return out;
 if(!bill)return out;
 const passage=/(?:Was read a third time and|The bill was (?:then |again )?)\s*(not passed|passed),\s*(?:a majority|two-thirds) of the members serving (not voting|voting) therefor, by yeas and nays,? as follows:$/i.exec(explicit);
 if(passage&&(passage[1].toLowerCase()==='passed')===(passage[2].toLowerCase()==='voting')){
  out.classification={actionKind:'passage',question:'Passage of '+bill,outcome:passage[1].toLowerCase()==='passed'?'Passed':'Failed',dispositionExcerpt:passage[0]};return out;
 }
 const con=/(?:The )?(substitute \((S-\d+)\)|amendment(?:s)?) (?:was|were) (not concurred in|concurred in), (?:a majority|two-thirds) of the members serving (not voting|voting) therefor, by yeas and nays,? as follows:$/i.exec(explicit);
 if(con&&(con[3].toLowerCase()==='concurred in')===(con[4].toLowerCase()==='voting')&&/concurring in|made to the bill by the Senate/i.test(explicit)){
  out.classification={actionKind:'concurrence',question:'Concur in Senate '+con[1]+' to '+bill,outcome:con[3].toLowerCase()==='concurred in'?'Concurred':'Not concurred',dispositionExcerpt:con[0]};return out;
 }
 const motion=/(?:The motion|The question) (prevailed|did not prevail), (?:a majority|two-thirds) of the members (?:serving|present) (?:not )?voting therefor, by yeas and nays,? as follows:$/i.exec(explicit);
 const moved=tail.slice(-14).map(x=>x.text).join(' ').match(/Rep(?:s)?\. [^.;]{1,100}? moved (?:that|to) [^;]{1,280}?(?=\. The (?:motion|question)|\. Rep\.|$)/gi)?.at(-1);
 if(motion&&moved&&/(?:immediate effect|reconsider|discharge|table|postpone|order of|previous question|adjourn|suspend|refer)/i.test(moved)){
  out.classification={actionKind:'procedure',question:moved.replace(/\.$/,'')+' ('+bill+')',outcome:motion[1].toLowerCase()==='prevailed'?'Prevailed':'Did not prevail',dispositionExcerpt:motion[0]};return out;
 }
 const amend=/(?:The )?(amendment(?:s)?|substitute \([HS]-\d+\)) (?:was|were) (not adopted|adopted), (?:a majority|two-thirds) of the members serving (?:not )?voting therefor, by yeas and nays,? as follows:$/i.exec(explicit);
 if(amend&&moved&&/\b(?:amend|substitute)\b/i.test(moved)){
  out.classification={actionKind:'amendment',question:moved.replace(/\.$/,'')+' ('+bill+')',outcome:amend[2].toLowerCase()==='adopted'?'Adopted':'Not adopted',dispositionExcerpt:amend[0]};return out;
 }
 return out;
}
function floor(layout,scope,roster){
 const {lines,printed}=scope;
 const starts=lines.flatMap((l,i)=>{const m=marker.exec(l.text);return m?[{i,roll:Number(m[1])}]:[];});
 let lastBill=null,lastEnd=0;
 const results=[];
 for(let k=0;k<starts.length;k++){
  const {i,roll}=starts[k],stop=starts[k+1]?.i??lines.length,rec={roll,firstPdfPage:lines[i].p};
  const ctx=lines.slice(lastEnd,i),q=classify(ctx,lastBill);if(q.billAnchor)lastBill=q.bill;
  try{
   fail(starts.filter(x=>x.roll===roll).length===1,'DUPLICATE_ROLL');
   const m=/^Roll Call No\.\s*\d{1,4}\s+Yeas\s*[—–-]\s*(\d{1,3})$/i.exec(lines[i].text);
   let at=i+1,y=m?Number(m[1]):null;
   if(y===null){const x=/^Yeas\s*[—–-]\s*(\d{1,3})$/i.exec(lines[at]?.text??'');fail(x,'YEA_HEADER');y=Number(x[1]);at++}
   const yNames=[],nNames=[];let n=null,last=at-1,closed=false;
   for(;at<stop;at++){
    const l=lines[at];const h=/^Nays\s*[—–-]\s*(\d{1,3})$/i.exec(l.text);
    if(h){fail(n===null&&yNames.length===y,'YEA_LIST_COUNT');n=Number(h[1]);last=at;continue}
    if(chair.test(l.text)){fail(n!==null&&nNames.length===n,'NAY_LIST_COUNT');last=at;closed=true;break}
    const names=getNames(l.text,roster);
    if(!names){
     // Special organizational roll: after complete both lists, permit
     // an explicit next item/result, not arbitrary early termination.
     if(n!==null&&nNames.length===n&&yNames.length===y&&(/^(?:The (?:Clerk|Speaker|House|resolution|motion)|House Resolution No\.|Rep(?:s)?\. .* (?:moved|offered)|Senate|______)/i.test(l.text))){closed=true;break}
     rec.nameBoundaryDiagnostic={page:l.p,line:l.line,textSha256:hash(l.text),nameLike:/^[\p{L} .,‘’'\-]+$/u.test(l.text),unmatchedTokens:l.text.split(/ {2,}/).filter(x=>!getNames(x,roster)).map(x=>x.length<=100&&/^[\p{L} .,‘’'\-]+$/u.test(x)?x:null).filter(Boolean).slice(0,4)};throw Error('UNRECOGNIZED_NAME_OR_BOUNDARY');
    }
    const dest=n===null?yNames:nNames;dest.push(...names);fail(dest.length<=(n===null?y:n),'LIST_OVERFLOW');last=at;
   }
   fail(closed&&n!==null&&yNames.length===y&&nNames.length===n&&y+n<=110&&y+n>0,'INCOMPLETE_TALLY');
   fail(new Set([...yNames,...nNames]).size===y+n,'DUPLICATE_NAME');
   const p0=lines[i].p,p1=lines[last].p,printedSlice=printed.slice(p0-1,p1);
   fail(printedSlice.every((x,j)=>Number.isInteger(x)&&x===printedSlice[0]+j),'PAGE_LOCATOR');
   Object.assign(rec,{choice:yNames.includes('Olson')?'yea':nNames.includes('Olson')?'nay':'no_named_choice',yeas:y,nays:n,lastPdfPage:p1,firstPrintedPage:printed[p0-1],lastPrintedPage:printed[p1-1],listProofSha256:hash(JSON.stringify([yNames,nNames])),state:'EXACT_LIST',...q});
   lastEnd=last+1;
  }catch(e){rec.state=e.message;rec.questionEvidence=q;const boundary=lines.findIndex((l,j)=>j>i&&j<stop&&chair.test(l.text));lastEnd=boundary>=0?boundary+1:i+1;}
  results.push(rec);
 }
 return results;
}
function committee(scope){
 const {lines,printed}=scope;const results=[];let blocks=0,unbound=0;
 for(let i=0;i<lines.length;i++){
  const y=/^Yeas:\s*(.*)$/i.exec(lines[i].text);if(!y)continue;
  // Named committee decision labels are distinct from numbered House tallies.
  let nAt=i+1;
  while(nAt<Math.min(i+12,lines.length)&&!/^Nays:/i.test(lines[nAt].text)&&!/^Yeas:|^The Committee on|^COMMITTEE ATTENDANCE REPORT/i.test(lines[nAt].text))nAt++;
  if(!/^Nays:/i.test(lines[nAt]?.text??''))continue;
  blocks++;
  const yText=[y[1],...lines.slice(i+1,nAt).map(x=>x.text)].join(' ');
  let nEnd=nAt+1;
  while(nEnd<Math.min(nAt+8,lines.length)&&/^(?:and\s+|[A-Z][A-Za-z'-]+(?:,\s*|\s+and\s+))/i.test(lines[nEnd].text)&&!/^(?:The|Rep\. .* (?:moved|offered)|House|Senate|COMMITTEE|Meeting|Present|Absent|Excused|Favorable|Unfavorable|To Report)/i.test(lines[nEnd].text))nEnd++;
  const nText=[lines[nAt].text.replace(/^Nays:\s*/i,''),...lines.slice(nAt+1,nEnd).map(x=>x.text)].join(' ');
  const yesOlson=/\bOlson\b/.test(yText),noOlson=/\bOlson\b/.test(nText);if(!yesOlson&&!noOlson)continue;
  const before=lines.slice(Math.max(0,i-60),i);
  let reportAt=-1;for(let j=0;j<before.length;j++)if(/^The Committee on .+?, by Rep\. .+?, (?:Chair|Vice-Chair), reported/i.test(before[j].text))reportAt=j;
  const head=before.slice(reportAt+1).map((x,j)=>({m:billHead.exec(x.text),j})).filter(x=>x.m);
  const report=reportAt>=0?/^The Committee on (.+?), by Rep\. .+?, (?:Chair|Vice-Chair), reported/i.exec(before[reportAt].text):null;
  const tail=before.slice(reportAt+1).map(l=>l.text).join(' ');
  const label=/(Favorable|Unfavorable) Roll Call\s+To Report Out:/i.exec(tail);
  const recommendation=/(Without amendment|With the recommendation|With (?:the )?amendments?|With (?:the )?substitute \([HS]-\d+\))[^.]{0,500}(?:pass|be adopted)\./i.exec(tail);
  const parseNames=s=>{s=fold(s).replace(/^Reps?\.\s*/i,'');if(/^None\.?$/i.test(s))return [];return s.replace(/,\s+and\s+/g,', ').replace(/\s+and\s+/g,', ').split(/,\s*/).map(x=>x.trim().replace(/\.$/,'')).filter(Boolean);};
  const ys=parseNames(yText),ns=parseNames(nText);
  const valid=arr=>arr.length<=40&&arr.every(x=>/^[\p{L}][\p{L}' .-]{0,45}$/u.test(x));
  const reportContext=before.slice(Math.max(0,reportAt)).filter(x=>/^The Committee on|^(?:House|Senate) (?:Bill|Resolution|Concurrent Resolution|Joint Resolution)|^(?:With|Without) |recommendation that|^Favorable Roll Call|^Unfavorable Roll Call|^To Report Out:/i.test(x.text)).map(x=>({pdfPage:x.p,line:x.line,text:x.text.slice(0,500)}));
  const meetingReports=lines.slice(nEnd,Math.min(nEnd+120,lines.length)).filter(x=>/^(?:The following report, submitted by|Meeting held on:)/i.test(x.text)).slice(0,6).map(x=>({pdfPage:x.p,line:x.line,text:x.text}));
  const record={reportContext,meetingReports,pdfPage:lines[i].p,lastPdfPage:lines[nEnd-1].p,line:lines[i].line,printedPage:printed[lines[i].p-1],lastPrintedPage:printed[lines[nEnd-1].p-1],choice:yesOlson===noOlson?null:yesOlson?'yea':'nay',listProofSha256:hash(JSON.stringify([ys,ns])),state:'COMMITTEE_REVIEW_REQUIRED'};
  if(report&&head.length===1&&label&&recommendation&&yesOlson!==noOlson&&valid(ys)&&valid(ns)&&ys.includes('Olson')!==ns.includes('Olson')&&new Set([...ys,...ns]).size===ys.length+ns.length&&ys.length+ns.length>0&&Number.isInteger(record.printedPage)&&Number.isInteger(record.lastPrintedPage)){
   Object.assign(record,{committee:report[1],bill:billId(head[0].m),question:'Report '+billId(head[0].m)+' out: '+recommendation[0],outcome:label[1].toLowerCase()==='favorable'?'Reported favorably':'Reported unfavorably',yeas:ys.length,nays:ns.length,tallyBasis:'counted explicit named list',questionExcerpt:recommendation[0],reportPdfPage:before[reportAt].p,state:'EXPLICIT_COMMITTEE_CANDIDATE'});
  }else{unbound++;record.committeeHint=report?.[1]??null;record.billHint=head.length===1?billId(head[0].m):null;record.yeaCountCandidate=valid(ys)?ys.length:null;record.nayCountCandidate=valid(ns)?ns.length:null;record.labelHint=label?.[1]??null;}
  results.push(record);
 }
 return {namedListBlocks:blocks,olsonBlocks:results.length,unbound,results};
}
function tests(){
 const r=new Set(['Olson','A','B','Schmidt, R.']);fail(JSON.stringify(getNames('A  Olson Schmidt, R.',r))==='["A","Olson","Schmidt, R."]','TEST_NAME');fail(getNames('Olsonson',r)===null,'TEST_UNKNOWN');
 const c=x=>x.map((text,i)=>({text,p:2,line:i+1}));
 const q=classify(c(['House Bill No. 1, entitled','A bill to amend 1972 PA 382, entitled','Was read a third time and passed, a majority of the members serving voting therefor, by yeas and nays, as follows:']),null);fail(q.classification?.actionKind==='passage'&&q.bill==='HB1','TEST_PASS');
 fail(!classify(c(['House Bill No. 1, entitled','The motion prevailed.']),null).classification,'TEST_VOICE');
 const com=committee({printed:[10,11],lines:c(['The Committee on Tax Policy, by Rep. Gilbert, Chair, reported','Senate Bill No. 970, entitled','Without amendment and with the recommendation that the bill pass.','Favorable Roll Call','To Report Out:','Yeas: Reps. Gilbert, Olson and Ouimet','Nays: None','COMMITTEE ATTENDANCE REPORT'])});fail(com.results.length===1&&com.results[0].state==='EXPLICIT_COMMITTEE_CANDIDATE'&&com.results[0].yeas===3,'TEST_COMMITTEE');
 console.log('CLOSEOUT_TESTS 5 passed');
}
tests();if(process.argv.includes('--test'))process.exit(0);
fail(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='olson-source-verification-1697-20261206'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL_UNPOOLED&&!process.env.DATABASE_URL,'KEYLESS_GATE');
const ledger=load('2027-olson-journal-coverage-20261206.json'),index=load('2027-incoming-michigan-house-journal-index-20261202.json');
fail(ledger.journals.length===188&&index.journals.length===188&&ledger.summary.unclassifiedAfterExactReplay===244,'FROZEN_SCOPE');
const shard=Number(process.argv[2]);fail(Number.isInteger(shard)&&shard>=0&&shard<=3,'SHARD');
const targetIndex=load('2027-olson-closeout-scan-index-20261206.json');
const queue=ledger.journals.filter(j=>targetIndex.targetDates.includes(j.date));fail(queue.length===86,'TARGET_QUEUE');
const targets=queue.slice(shard*27,(shard+1)*27);
const started=Date.now();let bytes=0,requests=0;const cache=new Map();
async function capture(t){
 if(cache.has(t.date))return cache.get(t.date);
 const ix=index.journals.find(x=>x.date===t.date&&x.number===t.journalNumber&&x.year===t.year);fail(ix,'INDEX');
 const exact='https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/'+t.year+'-HJ-'+t.date.slice(5)+'-'+String(t.journalNumber).padStart(3,'0')+'.pdf';
 fail(t.sourceUrl===ix.candidateUrl&&(t.sourceUrl===exact||t.sourceUrl===exact.replace('www.','')||t.sourceUrl===exact.replace('/House/','/house/')),'URL_SCOPE');
 fail(requests<29&&Date.now()-started<180000&&bytes<32*1024*1024,'BUDGET');requests++;
 const response=await fetch(t.sourceUrl,{redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'application/pdf','user-agent':'VotePredict/2.0 bounded public historical state-legislature research'},signal:AbortSignal.timeout(Math.min(12000,180000-(Date.now()-started)))});
 fail(response.ok&&response.url===t.sourceUrl&&response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/pdf'&&response.body,'HTTP_MIME_URL');
 const reader=response.body.getReader(),parts=[];let size=0;
 try{for(;;){const v=await reader.read();if(v.done)break;size+=v.value.length;bytes+=v.value.length;if(size>2*1024*1024||bytes>32*1024*1024){await reader.cancel();throw Error('SIZE')}parts.push(v.value)}}finally{reader.releaseLock()}
 const body=Buffer.concat(parts),sha=hash(body);fail(body.subarray(0,5).toString()==='%PDF-'&&(!t.bodySha256||(sha===t.bodySha256&&body.length===t.bodyBytes)),'BODY_PIN');
 let dir;try{dir=mkdtempSync(join(tmpdir(),'olson-closeout-'));const file=join(dir,'source.pdf');writeFileSync(file,body,{mode:0o600});const layout=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8',timeout:10000,maxBuffer:4000000});const value={layout,sha,bytes:body.length,ix};cache.set(t.date,value);return value;}finally{if(dir)rmSync(dir,{recursive:true,force:true})}
}
const refs=new Map();
for(const date of ['2011-06-09','2012-12-13']){
 try{const t=ledger.journals.find(j=>j.date===date),c=await capture(t),r=rosterFrom(c.layout);fail(r.size>=90&&r.size<=110&&uniqOlson(r),'REF_ROSTER');refs.set(t.year,r);}
 catch(e){console.log('CLOSEOUT_REFERENCE_HOLD '+JSON.stringify({date,state:e.message.slice(0,80)}));}
}
let parsed=0,sourceHolds=0,markers=0,named=0,committeeBlocks=0,committeeCandidates=0;
for(const t of targets){
 try{
  const c=await capture(t),scope=journalLayout(c.layout,t,c.ix),own=rosterFrom(c.layout),ref=refs.get(t.year);
  const ownValid=own.size>=90&&own.size<=110&&uniqOlson(own);
  const roster=ownValid&&ref?new Set([...own,...ref]):ownValid?own:ref;
  const f=roster&&uniqOlson(roster)?floor(c.layout,scope,roster):scope.lines.flatMap(l=>{const m=marker.exec(l.text);return m?[{roll:Number(m[1]),firstPdfPage:l.p,state:'ROSTER_UNAVAILABLE'}]:[]});
  const comm=committee(scope);parsed++;markers+=f.length;named+=f.filter(x=>x.state==='EXACT_LIST'&&x.choice!=='no_named_choice').length;committeeBlocks+=comm.olsonBlocks;committeeCandidates+=comm.results.filter(x=>x.state==='EXPLICIT_COMMITTEE_CANDIDATE').length;
  console.log('CLOSEOUT_JOURNAL '+JSON.stringify({date:t.date,number:t.journalNumber,sourceUrl:t.sourceUrl,sha:c.sha,bytes:c.bytes,priorPinMatched:!!t.bodySha256,rosterMethod:ownValid?'same-journal attendance':roster?'same-year exact pinned reference':'unavailable',rosterSize:roster?.size??0,printedPageCount:scope.printed.filter(x=>x!==null).length,pdfPages:scope.printed.length,records:f,committee:comm,originalRetained:false,servingEligible:false}));
 }catch(e){sourceHolds++;console.log('CLOSEOUT_HOLD '+JSON.stringify({date:t.date,sourceUrl:t.sourceUrl,state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_LAYOUT_ERROR'}));}
}
console.log('CLOSEOUT_SUMMARY '+JSON.stringify({shard,targets:targets.length,requests,bytes,parsed,sourceHolds,markers,named,committeeBlocks,committeeCandidates,newOriginalsRetained:0,newVotesInserted:0}));

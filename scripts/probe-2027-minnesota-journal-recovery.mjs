// Independent tally-anchored, bounded public journal recovery for #1697.
// Does not use database credentials, retain raw bodies, or admit any record.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
const dir='docs/evaluation/source-proof/',read=n=>JSON.parse(readFileSync(dir+n,'utf8'));
const sha=v=>createHash('sha256').update(v).digest('hex'), key=x=>x.lrlId+':'+x.eventKey;
const check=(v,c)=>{if(!v)throw Error(c)};
const suffix=n=>n+(n%100>=11&&n%100<=13?'th':n%10===1?'st':n%10===2?'nd':n%10===3?'rd':'th');
const label=d=>new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(d));
const fold=s=>s.normalize('NFKC').replace(/\u00ad/g,'').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
const decode=s=>s.replace(/&(?:nbsp|ensp|emsp|thinsp);/gi,' ').replace(/&shy;/gi,'').replace(/&amp;/gi,'&').replace(/&apos;|&#39;|&rsquo;|&lsquo;/gi,"'").replace(/&quot;|&ldquo;|&rdquo;/gi,'"').replace(/&(?:ndash|mdash);/gi,'-').replace(/&#(x[0-9a-f]+|\d+);/gi,(_m,n)=>{const v=n.startsWith('x')?parseInt(n.slice(1),16):Number(n);return v>=0&&v<=0x10ffff?String.fromCodePoint(v):'\ufffd'});
const people={'15393':'Dorholt','15496':'Munson','15524':'Cantrell'};
const name=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, (?:[A-Z]\. ?){1,3})?$/u;
const normalName=s=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function canonicalRoster(yes,no){
 const normal=s=>fold(s).replace(/^Spk\. /i,'').toLowerCase().replace(/\s+/g,' ').replace(/\.\s+/g,'.').trim();
 const y=yes.map(normal).sort(),n=no.map(normal).sort();
 if(new Set([...y,...n]).size!==yes.length+no.length)return null;
 return sha(JSON.stringify([y,n]));
}
function paragraphs(html){
 check(html.length>0&&html.length<=4194304,'HTML_LAYOUT_CAP');
 return html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(head|script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/[\r\n]+/g,' ').replace(/<\/?(?:p|div|td|th|tr|h[1-6]|li|table|blockquote|center|br|hr)\b[^>]*>/gi,'\n').replace(/<[^>]+>/g,'').split('\n').map(x=>fold(decode(x))).filter(Boolean);
}
export function htmlSegments(html,date,day){
 const prefix='Journal of the House - '+suffix(day)+' Day - '+label(date)+' - Top of Page ';
 const segments=[],issues=[],seen=new Map;let segment=null,page=0,headers=0;
 for(const s of paragraphs(html)){
  if(/^Journal of the House\b/i.test(s)&&/Top of Page/i.test(s)){
   if(!s.startsWith(prefix)||!/^\d+$/.test(s.slice(prefix.length))){issues.push({state:'HEADER_IDENTITY',text:s.slice(0,220)});segment=null;page=0;continue}
   const n=Number(s.slice(prefix.length));if(n<1||n>100000){segment=null;page=0;issues.push({state:'INVALID_PAGE',page:n});continue}
   if(!segment||(page&&n!==page&&n!==page+1)){
    if(segment)issues.push({state:'HEADER_SEQUENCE',previous:page,page:n});
    segment={blocks:[],pages:[],id:segments.length};segments.push(segment);
   }
   if(!segment.pages.includes(n)){segment.pages.push(n);seen.set(n,(seen.get(n)??0)+1);headers++}page=n;continue;
  }
  if(segment)segment.blocks.push({page,s});
 }
 check(headers>0,'NO_VALID_HTML_HEADERS');
 const duplicatedPages=[...seen].filter(([,n])=>n>1).map(([p])=>p);
 return {segments,issues,headers,duplicatedPages,format:'html'};
}
export function pdfSegments(layout,date,day,declaredPages){
 check(layout.length>0&&layout.length<=8000000,'LAYOUT_CAP');
 const pp=layout.replace(/\r\n/g,'\n').split('\f');while(pp.length&&!pp.at(-1).trim())pp.pop();
 check(pp.length===declaredPages&&pp.length>0,'PDF_PAGE_COUNT');
 const d=label(date).toUpperCase(),ordinal=suffix(day).toUpperCase();
 let first=null;const blocks=[],headers=[];
 for(let i=0;i<pp.length;i++){
  const lines=pp[i].split('\n'),hi=lines.findIndex(l=>l.trim());
  check(hi>=0,'EMPTY_PDF_PAGE');
  const h=fold(lines[hi]).toUpperCase(),forward=ordinal+' DAY] '+d+' ';
  let n,kind;
  if(h.startsWith(forward)&&/^\d+$/.test(h.slice(forward.length))){n=+h.slice(forward.length);kind='dated'}
  else {const m=/^(\d+) (JOURNAL OF THE HOUSE|SPECIAL SESSION) \[(\d+(?:ST|ND|RD|TH)) DAY$/.exec(h);if(m&&m[3]===ordinal){n=+m[1];kind='undated'}}
  if(!n||n>100000)throw Error('PDF_PRINTED_HEADER');
  if(first===null)first=n;
  check(n===first+i&&((n%2===1)===(kind==='dated')),'PDF_PRINTED_SEQUENCE');
  headers.push({page:n,kind});
  for(const para of lines.slice(hi+1).join('\n').split(/\n\s*\n/)){
   const cells=para.split('\n').filter(x=>x.trim()).flatMap(x=>x.trim().split(/ {2,}|\t+/).map(fold).filter(Boolean));
   if(!cells.length)continue;
   if(cells.every(c=>name.test(c)))for(const s of cells)blocks.push({page:n,s});
   else blocks.push({page:n,s:fold(para)});
  }
 }
 check(headers.some(h=>h.kind==='dated'),'PDF_DATE_UNVERIFIED');
 return {segments:[{id:0,blocks,pages:headers.map(h=>h.page)}],issues:[],headers:headers.length,firstPrintedPage:first,duplicatedPages:[],format:'pdf'};
}
const billRefs=s=>{
 const out=[];
 for(const m of s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d{1,5})\b/gi))out.push(m[1].toUpperCase()+'F'+Number(m[2]));
 for(const m of s.matchAll(/\b(?:House Concurrent Resolution|H\s*\.\s*C\s*\.\s*R\s*\.?)\s*(?:No\.?\s*)?(\d{1,4})\b/gi))out.push('HC'+Number(m[1]));
 for(const m of s.matchAll(/\b(?:House Resolution|H\s*\.\s*R\s*\.?)\s*(?:No\.?\s*)?(\d{1,4})\b/gi))out.push('HR'+Number(m[1]));
 return [...new Set(out)];
};
const countRE=/\bThere (?:were|was) (\d{1,3}) yeas? and (\d{1,3}) nays? as follows:\s*$/i;
const questionRE=/^The (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\.$/i;
const outcomeRE=/^(?:The (?:bill|motion|amendment|resolution|question|report|conference committee report|first portion|second portion)\b.{0,300}(?:prevailed|adopted|passed|repassed|concurred|agreed to|not prevail|not adopted|not pass|not passed|lost|failed)\.?|So it was the judgment of the House\b.{0,300}\.)$/i;
const marker=s=>s==='* * *';
const skip=(a,i)=>{let n=0;while(marker(a[i]?.s)&&n++<2)i++;return i};
function list(a,start,count){
 let at=start,names=[];
 for(let k=0;k<count;k++){at=skip(a,at);const s=a[at++]?.s;if(!s||!name.test(s))return null;names.push(s)}
 return {names,next:skip(a,at)};
}
function context(q,prior,excused){
 const direct=[...new Set([...billRefs(q),...excused.flatMap(x=>billRefs(x.s))])];
 if(direct.length===1)return {bill:direct[0],method:'explicit_question_or_excusal_reference',anchor:excused.find(x=>billRefs(x.s).includes(direct[0]))??null};
 if(direct.length>1)return null;
 const passage=/\b(?:passage|repassage) of the bill\b/i.test(q);
 const actor=/\bon the ([A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.)?),? (?:motion|amendment)\b/u.exec(q)?.[1];
 const appeal=/Shall the decision of .+ stand as the judgment of the House\?/i.test(q);
 for(let i=prior.length-1;i>=0;i--){
  const x=prior[i],refs=billRefs(x.s);if(!refs.length)continue;
  if(refs.length!==1)return null;
  const after=prior.slice(i+1);
  if(after.some(y=>billRefs(y.s).some(b=>b!==refs[0])))return null;
  if(passage){
   if(i<prior.length-40||!/^([HS])\s*\.\s*F\s*\.\s*No\.?\s*\d+\s*,\s*A bill for an act\b/i.test(x.s)||!after.some(y=>/\b(?:placed upon its (?:final passage|repassage)|read for the third time)\b/i.test(y.s)))return null;
  }else if(actor){
   if(i<prior.length-120||!x.s.toLowerCase().includes(actor.toLowerCase())||!/\b(?:moved|offered|requested|amend|suspend|adopt|reconsider|concur)\b/i.test(x.s))return null;
  }else if(appeal){
   if(i<prior.length-100||!/\b(?:moved|offered|amend|point of order)\b/i.test(x.s)||!after.some(y=>/\bappealed the decision\b/i.test(y.s)))return null;
  }else return null;
  return {bill:refs[0],method:'explicit_local_reference_and_question_context',anchor:{page:x.page,text:x.s.slice(0,1000),textSha256:sha(x.s)}};
 }
 return null;
}
export function extractRolls(parsed){
 const rolls=[],stages={tallies:0,questions:0,rosters:0,outcomes:0,explicitContext:0},bad=new Set(parsed.duplicatedPages);
 for(const seg of parsed.segments){
  const a=seg.blocks;let boundary=0;
  for(let i=0;i<a.length;i++){
   const m=countRE.exec(a[i].s);if(!m)continue;stages.tallies++;
   const yeas=+m[1],nays=+m[2];if(yeas+nays<1||yeas+nays>134){boundary=i+1;continue}
   let q=a[i].s.slice(0,m.index).trim(),qidx=i,excused=[];
   if(!questionRE.test(q)){
    q='';
    for(let k=i-1;k>=Math.max(boundary,i-6);k--){
     if(marker(a[k].s))continue;
     if(/^Pursuant to rule\b.*\bexcused from voting\b/i.test(a[k].s)){excused.unshift(a[k]);continue}
     if(questionRE.test(a[k].s)){q=a[k].s;qidx=k}break;
    }
   }
   const prior=a.slice(Math.max(boundary,qidx-240),qidx);boundary=i+1;
   if(!q)continue;stages.questions++;
   const ystart=skip(a,i+1);if(!/^Those who voted in the affirmative were:$/i.test(a[ystart]?.s??''))continue;
   const y=list(a,ystart+1,yeas);if(!y)continue;
   let nstart=y.next;if(/^Those who voted in the negative were:$/i.test(a[nstart]?.s??''))nstart++;else if(nays)continue;
   const n=list(a,nstart,nays);if(!n)continue;
   if(new Set([...y.names,...n.names].map(normalName)).size!==yeas+nays)continue;
   stages.rosters++;const end=n.next,outcome=a[end]?.s??'';boundary=end+1;
   if(!outcomeRE.test(outcome))continue;stages.outcomes++;
   const pages=[a[qidx].page,a[end].page];
   if(seg.pages.some(p=>p>=pages[0]&&p<=pages[1]&&bad.has(p)))continue;
   const ctx=context(q,prior,excused);if(ctx)stages.explicitContext++;
   const choices=Object.fromEntries(Object.entries(people).map(([id,s])=>[id,y.names.includes(s)?'yea':n.names.includes(s)?'nay':null]));
   const local=prior.slice(-12).filter(x=>x.s.length<=1200).map(x=>({page:x.page,text:x.s}));
   rolls.push({rollId:seg.id+':'+qidx,firstPrintedPage:pages[0],lastPrintedPage:pages[1],question:q,outcome,yeas,nays,choices,bill:ctx?.bill??null,contextMethod:ctx?.method??null,billAnchor:ctx?.anchor??null,contextTail:local,namedListSha256:sha(JSON.stringify([y.names,n.names])),canonicalRosterSha256:canonicalRoster(y.names,n.names),journalContextSha256:sha(a.slice(qidx,end+1).map(x=>x.page+':'+x.s).join('\n'))});
  }
 }
 return {rolls,stages};
}
export function matchRecovery(rolls,targets){
 const candidates=targets.map(t=>({t,m:rolls.filter(r=>r.bill===t.bill&&r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&(!t.journalPage||(+t.journalPage>=r.firstPrintedPage&&+t.journalPage<=r.lastPrintedPage)))}));
 return candidates.map(({t,m})=>{
  const r=m[0],unique=m.length===1&&candidates.filter(x=>x.t.lrlId===t.lrlId&&x.m.some(y=>y.rollId===r.rollId)).length===1;
  const base={eventKey:t.eventKey,lrlId:t.lrlId,bill:t.bill,detailDate:t.date,detailPage:t.journalPage??null,detailSourceUrl:t.sourceUrl??null,detailBodySha256:t.bodySha256??null,choice:t.choice,yeas:t.yeas,nays:t.nays,originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  if(!unique)return {...base,status:m.length?'AMBIGUOUS':'NO_STRICT_MATCH',candidateCount:m.length};
  const {choices,contextTail,...evidence}=r;return {...base,...evidence,status:'RECOVERY_MACHINE_MATCH',independentSemanticReviewRequired:true};
 });
}
export async function fetchPdf(url,budget){
 check(budget.requests<29&&Date.now()-budget.started<180000,'BUDGET');budget.requests++;
 const r=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'application/pdf','user-agent':'VotePredict/2.0 bounded historical journal recovery'},signal:AbortSignal.timeout(10000)});
 if(r.status!==200||r.url!==url||!r.body||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/pdf'){await r.body?.cancel();throw Error('PDF_HTTP_MIME')}
 const max=Math.min(2097152,33554432-budget.bytes);
 if(Number(r.headers.get('content-length')??0)>max){await r.body.cancel();throw Error('PDF_SIZE')}
 const reader=r.body.getReader(),chunks=[];let n=0;
 try{for(;;){const p=await reader.read();if(p.done)break;n+=p.value.length;budget.bytes+=p.value.length;if(n>max){await reader.cancel();throw Error('PDF_SIZE')}chunks.push(p.value)}}finally{reader.releaseLock()}
 const raw=Buffer.concat(chunks);check(raw.length>=300&&raw.subarray(0,5).toString('ascii')==='%PDF-','PDF_SIGNATURE');return raw;
}
export function readPdf(raw,date,day){
 let temp;
 try{
  temp=mkdtempSync(join(tmpdir(),'mn-1697-recovery-'));const file=join(temp,'source.pdf');writeFileSync(file,raw,{mode:0o600});
  const info=execFileSync('pdfinfo',[file],{encoding:'utf8',timeout:10000,maxBuffer:100000,stdio:['ignore','pipe','ignore']});
  const count=Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1]);check(count>0&&count<=1200,'PDFINFO_COUNT');
  const layout=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8',timeout:15000,maxBuffer:8000000,stdio:['ignore','pipe','ignore']});
  return pdfSegments(layout,date,day,count);
 }finally{if(temp)rmSync(temp,{recursive:true,force:true})}
}
export function recoveryQueue(){
 const index=read('2027-minnesota-routed-journal-crossmatch-index-20261206.json'),idx=read('2027-minnesota-journal-date-index-20261206.json');
 const shards=index.files.flatMap(f=>JSON.parse(readFileSync(f.path,'utf8')).shards),held=shards.flatMap(s=>s.holds);
 const routes=buildQueue().targets,byUrl=new Map(routes.map(x=>[x.htmlUrl,x]));
 const pdfs=new Map(idx.sources.flatMap(s=>s.entries.filter(x=>x.pdfUrl).map(x=>[x.htmlUrl,x.pdfUrl])));
 const all=held.map(h=>{const j=byUrl.get(h.sourceUrl);check(j&&j.targets.length===h.targets.length&&j.targets.every(t=>h.targets.includes(key(t))),'QUEUE_MISMATCH');return {...j,priorState:h.state,pdfUrl:pdfs.get(j.htmlUrl)??null}});
 check(all.length===63&&all.reduce((s,j)=>s+j.targets.length,0)===1263,'HOLD_SCOPE');
 const res=read('2027-minnesota-resolution-semantic-review-20261206.json'),resKeys=new Set(res.remaining.map(key));
 const resRoutes=routes.filter(j=>j.targets.some(t=>resKeys.has(key(t)))).map(j=>({...j,targets:j.targets.filter(t=>resKeys.has(key(t))),priorState:'RESOLUTION',pdfUrl:pdfs.get(j.htmlUrl)??null}));
 check(resRoutes.length===6&&resRoutes.reduce((n,j)=>n+j.targets.length,0)===12,'RESOLUTION_SCOPE');
 // All ten non-size holds are retried in HTML and through indexed PDF only when needed.
 return {held:all.sort((a,b)=>a.htmlUrl.localeCompare(b.htmlUrl)),resRoutes};
}
function gate(){check(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE')}
async function main(){
 gate();const {held,resRoutes}=recoveryQueue(),shard=Number(process.argv[2]);check(process.argv.length===3&&Number.isInteger(shard)&&shard>=0&&shard<=6,'SHARD_SCOPE');
 const jobs=shard===6?resRoutes:held.slice(shard*11,(shard+1)*11);check(jobs.length>0&&jobs.length<=11,'SHARD_BUDGET');
 const budget={bytes:0,requests:0,started:Date.now()};let matched=0,total=0;
 for(const j of jobs){
  const attempts=[],evidence=new Map;total+=j.targets.length;
  const formats=j.priorState==='SIZE'?['pdf']:j.priorState==='RESOLUTION'?['html']:['html','pdf'];
  for(const format of formats){
   if(evidence.size===j.targets.length)break;
   const url=format==='html'?j.htmlUrl:j.pdfUrl;
   if(!url){attempts.push({format,state:'NO_INDEXED_PDF'});continue}
   check(/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/[a-z0-9-]+\/[a-z0-9_.-]+\.(?:htm|pdf)$/i.test(url),'URL_SCOPE');
   let pin;
   try{
    check(Date.now()-budget.started<180000&&budget.bytes<33554432&&budget.requests<29,'BUDGET');
    let parsed,raw;
    if(format==='html'){budget.requests++;const x=await capture(url,budget);raw=x.raw;pin={sourceUrl:url,bodySha256:sha(raw),bodyBytes:raw.length};parsed=htmlSegments(x.html,j.date,j.day)}
    else {raw=await fetchPdf(url,budget);pin={sourceUrl:url,bodySha256:sha(raw),bodyBytes:raw.length};parsed=readPdf(raw,j.date,j.day)}
    const {rolls,stages}=extractRolls(parsed),results=matchRecovery(rolls,j.targets);
    const candidates=results.filter(x=>x.status==='RECOVERY_MACHINE_MATCH');
    const probe=j.priorState==='RESOLUTION'?rolls.filter(r=>j.targets.some(t=>t.yeas===r.yeas&&t.nays===r.nays&&r.choices[t.lrlId]===t.choice&&(!t.journalPage||(+t.journalPage>=r.firstPrintedPage&&+t.journalPage<=r.lastPrintedPage)))):[];
    attempts.push({format,...pin,state:'PARSED',headers:parsed.headers,firstPrintedPage:parsed.firstPrintedPage??null,issues:parsed.issues.slice(0,50),duplicatedPages:parsed.duplicatedPages,stages,matched:candidates.length,nonmatches:results.filter(x=>x.status!=='RECOVERY_MACHINE_MATCH').map(x=>({key:key(x),status:x.status,candidateCount:x.candidateCount})),resolutionProbe:probe,visualReview:false});
    for(const row of candidates){const v={...row,journalSourceUrl:url,journalBodySha256:pin.bodySha256,journalBodyBytes:pin.bodyBytes,legislativeDate:j.date,sourceFormat:format,visualReview:false,...(format==='pdf'?{firstPdfPage:row.firstPrintedPage-parsed.firstPrintedPage+1,lastPdfPage:row.lastPrintedPage-parsed.firstPrintedPage+1}:{})};const old=evidence.get(key(v));if(!old)evidence.set(key(v),v);else if(old.firstPrintedPage!==v.firstPrintedPage||old.lastPrintedPage!==v.lastPrintedPage||fold(old.question)!==fold(v.question)||fold(old.outcome)!==fold(v.outcome)){evidence.set(key(v),{...old,status:'ALTERNATE_SOURCE_CONFLICT',alternate:v})}}
   }catch(e){attempts.push({format,sourceUrl:url,...pin,state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'})}
  }
  const rows=[...evidence.values()],good=rows.filter(x=>x.status==='RECOVERY_MACHINE_MATCH');matched+=good.length;
  console.log('MNRECOVER_SOURCE '+JSON.stringify({htmlUrl:j.htmlUrl,legislativeDate:j.date,day:j.day,priorState:j.priorState,targetCount:j.targets.length,matched:good.length,attempts,heldKeys:j.targets.filter(t=>!good.some(x=>key(x)===key(t))).map(key),rawBodiesRetained:false,servingEligible:false}));
  for(const row of rows)console.log('MNRECOVER_ROW '+JSON.stringify(row));
 }
 console.log('MNRECOVER_SUMMARY '+JSON.stringify({shard,sources:jobs.length,targets:total,matched,remaining:total-matched,requests:budget.requests,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Recovery failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

// #1697: exact public PDF alternatives, bounded to the 32 existing procedural holds.
// No database connection, archival write, canonical admission or workflow dispatch.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {matchJournal} from './probe-2027-minnesota-targeted-journal-questions.mjs';
const INDEX='https://www.house.mn.gov/Journals/257';
const PREFIX='https://www.house.mn.gov/cco/journals/2021-22/';
const pins=Object.freeze({
 '2021-04-16':{day:40,first:4441,pages:960},
 '2021-04-21':{day:44,first:5789,pages:540},
 '2021-04-22':{day:45,first:6329,pages:434},
 '2022-04-25':{day:95,first:10991,pages:200},
 '2022-04-26':{day:96,first:11191,pages:296},
 '2022-04-27':{day:97,first:11487,pages:294},
 '2022-04-28':{day:98,first:11781,pages:642},
 '2022-05-04':{day:102,first:12687,pages:312}
});
const sha=x=>createHash('sha256').update(x).digest('hex');
const fold=s=>s.normalize('NFKC').replace(/\u00ad/g,'').replace(/\s+/g,' ').trim();
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const suffix=n=>n+(n%100>=11&&n%100<=13?'th':n%10===1?'st':n%10===2?'nd':n%10===3?'rd':'th');
const namePattern=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.)?$/u;
function check(v,c){if(!v)throw Error(c)}
// Convert layout text to the exact same block interface as the independent HTML parser.
// Every PDF page is required and checked against the publisher's printed header.
// This is a derived layout-text representation, never called an original HTML body.
export function layoutBlocks(layout,date,pin){
 check(layout.length>0&&layout.length<=8000000,'LAYOUT_CAP');
 const pp=layout.replace(/\r\n/g,'\n').split('\f');
 while(pp.length&&!pp.at(-1).trim())pp.pop();
 check(pp.length===pin.pages,'PAGE_COUNT');
 const label=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date));
 const html=[];
 for(let i=0;i<pp.length;i++){
  const page=pin.first+i,lines=pp[i].split('\n');
  const expected=i%2===0?suffix(pin.day)+' DAY] '+label+' '+page:page+' JOURNAL OF THE HOUSE ['+suffix(pin.day)+' DAY';
  const hdr=lines.findIndex(l=>fold(l).toUpperCase()===expected.toUpperCase());
  check(hdr>=0&&!lines.slice(0,hdr).some(l=>l.trim()),'PRINTED_PAGE_IDENTITY');
  html.push('<p>Journal of the House - '+suffix(pin.day)+' Day - '+label+' - Top of Page '+page+'</p>');
  for(const block of lines.slice(hdr+1).join('\n').split(/\n\s*\n/)){
   const cells=block.split('\n').filter(l=>l.trim()).flatMap(l=>l.trim().split(/ {2,}|\t+/).map(fold).filter(Boolean));
   if(!cells.length)continue;
   if(cells.every(c=>namePattern.test(c)))for(const c of cells)html.push('<p>'+esc(c)+'</p>');
   else html.push('<p>'+esc(fold(block))+'</p>');
  }
 }
 return html.join('\n');
}
async function fetchPdf(url,budget){
 check(budget.requests<29&&Date.now()-budget.started<180000,'BUDGET');budget.requests++;
 const response=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'application/pdf','user-agent':'VotePredict/2.0 bounded historical journal crossmatch'},signal:AbortSignal.timeout(Math.max(1,Math.min(10000,180000-(Date.now()-budget.started))))});
 const ct=response.headers.get('content-type')??'';
 if(response.status!==200||response.url!==url||!response.body||ct.split(';')[0].trim().toLowerCase()!=='application/pdf'){await response.body?.cancel();throw Error('HTTP_MIME_URL')}
 const max=Math.min(2097152,33554432-budget.bytes);
 if(Number(response.headers.get('content-length')??0)>max){await response.body.cancel();throw Error('PDF_SIZE')}
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;budget.bytes+=p.value.length;if(size>max){await reader.cancel();throw Error('PDF_SIZE')}chunks.push(p.value)}}finally{reader.releaseLock()}
 const raw=Buffer.concat(chunks);check(raw.length>=300&&raw.subarray(0,5).toString('ascii')==='%PDF-','PDF_SIGNATURE');
 return raw;
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const old=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-targeted-journal-review-20261206.json','utf8'));
 const targets=old.remaining;
 check(old.ownerIssue===1697&&old.runId===47708921718&&targets.length===32&&new Set(targets.map(x=>x.eventKey)).size===32&&targets.every(t=>t.lrlId==='15496'&&t.status==='SIZE'&&pins[t.date]&&/Appeal Ruling/i.test(t.publisherMotion)),'TARGET_SCOPE');
 const budget={bytes:0,requests:0,started:Date.now()};let matched=0,parsed=0,holds=0,unmatched=0;
 for(const [date,pin] of Object.entries(pins)){
  const rows=targets.filter(t=>t.date===date),url=PREFIX+'J'+date.slice(5).replace('-','')+String(pin.day).padStart(3,'0')+'.pdf';let temp;
  check(rows.length>0&&rows.every(t=>t.journalSourceUrl===url.replace(/\.pdf$/,'.htm')&&Number(t.detailPage)>=pin.first&&Number(t.detailPage)<pin.first+pin.pages),'URL_SCOPE');
  try{
   const raw=await fetchPdf(url,budget),bodySha256=sha(raw);
   temp=mkdtempSync(join(tmpdir(),'mn-1697-pdf-'));const file=join(temp,'source.pdf');writeFileSync(file,raw,{mode:0o600});
   const info=execFileSync('pdfinfo',[file],{encoding:'utf8',timeout:10000,maxBuffer:100000,stdio:['ignore','pipe','ignore']});
   check(Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1])===pin.pages,'PDFINFO_PAGE_COUNT');
   const layout=execFileSync('pdftotext',['-layout',file,'-'],{encoding:'utf8',timeout:15000,maxBuffer:8000000,stdio:['ignore','pipe','ignore']});
   const result=matchJournal(layoutBlocks(layout,date,pin),date,pin.day,rows.map(t=>({...t,journalPage:t.detailPage,sourceUrl:t.detailSourceUrl,bodySha256:t.detailBodySha256})));
   const results=result.results.map(r=>r.status==='exact_page_tally_named_choice_question_outcome_crossmatch'?{...r,firstPdfPage:r.firstPrintedPage-pin.first+1,lastPdfPage:r.lastPrintedPage-pin.first+1}:r);
   const count=results.filter(r=>r.status==='exact_page_tally_named_choice_question_outcome_crossmatch').length;
   parsed++;matched+=count;unmatched+=rows.length-count;
   console.log('MNPDF_SOURCE '+JSON.stringify({date,day:pin.day,sourceUrl:url,indexUrl:INDEX,bodySha256,bodyBytes:raw.length,firstPrintedPage:pin.first,pdfPages:pin.pages,headers:result.headers,targetCount:rows.length,matched:count,results,rawBodyRetained:false,servingEligible:false,visualReview:false}));
  }catch(e){holds++;unmatched+=rows.length;console.log('MNPDF_HOLD '+JSON.stringify({date,day:pin.day,sourceUrl:url,targets:rows.map(t=>t.eventKey),state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',rawBodyRetained:false,servingEligible:false}));}
  finally{if(temp)rmSync(temp,{recursive:true,force:true})}
 }
 console.log('MNPDF_SUMMARY '+JSON.stringify({targets:32,sources:8,attempted:budget.requests,bytes:budget.bytes,parsed,matched,unmatched,holds,rawBodiesRetained:0,newVotesInserted:0}));
 check(matched+unmatched===32&&parsed+holds===8,'ACCOUNTING');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('Bounded PDF alternative review failed closed');process.exitCode=1});

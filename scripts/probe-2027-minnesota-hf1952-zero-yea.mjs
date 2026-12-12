// #1697 manager authorization #1698 comment 7632213170. Exactly two HF1952 zero-yea holds.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {readPdf,canonicalRoster} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel} from './probe-2027-minnesota-journal-ambiguity.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const check=(v,m)=>{if(!v)throw Error(m)};
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,activationAllowed:false,newStrongPromotion:false,independentReviewRequired:true};
export const pins=Object.freeze([
 Object.freeze({url:'https://www.house.mn.gov/cco/journals/2021-22/J0416040.pdf',bytes:6677526,sha256:'7c1be65db792f049d54154a32b7066e4aecab4fb7699825ce1331636e3d6064b',mime:'application/pdf'}),
 Object.freeze({url:'https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF1952',bytes:251016,sha256:'bf773b0d62abe7e219978b6e96a0fca8a58af2f98b1a819c5ce425253e452808',mime:'text/html'})
]);
export const keys=Object.freeze(['15496:257:HF1952:2021-04-16:5369:12','15496:257:HF1952:2021-04-16:5378:17']);
const limit=6928542;
export async function capture(url,budget,fetcher=fetch){
 const p=pins.find(p=>p.url===url);
 check(p&&budget.seen instanceof Set&&!budget.seen.has(url)&&budget.seen.size<2&&Number.isSafeInteger(budget.bytes)&&budget.bytes>=0&&budget.bytes+p.bytes<=limit,'EXACT_SCOPE');
 budget.seen.add(url);
 const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:p.mime,'accept-encoding':'identity','user-agent':'VotePredict/2.0 approved two-roll historical source research'},signal:AbortSignal.timeout(25000)});
 const ct=r.headers.get('content-type')??'',length=r.headers.get('content-length'),encoding=(r.headers.get('content-encoding')??'identity').toLowerCase();
 if(r.status!==200||r.url!==url||r.redirected||!r.body||ct.split(';')[0].trim().toLowerCase()!==p.mime||encoding!=='identity'||(p.mime==='application/pdf'||length!==null)&&(!/^\d+$/.test(length??'')||Number(length)!==p.bytes)){await r.body?.cancel();throw Error('HTTP_IDENTITY_LENGTH_DRIFT')}
 const reader=r.body.getReader(),chunks=[];let n=0;
 try{for(;;){const x=await reader.read();if(x.done)break;n+=x.value.length;budget.bytes+=x.value.length;if(n>p.bytes||budget.bytes>limit){await reader.cancel();throw Error('STREAM_CAP')}chunks.push(x.value)}}finally{reader.releaseLock()}
 const raw=Buffer.concat(chunks);
 check(n===p.bytes&&sha(raw)===p.sha256,'BODY_PIN_DRIFT');
 if(p.mime==='application/pdf'){check(raw.subarray(0,5).toString('ascii')==='%PDF-','PDF_MAGIC');return {raw,pin:p}}
 const enc=(/charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(ct)?.[1]??/<meta\b[^>]*charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(raw.subarray(0,8192).toString('latin1'))?.[1]??'utf-8').toLowerCase();
 check(['utf-8','utf8','windows-1252','iso-8859-1'].includes(enc),'DETAIL_ENCODING');
 return {html:new TextDecoder(enc==='iso-8859-1'?'windows-1252':enc,{fatal:true}).decode(raw),pin:p};
}
const fold=s=>s.normalize('NFKC').replace(/\u00ad/g,'').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
const name=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, (?:[A-Z]\. ?){1,3})?$/u;
const yesHeading='Those who voted in the affirmative were:',noHeading='Those who voted in the negative were:';
const split=s=>s.split('\n').flatMap(x=>x.trim().split(/ {2,}|\t+/)).map(fold).filter(Boolean);
export function examine(layouts,t){
 const paragraphs=layouts.flatMap(({page,layout})=>{
  const lines=layout.split('\n'),start=lines.findIndex(s=>s.trim());
  return lines.slice(start+1).join('\n').split(/\n\s*\n/).filter(s=>s.trim()&&s.trim()!=='\f').map(raw=>({page,raw,text:fold(raw)}));
 });
 const count=new RegExp('\\bThere (?:were|was) 0 yeas? and '+t.nays+' nays? as follows:','i');
 const hits=paragraphs.map((b,i)=>({b,i})).filter(({b})=>b.page===+t.publisherPage&&count.test(b.text));
 if(hits.length!==1)return {status:'HOLD_TALLY_NOT_UNIQUE',hits:hits.length};
 const {b,i}=hits[0],match=count.exec(b.text),before=b.text.slice(0,match.index).trim(),question=before||paragraphs[i-1]?.text||'';
 const bounded=paragraphs.slice(i,i+18);
 const stop=bounded.findIndex((p,k)=>k>0&&/^(?:The (?:motion|amendment|first portion|second portion|question)\b.{0,200}(?:not prevail|not adopted|lost|failed|prevailed|adopted)\.?$)/i.test(p.text));
 const evidence={question,tallyText:match[0],rawLayoutSha256:layouts.map(x=>({page:x.page,sha256:sha(x.layout)})),rawParagraphs:bounded.slice(0,stop>=0?stop+1:Math.min(bounded.length,10)).map(p=>({page:p.page,text:p.text,raw:p.raw,sha256:sha(p.raw)}))};
 if(stop<1)return {status:'HOLD_OUTCOME_BOUNDARY',...evidence};
 const outcome=bounded[stop].text;
 const after=bounded.slice(0,stop).map(p=>p.raw).join('\n\n');
 // Find the exact negative heading on its own line or inline. No names inferred.
 const neg=after.indexOf(noHeading);
 if(neg<0||after.indexOf(noHeading,neg+noHeading.length)>=0)return {status:'HOLD_NEGATIVE_HEADING',outcome,...evidence};
 const y=after.indexOf(yesHeading);
 if(y>=0&&fold(after.slice(y+yesHeading.length,neg))!=='')return {status:'HOLD_NONEMPTY_AFFIRMATIVE',outcome,...evidence};
 const no=split(after.slice(neg+noHeading.length));
 const roster=canonicalRoster([],no);
 if(no.length!==t.nays||!no.every(x=>name.test(x))||roster!==t.panel.canonicalRosterSha256||!no.includes('Munson'))return {status:'HOLD_FULL_ROSTER_MISMATCH',outcome,negativeCount:no.length,rosterSha256:roster,...evidence};
 // Even with roster parity the actor/question context must be independently adjudicated.
 return {status:'EXACT_ZERO_YEA_ROSTER_REVIEW_CANDIDATE',outcome,negativeCount:no.length,rosterSha256:roster,choice:'nay',...evidence};
}
async function main(){
 check(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='push'&&process.env.GITHUB_REF==='refs/heads/evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const old=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-approved-large-journal-review-20261211.json','utf8'));
 const targets=keys.map(key=>old.rows.find(r=>r.key===key));
 check(targets.every((t,i)=>t?.disposition==='HOLD_NO_FULL_ROSTER'&&t.baseline&&t.yeas===0&&t.nays===[128,127][i]&&t.choice==='nay'&&t.journal.url===pins[0].url&&t.journal.sha256===pins[0].sha256&&t.journal.bytes===pins[0].bytes&&t.detail.url===pins[1].url&&t.detail.sha256===pins[1].sha256&&t.detail.bytes===pins[1].bytes),'FROZEN_SCOPE');
 const budget={bytes:0,seen:new Set()};
 const pdf=await capture(pins[0].url,budget),detail=await capture(pins[1].url,budget);
 check(budget.bytes===limit&&budget.seen.size===2,'ACCOUNTING');
 const parsed=readPdf(pdf.raw,'2021-04-16',40);
 check(parsed.segments.length===1&&!parsed.issues.length&&!parsed.duplicatedPages.length,'PRINTED_PAGE_IDENTITY');
 let temp;const results=[];
 try{
  temp=mkdtempSync(join(tmpdir(),'mn-1697-two-roll-'));const file=join(temp,'source.pdf');writeFileSync(file,pdf.raw,{mode:0o600});
  for(const t of targets){
   const panel=parseFrozenPanel(detail.html,{eventKey:t.key.split(':').slice(1).join(':'),lrlId:'15496',bill:t.bill,detailDate:t.date,detailPage:t.publisherPage,yeas:t.yeas,nays:t.nays,choice:t.choice});
   check(JSON.stringify(panel)===JSON.stringify(t.panel),'DETAIL_PANEL_DRIFT');
   const p=+t.publisherPage,physical=p-parsed.firstPrintedPage+1;
   check(physical>0&&physical<parsed.headers,'PAGE_RANGE');
   const layouts=[p,p+1].map(page=>({page,layout:execFileSync('pdftotext',['-f',String(page-parsed.firstPrintedPage+1),'-l',String(page-parsed.firstPrintedPage+1),'-layout',file,'-'],{encoding:'utf8',timeout:15000,maxBuffer:300000})}));
   const result={key:t.key,detail:t.detail,journal:t.journal,panel,expectedTally:[0,t.nays],...examine(layouts,t),...safe};
   results.push(result);console.log('MN_ZERO_ROW '+JSON.stringify(result));
  }
 }finally{if(temp)rmSync(temp,{recursive:true,force:true})}
 console.log('MN_ZERO_SUMMARY '+JSON.stringify({targets:results.length,requests:budget.seen.size,bytes:budget.bytes,firstPrintedPage:parsed.firstPrintedPage,pageCount:parsed.headers,candidates:results.filter(r=>r.status==='EXACT_ZERO_YEA_ROSTER_REVIEW_CANDIDATE').length,rawBodiesRetained:0,...safe}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('HOLD_DIAGNOSTIC '+String(e.message));process.exitCode=1});

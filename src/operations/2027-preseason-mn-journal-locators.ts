import {createHash} from 'node:crypto';
import {assertPublicHost,decodePublicTextBytes} from '../evidence/public-http';
import {PRESEASON_LIMITS,type PreseasonBudget} from './2027-preseason-evidence-archive';
const host='https://www.house.mn.gov/cco/journals/';
const sha=(v:string|Uint8Array)=>createHash('sha256').update(v).digest('hex');
export const journalTargets=Object.freeze([
 {date:'2018-05-14',day:'96th',url:host+'2017-18/J0514096.htm'},
 {date:'2018-05-15',day:'97th',url:host+'2017-18/J0515097.htm'},
 {date:'2018-05-16',day:'98th',url:host+'2017-18/J0516098.htm'},
 {date:'2018-05-17',day:'99th',url:host+'2017-18/J0517099.htm'},
 {date:'2018-05-18',day:'100th',url:host+'2017-18/J0518100.htm'},
 {date:'2018-05-19',day:'101st',url:host+'2017-18/J0519101.htm'},
 {date:'2018-05-20',day:'102nd',url:host+'2017-18/J0520102.htm'},
 {date:'2021-06-26',day:'12th',url:host+'2021-22/J0626012.htm'}
]);
export type JournalTarget=(typeof journalTargets)[number];
export type LocatorHold={eventKey:string;bill:string;date:string;choice:'yea'|'nay';yeas:number;nays:number;lrlId:string;motionSha256:string;voteKindHint:string};
const fold=(s:string)=>s.normalize('NFKC').replace(/\u00ad/g,'').replace(/[‘’]/g,"'").replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
function decode(s:string){
 return s.replace(/&(?:nbsp|ensp|emsp|thinsp);/gi,' ').replace(/&shy;/gi,'').replace(/&amp;/gi,'&').replace(/&apos;|&#39;/gi,"'").replace(/&quot;/gi,'"').replace(/&(?:ndash|mdash);/gi,'-').replace(/&rsquo;/gi,"'").replace(/&#(x[0-9a-f]+|\d+);/gi,(_m,n:string)=>{const v=n.startsWith('x')?parseInt(n.slice(1),16):Number(n);return v>=0&&v<=0x10ffff?String.fromCodePoint(v):'\ufffd';});
}
function paragraphs(html:string){
 if(!html.length||html.length>PRESEASON_LIMITS.maxPageBytes*2)throw Error('JOURNAL_LAYOUT_SIZE');
 return html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(head|script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 .replace(/[\r\n]+/g,' ').replace(/<\/?(?:p|div|td|th|tr|h[1-6]|li|table|blockquote|center|br|hr)\b[^>]*>/gi,'\n').replace(/<[^>]+>/g,'').split('\n').map(x=>fold(decode(x))).filter(Boolean);
}
// Explicit legacy Word encodings only; do not guess a malformed journal.
export function decodeJournalHtml(raw:Buffer,ct:string){
 const prefix=raw.subarray(0,8192).toString('latin1');
 const header=/charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(ct)?.[1]?.toLowerCase();
 const declared=/<meta\b[^>]*charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(prefix)?.[1]?.toLowerCase();
 const encoding=header??declared;
 return encoding==='windows-1252'||encoding==='iso-8859-1'?new TextDecoder('windows-1252').decode(raw):decodePublicTextBytes(raw,ct);
}
type Block={s:string;page:number};
const countPattern=/^The question was taken on the (passage|repassage) of the bill and the roll was called\.\s*There were (\d{1,3}) yeas and (\d{1,3}) nays as follows:$/i;
const affirmative=/^Those who voted in the affirmative were:$/i,negative=/^Those who voted in the negative were:$/i;
const outcomePattern=/^The bill was (passed|repassed)(?:, as amended(?: by (?:the Senate|Conference))?,)? and its title agreed to\.$|^The bill was not (passed|repassed)\.$/i;
const namePattern=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.)?$/u;
function readNames(blocks:Block[],from:number,n:number){
 const out:string[]=[];
 for(let i=from;i<from+n;i++){const b=blocks[i];if(!b||!namePattern.test(b.s))return null;out.push(b.s);}
 return new Set(out.map(x=>x.toLowerCase())).size===n?out:null;
}
function validateScope(target:JournalTarget,holds:readonly LocatorHold[]){
 if(!journalTargets.some(x=>x.date===target.date&&x.day===target.day&&x.url===target.url)||holds.some(h=>h.date!==target.date||h.lrlId!=='15496'||!h.eventKey.includes(':no-journal:')||!/^([HS]F)\d+$/.test(h.bill)||!['yea','nay'].includes(h.choice)||!/^[a-f0-9]{64}$/.test(h.motionSha256)))throw Error('JOURNAL_TARGET_SCOPE');
 if(new Set(holds.map(h=>h.eventKey)).size!==holds.length)throw Error('JOURNAL_TARGET_DUPLICATE');
}
export function crossmatchJournalPassages(html:string,target:JournalTarget,holds:readonly LocatorHold[]){
 validateScope(target,holds);
 const dateLabel=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(target.date));
 const headerPrefix='Journal of the House - '+target.day+' Day - '+dateLabel+' - Top of Page ';
 const blocks:Block[]=[];let page=0,headers=0;
 for(const s of paragraphs(html)){
  if(s.startsWith('Journal of the House')&&s.includes('Top of Page')){
   if(!s.startsWith(headerPrefix)||!/^\d+$/.test(s.slice(headerPrefix.length)))throw Error('JOURNAL_PAGE_IDENTITY');
   const n=Number(s.slice(headerPrefix.length));if(!Number.isSafeInteger(n)||n<1||n>100000||(page&&n!==page&&n!==page+1))throw Error('JOURNAL_PAGE_SEQUENCE');
   if(n!==page){page=n;headers++}continue;
  }
  if(page)blocks.push({s,page});
 }
 if(!headers)throw Error('JOURNAL_PAGE_IDENTITY');
 return crossmatchBlocks(blocks,headers,target,holds,target.url);
}
// Exact publisher PDF alternatives for three oversized HTMLs and one
// HTML identity hold. Retain the distinct URL/body fingerprint and verify
// all printed pages before matching a named roll. No increase in byte caps.
const pdfAlternates:Readonly<Record<string,{first:number;pages:number;url:string}>>=Object.freeze({
 '2018-05-15':{first:10517,pages:198,url:host+'2017-18/J0515097.pdf'},
 '2018-05-19':{first:10821,pages:716,url:host+'2017-18/J0519101.pdf'},
 '2018-05-20':{first:11537,pages:304,url:host+'2017-18/J0520102.pdf'},
 '2021-06-26':{first:513,pages:42,url:host+'2021-22/J0626012.pdf'}
});
export function journalPdfAlternate(target:JournalTarget){return pdfAlternates[target.date]?.url;}
export function crossmatchJournalPdfPassages(layout:string,target:JournalTarget,holds:readonly LocatorHold[]){
 validateScope(target,holds);
 const alternate=pdfAlternates[target.date];
 if(!alternate||!layout.length||layout.length>4000000)throw Error('JOURNAL_PDF_SCOPE');
 const pages=layout.replace(/\r\n/g,'\n').split('\f');while(pages.length&&!pages.at(-1)!.trim())pages.pop();
 if(pages.length!==alternate.pages)throw Error('JOURNAL_PDF_PAGE_COUNT');
 const dateLabel=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(target.date));
 const blocks:Block[]=[];
 for(let i=0;i<pages.length;i++){
  const n=alternate.first+i,lines=pages[i].split('\n');
  const expected=i%2===0?target.day+' DAY] '+dateLabel+' '+n:n+' '+(target.date==='2021-06-26'?'SPECIAL SESSION':'JOURNAL OF THE HOUSE')+' ['+target.day+' DAY';
  const hdr=lines.findIndex(x=>fold(x).toUpperCase()===expected.toUpperCase());
  if(hdr<0||lines.slice(0,hdr).some(x=>x.trim()))throw Error('JOURNAL_PDF_PAGE_IDENTITY');
  for(const paragraph of lines.slice(hdr+1).join('\n').split(/\n\s*\n/)){
   const rows=paragraph.split('\n').filter(x=>x.trim()).map(x=>x.trim().split(/ {2,}|\t+/).map(fold).filter(Boolean));
   if(!rows.length)continue;
   const cells=rows.flat();
   if(cells.every(s=>namePattern.test(s)))for(const s of cells)blocks.push({s,page:n});
   else blocks.push({s:fold(paragraph),page:n});
  }
 }
 return crossmatchBlocks(blocks,pages.length,target,holds,alternate.url);
}
function crossmatchBlocks(blocks:Block[],headers:number,target:JournalTarget,holds:readonly LocatorHold[],sourceUrl:string){
 const stages={count:0,title:0,reading:0,affirmative:0,yesList:0,noList:0,disjoint:0,named:0,outcome:0};
 const candidates:Array<{bill:string;yeas:number;nays:number;choice:'yea'|'nay';question:string;outcome:string;firstPrintedPage:number;lastPrintedPage:number;journalContextSha256:string;namedListSha256:string;questionTextSha256:string}>=[];
 for(let i=2;i<blocks.length;i++){
  const match=countPattern.exec(blocks[i].s);if(!match)continue;stages.count++;
  const title=/^([HS])\.\s*F\.\s*No\.\s*(\d{1,5}),\s*A bill for an act\b/i.exec(blocks[i-2].s);
  const read=/^The bill was (?:read for the third time(?:, as amended(?: by (the Senate|Conference))?,)? and )?placed upon its (final passage|repassage)\.$/i.exec(blocks[i-1].s);
  if(!title)continue;stages.title++;
  if(!read||((match[1].toLowerCase()==='repassage')!==(read[2].toLowerCase()==='repassage')))continue;stages.reading++;
  const yeas=Number(match[2]),nays=Number(match[3]);if(yeas+nays<1||yeas+nays>134||!affirmative.test(blocks[i+1]?.s??''))continue;stages.affirmative++;
  const yes=readNames(blocks,i+2,yeas);if(!yes)continue;stages.yesList++;
  let next=i+2+yeas;
  if(negative.test(blocks[next]?.s??''))next++;else if(nays)continue;
  const no=readNames(blocks,next,nays);if(!no)continue;next+=nays;stages.noList++;
  const y=new Set(yes.map(x=>x.toLowerCase())),n=new Set(no.map(x=>x.toLowerCase()));
  if([...y].some(x=>n.has(x)))continue;stages.disjoint++;
  const choice=y.has('munson')?'yea':n.has('munson')?'nay':null;if(!choice)continue;stages.named++;
  const outcome=outcomePattern.exec(blocks[next]?.s??'');if(!outcome)continue;
  const repassage=match[1].toLowerCase()==='repassage';
  if((outcome[1]??outcome[2]).toLowerCase()!==(repassage?'repassed':'passed'))continue;stages.outcome++;
  candidates.push({bill:title[1].toUpperCase()+'F'+Number(title[2]),yeas,nays,choice,
   question:repassage?'Repassage'+(read[1]?' as amended by '+read[1]:''):'Final passage',
   outcome:outcome[2]?'Failed':repassage?'Repassed':'Passed',
   firstPrintedPage:blocks[i].page,lastPrintedPage:blocks[next].page,
   journalContextSha256:sha(blocks.slice(i-2,next+1).map(x=>x.page+':'+x.s).join('\n')),namedListSha256:sha(yes.join('\n')+'\n--\n'+no.join('\n')),questionTextSha256:sha(blocks.slice(i-2,i+1).map(x=>x.s).join('\n'))});
 }
 // A repeated tally or repeated source-detail record is not a unique match.
 const matches=holds.flatMap(h=>{
  if(h.voteKindHint!=='passage')return [];
  const same=holds.filter(x=>x.bill===h.bill&&x.yeas===h.yeas&&x.nays===h.nays);
  const matching=candidates.filter(c=>c.bill===h.bill&&c.yeas===h.yeas&&c.nays===h.nays);
  if(same.length!==1||matching.length!==1||matching[0].choice!==h.choice)return [];
  return [{eventKey:h.eventKey,lrlId:h.lrlId,date:h.date,detailMotionSha256:h.motionSha256,journalUrl:sourceUrl,...matching[0],reviewRequired:true,originalRetained:false,servingEligible:false}];
 });
 return {pageHeaders:headers,stages,passageCandidates:candidates.length,matches,remaining:holds.filter(h=>!matches.some(m=>m.eventKey===h.eventKey)).map(h=>h.eventKey),rawBodyRetained:false,newVotesInserted:0};
}
async function fetchJournalBody(target:JournalTarget,budget:PreseasonBudget,format:'html'|'pdf'){
 if(!journalTargets.some(x=>x.date===target.date&&x.day===target.day&&x.url===target.url))throw Error('JOURNAL_TARGET_SCOPE');
 if(budget.requests>=PRESEASON_LIMITS.sources||budget.bytes>=PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=PRESEASON_LIMITS.runMs)throw Error('JOURNAL_BUDGET');
 const sourceUrl=format==='html'?target.url:journalPdfAlternate(target);
 if(!sourceUrl)throw Error('JOURNAL_PDF_SCOPE');
 const url=new URL(sourceUrl);await assertPublicHost(url);budget.requests++;
 const mime=format==='html'?'text/html':'application/pdf';
 const response=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:mime,'user-agent':'VotePredict/2.0 bounded historical journal crossmatch'},signal:AbortSignal.timeout(Math.max(1,Math.min(PRESEASON_LIMITS.timeoutMs,PRESEASON_LIMITS.runMs-(Date.now()-budget.started))))});
 const ct=response.headers.get('content-type')??'';
 if(response.status!==200||response.url!==sourceUrl||ct.split(';')[0].trim().toLowerCase()!==mime||!response.body){await response.body?.cancel();throw Error('JOURNAL_HTTP_MIME_URL');}
 const limit=Math.min(PRESEASON_LIMITS.maxPageBytes,PRESEASON_LIMITS.maxBytes-budget.bytes);
 if(Number(response.headers.get('content-length')??0)>limit){await response.body.cancel();throw Error('JOURNAL_SIZE');}
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.byteLength;budget.bytes+=p.value.byteLength;if(size>limit){await reader.cancel();throw Error('JOURNAL_SIZE');}chunks.push(p.value);}}finally{reader.releaseLock();}
 const raw=Buffer.concat(chunks);if(raw.length<300||(format==='pdf'&&raw.subarray(0,5).toString('ascii')!=='%PDF-'))throw Error('JOURNAL_BODY');
 return {raw,ct,sourceUrl,bodySha256:sha(raw),bodyBytes:raw.length};
}
export async function fetchJournal(target:JournalTarget,budget:PreseasonBudget){
 const {raw,ct,...metadata}=await fetchJournalBody(target,budget,'html');
 return {html:decodeJournalHtml(raw,ct),...metadata};
}
export async function fetchJournalPdf(target:JournalTarget,budget:PreseasonBudget){
 return fetchJournalBody(target,budget,'pdf');
}

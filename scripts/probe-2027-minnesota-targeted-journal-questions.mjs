// #1697: bounded public-only exact journal question/disposition crossmatch for the 54 targeted named choices.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const DAYS={'2021-01-28':8,'2021-02-10':12,'2021-04-16':40,'2021-04-19':42,'2021-04-20':43,'2021-04-21':44,'2021-04-22':45,'2021-04-26':46,'2022-03-03':73,'2022-03-14':77,'2022-04-25':95,'2022-04-26':96,'2022-04-27':97,'2022-04-28':98,'2022-05-03':101,'2022-05-04':102};
const host='https://www.house.mn.gov/cco/journals/2021-22/';
const sha=v=>createHash('sha256').update(v).digest('hex');
const MAX_PAGE=2097152,MAX_TOTAL=33554432;
function check(x,c){if(!x)throw Error(c)}
const fold=s=>s.normalize('NFKC').replace(/\u00ad/g,'').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
function decode(s){
 return s.replace(/&(?:nbsp|ensp|emsp|thinsp);/gi,' ').replace(/&shy;/gi,'').replace(/&amp;/gi,'&').replace(/&apos;|&#39;/gi,"'").replace(/&quot;|&ldquo;|&rdquo;/gi,'"').replace(/&(?:ndash|mdash);/gi,'-').replace(/&rsquo;|&lsquo;/gi,"'").replace(/&#(x[0-9a-f]+|\d+);/gi,(_m,n)=>{const v=n.startsWith('x')?parseInt(n.slice(1),16):Number(n);return v>=0&&v<=0x10ffff?String.fromCodePoint(v):'\ufffd';});
}
function paragraphs(html){
 check(html.length>0&&html.length<=MAX_PAGE*2,'JOURNAL_LAYOUT_SIZE');
 return html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(head|script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 .replace(/[\r\n]+/g,' ').replace(/<\/?(?:p|div|td|th|tr|h[1-6]|li|table|blockquote|center|br|hr)\b[^>]*>/gi,'\n').replace(/<[^>]+>/g,'').split('\n').map(x=>fold(decode(x))).filter(Boolean);
}
function daySuffix(n){return n+(n%100>=11&&n%100<=13?'th':n%10===1?'st':n%10===2?'nd':n%10===3?'rd':'th')}
export function blocksFor(html,date,day){
 const label=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date));
 const prefix='Journal of the House - '+daySuffix(day)+' Day - '+label+' - Top of Page ';
 const blocks=[];let page=0,headers=0;
 for(const s of paragraphs(html)){
  if(s.startsWith('Journal of the House')&&s.includes('Top of Page')){
   check(s.startsWith(prefix)&&/^\d+$/.test(s.slice(prefix.length)),'PAGE_IDENTITY');
   const n=Number(s.slice(prefix.length));check(n>0&&n<=100000&&(!page||n===page||n===page+1),'PAGE_SEQUENCE');
   if(page!==n){page=n;headers++}continue;
  }
  if(page)blocks.push({s,page});
 }
 check(headers>0,'PAGE_IDENTITY');return {blocks,headers};
}
const namePattern=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.)?$/u;
const affirmative=/^Those who voted in the affirmative were:$/i,negative=/^Those who voted in the negative were:$/i;
export function readNames(blocks,from,n){
 const out=[];for(let i=from;i<from+n;i++){const b=blocks[i];if(!b||!namePattern.test(b.s))return null;out.push(b.s);}
 return new Set(out.map(x=>x.toLowerCase())).size===n?out:null;
}
function kindFor(label){
 if(/appeal ruling/i.test(label))return 'appeal';
 if(/(?:first|second) portion/i.test(label)&&/amendment/i.test(label))return 'portion';
 if(/motion to recess/i.test(label))return 'recess';
 if(/point of order/i.test(label))return 'point';
 if(/lay on the table/i.test(label))return 'table';
 return null;
}
function classifyQuestion(question,before,outcome){
 if(/Shall the decision of .+ stand as the judgment of the House\?/i.test(question)&&/^So it was the judgment of the House that the decision of .+ should (?:not )?stand\.$/i.test(outcome))return 'appeal';
 if(/Neu Brindley amendment/i.test(question)&&/(?:first|second) portion/i.test(question)&&/^The (?:motion|amendment|first portion|second portion).*(?:prevailed|adopted|did not prevail|not adopted)\.$/i.test(outcome))return 'portion';
 if(/Garofalo motion/i.test(question)&&before.some(x=>/Garofalo moved that the House recess/i.test(x.s))&&/^The motion (?:prevailed|did not prevail)\.$/i.test(outcome))return 'recess';
 if(/Davids point of order/i.test(question)&&/^So it was the judgment of the House that the Davids point of order was (?:not )?well taken(?: and the Berg amendment was (?:not )?in order)?\.$/i.test(outcome))return 'point';
 if(/Winkler motion/i.test(question)&&before.some(x=>/Winkler moved.*(?:lay|laid).*table/i.test(x.s))&&/^The motion (?:prevailed|did not prevail)\.$/i.test(outcome))return 'table';
 return null;
}
function parseRolls(blocks){
 const result=[];
 const pattern=/^((?:The|the) (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\.)\s*There were (\d{1,3}) yeas and (\d{1,3}) nays as follows:$/i;
 for(let i=0;i<blocks.length;i++){
  let text=blocks[i].s,countEnd=i,m=pattern.exec(text);
  if(!m&&/^The (?:question|vote) (?:was taken|recurred) on /i.test(text)&&blocks[i+1]){text+=' '+blocks[i+1].s;m=pattern.exec(text);if(m)countEnd=i+1;}
  if(!m)continue;
  const question=m[1],yeas=Number(m[2]),nays=Number(m[3]);if(yeas+nays<1||yeas+nays>134||!affirmative.test(blocks[countEnd+1]?.s??''))continue;
  const yes=readNames(blocks,countEnd+2,yeas);if(!yes)continue;
  let next=countEnd+2+yeas;
  if(negative.test(blocks[next]?.s??''))next++;else if(nays)continue;
  const no=readNames(blocks,next,nays);if(!no)continue;next+=nays;
  const y=new Set(yes.map(x=>x.toLowerCase())),n=new Set(no.map(x=>x.toLowerCase()));if([...y].some(x=>n.has(x)))continue;
  const choice=y.has('munson')?'yea':n.has('munson')?'nay':null;if(!choice)continue;
  const outcome=blocks[next]?.s??'',before=blocks.slice(Math.max(0,i-16),i);
  const kind=classifyQuestion(question,before,outcome);if(!kind)continue;
  const contextStart=before.findLastIndex(x=>/appealed the decision|raised a point of order|moved.*(?:lay|laid).*table|moved that the House recess|moved to amend|offered an amendment|request.*division/i.test(x.s));
  const context=contextStart>=0?before.slice(contextStart):[];
  result.push({rollBlock:i,kind,question,outcome,choice,yeas,nays,firstPrintedPage:blocks[i].page,lastPrintedPage:blocks[next].page,questionPage:blocks[i].page,context:context.map(x=>({page:x.page,text:x.s})).filter(x=>x.text.length<=500).slice(0,5),journalContextSha256:sha(blocks.slice(i,next+1).map(x=>x.page+':'+x.s).join('\n')),namedListSha256:sha(yes.join('\n')+'\n--\n'+no.join('\n')),questionTextSha256:sha(question),outcomeTextSha256:sha(outcome)});
 }
 return result;
}
export function matchJournal(html,date,day,targets){
 const {blocks,headers}=blocksFor(html,date,day),rolls=parseRolls(blocks);
 const candidates=targets.map(t=>{
  check(t.lrlId==='15496'&&t.date===date&&/^[HS]F\d+$/.test(t.bill)&&/^\d+$/.test(t.journalPage)&&kindFor(t.publisherMotion),'TARGET_SCOPE');
  const kind=kindFor(t.publisherMotion),page=Number(t.journalPage);
  const matches=rolls.filter(r=>r.kind===kind&&r.yeas===t.yeas&&r.nays===t.nays&&r.choice===t.choice&&page>=r.firstPrintedPage&&page<=r.lastPrintedPage&&(kind!=='portion'||(t.publisherMotion.toLowerCase().includes('first portion')===r.question.toLowerCase().includes('first portion'))));
  return{t,matches};
 });
 const results=candidates.map(({t,matches})=>{
  const r=matches[0],unique=matches.length===1&&candidates.filter(x=>x.matches.some(y=>y.rollBlock===r.rollBlock)).length===1;
  if(!unique)return {eventKey:t.eventKey,lrlId:t.lrlId,status:matches.length?'AMBIGUOUS_JOURNAL_MATCH':'NO_EXACT_QUESTION_OUTCOME_MATCH',candidateCount:matches.length};
  return {eventKey:t.eventKey,lrlId:t.lrlId,bill:t.bill,date:t.date,detailSourceUrl:t.sourceUrl,detailBodySha256:t.bodySha256,detailPage:t.journalPage,publisherMotion:t.publisherMotion,...r,status:'exact_page_tally_named_choice_question_outcome_crossmatch',originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
 });
 return {headers,parsedTargetKindRolls:rolls.length,results};
}
export async function capture(url,budget){
 const r=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'text/html','user-agent':'VotePredict/2.0 bounded historical journal crossmatch'},signal:AbortSignal.timeout(10000)});
 const ct=r.headers.get('content-type')??'';if(r.status!==200||r.url!==url||!r.body||!ct.includes('text/html')){await r.body?.cancel();throw Error('HTTP_OR_MIME')}
 const max=Math.min(MAX_PAGE,MAX_TOTAL-budget.bytes);
 if(Number(r.headers.get('content-length')??0)>max){await r.body.cancel();throw Error('SIZE')}
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;budget.bytes+=p.value.length;if(size>max){await reader.cancel();throw Error('SIZE')}chunks.push(p.value)}}finally{reader.releaseLock()}
 const raw=Buffer.concat(chunks),prefix=raw.subarray(0,8192).toString('latin1');
 const encoding=(/charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(ct)?.[1]??/<meta\b[^>]*charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(prefix)?.[1]??'utf-8').toLowerCase();
 check(['utf-8','utf8','windows-1252','iso-8859-1'].includes(encoding),'ENCODING');
 return {raw,html:new TextDecoder(encoding==='iso-8859-1'?'windows-1252':encoding,{fatal:true}).decode(raw)};
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const dir='docs/evaluation/source-proof/',read=f=>JSON.parse(readFileSync(dir+f,'utf8'));
 const failed=read('2027-minnesota-failed-tranche2-exact-replay-20261206.json'),extra=read('2027-minnesota-baseline-ordinal-crosswalk-20261206.json');
 check(failed.ownerIssue===1697&&extra.ownerIssue===1697,'MANIFEST_SCOPE');
 const old=failed.sources.flatMap(s=>s.records.filter(r=>r.legacySpill));
 const added=extra.sources.flatMap(s=>s.extras.filter(r=>r.choice&&r.dedupStatus==='no_matching_prior_or_discovered_tuple').map(r=>({...r,eventKey:r.panelEventKey,publisherMotion:r.publisherDescription.join(' ')})));
 const targets=[...old,...added];
 check(old.length===48&&added.length===6&&new Set(targets.map(t=>t.eventKey)).size===54&&new Set(targets.map(t=>t.date)).size===16&&targets.every(t=>DAYS[t.date]&&kindFor(t.publisherMotion)),'TARGET_SCOPE');
 const budget={bytes:0},start=Date.now();let parsed=0,matched=0,sourceHolds=0,unmatched=0;
 for(const [date,day] of Object.entries(DAYS)){
  const rows=targets.filter(t=>t.date===date),url=host+'J'+date.slice(5).replace('-','')+String(day).padStart(3,'0')+'.htm';
  try{
   check(Date.now()-start<180000&&budget.bytes<MAX_TOTAL,'BUDGET');
   const {raw,html}=await capture(url,budget);
   const result=matchJournal(html,date,day,rows);
   const count=result.results.filter(r=>r.status==='exact_page_tally_named_choice_question_outcome_crossmatch').length;parsed++;matched+=count;unmatched+=rows.length-count;
   console.log('MNJOURNAL_SOURCE '+JSON.stringify({date,day,sourceUrl:url,bodySha256:sha(raw),bodyBytes:raw.length,targetCount:rows.length,matched:count,...result,rawBodyRetained:false,servingEligible:false}));
  }catch(e){sourceHolds++;unmatched+=rows.length;console.log('MNJOURNAL_HOLD '+JSON.stringify({date,day,sourceUrl:url,targets:rows.map(t=>t.eventKey),state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',rawBodyRetained:false,servingEligible:false}));}
 }
 console.log('MNJOURNAL_SUMMARY '+JSON.stringify({targets:54,sources:16,parsed,matched,unmatched,sourceHolds,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
 // Terminal success means the bounded review completed and all holds are explicitly accounted for, not that every question was resolved.
 check(matched+unmatched===54&&parsed+sourceHolds===16,'ACCOUNTING');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('Keyless journal review failed closed');process.exitCode=1});

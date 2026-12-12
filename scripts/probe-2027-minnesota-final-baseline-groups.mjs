// #1697 final original-baseline public research, individually authorized by #1698
// comments 7642450233 and 7642514660. Six fixed scopes; no archive or serving access.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {readPdf,pdfSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {assessExact,splitInlineHeading} from './probe-2027-minnesota-approved-two-pdfs.mjs';
const root='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,m)=>{if(!x)throw Error(m)};
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,newStrongPromotion:false,activationAllowed:false,independentReviewRequired:true};
const limits=Object.freeze([[13,6,3636518],[11,10,7245659],[6,2,4461109],[6,9,8309906],[2,4,7535058],[6,5,11631446]].map(Object.freeze));
function pinned(n,blob){const raw=readFileSync(root+n+'.json');check(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')===blob,'APPROVED_MANIFEST_BLOB');return JSON.parse(raw)}
export function exactScope(group){
 check(Number.isInteger(group)&&group>=0&&group<=5,'GROUP_SCOPE');
 const f=pinned('2027-minnesota-approved-two-pdf-review-20261211','d68432d266c42ab3e408e24ef0f44cb3e95b4712').proposedFollowup;
 const m=pinned('2027-minnesota-remaining-baseline-metadata-20261211','d59fed91e77727e64b970f0235e1fa85e51d93c9');
 const b=read('2027-minnesota-baseline-acceptance-crosswalk-20261207'),c=pinned('2027-minnesota-residual-candidate-census-v8-20261211','5e15a190dab1e87ad86548ea134c7f7916c0356d'),h=pinned('2027-historical-four-member-receipt-coverage-house3-retry-cleared-20261211','fedc91e5f95c7626759531a2f616158d90865cc7');
 const g=group===0?{journalRequests:[{...f.journal,keys:f.keys}],details:f.detailPins,conflictDiagnostic:null,targetKeys:f.keys.length,maxRequests:f.maxRequests,maxBodyBytes:f.maxTotalBodyBytes}:m.researchProposals[group-1];
 check(group===0||g.group===group,'GROUP_MANIFEST');
 const details=g.details.map(d=>{
  if(d.bytes!==null)return d;
  check(group===1&&d.url.endsWith('HF1077')&&d.sha256==='726fb738b1a219ce6655de67574312ff88473a0f9bd57c5b9f8072d28b2863e7'&&d.independentlyClearedReceipt===null,'UNAPPROVED_MISSING_PIN');
  const x=h.rows.find(x=>x.url===d.url);check(x?.bodySha256===d.sha256&&x.bodyBytes===99206&&x.receiptSha256==='8b0f825c469b5e83841fd58c2d5b6944232ff028c8e5e7f1ca69be9e80306e9d'&&x.independentlyClearedRetentionOnly===true,'HF1077_RECEIPT');
  return {...d,bytes:99206,independentlyClearedReceipt:{receiptSha256:x.receiptSha256,bodyBytes:x.bodyBytes,batch:'government-house-3',proofBlob:'fedc91e5f95c7626759531a2f616158d90865cc7'}};
 });
 const [count,maxRequests,maxBytes]=limits[group],knownRoutes=buildQueue().targets;
 check(g.targetKeys===count&&g.maxRequests===maxRequests&&g.maxBodyBytes+(group===1?99206:0)===maxBytes&&b.rows.length===533&&c.rows.length===3042,'GROUP_BUDGET');
 const batches=g.journalRequests.map(j=>{
  const html=j.url.replace(/\.pdf$/,'.htm'),r=knownRoutes.find(x=>x.htmlUrl===html),keys=[...j.keys,...(group===2?[g.conflictDiagnostic.key]:[])];
  check(r?.date===j.date&&r.day===j.day&&/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/[0-9-]+\/J\d+\.pdf$/.test(j.url)&&Number.isInteger(j.bytes)&&j.bytes>2097152&&(group===0?/^[a-f0-9]{64}$/.test(j.sha256):j.sha256===null),'JOURNAL_SCOPE');
  const targets=keys.map(key=>{
   const t=b.rows.find(y=>y.key===key),cr=c.rows.find(y=>y.key===key),d=details.find(y=>y.choiceKeys.includes(key)),conflict=group===2&&key===g.conflictDiagnostic.key;
   check(t&&d&&cr?.disposition===(conflict?'OFFICIAL_CONFLICT':'SIZE_CAP_HOLD')&&cr.route===html&&d.independentlyClearedReceipt?.bodyBytes===d.bytes&&/^[a-f0-9]{64}$/.test(d.independentlyClearedReceipt.receiptSha256)&&t.priorDetailSha256===d.sha256&&t.sourceUrl===d.url&&t.detailDate===j.date&&r.targets.some(y=>y.lrlId+':'+y.eventKey===key),'FROZEN_TUPLE');
   check(/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=\d+&BillNumber=[HS]F\d{4}$/.test(d.url)&&d.bytes>0&&d.bytes<=2097152&&/^[a-f0-9]{64}$/.test(d.sha256),'DETAIL_PIN');
   return {...t,lrlId:key.split(':')[0],eventKey:key.split(':').slice(1).join(':'),bill:key.split(':')[2],detail:d,conflict};
  });
  return {spec:{...j,session:targets[0].key.split(':')[1]},targets,known:r.targets};
 });
 const keys=batches.flatMap(x=>x.targets.map(y=>y.key)),dkeys=details.flatMap(d=>d.choiceKeys),pins=[...g.journalRequests,...details];
 check(keys.length===count&&new Set(keys).size===count&&dkeys.length===count&&new Set(dkeys).size===count&&dkeys.every(k=>keys.includes(k))&&pins.length===maxRequests&&new Set(pins.map(x=>x.url)).size===maxRequests&&pins.reduce((n,s)=>n+s.bytes,0)===maxBytes,'EXACT_SCOPE');
 return {group,count,maxRequests,maxBytes,batches,pins};
}
export async function fetchExact(scope,url,budget,fetcher=fetch){
 const s=scope.pins.find(x=>x.url===url),pdf=!!s?.url.endsWith('.pdf');
 check(s&&Number.isInteger(budget.bytes)&&budget.bytes>=0&&Number.isInteger(budget.requests)&&budget.requests>=0&&budget.requests<scope.maxRequests&&budget.bytes+s.bytes<=scope.maxBytes&&!budget.seen.has(url),'SOURCE_OR_BUDGET_SCOPE');
 budget.requests++;budget.seen.add(url);
 const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:pdf?'application/pdf':'text/html','accept-encoding':'identity','user-agent':'VotePredict/2.0 finite approved historical research'},signal:AbortSignal.timeout(20000)});
 const mime=(r.headers.get('content-type')??'').split(';')[0].trim().toLowerCase(),encoding=(r.headers.get('content-encoding')??'identity').trim().toLowerCase(),length=r.headers.get('content-length');
 if(r.status!==200||r.url!==url||!r.body||r.redirected||encoding!=='identity'||mime!==(pdf?'application/pdf':'text/html')||!/^\d+$/.test(length??'')||Number(length)!==s.bytes){await r.body?.cancel();throw Error('HTTP_IDENTITY_LENGTH_DRIFT')}
 const reader=r.body.getReader(),chunks=[];let n=0;
 try{for(;;){const v=await reader.read();if(v.done)break;n+=v.value.length;budget.bytes+=v.value.length;if(n>s.bytes||budget.bytes>scope.maxBytes){await reader.cancel();throw Error('STREAM_CAP')}chunks.push(v.value)}}finally{reader.releaseLock()}
 check(n===s.bytes,'BODY_LENGTH_DRIFT');const raw=Buffer.concat(chunks),digest=sha(raw);
 check(!s.sha256||digest===s.sha256,pdf?'JOURNAL_HASH_DRIFT':'DETAIL_HASH_DRIFT');
 if(pdf){check(raw.subarray(0,5).toString('ascii')==='%PDF-','PDF_MAGIC');return {raw,sha256:digest,bytes:n}}
 const ct=r.headers.get('content-type')??'',prefix=raw.subarray(0,8192).toString('latin1'),enc=(/charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(ct)?.[1]??/<meta\b[^>]*charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(prefix)?.[1]??'utf-8').toLowerCase();
 check(['utf-8','utf8','windows-1252','iso-8859-1'].includes(enc),'DETAIL_ENCODING');
 return {html:new TextDecoder(enc==='iso-8859-1'?'windows-1252':enc,{fatal:true}).decode(raw),sha256:digest,bytes:n};
}
// Group 5 is isolated: same existing strict PDF parser/page/output caps, with an
// additional subprocess address-space/CPU/file-size bound. No shared cap changes.
function isolatedPdf(raw,date,day){
 let temp;try{
  temp=mkdtempSync(join(tmpdir(),'mn-1697-isolated-'));const file=join(temp,'source.pdf');writeFileSync(file,raw,{mode:0o600});
  const run=(cmd,args,timeout,maxBuffer)=>execFileSync('prlimit',['--as=536870912','--cpu=20','--fsize=16777216','--',cmd,...args],{encoding:'utf8',timeout,maxBuffer,stdio:['ignore','pipe','ignore']});
  const info=run('pdfinfo',[file],10000,100000),count=Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1]);check(count>0&&count<=1200,'PDFINFO_COUNT');
  return pdfSegments(run('pdftotext',['-layout',file,'-'],15000,8000000),date,day,count);
 }finally{if(temp)rmSync(temp,{recursive:true,force:true})}
}
export function pageScope(p,targets){
 const pages=p.segments.flatMap(x=>x.pages),unique=new Set(pages),allHeadersVerified=p.segments.length===1&&p.duplicatedPages.length===0&&p.issues.length===0&&pages.length===p.headers&&unique.size===pages.length&&pages.every((v,i)=>v===p.firstPrintedPage+i);
 const locatorCoverage=targets.map(t=>({key:t.key,publisherPage:t.detailPage,inVerifiedPrintedRange:allHeadersVerified&&unique.has(+t.detailPage)}));
 return {segments:p.segments.length,headers:p.headers,firstPrintedPage:p.firstPrintedPage,lastPrintedPage:pages.at(-1)??null,duplicatePages:p.duplicatedPages,issues:p.issues,allHeadersVerified,locatorCoverage,priorWholeBatchGate:allHeadersVerified&&locatorCoverage.every(x=>x.inVerifiedPrintedRange)};
}
function normalize(parsed){
 const transformations=[],segments=parsed.segments.map(seg=>({...seg,blocks:seg.blocks.flatMap((b,i)=>{const parts=splitInlineHeading(b);if(!parts)return [b];transformations.push({originalIndex:i,page:b.page,sha256:sha(b.s),original:b.s,parts:parts.map(x=>x.s)});return parts})}));return {parsed:{...parsed,segments},transformations};
}
const refs=s=>[...new Set([...s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d{1,5})\b/gi)].map(m=>m[1].toUpperCase()+'F'+Number(m[2])))];
function context(parsed,roll,bill){
 const [id,i]=roll.rollId.split(':').map(Number),a=parsed.segments.find(s=>s.id===id)?.blocks;
 check(a&&a[i]?.page===roll.firstPrintedPage&&(a[i].s===roll.question||a[i].s.startsWith(roll.question+' ')),'ROLL_LOCATOR');
 const w=a.slice(Math.max(0,i-1200),i).map((b,k)=>({...b,index:Math.max(0,i-1200)+k}));
 const all=w.filter(b=>refs(b.s).length).map(b=>({page:b.page,index:b.index,text:b.s.slice(0,500),sha256:sha(b.s),bills:refs(b.s)}));
 const anchor=all.filter(b=>b.bills.length===1&&b.bills[0]===bill).at(-1)??null;
 const chain=anchor?w.filter(b=>b.index>=anchor.index):[];
 const actions=chain.filter(b=>/\b(?:moved|offered an amendment|point of order|appealed the decision|reported to the House|read for the third time|placed upon its|not adopted|was adopted|was passed|not passed)\b/i.test(b.s)).map(b=>({page:b.page,text:b.s.slice(0,500),sha256:sha(b.s)}));
 const questions=chain.filter(b=>/^The (?:question|vote) (?:was taken|recurred)/.test(b.s)).map(b=>({page:b.page,text:b.s.slice(0,500),sha256:sha(b.s)}));
 return {nearestBillReference:all.at(-1)??null,anchor,anchorCandidates:all.filter(b=>b.bills.includes(bill)).slice(-8),chainLength:chain.length,chainSha256:chain.length?sha(chain.map(b=>b.page+':'+b.s).join('\n')):null,otherBillReferences:[...new Set(chain.flatMap(b=>refs(b.s)))].filter(x=>x!==bill),actions:actions.slice(-24),questions:questions.slice(-12),truncatedActions:actions.length>24,truncatedQuestions:questions.length>12};
}

// Only the previously documented conflict may be inspected this way. Preserve
// literal blocks between exact roster headings, never treat them as valid votes.
export function conflictEvidence(parsed){
 const a=parsed.segments[0]?.blocks??[],hits=a.map((b,i)=>({b,i})).filter(({b})=>b.page===12416&&/67 yeas and 63 nays as follows:$/.test(b.s));
 if(hits.length!==1)return {status:'HOLD_CONFLICT_DIAGNOSTIC_UNAVAILABLE',tallyMarkerCount:hits.length};
 const {b,i}=hits[0],window=a.slice(i,Math.min(a.length,i+350)).filter(x=>x.page<=12417);
 const yesAt=window.findIndex(x=>x.s==='Those who voted in the affirmative were:'),noAt=window.findIndex(x=>x.s==='Those who voted in the negative were:'),end=window.findIndex(x=>/^So it was the judgment of the House\b/.test(x.s));
 if(!(yesAt>=0&&noAt>yesAt&&end>noAt))return {status:'HOLD_CONFLICT_DIAGNOSTIC_UNAVAILABLE',questionTally:b.s,headingLocations:[yesAt,noAt,end]};
 const lists=[window.slice(yesAt+1,noAt),window.slice(noAt+1,end)].map(xs=>xs.filter(x=>x.s!=='* * *'));
 const names=lists.map(xs=>xs.map(x=>x.s)),dupes=[...new Set(names[0].filter(n=>names[1].includes(n)))];
 return {status:'OFFICIAL_CONFLICT_PRESERVED',questionTally:b.s,printedPages:[12416,window[end].page],statedTally:[67,63],printedListCounts:names.map(x=>x.length),literalLists:lists,duplicateAcrossLists:dupes,munsonInLists:names.map(x=>x.includes('Munson')),outcome:window[end].s,contextSha256:sha(window.slice(0,end+1).map(x=>x.page+':'+x.s).join('\n')),qualification:'Literal PDF list blocks; never repaired or admitted.'};
}
async function main(){
 check(process.argv.length===3&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const group=Number(process.argv[2]),scope=exactScope(group),budget={bytes:0,requests:0,seen:new Set},cache=new Map,results=[],pins=[];
 const get=async u=>{if(!cache.has(u)){try{cache.set(u,{v:await fetchExact(scope,u,budget)})}catch(e){cache.set(u,{e})}}const x=cache.get(u);if(x.e)throw x.e;return x.v};
 const reason=e=>/^[A-Z_]+$/.test(e.message??'')?e.message:'SOURCE_OR_PARSE_UNAVAILABLE';
 for(const {spec:s,targets,known} of scope.batches){
  let parsed,rolls,coverage,pin={group,url:s.url,date:s.date,day:s.day,session:s.session,advertisedBytes:s.bytes,...safe};
  try{
   const raw=await get(s.url);pin={...pin,sha256:raw.sha256,bytes:raw.bytes};
   const p=group===5?isolatedPdf(raw.raw,s.date,s.day):readPdf(raw.raw,s.date,s.day);
   coverage=pageScope(p,targets);pin={...pin,pageScope:coverage};
   check(coverage.allHeadersVerified,'PDF_PRINTED_IDENTITY_SCOPE');
   const n=normalize(p);parsed=n.parsed;const e=extractRolls(parsed);rolls=e.rolls;
   pin={...pin,status:coverage.priorWholeBatchGate?'PARSED':'PARSED_WITH_OUT_OF_RANGE_PUBLISHER_LOCATORS',stages:e.stages,rolls:rolls.length,layoutTransformations:n.transformations};
  }catch(e){pin={...pin,status:'HOLD',reason:reason(e)}}
  pins.push(pin);console.log('MN_FINAL_SOURCE '+JSON.stringify(pin));
  for(const t of targets){
   let row={group,key:t.key,bill:t.bill,choice:t.choice,yeas:t.yeas,nays:t.nays,publisherPage:t.detailPage,date:t.detailDate,detail:t.detail,journal:{url:s.url,sha256:pin.sha256??null,bytes:pin.bytes??null,date:s.date,day:s.day,session:s.session},...safe};
   try{
    const d=await get(t.detail.url),panel=parseFrozenPanel(d.html,t);row={...row,panel};
    check(rolls&&parsed,'JOURNAL_NOT_PARSED');
    check(coverage.locatorCoverage.find(x=>x.key===t.key)?.inVerifiedPrintedRange,'PUBLISHER_LOCATOR_OUTSIDE_VERIFIED_PDF');
    if(t.conflict){row={...row,status:'HOLD_OFFICIAL_CONFLICT',conflictEvidence:conflictEvidence(parsed)}}
    else {const a=assessExact(t,panel,rolls,known),contexts=a.rosterMatches.map(x=>({rollId:x.rollId,context:context(parsed,x,t.bill)}));row={...row,...a,contexts}}
   }catch(e){row={...row,status:t.conflict?'HOLD_OFFICIAL_CONFLICT':'HOLD_DIAGNOSTIC',reason:reason(e)}}
   results.push(row);
  }
 }
 // Explicit selected-roll collision check across this group. Never reuse a
 // single member/roll for two distinct publisher event keys.
 for(const row of results.filter(x=>x.selected)){const member=row.key.split(':')[0];if(results.filter(x=>x.selected&&x.key.split(':')[0]===member&&x.journal.url===row.journal.url&&x.selected.rollId===row.selected.rollId).length!==1){row.status='HOLD_SELECTED_ROLL_COLLISION';row.selected=null}}
 for(const row of results)console.log('MN_FINAL_ROW '+JSON.stringify(row));
 check(results.length===scope.count&&new Set(results.map(x=>x.key)).size===scope.count&&budget.requests<=scope.maxRequests&&budget.bytes<=scope.maxBytes,'ACCOUNTING');
 const counts={};for(const x of results)counts[x.status]=(counts[x.status]??0)+1;
 console.log('MN_FINAL_SUMMARY '+JSON.stringify({group,targets:scope.count,counts,requests:budget.requests,bytes:budget.bytes,pdfSources:pins.length,parsedPdfs:pins.filter(x=>x.status.startsWith('PARSED')).length,rawBodiesRetained:0,newVotesInserted:0,...safe}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Finite baseline research failed closed:',e.message);process.exitCode=1});

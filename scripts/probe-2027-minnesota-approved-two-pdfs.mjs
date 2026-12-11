// #1697: finite 22-key public research only; independent authorization #1698 comment 7632385554, exact proposal a91c5c6.
// No credentials, archive operation, original retention, admission, or generic cap changes.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {readPdf,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,compatible} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
const root='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,m)=>{if(!x)throw Error(m)};
const M=1048576, TOTAL=5988457;
const specs=Object.freeze([
  {
    "url": "https://www.house.mn.gov/cco/journals/2021-22/J0422045.pdf",
    "date": "2021-04-22",
    "day": 45,
    "session": "257",
    "bytes": 3027360,
    "cap": 3027360,
    "keys": 13
  },
  {
    "url": "https://www.house.mn.gov/cco/journals/2021-22/J0504102.pdf",
    "date": "2022-05-04",
    "day": 102,
    "session": "257",
    "bytes": 2129843,
    "cap": 2129843,
    "keys": 9
  }
].map(Object.freeze));
const details=Object.freeze([
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF0729",
    "bytes": 93430,
    "sha256": "337e1dc3dc5866991a92ee683dd3172d64d7ac81b17fe0a885cdd91c2c2b9f51"
  },
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF0991",
    "bytes": 93422,
    "sha256": "34a6e1b84b290d3bff573bc39e03e18ca630d421cb0fa68e8f8186beb3244ecd"
  },
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF3669",
    "bytes": 93320,
    "sha256": "cccab7ddf67281988dce1ddc2e751f19fa07c3e94c2e67ddd938b0d7032e205a"
  },
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=SF0958",
    "bytes": 99361,
    "sha256": "5ff17942a4d347fe1e874e2d2477d6d4c62731b4ef860dd08f0dae8e23976880"
  },
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=SF0959",
    "bytes": 122923,
    "sha256": "1c76080cd4b028877f51fa2e97bcf85d7dcd0649c8a6d549420544e810726533"
  },
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=SF0970",
    "bytes": 200022,
    "sha256": "b20f0732b897daee80b6d805c90c0fda6861214a62b74961efa0bdbb5035b26f"
  },
  {
    "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=SF4091",
    "bytes": 128776,
    "sha256": "1517a84333e08b884fff698bb894792a77cb9f40b88415920d5c56da090724d0"
  }
].map(Object.freeze));
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,newStrongPromotion:false,activationAllowed:false,independentReviewRequired:true};
export function exactScope(){
 const proposalPath=root+'2027-minnesota-next-two-baseline-metadata-result-20261211.json';
 const raw=readFileSync(proposalPath),blob=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
 check(blob==='a91c5c615bea762efcf77db750579e86c3c0c753','APPROVED_PROPOSAL_BLOB');
 const p=JSON.parse(raw).proposedResearch,b=read('2027-minnesota-baseline-acceptance-crosswalk-20261207'),c=read('2027-minnesota-residual-candidate-census-v6-20261211'),h=read('2027-minnesota-residual-baseline-priority-handoff-20261211');
 const routes=buildQueue().targets;
 check(p.maxRequests===9&&p.maxTotalBodyBytes===TOTAL&&p.archiveCapBytes===2*M&&p.bodyRetentionAllowed===false&&p.journalRequests.length===2&&p.detailPins.length===7&&b.rows.length===533&&c.rows.length===3042,'MANIFEST_SCOPE');
 const batches=specs.map((s,i)=>{
  const j=p.journalRequests[i],html=s.url.replace(/\.pdf$/,'.htm'),r=routes.find(x=>x.htmlUrl===html),hr=h.routes.find(x=>x.journalHtmlUrl===html);
  check(j.journalUrl===s.url&&j.legislativeDate===s.date&&j.expectedBytes===s.bytes&&j.maxBytes===s.cap&&j.bodySha256===null&&j.baselineKeys.length===s.keys&&r?.date===s.date&&r.day===s.day&&hr?.legislativeDate===s.date,'ROUTE_SCOPE');
  const targets=j.baselineKeys.map(key=>{
   const t=b.rows.find(y=>y.key===key),cr=c.rows.find(y=>y.key===key),pr=hr.rows.find(y=>y.key===key),pin=p.detailPins.find(y=>y.choiceKeys.includes(key)),d=details.find(y=>y.url===pin?.url);
   check(t&&cr?.disposition==='SIZE_CAP_HOLD'&&cr.route===html&&pr&&pin&&d&&pin.bytes===d.bytes&&pin.sha256===d.sha256&&pin.independentlyClearedReceipt?.bodyBytes===d.bytes&&pr.detail.url===d.url&&pr.detail.sha256===d.sha256&&pr.detail.bytes===d.bytes&&pr.detail.independentlyClearedReceipt?.receiptSha256===pin.independentlyClearedReceipt.receiptSha256&&t.priorDetailSha256===d.sha256&&t.sourceUrl===d.url&&t.detailDate===s.date&&t.detailPage===pr.printedPage&&key.split(':')[1]===s.session&&r.targets.some(y=>y.lrlId+':'+y.eventKey===key),'FROZEN_TUPLE');
   return {...t,lrlId:key.split(':')[0],eventKey:key.split(':').slice(1).join(':'),bill:key.split(':')[2],detail:d,classification:pr.classification};
  });
  return {spec:s,targets,known:r.targets};
 });
 const keys=batches.flatMap(x=>x.targets.map(t=>t.key)),dkeys=p.detailPins.flatMap(x=>x.choiceKeys);
 check(keys.length===22&&new Set(keys).size===22&&dkeys.length===22&&new Set(dkeys).size===22&&dkeys.every(k=>keys.includes(k))&&new Set(batches.flatMap(x=>x.targets.map(t=>t.detail.url))).size===7&&[...specs,...details].reduce((n,s)=>n+s.bytes,0)===TOTAL,'EXACT_SCOPE');
 return batches;
}
// Only the hard-coded nine URLs are accepted. PDF content length must exactly
// match measured HEAD; for detail HTML require exact body length and known SHA.
// An aborted/failed download still consumes the aggregate budget.
export async function fetchExact(url,budget,fetcher=fetch){
 const pdf=specs.find(x=>x.url===url),d=details.find(x=>x.url===url),s=pdf??d;
 check(s&&Number.isInteger(budget.bytes)&&budget.bytes>=0&&Number.isInteger(budget.requests)&&budget.requests<9&&budget.bytes+s.bytes<=TOTAL,'SOURCE_OR_BUDGET_SCOPE');
 const max=Math.min(pdf?pdf.cap:2*M,TOTAL-budget.bytes,s.bytes);
 check(max===s.bytes,'SOURCE_CAP');
 budget.requests++;
 const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:pdf?'application/pdf':'text/html','accept-encoding':'identity','user-agent':'VotePredict/2.0 approved bounded historical source research'},signal:AbortSignal.timeout(20000)});
 const mime=(r.headers.get('content-type')??'').split(';')[0].trim().toLowerCase(),encoding=(r.headers.get('content-encoding')??'identity').trim().toLowerCase(),length=r.headers.get('content-length');
 if(r.status!==200||r.url!==url||!r.body||r.redirected||encoding!=='identity'||mime!==(pdf?'application/pdf':'text/html')||(!/^\d+$/.test(length??'')||Number(length)!==s.bytes)){
  await r.body?.cancel();throw Error('HTTP_IDENTITY_LENGTH_DRIFT');
 }
 const reader=r.body.getReader(),chunks=[];let n=0;
 try{for(;;){const v=await reader.read();if(v.done)break;n+=v.value.length;budget.bytes+=v.value.length;if(n>max||budget.bytes>TOTAL){await reader.cancel();throw Error('STREAM_CAP')};chunks.push(v.value)}}
 finally{reader.releaseLock()}
 check(n===s.bytes,'BODY_LENGTH_DRIFT');
 const raw=Buffer.concat(chunks),digest=sha(raw);
 if(pdf){check(raw.subarray(0,5).toString('ascii')==='%PDF-','PDF_MAGIC');return {raw,sha256:digest,bytes:n}}
 check(digest===d.sha256,'DETAIL_HASH_DRIFT');
 const ct=r.headers.get('content-type')??'',prefixText=raw.subarray(0,8192).toString('latin1'),enc=(/charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(ct)?.[1]??/<meta\b[^>]*charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(prefixText)?.[1]??'utf-8').toLowerCase();
 check(['utf-8','utf8','windows-1252','iso-8859-1'].includes(enc),'DETAIL_ENCODING');
 return {html:new TextDecoder(enc==='iso-8859-1'?'windows-1252':enc,{fatal:true}).decode(raw),sha256:digest,bytes:n};
}
// Scope-local layout normalization, only splitting an unambiguous complete
// printed question/tally followed by affirmative heading. No inferred names,
// no changes to the shared parser; preserve a digest of every original block.
export function splitInlineHeading(block){
 const m=/^(The (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\. There (?:were|was) (\d{1,3}) yeas? and (\d{1,3}) nays? as follows:) Those who voted in the affirmative were:$/.exec(block.s);
 if(!m||+m[2]+ +m[3]<1||+m[2]+ +m[3]>134)return null;
 return [{page:block.page,s:m[1]},{page:block.page,s:'Those who voted in the affirmative were:'}];
}
function normalize(parsed){
 const transformations=[];
 const segments=parsed.segments.map(seg=>({...seg,blocks:seg.blocks.flatMap((b,i)=>{
  const parts=splitInlineHeading(b);if(!parts)return [b];
  transformations.push({originalIndex:i,page:b.page,sha256:sha(b.s),original:b.s,parts:parts.map(x=>x.s)});
  return parts;
 })}));
 return {parsed:{...parsed,segments},transformations};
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
export function assessExact(t,panel,rolls,known){
 const same=rolls.filter(r=>r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&r.canonicalRosterSha256===panel.canonicalRosterSha256);
 const onPage=same.filter(r=>+t.detailPage>=r.firstPrintedPage&&+t.detailPage<=r.lastPrintedPage);
 const semantic=onPage.filter(r=>r.bill===t.bill&&compatible(panel,r).match);
 const other=semantic.length===1?known.filter(x=>x.lrlId===t.lrlId&&x.eventKey!==t.eventKey&&x.bill===t.bill&&x.choice===t.choice&&x.yeas===t.yeas&&x.nays===t.nays&&+x.journalPage>=semantic[0].firstPrintedPage&&+x.journalPage<=semantic[0].lastPrintedPage):[];
 // A strict candidate still requires independent review; ambiguities are held.
 const candidate=semantic.length===1&&onPage.length===1&&other.length===0;
 return {status:candidate?'EXACT_ROSTER_CONTEXT_REVIEW_CANDIDATE':same.length?'HOLD_ROSTER_CONTEXT_OR_LOCATOR':'HOLD_NO_FULL_ROSTER_MATCH',fullRosterCount:same.length,pageMatchCount:onPage.length,semanticCount:semantic.length,competingKeys:other.map(x=>x.lrlId+':'+x.eventKey),selected:candidate?semantic[0]:null,rosterMatches:same.map(r=>({...r,semantic:compatible(panel,r)}))};
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const batches=exactScope(),budget={bytes:0,requests:0},cache=new Map,results=[],pins=[];
 const get=async u=>{if(!cache.has(u)){try{cache.set(u,{v:await fetchExact(u,budget)})}catch(e){cache.set(u,{e})}}const x=cache.get(u);if(x.e)throw x.e;return x.v};
 const reason=e=>/^[A-Z_]+$/.test(e.message??'')?e.message:'SOURCE_OR_PARSE_UNAVAILABLE';
 for(const {spec:s,targets,known} of batches){
  let parsed,rolls,transforms=[],pin={url:s.url,date:s.date,day:s.day,session:s.session,advertisedBytes:s.bytes,cap:s.cap,...safe};
  try{
   const raw=await get(s.url);pin={...pin,sha256:raw.sha256,bytes:raw.bytes};
   const p=readPdf(raw.raw,s.date,s.day);
   check(p.segments.length===1&&p.duplicatedPages.length===0&&p.issues.length===0&&targets.every(t=>+t.detailPage>=p.firstPrintedPage&&+t.detailPage<p.firstPrintedPage+p.headers),'PDF_PAGE_SCOPE');
   const n=normalize(p);parsed=n.parsed;transforms=n.transformations;
   const e=extractRolls(parsed);rolls=e.rolls;
   pin={...pin,status:'PARSED',firstPrintedPage:p.firstPrintedPage,pageCount:p.headers,lastPrintedPage:p.firstPrintedPage+p.headers-1,stages:e.stages,rolls:rolls.length,layoutTransformations:transforms};
  }catch(e){pin={...pin,status:'HOLD',reason:reason(e)}}
  pins.push(pin);console.log('MN_NEXT_PDF_SOURCE '+JSON.stringify(pin));
  for(const t of targets){
   const base={key:t.key,bill:t.bill,choice:t.choice,yeas:t.yeas,nays:t.nays,publisherPage:t.detailPage,date:t.detailDate,classification:t.classification,detail:t.detail,journal:{url:s.url,sha256:pin.sha256??null,bytes:pin.bytes??null,date:s.date,day:s.day,session:s.session},...safe};
   let row=base;
   try{
    const d=await get(t.detail.url),panel=parseFrozenPanel(d.html,t);row={...row,panel};
    check(rolls&&parsed,'JOURNAL_NOT_PARSED');
    const a=assessExact(t,panel,rolls,known),contexts=a.rosterMatches.map(x=>({rollId:x.rollId,context:context(parsed,x,t.bill)}));
    row={...row,...a,contexts};
   }catch(e){row={...row,status:'HOLD_DIAGNOSTIC',reason:reason(e)}}
   results.push(row);console.log('MN_NEXT_PDF_ROW '+JSON.stringify(row));
  }
 }
 check(results.length===22&&new Set(results.map(x=>x.key)).size===22&&budget.requests<=9&&budget.bytes<=TOTAL,'ACCOUNTING');
 const counts={};for(const x of results)counts[x.status]=(counts[x.status]??0)+1;
 console.log('MN_NEXT_PDF_SUMMARY '+JSON.stringify({targets:22,counts,requests:budget.requests,bytes:budget.bytes,pdfSources:pins.length,parsedPdfs:pins.filter(x=>x.status==='PARSED').length,rawBodiesRetained:0,newVotesInserted:0,...safe}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Approved two-PDF probe failed closed:',e.message);process.exitCode=1});

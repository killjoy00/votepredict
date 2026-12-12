// #1697 finite keyless source research: five exact layout/context holds and
// metadata only for the top three size-held journal routes. No acquisition.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { capture } from './probe-2027-minnesota-targeted-journal-questions.mjs';
import { readPdf, fetchPdf, extractRolls } from './probe-2027-minnesota-journal-recovery.mjs';
import { parseFrozenPanel, compatible } from './probe-2027-minnesota-journal-ambiguity.mjs';

const root='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const assert=(v,m)=>{if(!v)throw Error(m)};
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,newStrongPromotion:false,activationAllowed:false};
const scope=[
 {key:'15496:257:HF1065:2021-04-19:5618:16',q:'The question was taken on the Kresha amendment and the roll was called.',anchor:/^Kresha (?:moved|offered|requested).{0,160}H\. F\. No\. 1065\b/i},
 {key:'15496:257:HF3438:2022-04-25:11170:2',q:'The question was taken on the Green amendment and the roll was called.',anchor:/^Green moved to amend H\. F\. No\. 3438\b/i,inline:true},
 {key:'15496:257:HF4293:2022-04-26:11473:6',q:'The question was taken on the Petersburg amendment and the roll was called.',anchor:/^Petersburg moved to amend H\. F\. No\. 4293\b/i,inline:true},
 {key:'15496:257:HF4293:2022-04-26:11479:10',q:'The question was taken on the Olson, B., motion and the roll was called.',anchor:/^Olson, B\., moved that H\. F\. No\. 4293\b/i},
 {key:'15496:257:SF2677:2022-04-29:12455:7',q:'The question was taken on the repassage of the bill and the roll was called.',anchor:/^Pelowski moved that the report of the Conference Committee on S\. F\. No\. 2677\b/i,inline:true,preamble:'The bill was read for the third time, as amended by Conference, and placed upon its repassage. '}
];
const err=e=>String(e?.message??'error').slice(0,180);
const pinned=(raw,hash,bytes)=>assert(raw.length===bytes&&sha(raw)===hash,'SOURCE_PIN_DRIFT');
const pinOK=(u,h,b)=>/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=\d+&BillNumber=[HS][FCR]\d+|cco\/journals\/[a-z0-9-]+\/[a-z0-9_.-]+\.pdf)$/i.test(u)&&/^[a-f0-9]{64}$/.test(h)&&Number.isInteger(b)&&b>0&&b<=2097152;
const splitBlock=(block,s,yeas,nays)=>{
 const count=' There were '+yeas+' yeas and '+nays+' nays as follows:';
 const expected=(s.preamble??'')+s.q+count+(s.inline?' Those who voted in the affirmative were:':'');
 if(block.s!==expected)return null;
 const parts=[...(s.preamble?[s.preamble.trim()]:[]),s.q+count,...(s.inline?['Those who voted in the affirmative were:']:[])];
 return parts.map(x=>({page:block.page,s:x}));
};
const selftest=()=>{
 const x={q:'The question was taken on the Green amendment and the roll was called.',inline:true};
 const t={page:11170,s:x.q+' There were 62 yeas and 69 nays as follows: Those who voted in the affirmative were:'};
 assert(splitBlock(t,x,62,69).length===2,'INLINE_SELFTEST');
 assert(splitBlock(t,x,62,67)===null,'TALLY_NEGATIVE_CONTROL');
 assert(splitBlock({...t,s:'Different '+t.s},x,62,69)===null,'QUESTION_NEGATIVE_CONTROL');
};
async function layout(){
 selftest();
 const review=read('2027-minnesota-baseline-residual-review-20261210');
 const prior=read('2027-minnesota-baseline-residual-replay-20261210-shard-1');
 assert(review.runId===48706403043&&prior.runId===48706403043,'REPLAY_PIN');
 const held=review.rows.filter(x=>x.disposition==='HOLD_TARGETED_LAYOUT_OR_CONTEXT');
 assert(held.length===5&&new Set(held.map(x=>x.key)).size===5&&scope.every(s=>held.some(x=>x.key===s.key)),'FROZEN_SCOPE');
 const entries=scope.map(s=>{
  const h=held.find(x=>x.key===s.key),t=prior.rows.find(x=>x.key===s.key);
  assert(t&&t.detailSourceUrl===h.detail.url&&t.detailBodySha256===h.detail.sha256&&t.detailBodyBytes===h.detail.bytes&&t.journal.url===h.journal.url&&t.journal.sha256===h.journal.sha256&&t.journal.bytes===h.journal.bytes&&t.journal.format==='pdf','FROZEN_ROW');
  assert(pinOK(h.detail.url,h.detail.sha256,h.detail.bytes)&&pinOK(h.journal.url,h.journal.sha256,h.journal.bytes),'PIN_SCOPE');
  return {s,h,t};
 });
 const pins=new Map();
 for(const {h} of entries)for(const p of [h.detail,h.journal]){
  if(pins.has(p.url))assert(pins.get(p.url).sha256===p.sha256&&pins.get(p.url).bytes===p.bytes,'PIN_CONFLICT');
  pins.set(p.url,p);
 }
 assert(pins.size===8&&[...pins.values()].reduce((n,p)=>n+p.bytes,0)<=33554432,'SHARD_BUDGET');
 const budget={bytes:0,requests:0,started:Date.now()},cache=new Map(),results=[];
 async function get(p,format){
  if(!cache.has(p.url)){try{
   assert(Date.now()-budget.started<180000,'TIME_BUDGET');
   const v=format==='pdf'?{raw:await fetchPdf(p.url,budget)}:await capture(p.url,budget);
   pinned(v.raw,p.sha256,p.bytes);cache.set(p.url,{v});
  }catch(e){cache.set(p.url,{e})}}
  const c=cache.get(p.url);if(c.e)throw c.e;return c.v;
 }
 for(const {s,h,t} of entries){
  const base={key:s.key,priorRunId:prior.runId,detail:h.detail,journal:h.journal,expectedPage:t.detailPage,expectedChoice:t.choice,expectedTally:[t.yeas,t.nays],...safe};
  try{
   const d=await get(h.detail,'html'),panel=parseFrozenPanel(d.html,t);
   for(const f of ['ordinal','description','amendment','canonicalRosterSha256','namedListSha256'])assert(panel[f]===t.panel[f],'PANEL_DRIFT');
   const raw=await get(h.journal,'pdf'),parsed=readPdf(raw.raw,h.journal.date,h.journal.day);
   assert(parsed.segments.length===1&&parsed.duplicatedPages.length===0,'PDF_IDENTITY');
   const original=parsed.segments[0].blocks,page=Number(t.detailPage),matches=[];
   for(let i=0;i<original.length;i++)if(original[i].page===page){const parts=splitBlock(original[i],s,t.yeas,t.nays);if(parts)matches.push({i,parts})}
   assert(matches.length===1,'QUESTION_BLOCK_NOT_UNIQUE');
   const {i,parts}=matches[0];
   const priorBlocks=original.slice(0,i),anchorIndex=priorBlocks.findLastIndex(b=>s.anchor.test(b.s));
   const anchor=anchorIndex>=0?priorBlocks[anchorIndex]:null;
   const chain=anchor?priorBlocks.slice(anchorIndex):[];
   const competingProceedings=chain.filter(b=>/^[A-Z][\p{L}, .'-]+ (?:moved to amend|offered an amendment to|moved that) (?:H|S)\. F\. No\./u.test(b.s)).map(b=>({page:b.page,text:b.s.slice(0,300)})).slice(0,40);
   const interveningQuestions=chain.filter(b=>/^The (?:question|vote) (?:was taken|recurred)/.test(b.s)).map(b=>({page:b.page,text:b.s.slice(0,300)})).slice(0,40);
   const blocks=[...original.slice(0,i),...parts,...original.slice(i+1)];
   const transformed={...parsed,segments:[{...parsed.segments[0],blocks}]};
   const rolls=extractRolls(transformed).rolls;
   const matchesExact=rolls.filter(r=>r.firstPrintedPage===page&&r.question===s.q&&r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&r.canonicalRosterSha256===panel.canonicalRosterSha256);
   const context={anchor:anchor?{page:anchor.page,text:anchor.s.slice(0,800),sha256:sha(anchor.s)}:null,chainBlocks:chain.length,chainSha256:chain.length?sha(chain.map(b=>b.page+':'+b.s).join('\n')):null,competingProceedings,interveningQuestions};
   const evidence=matchesExact.map(r=>({...r,semantic:compatible(panel,r)}));
   // Local original block evidence permits targeted human inspection if the
   // conservative parser still holds; never use a competing same-tally roll.
   const window=original.slice(i,Math.min(i+160,original.length));
   let end=window.findIndex((b,j)=>j>0&&/^(?:The (?:bill|motion|amendment|resolution|report)\b.{0,300}(?:prevailed|adopted|passed|repassed|not prevail|not adopted|agreed to))\b/i.test(b.s));
   const local=window.slice(0,end>=0?end+1:Math.min(window.length,150)).map(b=>({page:b.page,text:b.s.slice(0,260)}));
   results.push({...base,panel,originalQuestionBlock:{page:original[i].page,text:original[i].s,sha256:sha(original[i].s)},targetedSplit:parts.map(b=>b.s),context,matchesExact:evidence,localOriginalBlocks:evidence.length===1&&anchor?undefined:local,status:evidence.length===1&&anchor?'EXACT_ROSTER_CONTEXT_REVIEW_REQUIRED':'HOLD_REVIEW_REQUIRED'});
  }catch(e){results.push({...base,status:'HOLD_DIAGNOSTIC',reason:err(e)})}
 }
 for(const r of results)console.log('MN_LAYOUT_ROW '+JSON.stringify(r));
 assert(results.length===5&&new Set(results.map(r=>r.key)).size===5,'ACCOUNTING');
 console.log('MN_LAYOUT_SUMMARY '+JSON.stringify({targets:5,reviewable:results.filter(r=>r.status==='EXACT_ROSTER_CONTEXT_REVIEW_REQUIRED').length,held:results.filter(r=>r.status!=='EXACT_ROSTER_CONTEXT_REVIEW_REQUIRED').length,distinctRequests:cache.size,bytes:budget.bytes,...safe}));
}
async function metadata(){
 const a=read('2027-minnesota-top-three-size-bound-official-status-discovery-20261210');
 assert(a.summary.routes===3&&a.summary.baselineKeys===91&&a.routes.length===3&&a.statusObservations.length===4,'METADATA_SCOPE');
 const expected=['J0421044','J0416040','J0425041'];
 const urls=a.routes.flatMap((r,i)=>{
  assert(r.htmlUrl.endsWith('/'+expected[i]+'.htm')&&r.pdfUrl.endsWith('/'+expected[i]+'.pdf'),'ROUTE_ORDER');return [r.htmlUrl,r.pdfUrl];
 });
 assert(new Set(urls).size===6,'HEAD_SCOPE');
 for(const u of urls){
  try{
   assert(/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/(?:2021-22|2019-20)\/J\d+\.(?:htm|pdf)$/.test(u),'HEAD_URL');
   const r=await fetch(u,{method:'HEAD',redirect:'manual',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded source metadata research','accept-encoding':'identity'},signal:AbortSignal.timeout(10000)});
   const len=r.headers.get('content-length');
   console.log('MN_SIZE_HEAD '+JSON.stringify({url:u,status:r.status,responseUrl:r.url,contentLength:len&&/^\d+$/.test(len)?Number(len):null,contentType:r.headers.get('content-type'),contentEncoding:r.headers.get('content-encoding'),acceptRanges:r.headers.get('accept-ranges'),location:r.headers.get('location'),qualification:'Header metadata only; not a source body fingerprint or proof of decoded body size.',...safe}));
   await r.body?.cancel();
  }catch(e){console.log('MN_SIZE_HEAD '+JSON.stringify({url:u,status:'HOLD',reason:err(e),...safe}))}
 }
 const budget={bytes:0,requests:0,started:Date.now()};
 const statusUrls=[
 'https://www.revisor.mn.gov/bills/92/2021/0/SF/970/?body=Senate&list=open',
 'https://www.revisor.mn.gov/bills/92/2021/0/SF/972/?body=House',
 'https://www.revisor.mn.gov/bills/92/2021/0/HF/1952/?body=house',
 'https://www.revisor.mn.gov/bills/91/2019/0/HF/2125/?body=house'
 ];
 for(let i=0;i<statusUrls.length;i++){
  const u=statusUrls[i],x=a.statusObservations[i];assert(x.statusUrl===u,'STATUS_SCOPE');
  try{
   const v=await capture(u,budget),html=v.html;
   // Identify the explicit status entry in a bounded visible-text window.
   const plain=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ');
   const date=x.actionDate.slice(5,7)+'/'+x.actionDate.slice(8,10)+'/'+x.actionDate.slice(0,4),needle='Bill was passed as amended',windows=[];
   for(let at=plain.indexOf(needle);at>=0;at=plain.indexOf(needle,at+needle.length)){
    const w=plain.slice(Math.max(0,at-140),at+240);
    if(w.includes(date)&&new RegExp('pg\\.\\s*'+x.actionPage+'\\b').test(w)&&new RegExp('\\b'+x.yeas+'\\s*-\\s*'+x.nays+'\\b').test(w))windows.push(w);
   }
   console.log('MN_STATUS_PIN '+JSON.stringify({bill:x.bill,url:u,sha256:sha(v.raw),bytes:v.raw.length,matchingStatusWindows:windows.slice(0,4),status:windows.length?'PINNED_CORROBORATION_ONLY':'PINNED_BODY_CONTEXT_REVIEW_REQUIRED',...safe}));
  }catch(e){console.log('MN_STATUS_PIN '+JSON.stringify({bill:x.bill,url:u,status:'HOLD',reason:err(e),...safe}))}
 }
 console.log('MN_METADATA_SUMMARY '+JSON.stringify({headRequests:6,statusRequests:4,rawBodiesRetained:0,statusBodyBytes:budget.bytes,...safe}));
}
assert(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
const mode=process.argv[2];
assert(mode==='layout'||mode==='metadata','MODE');
(mode==='layout'?layout():metadata()).catch(e=>{console.error(err(e));process.exitCode=1});

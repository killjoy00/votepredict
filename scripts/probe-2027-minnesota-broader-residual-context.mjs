// #1697: new exact pinned residual context and layout diagnostic, nonbaseline only.
// No oversized body, protected operation, retention or serving access.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {htmlSegments,readPdf,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,compatible} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {fetchExact} from './probe-2027-minnesota-final-baseline-groups.mjs';
import {splitInlineHeading} from './probe-2027-minnesota-approved-two-pdfs.mjs';
const root='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,m)=>{if(!x)throw Error(m)};
const key=t=>t.lrlId+':'+t.eventKey;
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,activationAllowed:false,newStrongPromotion:false,independentReviewRequired:true};
const cap=2097152;
const excluded=new Set(['15393:239:HF1777:2014-03-06:6891:3','15393:239:HF630:2013-04-23:3824:12','15393:239:HF956:2013-05-07:4376:12']);
const inputs=[
 ['2027-minnesota-residual-candidate-census-v10-20261211','379a191e678802eb066e418b597212dd5b9d6847'],
 ['2027-minnesota-broad-replay-results-20261207-part-01','cb5fec27b8415eff72bd60d5cee0c7972cc8d8c5'],
 ['2027-minnesota-broad-replay-results-20261207-part-02','942e15efa0bf99bdd9c484f46f2ae49fc0cc4ea0'],
 ['2027-minnesota-broad-replay-results-20261207-part-03','c5b9511e696c7a4d88c7fe27fcc4cdff65edd257'],
 ['2027-minnesota-recovered-roster-replay-results-20261207-part-01','fd0436a608a178c45b3e81e6a66f34ec9b0d6c8a'],
 ['2027-minnesota-recovered-roster-replay-results-20261207-part-03','a33f44ee898730cb70eafbfef527d04ac68dc60c'],
 ['2027-minnesota-alternate-nonmatch-remaining-recovery-queue-20261210','b99cc78899019077ca15d16d468a88c85d815d1f']
];
function pinned([n,b]){const raw=readFileSync(root+n+'.json');check(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')===b,'INPUT_BLOB');return JSON.parse(raw)}
export function exactScope(){
 const [c,...files]=inputs.map(pinned),old=files.slice(0,5).flatMap((p,i)=>p.rows.map(r=>({...r,proof:{path:root+inputs[i+1][0]+'.json',blob:inputs[i+1][1]}}))),alt=files[5].rows,base=read('2027-minnesota-baseline-acceptance-crosswalk-20261207'),routes=buildQueue().targets,idx=read('2027-minnesota-journal-date-index-20261206').sources.flatMap(x=>x.entries);
 const targets=c.rows.filter(x=>!excluded.has(x.key)&&['PRIOR_REPLAY_UNRESOLVED','HOLD_REPLAY_NONMATCH'].includes(x.disposition)).map(h=>{
  const prior=old.find(r=>key(r)===h.key),a=alt.find(r=>r.key===h.key),j=routes.find(r=>r.targets.some(t=>key(t)===h.key)),t=j?.targets.find(t=>key(t)===h.key);
  check(t&&j&&!base.rows.some(x=>x.key===h.key)&&((h.disposition==='PRIOR_REPLAY_UNRESOLVED'&&prior)||(h.disposition==='HOLD_REPLAY_NONMATCH'&&a)),'TARGET_SCOPE');
  const detail=prior?{url:prior.detailSourceUrl,sha256:prior.detailBodySha256,bytes:prior.detailBodyBytes}:a.detail,journal=prior?{url:prior.journalSourceUrl,sha256:prior.journalBodySha256,bytes:prior.journalBodyBytes}:a.journal;
  for(const p of [detail,journal])check(/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=\d+&BillNumber=[HS]F\d{4}|cco\/journals\/[0-9-]+\/[a-zA-Z0-9_.-]+\.(?:htm|pdf))$/.test(p.url)&&/^[a-f0-9]{64}$/.test(p.sha256)&&Number.isInteger(p.bytes)&&p.bytes>0&&p.bytes<=cap,'PIN_SCOPE');
  check(detail.url===t.sourceUrl&&(!t.bodySha256||t.bodySha256===detail.sha256)&&(!t.bodyBytes||t.bodyBytes===detail.bytes)&&[j.htmlUrl,idx.find(x=>x.htmlUrl===j.htmlUrl)?.pdfUrl].includes(journal.url),'SOURCE_ROUTE');
  if(prior)check(prior.detailDate===t.date&&prior.detailPage===(t.journalPage??null)&&prior.choice===t.choice&&prior.yeas===t.yeas&&prior.nays===t.nays&&prior.bill===t.bill,'PRIOR_TUPLE');
  return {key:h.key,lrlId:t.lrlId,eventKey:t.eventKey,bill:t.bill,detailDate:t.date,detailPage:t.journalPage??null,choice:t.choice,yeas:t.yeas,nays:t.nays,detail:{url:detail.url,sha256:detail.sha256,bytes:detail.bytes},journal:{url:journal.url,sha256:journal.sha256,bytes:journal.bytes,date:j.date,day:j.day,session:t.eventKey.split(':')[0]},known:j.targets,priorDisposition:h.disposition,priorReason:h.reason??a?.reasons??null,priorProof:prior?.proof??{path:root+inputs[6][0]+'.json',blob:inputs[6][1]},priorPanel:prior?.panel??null};
 });
 check(targets.length===82&&new Set(targets.map(t=>t.key)).size===82&&targets.filter(t=>t.priorDisposition==='PRIOR_REPLAY_UNRESOLVED').length===63,'EXACT_TARGETS');
 // Group by journal so one sitting is never split across parallel jobs.
 const js=new Map;for(const t of targets){if(!js.has(t.journal.url))js.set(t.journal.url,[]);js.get(t.journal.url).push(t)}
 const shards=[];let rows=[],pins=new Map;
 const add=(map,p)=>{const old=map.get(p.url);if(old)check(old.sha256===p.sha256&&old.bytes===p.bytes,'PIN_CONFLICT');else map.set(p.url,p)};
 const finish=()=>{if(rows.length){const ps=[...pins.values()];shards.push({targets:rows,pins:ps,maxRequests:ps.length,maxBytes:ps.reduce((n,p)=>n+p.bytes,0)});rows=[];pins=new Map}};
 for(const [url,ts] of [...js].sort((a,b)=>a[0].localeCompare(b[0]))){
  let proposed=new Map(pins);for(const t of ts){add(proposed,t.detail);add(proposed,t.journal)}
  if(proposed.size>16||[...proposed.values()].reduce((n,p)=>n+p.bytes,0)>10000000){finish();proposed=new Map;for(const t of ts){add(proposed,t.detail);add(proposed,t.journal)}}
  check(proposed.size<=16&&[...proposed.values()].reduce((n,p)=>n+p.bytes,0)<=10000000,'SHARD_CAP');
  rows.push(...ts);pins=proposed;
 }finish();
 check(shards.length>0&&shards.length<=16&&shards.reduce((n,s)=>n+s.targets.length,0)===82,'SHARDS');
 return shards;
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

function normalize(parsed){const transformations=[];const segments=parsed.segments.map(seg=>({...seg,blocks:seg.blocks.flatMap((b,i)=>{const parts=splitInlineHeading(b);if(!parts)return [b];transformations.push({segment:seg.id,index:i,page:b.page,sha256:sha(b.s),original:b.s,parts:parts.map(x=>x.s)});return parts})}));return {parsed:{...parsed,segments},transformations};}
// New diagnostic: record exact literal tally/question and roster-layout blocks
// around each relevant tally even when strict extractor cannot produce a roll.
// No inferred vote choices or normalization of names; hashes tie to exact text.
export function layoutEvidence(parsed,t){
 const out=[],p=+t.detailPage,regex=new RegExp('There (?:were|was) '+t.yeas+' yeas? and '+t.nays+' nays? as follows:','i');
 for(const seg of parsed.segments){const a=seg.blocks;for(let i=0;i<a.length;i++){if(!regex.test(a[i].s)||(!Number.isNaN(p)&&p>0&&Math.abs(a[i].page-p)>2))continue;
  const begin=Math.max(0,i-4),window=a.slice(begin,Math.min(a.length,i+155)),end=window.findIndex((b,j)=>j>i-begin&&/^The (?:question|vote) (?:was taken|recurred)/.test(b.s));
  const seq=end>=0?window.slice(0,end):window,headings=seq.map((b,j)=>({j,s:b.s})).filter(x=>/Those who voted in the (?:affirmative|negative) were:/.test(x.s));
  out.push({segment:seg.id,tallyBlockIndex:i,page:a[i].page,headings,blocks:seq.map(b=>({page:b.page,text:b.s.slice(0,800),sha256:sha(b.s)})),truncated:seq.some(b=>b.s.length>800)||end<0&&window.length===159,sequenceSha256:sha(seq.map(b=>b.page+':'+b.s).join('\n'))});
 }}
 return {total:out.length,windows:out.slice(0,4),truncated:out.length>4};
}
export function assess(t,panel,parsed,rolls){
 const same=rolls.filter(r=>r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&r.canonicalRosterSha256===panel.canonicalRosterSha256);
 const on=same.filter(r=>t.detailPage&&+t.detailPage>=r.firstPrintedPage&&+t.detailPage<=r.lastPrintedPage),semantic=on.filter(r=>r.bill===t.bill&&compatible(panel,r).match);
 const comp=semantic.length===1?t.known.filter(x=>key(x)!==t.key&&x.lrlId===t.lrlId&&x.bill===t.bill&&x.choice===t.choice&&x.yeas===t.yeas&&x.nays===t.nays&&(!x.journalPage||(+x.journalPage>=semantic[0].firstPrintedPage&&+x.journalPage<=semantic[0].lastPrintedPage))).map(key):[];
 const clean=parsed.segments.length===1&&parsed.issues.length===0&&parsed.duplicatedPages.length===0,selected=clean&&semantic.length===1&&on.length===1&&comp.length===0?semantic[0]:null;
 // Keep all complete-roster candidates for event-specific review; cap output
 // and flag overflow rather than silently treating a partial set as unique.
 const matches=same.slice(0,25).map(r=>({...r,semantic:compatible(panel,r),context:context(parsed,r,t.bill)}));
 return {status:selected?'EXACT_ROSTER_CONTEXT_REVIEW_CANDIDATE':same.length?'HOLD_CONTEXT_OR_LOCATOR':'HOLD_NO_FULL_ROSTER',sourceIdentityClean:clean,fullRosterCount:same.length,pageMatchCount:on.length,semanticCount:semantic.length,competingKeys:comp,selected,rosterMatches:matches,rosterMatchesTruncated:same.length>25,...(!same.length?{layoutEvidence:layoutEvidence(parsed,t)}:{})};
}
async function main(){
 check(process.argv.length===3&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const shard=Number(process.argv[2]),scopes=exactScope();
 if(!Number.isInteger(shard)||shard<0||shard>=16)throw Error('SHARD_SCOPE');
 if(shard>=scopes.length){console.log('MN_BROADER_RESIDUAL_SUMMARY '+JSON.stringify({shard,targets:0,requests:0,bytes:0,counts:{},rawBodiesRetained:0,...safe}));return}
 const scope=scopes[shard],budget={bytes:0,requests:0,seen:new Set},cache=new Map,parsedCache=new Map,out=[];
 const get=async u=>{if(!cache.has(u)){try{cache.set(u,{v:await fetchExact(scope,u,budget)})}catch(e){cache.set(u,{e})}}const x=cache.get(u);if(x.e)throw x.e;return x.v};
 for(const t of scope.targets){
  let row={key:t.key,bill:t.bill,date:t.detailDate,publisherPage:t.detailPage,choice:t.choice,yeas:t.yeas,nays:t.nays,detail:t.detail,journal:t.journal,priorDisposition:t.priorDisposition,priorReason:t.priorReason,priorProof:t.priorProof,...safe};
  try{
   const d=await get(t.detail.url),panel=parseFrozenPanel(d.html,t);row={...row,panel};if(t.priorPanel)check(JSON.stringify(panel)===JSON.stringify(t.priorPanel),'PRIOR_PANEL_DRIFT');
   if(!parsedCache.has(t.journal.url)){const v=await get(t.journal.url),p=v.raw?readPdf(v.raw,t.journal.date,t.journal.day):htmlSegments(v.html,t.journal.date,t.journal.day),n=normalize(p),e=extractRolls(n.parsed);
    parsedCache.set(t.journal.url,{p:n.parsed,rolls:e.rolls});
    console.log('MN_BROADER_RESIDUAL_SOURCE '+JSON.stringify({shard,url:t.journal.url,sha256:v.sha256,bytes:v.bytes,date:t.journal.date,day:t.journal.day,segments:p.segments.map(x=>({id:x.id,first:x.pages[0],last:x.pages.at(-1),pageCount:x.pages.length})),headers:p.headers,issues:p.issues,duplicates:p.duplicatedPages,stages:e.stages,layoutTransformations:n.transformations,...safe}));
   }
   const {p,rolls}=parsedCache.get(t.journal.url);row={...row,...assess(t,panel,p,rolls)};
  }catch(e){row={...row,status:'HOLD_DIAGNOSTIC',reason:/^[A-Z_]+$/.test(e.message??'')?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'}}
  out.push(row);
 }
 for(const row of out.filter(x=>x.selected)){if(out.filter(y=>y.selected&&y.key.split(':')[0]===row.key.split(':')[0]&&y.journal.url===row.journal.url&&y.selected.rollId===row.selected.rollId).length!==1){row.status='HOLD_SELECTED_ROLL_COLLISION';row.selected=null}}
 for(const x of out)console.log('MN_BROADER_RESIDUAL_ROW '+JSON.stringify(x));
 check(out.length===scope.targets.length&&budget.requests<=scope.maxRequests&&budget.bytes<=scope.maxBytes,'ACCOUNTING');
 const counts={};for(const x of out)counts[x.status]=(counts[x.status]??0)+1;
 console.log('MN_BROADER_RESIDUAL_SUMMARY '+JSON.stringify({shard,targets:out.length,requests:budget.requests,bytes:budget.bytes,counts,rawBodiesRetained:0,...safe}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Broader residual diagnostic failed closed:',e.message);process.exitCode=1});

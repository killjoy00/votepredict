// #1697 authorized 7646186272: 20 separately bounded nonbaseline groups and
// three distinct final baseline diagnostics. No raw retention, admission, or
// strong promotion. The existing shared fetch/parser caps remain unchanged.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {verifyPush} from './1697-finite-push-gate.mjs';
import {exactScope as metadataScope} from './probe-2027-minnesota-broader-size-metadata.mjs';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {readPdf,pdfSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {fetchExact,pageScope} from './probe-2027-minnesota-final-baseline-groups.mjs';
import {splitInlineHeading} from './probe-2027-minnesota-approved-two-pdfs.mjs';
import {assess} from './probe-2027-minnesota-broader-residual-context.mjs';
const root='docs/evaluation/source-proof/';
const check=(v,m)=>{if(!v)throw Error(m)};
const key=t=>t.lrlId+':'+t.eventKey;
const sha=x=>createHash('sha256').update(x).digest('hex');
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,activationAllowed:false,newStrongPromotion:false,independentReviewRequired:true};
const limits=[[108,3,3079551],[100,3,4879044],[72,5,3323416],[51,2,2932700],[20,9,4637594],[19,2,3279399],[19,9,3396236],[19,10,5740189],[17,18,6572739],[16,3,5527960],[16,16,3742708],[13,10,3088087],[11,7,3707445],[8,8,3217192],[7,4,2938775],[6,3,3779007],[5,5,3307215],[4,2,2451056],[3,4,5184469],[2,2,3049278]];
const baselineLimits=[[1,2,4079121],[1,2,2642827],[6,5,11631446]];
export const firstWave=Object.freeze(['b0','b1','b2','g1','g2','g3','g4']);
export const remainingWave=Object.freeze(Array.from({length:16},(_,i)=>'g'+(i+5)));
function pinned(n,blob){const raw=readFileSync(root+n+'.json');check(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')===blob,'INPUT_BLOB');return JSON.parse(raw)}
const pdfOK=u=>/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/[0-9-]+\/J\d+\.pdf$/.test(u);
const detailOK=u=>/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=\d+&BillNumber=[HS]F\d{4}$/.test(u);
const hashOK=h=>/^[a-f0-9]{64}$/.test(h??'');
export function scopes(){
 const p=pinned('2027-minnesota-broader-size-research-proposals-20261211','f6c0f1ab50b91c53642c3f6954ac8418780c48e0');
 const m=metadataScope().packet;
 const c=pinned('2027-minnesota-residual-candidate-census-v11-20261211','ad2bdb6b28b21ff10a7a03deaf5a8169dc6ab36e');
 const b=pinned('2027-minnesota-baseline-acceptance-crosswalk-20261207','4c9a7dcce1fbae7bd39d871aed53042cf04e0c24');
 const f=pinned('2027-minnesota-final-baseline-five-group-reconciliation-20261211','6ee0e9a4e732c751682a5f4a7b936b57715595c7');
 const review=pinned('2027-minnesota-independent-review-unified-index-v11-20261211','a445e2159283cc70b74ab87ee5a7f45b15c03be1'),reviewed=new Set(review.rows.map(x=>x.key));
 check(review.rows.length===407&&reviewed.size===407&&c.rows.filter(x=>x.disposition==='PRIOR_STRONG').length===2044&&review.rows.every(x=>c.rows.some(y=>y.key===x.key&&y.disposition!=='PRIOR_STRONG')),'REVIEW_PARTITION');
 const routes=buildQueue().targets,base=new Map(b.rows.map(x=>[x.key,x])),held=new Map(c.rows.filter(x=>x.disposition!=='PRIOR_STRONG'&&!reviewed.has(x.key)).map(x=>[x.key,x]));
 check(b.rows.length===533&&c.rows.length===3042&&held.size===591&&p.groups.length===20&&m.routes.length===20&&f.proposedFollowups.length===3,'CENSUS_SCOPE');
 const all=[];
 function finish(id,j,ds,targets,L,known,kind){
  const pins=[j,...ds],keys=targets.map(t=>t.key);
  check(pdfOK(j.url)&&Number.isInteger(j.bytes)&&j.bytes>2097152&&(j.sha256===null||hashOK(j.sha256)),'JOURNAL_PIN');
  for(const d of ds)check(detailOK(d.url)&&hashOK(d.sha256)&&Number.isInteger(d.bytes)&&d.bytes>0&&d.bytes<=2097152,'DETAIL_PIN');
  check(keys.length===L[0]&&new Set(keys).size===keys.length&&pins.length===L[1]&&new Set(pins.map(x=>x.url)).size===pins.length&&pins.reduce((n,x)=>n+x.bytes,0)===L[2],'INDIVIDUAL_BUDGET');
  all.push({id,kind,journal:j,targets:targets.map(t=>({...t,known})),pins,maxRequests:L[1],maxBytes:L[2],count:L[0]});
 }
 for(const [i,g] of p.groups.entries()){
  const j=g.journal,mr=m.routes[i],html=j.url.replace(/\.pdf$/,'.htm'),route=routes.find(x=>x.htmlUrl===html),L=limits[i];
  check(g.group===i+1&&g.maxRequests===L[1]&&g.maxBodyBytes===L[2]&&mr.pdfUrl===j.url&&mr.htmlUrl===html&&mr.date===j.date&&mr.day===j.day&&String(mr.session)===String(j.session)&&route?.date===j.date&&route.day===j.day,'GROUP_ROUTE');
  check(JSON.stringify(g.keys)===JSON.stringify(mr.keys)&&g.details.length===mr.details.length&&g.details.every(d=>mr.details.some(x=>x.url===d.url&&x.sha256===d.sha256&&x.bytes===d.bytes&&JSON.stringify(x.keys)===JSON.stringify(d.keys))),'GROUP_PINS');
  const dk=g.details.flatMap(d=>d.keys);check(dk.length===g.keys.length&&new Set(dk).size===dk.length&&dk.every(k=>g.keys.includes(k)),'PARTITION');
  if(mr.priorPdf)check(j.sha256===mr.priorPdf.sha256&&j.bytes===mr.priorPdf.bytes,'PRIOR_PDF_PIN');
  else check(j.sha256===null&&p.metadataRows.some(x=>x.url===j.url&&x.status===200&&x.contentLength===j.bytes&&x.contentType==='application/pdf'),'METADATA_PIN');
  const ts=g.keys.map(k=>{
   const t=route.targets.find(x=>key(x)===k),d=g.details.find(x=>x.keys.includes(k)),h=held.get(k);
   check(t&&d&&!base.has(k)&&h?.disposition==='SIZE_CAP_HOLD'&&h.route===html&&t.date===j.date&&t.sourceUrl===d.url&&(!t.bodySha256||t.bodySha256===d.sha256)&&(!t.bodyBytes||t.bodyBytes===d.bytes),'FROZEN_NONBASELINE_TUPLE');
   return {key:k,lrlId:t.lrlId,eventKey:t.eventKey,bill:t.bill,detailDate:t.date,detailPage:t.journalPage??null,choice:t.choice,yeas:t.yeas,nays:t.nays,detail:d,priorDisposition:h.disposition};
  });
  finish('g'+(i+1),j,g.details,ts,L,route.targets,'broader');
 }
 for(const [i,x] of f.proposedFollowups.entries()){
  const keys=x.keys??[x.key],j={...x.source,session:keys[0].split(':')[1]},ds=x.detailPins??[{...x.detail,choiceKeys:keys}],L=baselineLimits[i],known=new Map();
  check(x.maxRequests===L[1]&&x.maxBodyBytes===L[2]&&hashOK(j.sha256),'BASELINE_AUTHORIZATION');
  const ts=keys.map(k=>{
   const t=base.get(k),h=held.get(k),d=ds.find(x=>x.choiceKeys.includes(k)),old=routes.find(x=>x.htmlUrl===h?.route),alt=routes.find(x=>x.htmlUrl===j.url.replace(/\.pdf$/,'.htm'));
   check(t&&h&&d&&old&&old.targets.some(z=>key(z)===k)&&t.priorDetailSha256===d.sha256&&t.sourceUrl===d.url&&h.disposition===(i===2?'BASELINE_ISOLATED_PDF_PAGE_COUNT_HOLD':'BASELINE_PUBLISHER_LOCATOR_OUTSIDE_VERIFIED_PDF'),'FROZEN_BASELINE_TUPLE');
   for(const r of [...old.targets,...(alt?.targets??[])])known.set(key(r),r);
   return {...t,lrlId:k.split(':')[0],eventKey:k.split(':').slice(1).join(':'),bill:k.split(':')[2],detail:d,priorDisposition:h.disposition};
  });
  finish('b'+i,j,ds,ts,L,[...known.values()],i===2?'chunked':'alternate');
 }
 const keys=all.flatMap(s=>s.targets.map(t=>t.key));
 check(all.length===23&&keys.length===524&&new Set(keys).size===524&&all.filter(s=>s.kind==='broader').flatMap(s=>s.targets).length===516&&[...held.values()].filter(x=>x.disposition==='SIZE_CAP_HOLD').every(x=>keys.includes(x.key))&&!keys.some(k=>held.get(k)?.disposition==='OFFICIAL_CONFLICT'),'ALL_SCOPE');
 return all;
}
export function allowedScope(id,wave){check((wave==='first'?firstWave:wave==='remaining'?remainingWave:[]).includes(id),'WAVE_SCOPE');const s=scopes().find(s=>s.id===id);check(s,'EXACT_GROUP');return s}
function normalize(p){const transforms=[];const segments=p.segments.map(seg=>({...seg,blocks:seg.blocks.flatMap((b,i)=>{const parts=splitInlineHeading(b);if(!parts)return[b];transforms.push({index:i,page:b.page,sha256:sha(b.s),original:b.s,parts:parts.map(x=>x.s)});return parts})}));return {parsed:{...p,segments},transforms}}
export function joinChunks(chunks,count,minPage,maxPage){
 const pages=[],blocks=[];for(const p of chunks){check(p.segments.length===1&&p.issues.length===0&&p.duplicatedPages.length===0&&p.segments[0].pages.length===p.headers,'CHUNK_IDENTITY');for(const n of p.segments[0].pages){check(!pages.length||n===pages.at(-1)+1,'CHUNK_SEQUENCE');pages.push(n)}blocks.push(...p.segments[0].blocks.filter(b=>b.page>=minPage&&b.page<=maxPage))}
 check(pages.length===count&&new Set(pages).size===count&&pages.includes(minPage)&&pages.includes(maxPage),'CHUNK_COVERAGE');
 return {segments:[{id:0,pages,blocks}],issues:[],duplicatedPages:[],headers:count,firstPrintedPage:pages[0],format:'pdf',inspectedPrintedWindow:[minPage,maxPage]};
}
function chunked(raw,j,targets){
 let temp;const start=Date.now();
 try{
  temp=mkdtempSync(join(tmpdir(),'mn-1697-chunk-'));const file=join(temp,'source.pdf');writeFileSync(file,raw,{mode:0o600});
  const run=(cmd,args,timeout,maxBuffer)=>{const left=180000-(Date.now()-start);check(left>0,'TOTAL_EXTRACTION_TIMEOUT');return execFileSync('prlimit',['--as=536870912','--cpu=20','--fsize=16777216','--',cmd,...args],{encoding:'utf8',timeout:Math.min(timeout,left),maxBuffer,stdio:['ignore','pipe','ignore']})};
  const info=run('pdfinfo',[file],10000,100000),count=Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1]);
  console.log('MN_FINITE_PDFINFO '+JSON.stringify({url:j.url,sha256:sha(raw),physicalPages:Number.isFinite(count)?count:null,...safe}));
  check(Number.isInteger(count)&&count>0&&count<=2400,'PDFINFO_COUNT');const chunks=[];
  const lo=Math.min(...targets.map(t=>+t.detailPage)),hi=Math.max(...targets.map(t=>+t.detailPage));
  for(let first=1;first<=count;first+=200){
   const last=Math.min(first+199,count),p=pdfSegments(run('pdftotext',['-layout','-f',String(first),'-l',String(last),file,'-'],15000,8000000),j.date,j.day,last-first+1);
   // Preserve every verified page number; retain text only in the relevant
   // printed window including bounded preceding/following context.
   p.segments[0].blocks=p.segments[0].blocks.filter(b=>b.page>=lo-40&&b.page<=hi+6);
   chunks.push(p);
   console.log('MN_FINITE_CHUNK '+JSON.stringify({physical:[first,last],printed:[p.firstPrintedPage,p.segments[0].pages.at(-1)],headers:p.headers,...safe}));
  }
  check(chunks.length<=12&&Date.now()-start<=180000,'CHUNK_RESOURCE_CAP');
  const first=chunks[0].firstPrintedPage,last=chunks.at(-1).segments[0].pages.at(-1);
  check(lo>=first&&hi<=last,'TARGET_PAGE_RANGE');
  return joinChunks(chunks,count,Math.max(first,lo-40),Math.min(last,hi+6));
 }finally{if(temp)rmSync(temp,{recursive:true,force:true})}
}
const reason=e=>/^[A-Z_]+$/.test(e?.message??'')?e.message:'SOURCE_OR_PARSE_UNAVAILABLE';
async function run(s){
 const budget={bytes:0,requests:0,seen:new Set},cache=new Map,rows=[];
 const get=async u=>{if(!cache.has(u)){try{cache.set(u,{v:await fetchExact(s,u,budget)})}catch(e){cache.set(u,{e})}}const x=cache.get(u);if(x.e)throw x.e;return x.v};
 const j=s.journal;let parsed,rolls,pin={id:s.id,url:j.url,date:j.date,day:j.day,session:j.session,advertisedBytes:j.bytes,...safe};
 try{
  const v=await get(j.url);pin={...pin,sha256:v.sha256,bytes:v.bytes};
  const p=s.kind==='chunked'?chunked(v.raw,j,s.targets):readPdf(v.raw,j.date,j.day),coverage=pageScope(p,s.targets);
  pin={...pin,pageScope:coverage,inspectedPrintedWindow:p.inspectedPrintedWindow??null};check(coverage.allHeadersVerified,'PDF_PRINTED_IDENTITY_SCOPE');
  if(j.verifiedPrintedRange)check(p.firstPrintedPage===j.verifiedPrintedRange[0]&&p.segments[0].pages.at(-1)===j.verifiedPrintedRange[1],'PRIOR_PRINTED_RANGE_DRIFT');
  const n=normalize(p);parsed=n.parsed;const e=extractRolls(parsed);rolls=e.rolls;pin={...pin,status:'PARSED',stages:e.stages,rolls:rolls.length,layoutTransformations:n.transforms};
 }catch(e){pin={...pin,status:'HOLD',reason:reason(e)}}
 console.log('MN_FINITE_SOURCE '+JSON.stringify(pin));
 for(const t of s.targets){
  let row={id:s.id,key:t.key,bill:t.bill,choice:t.choice,yeas:t.yeas,nays:t.nays,date:t.detailDate,publisherPage:t.detailPage,priorDisposition:t.priorDisposition,detail:{url:t.detail.url,sha256:t.detail.sha256,bytes:t.detail.bytes},journal:{url:j.url,sha256:pin.sha256??null,bytes:pin.bytes??null,date:j.date,day:j.day,session:j.session},...safe};
  try{
   const d=await get(t.detail.url),panel=parseFrozenPanel(d.html,t);row={...row,panel};
   check(parsed&&rolls,'JOURNAL_NOT_PARSED');check(pin.pageScope.locatorCoverage.find(x=>x.key===t.key)?.inVerifiedPrintedRange,'PUBLISHER_LOCATOR_OUTSIDE_VERIFIED_PDF');
   const a=assess(t,panel,parsed,rolls);row={...row,...a};
   if(s.kind==='alternate'){
    // Never infer a corrected publisher date. Report explicit literal evidence
    // for review, but keep the row held until sitting qualification is proven.
    const literal=parsed.segments[0].blocks.filter(b=>Math.abs(b.page-(+t.detailPage))<=40&&/\b(?:midnight|after 12|next day|following day|continued in session|continued after|past twelve)\b/i.test(b.s)).map(b=>({page:b.page,text:b.s.slice(0,800),sha256:sha(b.s)}));
    row={...row,status:'HOLD_ALTERNATE_SITTING_REVIEW',alternateReviewCandidate:a.selected,selected:null,literalSittingEvidence:literal,qualification:'Publisher date and key unchanged; explicit adjacent-sitting qualification requires independent review.'};
   }
  }catch(e){row={...row,status:'HOLD_DIAGNOSTIC',reason:reason(e),selected:null}}
  rows.push(row);
 }
 for(const row of rows.filter(x=>x.selected)){if(rows.filter(x=>x.selected&&x.key.split(':')[0]===row.key.split(':')[0]&&x.selected.rollId===row.selected.rollId).length!==1){row.status='HOLD_SELECTED_ROLL_COLLISION';row.selected=null}}
 for(const row of rows)console.log('MN_FINITE_ROW '+JSON.stringify(row));
 check(rows.length===s.count&&new Set(rows.map(r=>r.key)).size===s.count&&budget.requests<=s.maxRequests&&budget.bytes<=s.maxBytes,'INDIVIDUAL_ACCOUNTING');
 const counts={};for(const x of rows)counts[x.status]=(counts[x.status]??0)+1;
 console.log('MN_FINITE_SUMMARY '+JSON.stringify({id:s.id,targets:s.count,requests:budget.requests,bytes:budget.bytes,maxRequests:s.maxRequests,maxBytes:s.maxBytes,counts,rawBodiesRetained:0,newVotesInserted:0,...safe}));
}
async function main(){
 check(process.argv.length===6,'ARGUMENTS');const [id,wave,before,workflow]=process.argv.slice(2);
 check(workflow==='.github/workflows/1697-finite-research-'+wave+'.yml','WORKFLOW_WAVE');
 const proof=verifyPush(before,workflow);console.log('MN_FINITE_GATE '+JSON.stringify(proof));
 const s=allowedScope(id,wave);await run(s);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Finite research failed closed:',reason(e));process.exitCode=1});

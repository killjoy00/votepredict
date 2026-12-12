// Bounded public research only: remaining nine baseline-route HEADs and 16 still-held Dorholt contexts.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,compatible} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
const root='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(root+'2027-minnesota-'+n+'.json','utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,activationAllowed:false,newStrongPromotion:false,independentReviewRequired:true};
const routes=['J0412036','J0415039','J0428098','J0517060','J0515105','J0407090','J0421093','J0516106','J0426087'];
const hkeys=['3798:3','3815:4','3815:5','3816:6','3817:7','3818:8','3819:9','3821:10','3829:16','3837:19'].map(x=>'15393:239:HF630:2013-04-23:'+x);
const keys=[...hkeys,'15393:239:HF740:2013-05-07:4360:1',...['4368:5','4369:6','4370:7','4384:17','4389:21'].map(x=>'15393:239:HF956:2013-05-07:'+x)];
const key=x=>x.lrlId+':'+x.eventKey;
export function metadataScope(packet,shard){
 assert.ok(shard==='0'||shard==='1');
 assert.equal(packet.ownerIssue,1697);assert.equal(packet.routes.length,11);
 const rem=packet.routes.slice(2);
 assert.deepEqual(rem.map(x=>x.journalHtmlUrl.split('/').at(-1).replace('.htm','')),routes);
 assert.deepEqual(rem.map(x=>x.rows.length),[6,6,5,5,2,2,2,1,1]);
 assert.equal(new Set(rem.flatMap(x=>x.rows.map(r=>r.key))).size,30);
 const selected=shard==='0'?rem.slice(0,4):rem.slice(4);
 return selected.flatMap(x=>[x.journalHtmlUrl,...x.priorAttempts.map(a=>a.sourceUrl)]).map(u=>{assert.match(u,/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/(?:2021-22|2013-14|2017-18)\/J\d+\.(?:htm|pdf)$/);return u});
}
export async function heads(urls,fetcher=fetch){
 const result=[];
 for(const u of urls){
  let res;
  try{
   res=await fetcher(u,{method:'HEAD',redirect:'manual',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded public metadata research','accept-encoding':'identity'},signal:AbortSignal.timeout(10000)});
   const type=res.headers.get('content-type')?.split(';')[0].trim().toLowerCase(),enc=res.headers.get('content-encoding'),len=res.headers.get('content-length');
   assert.equal(res.status,200);assert.equal(res.url,u);assert.equal(type,u.endsWith('.pdf')?'application/pdf':'text/html');assert.ok(enc===null||enc.toLowerCase()==='identity');assert.match(len??'',/^[1-9]\d*$/);assert.ok(Number.isSafeInteger(Number(len)));
   result.push({url:u,status:200,contentLength:Number(len),contentType:type,contentEncoding:enc,...safe});
  }catch(e){result.push({url:u,status:'HOLD',reason:String(e.message).slice(0,160),...safe})}
  finally{await res?.body?.cancel()}
 }
 return result;
}
export function contextScope(census,prior,triage){
 assert.equal(census.rows.length,3042);assert.equal(new Set(keys).size,16);
 const t=keys.map(k=>{
  const c=census.rows.find(x=>x.key===k),r=prior.rows.find(x=>key(x)===k);
  assert.equal(c?.disposition,'PRIOR_REPLAY_UNRESOLVED');assert.equal(c.reason,'PAGE_OR_BILL_CONTEXT_UNRESOLVED');assert.ok(!triage.targets.some(x=>x.key===k));
  assert.ok(r?.diag?.alternates.length);assert.ok(r.panel);return r;
 });
 const allow=new Map;
 for(const x of t)for(const [url,sha256,bytes] of [[x.detailSourceUrl,x.detailBodySha256,x.detailBodyBytes],[x.journalSourceUrl,x.journalBodySha256,x.journalBodyBytes]]){
  assert.match(url,/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=239&BillNumber=HF(?:0630|0740|0956)|cco\/journals\/2013-14\/J(?:0423042|0507051)\.htm)$/);
  assert.match(sha256,/^[0-9a-f]{64}$/);assert.ok(Number.isInteger(bytes)&&bytes>0&&bytes<=2097152);
  if(allow.has(url))assert.deepEqual(allow.get(url),{sha256,bytes});allow.set(url,{sha256,bytes});
 }
 assert.equal(allow.size,5);assert.ok([...allow.values()].reduce((n,x)=>n+x.bytes,0)<=4500000);
 return {targets:t,allow};
}
const billRefs=s=>[...new Set([...s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d{1,5})\b/gi)].map(m=>m[1].toUpperCase()+'F'+Number(m[2])))];
function context(parsed,m,t){
 const [sid,idx]=m.rollId.split(':').map(Number),a=parsed.segments.find(s=>s.id===sid)?.blocks;
 assert.ok(a&&a[idx]?.page===m.firstPrintedPage&&(a[idx].s===m.question||a[idx].s.startsWith(m.question+' ')));
 const start=Math.max(0,idx-1600),window=a.slice(start,idx).map((b,i)=>({...b,index:start+i}));
 const refs=window.filter(x=>billRefs(x.s).length).map(x=>({page:x.page,index:x.index,text:x.s.slice(0,1000),sha256:hash(x.s),bills:billRefs(x.s)}));
 const anchor=refs.filter(x=>x.bills.length===1&&x.bills[0]===t.bill).at(-1)??null;
 const chain=anchor?window.filter(x=>x.index>=anchor.index):[];
 const motions=window.filter(b=>/\b(?:moved to amend|offered an amendment|moved that|moved to divide|point of order|appealed the decision|amendment was adopted|amendment was not adopted)\b/i.test(b.s)).map(b=>({index:b.index,page:b.page,text:b.s.slice(0,1000),sha256:hash(b.s)}));
 const questions=window.filter(b=>/^(?:The question|The vote) (?:was taken|recurred)/.test(b.s)).map(b=>({index:b.index,page:b.page,text:b.s.slice(0,500),sha256:hash(b.s)}));
 return {questionIndex:idx,windowStart:start,anchor,latestBillRefs:refs.slice(-8),chainLength:chain.length,chainSha256:chain.length?hash(chain.map(x=>x.page+':'+x.s).join('\n')):null,conflictingBills:[...new Set(chain.flatMap(x=>billRefs(x.s)))].filter(b=>b!==t.bill),motions:motions.slice(-15),questions:questions.slice(-12),tail:window.slice(-6).map(x=>({page:x.page,text:x.s.slice(0,400)}))};
}
async function inspect(){
 const census=read('residual-candidate-census-after-alternate-disambiguation-20261211'),prior=read('broad-replay-results-20261207-part-01'),triage=read('residual-context-triage-20261209');
 const {targets,allow}=contextScope(census,prior,triage),route=buildQueue().targets,budget={bytes:0},cache=new Map,parsed=new Map,out=[];
 async function get(u){
  const p=allow.get(u);assert.ok(p);
  if(!cache.has(u)){try{const v=await capture(u,budget);assert.equal(v.raw.length,p.bytes,'PIN_SIZE');assert.equal(hash(v.raw),p.sha256,'PIN_HASH');cache.set(u,{v})}catch(error){cache.set(u,{error})}}
  const c=cache.get(u);if(c.error)throw c.error;return c.v.html;
 }
 for(const t of targets){
  const base={key:key(t),bill:t.bill,date:t.detailDate,publisherPage:t.detailPage,choice:t.choice,yeas:t.yeas,nays:t.nays,detail:{url:t.detailSourceUrl,sha256:t.detailBodySha256,bytes:t.detailBodyBytes},journal:{url:t.journalSourceUrl,sha256:t.journalBodySha256,bytes:t.journalBodyBytes},...safe};
  try{
   const panel=parseFrozenPanel(await get(t.detailSourceUrl),t);assert.deepEqual(panel,t.panel);
   const j=route.find(x=>x.htmlUrl===t.journalSourceUrl);assert.ok(j&&j.date===t.legislativeDate&&j.targets.some(x=>key(x)===key(t)));
   if(!parsed.has(j.htmlUrl)){const p=htmlSegments(await get(j.htmlUrl),j.date,j.day);assert.ok(p.segments.length===1&&p.issues.length===0&&p.duplicatedPages.length===0);parsed.set(j.htmlUrl,{p,rolls:extractRolls(p).rolls})}
   const {p,rolls}=parsed.get(j.htmlUrl),same=rolls.filter(m=>m.yeas===t.yeas&&m.nays===t.nays&&m.choices[t.lrlId]===t.choice&&m.canonicalRosterSha256===panel.canonicalRosterSha256);
   const on=same.filter(m=>+t.detailPage>=m.firstPrintedPage&&+t.detailPage<=m.lastPrintedPage);
   assert.equal(on.length,1,'ON_PAGE_FULL_ROSTER_NOT_UNIQUE');const m=on[0],a=t.diag.alternates.find(x=>x.rollId===m.rollId);assert.ok(a,'OLD_ROLL_NOT_FOUND');
   for(const f of ['firstPrintedPage','lastPrintedPage','question','outcome','canonicalRosterSha256','journalContextSha256'])assert.equal(m[f],a[f],'OLD_ROLL_DRIFT');
   const competitors=j.targets.filter(x=>key(x)!==key(t)&&x.lrlId===t.lrlId&&x.bill===t.bill&&x.choice===t.choice&&x.yeas===t.yeas&&x.nays===t.nays&&(!x.journalPage||(+x.journalPage>=m.firstPrintedPage&&+x.journalPage<=m.lastPrintedPage))).map(key);
   out.push({...base,panel,match:m,semantic:compatible(panel,m),otherFullRosterRolls:same.filter(x=>x.rollId!==m.rollId).map(x=>({rollId:x.rollId,firstPrintedPage:x.firstPrintedPage,lastPrintedPage:x.lastPrintedPage,question:x.question})),competitors,context:context(p,m,t),status:'EXACT_CONTEXT_REVIEW_REQUIRED'});
  }catch(e){out.push({...base,status:'HOLD',reason:String(e.message).slice(0,140)})}
 }
 assert.equal(out.length,16);assert.ok(cache.size<=5);assert.ok(budget.bytes<=4500000);
 for(const x of out)console.log('MN_DORHOLT_ROW '+JSON.stringify(x));
 console.log('MN_DORHOLT_SUMMARY '+JSON.stringify({targets:16,requests:cache.size,bytes:budget.bytes,reviewable:out.filter(x=>x.status==='EXACT_CONTEXT_REVIEW_REQUIRED').length,held:out.filter(x=>x.status==='HOLD').length,rawBodiesRetained:0,...safe}));
}
async function main(){
 assert.equal(process.env.GITHUB_REPOSITORY,'killjoy00/votepredict');assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_REF,'refs/heads/evidence/1697-mn-source-verification-checkpoint');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
 for(const k of ['NEON_API_KEY','DATABASE_URL','NEON_DATABASE_URL','DATABASE_URL_UNPOOLED','VERCEL_TOKEN','GH_TOKEN'])assert.ok(!process.env[k],'KEYLESS_GATE');
 const mode=process.argv[2];
 if(mode==='context'){await inspect();return}
 assert.ok(mode==='0'||mode==='1');const urls=metadataScope(read('residual-baseline-priority-handoff-20261211'),mode),rows=await heads(urls);
 for(const x of rows)console.log('MN_REMAINING_HEAD '+JSON.stringify(x));
 console.log('MN_REMAINING_HEAD_SUMMARY '+JSON.stringify({shard:mode,requests:rows.length,valid:rows.filter(x=>x.status===200).length,bodyRequests:0,bodyBytes:0,...safe}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('HOLD_DIAGNOSTIC '+String(e.message));process.exitCode=1});

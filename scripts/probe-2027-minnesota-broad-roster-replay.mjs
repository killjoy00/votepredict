// #1697: finite exact-body replay of 209 holds and 148 single-parser rows.
// This is source review only; no retained original, admission or serving write.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,selectParity,compatible,alternateRosterCandidates} from './probe-2027-minnesota-journal-ambiguity.mjs';
const root='docs/evaluation/source-proof/',read=n=>JSON.parse(readFileSync(root+n,'utf8')),sha=x=>createHash('sha256').update(x).digest('hex'),key=x=>x.lrlId+':'+x.eventKey;
const check=(v,m)=>{if(!v)throw Error(m)},hex=x=>/^[a-f0-9]{64}$/.test(x??'');
const nonServing={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
export function applyPin(t,p){
 check(!t.detailBodySha256&&p&&p.key===key(t)&&p.priorStatus===t.status&&hex(p.detailBodySha256)&&Array.isArray(p.pinOrigins)&&p.pinOrigins.length>0&&(p.historicalDetailBodyBytes===null||Number.isInteger(p.historicalDetailBodyBytes)&&p.historicalDetailBodyBytes>0),'PIN_PROVENANCE');
 for(const k of ['detailSourceUrl','detailDate','detailPage','bill','choice','yeas','nays','journalSourceUrl','journalBodySha256','journalBodyBytes'])check(p[k]===t[k],'PIN_TUPLE');
 return {...t,detailBodySha256:p.detailBodySha256,historicalDetailBodyBytes:p.historicalDetailBodyBytes,detailPinRecovered:true};
}
export function loadQueue(){
 const scope=read('2027-minnesota-broad-replay-queue-20261207.json'),ix=read('2027-minnesota-journal-corroboration-index-20261206.json'),pins=read('2027-minnesota-broad-replay-detail-pin-crosswalk-20261207.json');
 check(scope.ownerIssue===1697&&scope.schemaVersion==='2027-mn-broad-replay-queue-v1'&&pins.ownerIssue===1697&&pins.schemaVersion==='2027-mn-broad-replay-pin-crosswalk-v1'&&scope.batches.length===21&&pins.rows.length===38,'FROZEN_MANIFEST');
 const all=ix.files.flatMap(f=>JSON.parse(readFileSync(f.path,'utf8')).shards.flatMap(s=>s.rows)),map=new Map(all.map(x=>[key(x),x])),pinMap=new Map(pins.rows.map(x=>[x.key,x])),routes=new Map(buildQueue().targets.map(j=>[j.htmlUrl,j])),seen=new Set,used=new Set;let hold=0,single=0;
 const batches=scope.batches.map((batch,i)=>{
  check(batch.shard===i&&batch.keys.length>0&&batch.distinctUrls<=15,'SHARD_SCOPE');
  const rows=batch.keys.map(k=>{
   check(!seen.has(k),'DUPLICATE_KEY');seen.add(k);let t=map.get(k);
   check(t&&['NO_STRICT_MATCH','ADDITIONAL_MACHINE_CANDIDATE'].includes(t.status),'FROZEN_KEY');
   if(t.status==='NO_STRICT_MATCH')hold++;else single++;
   if(!t.detailBodySha256){t=applyPin(t,pinMap.get(k));used.add(k)}else check(!pinMap.has(k),'PIN_OVERRIDE');
   const j=routes.get(t.journalSourceUrl);
   check(j&&j.targets.some(x=>key(x)===k&&x.bill===t.bill&&x.choice===t.choice&&x.yeas===t.yeas&&x.nays===t.nays)&&hex(t.detailBodySha256)&&hex(t.journalBodySha256)&&t.journalBodyBytes>0&&/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=\d+&BillNumber=[HS][FCR]\d+$/.test(t.detailSourceUrl),'TARGET_SCOPE');
   return {t,j};
  });
  check(new Set(rows.flatMap(({t})=>[t.detailSourceUrl,t.journalSourceUrl])).size===batch.distinctUrls,'URL_COUNT');return rows;
 });
 check(seen.size===357&&hold===209&&single===148&&used.size===38,'QUEUE_SCOPE');return batches;
}
const sameTuple=(t,r)=>t.yeas===r.yeas&&t.nays===r.nays&&r.choices[t.lrlId]===t.choice;
const within=(p,r)=>p===null||p===undefined||(+p>=r.firstPrintedPage&&+p<=r.lastPrintedPage);
const concise=r=>({rollId:r.rollId,bill:r.bill,firstPrintedPage:r.firstPrintedPage,lastPrintedPage:r.lastPrintedPage,question:r.question,outcome:r.outcome,billAnchor:r.billAnchor,canonicalRosterSha256:r.canonicalRosterSha256,journalContextSha256:r.journalContextSha256});
export function assess(t,panel,rolls,allKnown){
 const parity=selectParity(t,panel,rolls),sameRoster=rolls.filter(r=>sameTuple(t,r)&&r.canonicalRosterSha256===panel.canonicalRosterSha256),old=t.evidence;
 const alt=alternateRosterCandidates(t,panel,rolls),diag={tupleCount:parity.tupleCount,rosterMatchCount:parity.rosterMatchCount,semanticMatchCount:parity.semanticMatchCount,fullRosterAnywhere:sameRoster.length,alternateCount:alt.total,alternates:alt.rows.slice(0,4).map(r=>({...concise(r),semantic:compatible(panel,r)}))};
 if(!parity.match){
  let reason=parity.semanticMatchCount>1?'MULTIPLE_EXACT_QUESTIONS':parity.rosterMatchCount>0?'QUESTION_KIND_OR_ACTOR_UNRESOLVED':alt.total?'PAGE_OR_BILL_CONTEXT_UNRESOLVED':sameRoster.length?'ROSTER_ON_OTHER_PAGE':'NO_FULL_ROSTER_MATCH';
  if(old){const previous=rolls.find(r=>r.rollId===old.rollId);if(previous&&previous.canonicalRosterSha256!==panel.canonicalRosterSha256)reason='PRIOR_ROSTER_DISAGREEMENT'}
  return {status:'HOLD',reason,diag};
 }
 const m=parity.match;
 // For single-parser promotions require prior question/outcome and roll digest parity.
 if(old&&['rollId','question','outcome','namedListSha256','journalContextSha256','firstPrintedPage','lastPrintedPage'].some(k=>old[k]!==m[k]))return {status:'HOLD',reason:'PRIOR_EVIDENCE_DIFFERS',diag};
 const competitors=allKnown.filter(x=>key(x)!==key(t)&&x.lrlId===t.lrlId&&x.bill===t.bill&&x.yeas===t.yeas&&x.nays===t.nays&&x.choice===t.choice&&within(x.journalPage,m));
 if(competitors.length)return {status:'HOLD',reason:'OTHER_KNOWN_TUPLE_COMPETITOR',competingKeys:competitors.map(key),diag};
 return {status:'UNIQUE_FULL_ROSTER_AND_QUESTION_KIND',match:m,diag};
}
async function main(){
 check(process.argv.length===3&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const shard=Number(process.argv[2]),queue=loadQueue();check(Number.isInteger(shard)&&shard>=0&&shard<queue.length,'SHARD_SCOPE');
 const batch=queue[shard],cache=new Map,journals=new Map,budget={bytes:0},start=Date.now(),results=[];let requests=0;
 async function get(u){
  if(!cache.has(u)){check(++requests<=15&&Date.now()-start<180000&&budget.bytes<33554432,'BUDGET');try{cache.set(u,{value:await capture(u,budget)})}catch(e){cache.set(u,{error:e})}}
  const c=cache.get(u);if(c.error)throw c.error;return c.value;
 }
 for(const {t,j} of batch){
  const {evidence,...base}=t;
  try{
   if(!journals.has(j.htmlUrl)){const a=await get(j.htmlUrl);check(sha(a.raw)===t.journalBodySha256&&a.raw.length===t.journalBodyBytes,'JOURNAL_PIN_DRIFT');const parsed=htmlSegments(a.html,j.date,j.day);journals.set(j.htmlUrl,{sha256:sha(a.raw),bytes:a.raw.length,rolls:extractRolls(parsed).rolls})}
   const q=journals.get(j.htmlUrl);check(q.sha256===t.journalBodySha256&&q.bytes===t.journalBodyBytes,'JOURNAL_PIN_DRIFT');
   const d=await get(t.detailSourceUrl);check(sha(d.raw)===t.detailBodySha256&&(t.historicalDetailBodyBytes==null||d.raw.length===t.historicalDetailBodyBytes),'DETAIL_PIN_DRIFT');
   const panel=parseFrozenPanel(d.html,t),a=assess(t,panel,q.rolls,j.targets);
   results.push({...base,...nonServing,priorStatus:t.status,detailBodyBytes:d.raw.length,panel,...a});
  }catch(e){results.push({...base,...nonServing,priorStatus:t.status,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'})}
 }
 check(results.length===batch.length&&new Set(results.map(key)).size===batch.length,'ACCOUNTING');
 const counts={};for(const row of results){const k=row.status==='UNIQUE_FULL_ROSTER_AND_QUESTION_KIND'?row.status:row.reason;counts[k]=(counts[k]??0)+1;console.log('MNBROAD_ROW '+JSON.stringify(row))}
 console.log('MNBROAD_SUMMARY '+JSON.stringify({shard,targets:batch.length,requests,bytes:budget.bytes,counts,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Broad roster replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

// #1697: bounded public-only corroboration of 472 previously unmatched strong-tier candidates.
// No original retention, production access, admission, or relaxed identity checks.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls,fetchPdf,readPdf} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {assess} from './probe-2027-minnesota-broad-roster-replay.mjs';
const root='docs/evaluation/source-proof/',read=n=>JSON.parse(readFileSync(root+n,'utf8')),sha=x=>createHash('sha256').update(x).digest('hex'),key=x=>x.lrlId+':'+x.eventKey;
const check=(v,m)=>{if(!v)throw Error(m)},hex=x=>/^[a-f0-9]{64}$/.test(x??'');
const nonServing={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
export function loadRecoveredQueue(){
 const q=read('2027-minnesota-recovered-journal-roster-queue-20261207.json'),old=read('2027-minnesota-broad-replay-queue-20261207.json'),c=read('2027-minnesota-source-verification-checkpoint-20261206.json'),baseline=read('2027-minnesota-remaining-baseline-replay-20261206.json'),failed=read('2027-minnesota-failed-tranche2-exact-replay-20261206.json'),parts=['01','02'].map(n=>read('2027-minnesota-journal-held-recovery-20261206-part-'+n+'.json'));
 check([q,old,c,baseline,failed,...parts].every(x=>x.ownerIssue===1697)&&q.schemaVersion==='2027-mn-recovered-journal-roster-queue-v1'&&q.entries.length===472&&q.recoveredPins.length===55&&q.batches.length===16,'MANIFEST_SCOPE');
 const previous=new Set(old.batches.flatMap(b=>b.keys)),prior=parts.flatMap(p=>p.shards.flatMap(s=>s.rows)).filter(t=>!previous.has(key(t))),rows=new Map(prior.map(t=>[key(t),t]));
 check(prior.length===472&&rows.size===472,'PRIOR_SCOPE');
 const sources=parts.flatMap(p=>p.shards.flatMap(s=>s.sources)),routes=new Map(buildQueue().targets.map(j=>[j.htmlUrl,j])),entries=new Map(q.entries.map(e=>[e.key,e])),pins=new Map(q.recoveredPins.map(p=>[p.key,p])),seen=new Set,used=new Set;
 check(entries.size===472&&pins.size===55,'DUPLICATE_QUEUE_KEY');
 const batches=q.batches.map((b,i)=>{
  check(b.shard===i&&b.keys.length>0&&b.keys.length<=70&&b.distinctUrls<=15,'SHARD_SCOPE');
  const batch=b.keys.map(k=>{
   check(!seen.has(k),'DUPLICATE_KEY');seen.add(k);const e=entries.get(k),r=rows.get(k);
   check(e&&r&&r.status==='RECOVERY_MACHINE_MATCH'&&hex(e.detailBodySha256)&&hex(e.journalBodySha256)&&e.journalBodyBytes>0&&e.journalBodyBytes<=2097152,'PIN_SCOPE');
   for(const f of ['detailSourceUrl','journalSourceUrl','journalBodySha256','journalBodyBytes','legislativeDate','sourceFormat'])check(e[f]===r[f],'FROZEN_EVIDENCE');
   check(/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=\d+&BillNumber=[HS][FCR]\d+$/.test(e.detailSourceUrl)&&/^https:\/\/www\.house\.mn\.gov\/cco\/journals\/[a-z0-9-]+\/[a-z0-9_.-]+\.(?:htm|pdf)$/i.test(e.journalSourceUrl)&&['html','pdf'].includes(e.sourceFormat)&&(e.sourceFormat==='pdf')===e.journalSourceUrl.endsWith('.pdf'),'URL_SCOPE');
   const source=sources.find(s=>s.htmlUrl===e.journalHtmlUrl&&s.legislativeDate===e.legislativeDate&&s.day===e.journalDay&&s.attempts.some(a=>a.sourceUrl===e.journalSourceUrl&&a.bodySha256===e.journalBodySha256&&a.bodyBytes===e.journalBodyBytes&&a.state==='PARSED'));
   const j=routes.get(e.journalHtmlUrl);
   check(source&&j&&j.date===e.legislativeDate&&j.day===e.journalDay&&j.targets.some(t=>key(t)===k&&t.bill===r.bill&&t.choice===r.choice&&t.yeas===r.yeas&&t.nays===r.nays&&t.date===r.detailDate&&(t.journalPage??null)===(r.detailPage??null)&&t.sourceUrl===r.detailSourceUrl),'ROUTE_SCOPE');
   if(r.detailBodySha256){check(e.detailBodySha256===r.detailBodySha256&&!e.detailPinRecovered&&!pins.has(k)&&e.historicalDetailBodyBytes===null,'PIN_OVERRIDE')}
   else{
    const p=pins.get(k),x=c.missingLocatorExceptions.find(t=>key(t)===k)??c.priorReconciliation.find(t=>key(t)===k);
    check(p&&x&&e.detailPinRecovered&&p.detailBodySha256===e.detailBodySha256&&p.historicalDetailBodyBytes===e.historicalDetailBodyBytes&&Number.isInteger(p.historicalDetailBodyBytes)&&p.historicalDetailBodyBytes>0,'RECOVERED_PIN');
    for(const f of ['detailSourceUrl','detailDate','detailPage','bill','choice','yeas','nays'])check(p[f]===r[f],'PIN_TUPLE');
    check(x.sourceUrl===r.detailSourceUrl&&x.date===r.detailDate&&(x.journalPage??null)===(r.detailPage??null)&&x.bill===r.bill&&x.choice===r.choice&&x.yeas===r.yeas&&x.nays===r.nays,'PIN_PROVENANCE_TUPLE');
    if(c.missingLocatorExceptions.some(t=>key(t)===k)){check(c.additionalRecovery.some(s=>s.sourceUrl===r.detailSourceUrl&&s.members.includes(r.lrlId)&&s.manifest===x.manifest&&s.bodySha256===p.detailBodySha256&&s.bodyBytes===p.historicalDetailBodyBytes),'MISSING_LOCATOR_PIN')}
    else {check(x.priorBodySha256===p.detailBodySha256&&[...c.sourceRecovery,...baseline.sources,...failed.sources].some(s=>s.sourceUrl===r.detailSourceUrl&&s.bodySha256===p.detailBodySha256&&s.bodyBytes===p.historicalDetailBodyBytes),'BASELINE_PIN')}
    used.add(k);
   }
   return {t:{...r,detailBodySha256:e.detailBodySha256,historicalDetailBodyBytes:e.historicalDetailBodyBytes,detailPinRecovered:e.detailPinRecovered,evidence:r},j,e};
  });
  check(new Set(batch.flatMap(({e})=>[e.detailSourceUrl,e.journalSourceUrl])).size===b.distinctUrls,'URL_COUNT');return batch;
 });
 check(seen.size===472&&used.size===55&&new Set(q.entries.map(e=>e.journalSourceUrl)).size===33,'QUEUE_SCOPE');return batches;
}
export function assessRecovered(t,panel,rolls,allKnown){
 // This must agree with the earlier recovered journal evidence, not merely a nearby tally.
 check(t.evidence&&t.evidence.status==='RECOVERY_MACHINE_MATCH','MISSING_PRIOR_EVIDENCE');
 return assess(t,panel,rolls,allKnown);
}
async function main(){
 check(process.argv.length===3&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const shard=Number(process.argv[2]),queue=loadRecoveredQueue();check(Number.isInteger(shard)&&shard>=0&&shard<queue.length,'SHARD_SCOPE');
 const batch=queue[shard],cache=new Map,journals=new Map,budget={bytes:0,requests:0,started:Date.now()},results=[];
 let requests=0;
 async function get(u,format){
  if(!cache.has(u)){
   check(++requests<=15&&Date.now()-budget.started<180000&&budget.bytes<33554432,'BUDGET');
   try{const value=format==='pdf'?{raw:await fetchPdf(u,budget)}:await capture(u,budget);cache.set(u,{value})}catch(error){cache.set(u,{error})}
  }
  const c=cache.get(u);if(c.error)throw c.error;return c.value;
 }
 for(const {t,j,e} of batch){
  const {evidence,...base}=t;
  try{
   if(!journals.has(e.journalSourceUrl)){
    const a=await get(e.journalSourceUrl,e.sourceFormat);
    check(sha(a.raw)===t.journalBodySha256&&a.raw.length===t.journalBodyBytes,'JOURNAL_PIN_DRIFT');
    const parsed=e.sourceFormat==='pdf'?readPdf(a.raw,j.date,j.day):htmlSegments(a.html,j.date,j.day);
    journals.set(e.journalSourceUrl,{sha256:sha(a.raw),bytes:a.raw.length,rolls:extractRolls(parsed).rolls});
   }
   const q=journals.get(e.journalSourceUrl);check(q.sha256===t.journalBodySha256&&q.bytes===t.journalBodyBytes,'JOURNAL_PIN_DRIFT');
   const d=await get(t.detailSourceUrl,'html');check(sha(d.raw)===t.detailBodySha256&&(t.historicalDetailBodyBytes==null||d.raw.length===t.historicalDetailBodyBytes),'DETAIL_PIN_DRIFT');
   const panel=parseFrozenPanel(d.html,t),a=assessRecovered(t,panel,q.rolls,j.targets);
   results.push({...base,...nonServing,priorStatus:t.status,detailBodyBytes:d.raw.length,panel,...a});
  }catch(err){results.push({...base,...nonServing,priorStatus:t.status,status:'HOLD',reason:/^[A-Z_]+$/.test(err.message)?err.message:'SOURCE_OR_PARSE_UNAVAILABLE'})}
 }
 check(results.length===batch.length&&new Set(results.map(key)).size===batch.length,'ACCOUNTING');
 const counts={};for(const row of results){const k=row.status==='UNIQUE_FULL_ROSTER_AND_QUESTION_KIND'?row.status:row.reason;counts[k]=(counts[k]??0)+1;console.log('MNRECROSTER_ROW '+JSON.stringify(row))}
 console.log('MNRECROSTER_SUMMARY '+JSON.stringify({shard,targets:batch.length,requests,bytes:budget.bytes,counts,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Recovered roster replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

// #1697: exact full-roster replay for previously parsed alternate-source nonmatches.
// This is a finite review of the frozen residual ledger, never an admission.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls,fetchPdf,readPdf} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,compatible} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {assess} from './probe-2027-minnesota-broad-roster-replay.mjs';
const root='docs/evaluation/source-proof/',read=n=>JSON.parse(readFileSync(root+n+'.json','utf8')),mn=n=>read('2027-minnesota-'+n),sha=x=>createHash('sha256').update(x).digest('hex'),key=x=>x.lrlId+':'+x.eventKey;
const check=(x,m)=>{if(!x)throw Error(m)},hex=x=>/^[a-f0-9]{64}$/.test(x??'');
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,newStrongPromotion:false};
const urlOk=u=>/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=\d+&BillNumber=[HS][FCR]\d+|cco\/journals\/[a-z0-9-]+\/[a-z0-9_.-]+\.(?:htm|pdf))$/i.test(u);
const parsedPin=a=>a.state==='PARSED'&&hex(a.bodySha256)&&Number.isInteger(a.bodyBytes)&&a.bodyBytes>0&&a.bodyBytes<=2097152&&['pdf','html'].includes(a.format)&&urlOk(a.sourceUrl);
export function queue(){
 const ledger=mn('candidate-evidence-ledger-20261206'),supp=mn('semantic-supplement-source-queue-v2-20261210'),size=mn('size-held-alternate-route-review-20261209'),sources=[1,2].flatMap(i=>mn('journal-held-recovery-20261206-part-0'+i).shards.flatMap(s=>s.sources)),old=['broad-replay-results','recovered-roster-replay-results'].flatMap(n=>[1,2,3].flatMap(i=>mn(n+'-20261207-part-0'+i).rows)),routes=buildQueue().targets,c=mn('source-verification-checkpoint-20261206'),plan=read('2027-state-original-acquisition-plan-20261205'),base=mn('remaining-baseline-replay-20261206'),failed=mn('failed-tranche2-exact-replay-20261206');
 check(ledger.ownerIssue===1697&&supp.summary.candidateKeys===66&&size.summary.keys===631&&ledger.rows.length===3042,'SCOPE');
 const done=new Set([...supp.rows.map(x=>x.key),...size.routes.flatMap(x=>x.remainingKeys),...old.map(key)]),routeByKey=new Map(routes.flatMap(j=>j.targets.map(t=>[key(t),{t,j}]))),pinMap=new Map;
 // Only reuse an exact historical fingerprint from existing frozen source manifests.
 const pin=(u,h,b,origin)=>{if(urlOk(u)&&hex(h)&&Number.isInteger(b)&&b>0&&b<=2097152){if(!pinMap.has(u))pinMap.set(u,[]);pinMap.get(u).push({sha256:h,bytes:b,origin})}};
 for(const x of plan.batches.flatMap(b=>b.sources))pin(x.target.sourceUrl,x.bodySha256,x.bodyBytes,'frozen_acquisition_plan');
 for(const [n,rows] of [['checkpoint_source_recovery',c.sourceRecovery],['checkpoint_additional_recovery',c.additionalRecovery],['remaining_baseline',base.sources],['failed_tranche2',failed.sources]])for(const x of rows)pin(x.sourceUrl,x.bodySha256,x.bodyBytes,n);
 for(const j of routes)for(const t of j.targets)pin(t.sourceUrl,t.bodySha256,t.bodyBytes,'frozen_routed_target');
 const targets=[],unavailable=[];
 for(const l of ledger.rows.filter(x=>!['DUAL_PARSER','FULL_ROSTER_AND_QUESTION','OFFICIAL_CONFLICT'].includes(x.tier)&&!done.has(x.key))){
  const eligible=sources.filter(s=>s.heldKeys.includes(l.key)).flatMap(s=>s.attempts.filter(a=>parsedPin(a)&&a.nonmatches.some(t=>t.key===l.key)).map(a=>({s,a})));
  if(!eligible.length)continue;
  const entry=routeByKey.get(l.key);check(entry,'FROZEN_ROUTE');const {t,j}=entry;
  const journal=eligible.filter(x=>x.s.htmlUrl===j.htmlUrl&&x.s.legislativeDate===j.date&&x.s.day===j.day);
  if(!journal.length){unavailable.push({key:l.key,reason:'JOURNAL_ROUTE_MISMATCH'});continue}
  const {a}=journal[0],frozen=t.bodySha256??t.priorBodySha256??null,all=pinMap.get(t.sourceUrl)??[],matches=all.filter(x=>!frozen||x.sha256===frozen),distinct=[...new Set(matches.map(x=>x.sha256+':'+x.bytes))];
  if(!urlOk(t.sourceUrl)||distinct.length!==1){unavailable.push({key:l.key,reason:distinct.length?'DETAIL_PIN_CONFLICT':'DETAIL_PIN_UNAVAILABLE',sourceUrl:t.sourceUrl});continue}
  const d=matches[0];
  targets.push({key:l.key,t:{lrlId:t.lrlId,eventKey:t.eventKey,bill:t.bill,choice:t.choice,yeas:t.yeas,nays:t.nays,detailDate:t.date,detailPage:t.journalPage??null,detailSourceUrl:t.sourceUrl,detailBodySha256:d.sha256,detailBodyBytes:d.bytes},journal:{url:a.sourceUrl,sha256:a.bodySha256,bytes:a.bodyBytes,format:a.format,date:j.date,day:j.day,htmlUrl:j.htmlUrl},detailPinOrigins:[...new Set(matches.map(x=>x.origin))],priorTier:l.tier,alternateParsedPins:journal.slice(1).map(x=>({url:x.a.sourceUrl,sha256:x.a.bodySha256,bytes:x.a.bodyBytes,format:x.a.format}))});
 }
 check(targets.length+unavailable.length===131&&new Set([...targets,...unavailable].map(x=>x.key)).size===131,'SCOPE_COUNT');
 const groups=new Map;for(const x of targets){if(!groups.has(x.journal.url))groups.set(x.journal.url,[]);groups.get(x.journal.url).push(x)}
 const shards=[];let current=[],pins=new Map;
 for(const x of [...groups.values()].flat()){
  const next=new Map(pins);for(const [u,h,b] of [[x.t.detailSourceUrl,x.t.detailBodySha256,x.t.detailBodyBytes],[x.journal.url,x.journal.sha256,x.journal.bytes]]){if(next.has(u))check(next.get(u).hash===h&&next.get(u).bytes===b,'SHARD_PIN_CONFLICT');next.set(u,{hash:h,bytes:b})}
  if(current.length&&(next.size>15||[...next.values()].reduce((n,p)=>n+p.bytes,0)>30000000)){shards.push(current);current=[];pins=new Map([[x.t.detailSourceUrl,{hash:x.t.detailBodySha256,bytes:x.t.detailBodyBytes}],[x.journal.url,{hash:x.journal.sha256,bytes:x.journal.bytes}]])}else pins=next;
  current.push(x);
 }
 if(current.length)shards.push(current);
 return {shards,unavailable,routes};
}
const billRefs=s=>[...new Set([...s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d{1,5})\b/gi)].map(m=>m[1].toUpperCase()+'F'+Number(m[2])))];
function context(parsed,m,t){
 const [sid,idx]=m.rollId.split(':').map(Number),seg=parsed.segments.find(s=>s.id===sid),a=seg?.blocks;
 check(a&&a[idx]?.page===m.firstPrintedPage,'ROLL_LOCATOR');
 const start=Math.max(0,idx-900),window=a.slice(start,idx).map((b,i)=>({...b,index:start+i})),refs=window.filter(x=>billRefs(x.s).length).map(x=>({...x,bills:billRefs(x.s)})),anchor=refs.findLast(x=>x.bills.length===1&&x.bills[0]===t.bill),chain=anchor?window.filter(x=>x.index>=anchor.index):[];
 return {anchor:anchor?{page:anchor.page,text:anchor.s,textSha256:sha(anchor.s)}:null,chainSha256:chain.length?sha(chain.map(x=>x.page+':'+x.s).join('\n')):null,interveningBills:[...new Set(chain.flatMap(x=>billRefs(x.s)))].filter(b=>b!==t.bill),interveningQuestions:chain.filter(x=>/^(?:The question|The vote) (?:was taken|recurred)/.test(x.s)).map(x=>({page:x.page,text:x.s})),tail:window.slice(-8).map(x=>({page:x.page,text:x.s.slice(0,1500)}))};
}
async function main(){
 check(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const q=queue(),shard=process.argv[2]==='plan'?null:Number(process.argv[2]);
 if(shard===null){console.log('MNALT_PLAN '+JSON.stringify({shards:q.shards.map((x,i)=>({shard:i,keys:x.map(y=>y.key),distinctUrls:new Set(x.flatMap(y=>[y.t.detailSourceUrl,y.journal.url])).size})),unavailable:q.unavailable}));return;}
 check(Number.isInteger(shard)&&shard>=0&&shard<q.shards.length,'SHARD');
 const batch=q.shards[shard],cache=new Map,journals=new Map,budget={bytes:0,requests:0,started:Date.now()},results=[],allow=new Map;
 for(const x of batch)for(const [u,h,b,format] of [[x.t.detailSourceUrl,x.t.detailBodySha256,x.t.detailBodyBytes,'html'],[x.journal.url,x.journal.sha256,x.journal.bytes,x.journal.format]]){if(allow.has(u))check(allow.get(u).hash===h&&allow.get(u).bytes===b,'PIN_CONFLICT');allow.set(u,{hash:h,bytes:b,format})}
 check(allow.size<=15&&[...allow.values()].reduce((n,p)=>n+p.bytes,0)<=33554432,'SHARD_BUDGET');
 async function get(u){const p=allow.get(u);check(p,'URL_SCOPE');if(!cache.has(u)){check(cache.size<15&&Date.now()-budget.started<180000&&budget.bytes<33554432,'BUDGET');try{const v=p.format==='pdf'?{raw:await fetchPdf(u,budget)}:await capture(u,budget);cache.set(u,{v})}catch(error){cache.set(u,{error})}}const c=cache.get(u);if(c.error)throw c.error;check(c.v.raw.length===p.bytes&&sha(c.v.raw)===p.hash,'SOURCE_PIN_DRIFT');return c.v}
 for(const x of batch){const t=x.t,j=x.journal,base={key:x.key,...t,journal:j,detailPinOrigins:x.detailPinOrigins,priorTier:x.priorTier,alternateParsedPins:x.alternateParsedPins,...safe};try{
  const d=await get(t.detailSourceUrl),panel=parseFrozenPanel(d.html,t);
  if(!journals.has(j.url)){const raw=await get(j.url),parsed=j.format==='pdf'?readPdf(raw.raw,j.date,j.day):htmlSegments(raw.html,j.date,j.day);journals.set(j.url,{parsed,...extractRolls(parsed)})}
  const {parsed,rolls,stages}=journals.get(j.url),known=q.routes.find(y=>y.htmlUrl===j.htmlUrl)?.targets;check(known,'FROZEN_ROUTE');
  const exact=rolls.filter(m=>m.yeas===t.yeas&&m.nays===t.nays&&m.choices[t.lrlId]===t.choice&&m.canonicalRosterSha256===panel.canonicalRosterSha256),a=assess(t,panel,rolls,known);
  results.push({...base,panel,stages,priorAssessment:a,exactRosterMatches:exact.map(m=>({...m,semantic:compatible(panel,m),context:context(parsed,m,t)})),knownCompetitors:known.filter(y=>key(y)!==x.key&&y.lrlId===t.lrlId&&y.bill===t.bill&&y.yeas===t.yeas&&y.nays===t.nays&&y.choice===t.choice).map(y=>({key:key(y),page:y.journalPage})),status:exact.length?'EXACT_ROSTER_REVIEW_REQUIRED':'HOLD_NO_FULL_ROSTER',visualReview:false});
 }catch(e){results.push({...base,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'})}}
 check(results.length===batch.length&&new Set(results.map(x=>x.key)).size===batch.length,'ACCOUNTING');
 for(const x of results)console.log('MNALT_ROW '+JSON.stringify(x));
 console.log('MNALT_SUMMARY '+JSON.stringify({shard,targets:results.length,reviewable:results.filter(x=>x.status==='EXACT_ROSTER_REVIEW_REQUIRED').length,held:results.filter(x=>x.status!=='EXACT_ROSTER_REVIEW_REQUIRED').length,requests:cache.size,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Alternate replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

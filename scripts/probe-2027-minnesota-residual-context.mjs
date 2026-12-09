// #1697: recheck exactly ten already-pinned residual candidates with explicit bill anchors.
// No generalized page tolerance. Each prior exact page span and context hash is fixed.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,compatible} from './probe-2027-minnesota-journal-ambiguity.mjs';
const read=n=>JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-'+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,m)=>{if(!x)throw Error(m)};
const key=x=>x.lrlId+':'+x.eventKey;
const safe={originalRetained:false,originalsVerifiedForAdmission:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
const keys=['15393:239:HF2092:2014-04-10:9767:1','15393:239:HF630:2013-04-23:3824:12','15393:239:HF2694:2014-04-23:9845:1','15393:239:SF324:2013-04-26:3971:1','15393:239:HF2402:2014-05-05:10134:1','15393:239:HF2543:2014-05-05:10088:1','15393:239:HF956:2013-05-07:4376:12','15496:299:HF10:2021-06-23:419:10','15496:299:HF9:2021-06-30:794:8','15496:299:HF9:2021-06-30:795:9'];
const fold=x=>x.toLowerCase().replace(/\./g,'').replace(/\s+/g,' ').trim();
export function queue(){
 const triage=read('residual-context-triage-20261209'),ledger=read('candidate-evidence-ledger-20261206'),routes=buildQueue().targets;
 check(triage.ownerIssue===1697&&ledger.ownerIssue===1697&&triage.summary.dispositions.PINNED_EVENT_SPECIFIC_REPLAY===10,'SCOPE');
 return keys.map(k=>{
  const p=triage.targets.find(x=>x.key===k),j=routes.find(x=>x.htmlUrl===p?.journalSourceUrl),row=ledger.rows.find(x=>x.key===k),a=p?.alternate;
  check(p?.disposition==='PINNED_EVENT_SPECIFIC_REPLAY'&&row?.tier===p.priorTier&&j&&j.date===p.legislativeDate&&j.targets.some(t=>key(t)===k)&&a?.bill===p.bill&&a.semantic?.match===true&&/^[a-f0-9]{64}$/.test(a.billAnchor?.textSha256??''),'PIN_SCOPE');
  return {p,j,t:{...p,lrlId:k.split(':')[0],eventKey:k.slice(k.indexOf(':')+1)}};
 });
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const all=queue(),cache=new Map,budget={bytes:0},start=Date.now(),out=[];
 const shard=process.env.VOTEPREDICT_RESIDUAL_SHARD;check(shard==='0'||shard==='1','SHARD');const rows=shard==='0'?all.slice(0,5):all.slice(5);
 const urls=new Set(rows.flatMap(({p})=>[p.detailSourceUrl,p.journalSourceUrl]));
 check(urls.size<=15,'URL_COUNT');
 async function get(url,digest,bytes){
  check(urls.has(url)&&/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=(?:239|299)&BillNumber=[HS]F\d+|cco\/journals\/[a-z0-9-]+\/J\d+\.htm)$/i.test(url)&&/^[a-f0-9]{64}$/.test(digest)&&bytes>0&&bytes<=2097152,'SOURCE_SCOPE');
  if(!cache.has(url)){check(cache.size<15&&Date.now()-start<180000&&budget.bytes<33554432,'BUDGET');try{cache.set(url,{data:await capture(url,budget)})}catch(e){cache.set(url,{error:e})}}
  const v=cache.get(url);if(v.error)throw v.error;check(v.data.raw.length===bytes&&sha(v.data.raw)===digest,'SOURCE_PIN_DRIFT');return v.data.html;
 }
 for(const {p,j,t} of rows){
  try{
   const detail=await get(p.detailSourceUrl,p.detailBodySha256,p.detailBodyBytes),panel=parseFrozenPanel(detail,t);
   for(const f of ['ordinal','description','amendment','canonicalRosterSha256','namedListSha256'])check(panel[f]===p.panel[f],'PANEL_DRIFT');
   const journal=await get(p.journalSourceUrl,p.journalBodySha256,p.journalBodyBytes),{rolls}=extractRolls(htmlSegments(journal,j.date,j.day));
   const same=rolls.filter(x=>x.yeas===p.yeas&&x.nays===p.nays&&x.choices[t.lrlId]===p.choice&&x.canonicalRosterSha256===panel.canonicalRosterSha256);
   check(same.length===1,'FULL_ROSTER_NOT_UNIQUE');
   const m=same[0],a=p.alternate;
   for(const f of ['rollId','bill','firstPrintedPage','lastPrintedPage','question','outcome','canonicalRosterSha256','journalContextSha256'])check(m[f]===a[f],'CONTEXT_DRIFT');
   check(m.bill===p.bill&&m.billAnchor?.textSha256===a.billAnchor.textSha256&&m.billAnchor?.page===a.billAnchor.page&&/^[a-f0-9]{64}$/.test(m.namedListSha256),'ANCHOR_DRIFT');
   const semantic=compatible(panel,m);check(semantic.match===true,'SEMANTIC_DISAGREEMENT');
   if(semantic.expected==='amendment'){
    // Even if generic parser could not derive mover, require the actual publisher actor
    // and the journal bill-anchor actor to agree, not merely a matching action category.
    check(semantic.actor&&fold(panel.amendment).endsWith(fold(semantic.actor))&&fold(m.billAnchor.text).startsWith(fold(semantic.actor)+' '),'ACTOR_DISAGREEMENT');
   }
   const actualPages=new Set([String(p.detailPage)]);
   for(let i=m.firstPrintedPage;i<=m.lastPrintedPage;i++)actualPages.add(String(i));
   const competitors=j.targets.filter(x=>key(x)!==p.key&&x.lrlId===t.lrlId&&x.bill===p.bill&&x.yeas===p.yeas&&x.nays===p.nays&&x.choice===p.choice&&(!x.journalPage||actualPages.has(String(x.journalPage))));
   check(competitors.length===0,'OTHER_KNOWN_TUPLE_COMPETITOR');
   out.push({...p,...safe,panel,match:m,status:'EXACT_PINNED_CONTEXT_CANDIDATE',competitorKeys:[],semantic,independentReviewRequired:true});
  }catch(e){out.push({...p,...safe,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'})}
 }
 check(out.length===5&&new Set(out.map(x=>x.key)).size===5,'ACCOUNTING');
 for(const x of out)console.log('MNRESIDUAL_ROW '+JSON.stringify(x));
 console.log('MNRESIDUAL_SUMMARY '+JSON.stringify({shard,targets:5,matched:out.filter(x=>x.status==='EXACT_PINNED_CONTEXT_CANDIDATE').length,held:out.filter(x=>x.status==='HOLD').length,requests:cache.size,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Residual context replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

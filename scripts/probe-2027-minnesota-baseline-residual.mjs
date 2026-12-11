// #1697: 13 baseline-only residuals, exact pinned sources and local printed-page diagnostics.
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
 const baseline=mn('baseline-acceptance-crosswalk-20261207'),census=mn('residual-candidate-census-after-manual-review-20261210'),recovery=mn('alternate-nonmatch-remaining-recovery-queue-20261210'),routes=buildQueue().targets;
 const prior=mn('broad-replay-results-20261207-part-03').rows,alt=[0,1,2,3,4].flatMap(i=>mn('alternate-nonmatch-replay-20261210-shard-'+i).rows);
 const baseKeys=new Set(baseline.rows.map(x=>x.canonicalKey)),ledger=new Map(census.rows.map(x=>[x.key,x])),routeByKey=new Map(routes.flatMap(j=>j.targets.map(t=>[key(t),j])));
 const first=census.rows.filter(x=>baseKeys.has(x.key)&&x.disposition==='PRIOR_REPLAY_UNRESOLVED'),second=recovery.rows.filter(x=>x.baseline);
 check(first.length===8&&second.length===5&&new Set([...first,...second].map(x=>x.key)).size===13,'FROZEN_SCOPE');
 const from=(row,kind)=>{
  const x=kind==='prior'?prior.find(x=>key(x)===row.key):alt.find(x=>x.key===row.key);
  const j=routeByKey.get(row.key),l=ledger.get(row.key),b=baseline.rows.find(b=>b.canonicalKey===row.key);
  check(x&&j&&l&&b&&x.detailSourceUrl===b.sourceUrl&&x.detailBodySha256===b.priorDetailSha256&&x.choice===b.choice&&x.yeas===b.yeas&&x.nays===b.nays&&x.detailDate===b.detailDate&&x.detailPage===b.detailPage,'FROZEN_ROW');
  const journal=kind==='prior'?{url:x.journalSourceUrl,sha256:x.journalBodySha256,bytes:x.journalBodyBytes,format:'html',date:x.legislativeDate,day:j.day,htmlUrl:j.htmlUrl}:x.journal;
  check(journal.htmlUrl===j.htmlUrl&&journal.date===j.date&&journal.day===j.day&&urlOk(journal.url)&&hex(journal.sha256)&&Number.isInteger(journal.bytes)&&journal.bytes>0&&journal.bytes<=2097152&&urlOk(x.detailSourceUrl)&&hex(x.detailBodySha256)&&Number.isInteger(x.detailBodyBytes)&&x.detailBodyBytes>0&&x.detailBodyBytes<=2097152,'PIN_SCOPE');
  return {key:row.key,t:{lrlId:x.lrlId,eventKey:x.eventKey,bill:x.bill,choice:x.choice,yeas:x.yeas,nays:x.nays,detailDate:x.detailDate,detailPage:x.detailPage,detailSourceUrl:x.detailSourceUrl,detailBodySha256:x.detailBodySha256,detailBodyBytes:x.detailBodyBytes},journal,detailPinOrigins:[kind==='prior'?'broad-replay-part-03':'actual-alternate-replay'],priorTier:l.tier,alternateParsedPins:[],expectedPanel:x.panel};
 };
 const shards=[first.map(x=>from(x,'prior')),second.map(x=>from(x,'alt'))];
 for(const shard of shards){const pins=new Map;for(const x of shard)for(const [u,h,b] of [[x.t.detailSourceUrl,x.t.detailBodySha256,x.t.detailBodyBytes],[x.journal.url,x.journal.sha256,x.journal.bytes]]){if(pins.has(u))check(pins.get(u).hash===h&&pins.get(u).bytes===b,'PIN_CONFLICT');pins.set(u,{hash:h,bytes:b})}check(pins.size<=15&&[...pins.values()].reduce((n,x)=>n+x.bytes,0)<=33554432,'SHARD_BUDGET')}
 return {shards,unavailable:[],routes};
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
 if(shard===null){console.log('MNBASE_PLAN '+JSON.stringify({shards:q.shards.map((x,i)=>({shard:i,keys:x.map(y=>y.key),distinctUrls:new Set(x.flatMap(y=>[y.t.detailSourceUrl,y.journal.url])).size})),unavailable:q.unavailable}));return;}
 check(Number.isInteger(shard)&&shard>=0&&shard<q.shards.length,'SHARD');
 const batch=q.shards[shard],cache=new Map,journals=new Map,budget={bytes:0,requests:0,started:Date.now()},results=[],allow=new Map;
 for(const x of batch)for(const [u,h,b,format] of [[x.t.detailSourceUrl,x.t.detailBodySha256,x.t.detailBodyBytes,'html'],[x.journal.url,x.journal.sha256,x.journal.bytes,x.journal.format]]){if(allow.has(u))check(allow.get(u).hash===h&&allow.get(u).bytes===b,'PIN_CONFLICT');allow.set(u,{hash:h,bytes:b,format})}
 check(allow.size<=15&&[...allow.values()].reduce((n,p)=>n+p.bytes,0)<=33554432,'SHARD_BUDGET');
 async function get(u){const p=allow.get(u);check(p,'URL_SCOPE');if(!cache.has(u)){check(cache.size<15&&Date.now()-budget.started<180000&&budget.bytes<33554432,'BUDGET');try{const v=p.format==='pdf'?{raw:await fetchPdf(u,budget)}:await capture(u,budget);cache.set(u,{v})}catch(error){cache.set(u,{error})}}const c=cache.get(u);if(c.error)throw c.error;check(c.v.raw.length===p.bytes&&sha(c.v.raw)===p.hash,'SOURCE_PIN_DRIFT');return c.v}
 for(const x of batch){const t=x.t,j=x.journal,base={key:x.key,...t,journal:j,detailPinOrigins:x.detailPinOrigins,priorTier:x.priorTier,alternateParsedPins:x.alternateParsedPins,...safe};try{
  const d=await get(t.detailSourceUrl),panel=parseFrozenPanel(d.html,t);
  for(const f of ['ordinal','description','amendment','canonicalRosterSha256','namedListSha256'])check(panel[f]===x.expectedPanel[f],'PANEL_DRIFT');
  if(!journals.has(j.url)){const raw=await get(j.url),parsed=j.format==='pdf'?readPdf(raw.raw,j.date,j.day):htmlSegments(raw.html,j.date,j.day);journals.set(j.url,{parsed,...extractRolls(parsed)})}
  const {parsed,rolls,stages}=journals.get(j.url),known=q.routes.find(y=>y.htmlUrl===j.htmlUrl)?.targets;check(known,'FROZEN_ROUTE');
  const exact=rolls.filter(m=>m.yeas===t.yeas&&m.nays===t.nays&&m.choices[t.lrlId]===t.choice&&m.canonicalRosterSha256===panel.canonicalRosterSha256),a=assess(t,panel,rolls,known);
  const near=rolls.filter(m=>m.firstPrintedPage<=Number(t.detailPage)+2&&m.lastPrintedPage>=Number(t.detailPage)-2),pageBlocks=parsed.segments.flatMap(s=>s.blocks.filter(b=>Math.abs(b.page-Number(t.detailPage))<=2&&/(?:There were \d+ yeas|The question was taken|The question recurred|The vote was taken|moved to amend|moved that|reported to the House|bill was passed|amendment was adopted|motion (?:prevailed|did not prevail))/i.test(b.s)).map(b=>({page:b.page,text:b.s.slice(0,1200)}))); 
  results.push({...base,panel,stages,priorAssessment:a,nearPageParsedRolls:near.map(m=>({...m,semantic:compatible(panel,m),context:context(parsed,m,t)})),nearPageRelevantBlocks:pageBlocks,exactRosterMatches:exact.map(m=>({...m,semantic:compatible(panel,m),context:context(parsed,m,t)})),knownCompetitors:known.filter(y=>key(y)!==x.key&&y.lrlId===t.lrlId&&y.bill===t.bill&&y.yeas===t.yeas&&y.nays===t.nays&&y.choice===t.choice).map(y=>({key:key(y),page:y.journalPage})),status:exact.length?'EXACT_ROSTER_REVIEW_REQUIRED':'HOLD_NO_FULL_ROSTER',visualReview:false});
 }catch(e){results.push({...base,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'})}}
 check(results.length===batch.length&&new Set(results.map(x=>x.key)).size===batch.length,'ACCOUNTING');
 for(const x of results)console.log('MNBASE_ROW '+JSON.stringify(x));
 console.log('MNBASE_SUMMARY '+JSON.stringify({shard,targets:results.length,reviewable:results.filter(x=>x.status==='EXACT_ROSTER_REVIEW_REQUIRED').length,held:results.filter(x=>x.status!=='EXACT_ROSTER_REVIEW_REQUIRED').length,requests:cache.size,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Alternate replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

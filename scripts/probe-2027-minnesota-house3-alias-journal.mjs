// #1697: only four previously held, exact-pinned legacy ordinal aliases.
// Independent full-roster journal comparison; no original retention or admission.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,compatible} from './probe-2027-minnesota-journal-ambiguity.mjs';
const root='docs/evaluation/source-proof/2027-minnesota-';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,m)=>{if(!x)throw Error(m)};
const keys=['15496:257:HF445:2021-02-10:376:1','15496:257:HF445:2021-02-18:519:3','15496:257:HF3035:2022-03-03:7988:2','15496:257:HF3035:2022-03-03:7988:3'];
const guard={rawBodyRetained:false,originalsVerifiedForAdmission:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
export function queue(){
 const prior=read('baseline-exception-semantic-supplement-20261207'),replay=read('house3-exact-source-replay-20261209'),routes=buildQueue().targets;
 check(prior.ownerIssue===1697&&replay.ownerIssue===1697&&replay.summary.matched===9,'SCOPE');
 return keys.map(key=>{
  const matches=prior.replayRoutes.filter(x=>x.key===key&&x.route==='EXACT_LEGACY_TO_PANEL_ORDINAL');
  check(matches.length===1,'FROZEN_ROUTE');
  const p=matches[0],a=p.ordinalCrosswalk,j=routes.find(x=>x.htmlUrl===p.journalUrl),source=replay.sources.find(x=>x.sourceUrl===p.detailUrl),row=source?.legacyComparisons.find(x=>x.eventKey===a.legacyEventKey);
  check(a.lrlId==='15496'&&a.legacyEventKey===key.slice(6)&&j?.date===a.date&&source?.exactByteMatch===true&&source.bodySha256===p.expectedDetailSha256&&source.bodyBytes===p.detailBytes&&row?.panelEventKey===a.panelEventKey&&row.strictEventKeyMismatch===true&&row.fields.length===0&&row.choice===a.choice&&row.yeas===a.yeas&&row.nays===a.nays,'FROZEN_ALIAS');
  return {key,p,a,j};
 });
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const targets=queue(),cache=new Map,budget={bytes:0},start=Date.now(),out=[];
 async function get(url,digest,bytes){
  check(/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=257&BillNumber=HF(?:0445|3035)|cco\/journals\/2021-22\/J(?:0210012|0218016|0303073)\.htm)$/.test(url)&&/^[a-f0-9]{64}$/.test(digest)&&bytes>0&&bytes<=2097152,'SOURCE_SCOPE');
  if(!cache.has(url)){check(cache.size<5&&Date.now()-start<180000&&budget.bytes<33554432,'BUDGET');try{cache.set(url,{data:await capture(url,budget)})}catch(e){cache.set(url,{error:e})}}
  const v=cache.get(url);if(v.error)throw v.error;check(v.data.raw.length===bytes&&sha(v.data.raw)===digest,'SOURCE_PIN_DRIFT');return v.data.html;
 }
 for(const {key,p,a,j} of targets){
  const base={key,legacyEventKey:a.legacyEventKey,panelEventKey:a.panelEventKey,bill:a.bill,date:a.date,detailPage:a.journalPage,choice:a.choice,yeas:a.yeas,nays:a.nays,detail:{url:p.detailUrl,sha256:p.expectedDetailSha256,bytes:p.detailBytes},journal:{url:p.journalUrl,sha256:p.journalSha256,bytes:p.journalBytes},...guard};
  try{
   const detail=await get(p.detailUrl,p.expectedDetailSha256,p.detailBytes),panel=parseFrozenPanel(detail,{lrlId:a.lrlId,eventKey:a.panelEventKey,bill:a.bill,detailDate:a.date,detailPage:a.journalPage,choice:a.choice,yeas:a.yeas,nays:a.nays});
   const journal=await get(p.journalUrl,p.journalSha256,p.journalBytes),{rolls,stages}=extractRolls(htmlSegments(journal,j.date,j.day));
   const same=rolls.filter(r=>r.yeas===a.yeas&&r.nays===a.nays&&r.choices[a.lrlId]===a.choice&&r.canonicalRosterSha256===panel.canonicalRosterSha256);
   const page=same.filter(r=>+a.journalPage>=r.firstPrintedPage&&+a.journalPage<=r.lastPrintedPage);
   const strict=page.filter(r=>r.bill===a.bill&&compatible(panel,r).match);
   const knownCompetitors=j.targets.filter(t=>t.lrlId===a.lrlId&&t.eventKey!==a.legacyEventKey&&t.bill===a.bill&&t.yeas===a.yeas&&t.nays===a.nays&&t.choice===a.choice).map(t=>({eventKey:t.eventKey,page:t.journalPage}));
   out.push({...base,panel,stages,rosterMatches:same.map(r=>({...r,semantic:compatible(panel,r)})),pageMatchCount:page.length,strictMatchCount:strict.length,knownCompetitors,status:'JOURNAL_REVIEW_REQUIRED',newStrongPromotion:false});
  }catch(e){out.push({...base,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',newStrongPromotion:false})}
 }
 check(out.length===4&&new Set(out.map(r=>r.key)).size===4,'ACCOUNTING');
 for(const r of out)console.log('MNALIASJOURNAL_ROW '+JSON.stringify(r));
 console.log('MNALIASJOURNAL_SUMMARY '+JSON.stringify({targets:out.length,reviewable:out.filter(r=>r.status==='JOURNAL_REVIEW_REQUIRED').length,holds:out.filter(r=>r.status==='HOLD').length,requests:cache.size,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Alias journal replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

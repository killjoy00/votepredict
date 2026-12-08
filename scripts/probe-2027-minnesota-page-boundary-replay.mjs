// #1697: exact four-key page-boundary recheck. No original retention, admission,
// page-tolerance change, production credentials or runtime application path.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,compatible} from './probe-2027-minnesota-journal-ambiguity.mjs';
const root='docs/evaluation/source-proof/2027-minnesota-';
const read=n=>JSON.parse(readFileSync(root+n,'utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(v,m)=>{if(!v)throw Error(m)};
const hex=x=>/^[a-f0-9]{64}$/.test(x??'');
const key=x=>x.lrlId+':'+x.eventKey;
export const frozenKeys=[
 '15496:249:HF2542:2019-05-06:5610:11',
 '15524:249:HF2542:2019-05-06:5610:11',
 '15496:257:HF2725:2022-05-22:13343:2',
 '15496:257:SF3008:2022-05-11:13082:1'
];
const guard={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
export function loadPageBoundaryQueue(){
 const supp=read('baseline-exception-semantic-supplement-20261207.json');
 const base=read('baseline-acceptance-crosswalk-20261207.json');
 const routes=new Map(buildQueue().targets.map(j=>[j.htmlUrl,j]));
 check(supp.ownerIssue===1697&&base.ownerIssue===1697&&supp.servingEligible===false&&base.servingEligible===false,'FROZEN_SCOPE');
 const rows=frozenKeys.map(k=>{
  const p=supp.replayRoutes.filter(x=>x.key===k),b=base.rows.filter(x=>x.key===k);
  check(p.length===1&&b.length===1,'FROZEN_KEY');
  const a=p[0],t=b[0],j=routes.get(a.journalUrl),m=a.alternate;
  check(j&&j.targets.filter(x=>key(x)===k).length===1&&j.date===t.detailDate&&a.route==='EVENT_SPECIFIC_FULL_ROSTER_CONTEXT'&&a.fullRosterAnywhere===1&&a.legacyPage===t.detailPage&&a.detailUrl===t.sourceUrl&&a.expectedDetailSha256===t.priorDetailSha256&&hex(a.expectedDetailSha256)&&hex(a.journalSha256)&&hex(m?.canonicalRosterSha256)&&hex(m?.journalContextSha256)&&hex(m?.billAnchor?.textSha256)&&m.bill===k.split(':')[2]&&m.semantic?.match===true&&m.firstPrintedPage===Number(t.detailPage)+1&&m.lastPrintedPage===m.firstPrintedPage&&['passage','repassage'].includes(m.semantic.expected),'FROZEN_CONTEXT');
  check(Number.isInteger(a.detailBytes)&&a.detailBytes>0&&a.detailBytes<=2097152&&Number.isInteger(a.journalBytes)&&a.journalBytes>0&&a.journalBytes<=2097152,'SOURCE_CAP');
  return {t:{lrlId:k.split(':')[0],eventKey:k.slice(k.indexOf(':')+1),bill:m.bill,detailDate:t.detailDate,detailPage:t.detailPage,choice:t.choice,yeas:t.yeas,nays:t.nays,detailSourceUrl:a.detailUrl,detailBodySha256:a.expectedDetailSha256,detailBodyBytes:a.detailBytes,journalSourceUrl:a.journalUrl,journalBodySha256:a.journalSha256,journalBodyBytes:a.journalBytes,legislativeDate:j.date},p:a,j};
 });
 check(new Set(rows.flatMap(({t})=>[t.detailSourceUrl,t.journalSourceUrl])).size===6,'URL_SCOPE');
 return rows;
}
export function assessPageBoundary(t,p,panel,rolls,allKnown){
 check(frozenKeys.includes(key(t))&&p.key===key(t),'TARGET_SCOPE');
 check(panel.ordinal===p.panel.ordinal&&panel.description===p.panel.description&&panel.amendment===p.panel.amendment&&panel.canonicalRosterSha256===p.panel.canonicalRosterSha256&&panel.namedListSha256===p.panel.namedListSha256,'PANEL_DRIFT');
 const same=rolls.filter(r=>r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&r.canonicalRosterSha256===panel.canonicalRosterSha256);
 check(same.length===1,'ROSTER_NOT_UNIQUE');
 const m=same[0],a=p.alternate;
 check(m.rollId===a.rollId&&m.bill===t.bill&&m.bill===a.bill&&m.firstPrintedPage===a.firstPrintedPage&&m.lastPrintedPage===a.lastPrintedPage&&m.question===a.question&&m.outcome===a.outcome&&m.journalContextSha256===a.journalContextSha256&&m.canonicalRosterSha256===a.canonicalRosterSha256&&m.billAnchor?.textSha256===a.billAnchor.textSha256&&m.billAnchor?.page===a.billAnchor.page&&hex(m.namedListSha256),'PINNED_CONTEXT_DRIFT');
 check(compatible(panel,m).match===true,'QUESTION_MISMATCH');
 // The explicit expected actual page is evidence, never a global +/-1 match.
 // Same-member distinct keys at either exact page remain a collision.
 const competitors=allKnown.filter(x=>key(x)!==key(t)&&x.lrlId===t.lrlId&&x.bill===t.bill&&x.yeas===t.yeas&&x.nays===t.nays&&x.choice===t.choice&&[String(t.detailPage),String(m.firstPrintedPage)].includes(String(x.journalPage??x.detailPage)));
 check(competitors.length===0,'OTHER_KNOWN_TUPLE_COMPETITOR');
 return {status:'EXACT_EVENT_SPECIFIC_PAGE_BOUNDARY',legacyDetailPage:t.detailPage,actualJournalPage:m.firstPrintedPage,match:m,fullRosterAnywhere:1,competitorKeys:[]};
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const rows=loadPageBoundaryQueue(),cache=new Map,budget={bytes:0},start=Date.now(),out=[];let requests=0;
 async function get(u,pin,bytes){
  check(/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=(?:249|257)&BillNumber=[HS]F\d+|cco\/journals\/(?:2019-20|2021-22)\/J\d+\.htm)$/.test(u),'URL_SCOPE');
  if(!cache.has(u)){
   check(++requests<=6&&Date.now()-start<180000&&budget.bytes<33554432,'BUDGET');
   try{cache.set(u,{data:await capture(u,budget)})}catch(e){cache.set(u,{error:e})}
  }
  const v=cache.get(u);if(v.error)throw v.error;
  check(sha(v.data.raw)===pin&&v.data.raw.length===bytes,'SOURCE_PIN_DRIFT');return v.data.html;
 }
 for(const {t,p,j} of rows){
  try{
   const html=await get(t.detailSourceUrl,t.detailBodySha256,t.detailBodyBytes);
   const panel=parseFrozenPanel(html,t);
   const journal=await get(t.journalSourceUrl,t.journalBodySha256,t.journalBodyBytes);
   const rolls=extractRolls(htmlSegments(journal,j.date,j.day)).rolls;
   out.push({...t,...guard,panel,...assessPageBoundary(t,p,panel,rolls,j.targets)});
  }catch(e){out.push({...t,...guard,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'})}
 }
 check(out.length===4&&new Set(out.map(key)).size===4,'ACCOUNTING');
 for(const row of out)console.log('MNPAGE_ROW '+JSON.stringify(row));
 console.log('MNPAGE_SUMMARY '+JSON.stringify({targets:4,requests,bytes:budget.bytes,matched:out.filter(x=>x.status==='EXACT_EVENT_SPECIFIC_PAGE_BOUNDARY').length,held:out.filter(x=>x.status==='HOLD').length,rawBodiesRetained:0,newVotesInserted:0,servingEligible:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Page boundary replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

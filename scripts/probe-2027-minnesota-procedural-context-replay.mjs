// #1697: public-only, event-specific recheck of five previously held procedural choices.
// No general matcher changes, source retention, canonical writes, or production access.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls,fetchPdf,readPdf} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel} from './probe-2027-minnesota-journal-ambiguity.mjs';
const root='docs/evaluation/source-proof/2027-minnesota-';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex'), key=x=>x.lrlId+':'+x.eventKey;
const check=(v,m)=>{if(!v)throw Error(m)};
const targets={
 '15393:239:SF887:2013-05-01:4173:1':{kind:'REREFERRAL',description:'S.F. NO. 887 CALENDAR FOR THE DAY Dean, M. motion Re-Referral',question:'The question was taken on the Dean, M., motion and the roll was called.',anchor:'Pursuant to rule 3.34, Dean, M., moved that S. F. No. 887, the fifth engrossment, as amended, be re-referred to the Committee on Rules and Legislative Administration.',outcome:'The motion did not prevail.'},
 '15496:246:HF4133:2018-05-18:no-journal:3':{kind:'CONCURRENCE_MOTION',description:'H.F. NO. 4133 MESSAGES FROM THE SENATE Motion to Concur',question:'The question was taken on the Anderson, P., motion and the roll was called.',anchor:'Anderson, P., moved that the House concur in the Senate amendments to H. F. No. 4133 and that the bill be repassed as amended by the Senate.',outcome:'The motion prevailed.'},
 '15496:246:SF3133:2018-03-19:7539:1':{kind:'CONSTITUTIONAL_URGENCY_AND_SUSPENSION',description:'S.F. NO. 3133 FIRST READING OF SENATE FILES Torkelson motion - Suspension of Rules',question:'The question was taken on the Torkelson motion and the roll was called.',anchor:'Pursuant to Article IV, Section 19, of the Constitution of the state of Minnesota, Torkelson moved that the rule therein be suspended and an urgency be declared and that the rules of the House be so far suspended so that S. F. No. 3133 be given its second and third readings and be placed upon its final passage.',outcome:'The motion prevailed.'},
 '15496:249:SF2898:2020-05-17:8750:1':{kind:'CONSTITUTIONAL_URGENCY_AND_SUSPENSION',description:'MOTIONS AND RESOLUTIONS S. F. No. 2898 Winkler motion',question:'The question was taken on the Winkler motion and the roll was called.',anchor:'Pursuant to Article IV, Section 19, of the Constitution of the state of Minnesota, Winkler moved that the rule therein be suspended and an urgency be declared so that S. F. No. 2898 be given its second and third readings and be placed upon its final passage.',outcome:'The motion prevailed.'},
 '15524:249:SF2898:2020-05-17:8750:1':{kind:'CONSTITUTIONAL_URGENCY_AND_SUSPENSION',description:'MOTIONS AND RESOLUTIONS S. F. No. 2898 Winkler motion',question:'The question was taken on the Winkler motion and the roll was called.',anchor:'Pursuant to Article IV, Section 19, of the Constitution of the state of Minnesota, Winkler moved that the rule therein be suspended and an urgency be declared so that S. F. No. 2898 be given its second and third readings and be placed upon its final passage.',outcome:'The motion prevailed.'}
};
const guard={originalRetained:false,originalsVerifiedForAdmission:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
export function queue(){
 const routes=buildQueue().targets;
 const known=read('candidate-evidence-ledger-20261206');
 const files=['broad-replay-results-20261207-part-01','broad-replay-results-20261207-part-02','recovered-roster-replay-results-20261207-part-02','recovered-roster-replay-results-20261207-part-03'];
 return Object.entries(targets).map(([k,s])=>{
  const matches=files.flatMap(n=>read(n).rows.filter(x=>key(x)===k).map(x=>({t:x,priorEvidencePath:root+n+'.json'})));
  check(matches.length===1,'FROZEN_KEY');
  const {t,priorEvidencePath}=matches[0],j=routes.find(j=>j.htmlUrl===t.journalSourceUrl.replace(/\.pdf$/i,'.htm'));
  check(j&&j.date===t.legislativeDate&&j.targets.filter(x=>key(x)===k).length===1&&known.rows.some(x=>x.key===k&&['HOLD','SINGLE_PARSER'].includes(x.tier)),'FROZEN_SCOPE');
  check(t.status==='HOLD'&&t.reason==='QUESTION_KIND_OR_ACTOR_UNRESOLVED'&&t.diag.tupleCount===1&&t.diag.rosterMatchCount===1&&t.diag.fullRosterAnywhere===1&&t.diag.alternateCount===1,'PRIOR_UNIQUENESS');
  check(t.panel.description===s.description&&t.diag.alternates[0].question===s.question&&t.diag.alternates[0].billAnchor.text===s.anchor&&t.diag.alternates[0].outcome===s.outcome,'EXACT_SEMANTIC_CONTEXT');
  return {t,s,j,priorEvidencePath};
 });
}
export function assess(t,s,panel,rolls,allKnown){
 for(const f of ['ordinal','description','amendment','canonicalRosterSha256','namedListSha256'])check(panel[f]===t.panel[f],'PANEL_DRIFT');
 const same=rolls.filter(r=>r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&r.canonicalRosterSha256===panel.canonicalRosterSha256);
 check(same.length===1,'ROSTER_NOT_UNIQUE');
 const m=same[0],a=t.diag.alternates[0];
 for(const f of ['rollId','bill','firstPrintedPage','lastPrintedPage','question','outcome','canonicalRosterSha256','journalContextSha256'])check(m[f]===a[f],'PINNED_CONTEXT_DRIFT');
 check(m.bill===t.bill&&m.question===s.question&&m.outcome===s.outcome&&m.billAnchor?.text===s.anchor&&m.billAnchor.textSha256===a.billAnchor.textSha256&&m.billAnchor.page===a.billAnchor.page&&/^[a-f0-9]{64}$/.test(m.namedListSha256),'SEMANTIC_OR_PIN_DRIFT');
 check(t.detailPage===null||(+t.detailPage>=m.firstPrintedPage&&+t.detailPage<=m.lastPrintedPage),'PAGE_DRIFT');
 if(t.priorStatus==='RECOVERY_MACHINE_MATCH')for(const f of ['rollId','question','outcome','namedListSha256','journalContextSha256','firstPrintedPage','lastPrintedPage'])check(m[f]===t[f],'RECOVERY_EVIDENCE_DRIFT');
 const competitors=allKnown.filter(x=>key(x)!==key(t)&&x.lrlId===t.lrlId&&x.bill===t.bill&&x.yeas===t.yeas&&x.nays===t.nays&&x.choice===t.choice&&(!x.journalPage||(+x.journalPage>=m.firstPrintedPage&&+x.journalPage<=m.lastPrintedPage)));
 check(!competitors.length,'OTHER_KNOWN_TUPLE_COMPETITOR');
 return {status:'EXACT_EVENT_SPECIFIC_PROCEDURAL_CONTEXT',motionKind:s.kind,match:m,competitorKeys:[],fullRosterAnywhere:1};
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const q=queue(),cache=new Map,budget={bytes:0,requests:0,started:Date.now()},out=[];
 async function get(url,pin,bytes){
  check(/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=(?:239|246|249)&BillNumber=[HS]F\d+|cco\/journals\/(?:2013-14|2017-18|2019-20)\/J\d+\.(?:htm|pdf))$/.test(url),'URL_SCOPE');
  check(Number.isInteger(bytes)&&bytes>0&&bytes<=2097152,'SOURCE_CAP');
  if(!cache.has(url)){check(cache.size<8&&Date.now()-budget.started<180000&&budget.bytes<33554432,'BUDGET');try{cache.set(url,{data:url.endsWith('.pdf')?{raw:await fetchPdf(url,budget)}:await capture(url,budget)})}catch(e){cache.set(url,{error:e})}}
  const v=cache.get(url);if(v.error)throw v.error;check(sha(v.data.raw)===pin&&v.data.raw.length===bytes,'SOURCE_PIN_DRIFT');return v.data;
 }
 for(const {t,s,j,priorEvidencePath} of q){
  const base={key:key(t),lrlId:t.lrlId,eventKey:t.eventKey,bill:t.bill,detailDate:t.detailDate,detailPage:t.detailPage,choice:t.choice,yeas:t.yeas,nays:t.nays,detailSourceUrl:t.detailSourceUrl,detailBodySha256:t.detailBodySha256,detailBodyBytes:t.detailBodyBytes,journalSourceUrl:t.journalSourceUrl,journalBodySha256:t.journalBodySha256,journalBodyBytes:t.journalBodyBytes,legislativeDate:t.legislativeDate,detailPinRecovered:t.detailPinRecovered===true,priorEvidencePath,...guard};
  try{const d=await get(t.detailSourceUrl,t.detailBodySha256,t.detailBodyBytes),jbody=await get(t.journalSourceUrl,t.journalBodySha256,t.journalBodyBytes);const panel=parseFrozenPanel(d.html,t),parsed=t.journalSourceUrl.endsWith('.pdf')?readPdf(jbody.raw,j.date,j.day):htmlSegments(jbody.html,j.date,j.day);out.push({...base,panel,...assess(t,s,panel,extractRolls(parsed).rolls,j.targets)});}
  catch(e){out.push({...base,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'});}
 }
 check(out.length===5&&new Set(out.map(x=>x.key)).size===5,'ACCOUNTING');
 for(const row of out)console.log('MNPROCEDURAL_ROW '+JSON.stringify(row));
 console.log('MNPROCEDURAL_SUMMARY '+JSON.stringify({targets:5,matched:out.filter(x=>x.status==='EXACT_EVENT_SPECIFIC_PROCEDURAL_CONTEXT').length,held:out.filter(x=>x.status==='HOLD').length,sourceBodies:cache.size,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Procedural replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

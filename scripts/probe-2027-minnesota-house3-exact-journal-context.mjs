// #1697: three still-held, exact-pinned legacy ordinal aliases.
// Independent full-roster journal comparison; no original retention or admission.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,canonicalRoster} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel,compatible} from './probe-2027-minnesota-journal-ambiguity.mjs';
const root='docs/evaluation/source-proof/2027-minnesota-';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,m)=>{if(!x)throw Error(m)};
const keys=['15496:257:HF445:2021-02-10:376:1','15496:257:HF445:2021-02-18:519:3','15496:257:HF3035:2022-03-03:7988:2'];
const people={'15393':'Dorholt','15496':'Munson','15524':'Cantrell'};
const name=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, (?:[A-Z]\. ?){1,3})?$/u;
const normalName=s=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const billRefs=s=>{
 const out=[];
 for(const m of s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d{1,5})\b/gi))out.push(m[1].toUpperCase()+'F'+Number(m[2]));
 for(const m of s.matchAll(/\b(?:House Concurrent Resolution|H\s*\.\s*C\s*\.\s*R\s*\.?)\s*(?:No\.?\s*)?(\d{1,4})\b/gi))out.push('HC'+Number(m[1]));
 for(const m of s.matchAll(/\b(?:House Resolution|H\s*\.\s*R\s*\.?)\s*(?:No\.?\s*)?(\d{1,4})\b/gi))out.push('HR'+Number(m[1]));
 return [...new Set(out)];
};
const countRE=/\bThere (?:were|was) (\d{1,3}) yeas? and (\d{1,3}) nays? as follows:\s*$/i;
const questionRE=/^The (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\.$/i;
const outcomeRE=/^(?:The (?:bill|motion|amendment|resolution|question|report|conference committee report|first portion|second portion)\b.{0,300}(?:prevailed|adopted|passed|repassed|concurred|agreed to|not prevail|not adopted|not pass|not passed|lost|failed)\.?|So it was the judgment of the House\b.{0,300}\.)$/i;
const marker=s=>s==='* * *';
const skip=(a,i)=>{let n=0;while(marker(a[i]?.s)&&n++<2)i++;return i};
function list(a,start,count){
 let at=start,names=[];
 for(let k=0;k<count;k++){at=skip(a,at);const s=a[at++]?.s;if(!s||!name.test(s))return null;names.push(s)}
 return {names,next:skip(a,at)};
}
function context(q,prior,excused){
 const direct=[...new Set([...billRefs(q),...excused.flatMap(x=>billRefs(x.s))])];
 if(direct.length===1)return {bill:direct[0],method:'explicit_question_or_excusal_reference',anchor:excused.find(x=>billRefs(x.s).includes(direct[0]))??null};
 if(direct.length>1)return null;
 const passage=/\b(?:passage|repassage) of the bill\b/i.test(q);
 const actor=/\bon the ([A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.)?),? (?:motion|amendment)\b/u.exec(q)?.[1];
 const appeal=/Shall the decision of .+ stand as the judgment of the House\?/i.test(q);
 for(let i=prior.length-1;i>=0;i--){
  const x=prior[i],refs=billRefs(x.s);if(!refs.length)continue;
  if(refs.length!==1)return null;
  const after=prior.slice(i+1);
  if(after.some(y=>billRefs(y.s).some(b=>b!==refs[0])))return null;
  if(passage){
   if(i<prior.length-40||!/^([HS])\s*\.\s*F\s*\.\s*No\.?\s*\d+\s*,\s*A bill for an act\b/i.test(x.s)||!after.some(y=>/\b(?:placed upon its (?:final passage|repassage)|read for the third time)\b/i.test(y.s)))return null;
  }else if(actor){
   if(i<prior.length-120||!x.s.toLowerCase().includes(actor.toLowerCase())||!/\b(?:moved|offered|requested|amend|suspend|adopt|reconsider|concur)\b/i.test(x.s))return null;
  }else if(appeal){
   if(i<prior.length-100||!/\b(?:moved|offered|amend|point of order)\b/i.test(x.s)||!after.some(y=>/\bappealed the decision\b/i.test(y.s)))return null;
  }else return null;
  return {bill:refs[0],method:'explicit_local_reference_and_question_context',anchor:{page:x.page,text:x.s.slice(0,1000),textSha256:sha(x.s)}};
 }
 return null;
}
function extractTargetRolls(parsed,target){
 const rolls=[],stages={tallies:0,questions:0,rosters:0,outcomes:0,explicitContext:0},bad=new Set(parsed.duplicatedPages);
 for(const seg of parsed.segments){
  const a=seg.blocks;let boundary=0;
  for(let i=0;i<a.length;i++){
   const m=countRE.exec(a[i].s);if(!m)continue;stages.tallies++;
   const yeas=+m[1],nays=+m[2];if(yeas+nays<1||yeas+nays>134){boundary=i+1;continue}
   let q=a[i].s.slice(0,m.index).trim(),qidx=i,excused=[];
   if(!questionRE.test(q)){
    q='';
    for(let k=i-1;k>=Math.max(boundary,i-6);k--){
     if(marker(a[k].s))continue;
     if(/^Pursuant to rule\b.*\bexcused from voting\b/i.test(a[k].s)){excused.unshift(a[k]);continue}
     if(questionRE.test(a[k].s)){q=a[k].s;qidx=k}break;
    }
   }
   const prior=a.slice(Math.max(boundary,qidx-240),qidx);boundary=i+1;
   if(!q)continue;stages.questions++;
   const ystart=skip(a,i+1);if(!/^Those who voted in the affirmative were:$/i.test(a[ystart]?.s??''))continue;
   const y=list(a,ystart+1,yeas);if(!y)continue;
   let nstart=y.next;if(/^Those who voted in the negative were:$/i.test(a[nstart]?.s??''))nstart++;else if(nays)continue;
   const n=list(a,nstart,nays);if(!n)continue;
   if(new Set([...y.names,...n.names].map(normalName)).size!==yeas+nays)continue;
   stages.rosters++;const end=n.next,outcome=a[end]?.s??'';boundary=end+1;
   const exactOutcome=(target.key==='15496:257:HF445:2021-02-10:376:1'&&a[qidx].page===376&&a[end].page===376&&yeas===70&&nays===62&&q==='The question was taken on the adoption of the Majority Report from the Committee on Ways and Means relating to H. F. No. 445 and the roll was called.'&&outcome==='The Majority Report from the Committee on Ways and Means relating to H. F. No. 445 was adopted.')||(target.key==='15496:257:HF445:2021-02-18:519:3'&&a[qidx].page===519&&a[end].page===520&&yeas===62&&nays===72&&q==='The question was taken on the passage of the bill and the roll was called.'&&outcome==='The bill was not passed, as amended.');
   if(!outcomeRE.test(outcome)&&!exactOutcome)continue;stages.outcomes++;
   const pages=[a[qidx].page,a[end].page];
   if(seg.pages.some(p=>p>=pages[0]&&p<=pages[1]&&bad.has(p)))continue;
   let ctx=context(q,prior,excused),chain=null;
   if(target.key==='15496:257:HF3035:2022-03-03:7988:2'&&a[qidx].page===7987&&a[end].page===7988&&q==='The question recurred on the Petersburg amendment, as amended, and the roll was called.'&&outcome==='The motion prevailed and the amendment, as amended, was adopted.'&&yeas===132&&nays===0){
    const anchors=a.slice(0,qidx).map((x,i)=>({...x,i})).filter(x=>x.page===7983&&x.s==='Petersburg moved to amend H. F. No. 3035, the first engrossment, as follows:');
    if(anchors.length===1){const anchor=anchors[0],blocks=a.slice(anchor.i,qidx),refs=[...new Set(blocks.flatMap(x=>billRefs(x.s)))],west=blocks.filter(x=>x.s==='West moved to amend the Petersburg amendment to H. F. No. 3035, the first engrossment, as follows:'),westQuestion=blocks.filter(x=>x.s.startsWith('The question was taken on the West amendment to the Petersburg amendment and the roll was called.')),westOutcome=blocks.filter(x=>x.s==='The motion prevailed and the amendment to the amendment was adopted.');
     if(refs.length===1&&refs[0]==='HF3035'&&west.length===1&&westQuestion.length===1&&westOutcome.length===1&&blocks.indexOf(west[0])<blocks.indexOf(westQuestion[0])&&blocks.indexOf(westQuestion[0])<blocks.indexOf(westOutcome[0])&&!blocks.some(x=>/^(?:The bill was (?:passed|not passed)|The motion (?:prevailed|did not prevail) and the amendment(?:, as amended,)? was (?:not )?adopted\.)/.test(x.s))){
      chain={anchorPage:anchor.page,anchorText:anchor.s,west:west[0],westQuestion:westQuestion[0],westOutcome:westOutcome[0],allBillReferences:refs,proceduralQuestions:blocks.filter(x=>/^(?:The question|The vote) (?:was taken|recurred)/.test(x.s)).map(x=>({page:x.page,text:x.s})),contextSha256:sha(blocks.map(x=>x.page+':'+x.s).join('\n')),blockCount:blocks.length};ctx={bill:'HF3035',method:'exact_event_specific_nested_amendment_recurrence',anchor:{page:anchor.page,text:anchor.s,textSha256:sha(anchor.s)}};
     }
    }
   }
   if(ctx)stages.explicitContext++;
   const choices=Object.fromEntries(Object.entries(people).map(([id,s])=>[id,y.names.includes(s)?'yea':n.names.includes(s)?'nay':null]));
   const local=prior.slice(-12).filter(x=>x.s.length<=1200).map(x=>({page:x.page,text:x.s}));
   rolls.push({exactOutcome,chain,rollId:seg.id+':'+qidx,firstPrintedPage:pages[0],lastPrintedPage:pages[1],question:q,outcome,yeas,nays,choices,bill:ctx?.bill??null,contextMethod:ctx?.method??null,billAnchor:ctx?.anchor??null,contextTail:local,namedListSha256:sha(JSON.stringify([y.names,n.names])),canonicalRosterSha256:canonicalRoster(y.names,n.names),journalContextSha256:sha(a.slice(qidx,end+1).map(x=>x.page+':'+x.s).join('\n'))});
  }
 }
 return {rolls,stages};
}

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
   const journal=await get(p.journalUrl,p.journalSha256,p.journalBytes),{rolls,stages}=extractTargetRolls(htmlSegments(journal,j.date,j.day),{key});
   const same=rolls.filter(r=>r.yeas===a.yeas&&r.nays===a.nays&&r.choices[a.lrlId]===a.choice&&r.canonicalRosterSha256===panel.canonicalRosterSha256);
   const page=same.filter(r=>+a.journalPage>=r.firstPrintedPage&&+a.journalPage<=r.lastPrintedPage);
   const strict=page.filter(r=>r.bill===a.bill&&(key==='15496:257:HF445:2021-02-10:376:1'?r.exactOutcome&&panel.description==='H.F. NO. 445 REPORTS OF STANDING COMMITTEES AND DIVISIONS Adoption':key==='15496:257:HF445:2021-02-18:519:3'?r.exactOutcome&&compatible(panel,r).match:!!r.chain&&compatible(panel,r).match));
   const knownCompetitors=j.targets.filter(t=>t.lrlId===a.lrlId&&t.eventKey!==a.legacyEventKey&&t.bill===a.bill&&t.yeas===a.yeas&&t.nays===a.nays&&t.choice===a.choice).map(t=>({eventKey:t.eventKey,page:t.journalPage}));
   out.push({...base,panel,stages,rosterMatches:same.map(r=>({...r,semantic:compatible(panel,r)})),pageMatchCount:page.length,strictMatchCount:strict.length,knownCompetitors,status:strict.length===1?'EXACT_EVENT_REVIEW_CANDIDATE':'HOLD_EXPLICIT_CONTEXT_OR_OUTCOME',newStrongPromotion:false});
  }catch(e){out.push({...base,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',newStrongPromotion:false})}
 }
 check(out.length===3&&new Set(out.map(r=>r.key)).size===3,'ACCOUNTING');
 for(const r of out)console.log('MNHOUSE3EXACTJOURNAL_ROW '+JSON.stringify(r));
 console.log('MNHOUSE3EXACTJOURNAL_SUMMARY '+JSON.stringify({targets:out.length,reviewable:out.filter(r=>r.status==='EXACT_EVENT_REVIEW_CANDIDATE').length,holds:out.filter(r=>r.status!=='EXACT_EVENT_REVIEW_CANDIDATE').length,requests:cache.size,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Alias journal replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

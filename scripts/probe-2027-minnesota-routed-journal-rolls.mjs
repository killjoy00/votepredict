// #1697: bounded keyless journal crossmatch. Discovery only, never production admission.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {blocksFor,capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const check=(x,e)=>{if(!x)throw Error(e)};
const people={'15393':'Dorholt','15496':'Munson','15524':'Cantrell'};
const key=x=>x.lrlId+':'+x.eventKey;
const dir='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(dir+n,'utf8'));
const normalize=s=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// Older House journals use compound initials (e.g. Ward, J.A.) and literal
// "* * *" separators around printed-page headings. Accept those exact forms,
// not arbitrary skipped paragraphs. Keep complete counts and disjoint rosters.
const rosterName=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, (?:[A-Z]\. ?){1,3})?$/u;
function skipPageMarkers(blocks,i){
 let k=0;while(blocks[i]?.s==='* * *'&&k<2){i++;k++}return i;
}
function readRoster(blocks,i,n){
 const names=[];
 for(let k=0;k<n;k++){
  i=skipPageMarkers(blocks,i);
  const v=blocks[i]?.s;if(!v||!rosterName.test(v))return null;
  names.push(v);i++;
 }
 return {names,next:skipPageMarkers(blocks,i)};
}
const billRefs=s=>[...new Set([...s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d{1,5})\b/gi)].map(m=>m[1].toUpperCase()+'F'+Number(m[2])))];
const questionPattern=/^((?:The|the) (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\.)\s*(?:There were (\d{1,3}) yeas and (\d{1,3}) nays as follows:)?$/i;
const countPattern=/^There were (\d{1,3}) yeas and (\d{1,3}) nays as follows:$/i;
const explicitDisposition=/^(?:The (?:bill|motion|amendment|resolution|question|report|conference committee report|first portion|second portion)\b.{0,300}(?:prevailed|adopted|passed|repassed|concurred|agreed to|not prevail|not adopted|not pass|not passed|lost|failed)\.?|So it was the judgment of the House\b.{0,300}\.)$/i;
function billContext(question,between,excused){
 const direct=[...new Set([...billRefs(question),...excused.flatMap(x=>billRefs(x.s))])];
 if(direct.length===1)return {bill:direct[0],method:'question_or_excusal_explicit_bill',anchor:excused.find(x=>billRefs(x.s).includes(direct[0]))??null};
 if(direct.length>1)return null;
 // Only local explicit procedural/bill-title context after the preceding roll. Never use a prior bill as a global default.
 const anchors=between.filter(x=>billRefs(x.s).length===1&&(/^\s*[HS]\s*\.\s*F\s*\.\s*No\.?\s*\d+\s*,\s*A bill for an act\b/i.test(x.s)||/\b(?:moved|offered|appealed|requested|read|reported|placed|adopt|concur|reconsider|amend|suspend|urgency)\b/i.test(x.s)));
 const last=anchors.at(-1);if(!last)return null;
 const id=billRefs(last.s)[0];
 const passage=/\b(?:passage|repassage) of the bill\b/i.test(question);
 if(passage){
  if(!between.slice(-12).some(x=>/\b(?:placed upon its (?:final passage|repassage)|read for the third time)\b/i.test(x.s)))return null;
  if(!between.slice(-30).includes(last))return null;
 } else {
  if(!/\b(?:moved|offered|requested|amend|suspend|urgency|reconsider|concur)\b/i.test(last.s))return null;
  const actor=/^([A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.)?) (?:moved|offered|requested)\b/u.exec(last.s)?.[1];
  if(!actor||(!question.toLowerCase().includes(actor.toLowerCase())&&!/Shall the decision of .+ stand as the judgment of the House\?/i.test(question)))return null;
  if(/Shall the decision of /i.test(question)&&!between.slice(between.indexOf(last)).some(x=>/\bappealed the decision\b/i.test(x.s)))return null;
 }
 if(between.slice(between.indexOf(last)+1).some(x=>billRefs(x.s).some(ref=>ref!==id)))return null;
 return {bill:id,method:'local_explicit_bill_anchor',anchor:{page:last.page,text:last.s.slice(0,800),textSha256:sha(last.s)}};
}
export function parseRoutedRolls(blocks){
 const rolls=[],stages={questionMarkers:0,tallied:0,fullRoster:0,explicitDisposition:0,explicitBill:0};let previousBoundary=0;
 for(let i=0;i<blocks.length;i++){
  let m=questionPattern.exec(blocks[i].s);if(!m)continue;
  stages.questionMarkers++;
  const q=m[1],between=blocks.slice(Math.max(previousBoundary,i-220),i);
  // Even a failed roll marker prevents borrowing a prior roll's bill context.
  previousBoundary=i+1;
  let yeas=m[2]?+m[2]:null,nays=m[3]?+m[3]:null,j=i,excused=[];
  if(yeas===null){
   while(excused.length<4&&/^Pursuant to rule\b.*\bexcused from voting\b/i.test(blocks[j+1]?.s??''))excused.push(blocks[++j]);
   const c=countPattern.exec(blocks[++j]?.s??'');if(!c)continue;yeas=+c[1];nays=+c[2];
  }
  if(yeas+nays<1||yeas+nays>134)continue;stages.tallied++;
  const affirmativeAt=skipPageMarkers(blocks,j+1);
  if(!/^Those who voted in the affirmative were:$/i.test(blocks[affirmativeAt]?.s??''))continue;
  const y=readRoster(blocks,affirmativeAt+1,yeas);if(!y)continue;
  let next=y.next;if(/^Those who voted in the negative were:$/i.test(blocks[next]?.s??''))next++;else if(nays)continue;
  const n=readRoster(blocks,next,nays);if(!n)continue;next=n.next;
  const yes=y.names,no=n.names;
  if(new Set([...yes,...no].map(normalize)).size!==yeas+nays)continue;stages.fullRoster++;
  const outcome=blocks[next]?.s??'';previousBoundary=next+1;
  if(!explicitDisposition.test(outcome))continue;stages.explicitDisposition++;
  const ctx=billContext(q,between,excused);if(!ctx)continue;stages.explicitBill++;
  const choices=Object.fromEntries(Object.entries(people).map(([id,n])=>[id,yes.includes(n)?'yea':no.includes(n)?'nay':null]));
  rolls.push({rollBlock:i,bill:ctx.bill,question:q,outcome,yeas,nays,firstPrintedPage:blocks[i].page,lastPrintedPage:blocks[next].page,contextMethod:ctx.method,billAnchor:ctx.anchor??null,choices,namedListSha256:sha(JSON.stringify([yes,no])),journalContextSha256:sha(blocks.slice(i,next+1).map(x=>x.page+':'+x.s).join('\n'))});
 }
 return {rolls,stages};
}
export function matchRoutedRows(rolls,targets){
 const candidates=targets.map(t=>({t,matches:rolls.filter(r=>r.bill===t.bill&&r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&(!t.journalPage||(+t.journalPage>=r.firstPrintedPage&&+t.journalPage<=r.lastPrintedPage)))}));
 return candidates.map(({t,matches})=>{
  const r=matches[0],n=matches.length;
  const unique=n===1&&candidates.filter(x=>x.t.lrlId===t.lrlId&&x.matches.some(y=>y.rollBlock===r.rollBlock)).length===1;
  const base={lrlId:t.lrlId,eventKey:t.eventKey,bill:t.bill,detailDate:t.date,detailPage:t.journalPage??null,choice:t.choice,yeas:t.yeas,nays:t.nays,detailSourceUrl:t.sourceUrl??null,detailBodySha256:t.bodySha256??null,originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
  if(!unique)return {...base,status:n?'AMBIGUOUS_ROLL':'NO_STRICT_ROLL_MATCH',candidateCount:n};
  const {choices,...evidence}=r;
  return {...base,status:'strict_machine_question_outcome_candidate',...evidence,independentSemanticReviewRequired:true};
 });
}
export function buildQueue(){
 const base=read('2027-minnesota-source-verification-checkpoint-20261206.json'),extra=read('2027-minnesota-baseline-ordinal-crosswalk-20261206.json'),res=read('2027-minnesota-excluded-resolution-discovery-20261206.json');
 const ds=['2027-minnesota-state-discovery-01-07-20261205.json','2027-minnesota-state-discovery-08-14-20261205.json','2027-minnesota-state-discovery-15-21-20261205.json','2027-minnesota-state-discovery-22-29-20261205.json','2027-state-vote-exception-discovery-20261205.json'].map(read);
 const idx=read('2027-minnesota-journal-date-index-20261206.json'),aliases=read('2027-minnesota-special-session-hf5-aliases-20261206.json'),supp=read('2027-minnesota-journal-routing-supplement-20261206.json');
 check([base,extra,res,...ds,idx,aliases,supp].every(x=>x.ownerIssue===1697),'MANIFEST_SCOPE');
 const rows=[...base.priorReconciliation,...ds.flatMap(m=>m.shards.flatMap(s=>s.records.filter(r=>r.target.kind==='mn').flatMap(r=>r.records.map(x=>({...x,sourceUrl:r.target.sourceUrl,bodySha256:r.bodySha256,bodyBytes:r.bodyBytes}))))),...base.missingLocatorExceptions,...extra.sources.flatMap(s=>s.extras.filter(x=>x.choice&&x.dedupStatus==='no_matching_prior_or_discovered_tuple').map(x=>({...x,eventKey:x.panelEventKey}))),...res.sources.flatMap(s=>s.panels.flatMap(p=>p.dispositions.filter(d=>d.choice).map(d=>({...p,...d,sourceUrl:s.sourceUrl,bodySha256:s.bodySha256,bodyBytes:s.bodyBytes}))))];
 check(rows.length===3058&&new Set(rows.map(key)).size===3058,'RAW_SCOPE');
 const omit=new Set(aliases.manualReview.rows.map(a=>a.lrlId+':'+a.aliasCandidateKey)),canon=new Map(aliases.manualReview.rows.map(a=>[a.lrlId+':'+a.canonicalCandidateKey,a]));
 const mapped=new Map(idx.sources.flatMap(s=>s.targets.map(t=>[s.session+':'+t.date,t.journal]))),suppMap=new Map(supp.rows.map(x=>[key(x),x.journal]));
 const queue=new Map,unrouted=[];
 for(const x of rows.filter(x=>!omit.has(key(x)))){
  const session=x.eventKey.split(':')[0],a=canon.get(key(x)),corrected=session==='246'&&x.date==='2018-03-19';
  const j=a?{htmlUrl:a.sourceUrl,date:a.journalLegislativeDate,day:1}:suppMap.get(key(x))??mapped.get(session+':'+x.date)??(corrected?{htmlUrl:'https://www.house.mn.gov/cco/journals/2017-18/J0319072.htm',date:'2018-03-19',day:72}:null);
  if(!j){unrouted.push(key(x));continue}
  check(/^https:\/\/(?:www\.house\.mn\.gov|house\.leg\.state\.mn\.us|www\.house\.leg\.state\.mn\.us)\/cco\/journals\/[a-z0-9-]+\/[a-z0-9_.-]+\.htm[l]?$/i.test(j.htmlUrl),'URL_SCOPE');
  if(!queue.has(j.htmlUrl))queue.set(j.htmlUrl,{...j,targets:[]});
  const v=queue.get(j.htmlUrl);check(v.date===j.date&&v.day===j.day,'ROUTE_CONFLICT');v.targets.push(x);
 }
 const targets=[...queue.values()].sort((a,b)=>a.htmlUrl.localeCompare(b.htmlUrl));
 check(unrouted.length===4&&targets.reduce((n,x)=>n+x.targets.length,0)===3038&&targets.length<=264,'ROUTED_SCOPE');
 return {targets,unrouted};
}
async function main(){
 check(process.argv.length===3&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const {targets,unrouted}=buildQueue(),shard=Number(process.argv[2]);check(Number.isInteger(shard)&&shard>=0&&shard<11,'SHARD_SCOPE');const batch=targets.slice(shard*24,(shard+1)*24);check(batch.length>0&&batch.length<=24,'SHARD_BUDGET');
 const budget={bytes:0},start=Date.now();let parsed=0,held=0,matched=0,unmatched=0;
 for(const j of batch){
  try{
   check(Date.now()-start<180000&&budget.bytes<33554432,'BUDGET');
   const {raw,html}=await capture(j.htmlUrl,budget),{blocks,headers}=blocksFor(html,j.date,j.day),{rolls,stages}=parseRoutedRolls(blocks),results=matchRoutedRows(rolls,j.targets);
   const count=results.filter(x=>x.status==='strict_machine_question_outcome_candidate').length;matched+=count;unmatched+=results.length-count;parsed++;
   console.log('MNROUTED_SOURCE '+JSON.stringify({sourceUrl:j.htmlUrl,legislativeDate:j.date,day:j.day,bodySha256:sha(raw),bodyBytes:raw.length,headers,stages,targetCount:results.length,matched:count,rawBodyRetained:false,servingEligible:false}));
   for(const row of results)console.log('MNROUTED_ROW '+JSON.stringify({...row,journalSourceUrl:j.htmlUrl,legislativeDate:j.date,journalBodySha256:sha(raw),journalBodyBytes:raw.length}));
  }catch(e){held++;unmatched+=j.targets.length;console.log('MNROUTED_HOLD '+JSON.stringify({sourceUrl:j.htmlUrl,legislativeDate:j.date,day:j.day,state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',targets:j.targets.map(key),rawBodyRetained:false}));}
 }
 const expected=batch.reduce((n,x)=>n+x.targets.length,0);
 console.log('MNROUTED_SUMMARY '+JSON.stringify({shard,sourceCount:batch.length,parsed,held,targetCount:expected,matched,unmatched,bytes:budget.bytes,queueSources:targets.length,queueChoices:3038,unroutedCount:unrouted.length,rawBodiesRetained:0,newVotesInserted:0}));
 check(parsed+held===batch.length&&matched+unmatched===expected,'ACCOUNTING');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Bounded journal crossmatch failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

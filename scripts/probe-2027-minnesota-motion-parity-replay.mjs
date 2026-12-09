// #1697: replay only three previously exact procedural questions with both
// original pins and an independently matched complete detail/journal roster.
// No size-cap relaxation, protected acquisition, retention or serving write.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {capture,blocksFor,readNames,matchJournal} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {canonicalRoster} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
const root='docs/evaluation/source-proof/2027-minnesota-';
const read=n=>JSON.parse(readFileSync(root+n+'.json','utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(v,m)=>{if(!v)throw Error(m)};
const safe={originalRetained:false,originalsVerifiedForAdmission:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
export const keys=['15496:257:SF1098:2021-04-20:5781:2','15496:257:SF2677:2022-03-14:8192:2','15496:257:SF4410:2022-05-03:12673:9'];
export function queue(){
 const motion=read('tranche2-motion-exception-reconciliation-20261208'),prior=read('targeted-journal-review-20261206'),handoff=read('strong-original-source-handoff-20261209'),routes=buildQueue().targets;
 return keys.map(k=>{
  const t=motion.rows.find(r=>r.key===k),p=prior.reviewed.find(r=>r.lrlId+':'+r.eventKey===k),j=routes.find(x=>x.htmlUrl===p?.journalSourceUrl);
  check(t&&p&&j&&t.disposition==='EXACT_DETAIL_PANEL_REPAIRED_JOURNAL_PROOF_PENDING'&&p.status==='exact_page_tally_named_choice_question_outcome_crossmatch'&&p.sourceQuestionVerified===true,'FROZEN_SCOPE');
  check(t.sourceUrl===p.detailSourceUrl&&t.detailBodySha256===p.detailBodySha256&&t.date===p.date&&t.detailPage===p.detailPage&&t.choice===p.choice&&t.yeas===p.yeas&&t.nays===p.nays&&t.exactPanel.description===p.publisherMotion,'FROZEN_TUPLE');
  const pin=handoff.journals.find(s=>s.sourceUrl===p.journalSourceUrl);
  check(pin&&pin.bodySha256===p.journalBodySha256&&pin.bodyBytes===p.journalBodyBytes&&pin.bodyBytes<=2097152&&t.detailBodyBytes<=2097152,'FROZEN_PINS');
  check(j.date===p.date&&j.day===p.legislativeDay&&j.targets.some(x=>x.lrlId+':'+x.eventKey===k),'ROUTE_SCOPE');
  return {t,p,j};
 });
}
export function assess(t,p,j,detail,journal){
 const target={lrlId:p.lrlId,eventKey:p.eventKey,bill:p.bill,detailDate:p.date,detailPage:p.detailPage,choice:p.choice,yeas:p.yeas,nays:p.nays};
 const panel=parseFrozenPanel(detail,target);
 check(panel.description===p.publisherMotion,'DETAIL_MOTION_DRIFT');
 const prior=matchJournal(journal,p.date,p.legislativeDay,[{...target,date:p.date,journalPage:p.detailPage,publisherMotion:p.publisherMotion,sourceUrl:t.sourceUrl,bodySha256:t.detailBodySha256}]).results[0];
 check(prior.status===p.status,'QUESTION_NOT_UNIQUE');
 for(const k of ['rollBlock','kind','question','outcome','choice','yeas','nays','firstPrintedPage','lastPrintedPage','journalContextSha256','namedListSha256','questionTextSha256','outcomeTextSha256'])check(prior[k]===p[k],'PRIOR_QUESTION_DRIFT');
 const {blocks}=blocksFor(journal,p.date,p.legislativeDay);
 const i=p.rollBlock,pattern=/^((?:The|the) (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\.)\s*There were (\d{1,3}) yeas and (\d{1,3}) nays as follows:$/i;
 let m=pattern.exec(blocks[i]?.s??''),end=i;
 if(!m){m=pattern.exec((blocks[i]?.s??'')+' '+(blocks[i+1]?.s??''));end=i+1;}
 check(m&&m[1]===p.question&&+m[2]===p.yeas&&+m[3]===p.nays&&/^Those who voted in the affirmative were:$/i.test(blocks[end+1]?.s??''),'EXACT_ROLL_HEADER');
 const yes=readNames(blocks,end+2,p.yeas);let next=end+2+p.yeas;
 check(yes&&/^Those who voted in the negative were:$/i.test(blocks[next]?.s??''),'AFFIRMATIVE_LIST');next++;
 const no=readNames(blocks,next,p.nays);next+=p.nays;
 check(no&&blocks[next]?.s===p.outcome&&blocks[i].page===p.firstPrintedPage&&blocks[next].page===p.lastPrintedPage,'NEGATIVE_LIST_OR_OUTCOME');
 check(sha(yes.join('\n')+'\n--\n'+no.join('\n'))===p.namedListSha256&&sha(blocks.slice(i,next+1).map(x=>x.page+':'+x.s).join('\n'))===p.journalContextSha256,'NAMED_LIST_OR_CONTEXT_DRIFT');
 check(canonicalRoster(yes,no)===panel.canonicalRosterSha256,'FULL_ROSTER_DISAGREEMENT');
 const competitors=j.targets.filter(x=>x.lrlId===p.lrlId&&x.eventKey!==p.eventKey&&x.bill===p.bill&&x.choice===p.choice&&x.yeas===p.yeas&&x.nays===p.nays&&(!x.journalPage||(+x.journalPage>=p.firstPrintedPage&&+x.journalPage<=p.lastPrintedPage)));
 check(competitors.length===0,'OTHER_KNOWN_TUPLE_COMPETITOR');
 return {status:'EXACT_FULL_ROSTER_AND_PINNED_PROCEDURAL_QUESTION',panel,match:{rollId:'targeted-block:'+p.rollBlock,kind:p.kind,question:p.question,outcome:p.outcome,firstPrintedPage:p.firstPrintedPage,lastPrintedPage:p.lastPrintedPage,namedListSha256:p.namedListSha256,journalContextSha256:p.journalContextSha256,canonicalRosterSha256:panel.canonicalRosterSha256,context:p.context},competitorKeys:[],...safe};
}
async function main(){
 check(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const rows=queue(),budget={bytes:0},cache=new Map,results=[];
 async function get(url,hash,bytes){check(/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=257&BillNumber=SF\d+|cco\/journals\/2021-22\/J\d+\.htm)$/.test(url),'URL_SCOPE');
  if(!cache.has(url)){check(cache.size<6,'REQUEST_CAP');cache.set(url,await capture(url,budget));}
  const v=cache.get(url);check(v.raw.length===bytes&&sha(v.raw)===hash,'SOURCE_PIN_DRIFT');return v.html;}
 for(const {t,p,j} of rows){
  const base={key:t.key,detailSourceUrl:t.sourceUrl,detailBodySha256:t.detailBodySha256,detailBodyBytes:t.detailBodyBytes,journalSourceUrl:p.journalSourceUrl,journalBodySha256:p.journalBodySha256,journalBodyBytes:p.journalBodyBytes,detailDate:t.date,detailPage:t.detailPage,bill:p.bill,choice:t.choice,yeas:t.yeas,nays:t.nays,...safe};
  try{const detail=await get(t.sourceUrl,t.detailBodySha256,t.detailBodyBytes),journal=await get(p.journalSourceUrl,p.journalBodySha256,p.journalBodyBytes);results.push({...base,...assess(t,p,j,detail,journal)});}
  catch(e){results.push({...base,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE'});}
 }
 assert.equal(results.length,3);assert.equal(new Set(results.map(r=>r.key)).size,3);
 for(const r of results)console.log('MNMOTION_ROW '+JSON.stringify(r));
 console.log('MNMOTION_SUMMARY '+JSON.stringify({targets:3,matched:results.filter(r=>r.status!=='HOLD').length,held:results.filter(r=>r.status==='HOLD').length,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Motion replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

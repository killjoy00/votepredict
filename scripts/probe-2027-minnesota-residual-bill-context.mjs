// #1697: inspect only frozen exact-roster residuals lacking explicit bill context.
// Source hashes, question, roster, page and context digest must all reproduce.
// Emits review material only; no promotions, raw retention, writes or admission.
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
const safe={originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,newStrongPromotion:false};
function pins(rows){
 const out=new Map;
 for(const p of rows)for(const [url,hash,bytes] of [[p.detailSourceUrl,p.detailBodySha256,p.detailBodyBytes],[p.journalSourceUrl,p.journalBodySha256,p.journalBodyBytes]]){
  check(/^https:\/\/www\.house\.mn\.gov\/(?:Votes\/Details\?SessionKey=\d+&BillNumber=[HS]F\d+|cco\/journals\/[a-z0-9-]+\/J\d+\.htm)$/i.test(url)&&/^[a-f0-9]{64}$/.test(hash)&&Number.isInteger(bytes)&&bytes>0&&bytes<=2097152,'PIN_SCOPE');
  if(out.has(url))check(out.get(url).hash===hash&&out.get(url).bytes===bytes,'PIN_CONFLICT');
  out.set(url,{hash,bytes});
 }
 return out;
}
export function queue(){
 const triage=read('residual-context-triage-20261209'),ledger=read('candidate-evidence-ledger-20261206'),routes=buildQueue().targets;
 check(triage.ownerIssue===1697&&ledger.ownerIssue===1697,'SCOPE');
 const rows=triage.targets.filter(p=>p.disposition==='EXPLICIT_JOURNAL_CONTEXT_REQUIRED');
 check(rows.length===68&&new Set(rows.map(x=>x.key)).size===68,'ROW_COUNT');
 const groups=new Map;
 for(const p of rows){
  const j=routes.find(x=>x.htmlUrl===p.journalSourceUrl),l=ledger.rows.find(x=>x.key===p.key);
  check(j?.date===p.legislativeDate&&j.targets.some(t=>key(t)===p.key)&&l?.tier===p.priorTier&&p.alternate?.semantic?.match===true&&p.alternate.bill===null,'FROZEN_ROW');
  if(!groups.has(p.journalSourceUrl))groups.set(p.journalSourceUrl,[]);
  groups.get(p.journalSourceUrl).push(p);
 }
 const shards=[];let current=[];
 for(const group of groups.values()){
  const m=pins([...current,...group]);
  if(current.length&&(m.size>15||[...m.values()].reduce((s,x)=>s+x.bytes,0)>30000000)){shards.push(current);current=[]}
  current.push(...group);
 }
 if(current.length)shards.push(current);
 check(shards.length===5&&JSON.stringify(shards.map(x=>x.length))==='[13,20,13,17,5]'&&shards.every(x=>pins(x).size<=15),'SHARD_SCOPE');
 return {routes,shards};
}
const billRefs=s=>[...new Set([...s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d{1,5})\b/gi)].map(m=>m[1].toUpperCase()+'F'+Number(m[2])))];
function contextEvidence(parsed,m,p){
 const [id,idx]=m.rollId.split(':').map(Number),seg=parsed.segments.find(s=>s.id===id);
 check(seg&&Number.isInteger(idx)&&idx>=0&&idx<seg.blocks.length,'ROLL_LOCATOR');
 const a=seg.blocks,q=a[idx];
 check(q.page===m.firstPrintedPage&&(q.s===m.question||q.s.startsWith(m.question+' ')),'QUESTION_LOCATOR');
 // Bounded preceding context, retaining all bill references and every roll question,
 // rather than assuming the nearest bill is the correct bill.
 const begin=Math.max(0,idx-900),window=a.slice(begin,idx).map((b,i)=>({...b,index:begin+i}));
 const refs=window.filter(b=>billRefs(b.s).length).map(b=>({...b,bills:billRefs(b.s),textSha256:sha(b.s)}));
 const nearest=refs.at(-1)??null;
 const anchors=refs.filter(b=>b.bills.length===1&&b.bills[0]===p.bill).slice(-8);
 const anchor=anchors.at(-1)??null,chain=anchor?window.filter(b=>b.index>=anchor.index):[];
 const questions=chain.filter(b=>/^(?:The question|The vote) (?:was taken|recurred)/.test(b.s));
 const actions=chain.filter(b=>/\b(?:moved to amend|offered an amendment|reported to the House|read for the third time|placed upon its final passage|amendment was adopted|amendment was not adopted|bill was passed|bill was not passed|point of order|appealed the decision)\b/i.test(b.s));
 const conflicts=[...new Set(chain.flatMap(b=>billRefs(b.s)))].filter(b=>b!==p.bill);
 return {questionIndex:idx,windowStart:begin,windowBlockCount:window.length,nearestReference:nearest,anchorCandidates:anchors,anchorToQuestionBlockCount:chain.length,anchorToQuestionSha256:chain.length?sha(chain.map(b=>b.page+':'+b.s).join('\n')):null,interveningBillConflicts:conflicts,interveningQuestions:questions,interveningActions:actions,tail:window.slice(-12),reviewStatus:'CONTEXT_REVIEW_ONLY'};
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL&&!process.env.DATABASE_URL_UNPOOLED,'KEYLESS_GATE');
 const {shards,routes}=queue(),shard=Number(process.env.VOTEPREDICT_CONTEXT_SHARD);
 check(Number.isInteger(shard)&&shard>=0&&shard<shards.length,'SHARD');
 const rows=shards[shard],allow=pins(rows),cache=new Map,budget={bytes:0},start=Date.now(),out=[];
 async function get(url){
  const pin=allow.get(url);check(pin,'URL_SCOPE');
  if(!cache.has(url)){check(cache.size<15&&Date.now()-start<180000&&budget.bytes<33554432,'BUDGET');try{cache.set(url,{data:await capture(url,budget)})}catch(e){cache.set(url,{error:e})}}
  const v=cache.get(url);if(v.error)throw v.error;check(v.data.raw.length===pin.bytes&&sha(v.data.raw)===pin.hash,'SOURCE_PIN_DRIFT');return v.data.html;
 }
 for(const p of rows){
  const j=routes.find(x=>x.htmlUrl===p.journalSourceUrl),t={...p,lrlId:p.key.split(':')[0],eventKey:p.key.slice(p.key.indexOf(':')+1)};
  try{
   const panel=parseFrozenPanel(await get(p.detailSourceUrl),t);
   for(const f of ['ordinal','description','amendment','canonicalRosterSha256','namedListSha256'])check(panel[f]===p.panel[f],'PANEL_DRIFT');
   const parsed=htmlSegments(await get(p.journalSourceUrl),j.date,j.day),{rolls}=extractRolls(parsed);
   const same=rolls.filter(x=>x.yeas===p.yeas&&x.nays===p.nays&&x.choices[t.lrlId]===p.choice&&x.canonicalRosterSha256===panel.canonicalRosterSha256);
   check(same.length===1,'FULL_ROSTER_NOT_UNIQUE');
   const m=same[0],a=p.alternate;
   for(const f of ['rollId','bill','firstPrintedPage','lastPrintedPage','question','outcome','canonicalRosterSha256','journalContextSha256'])check(m[f]===a[f],'CONTEXT_DRIFT');
   const semantic=compatible(panel,m);check(semantic.match===true,'SEMANTIC_DISAGREEMENT');
   const evidence=contextEvidence(parsed,m,p);
   const competitors=j.targets.filter(x=>key(x)!==p.key&&x.lrlId===t.lrlId&&x.bill===p.bill&&x.yeas===p.yeas&&x.nays===p.nays&&x.choice===p.choice).map(x=>({key:key(x),page:x.journalPage}));
   out.push({key:p.key,bill:p.bill,date:p.detailDate,choice:p.choice,yeas:p.yeas,nays:p.nays,detailPage:p.detailPage,detailSourceUrl:p.detailSourceUrl,detailBodySha256:p.detailBodySha256,detailBodyBytes:p.detailBodyBytes,journalSourceUrl:p.journalSourceUrl,journalBodySha256:p.journalBodySha256,journalBodyBytes:p.journalBodyBytes,panel,match:m,semantic,evidence,competitors,status:'EXACT_CONTEXT_REVIEW_REQUIRED',...safe});
  }catch(e){out.push({key:p.key,status:'HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',...safe})}
 }
 check(out.length===rows.length&&new Set(out.map(x=>x.key)).size===rows.length,'ACCOUNTING');
 for(const x of out)console.log('MNCONTEXT_ROW '+JSON.stringify(x));
 console.log('MNCONTEXT_SUMMARY '+JSON.stringify({shard,targets:out.length,reviewable:out.filter(x=>x.status==='EXACT_CONTEXT_REVIEW_REQUIRED').length,held:out.filter(x=>x.status==='HOLD').length,requests:cache.size,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Context replay failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

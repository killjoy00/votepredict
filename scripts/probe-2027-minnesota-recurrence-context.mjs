// #1697: bounded, non-serving forensic replay of six frozen unresolved keys.
// Report context only. No automatic carry-forward or admission.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {ambiguityQueue,parseFrozenPanel,compatible,alternateRosterCandidates} from './probe-2027-minnesota-journal-ambiguity.mjs';
import {htmlSegments,extractRolls} from './probe-2027-minnesota-journal-recovery.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),check=(x,m)=>{if(!x)throw Error(m)},key=x=>x.lrlId+':'+x.eventKey;
const path='docs/evaluation/source-proof/2027-minnesota-initial-punctuation-review-20261207.json';
const prior=()=>JSON.parse(readFileSync(path,'utf8'));
const names=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, (?:[A-Z]\. ?){1,3})?$/u;
const refs=s=>[...s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d+)/gi)].map(m=>m[1].toUpperCase()+'F'+Number(m[2]));
const procedural=s=>/\b(?:moved|offered|roll call|question (?:was taken|recurred)|call of the house|chair|motion (?:prevailed|did not prevail)|amendment (?:was|to the amendment was)|appealed|point of order|members answered|as amended, was|recess|reconvened|adjourn)\b/i.test(s);
export function inspectContext(parsed,roll){
 const [segment,index]=roll.rollId.split(':').map(Number),seg=parsed.segments.find(x=>x.id===segment);
 check(seg&&Number.isInteger(index)&&index>=0&&index<seg.blocks.length,'ROLL_POSITION');
 const start=Math.max(0,index-500),range=seg.blocks.slice(start,index);
 const hits=range.map((x,i)=>({...x,index:i+start})).filter(x=>!names.test(x.s)&&x.s!=='* * *'&& (refs(x.s).length||procedural(x.s)));
 check(hits.length<=180,'CONTEXT_HIT_CAP');
 return {start,index,rangeSha256:sha(range.map(x=>x.page+':'+x.s).join('\n')),context:hits.map(x=>({index:x.index,page:x.page,text:x.s.slice(0,1200),textSha256:sha(x.s),truncated:x.s.length>1200,bills:refs(x.s)}))};
}
const tidy=x=>x.replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim();
function detailLocators(html){
 return html.split(/<div class="collapsible-panel"/i).slice(1).map((p,i)=>{
  const cells=[...(p.match(/<tbody>[\s\S]*?<\/tbody>/i)?.[0]??'').matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1]);
  return {ordinal:i+1,summary:cells.map(tidy),journalCellLinks:[...(cells[5]??'').matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map(m=>m[1])};
 });
}
async function main(){
 check(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const old=prior().rows,held=old.filter(x=>x.status==='AMBIGUITY_REMAINS'),keys=new Set(held.map(key));check(old.length===22&&held.length===6,'FROZEN_SCOPE');
 const jobs=ambiguityQueue(true).filter(j=>j.targets.some(t=>keys.has(key(t)))).map(j=>({...j,targets:j.targets.filter(t=>keys.has(key(t)))}));
 check(jobs.length===4&&jobs.reduce((n,j)=>n+j.targets.length,0)===6,'JOURNAL_SCOPE');
 const budget={bytes:0},start=Date.now(),cache=new Map;let requests=0,done=0;
 const get=async u=>{if(!cache.has(u)){check(++requests<=29&&Date.now()-start<180000,'BUDGET');cache.set(u,await capture(u,budget))}return cache.get(u)};
 for(const j of jobs){
  const a=await get(j.htmlUrl);check(sha(a.raw)===j.pin.bodySha256&&a.raw.length===j.pin.bodyBytes,'JOURNAL_PIN');
  const parsed=htmlSegments(a.html,j.date,j.day),{rolls}=extractRolls(parsed);
  for(const t of j.targets){
   const o=held.find(x=>key(x)===key(t)),d=await get(t.detailSourceUrl);check(sha(d.raw)===o.detailBodySha256&&d.raw.length===o.detailBodyBytes,'DETAIL_PIN');
   const panel=parseFrozenPanel(d.html,t);check(JSON.stringify(panel)===JSON.stringify(o.panel),'PANEL_DRIFT');
   const alt=alternateRosterCandidates(t,panel,rolls);
   check(alt.total===o.alternateRosterCandidates.total&&!alt.truncated,'ALTERNATE_DRIFT');
   const candidates=alt.rows.map(rr=>{
    const oldRoll=o.alternateRosterCandidates.rows.find(x=>x.rollId===rr.rollId);check(oldRoll&&oldRoll.journalContextSha256===rr.journalContextSha256&&oldRoll.canonicalRosterSha256===rr.canonicalRosterSha256&&oldRoll.question===rr.question&&oldRoll.outcome===rr.outcome,'ROLL_DRIFT');
    return {roll:rr,priorContext:inspectContext(parsed,rr)};
   });
   console.log('MNRECURRENCE_ROW '+JSON.stringify({key:key(t),detailSourceUrl:t.detailSourceUrl,detailBodySha256:o.detailBodySha256,detailBodyBytes:o.detailBodyBytes,journalSourceUrl:j.htmlUrl,journalBodySha256:j.pin.bodySha256,journalBodyBytes:j.pin.bodyBytes,panel,candidates,detailLocators:t.bill==='HF2402'?detailLocators(d.html):null,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}));done++;
  }
 }
 check(done===6,'ACCOUNTING');console.log('MNRECURRENCE_SUMMARY '+JSON.stringify({rows:done,journals:jobs.length,requests,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Recurrence diagnostic failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

// Five frozen manual-only choices: exact public HTML research, never retention/admission.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,canonicalRoster} from './probe-2027-minnesota-journal-recovery.mjs';
import {parseFrozenPanel} from './probe-2027-minnesota-journal-ambiguity.mjs';
const dir='docs/evaluation/source-proof/', read=f=>JSON.parse(readFileSync(dir+f,'utf8'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const check=(x,m)=>{if(!x)throw Error(m)};
const base='https://www.house.mn.gov/';
const pins=[
 {url:base+'Votes/Details?SessionKey=257&BillNumber=HF0445',sha256:'d1889ecb7e1e0e12483a3356bf80f03ac8fb89498fd4b8f26cd3f654eea021cc',bytes:105301},
 {url:base+'cco/journals/2021-22/J0210012.htm',sha256:'7397cf8e95fe0962866ff45f9175ab8e468eef6098403e727fe2e4a45325d6a4',bytes:377135},
 {url:base+'Votes/Details?SessionKey=299&BillNumber=HF0009',sha256:'874beee38e6e01245031d02602e46508e80a1ba77392f714282471306f0ef8f0',bytes:175813},
 {url:base+'cco/journals/2021-22/J0630016.htm',sha256:'43a1e674908d32123eb5541edb6f805be5d4d1d9d0ca3be70f91efd5cfb74b2c',bytes:973322}
];
const target=(eventKey,bill,detailDate,detailPage,choice,yeas,nays,d,j,journalDate,day,pages,kind,actor)=>({key:'15496:'+eventKey,lrlId:'15496',eventKey,bill,detailDate,detailPage:String(detailPage),choice,yeas,nays,detail:pins[d],journal:pins[j],journalDate,day,pages,kind,actor});
export const targets=[
 target('257:HF445:2021-02-10:375:1','HF445','2021-02-10',375,'nay',70,62,0,1,'2021-02-10',12,[375,375],'table','Winkler'),
 target('299:HF9:2021-07-01:811:13','HF9','2021-07-01',811,'yea',73,59,2,3,'2021-06-30',16,[811,812],'amendment','Winkler'),
 target('299:HF9:2021-07-01:814:14','HF9','2021-07-01',814,'yea',119,1,2,3,'2021-06-30',16,[814,814],'amendment','Drazkowski'),
 target('299:HF9:2021-07-01:814:15','HF9','2021-07-01',814,'nay',56,73,2,3,'2021-06-30',16,[814,815],'reconsider','Neu Brindley'),
 target('299:HF9:2021-07-01:816:16','HF9','2021-07-01',816,'nay',69,55,2,3,'2021-06-30',16,[816,816],'passage',null)
];
export function checkScope(){
 const census=read('2027-minnesota-residual-candidate-census-v4-20261211.json'),index=read('2027-minnesota-independent-review-unified-index-v4-20261211.json');
 const manual=read('2027-minnesota-final-journal-route-review-20261206.json').rows;
 const old=read('2027-minnesota-targeted-journal-review-20261206.json').reviewed;
 check(census.summary.total===3042&&census.summary.strong===2044&&index.rows.length===295,'FROZEN_CENSUS');
 for(const t of targets){
  check(census.rows.filter(x=>x.key===t.key&&x.disposition==='OTHER_UNRESOLVED').length===1&&!index.rows.some(x=>x.key===t.key),'HELD_KEY_SCOPE');
  const x=(t.bill==='HF445'?old:manual).find(x=>x.eventKey===t.eventKey&&x.lrlId===t.lrlId);
  check(x&&x.choice===t.choice&&x.yeas===t.yeas&&x.nays===t.nays&&(x.bodySha256??x.detailBodySha256)===t.detail.sha256,'MANUAL_TUPLE');
  for(const p of [t.detail,t.journal])check(index.sources.some(s=>s.url===p.url&&s.sha256===p.sha256&&s.bytes===p.bytes),'FROZEN_SOURCE_PIN');
 }
 check(new Set(pins.map(p=>p.url)).size===4&&pins.reduce((n,p)=>n+p.bytes,0)===1631571&&pins.every(p=>p.bytes<=2097152),'BOUNDED_PIN_SCOPE');
 return {census,index};
}
const name=/^(?:Spk\. )?[A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, (?:[A-Z]\. ?){1,3})?$/u;
const countRE=/\bThere (?:were|was) (\d{1,3}) yeas? and (\d{1,3}) nays? as follows:\s*$/i;
const questionRE=/^The (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\.$/i;
const skip=(a,i)=>{let n=0;while(a[i]?.s==='* * *'&&n++<2)i++;return i};
function list(a,start,n){let i=start;const names=[];for(let k=0;k<n;k++){i=skip(a,i);const s=a[i++]?.s;if(!s||!name.test(s))return null;names.push(s)}return {names,next:skip(a,i)}}
const refs=s=>[...s.matchAll(/\b([HS])\s*\.\s*F\s*\.\s*No\.?\s*(\d+)\b/gi)].map(m=>m[1].toUpperCase()+'F'+Number(m[2]));
function context(a,qidx,bill,question,t){
 const direct=refs(question);if(direct.length&&direct.some(b=>b!==bill))return null;
 const before=a.slice(Math.max(0,qidx-1600),qidx);
 const all=before.map((b,i)=>({...b,i:qidx-before.length+i})).filter(b=>refs(b.s).length);
 const anchor=all.at(-1);if(!anchor||!refs(anchor.s).includes(bill)||refs(anchor.s).some(b=>b!==bill))return null;
 const local=before.filter(b=>b.s.length<=1000&&(/\b(?:moved|offered|amendment|placed upon|third time|reconsider|minority report|majority report)\b/i.test(b.s))).slice(-12);
 return {billAnchor:{page:anchor.page,text:anchor.s.slice(0,1000),textSha256:sha(anchor.s)},local:local.map(b=>({page:b.page,text:b.s})),questionBillRefs:direct};
}
export function inspect(parsed,t,panel){
 check(parsed.issues.length===0&&parsed.duplicatedPages.length===0&&parsed.segments.length===1,'JOURNAL_IDENTITY');
 const matches=[],near=[];
 for(const seg of parsed.segments){const a=seg.blocks;for(let i=0;i<a.length;i++){
  const m=countRE.exec(a[i].s);if(!m||+m[1]!==t.yeas||+m[2]!==t.nays||a[i].page<t.pages[0]||a[i].page>t.pages[1])continue;
  let q=a[i].s.slice(0,m.index).trim(),qidx=i;
  if(!questionRE.test(q)){q='';for(let k=i-1;k>=Math.max(0,i-6);k--){if(a[k].s==='* * *'||/^Pursuant to rule\b.*\bexcused from voting\b/i.test(a[k].s))continue;if(questionRE.test(a[k].s)){q=a[k].s;qidx=k}break}}
  const ystart=skip(a,i+1);if(!q||!/^Those who voted in the affirmative were:$/i.test(a[ystart]?.s??''))continue;
  const y=list(a,ystart+1,t.yeas);if(!y)continue;
  let nstart=y.next;if(/^Those who voted in the negative were:$/i.test(a[nstart]?.s??''))nstart++;else if(t.nays)continue;
  const n=list(a,nstart,t.nays);if(!n)continue;const end=n.next,outcome=a[end]?.s??'';
  const roster=canonicalRoster(y.names,n.names),choice=y.names.includes('Munson')?'yea':n.names.includes('Munson')?'nay':null;
  const pages=[a[qidx].page,a[end]?.page],ctx=context(a,qidx,t.bill,q,t);
  const row={rollId:seg.id+':'+qidx,question:q,outcome,journalPages:pages,choice,yeas:t.yeas,nays:t.nays,rosterSha256:roster,journalContextSha256:sha(a.slice(qidx,end+1).map(x=>x.page+':'+x.s).join('\n')),context:ctx};
  near.push(row);
  if(roster&&roster===panel.canonicalRosterSha256&&choice===t.choice&&JSON.stringify(pages)===JSON.stringify(t.pages))matches.push(row);
 }}
 return {matches,near};
}
async function main(){
 check(process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='push'&&process.env.GITHUB_REF==='refs/heads/evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const {index}=checkScope(),strong=read('2027-minnesota-strong-evidence-staging-15496-20261207.json'),budget={bytes:0},bodies=new Map();
 for(const p of pins){const {raw,html}=await capture(p.url,budget);check(raw.length===p.bytes&&sha(raw)===p.sha256,'PIN_MISMATCH '+p.url);bodies.set(p.url,html)}
 check(budget.bytes===1631571,'EXACT_BUDGET');
 for(const t of targets){
  let panel=null;
  try {
   panel=parseFrozenPanel(bodies.get(t.detail.url),t);
   const parsed=htmlSegments(bodies.get(t.journal.url),t.journalDate,t.day),r=inspect(parsed,t,panel);
   const collisions=r.matches.flatMap(m=>[...index.rows.filter(x=>x.member===t.lrlId&&x.journal?.url===t.journal.url&&x.journalContextSha256===m.journalContextSha256).map(x=>x.key),...strong.rows.filter(x=>x.journalContextSha256===m.journalContextSha256).map(x=>x.key)]);
   console.log('FIVE_ROW '+JSON.stringify({target:t,panel,...r,collisions,status:r.matches.length===1&&collisions.length===0?'EXACT_ROSTER_REVIEW_REQUIRED':'HOLD'}));
  }catch(e){console.log('FIVE_ROW '+JSON.stringify({target:t,panel,status:'HOLD',error:String(e.message??e)}))}
 }
 console.log('FIVE_END '+JSON.stringify({requests:pins.length,bytes:budget.bytes,targets:targets.length,originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,activationAllowed:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e);process.exitCode=1});

// #1697: targeted comparison of frozen full vote-panel and journal rosters.
// Never change a key or infer a missing vote; all outputs are non-serving.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildQueue} from './probe-2027-minnesota-routed-journal-rolls.mjs';
import {capture} from './probe-2027-minnesota-targeted-journal-questions.mjs';
import {htmlSegments,extractRolls,canonicalRoster} from './probe-2027-minnesota-journal-recovery.mjs';
const dir='docs/evaluation/source-proof/',read=n=>JSON.parse(readFileSync(dir+n,'utf8'));
const sha=v=>createHash('sha256').update(v).digest('hex'),key=x=>x.lrlId+':'+x.eventKey;
const people={'15393':'Dorholt','15496':'Munson','15524':'Cantrell'};
const check=(v,c)=>{if(!v)throw Error(c)};
function clean(s){return String(s??'').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&apos;|&#39;|&rsquo;/gi,"'").replace(/&#(\d+);/g,(_m,n)=>String.fromCodePoint(+n)).normalize('NFKC').replace(/\s+/g,' ').trim()}
const normBill=s=>s.toUpperCase().replace(/[.\s]/g,'').replace(/^([HS]F)NO/,'$1').replace(/^([HS]F)0+(\d+)$/,'$1$2');
const names=s=>[...s.matchAll(/<td(?:\s[^>]*)?>([^<]*)/gi)].map(m=>clean(m[1])).filter(Boolean);
export function parseFrozenPanel(html,t){
 const pieces=html.split(/<div class="collapsible-panel"/i).slice(1);
 check(pieces.length>0&&pieces.length<=1000,'PANEL_COUNT');
 const ordinal=Number(t.eventKey.split(':').at(-1)),p=pieces[ordinal-1];
 check(p&&ordinal>0,'ORDINAL_MISSING');
 const summary=p.match(/<tbody>[\s\S]*?<\/tbody>/i)?.[0],head=p.match(/<div class="panel-content">[\s\S]*?Those who voted in the affirmative were:/i)?.[0],ys=p.match(/Those who voted in the affirmative were:[\s\S]*?<\/table>/i)?.[0],ns=p.match(/Those who voted in the negative were:[\s\S]*?<\/table>/i)?.[0];
 check(summary&&head&&ys&&ns,'PANEL_COMPONENTS');
 const cells=[...summary.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1]);
 check(cells.length===7,'SUMMARY_CELLS');
 const [b,ds,am,yt,nt,pg,dt]=cells.map(clean),loc=/^\d+$/.test(pg)&&+pg>0?pg:null;
 const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dt);
 check(m&&m[3]+'-'+m[1]+'-'+m[2]===t.detailDate&&normBill(b)===t.bill&&loc===t.detailPage&&/^\d{1,3}$/.test(yt)&&/^\d{1,3}$/.test(nt)&&+yt===t.yeas&&+nt===t.nays,'DETAIL_IDENTITY_TUPLE');
 const h=[...head.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];check(h.length===2,'HEADING_COUNT');
 const tally=/^(\d+)\s+YEA and (\d+)\s+Nay$/i.exec(clean(h[1][1]));
 check(tally&&+tally[1]===t.yeas&&+tally[2]===t.nays&&clean(head).includes('Date: '+dt)&&(!loc||clean(head).includes('Journal Page '+loc+' -')),'HEADING_TUPLE');
 const description=[clean(h[0][1]),clean(head.slice(h[0].index+h[0][0].length,h[1].index))].filter(Boolean).join(' ');
 check(description&&description===ds,'HEADING_DESCRIPTION');
 const yes=names(ys),no=names(ns),roster=canonicalRoster(yes,no);
 check(yes.length===t.yeas&&no.length===t.nays&&roster,'ROSTER_COUNT_OR_DUPLICATE');
 const surname=people[t.lrlId],choice=yes.includes(surname)?'yea':no.includes(surname)?'nay':null;
 check(choice===t.choice,'NAMED_CHOICE');
 return {ordinal,description,amendment:am,canonicalRosterSha256:roster,namedListSha256:sha(JSON.stringify([yes,no]))};
}
export function actionKind(text){
 const s=text.toLowerCase();
 if(/appeal ruling|shall the decision of .+ stand|appealed the decision/.test(s))return 'appeal';
 if(/declaration of urgency|urgency be declared|declaring urgency/.test(s))return 'urgency';
 if(/suspend (?:the )?rules|suspension of rules|rules (?:of the house )?be so far suspended/.test(s))return 'suspend';
 if(/repassage|re-passage/.test(s))return 'repassage';
 if(/(?:final )?passage(?:, as amended| of the bill|\b)/.test(s))return 'passage';
 if(/reconsider/.test(s))return 'reconsider';
 if(/lay on the table|laid on the table|lay .* on the table/.test(s))return 'table';
 if(/re-refer|rerefer|referred to (?:the )?committee/.test(s))return 'refer';
 if(/point of order/.test(s))return 'point';
 if(/amendment|moved to amend|offered an amendment/.test(s))return 'amendment';
 if(/concur/.test(s))return 'concur';
 return null;
}
const actorIdentity=s=>s?.toLowerCase().replace(/\.(?=\s|$)/g,'').trim()??null;
function actorFor(q){return /\bon the ([A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.)?),? (?:motion|amendment)\b/u.exec(q)?.[1]??null}
function moverFromDescription(p){
 // Publisher amendment cells end in the author name; motion labels often
 // explicitly name their mover. Never guess a name from the bill title.
 const m=/\b([A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.)?) (?:motion|amendment)\b/u.exec(p.description);
 if(m)return actorIdentity(m[1]);
 const a=/^(?:[HS]\d+[A-Z]\d+\s+)?([A-Z][\p{L}'-]*(?: [A-Z][\p{L}'-]*)?(?:, [A-Z]\.?)?)$/u.exec(p.amendment);
 return actorIdentity(a?.[1]);
}
// Plain amendments and amendments to an amendment are distinct questions even
// when the same members and tally appear on both panels.
const nestedAmendment=s=>/\bamendment to\b[^.?!]{0,100}\bamendment\b/i.test(s);
export function compatible(panel,roll){
 const expected=actionKind(panel.description+' '+panel.amendment);
 // Question controls appeal, passage and amendment. Generic named motions
 // need the actual local anchor to distinguish referral, suspension, etc.
 const qkind=actionKind(roll.question),akind=actionKind(roll.billAnchor?.text??'');
 let actual=qkind??akind;
 if(qkind==='amendment'&&akind&&akind!=='amendment'&&akind!=='passage')actual=qkind;
 const mover=moverFromDescription(panel),actor=actorIdentity(actorFor(roll.question));
 const expectedNested=expected==='amendment'&&nestedAmendment(panel.description);
 const actualNested=actual==='amendment'&&nestedAmendment(roll.question+' '+roll.outcome);
 const nestedCompatible=expected!=='amendment'||expectedNested===actualNested;
 return {expected,actual,mover,actor,expectedNested,actualNested,match:!!expected&&expected===actual&&nestedCompatible&&(!mover||mover===actor||expected==='appeal')};
}
// Diagnostic candidates only. A matching roster outside strict context or
// locator is never promoted; expose it for explicit subsequent review.
export function alternateRosterCandidates(t,panel,rolls){
 const matching=rolls.filter(r=>r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&r.canonicalRosterSha256===panel.canonicalRosterSha256&&(!t.detailPage||(+t.detailPage>=r.firstPrintedPage-1&&+t.detailPage<=r.lastPrintedPage+1)));
 return {total:matching.length,rows:matching.slice(0,20).map(r=>({...r,semantic:compatible(panel,r)})),truncated:matching.length>20};
}
export function selectParity(t,panel,rolls){
 const tuple=rolls.filter(r=>r.bill===t.bill&&r.yeas===t.yeas&&r.nays===t.nays&&r.choices[t.lrlId]===t.choice&&(!t.detailPage||(+t.detailPage>=r.firstPrintedPage&&+t.detailPage<=r.lastPrintedPage)));
 const parity=tuple.filter(r=>r.canonicalRosterSha256===panel.canonicalRosterSha256);
 const semantic=parity.filter(r=>compatible(panel,r).match);
 // Exact full-roster agreement plus explicit publisher motion kind and mover.
 // A matching tally alone or unique nearest page does not settle an ambiguity.
 return {tupleCount:tuple.length,rosterMatchCount:parity.length,semanticMatchCount:semantic.length,match:semantic.length===1?semantic[0]:null,alternatives:parity.map(r=>({rollId:r.rollId,firstPrintedPage:r.firstPrintedPage,lastPrintedPage:r.lastPrintedPage,question:r.question,outcome:r.outcome,billAnchor:r.billAnchor,semantic:compatible(panel,r)}))};
}
export function applyRecoveredDetailPins(rows,crosswalk){
 check(crosswalk.schemaVersion==='2027-mn-detail-pin-provenance-crosswalk-v1'&&crosswalk.ownerIssue===1697&&crosswalk.sourceCommit==='d0f15693ee8dff18f2ca521d27e213fdcb06f448'&&crosswalk.servingEligible===false&&crosswalk.canonicalWriteAllowed===false,'RECOVERED_PIN_MANIFEST');
 const recovered=crosswalk.ambiguityHoldRows;
 check(Array.isArray(recovered)&&recovered.length===9&&new Set(recovered.map(p=>p.key)).size===9,'RECOVERED_PIN_COUNT');
 const pins=new Map(recovered.map(p=>[p.key,p])),used=new Set;
 const result=rows.map(t=>{
  if(/^[a-f0-9]{64}$/.test(t.detailBodySha256??'')){check(!pins.has(key(t)),'EXISTING_PIN_OVERRIDE');return t}
  const p=pins.get(key(t));
  check(p&&p.status==='HISTORICAL_PIN_RECOVERED_REPLAY_AND_SEMANTIC_HOLD'&&p.servingEligible===false&&p.canonicalWriteAllowed===false&&p.detailSourceUrl===t.detailSourceUrl&&p.journalSourceUrl===t.journalSourceUrl&&p.detailDate===t.detailDate&&(p.detailPage??null)===(t.detailPage??null)&&p.choice===t.choice&&p.yeas===t.yeas&&p.nays===t.nays&&/^[a-f0-9]{64}$/.test(p.detailBodySha256)&&Number.isInteger(p.detailBodyBytes)&&p.detailBodyBytes>0,'RECOVERED_PIN_TUPLE');
  used.add(key(t));
  return {...t,detailBodySha256:p.detailBodySha256,detailBodyBytes:p.detailBodyBytes,pinProvenance:'2027-minnesota-detail-pin-provenance-crosswalk-20261207.json'};
 });
 check(used.size===9,'RECOVERED_PIN_USAGE');return result;
}
export function ambiguityQueue(useRecoveredPins=false){
 const idx=read('2027-minnesota-journal-corroboration-index-20261206.json'),parts=idx.files.flatMap(f=>JSON.parse(readFileSync(f.path,'utf8')).shards);
 const all=parts.flatMap(x=>x.rows),frozen=all.filter(x=>['AMBIGUOUS','PRIOR_MATCH_NOT_CORROBORATED','PARSER_DISAGREEMENT'].includes(x.status));
 check(frozen.length===22&&frozen.filter(t=>/^[a-f0-9]{64}$/.test(t.detailBodySha256??'')).length===13,'FROZEN_SCOPE');
 const rows=useRecoveredPins?applyRecoveredDetailPins(frozen,read('2027-minnesota-detail-pin-provenance-crosswalk-20261207.json')):frozen;
 const routes=new Map(buildQueue().targets.map(x=>[x.htmlUrl,x]));
 const journals=new Map;
 for(const row of rows){const j=routes.get(row.journalSourceUrl);check(j&&j.targets.some(t=>key(t)===key(row)),'TARGET_SCOPE');if(!journals.has(j.htmlUrl))journals.set(j.htmlUrl,{...j,targets:[],allKnown:j.targets,pin:{bodySha256:row.journalBodySha256,bodyBytes:row.journalBodyBytes}});journals.get(j.htmlUrl).targets.push(row)}
 check(rows.length===22&&journals.size===12&&new Set(rows.map(t=>t.detailSourceUrl)).size===12&&rows.filter(t=>/^[a-f0-9]{64}$/.test(t.detailBodySha256??'')).length===(useRecoveredPins?22:13),'FROZEN_SCOPE');
 return [...journals.values()].sort((a,b)=>a.htmlUrl.localeCompare(b.htmlUrl));
}
async function main(){
 const useRecoveredPins=process.argv[3]==='--recovered-pins';
 check((process.argv.length===3||process.argv.length===4&&useRecoveredPins)&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const queue=ambiguityQueue(useRecoveredPins),shard=Number(process.argv[2]);check(shard===0||shard===1,'SHARD_SCOPE');const jobs=queue.slice(shard*6,shard*6+6),budget={bytes:0},start=Date.now(),detailCache=new Map;
 let targetCount=0,matched=0,requests=0;
 for(const j of jobs){
  const rows=[];targetCount+=j.targets.length;
  try{
   check(Date.now()-start<180000&&requests<29,'BUDGET');requests++;
   const {raw,html}=await capture(j.htmlUrl,budget);check(sha(raw)===j.pin.bodySha256&&raw.length===j.pin.bodyBytes,'JOURNAL_PIN_DRIFT');
   const {rolls}=extractRolls(htmlSegments(html,j.date,j.day));
   for(const t of j.targets){
    try{
     check(/^[a-f0-9]{64}$/.test(t.detailBodySha256??''),'DETAIL_PIN_MISSING');
     const u=t.detailSourceUrl;check(/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=(?:239|246|257|299)&BillNumber=[HS]F\d+$/.test(u),'DETAIL_URL_SCOPE');
     if(!detailCache.has(u)){
      check(Date.now()-start<180000&&requests<29,'BUDGET');requests++;
      const a=await capture(u,budget);detailCache.set(u,{html:a.html,bodySha256:sha(a.raw),bodyBytes:a.raw.length});
     }
     const d=detailCache.get(u);check(d.bodySha256===t.detailBodySha256&&(!t.pinProvenance||d.bodyBytes===t.detailBodyBytes),'DETAIL_PIN_DRIFT');
     const panel=parseFrozenPanel(d.html,t),parity=selectParity(t,panel,rolls);
     rows.push({eventKey:t.eventKey,lrlId:t.lrlId,bill:t.bill,choice:t.choice,yeas:t.yeas,nays:t.nays,detailDate:t.detailDate,detailPage:t.detailPage,detailSourceUrl:u,detailBodySha256:d.bodySha256,detailBodyBytes:d.bodyBytes,journalSourceUrl:j.htmlUrl,journalBodySha256:j.pin.bodySha256,journalBodyBytes:j.pin.bodyBytes,legislativeDate:j.date,priorStatus:t.status,pinProvenance:t.pinProvenance??null,panel,parity,alternateRosterCandidates:parity.match?null:alternateRosterCandidates(t,panel,rolls),status:parity.match?'UNIQUE_FULL_ROSTER_AND_QUESTION_KIND':'AMBIGUITY_REMAINS',originalRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0});
    }catch(e){rows.push({eventKey:t.eventKey,lrlId:t.lrlId,status:'DETAIL_HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'DETAIL_UNAVAILABLE',detailSourceUrl:t.detailSourceUrl,journalSourceUrl:j.htmlUrl,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0})}
   }
   // A single journal roll cannot resolve two separate keys for the same
   // member; additionally reject collisions with other known same-member
   // tuple keys even if the second one wasn't a target in this diagnostic.
   for(const row of rows.filter(x=>x.status==='UNIQUE_FULL_ROSTER_AND_QUESTION_KIND')){
    const rr=row.parity.match,duplicates=rows.filter(x=>x.lrlId===row.lrlId&&x.parity?.match?.rollId===rr.rollId);
    if(duplicates.length!==1){row.status='COLLIDING_MATCH';continue}
    const competitors=j.allKnown.filter(t=>t.lrlId===row.lrlId&&key(t)!==key(row)&&!j.targets.some(z=>key(z)===key(t))&&t.bill===row.bill&&t.yeas===row.yeas&&t.nays===row.nays&&t.choice===row.choice&&(!t.journalPage||(+t.journalPage>=rr.firstPrintedPage&&+t.journalPage<=rr.lastPrintedPage)));
    if(competitors.length){row.status='OTHER_KNOWN_TUPLE_COMPETITOR';row.competingKeys=competitors.map(key)}
   }
  }catch(e){for(const t of j.targets)rows.push({eventKey:t.eventKey,lrlId:t.lrlId,status:'JOURNAL_HOLD',reason:/^[A-Z_]+$/.test(e.message)?e.message:'JOURNAL_UNAVAILABLE',journalSourceUrl:j.htmlUrl,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0})}
  check(rows.length===j.targets.length,'ACCOUNTING');
  for(const row of rows){if(row.status==='UNIQUE_FULL_ROSTER_AND_QUESTION_KIND')matched++;console.log('MNAMBIG_ROW '+JSON.stringify(row))}
 }
 console.log('MNAMBIG_SUMMARY '+JSON.stringify({shard,targets:targetCount,matched,remaining:targetCount-matched,journals:jobs.length,requests,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error('Ambiguity audit failed closed:',/^[A-Z_]+$/.test(e.message)?e.message:'ERROR');process.exitCode=1});

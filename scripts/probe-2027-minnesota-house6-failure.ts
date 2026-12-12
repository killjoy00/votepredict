// #1697 public-only diagnosis, never a protected archive or admission operation.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseHouseVoteDetailHtml,normalizeMemberName} from '../src/sources/minnesota/house-votes';
import {parsePanels,compare} from './diagnose-2027-minnesota-house-recovery.mjs';

const IDS=['SF0026'];
const SHA=(x:Buffer|string)=>createHash('sha256').update(x).digest('hex');
const norm=(s:string)=>s.replace(/\s+/g,' ').trim();
const MAX_PAGE=2*1024*1024, MAX_TOTAL=32*1024*1024, TIMEOUT=10000, RUN_MS=180000;
async function main(){
 if(process.argv.length!==2||process.env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_HEAD_REF!=='evidence/1697-mn-source-verification-checkpoint'||process.env.GITHUB_RUN_ATTEMPT!=='1'||!/^\d+$/.test(process.env.GITHUB_RUN_ID??'')||process.env.NEON_API_KEY||process.env.DATABASE_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED)throw Error('KEYLESS_GATE');
 const baseline=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json','utf8'));
 if(baseline.ownerIssue!==1697||baseline.counts.canonicalVotes!==402||baseline.counts.canonicalDocuments!==145)throw Error('BASELINE_SCOPE');
 const docs=IDS.map(id=>baseline.canonicalDocuments.find((d:any)=>d.url==='https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber='+id));
 if(docs.some((d:any)=>!d||d.lrlId!=='15496'||!Array.isArray(d.votes))||docs.reduce((n:number,d:any)=>n+d.namedCount,0)!==1||docs[0].votes[0]?.eventKey!=='257:SF26:2021-01-28:249:1'||docs[0].oldBodySha!=='e269ed1561265b20282948c5d0078298558793d8d2d45df5b3955dda3e272125')throw Error('FROZEN_SCOPE');
 const dir='docs/evaluation/source-proof/';
 const prior=JSON.parse(readFileSync(dir+'2027-minnesota-remaining-baseline-replay-20261206.json','utf8'));
 const aliases=JSON.parse(readFileSync(dir+'2027-minnesota-baseline-ordinal-crosswalk-20261206.json','utf8'));
 if(prior.ownerIssue!==1697||aliases.ownerIssue!==1697)throw Error('PIN_SCOPE');
 const start=Date.now();let total=0,attempted=0,parsed=0,matched=0,holds=0,exactBodies=0,cleanPanels=0;
 for(const d of docs){
  try{
   if(Date.now()-start>=RUN_MS||total>=MAX_TOTAL)throw Error('BUDGET');
   attempted++;
   // Identical official endpoint and fetch headers as the existing House recovery path.
   const r=await fetch(d.url,{method:'GET',headers:{'user-agent':'VotePredict/2.0 bounded government vote original recovery',accept:'text/html'},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(Math.min(TIMEOUT,RUN_MS-(Date.now()-start)))});
   if(r.status!==200||r.url!==d.url||!r.body||!(r.headers.get('content-type')??'').includes('text/html')){await r.body?.cancel();throw Error('HTTP_OR_MIME')}
   const max=Math.min(MAX_PAGE,MAX_TOTAL-total);
   if(Number(r.headers.get('content-length')??0)>max){await r.body.cancel();throw Error('SIZE')}
   const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;
   try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;total+=p.value.length;if(size>max){await reader.cancel();throw Error('SIZE')}chunks.push(p.value)}}finally{reader.releaseLock()}
   const raw=Buffer.concat(chunks),bodySha256=SHA(raw),html=new TextDecoder('utf-8',{fatal:true}).decode(raw);
   const pin=prior.sources.find((x:any)=>x.sourceUrl===d.url);
   const alias=aliases.sources.find((x:any)=>x.sourceUrl===d.url);
   if(!pin||pin.bodySha256!==bodySha256||pin.bodyBytes!==raw.length||d.oldBodySha!==bodySha256)throw Error('EXACT_PIN_MISMATCH');
   const bounded=parsePanels(html,d.url);
   if(bounded.holds.length||bounded.totalPanels!==pin.totalPanels)throw Error('PANEL_SCOPE');
   const needsAlias=true;
   if(needsAlias!==Boolean(alias)||needsAlias&&(alias.bodySha256!==bodySha256||alias.bodyBytes!==raw.length||alias.rows.length!==d.votes.length))throw Error('ALIAS_SCOPE');
   const bindings=d.votes.map((v:any)=>{
    const f=alias?.rows.find((x:any)=>x.legacyEventKey===v.eventKey);
    if(v.sourceName!=='Munson'||v.url!==d.url||needsAlias&&(!f||f.status!=='unique_exact_tuple_panel_ordinal_crosswalk'||f.date!==v.date||f.journalPage!==v.journalPage||f.choice!==v.choice||f.yeas!==v.yeas||f.nays!==v.nays||f.oldMotion!==v.motion))throw Error('ALIAS_SCOPE');
    const panelKey=f?.panelEventKey??v.eventKey;
    const candidates=bounded.panels.filter(p=>p.bill===v.eventKey.split(':')[1]&&p.date===v.date&&p.journalPage===v.journalPage&&p.yeas===v.yeas&&p.nays===v.nays&&(v.choice==='yea'?p.yes:p.no).filter(n=>n==='Munson').length===1&&!(v.choice==='yea'?p.no:p.yes).includes('Munson'));
    if(candidates.length!==1||candidates[0].eventKey!==panelKey||Boolean(panelKey!==v.eventKey)!==needsAlias)throw Error('ALIAS_TUPLE');
    const p=candidates[0];
    if(panelKey!=='257:SF26:2021-01-28:249:3'||bodySha256!=='e269ed1561265b20282948c5d0078298558793d8d2d45df5b3955dda3e272125'||raw.length!==99042||bounded.totalPanels!==3)throw Error('ALIAS_SCOPE');
    if(f&&(JSON.stringify(f.publisherDescription)!==JSON.stringify(p.publisherDescription)||JSON.stringify(f.publisherAmendment)!==JSON.stringify(p.publisherAmendment)||f.publisherHeading!==p.publisherHeading))throw Error('ALIAS_LABEL');
    return {v,panelKey,p};
   });
   if(new Set(bindings.map((b:any)=>b.panelKey)).size!==d.votes.length)throw Error('ALIAS_COLLISION');
   const report=compare({...d,votes:bindings.map(({v,panelKey}:any)=>({...v,eventKey:panelKey}))},bounded);
   if(bodySha256===d.oldBodySha)exactBodies++;
   if(!report.sourcePanelHolds.length)cleanPanels++;
   let legacyParseError=false,legacyEvents:any[]=[];
   try{legacyEvents=parseHouseVoteDetailHtml({html,sessionKey:'257',sourceUrl:d.url})}catch{legacyParseError=true}
   const legacyComparisons=bindings.map(({v,panelKey,p}:any)=>{
    const es=legacyEvents.filter(e=>e.externalKey===panelKey);
    if(es.length!==1)throw Error('PARSER_PANEL_KEY');
    const e=es[0];
    const fields:string[]=[];
    if(e.occurredOn!==v.date)fields.push('date');
    if(e.journalPage!==v.journalPage)fields.push('journalPage');
    if(e.voteKind!==v.voteKind)fields.push('voteKind');
    if(norm(e.motionText)!==norm(v.motion))fields.push('motionText');
    if(e.yeaCount!==v.yeas)fields.push('yeas');
    if(e.nayCount!==v.nays)fields.push('nays');
    const choices=e.memberVotes.filter((m:any)=>m.normalizedName===normalizeMemberName(v.sourceName));
    if(choices.length!==1||choices[0].sourceName!==v.sourceName||choices[0].choice!==v.choice)fields.push('namedChoice');
    if(fields.some(k=>k!=='motionText'&&k!=='voteKind'))throw Error('PARSER_TUPLE');
    return{eventKey:v.eventKey,panelEventKey:panelKey,strictEventKeyMismatch:panelKey!==v.eventKey,fields,publisherDescription:p.publisherDescription,publisherAmendment:p.publisherAmendment,priorMotionSha256:SHA(norm(v.motion)),currentMotionSha256:SHA(norm(e.motionText)),priorMotionLength:norm(v.motion).length,currentMotionLength:norm(e.motionText).length,storedMotion:v.motion,reparsedMotion:e.motionText,storedVoteKind:v.voteKind,reparsedVoteKind:e.voteKind,member:v.sourceName,choice:v.choice,date:v.date,journalPage:v.journalPage,yeas:v.yeas,nays:v.nays};
   });
   if(legacyParseError||legacyEvents.length!==bounded.totalPanels||report.matched!==d.votes.length)throw Error('REPLAY_COUNT');
   parsed++;matched+=report.matched;
   console.log('MN_HOUSE6_SOURCE '+JSON.stringify({sourceUrl:d.url,bodySha256,bodyBytes:raw.length,priorBodySha256:d.oldBodySha,exactByteMatch:bodySha256===d.oldBodySha,legacyParseError,legacyParsedEvents:legacyEvents.length,legacyComparisons,firstLegacyMismatch:legacyComparisons.find((x:any)=>x.fields.length)??null,totalPanels:bounded.totalPanels,...report,rawBodyRetained:false,archiveAdmissionAllowed:false}));
  }catch(e){holds++;const m=e instanceof Error?e.message:'';console.log('MN_HOUSE6_HOLD '+JSON.stringify({sourceUrl:d.url,priorChoices:d.namedCount,state:/^(BUDGET|HTTP_OR_MIME|SIZE|PANEL_COUNT|DUPLICATE_EVENT|EXACT_PIN_MISMATCH|PANEL_SCOPE|ALIAS_SCOPE|ALIAS_TUPLE|ALIAS_LABEL|ALIAS_COLLISION|PARSER_PANEL_KEY|PARSER_TUPLE|REPLAY_COUNT)$/.test(m)?m:'SOURCE_OR_PARSE_UNAVAILABLE',rawBodyRetained:false,archiveAdmissionAllowed:false}))}
 }
 console.log('MN_HOUSE6_SUMMARY '+JSON.stringify({targets:docs.length,attempted,bytes:total,parsed,matched,holds,exactBodies,cleanPanels,expectedPriorChoices:1,rawBodiesRetained:0,newVotesInserted:0,servingEligible:false}));
 if(holds||parsed!==1||matched!==1||exactBodies!==1||cleanPanels!==1)process.exitCode=1;
}
main().catch(()=>{console.error('Keyless Minnesota diagnostic failed closed');process.exitCode=1});

// #1697 public-only diagnosis, never a protected archive or admission operation.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseHouseVoteDetailHtml,normalizeMemberName} from '../src/sources/minnesota/house-votes';
import {parsePanels,compare} from './diagnose-2027-minnesota-house-recovery.mjs';

const BATCH_COUNTS:Record<string,[number,number]>={'government-house-3':[29,69],'government-house-4':[29,37],'government-house-5':[29,29],'government-house-6':[29,29],'government-house-7':[5,5]};
const SHA=(x:Buffer|string)=>createHash('sha256').update(x).digest('hex');
const norm=(s:string)=>s.replace(/\s+/g,' ').trim();
const MAX_PAGE=2*1024*1024, MAX_TOTAL=32*1024*1024, TIMEOUT=10000, RUN_MS=180000;
async function main(){
 if(process.argv.length!==3||process.env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||process.env.GITHUB_EVENT_NAME!=='pull_request'||process.env.GITHUB_HEAD_REF!=='evidence/1697-mn-source-verification-checkpoint'||process.env.GITHUB_RUN_ATTEMPT!=='1'||!/^\d+$/.test(process.env.GITHUB_RUN_ID??'')||process.env.NEON_API_KEY||process.env.DATABASE_URL||process.env.NEON_DATABASE_URL)throw Error('KEYLESS_GATE');
 const baseline=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json','utf8'));
 if(baseline.ownerIssue!==1697||baseline.counts.canonicalVotes!==402||baseline.counts.canonicalDocuments!==145)throw Error('BASELINE_SCOPE');
 const checkpoint=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-source-verification-checkpoint-20261206.json','utf8'));
 const batch=process.argv[2],expected=BATCH_COUNTS[batch];
 if(!expected||checkpoint.ownerIssue!==1697||checkpoint.counts.priorSources!==179||checkpoint.counts.priorChoices!==533)throw Error('CHECKPOINT_SCOPE');
 const pending=checkpoint.sourceRecovery.filter((s:any)=>s.state==='not_retained');
 if(pending.length!==121||pending.reduce((n:number,s:any)=>n+s.priorChoices,0)!==169||new Set(pending.map((s:any)=>s.sourceUrl)).size!==121)throw Error('PENDING_SCOPE');
 const targets=pending.filter((s:any)=>s.batch===batch);
 const docs=targets.map((s:any)=>baseline.canonicalDocuments.find((d:any)=>d.url===s.sourceUrl&&d.oldBodySha===s.priorBodySha256&&d.namedCount===s.priorChoices));
 if(docs.length!==expected[0]||docs.some((d:any)=>!d||d.lrlId!=='15496'||!/^https:\/\/www\.house\.mn\.gov\/Votes\/Details\?SessionKey=257&BillNumber=[HS]F\d+$/.test(d.url)||!Array.isArray(d.votes))||docs.reduce((n:number,d:any)=>n+d.namedCount,0)!==expected[1])throw Error('FROZEN_SCOPE');
 const start=Date.now();let total=0,attempted=0,parsed=0,matched=0,holds=0,exactSources=0,exactMatched=0,panelsHeld=0;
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
   const bounded=parsePanels(html,d.url),report=compare(d,bounded);
   let legacyParseError=false,legacyEvents:any[]=[];
   try{legacyEvents=parseHouseVoteDetailHtml({html,sessionKey:'257',sourceUrl:d.url})}catch{legacyParseError=true}
   const legacyComparisons=d.votes.map((v:any)=>{
    const e=legacyEvents.find(e=>e.externalKey===v.eventKey);
    if(!e)return{eventKey:v.eventKey,fields:['eventKey']};
    const fields:string[]=[];
    if(e.occurredOn!==v.date)fields.push('date');
    if(e.journalPage!==v.journalPage)fields.push('journalPage');
    if(e.voteKind!==v.voteKind)fields.push('voteKind');
    if(norm(e.motionText)!==norm(v.motion))fields.push('motionText');
    if(e.yeaCount!==v.yeas)fields.push('yeas');
    if(e.nayCount!==v.nays)fields.push('nays');
    const choices=e.memberVotes.filter((m:any)=>m.normalizedName===normalizeMemberName(v.sourceName));
    if(choices.length!==1||choices[0].sourceName!==v.sourceName||choices[0].choice!==v.choice)fields.push('namedChoice');
    return{eventKey:v.eventKey,fields,priorMotionSha256:SHA(norm(v.motion)),currentMotionSha256:SHA(norm(e.motionText)),priorMotionLength:norm(v.motion).length,currentMotionLength:norm(e.motionText).length};
   });
   parsed++;matched+=report.matched;panelsHeld+=bounded.holds.length;if(bodySha256===d.oldBodySha){exactSources++;exactMatched+=report.matched;}
   console.log('MNBASE_SOURCE '+JSON.stringify({batch,sourceUrl:d.url,bodySha256,bodyBytes:raw.length,priorBodySha256:d.oldBodySha,exactByteMatch:bodySha256===d.oldBodySha,legacyParseError,legacyParsedEvents:legacyEvents.length,legacyComparisons,firstLegacyMismatch:legacyComparisons.find((x:any)=>x.fields.length)??null,totalPanels:bounded.totalPanels,...report,rawBodyRetained:false,archiveAdmissionAllowed:false}));
  }catch(e){holds++;const m=e instanceof Error?e.message:'';console.log('MNBASE_HOLD '+JSON.stringify({batch,sourceUrl:d.url,priorChoices:d.namedCount,state:/^(BUDGET|HTTP_OR_MIME|SIZE|PANEL_COUNT|DUPLICATE_EVENT)$/.test(m)?m:'SOURCE_OR_PARSE_UNAVAILABLE',rawBodyRetained:false,archiveAdmissionAllowed:false}))}
 }
 console.log('MNBASE_SUMMARY '+JSON.stringify({batch,targets:docs.length,attempted,bytes:total,parsed,matched,holds,exactSources,exactMatched,panelsHeld,expectedPriorChoices:expected[1],rawBodiesRetained:0,newVotesInserted:0,servingEligible:false}));
 if(holds||parsed!==expected[0]||exactSources!==expected[0]||matched!==expected[1]||exactMatched!==expected[1]||panelsHeld)process.exitCode=1;
}
main().catch(()=>{console.error('Keyless Minnesota diagnostic failed closed');process.exitCode=1});

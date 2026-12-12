// Isolated read-only crosswalk for precisely five exact-byte source exceptions from run 47708449925.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parsePanels} from './diagnose-2027-minnesota-house-recovery.mjs';
const allowed=['HF0445','HF3035','HF3669','HF3805','SF0026'];
const hash=x=>createHash('sha256').update(x).digest('hex');
function invariant(v,msg){if(!v)throw Error(msg)}
export function crosswalk(doc,parsed){
 const out=[],used=new Set(),candidate=[];
 const named=p=>p.yes.includes('Munson')?'yea':p.no.includes('Munson')?'nay':null;
 const tuple=(p,v)=>p.bill===v.eventKey.split(':')[1]&&p.date===v.date&&p.journalPage===v.journalPage&&p.yeas===v.yeas&&p.nays===v.nays&&named(p)===v.choice;
 // First reserve only unique exact-key matches with every independent field.
 for(const v of doc.votes){
  invariant(v.sourceName==='Munson'&&v.url===doc.url,'OLD_IDENTITY');
  const matches=parsed.panels.filter(p=>p.eventKey===v.eventKey&&tuple(p,v));
  if(matches.length===1&&!used.has(matches[0].eventKey)){used.add(matches[0].eventKey);out.push({v,p:matches[0],status:'exact_key_and_tuple'});}
  else candidate.push(v);
 }
 // Never allow two old events to contend for the same panel. Hold ambiguity rather than guessing order.
 const eligible=candidate.map(v=>({v,matches:parsed.panels.filter(p=>!used.has(p.eventKey)&&tuple(p,v))}));
 for(const {v,matches} of eligible){
  const p=matches[0],unique=matches.length===1&&eligible.filter(x=>x.matches.some(y=>y.eventKey===p.eventKey)).length===1;
  if(unique){used.add(p.eventKey);out.push({v,p,status:'unique_exact_tuple_panel_ordinal_crosswalk'});}
  else out.push({v,p:null,status:matches.length?'ambiguous_tuple_hold':'missing_tuple_hold',candidatePanelKeys:matches.map(p=>p.eventKey)});
 }
 const rows=out.map(({v,p,status,candidatePanelKeys})=>({lrlId:'15496',legacyEventKey:v.eventKey,panelEventKey:p?.eventKey??null,sourceUrl:doc.url,bill:v.eventKey.split(':')[1],date:v.date,journalPage:v.journalPage,choice:v.choice,yeas:v.yeas,nays:v.nays,status,candidatePanelKeys:candidatePanelKeys??[],publisherDescription:p?.publisherDescription??[],publisherAmendment:p?.publisherAmendment??[],publisherHeading:p?.publisherHeading??null,oldMotion:v.motion,questionAndOutcomeVerified:false,originalRetained:false,servingEligible:false}));
 const extras=parsed.panels.filter(p=>!used.has(p.eventKey)).map(p=>({lrlId:'15496',panelEventKey:p.eventKey,sourceUrl:doc.url,bill:p.bill,date:p.date,journalPage:p.journalPage,choice:named(p),yeas:p.yeas,nays:p.nays,publisherDescription:p.publisherDescription,publisherAmendment:p.publisherAmendment,publisherHeading:p.publisherHeading,status:named(p)?'additional_named_candidate_pending_cross_source_dedup_and_journal_review':'not_named_no_choice_inferred',originalRetained:false,servingEligible:false}));
 return {rows,extras,panelHolds:parsed.holds,parsedPanels:parsed.totalPanels};
}
async function capture(url,budget){
 const r=await fetch(url,{redirect:'error',credentials:'omit',cache:'no-store',headers:{accept:'text/html','user-agent':'VotePredict/2.0 bounded government vote original recovery'},signal:AbortSignal.timeout(10000)});
 if(r.status!==200||r.url!==url||!r.body||!(r.headers.get('content-type')??'').includes('text/html')){await r.body?.cancel();throw Error('HTTP_OR_MIME')}
 const max=Math.min(2097152,33554432-budget.bytes);
 if(Number(r.headers.get('content-length')??0)>max){await r.body.cancel();throw Error('SIZE')}
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;budget.bytes+=p.value.length;if(size>max){await reader.cancel();throw Error('SIZE')}chunks.push(p.value)}}finally{reader.releaseLock()}
 return Buffer.concat(chunks);
}
async function main(){
 invariant(process.argv.length===2&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict'&&process.env.GITHUB_EVENT_NAME==='pull_request'&&process.env.GITHUB_HEAD_REF==='evidence/1697-mn-source-verification-checkpoint'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&/^\d+$/.test(process.env.GITHUB_RUN_ID??'')&&!process.env.NEON_API_KEY&&!process.env.DATABASE_URL&&!process.env.NEON_DATABASE_URL,'KEYLESS_GATE');
 const dir='docs/evaluation/source-proof/';
 const base=JSON.parse(readFileSync(dir+'2027-incoming-house-original-recovery-baseline-20261202.json','utf8'));
 const replay=JSON.parse(readFileSync(dir+'2027-minnesota-remaining-baseline-replay-20261206.json','utf8'));
 invariant(base.ownerIssue===1697&&replay.ownerIssue===1697&&replay.workflowRunId===47708449925&&replay.extraPanelSources.length===5,'SCOPE');
 const budget={bytes:0},start=Date.now();let matched=0,shifted=0,extras=0,extraNamed=0,holds=0;
 for(const bill of allowed){
  const sourceUrl='https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber='+bill;
  const pin=replay.extraPanelSources.find(x=>x.sourceUrl===sourceUrl),doc=base.canonicalDocuments.find(x=>x.url===sourceUrl);
  invariant(pin&&doc&&doc.oldBodySha===pin.bodySha256&&doc.lrlId==='15496','PIN_SCOPE');
  try{
   invariant(Date.now()-start<180000,'BUDGET');
   const raw=await capture(sourceUrl,budget),bodySha256=hash(raw);invariant(bodySha256===pin.bodySha256&&raw.length===pin.bodyBytes,'EXACT_PIN_MISMATCH');
   const parsed=parsePanels(new TextDecoder('utf-8',{fatal:true}).decode(raw),sourceUrl);invariant(parsed.totalPanels===pin.panels&&parsed.holds.length===0,'PANEL_SCOPE');
   const result=crosswalk(doc,parsed);matched+=result.rows.filter(x=>x.panelEventKey).length;shifted+=result.rows.filter(x=>x.status==='unique_exact_tuple_panel_ordinal_crosswalk').length;
   extras+=result.extras.length;extraNamed+=result.extras.filter(x=>x.choice).length;
   console.log('MNCROSS_SOURCE '+JSON.stringify({sourceUrl,bodySha256,bodyBytes:raw.length,...result,rawBodyRetained:false,archiveAdmissionAllowed:false}));
  }catch(e){holds++;console.log('MNCROSS_HOLD '+JSON.stringify({sourceUrl,state:/^[A-Z_]+$/.test(e.message)?e.message:'SOURCE_OR_PARSE_UNAVAILABLE',rawBodyRetained:false,archiveAdmissionAllowed:false}))}
 }
 console.log('MNCROSS_SUMMARY '+JSON.stringify({sources:5,matched,shifted,extras,extraNamed,holds,bytes:budget.bytes,rawBodiesRetained:0,newVotesInserted:0}));
 if(holds||matched!==9||shifted!==7||extras!==9)process.exitCode=1;
}
if(process.argv[1]&&process.argv[1].endsWith('/probe-2027-minnesota-house-ordinal-crosswalk.mjs'))main().catch(()=>{console.error('Ordinal crosswalk failed closed');process.exitCode=1});

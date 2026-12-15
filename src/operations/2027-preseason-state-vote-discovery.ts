import {createHash} from 'node:crypto';
import {assertPublicHost} from '@/evidence/public-http';
import {parseHouseVoteDetailHtml,normalizeMemberName} from '@/sources/minnesota/house-votes';
import {PRESEASON_LIMITS,type PreseasonBudget} from './2027-preseason-evidence-archive';
import {HOUSE_SESSION_INDEX_SCOPE} from './2027-preseason-house-session-index';
import {type MichiganJournalScope} from './2027-preseason-michigan-floor-rolls';

type IndexedMichigan=MichiganJournalScope&{candidateUrl:string;urlStatus:string;originalRetained:boolean};
type IndexedMinnesota={billIdentifier:string;normalizedIdentifier:string;sourceUrl:string;status:string;rawOriginalRetained:boolean};
type MichiganTarget=MichiganJournalScope&{kind:'mi';sourceUrl:string};
type MinnesotaTarget={kind:'mn';key:string;label:string;members:string[];bill:string;normalizedBill:string;sourceUrl:string};
export type StateDiscoveryTarget=MichiganTarget|MinnesotaTarget;
const hash=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex');
const isoDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const idScope={
 '15393':{name:'Dorholt',district:'14B',party:'DFL',from:'2013-01-08',to:'2014-12-31'},
 '15524':{name:'Cantrell',district:'56A',party:'DFL',from:'2019-01-08',to:'2020-12-31'},
 '15496':{name:'Munson',district:'23B',party:'R',from:'2018-02-20',to:'2022-12-31'},
} as const;
type StateId=keyof typeof idScope;
function validMichigan(j:IndexedMichigan){
 if(![2011,2012].includes(j.year)||!Number.isSafeInteger(j.number)||j.number<1||j.number>(j.year===2011?104:84)||
    !isoDate(j.date)||!j.date.startsWith(j.year+'-')||!Number.isSafeInteger(j.printedFirstPage)||j.printedFirstPage<1||j.originalRetained!==false)
  throw Error('DISCOVERY_MI_INDEX');
 const exact='https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/'+j.year+'-HJ-'+j.date.slice(5)+'-'+String(j.number).padStart(3,'0')+'.pdf';
 if(j.urlStatus==='official_index_date_number_filename_candidate'&&j.candidateUrl!==exact)throw Error('DISCOVERY_MI_URL');
 return exact;
}
export function buildStateDiscoveryShards(miRaw:string,mnRaw:string):Array<{id:string;targets:StateDiscoveryTarget[]}>{
 const mi=JSON.parse(miRaw) as {ownerIssue:number;lrlId:string;journals:IndexedMichigan[]};
 const mn=JSON.parse(mnRaw) as {ownerIssue:number;rosterSha256:string;sessions:Array<{key:string;label:string;members:string[];documents:IndexedMinnesota[]}>};
 if(mi.ownerIssue!==1697||mi.lrlId!=='15701'||mi.journals.length!==188||new Set(mi.journals.map(j=>j.year+':'+j.number)).size!==188||
   mn.ownerIssue!==1697||mn.rosterSha256!==ROSTER_SHA||mn.sessions.length!==14||new Set(mn.sessions.map(s=>s.key)).size!==14)
  throw Error('DISCOVERY_MANIFEST');
 const michigan:MichiganTarget[]=[];
 for(const j of mi.journals){
  const sourceUrl=validMichigan(j);
  if(j.urlStatus==='keyless_pdf_fingerprint_confirmed')continue;
  if(j.urlStatus!=='official_index_date_number_filename_candidate')throw Error('DISCOVERY_MI_STATE');
  michigan.push({kind:'mi',sourceUrl,year:j.year,number:j.number,date:j.date,printedFirstPage:j.printedFirstPage});
 }
 const minnesota:MinnesotaTarget[]=[];
 const seen=new Set<string>();let prior=0;
 for(const s of mn.sessions){
  const scope=HOUSE_SESSION_INDEX_SCOPE.find(x=>x.key===s.key);
  if(!scope||s.label!==scope.label||JSON.stringify(s.members)!==JSON.stringify(scope.members))throw Error('DISCOVERY_MN_SESSION');
  for(const d of s.documents){
   const m=/^([HS]F)0*([1-9]\d{0,4})$/.exec(d.billIdentifier);
   if(!m||d.normalizedIdentifier!==m[1]+m[2]||d.sourceUrl!=='https://www.house.mn.gov/Votes/Details?SessionKey='+s.key+'&BillNumber='+d.billIdentifier||
      d.rawOriginalRetained!==false||seen.has(d.sourceUrl))throw Error('DISCOVERY_MN_URL');
   seen.add(d.sourceUrl);
   if(d.status==='existing_choice_original_recovery'){prior++;continue;}
   if(d.status!=='new_detail_review_pending')throw Error('DISCOVERY_MN_STATE');
   minnesota.push({kind:'mn',key:s.key,label:s.label,members:[...s.members],bill:d.billIdentifier,normalizedBill:d.normalizedIdentifier,sourceUrl:d.sourceUrl});
  }
 }
 if(michigan.length!==179||minnesota.length!==834||prior!==179||seen.size!==1013)throw Error('DISCOVERY_PARTITION');
 const split=<T extends StateDiscoveryTarget>(xs:T[],prefix:string)=>Array.from({length:Math.ceil(xs.length/PRESEASON_LIMITS.sources)},(_,i)=>({id:prefix+'-'+String(i+1),targets:xs.slice(i*PRESEASON_LIMITS.sources,(i+1)*PRESEASON_LIMITS.sources)}));
 return [...split(michigan,'mi'),...split(minnesota,'mn')];
}
export async function fetchStateDiscoveryBody(target:StateDiscoveryTarget,budget:PreseasonBudget,approved:readonly StateDiscoveryTarget[],fetcher:typeof fetch=fetch){
 if(!approved.some(x=>JSON.stringify(x)===JSON.stringify(target)))throw Error('DISCOVERY_TARGET_SCOPE');
 if(budget.requests>=PRESEASON_LIMITS.sources||budget.bytes>=PRESEASON_LIMITS.maxBytes||Date.now()-budget.started>=PRESEASON_LIMITS.runMs)throw Error('DISCOVERY_BUDGET');
 const url=new URL(target.sourceUrl);
 if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||
    url.hostname!==(target.kind==='mi'?'www.legislature.mi.gov':'www.house.mn.gov'))throw Error('DISCOVERY_URL_SCOPE');
 await assertPublicHost(url);budget.requests++;
 const mime=target.kind==='mi'?'application/pdf':'text/html';
 const response=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'user-agent':'VotePredict/2.0 bounded public historical state-legislature research',accept:mime},signal:AbortSignal.timeout(Math.max(1,Math.min(PRESEASON_LIMITS.timeoutMs,PRESEASON_LIMITS.runMs-(Date.now()-budget.started))))});
 if(response.status!==200||response.url!==target.sourceUrl||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==mime||!response.body){await response.body?.cancel();throw Error('DISCOVERY_HTTP_MIME_URL');}
 const limit=Math.min(PRESEASON_LIMITS.maxPageBytes,PRESEASON_LIMITS.maxBytes-budget.bytes);
 if(Number(response.headers.get('content-length')??0)>limit){await response.body.cancel();throw Error('DISCOVERY_SIZE');}
 const chunks:Uint8Array[]=[];let size=0;const reader=response.body.getReader();
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;budget.bytes+=part.value.byteLength;if(size>limit){await reader.cancel();throw Error('DISCOVERY_SIZE');}chunks.push(part.value);}}finally{reader.releaseLock();}
 const body=Buffer.concat(chunks);
 if(body.length<300||(target.kind==='mi'&&body.subarray(0,5).toString('ascii')!=='%PDF-'))throw Error('DISCOVERY_BODY');
 return {body,bodySha256:hash(body),bodyBytes:body.length};
}
export function reviewMinnesotaDetail(target:MinnesotaTarget,body:Buffer){
 const events=parseHouseVoteDetailHtml({html:body.toString('utf8'),sessionKey:target.key,sourceUrl:target.sourceUrl});
 if(!events.length||events.length>1000||new Set(events.map(x=>x.externalKey)).size!==events.length)throw Error('DISCOVERY_MN_EVENTS');
 const records=[],locatorHolds=[];let outOfTerm=0,unlisted=0,missingLocatorEvents=0;
 for(const e of events){
  if(e.sourceUrl!==target.sourceUrl||e.billIdentifier!==target.normalizedBill||!isoDate(e.occurredOn)||(e.journalPage!==undefined&&!/^\d+$/.test(e.journalPage))||
    !e.externalKey.startsWith(target.key+':'+target.normalizedBill+':'+e.occurredOn+':'+(e.journalPage??'no-journal')+':')||
    !Number.isSafeInteger(e.yeaCount)||!Number.isSafeInteger(e.nayCount)||e.yeaCount<0||e.nayCount<0||e.yeaCount+e.nayCount>134||
    e.memberVotes.length!==e.yeaCount+e.nayCount||e.memberVotes.filter(v=>v.choice==='yea').length!==e.yeaCount||
    e.memberVotes.filter(v=>v.choice==='nay').length!==e.nayCount||new Set(e.memberVotes.map(v=>v.normalizedName)).size!==e.memberVotes.length)
    throw Error('DISCOVERY_MN_EVENT_SCOPE');
  if(!e.journalPage)missingLocatorEvents++;
  for(const id of target.members){
   const member=idScope[id as StateId];if(!member)throw Error('DISCOVERY_MN_MEMBER');
   if(e.occurredOn<member.from||e.occurredOn>member.to){outOfTerm++;continue;}
   const votes=e.memberVotes.filter(v=>v.normalizedName===normalizeMemberName(member.name));
   if(!votes.length){unlisted++;continue;}
   if(votes.length!==1||votes[0].sourceName!==member.name||!['yea','nay'].includes(votes[0].choice))throw Error('DISCOVERY_MN_CHOICE');
   const record={lrlId:id,eventKey:e.externalKey,bill:e.billIdentifier,date:e.occurredOn,choice:votes[0].choice,
     yeas:e.yeaCount,nays:e.nayCount,historicalDistrict:member.district,historicalParty:member.party,
     voteKindHint:e.voteKind,motionSha256:hash(e.motionText),motionLength:e.motionText.length,amendmentHint:e.amendmentRef??null,
     questionAndOutcomeReviewRequired:true,originalRetained:false,servingEligible:false};
   // A missing publisher locator cannot be admitted. Preserve the exact named
   // ballot as a separate hold without losing other fully located ballots.
   if(!e.journalPage)locatorHolds.push({...record,journalPage:null,reason:'MISSING_JOURNAL_LOCATOR'});
   else records.push({...record,journalPage:e.journalPage});
  }
 }
 return {parsedEvents:events.length,records,locatorHolds,missingLocatorEvents,outOfTerm,unlisted,namedChoiceCandidates:records.length,rawBodyRetained:false,admittedChoices:0};
}

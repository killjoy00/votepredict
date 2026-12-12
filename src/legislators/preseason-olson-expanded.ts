import {createHash} from 'node:crypto';
import pinned from '../../docs/evaluation/source-proof/2027-olson-pinned-floor-choice-inventory-20261205.json';
import type {OlsonDecision} from './preseason-olson-decisions';

// Read-only handoff adapter. NOT a receipt reader, approval authority, source
// store, or production activation. An integration owner must supply a trusted
// code-pinned digest and construct proofs from independently verified archive
// receipts, original bytes and terminal ledgers. Never supply either from a
// request, browser, unreviewed manifest, or its originalRetained flag.
export type VerifiedOlsonOriginal={
 lrlId:string;sourceUrl:string;bodySha256:string;bodyBytes:number;receiptSha:string;
 originalHashVerified:boolean;receiptHashVerified:boolean;archiveCompleted:boolean;
};
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj|undefined=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Obj:undefined;
const sha=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=(x:unknown,lo:number,hi:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=lo&&x<=hi;
const str=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const date=(x:unknown):x is string=>typeof x==='string'&&/^201[12]-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const identity=(v:Obj)=>v.lrlId==='15701'&&v.historicalOffice==='Michigan House'&&v.historicalDistrict==='55'&&v.historicalParty==='R'&&v.servingEligible===false;
const envelope=(v:Obj)=>identity(v)&&v.schemaVersion==='2027-olson-profile-integration-v1'&&v.ownerIssue===1697&&v.canonicalWriteAllowed===false&&v.modelWeight===0;
const floorActions=new Set(['organization','resolution','amendment','passage','concurrence','procedure','conference_report']);
const committeeActions=new Set(['committee_report','committee_referral','committee_adverse_report']);
const methods:Record<string,string>={
 text_review_exact_recheck:'Prior text review; exact named-list recheck',
 targeted_exact_question_extraction:'Targeted exact-source question extraction',
 two_parser_exact_question_corroboration:'Two-parser exact-source corroboration (not independent human review)',
 pinned_review_exact_recheck:'Pinned question review and exact named-list recheck',
 supplemental_review_exact_recheck:'Supplemental question review and exact named-list recheck',
 official_bill_history_outcome_crossmatch:'Exact journal choice; official bill-history outcome crossmatch',
 'explicit named committee report list and question':'Explicit named committee report and question',
 'special committee final source question crossmatch':'Special committee source question crossmatch',
};
const labels:Record<string,string>={
 organization:'Organization',resolution:'Resolution',amendment:'Amendment',passage:'Passage',concurrence:'Concurrence',
 procedure:'Procedural question',conference_report:'Conference report',committee_report:'Committee report',
 committee_referral:'Referral recommendation',committee_adverse_report:'Adverse committee report',
};
export type OlsonHandoff={index:unknown;floor:readonly unknown[];committee:unknown;nonchoices:unknown};
export function olsonHandoffDigest(handoff:OlsonHandoff){
 // Exact JSON order: index, floor parts in part order, committee, nonchoices.
 // Record this digest in the reviewed integration commit; never self-approve.
 return createHash('sha256').update(JSON.stringify([handoff.index,...handoff.floor,handoff.committee,handoff.nonchoices])).digest('hex');
}
type Result={state:'not_approved'|'invalid'|'ready';decisions:OlsonDecision[];floorReviewed:number;committeeReviewed:number;nonchoiceMarkers:number;withheld:number;reason?:string};
const empty=(state:Result['state'],reason:string):Result=>({state,decisions:[],floorReviewed:0,committeeReviewed:0,nonchoiceMarkers:0,withheld:0,reason});
type Journal={date:string;journalNumber:number;sourceUrl:string;bodySha256:string;bodyBytes:number;pdfPages:number;namedFloor:number;committeeChoices:number;noNamedChoiceMarkers:number};
function readJournal(raw:unknown):Journal|undefined{
 const j=obj(raw);
 if(!j||!date(j.date)||!int(j.journalNumber,1,104)||!str(j.sourceUrl,300)||!sha(j.bodySha256)||!int(j.bodyBytes,300,2097152)||!int(j.pdfPages,1,500)||
 !int(j.namedFloor,0,2000)||!int(j.committeeChoices,0,500)||!int(j.noNamedChoiceMarkers,0,200)||
 j.servingEligible===true||j.sourceGapProven!==false)return;
 const m=/^https:\/\/(?:www\.)?legislature\.mi\.gov\/documents\/2011-2012\/Journal\/House\/pdf\/(201[12])-HJ-(\d{2})-(\d{2})-(\d{3})\.pdf$/i.exec(j.sourceUrl);
 if(!m||j.date!==m[1]+'-'+m[2]+'-'+m[3]||j.journalNumber!==Number(m[4]))return;
 if(j.sourceState!=='identity_validated_exact_source_scan'&&(j.sourceState!=='indexed_administrative_appendix_no_named_markers'||j.namedFloor+j.committeeChoices+j.noNamedChoiceMarkers!==0))return;
 return {date:j.date,journalNumber:j.journalNumber,sourceUrl:j.sourceUrl,bodySha256:j.bodySha256,bodyBytes:j.bodyBytes,pdfPages:j.pdfPages,namedFloor:j.namedFloor,committeeChoices:j.committeeChoices,noNamedChoiceMarkers:j.noNamedChoiceMarkers};
}
function readPart(raw:unknown,part?:number):unknown[]|undefined{
 const p=obj(raw);
 return p&&envelope(p)&&Array.isArray(p.rows)&&p.rows.length<=2000&&(part===undefined||p.part===part)?p.rows:undefined;
}
type Validated={row:Obj;kind:'floor'|'committee'|'nonchoice';journal:Journal};
export function reviewExpandedOlsonHandoff(handoff:OlsonHandoff,approvedDigest:string|undefined,verifiedOriginals:readonly VerifiedOlsonOriginal[]):Result{
 if(!sha(approvedDigest))return empty('not_approved','No reviewed display digest pinned');
 if(!Array.isArray(handoff.floor)||handoff.floor.length!==4||olsonHandoffDigest(handoff)!==approvedDigest)return empty('not_approved','Snapshot does not match reviewed display digest');
 const index=obj(handoff.index),summary=obj(index?.summary);
 if(!index||!envelope(index)||!summary||summary.admittedChoices!==0||!Array.isArray(index.journals)||index.journals.length!==188||
 summary.journalInventory!==188||summary.identityValidatedJournals!==187||summary.indexedAdministrativeAppendices!==1||
 summary.unresolvedFloorMarkers!==0||summary.unresolvedCommitteeQuestionBlocks!==0||summary.unavailableJournals!==0||
 summary.pinnedFloorChoices!==216||summary.additionalFloorChoices!==1288||summary.committeeActionDatesSeparatelyStated!==0)return empty('invalid','Index scope or unresolved questions');
 const journals=new Map<string,Journal>(),journalIdentities=new Set<string>();let administrative=0;
 for(const raw of index.journals){
  const j=readJournal(raw);if(!j||journals.has(j.sourceUrl)||journalIdentities.has(j.date.slice(0,4)+':'+j.journalNumber))return empty('invalid','Invalid or duplicate journal');
  journals.set(j.sourceUrl,j);journalIdentities.add(j.date.slice(0,4)+':'+j.journalNumber);
  if(obj(raw)?.sourceState==='indexed_administrative_appendix_no_named_markers')administrative++;
 }
 if(administrative!==1||[...journals.values()].filter(j=>j.date.startsWith('2011-')).length!==104||
 [...journals.values()].filter(j=>j.date.startsWith('2012-')).length!==84)return empty('invalid','Journal index accounting mismatch');
 const floors=handoff.floor.map((p,i)=>readPart(p,i)),committee=readPart(handoff.committee),nonchoices=readPart(handoff.nonchoices);
 if(floors.some(p=>!p)||!committee||!nonchoices)return empty('invalid','Manifest part or identity mismatch');
 const floor=floors.flatMap(p=>p??[]);
 if(floor.length!==1504||committee.length!==252||nonchoices.length!==28||summary.namedFloorChoices!==floor.length||
 summary.committeeNamedDecisions!==committee.length||summary.noNamedChoiceMarkers!==nonchoices.length||
 summary.totalNamedDecisions!==floor.length+committee.length||summary.observedFloorMarkers!==floor.length+nonchoices.length)return empty('invalid','Inventory denominator mismatch');
 const rows:Validated[]=[],keys=new Set<string>(),committeeLocators=new Set<string>(),counts=new Map<string,[number,number,number]>();
 for(const [kind,list] of [['floor',floor],['committee',committee],['nonchoice',nonchoices]] as const){
  for(const item of list){
   const r=obj(item);
   if(!r||!str(r.eventKey,200)||keys.has(r.eventKey)||!str(r.sourceUrl,300))return empty('invalid','Duplicate or invalid decision key');
   const j=journals.get(r.sourceUrl);
   if(!j||r.date!==j.date||r.journalNumber!==j.journalNumber||r.bodySha256!==j.bodySha256||r.bodyBytes!==j.bodyBytes||r.servingEligible!==false||
    !int(r.firstPdfPage,1,j.pdfPages)||!int(r.lastPdfPage,r.firstPdfPage,j.pdfPages)||!int(r.firstPrintedPage,1,10000)||!int(r.lastPrintedPage,r.firstPrintedPage,10000)||
    !int(r.yeas,0,110)||!int(r.nays,0,110)||r.yeas+r.nays>110||!sha(r.listProofSha256))return empty('invalid','Decision source, locator or tally mismatch');
   if(kind==='nonchoice'){
    if(r.choice!==null||!int(r.roll,1,2000)||r.eventKey!=='MI:House:'+r.date+':'+r.roll||!sha(r.questionContextSha256))return empty('invalid','Nonchoice marker must not become a vote');
   }else{
    if(!identity(r)||(r.choice!=='yea'&&r.choice!=='nay')||(r.choice==='yea'?r.yeas:r.nays)<1||
      (r.bill!==null&&!str(r.bill,40))||!str(r.question,500)||!str(r.outcome,300)||!str(r.actionKind,60)||
      !str(r.evidenceState,100)||!Object.hasOwn(methods,r.evidenceState))return empty('invalid','Named decision identity or question mismatch');
    if(kind==='floor'){
     const loc=obj(r.questionLocator);
     if(!floorActions.has(r.actionKind)||!int(r.roll,1,2000)||r.eventKey!=='MI:House:'+r.date+':'+r.roll||!sha(r.questionContextSha256)||
       !loc||!int(loc.firstPdfPage,1,j.pdfPages)||!int(loc.lastPdfPage,loc.firstPdfPage,j.pdfPages)||
       !int(loc.firstLine,1,10000)||!int(loc.lastLine,1,10000))return empty('invalid','Floor question or source locator mismatch');
    }else{
     const loc=obj(r.listLocator);
     if(!committeeActions.has(r.actionKind)||!r.eventKey.startsWith('MI:House:'+r.date+':')||!str(r.committee,150)||r.reportedDate!==r.date||r.meetingDate!==null||
       r.dateBasis!=='official journal report date; individual committee action date not separately stated'||
       (r.adjacentCommitteeMeetingDate!==null&&!date(r.adjacentCommitteeMeetingDate))||
       !loc||!int(loc.pdfPage,r.firstPdfPage,r.lastPdfPage)||!int(loc.line,1,10000))return empty('invalid','Committee question, date or named-list locator mismatch');
     const locator=j.sourceUrl+':'+loc.pdfPage+':'+loc.line;
     if(committeeLocators.has(locator))return empty('invalid','Duplicate committee list locator');
     committeeLocators.add(locator);
    }
   }
   keys.add(r.eventKey);rows.push({row:r,kind,journal:j});
   const tally=counts.get(j.sourceUrl)??[0,0,0];tally[kind==='floor'?0:kind==='committee'?1:2]++;counts.set(j.sourceUrl,tally);
  }
 }
 for(const j of journals.values()){
  const n=counts.get(j.sourceUrl)??[0,0,0];
  if(n[0]!==j.namedFloor||n[1]!==j.committeeChoices||n[2]!==j.noNamedChoiceMarkers)return empty('invalid','Per-journal denominator mismatch');
 }
 // Preserve the old 216 exact pinned choices, including explicit prior context
 // digest when a separately approved question review has a different context.
 const floorByKey=new Map(rows.filter(r=>r.kind==='floor').map(r=>[r.row.eventKey,r]));
 for(const j of pinned.journals)for(const p of j.records){
  const match=floorByKey.get('MI:House:'+j.journal.date+':'+p.roll),r=match?.row;
  if(!match||!r||match.journal.sourceUrl!==j.sourceUrl||match.journal.bodySha256!==j.bodySha256||match.journal.bodyBytes!==j.bodyBytes||
    r.choice!==p.choice||r.yeas!==p.yeas||r.nays!==p.nays||r.firstPdfPage!==p.firstPdfPage||r.lastPdfPage!==p.lastPdfPage||
    r.firstPrintedPage!==p.firstPrintedPage||r.lastPrintedPage!==p.lastPrintedPage||
    (r.questionContextSha256!==p.questionContextSha256&&r.priorQuestionContextSha256!==p.questionContextSha256))return empty('invalid','Existing pinned choice or context lineage mismatch');
 }
 if(verifiedOriginals.length>188)return empty('invalid','Unbounded original proof set');
 // Count the complete bounded input before accepting any proof. A repeated
 // source or receipt is ambiguous even if one of its occurrences fails another
 // check. Never let iteration order choose which conflicting proof survives.
 const sourceCounts=new Map<string,number>(),receiptCounts=new Map<string,number>();
 for(const proof of verifiedOriginals){
  sourceCounts.set(proof.sourceUrl,(sourceCounts.get(proof.sourceUrl)??0)+1);
  if(sha(proof.receiptSha))receiptCounts.set(proof.receiptSha,(receiptCounts.get(proof.receiptSha)??0)+1);
 }
 const valid=new Map<string,VerifiedOlsonOriginal>();
 for(const proof of verifiedOriginals){
  const j=journals.get(proof.sourceUrl);
  if(sourceCounts.get(proof.sourceUrl)!==1||receiptCounts.get(proof.receiptSha)!==1||
   !j||proof.lrlId!=='15701'||proof.bodySha256!==j.bodySha256||proof.bodyBytes!==j.bodyBytes||!sha(proof.receiptSha)||
   proof.originalHashVerified!==true||proof.receiptHashVerified!==true||proof.archiveCompleted!==true)continue;
  valid.set(proof.sourceUrl,proof);
 }
 const decisions:OlsonDecision[]=[];
 for(const {row:r,kind,journal:j} of rows){
  if(kind==='nonchoice')continue; // Never infer nay, absence or abstention.
  const proof=valid.get(j.sourceUrl);if(!proof)continue;
  // All values below were validated above; convert to the bounded view model.
  decisions.push({key:String(r.eventKey),kind,date:j.date,bill:r.bill===null?null:String(r.bill),choice:r.choice as 'yea'|'nay',
   action:labels[String(r.actionKind)],question:String(r.question),topic:str(r.topic,500)?r.topic:undefined,outcome:String(r.outcome),
   roll:kind==='floor'?Number(r.roll):undefined,committee:kind==='committee'?String(r.committee):undefined,
   adjacentMeetingDate:kind==='committee'&&date(r.adjacentCommitteeMeetingDate)?r.adjacentCommitteeMeetingDate:null,
   yeas:Number(r.yeas),nays:Number(r.nays),journalNumber:j.journalNumber,firstPrintedPage:Number(r.firstPrintedPage),lastPrintedPage:Number(r.lastPrintedPage),
   sourceUrl:j.sourceUrl,firstPdfPage:Number(r.firstPdfPage),bodySha256:j.bodySha256,receiptSha:proof.receiptSha,method:methods[String(r.evidenceState)]});
 }
 return {state:'ready',decisions,floorReviewed:floor.length,committeeReviewed:committee.length,nonchoiceMarkers:nonchoices.length,withheld:floor.length+committee.length-decisions.length};
}

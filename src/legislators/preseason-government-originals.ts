import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import house from '../../docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json';
import house2RetryProof from '../../docs/evaluation/source-proof/2027-minnesota-failed-tranche2-exact-replay-20261206.json';
import house3RetryProof from '../../docs/evaluation/source-proof/2027-minnesota-house3-exact-source-replay-20261209.json';
import house6RetryProof from '../../docs/evaluation/source-proof/2027-minnesota-house6-exact-source-replay-20261210.json';
import pdfs from '../../docs/evaluation/source-proof/2027-incoming-government-pdf-leads-20261202.json';
import pdfProbe from '../../docs/evaluation/source-proof/2027-incoming-government-pdf-probe-20261202.json';
import olson from '../../docs/evaluation/source-proof/2027-olson-reviewed-floor-rolls-20261205.json';
import olsonPins from '../../docs/evaluation/source-proof/2027-olson-pinned-floor-choice-inventory-20261205.json';
import {ROSTER_SHA,type ProjectedMember} from './preseason-preview';
import type {HouseRecoveryDocument} from '../operations/2027-preseason-house-original-recovery';
const HOUSE_TYPE='application/vnd.votepredict.2027-preseason-house-original-review+json';
const SOURCE_TYPE='application/vnd.votepredict.2027-preseason-source-review+json';
const EVENT_TYPE='application/vnd.votepredict.2027-preseason-archive-event+json';
const documents=[...house.receiptDocuments,...house.canonicalDocuments] as unknown as HouseRecoveryDocument[];
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
type Obj=Record<string,unknown>;
function obj(v:unknown):Obj|undefined{return v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:undefined;}
// Display-only contract for the independently verified, finite retry.
// Do not accept a broader receipt shape or promote the historical motion.
const HOUSE2_RETRY_PROOF_BLOB='97518ce7717b17d558d8810246f26bc69ab6b24c';
const HOUSE2_RETRY_RUN='47992950853:1';
const retryRaw=JSON.stringify(house2RetryProof,null,2)+'\n';
const retryProofValid=createHash('sha1').update('blob '+Buffer.byteLength(retryRaw)+'\0').update(retryRaw).digest('hex')===HOUSE2_RETRY_PROOF_BLOB;
// #1698 7637037138: independently reconciled House-3 retention only.
const HOUSE3_RETRY_RUN='48877122671:1';
const HOUSE3_RETRY_PROOF_BLOB='1c10da49249a7bfa7255226fd60382a394de70ef';
const house3Raw=JSON.stringify(house3RetryProof,null,2)+'\n';
const house3ProofValid=createHash('sha1').update('blob '+Buffer.byteLength(house3Raw)+'\0').update(house3Raw).digest('hex')===HOUSE3_RETRY_PROOF_BLOB;
const HOUSE3_RECEIPTS:Readonly<Record<string,string>>={
 'https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF0445':'ba147a6c60a337916af40452178a81b277dbfada025ad5a524c245a2b9ef1086',
 'https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF1077':'8b0f825c469b5e83841fd58c2d5b6944232ff028c8e5e7f1ca69be9e80306e9d',
 'https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF3035':'8a7ecef96326cb06d6812aed518a040137cc842a75aec94b90069595922759d0',
};
// #1698 7646164957: independently reconciled SF0026 retention only.
const HOUSE6_RETRY_RUN='48921114691:1';
const HOUSE6_RETRY_PROOF_BLOB='1220e58a23291c0bdb49211ae0217627195d0c1c';
const HOUSE6_RECEIPT='7b93a9b9292d775bd450a0fc51dbddc74cf6069db5f4f39098254464ba2e1094';
const house6Raw=JSON.stringify(house6RetryProof,null,2)+'\n';
const house6ProofValid=createHash('sha1').update('blob '+Buffer.byteLength(house6Raw)+'\0').update(house6Raw).digest('hex')===HOUSE6_RETRY_PROOF_BLOB;
function reviewedHouseReceiptScope(r:Obj,d:HouseRecoveryDocument,receiptSha:string){
 const pin6=house6RetryProof.source;
 if(d.url===pin6.sourceUrl||r.runId===HOUSE6_RETRY_RUN){
  const v=d.votes[0],c=pin6.legacyComparisons[0],alias=house6RetryProof.exactAlias;
  if(!house6ProofValid||d.url!==pin6.sourceUrl||receiptSha!==HOUSE6_RECEIPT||r.runId!==HOUSE6_RETRY_RUN||
    r.storedMotionParityOnly!==false||r.exactByteMatch!==true||pin6.bodySha256!==d.oldBodySha||
    pin6.bodySha256!==r.bodySha256||pin6.bodyBytes!==r.bodyBytes||d.lrlId!=='15496'||d.district!=='23B'||
    d.session!=='2021-2022'||d.votes.length!==1||pin6.priorChoices!==1||pin6.legacyComparisons.length!==1||
    !v||!c||v.eventKey!==alias.legacyEventKey||c.eventKey!==v.eventKey||c.panelEventKey!==alias.panelEventKey||
    c.choice!==v.choice||c.date!==v.date||c.journalPage!==v.journalPage||c.yeas!==v.yeas||c.nays!==v.nays||
    c.priorMotionSha256!==hash(v.motion)||c.currentMotionSha256!==c.priorMotionSha256||
    c.fields.length!==0||v.voteKind!=='passage'||c.storedVoteKind!==v.voteKind||c.reparsedVoteKind!==v.voteKind)return false;
  return isDeepStrictEqual(r.motionCompatibility,{schemaVersion:'2027-house6-exact-retention-v1',proofBlob:HOUSE6_RETRY_PROOF_BLOB,
   scope:'exact_original_and_named_choice_tally_only',motionParityExceptions:0,questionAndOutcomeReviewRequired:true,
   eventAliases:[{canonicalEventKey:alias.legacyEventKey,publisherPanelEventKey:alias.panelEventKey}]});
 }
 const pin3=house3RetryProof.sources.find(p=>p.sourceUrl===d.url);
 if(pin3||r.runId===HOUSE3_RETRY_RUN){
  if(!house3ProofValid||!pin3||HOUSE3_RECEIPTS[d.url]!==receiptSha||r.runId!==HOUSE3_RETRY_RUN||
    r.storedMotionParityOnly!==false||r.exactByteMatch!==true||pin3.bodySha256!==d.oldBodySha||
    pin3.bodySha256!==r.bodySha256||pin3.bodyBytes!==r.bodyBytes||pin3.priorChoices!==d.votes.length||
    pin3.legacyComparisons.length!==d.votes.length)return false;
  const aliases=d.votes.flatMap(v=>{
    const c=pin3.legacyComparisons.find(c=>c.eventKey===v.eventKey);
    return c&&c.panelEventKey!==v.eventKey?[{canonicalEventKey:v.eventKey,publisherPanelEventKey:c.panelEventKey}]:[];
  });
  if(!d.votes.every(v=>pin3.legacyComparisons.some(c=>c.eventKey===v.eventKey&&
    c.choice===v.choice&&c.date===v.date&&c.journalPage===v.journalPage&&c.yeas===v.yeas&&c.nays===v.nays&&
    c.priorMotionSha256===hash(v.motion))))return false;
  return isDeepStrictEqual(r.motionCompatibility,{schemaVersion:'2027-house3-exact-retention-v1',proofBlob:HOUSE3_RETRY_PROOF_BLOB,
    scope:'exact_original_and_named_choice_tally_only',motionParityExceptions:pin3.legacyComparisons.filter(c=>(c.fields as readonly string[]).includes('motionText')).length,
    questionAndOutcomeReviewRequired:true,eventAliases:aliases});
 }
 if(r.storedMotionParityOnly===true)return r.motionCompatibility===undefined;
 if(r.storedMotionParityOnly!==false||!retryProofValid||r.runId!==HOUSE2_RETRY_RUN||r.exactByteMatch!==true)return false;
 const pin=house2RetryProof.sources.find(p=>p.sourceUrl===d.url);
 if(!pin||pin.bodySha256!==d.oldBodySha||pin.bodySha256!==r.bodySha256||pin.bodyBytes!==r.bodyBytes||pin.priorChoices!==d.votes.length||pin.legacyComparisons.length!==d.votes.length)return false;
 return isDeepStrictEqual(r.motionCompatibility,{schemaVersion:'2027-house2-exact-retention-v1',proofBlob:HOUSE2_RETRY_PROOF_BLOB,scope:'exact_original_and_named_choice_tally_only',motionParityExceptions:pin.legacyComparisons.filter(c=>c.fields.includes('motionText')).length,questionAndOutcomeReviewRequired:true});
}
export function governmentOriginalParams(id:string){
 const h=documents.filter(d=>d.votes.some(v=>(v.lrlId??d.lrlId)===id)).map(d=>d.url);
 const p=pdfs.sources.filter(s=>s.lrlId===id&&pdfProbe.results.some(r=>r.sourceUrl===s.url&&r.state==='publisher_pdf_context_located')).map(s=>s.url);
 return [[...h,...p],[HOUSE_TYPE,SOURCE_TYPE],EVENT_TYPE];
}
export type GovernmentOriginalRow={receipt_sha:string;media_type:string;value:unknown;receipt_hash_ok:boolean;original_ok:boolean;archive_completed:boolean};
export const GOVERNMENT_ORIGINALS_SQL=String.raw`
 WITH receipts AS MATERIALIZED (
  SELECT sha256,media_type,body,convert_from(body,'UTF8')::jsonb AS value
  FROM evidence_content_blobs WHERE media_type=ANY($2::text[]) AND octet_length(body)<=131072
 ), chosen AS (
  SELECT * FROM receipts WHERE value->>'sourceUrl'=ANY($1::text[])
  AND (media_type='application/vnd.votepredict.2027-preseason-house-original-review+json'
   OR value->>'sourceKind'='historical_government_document_pdf')
  ORDER BY sha256 LIMIT 201
 ), events AS MATERIALIZED (
  SELECT sha256,body,convert_from(body,'UTF8')::jsonb AS value
  FROM evidence_content_blobs WHERE media_type=$3 AND octet_length(body)<=131072
 )
 SELECT r.sha256 AS receipt_sha,r.media_type,r.value,encode(sha256(r.body),'hex')=r.sha256 AS receipt_hash_ok,
 EXISTS (SELECT 1 FROM evidence_content_blobs b WHERE b.sha256=r.value->>'bodySha256'
  AND encode(sha256(b.body),'hex')=b.sha256 AND octet_length(b.body)::text=r.value->>'bodyBytes'
  AND (r.media_type<>'application/vnd.votepredict.2027-preseason-source-review+json' OR b.media_type='application/pdf')) AS original_ok,
 EXISTS (SELECT 1 FROM events e WHERE e.value->>'runId'=r.value->>'runId'
  AND e.value->>'state' IN ('completed','partial_failure')
  AND e.value->>'schemaVersion'='2027-preseason-archive-event-v1'
  AND e.value->>'auth'='existing-protected-neon-role-switch'
  AND encode(sha256(e.body),'hex')=e.sha256
  AND e.value->'summary'->>'batch'=e.value->>'batch'
  AND e.value->'summary'->>'servingEvidenceCreated'='0'
  AND CASE WHEN e.value->'summary'->>'rawBodiesRetained' ~ '^[0-9]{1,2}$' THEN (e.value->'summary'->>'rawBodiesRetained')::int BETWEEN 1 AND 29 ELSE false END
  AND ((e.value->>'state'='completed' AND e.value->'summary'->>'failed'='0') OR (e.value->>'state'='partial_failure' AND e.value->'summary'->>'failed' ~ '^[1-9][0-9]?$'))
  AND ((r.media_type='application/vnd.votepredict.2027-preseason-house-original-review+json' AND e.value->>'batch' ~ '^government-house-[1-7]$' AND e.value->'summary'->>'newVotesInserted'='0'
    AND (r.value->>'storedMotionParityOnly'='true' OR (r.value->>'storedMotionParityOnly'='false'
      AND e.value->>'runId'='47992950853:1' AND e.value->>'batch'='government-house-2' AND e.value->>'state'='completed'
      AND e.value->'summary'->>'targets'='29' AND e.value->'summary'->>'attempted'='14'
      AND e.value->'summary'->>'rawBodiesRetained'='14' AND e.value->'summary'->>'previouslyArchived'='15'
      AND e.value->'summary'->>'verifiedExistingChoices'='183') OR
     (r.value->>'storedMotionParityOnly'='false' AND e.value->>'runId'='48877122671:1' AND e.value->>'batch'='government-house-3'
      AND e.sha256='a0d9ee3535ffa6a5b00ee4aec11eb18f0611553059249101620bf7c498008a06'
      AND e.value->>'state'='completed' AND e.value->'summary'->>'targets'='29' AND e.value->'summary'->>'attempted'='3'
      AND e.value->'summary'->>'bytes'='327747' AND e.value->'summary'->>'rawBodiesRetained'='3'
      AND e.value->'summary'->>'previouslyArchived'='26' AND e.value->'summary'->>'verifiedExistingChoices'='9') OR
     (r.value->>'storedMotionParityOnly'='false' AND e.value->>'runId'='48921114691:1' AND e.value->>'batch'='government-house-6'
      AND e.sha256='3e0c99b2ad8646180fdc265e7a9cae7fae4575e5461032427497e967921476b0'
      AND e.value->>'state'='completed' AND e.value->'summary'->>'targets'='29' AND e.value->'summary'->>'attempted'='1'
      AND e.value->'summary'->>'bytes'='99042' AND e.value->'summary'->>'rawBodiesRetained'='1'
      AND e.value->'summary'->>'previouslyArchived'='28' AND e.value->'summary'->>'verifiedExistingChoices'='1')))
    OR (r.media_type='application/vnd.votepredict.2027-preseason-source-review+json' AND e.value->>'batch'='government-document-1'))
  AND EXISTS (SELECT 1 FROM events started WHERE started.value->>'runId'=e.value->>'runId'
    AND started.value->>'day'=e.value->>'day' AND started.value->>'batch'=e.value->>'batch'
    AND started.value->>'state'='started' AND started.value->>'auth'='existing-protected-neon-role-switch'
    AND encode(sha256(started.body),'hex')=started.sha256
    AND (e.value->>'runId'<>'48877122671:1' OR started.sha256='617d080c6beb8dbebbf5ddd6a760663e438b5f3e9c7ff56018db6631da8a4574')
    AND (e.value->>'runId'<>'48921114691:1' OR started.sha256='a1fda913e278a54460b29f87ec013e198822d4adc72fb32e9276b29b26c1c815'))
 ) AS archive_completed
 FROM chosen r ORDER BY r.sha256
`;
export type RecoveredChoice={key:string;bill:string;date:string;choice:'yea'|'nay';district:string;party:string;session:string;page:string;yeas:number;nays:number;sourceUrl:string;bodySha:string;receiptSha:string;exactByteMatch:boolean};
export type RetainedGovernmentDocument={sourceUrl:string;publisher:string;pages:number[];purpose:string;bodySha:string;receiptSha:string};
export function reviewGovernmentOriginals(member:ProjectedMember,rows:GovernmentOriginalRow[]){
 if(house.ownerIssue!==1697||house.rosterSha256!==ROSTER_SHA||house.servingEligible||house.canonicalWriteAllowed||house.modelWeight!==0||
 documents.length!==179||new Set(documents.map(d=>d.url)).size!==179||pdfs.ownerIssue!==1697||pdfs.rosterSha256!==ROSTER_SHA||pdfs.sources.length!==26||rows.length>200)
 throw Error('Pinned government original profile scope');
 const accepted=new Map<string,RecoveredChoice[]>(),local=new Map<string,RetainedGovernmentDocument>(),seen=new Set<string>(),duplicates=new Set<string>();let held=0;
 for(const row of rows){
  const r=obj(row.value);
  if(!r||typeof r.sourceUrl!=='string'||!sha(row.receipt_sha)||!row.receipt_hash_ok||!row.original_ok||!row.archive_completed||!sha(r.bodySha256)||
    typeof r.bodyBytes!=='number'||!Number.isSafeInteger(r.bodyBytes)||r.bodyBytes<1||r.bodyBytes>2097152||typeof r.runId!=='string'||!/^\d{1,20}:1$/.test(r.runId)||
    r.rosterSha256!==ROSTER_SHA||r.rawBodyRetained!==true||r.servingEligible!==false||r.canonicalWriteAllowed!==false||r.modelWeight!==0){held++;continue;}
  const url=r.sourceUrl;
  if(seen.has(url)){accepted.delete(url);local.delete(url);duplicates.add(url);held++;continue;}seen.add(url);
  if(row.media_type===HOUSE_TYPE){
   const d=documents.find(t=>t.url===url);
   if(!d||!d.votes.some(v=>(v.lrlId??d.lrlId)===member.lrlId)||r.schemaVersion!=='2027-preseason-house-original-review-v1'||r.ownerIssue!==1697||
      r.session!==d.session||r.priorBodySha256!==d.oldBodySha||r.priorDocumentReceiptSha256!==(d.receiptSha??null)||r.exactByteMatch!==(r.bodySha256===d.oldBodySha)||
      !reviewedHouseReceiptScope(r,d,row.receipt_sha)||r.exactMotionTextVerified!==false||r.motionReviewRequired!==true||r.availableBeforeObservationProved!==false){held++;continue;}
   const expected=d.votes.map(v=>({lrlId:v.lrlId??d.lrlId,eventKey:v.eventKey,choice:v.choice,occurredOn:v.date,journalPage:v.journalPage,yeas:v.yeas,nays:v.nays,storedMotionSha256:hash(v.motion),historicalDistrict:v.district??d.district,historicalOffice:'Minnesota House',historicalParty:(v.lrlId??d.lrlId)==='15496'?'R':'DFL',priorReviewSha256:v.reviewSha??null}));
   if(!isDeepStrictEqual(r.verifiedChoices,expected)){held++;continue;}
   accepted.set(url,expected.filter(v=>v.lrlId===member.lrlId).map(v=>({key:v.eventKey,bill:v.eventKey.split(':')[1],date:v.occurredOn,choice:v.choice,district:v.historicalDistrict!,party:v.historicalParty,session:d.session,page:v.journalPage,yeas:v.yeas,nays:v.nays,sourceUrl:url,bodySha:r.bodySha256 as string,receiptSha:row.receipt_sha,exactByteMatch:r.exactByteMatch===true})));
  }else if(row.media_type===SOURCE_TYPE){
   const d=pdfs.sources.find(s=>s.url===url&&s.lrlId===member.lrlId&&s.seat===member.seat&&s.name===member.name&&s.electionName===member.electionName);
   const p=pdfProbe.results.find(p=>p.sourceUrl===url&&p.lrlId===member.lrlId&&p.state==='publisher_pdf_context_located');
   if(!d||!p||r.bodySha256!==p.bodySha256||r.bodyBytes!==p.bodyBytes||r.schemaVersion!=='2027-preseason-source-review-v1'||r.session!=='2027-2028'||r.lrlId!==member.lrlId||r.seat!==member.seat||
    r.sourceKind!=='historical_government_document_pdf'||r.publisher!==d.publisher||r.reviewRequired!==true||r.identityNameMentioned!==true||r.claimedPublicationAt!==null){held++;continue;}
   local.set(url,{sourceUrl:url,publisher:d.publisher,pages:d.pages,purpose:d.purpose,bodySha:r.bodySha256,receiptSha:row.receipt_sha});
  }else held++;
 }
 // The Olson review is independent of other members' recovered records.
 // A reviewed question is not an admitted vote: require the pinned named
 // list and the exact retained source/terminal proof above.
 const michigan=member.lrlId==='15701'
   ?reviewPinnedOlsonChoices(olson,local)
   :{choices:[],reviewedCount:0,withheld:0,unavailable:false};
 return {choices:[...accepted.values()].flat().sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),
   michiganChoices:michigan.choices,michiganReviewedCount:michigan.reviewedCount,
   michiganWithheld:michigan.withheld,michiganReviewUnavailable:michigan.unavailable,
   documents:[...local.values()],houseDocuments:accepted.size,held:held+duplicates.size};
}

type OlsonManifest=typeof olson;
type OlsonChoice=OlsonManifest['reviewed'][number];
export function olsonQuestionKind(question:string){
 if(/^(?:Third reading and passage|Passage)/i.test(question))return 'Passage';
 if(/^(?:Concur\b|Concurrence\b)/i.test(question))return 'Concurrence';
 if(/^Adopt conference report/i.test(question))return 'Conference report';
 if(/^Shall the judgment of the Chair/i.test(question))return 'Procedural question';
 return 'Reviewed question';
}

/** Only the frozen nine-journal choice inventory is eligible here. The
 * semantic review may grow within that inventory without a loader rewrite.
 * No new sources, choices or outcomes are inferred by this display helper. */
export function reviewPinnedOlsonChoices(manifest:OlsonManifest,local:ReadonlyMap<string,RetainedGovernmentDocument>){
 const key=(date:string,roll:number)=>date+':'+roll;
 const pins=olsonPins.journals.flatMap(j=>j.records.map(p=>({p,j,key:key(j.journal.date,p.roll)})));
 const byKey=new Map(pins.map(p=>[p.key,p]));
 const empty={choices:[] as (OlsonChoice & {key:string;receiptSha:string;journalNumber:number;questionKind:string})[],reviewedCount:0,withheld:0,unavailable:true};
 if(olsonPins.schemaVersion!=='2027-olson-pinned-floor-choice-inventory-v1'||olsonPins.ownerIssue!==1697||olsonPins.lrlId!=='15701'||
   olsonPins.journals.length!==9||new Set(olsonPins.journals.map(j=>j.sourceUrl)).size!==9||
   olsonPins.summary.candidates!==216||pins.length!==216||byKey.size!==pins.length||
   olsonPins.servingEligible||olsonPins.canonicalWriteAllowed||olsonPins.modelWeight!==0||
   manifest.schemaVersion!=='2027-olson-reviewed-floor-rolls-v1'||manifest.ownerIssue!==1697||manifest.lrlId!=='15701'||
   manifest.historicalOffice!=='Michigan House'||manifest.historicalParty!=='R'||manifest.historicalDistrict!=='55'||
   manifest.diagnosticHead!=='18fefd41dbc67d5e21f499bd4425bf3e9e77be72'||
   manifest.reviewed.length<1||manifest.reviewed.length>pins.length||
   new Set(manifest.reviewed.map(v=>key(v.date,v.roll))).size!==manifest.reviewed.length||
   manifest.servingEligible||manifest.canonicalWriteAllowed||manifest.modelWeight!==0)return empty;
 const choices=manifest.reviewed.flatMap(v=>{
   const match=byKey.get(key(v.date,v.roll)),d=local.get(v.sourceUrl),probe=pdfProbe.results.find(r=>r.sourceUrl===v.sourceUrl&&r.lrlId==='15701'&&r.state==='publisher_pdf_context_located');
   if(!match||!d||!probe)return [];
   const {p,j}=match;
   if(j.sourceUrl!==v.sourceUrl||j.bodySha256!==v.bodySha256||j.bodyBytes!==v.bodyBytes||
      d.bodySha!==v.bodySha256||probe.bodySha256!==v.bodySha256||probe.bodyBytes!==v.bodyBytes||
      (v.journalNumber!=null&&v.journalNumber!==j.journal.number)||
      p.choice!==v.choice||p.yeas!==v.yeas||p.nays!==v.nays||p.firstPdfPage!==v.firstPdfPage||p.lastPdfPage!==v.lastPdfPage||
      p.firstPrintedPage!==v.firstPrintedPage||p.lastPrintedPage!==v.lastPrintedPage||
      p.questionContextSha256!==v.questionContextSha256||!sha(v.questionContextSha256)||
      (p.billHint!==null&&p.billHint!==v.bill)||!/^([HS]B)\d+$/.test(v.bill)||
      !v.question.trim()||!v.topic.trim()||!v.outcome.trim())return [];
   return [{...v,key:'mi-house:'+key(v.date,v.roll),receiptSha:d.receiptSha,journalNumber:j.journal.number,questionKind:olsonQuestionKind(v.question)}];
 }).sort((a,b)=>b.date.localeCompare(a.date)||b.roll-a.roll);
 return {choices,reviewedCount:manifest.reviewed.length,withheld:manifest.reviewed.length-choices.length,unavailable:false};
}

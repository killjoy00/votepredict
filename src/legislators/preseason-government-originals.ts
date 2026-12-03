import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import house from '../../docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json';
import pdfs from '../../docs/evaluation/source-proof/2027-incoming-government-pdf-leads-20261202.json';
import pdfProbe from '../../docs/evaluation/source-proof/2027-incoming-government-pdf-probe-20261202.json';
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
  AND CASE WHEN e.value->'summary'->>'rawBodiesRetained' ~ '^[0-9]{1,2}='application/vnd.votepredict.2027-preseason-house-original-review+json' AND e.value->>'batch' ~ '^government-house-[1-7]
    OR (r.media_type='application/vnd.votepredict.2027-preseason-source-review+json' AND e.value->>'batch'='government-document-1'))
  AND EXISTS (SELECT 1 FROM events started WHERE started.value->>'runId'=e.value->>'runId'
    AND started.value->>'day'=e.value->>'day' AND started.value->>'batch'=e.value->>'batch'
    AND started.value->>'state'='started' AND started.value->>'auth'='existing-protected-neon-role-switch'
    AND encode(sha256(started.body),'hex')=started.sha256)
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
      r.storedMotionParityOnly!==true||r.exactMotionTextVerified!==false||r.motionReviewRequired!==true||r.availableBeforeObservationProved!==false){held++;continue;}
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
 return {choices:[...accepted.values()].flat().sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),documents:[...local.values()],houseDocuments:accepted.size,held:held+duplicates.size};
}
 THEN (e.value->'summary'->>'rawBodiesRetained')::int BETWEEN 1 AND 29 ELSE false END
  AND ((e.value->>'state'='completed' AND e.value->'summary'->>'failed'='0') OR (e.value->>'state'='partial_failure' AND e.value->'summary'->>'failed' ~ '^[1-9][0-9]?='application/vnd.votepredict.2027-preseason-house-original-review+json' AND e.value->>'batch' ~ '^government-house-[1-7]$')
    OR (r.media_type='application/vnd.votepredict.2027-preseason-source-review+json' AND e.value->>'batch'='government-document-1'))
  AND EXISTS (SELECT 1 FROM events started WHERE started.value->>'runId'=e.value->>'runId'
    AND started.value->>'day'=e.value->>'day' AND started.value->>'batch'=e.value->>'batch'
    AND started.value->>'state'='started' AND started.value->>'auth'='existing-protected-neon-role-switch'
    AND encode(sha256(started.body),'hex')=started.sha256)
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
      r.storedMotionParityOnly!==true||r.exactMotionTextVerified!==false||r.motionReviewRequired!==true||r.availableBeforeObservationProved!==false){held++;continue;}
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
 return {choices:[...accepted.values()].flat().sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),documents:[...local.values()],houseDocuments:accepted.size,held:held+duplicates.size};
}
))
  AND ((r.media_type='application/vnd.votepredict.2027-preseason-house-original-review+json' AND e.value->>'batch' ~ '^government-house-[1-7]$')
    OR (r.media_type='application/vnd.votepredict.2027-preseason-source-review+json' AND e.value->>'batch'='government-document-1'))
  AND EXISTS (SELECT 1 FROM events started WHERE started.value->>'runId'=e.value->>'runId'
    AND started.value->>'day'=e.value->>'day' AND started.value->>'batch'=e.value->>'batch'
    AND started.value->>'state'='started' AND started.value->>'auth'='existing-protected-neon-role-switch'
    AND encode(sha256(started.body),'hex')=started.sha256)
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
      r.storedMotionParityOnly!==true||r.exactMotionTextVerified!==false||r.motionReviewRequired!==true||r.availableBeforeObservationProved!==false){held++;continue;}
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
 return {choices:[...accepted.values()].flat().sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),documents:[...local.values()],houseDocuments:accepted.size,held:held+duplicates.size};
}
 AND e.value->'summary'->>'newVotesInserted'='0')
    OR (r.media_type='application/vnd.votepredict.2027-preseason-source-review+json' AND e.value->>'batch'='government-document-1'))
  AND EXISTS (SELECT 1 FROM events started WHERE started.value->>'runId'=e.value->>'runId'
    AND started.value->>'day'=e.value->>'day' AND started.value->>'batch'=e.value->>'batch'
    AND started.value->>'state'='started' AND started.value->>'auth'='existing-protected-neon-role-switch'
    AND encode(sha256(started.body),'hex')=started.sha256)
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
      r.storedMotionParityOnly!==true||r.exactMotionTextVerified!==false||r.motionReviewRequired!==true||r.availableBeforeObservationProved!==false){held++;continue;}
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
 return {choices:[...accepted.values()].flat().sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),documents:[...local.values()],houseDocuments:accepted.size,held:held+duplicates.size};
}
 THEN (e.value->'summary'->>'rawBodiesRetained')::int BETWEEN 1 AND 29 ELSE false END
  AND ((e.value->>'state'='completed' AND e.value->'summary'->>'failed'='0') OR (e.value->>'state'='partial_failure' AND e.value->'summary'->>'failed' ~ '^[1-9][0-9]?='application/vnd.votepredict.2027-preseason-house-original-review+json' AND e.value->>'batch' ~ '^government-house-[1-7]$')
    OR (r.media_type='application/vnd.votepredict.2027-preseason-source-review+json' AND e.value->>'batch'='government-document-1'))
  AND EXISTS (SELECT 1 FROM events started WHERE started.value->>'runId'=e.value->>'runId'
    AND started.value->>'day'=e.value->>'day' AND started.value->>'batch'=e.value->>'batch'
    AND started.value->>'state'='started' AND started.value->>'auth'='existing-protected-neon-role-switch'
    AND encode(sha256(started.body),'hex')=started.sha256)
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
      r.storedMotionParityOnly!==true||r.exactMotionTextVerified!==false||r.motionReviewRequired!==true||r.availableBeforeObservationProved!==false){held++;continue;}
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
 return {choices:[...accepted.values()].flat().sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),documents:[...local.values()],houseDocuments:accepted.size,held:held+duplicates.size};
}
))
  AND ((r.media_type='application/vnd.votepredict.2027-preseason-house-original-review+json' AND e.value->>'batch' ~ '^government-house-[1-7]$')
    OR (r.media_type='application/vnd.votepredict.2027-preseason-source-review+json' AND e.value->>'batch'='government-document-1'))
  AND EXISTS (SELECT 1 FROM events started WHERE started.value->>'runId'=e.value->>'runId'
    AND started.value->>'day'=e.value->>'day' AND started.value->>'batch'=e.value->>'batch'
    AND started.value->>'state'='started' AND started.value->>'auth'='existing-protected-neon-role-switch'
    AND encode(sha256(started.body),'hex')=started.sha256)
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
      r.storedMotionParityOnly!==true||r.exactMotionTextVerified!==false||r.motionReviewRequired!==true||r.availableBeforeObservationProved!==false){held++;continue;}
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
 return {choices:[...accepted.values()].flat().sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key)),documents:[...local.values()],houseDocuments:accepted.size,held:held+duplicates.size};
}

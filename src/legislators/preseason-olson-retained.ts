import {createHash} from 'node:crypto';
import {ROSTER_SHA,type ProjectedMember} from './preseason-preview';
import {GOVERNMENT_ORIGINALS_SQL,type GovernmentOriginalRow,type RetainedGovernmentDocument} from './preseason-government-originals';
import {reviewExpandedOlsonHandoff,type VerifiedOlsonOriginal} from './preseason-olson-expanded';
import {reviewOlsonStateOriginals,matchesOlsonStateDecisions,type OlsonStateOriginalRow} from './preseason-olson-state-retained';
import {reviewOlsonGamblingOriginals,matchesOlsonGamblingDecisions,type OlsonGamblingOriginalRow} from './preseason-olson-gambling-retained';
import mapping from '../../docs/evaluation/source-proof/2027-olson-retained-profile-display-20261212.json';
import part0 from '../../docs/evaluation/source-proof/2027-olson-profile-integration-index-20261206.json';
import part1 from '../../docs/evaluation/source-proof/2027-olson-profile-floor-0-20261206.json';
import part2 from '../../docs/evaluation/source-proof/2027-olson-profile-floor-1-20261206.json';
import part3 from '../../docs/evaluation/source-proof/2027-olson-profile-floor-2-20261206.json';
import part4 from '../../docs/evaluation/source-proof/2027-olson-profile-floor-3-20261206.json';
import part5 from '../../docs/evaluation/source-proof/2027-olson-profile-committee-20261206.json';
import part6 from '../../docs/evaluation/source-proof/2027-olson-profile-nonchoices-20261206.json';

// #1698 7646223712 / #1697 7643616665: display preparation for nine already
// retained originals only. No approval from requests or originalRetained flags.
// This server-owned literal digest binds the reviewed ordered seven-part input.
const APPROVED_DIGEST='f37836ba077ac7d09fcf309ee4fc431e9a3e5c3eec7131424af470d16d69b4cb';
const handoff={index:part0,floor:[part1,part2,part3,part4],committee:part5,nonchoices:part6};
const SOURCE_TYPE='application/vnd.votepredict.2027-preseason-source-review+json';
const RUN='47663053740:1',DAY='2026-12-06',BATCH='government-document-1';
const START='890ed4ed48b28000d66e1c44dfc4272a9932c5d43f0eca1cd465f332b22a4ec5';
const END='cc52353c3b0d4cb77396d0c1a4bb6504c7d5537294af5fd735a70455cdcb0e75';
export type OlsonOriginalRow=GovernmentOriginalRow&{olson_exact_ledger?:boolean};

// Reuse the bounded original reader and its exact body/receipt checks in the
// same statement snapshot. Add only the independently reconciled ledger pair;
// never expand the existing URL list, LIMIT 201, or original storage access.
export const OLSON_RETAINED_ORIGINALS_SQL=String.raw`
 WITH selected AS MATERIALIZED (${GOVERNMENT_ORIGINALS_SQL}), exact_events AS MATERIALIZED (
  SELECT sha256,convert_from(body,'UTF8')::jsonb AS value
  FROM evidence_content_blobs WHERE sha256 IN ('${START}','${END}') AND media_type=$3
    AND octet_length(body) BETWEEN 1 AND 131072 AND encode(sha256(body),'hex')=sha256
 )
 SELECT s.*, (s.media_type='${SOURCE_TYPE}' AND s.value->>'runId'='${RUN}' AND EXISTS (
  SELECT 1 FROM exact_events a JOIN exact_events b ON a.value->>'runId'=b.value->>'runId'
   WHERE a.sha256='${START}' AND b.sha256='${END}' AND a.value->>'state'='started' AND b.value->>'state'='completed'
   AND a.value->>'runId'='${RUN}' AND b.value->>'runId'='${RUN}' AND a.value->>'day'='${DAY}' AND b.value->>'day'='${DAY}'
   AND a.value->>'batch'='${BATCH}' AND b.value->>'batch'='${BATCH}'
   AND a.value->>'schemaVersion'='2027-preseason-archive-event-v1' AND b.value->>'schemaVersion'='2027-preseason-archive-event-v1'
   AND a.value->>'auth'='existing-protected-neon-role-switch' AND b.value->>'auth'='existing-protected-neon-role-switch'
   AND b.value->'summary'->>'batch'='${BATCH}' AND b.value->'summary'->>'targets'='18'
   AND b.value->'summary'->>'attempted'='18' AND b.value->'summary'->>'bytes'='4233680'
   AND b.value->'summary'->>'rawBodiesRetained'='18' AND b.value->'summary'->>'membersObserved'='6'
   AND b.value->'summary'->>'previouslyArchived'='0' AND b.value->'summary'->>'failed'='0'
   AND b.value->'summary'->>'servingEvidenceCreated'='0'
 )) AS olson_exact_ledger FROM selected s ORDER BY s.receipt_sha
`;
const obj=(v:unknown)=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:undefined;
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const mappingRaw=JSON.stringify(mapping,null,2)+'\n';
const mappingValid=createHash('sha1').update('blob '+Buffer.byteLength(mappingRaw)+'\0').update(mappingRaw).digest('hex')==='4e664298e93d82c50c13c7a433a5845713f684ec';
const boundedMapping=()=>mappingValid&&mapping.schemaVersion==='2027-olson-retained-profile-display-v1'&&mapping.ownerIssue===1685&&
 mapping.lrlId==='15701'&&mapping.handoffDigest===APPROVED_DIGEST&&mapping.independentMappingComment===7646223712&&
 mapping.canonicalWriteAllowed===false&&mapping.servingEligible===false&&mapping.modelWeight===0&&
 mapping.ledger.runId===RUN&&mapping.ledger.day===DAY&&mapping.ledger.batch===BATCH&&mapping.ledger.startSha===START&&mapping.ledger.terminalSha===END&&
 mapping.pins.length===9&&new Set(mapping.pins.map(p=>p.sourceUrl)).size===9&&new Set(mapping.pins.map(p=>p.receiptSha)).size===9&&
 mapping.pins.every(p=>sha(p.receiptSha)&&sha(p.bodySha256)&&Number.isSafeInteger(p.bodyBytes)&&p.bodyBytes>=300&&p.bodyBytes<=2097152)&&
 mapping.pins.reduce((n,p)=>n+p.floor,0)===216&&mapping.pins.reduce((n,p)=>n+p.committee,0)===33;

// Owner-only dossier and projected gambling workspace share this exact reader with database rows and the existing
// accepted documents. The archive pin is not a substitute for runtime proof.
export function reviewRetainedOlsonProfile(member:ProjectedMember,rows:readonly OlsonOriginalRow[],documents:readonly RetainedGovernmentDocument[],stateRows:readonly OlsonStateOriginalRow[]=[],gamblingRows:readonly OlsonGamblingOriginalRow[]=[]){
 if(member.lrlId!=='15701'||!boundedMapping()||rows.length>200)return;
 const counts=new Map<string,number>(),receiptCounts=new Map<string,number>();
 for(const row of rows){
  const v=obj(row.value);
  if(typeof v?.sourceUrl==='string')counts.set(v.sourceUrl,(counts.get(v.sourceUrl)??0)+1);
  if(sha(row.receipt_sha))receiptCounts.set(row.receipt_sha,(receiptCounts.get(row.receipt_sha)??0)+1);
 }
 const proofs:VerifiedOlsonOriginal[]=[];
 for(const pin of mapping.pins){
  if(counts.get(pin.sourceUrl)!==1||receiptCounts.get(pin.receiptSha)!==1)continue;
  const row=rows.find(r=>obj(r.value)?.sourceUrl===pin.sourceUrl);
  const v=obj(row?.value);
  const d=documents.filter(d=>d.sourceUrl===pin.sourceUrl);
  if(!row||!v||d.length!==1||d[0].receiptSha!==pin.receiptSha||d[0].bodySha!==pin.bodySha256||
   row.receipt_sha!==pin.receiptSha||row.media_type!==SOURCE_TYPE||row.receipt_hash_ok!==true||
   row.original_ok!==true||row.archive_completed!==true||row.olson_exact_ledger!==true||
   v.lrlId!==member.lrlId||v.seat!==member.seat||v.rosterSha256!==ROSTER_SHA||v.runId!==RUN||
   v.bodySha256!==pin.bodySha256||v.bodyBytes!==pin.bodyBytes||v.claimedPublicationAt!==null||
   v.sourceKind!=='historical_government_document_pdf'||v.schemaVersion!=='2027-preseason-source-review-v1'||
   v.rawBodyRetained!==true||v.reviewRequired!==true||v.identityNameMentioned!==true||
   v.servingEligible!==false||v.canonicalWriteAllowed!==false||v.modelWeight!==0)continue;
  proofs.push({lrlId:member.lrlId,sourceUrl:pin.sourceUrl,bodySha256:pin.bodySha256,bodyBytes:pin.bodyBytes,
   receiptSha:pin.receiptSha,originalHashVerified:true,receiptHashVerified:true,archiveCompleted:true});
 }
 const stateProofs=reviewOlsonStateOriginals(member,stateRows);
 if(stateProofs.some(p=>mapping.pins.some(q=>q.sourceUrl===p.sourceUrl||q.receiptSha===p.receiptSha)))return;
 proofs.push(...stateProofs);
 const gamblingProofs=reviewOlsonGamblingOriginals(member,gamblingRows);
 if(gamblingProofs.some(p=>mapping.pins.some(q=>q.sourceUrl===p.sourceUrl||q.receiptSha===p.receiptSha)||proofs.some(q=>q.sourceUrl===p.sourceUrl||q.receiptSha===p.receiptSha)))return;
 proofs.push(...gamblingProofs);
 const result=reviewExpandedOlsonHandoff(handoff,APPROVED_DIGEST,proofs);
 if(result.state==='ready'){
  const ready=new Set(proofs.map(p=>p.sourceUrl));
  if(result.floorReviewed!==1504||result.committeeReviewed!==252||result.nonchoiceMarkers!==28||
   result.decisions.some(d=>!ready.has(d.sourceUrl))||
   !matchesOlsonStateDecisions(result.decisions,stateProofs)||!matchesOlsonGamblingDecisions(result.decisions,gamblingProofs)||
   result.decisions.length!==mapping.pins.filter(p=>ready.has(p.sourceUrl)).reduce((n,p)=>n+p.floor+p.committee,0)+(stateProofs.length===14?474:0)+(gamblingProofs.length===3?33:0))
   return; // fail closed on a changed denominator
 }
 return result;
}

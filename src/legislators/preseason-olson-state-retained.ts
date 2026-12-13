import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {ProjectedMember} from './preseason-preview';
import type {VerifiedOlsonOriginal} from './preseason-olson-expanded';
import type {OlsonDecision} from './preseason-olson-decisions';
import mapping from '../../docs/evaluation/source-proof/2027-olson-state-original-1-review-20261212.json';

// Proposed, separately reviewed state-original-1 reader; no archive activation.
// The immutable mapping remains offline-only. Runtime proof requires exact database rows.
const STATE='application/vnd.votepredict.2027-preseason-state-original-review+json';
const PRIOR='application/vnd.votepredict.2027-preseason-source-review+json';
const EVENT='application/vnd.votepredict.2027-preseason-archive-event+json';
const RUN='49050494583:1', DAY='2026-12-12', BATCH='state-original-1';
const START='70c30eeaf0de42ef0173f3eb3d8a56cab5c1131576f35fbc296adb0368bfd6fc';
const END='7220c0b665511c9f11ab92e9c170cb201d3e3c5cd1a293b11e90b02600c7dfbb';
const ROSTER='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const raw=JSON.stringify(mapping,null,2)+'\n', pins=mapping.additionalPins;
const keys=pins.flatMap(p=>[...p.floor,...p.committee]);
const valid=createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex')==='6cdfc9036fbc146fad01f5c99b26be4038c19b36'&&
 mapping.schemaVersion==='2027-olson-state-original-1-review-v1'&&mapping.ownerIssue===1697&&mapping.lrlId==='15701'&&
 mapping.runId===RUN&&mapping.asOfChicago===DAY&&mapping.batch===BATCH&&mapping.startSha===START&&mapping.terminalSha===END&&
 mapping.activationAllowed===false&&mapping.displayApproved===false&&mapping.offlineReviewOnly===true&&
 mapping.canonicalWriteAllowed===false&&mapping.servingEligible===false&&mapping.modelWeight===0&&
 pins.length===14&&new Set(pins.map(p=>p.receipt)).size===14&&new Set(pins.map(p=>p.target.sourceUrl)).size===14&&
 new Set(pins.map(p=>p.bodySha256)).size===14&&keys.length===474&&new Set(keys).size===474&&
 pins.every(p=>sha(p.receipt)&&sha(p.bodySha256)&&Number.isSafeInteger(p.bodyBytes)&&p.bodyBytes>=300&&p.bodyBytes<=2097152&&
 p.target.kind==='mi'&&p.sourceRunId==='47573315938'&&p.candidates===p.floor.length&&p.held===0&&p.nonchoice.length===0)&&
 pins.reduce((n,p)=>n+p.bodyBytes,0)===2297542&&pins.reduce((n,p)=>n+p.floor.length,0)===463&&
 pins.reduce((n,p)=>n+p.committee.length,0)===11&&mapping.combinedNamed===723&&mapping.remaining===1033;

export const olsonStateOriginalParams=()=>[JSON.stringify(pins.map(p=>({receipt_sha:p.receipt,body_sha:p.bodySha256,body_bytes:p.bodyBytes,source_url:p.target.sourceUrl}))),[STATE,PRIOR],EVENT,[START,END]];
export const OLSON_STATE_ORIGINALS_SQL=String.raw`
 WITH pins AS MATERIALIZED (
  SELECT * FROM jsonb_to_recordset($1::jsonb) AS p(receipt_sha text,body_sha text,body_bytes integer,source_url text)
 ), receipts AS MATERIALIZED (
  SELECT sha256,media_type,body,convert_from(body,'UTF8')::jsonb AS value FROM evidence_content_blobs
   WHERE media_type=ANY($2::text[]) AND octet_length(body) BETWEEN 1 AND 131072
 ), ledger AS MATERIALIZED (
  SELECT count(*)=2 AS exact_ledger FROM evidence_content_blobs
   WHERE sha256=ANY($4::text[]) AND media_type=$3 AND octet_length(body) BETWEEN 1 AND 131072
    AND encode(sha256(body),'hex')=sha256
 )
 SELECT r.sha256 AS receipt_sha,r.media_type,r.value,
   coalesce(encode(sha256(r.body),'hex')=p.receipt_sha,false) AS receipt_hash_ok,
   coalesce(b.media_type='application/pdf' AND octet_length(b.body)=p.body_bytes
    AND encode(sha256(b.body),'hex')=p.body_sha AND substring(b.body from 1 for 5)=convert_to('%PDF-','UTF8'),false) AS original_ok,
   (SELECT exact_ledger FROM ledger) AS exact_ledger,
   (SELECT count(*)::int FROM receipts s WHERE s.value->>'sourceUrl'=p.source_url) AS source_count
 FROM pins p LEFT JOIN receipts r ON r.sha256=p.receipt_sha
 LEFT JOIN evidence_content_blobs b ON b.sha256=p.body_sha
 ORDER BY p.receipt_sha
`;
export type OlsonStateOriginalRow={receipt_sha:unknown;media_type:unknown;value:unknown;receipt_hash_ok:boolean;original_ok:boolean;exact_ledger:boolean;source_count:number};
export function isOlsonStateReceipt(member:ProjectedMember,receiptSha:string){
 return valid&&member.lrlId==='15701'&&pins.some(p=>p.receipt===receiptSha);
}
export function reviewOlsonStateOriginals(member:ProjectedMember,rows:readonly OlsonStateOriginalRow[]):VerifiedOlsonOriginal[]{
 if(!valid||member.lrlId!=='15701'||rows.length!==14||new Set(rows.map(r=>r.receipt_sha)).size!==14)return [];
 const proofs:VerifiedOlsonOriginal[]=[];
 for(const pin of pins){
  const row=rows.find(r=>r.receipt_sha===pin.receipt);
  if(!row||row.media_type!==STATE||row.receipt_hash_ok!==true||row.original_ok!==true||row.exact_ledger!==true||row.source_count!==1||
   !row.value||typeof row.value!=='object'||Array.isArray(row.value))return [];
  const v=row.value as Record<string,unknown>,observedAt=v.observedAt;
  if(typeof observedAt!=='string'||!Number.isFinite(Date.parse(observedAt))||
   new Date(observedAt).toISOString()!==observedAt||observedAt<'2026-12-12T06:00:00.000Z'||observedAt>='2026-12-13T06:00:00.000Z')return [];
  if(!isDeepStrictEqual(v,{
   schemaVersion:'2027-state-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER,
   sourceUrl:pin.target.sourceUrl,sourceKind:'michigan_house_journal_pdf',target:pin.target,batch:BATCH,runId:RUN,
   observedAt,bodySha256:pin.bodySha256,bodyBytes:pin.bodyBytes,discoveryRunId:'47573315938',
   locatedNamedChoiceCandidates:pin.floor.length,unresolvedChoicesOrRolls:0,rawBodyRetained:true,reviewRequired:true,
   servingEligible:false,canonicalWriteAllowed:false,modelWeight:0
  }))return [];
  proofs.push({lrlId:'15701',sourceUrl:pin.target.sourceUrl,bodySha256:pin.bodySha256,bodyBytes:pin.bodyBytes,
   receiptSha:pin.receipt,originalHashVerified:true,receiptHashVerified:true,archiveCompleted:true});
 }
 return proofs;
}
export function matchesOlsonStateDecisions(decisions:readonly OlsonDecision[],proofs:readonly VerifiedOlsonOriginal[]){
 const selected=decisions.filter(d=>pins.some(p=>p.target.sourceUrl===d.sourceUrl));
 if(proofs.length===0)return selected.length===0;
 if(proofs.length!==14||selected.length!==474||new Set(selected.map(d=>d.key)).size!==474)return false;
 return pins.every(p=>{
  const ds=selected.filter(d=>d.sourceUrl===p.target.sourceUrl);
  return ds.length===p.floor.length+p.committee.length&&
   ds.every(d=>d.receiptSha===p.receipt&&d.bodySha256===p.bodySha256&&
    (d.kind==='floor'?p.floor.includes(d.key):p.committee.includes(d.key)));
 });
}

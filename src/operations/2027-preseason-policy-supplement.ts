import {financeRoster,FINANCE_ROSTER_SHA} from '../evidence/2027-current-cfb-finance.js';
import {digest,POLICY_PRIOR_TYPE} from './2027-preseason-exact-policy-review.js';
export const SUPPLEMENT_TYPE='application/vnd.votepredict.2027-preseason-archived-policy-review+json';
export const PRIOR_TYPES=[POLICY_PRIOR_TYPE,SUPPLEMENT_TYPE,'application/vnd.votepredict.2027-preseason-housing-questionnaire-review+json'];
export const SUPPLEMENT_MARKER='VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT_A_20261128';
export const SUPPLEMENT_MARKER_C='VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT_C_20261129';
export const SUPPLEMENT_BATCH_C='2026-11-29-pilot-3-new-policy-supplement-c';
const isSha=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const text=(s:unknown,max:number)=>typeof s==='string'&&s.length>0&&s.length<=max&&!/[\u0000-\u001f]/.test(s);
const key=(s:unknown)=>typeof s==='string'&&/^[a-z][a-z0-9_]{0,149}$/.test(s);
const flags=(j:any)=>j.session==='2027-2028'&&j.rosterSha256===FINANCE_ROSTER_SHA&&j.servingEligible===false&&j.canonicalWriteAllowed===false&&j.modelWeight===0&&j.reviewRequired===true;
export function supplementManifest(raw:string,rosterRaw:string,pilot:Parameters<typeof financeRoster>[1]){
 const m=JSON.parse(raw),roster=financeRoster(rosterRaw,pilot),isC=m.batch===SUPPLEMENT_BATCH_C;
 if(m.schemaVersion!=='2027-preseason-policy-supplement-manifest-v1'||m.session!=='2027-2028'||m.rosterSha256!==FINANCE_ROSTER_SHA||
   (isC?(m.sourceRunId!=='46266927525:1'||m.reviewedOn!=='2026-11-29'):(!['2026-11-28-pilot-2-new-policy-supplement-a','2026-11-28-pilot-2-new-policy-supplement-b'].includes(m.batch)||m.sourceRunId!=='46153502912:1'||m.reviewedOn!=='2026-11-28'))||
   !Array.isArray(m.records)||m.records.length<1||m.records.length>29)throw Error('supplement_scope');
 const members=new Set(),receipts=new Set();let observations=0,bytes=0;
 for(const r of m.records){
   const person=roster.find(x=>x.lrlId===r.lrlId&&x.seat===r.seat&&x.name===r.memberName&&x.cohort==='incoming');
   const url=new URL(r.sourceUrl);
   if(!person||members.has(r.lrlId)||receipts.has(r.sourceReceiptSha256)||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.port||
     !isSha(r.sourceReceiptSha256)||!isSha(r.sourceBodySha256)||!Number.isSafeInteger(r.sourceBodyBytes)||r.sourceBodyBytes<1||r.sourceBodyBytes>2*1024*1024||
     !Number.isFinite(Date.parse(r.observedAt))||r.observedAt.slice(0,10)>m.reviewedOn||!text(r.reviewNotes,1200)||
     !Array.isArray(r.priorReviewSha256s)||r.priorReviewSha256s.length<1||r.priorReviewSha256s.length>40||r.priorReviewSha256s.some((s:unknown)=>!isSha(s))||
     new Set(r.priorReviewSha256s).size!==r.priorReviewSha256s.length||!Array.isArray(r.statements)||r.statements.length<1||r.statements.length>30)throw Error('supplement_record');
   members.add(r.lrlId);receipts.add(r.sourceReceiptSha256);bytes+=r.sourceBodyBytes;
   const topics=new Set();
   for(const v of r.statements){
     if(!key(v.topic)||!key(v.direction)||!text(v.paraphrase,600)||!text(v.sourceLocator,350)||topics.has(v.topic))throw Error('supplement_statement');
     topics.add(v.topic);observations++;
   }
 }
 if(isC&&(m.records.length!==1||m.records[0].lrlId!=='15677'||observations!==4))throw Error('supplement_c_count');
 if(bytes>32*1024*1024)throw Error('supplement_bytes');
 return {m,observations};
}
export function bindSupplement(m:any,r:any,receiptBody:Buffer,originalBody:Buffer,priorRows:{sha256:string;body:Buffer;media_type:string}[]){
 if(digest(receiptBody)!==r.sourceReceiptSha256||digest(originalBody)!==r.sourceBodySha256||originalBody.length!==r.sourceBodyBytes)throw Error('supplement_original_digest');
 const s=JSON.parse(receiptBody.toString('utf8'));
 if(!flags(s)||s.schemaVersion!=='2027-preseason-source-review-v1'||s.runId!==m.sourceRunId||s.lrlId!==r.lrlId||s.seat!==r.seat||s.sourceUrl!==r.sourceUrl||
    s.sourceKind!=='candidate_campaign_page'||s.rawBodyRetained!==true||s.identityNameMentioned!==true||s.bodySha256!==r.sourceBodySha256||s.bodyBytes!==r.sourceBodyBytes||s.observedAt!==r.observedAt)throw Error('supplement_receipt');
 // Lock the complete previously reviewed observation inventory. A changed inventory
 // requires fresh semantic deduplication, not an automatic overwrite or import.
 if(priorRows.length!==r.priorReviewSha256s.length||JSON.stringify(priorRows.map(x=>x.sha256).sort())!==JSON.stringify([...r.priorReviewSha256s].sort()))throw Error('supplement_prior_inventory');
 const oldTopics=new Set();
 for(const p of priorRows){
   if(!PRIOR_TYPES.includes(p.media_type)||digest(p.body)!==p.sha256)throw Error('supplement_prior_digest');
   const j=JSON.parse(p.body.toString('utf8'));
   if(!flags(j)||j.rosterStatus!=='projected_not_activation_verified'||j.lrlId!==r.lrlId||j.seat!==r.seat||j.memberName!==r.memberName||
     typeof j.sourceUrl!=='string'||j.sourceUrl.replace(/\/+$/,'')===r.sourceUrl.replace(/\/+$/,'')||!Array.isArray(j.statements))throw Error('supplement_prior_binding');
   for(const v of j.statements){if(!key(v.topic))throw Error('supplement_prior_topic');oldTopics.add(v.topic);}
 }
 const statements=r.statements.map((v:any)=>{
   if(oldTopics.has(v.topic))throw Error('supplement_duplicate_topic');
   return {topic:v.topic,direction:v.direction,paraphrase:v.paraphrase,sourceLocator:v.sourceLocator,billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_position',independentEvidenceProved:false};
 });
 return {schemaVersion:'2027-preseason-archived-policy-review-v1',session:m.session,batch:m.batch,rosterSha256:m.rosterSha256,rosterStatus:'projected_not_activation_verified',
  lrlId:r.lrlId,seat:r.seat,memberName:r.memberName,sourceUrl:r.sourceUrl,sourceKind:s.sourceKind,publisher:s.publisher,observedAt:r.observedAt,reviewedOn:m.reviewedOn,
  sourceReceiptSha256:r.sourceReceiptSha256,sourceBodySha256:r.sourceBodySha256,sourceBodyBytes:r.sourceBodyBytes,sourceClaimedDate:null,priorObservationReviewSha256s:r.priorReviewSha256s,
  statements,reviewNotes:r.reviewNotes,reviewOutcome:'candidate_attributed_positions_reviewed',observedThrough:'manual_semantic_review_of_exact_hash_verified_stored_html',
  exactRawBodyMatchingReviewProved:true,rawBodyRetained:true,availableBeforeObservationProved:false,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}

export const SUPPLEMENT_MARKER_B='VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT_B_20261128';
const SUPPLEMENT_FILES={
 [SUPPLEMENT_MARKER]:{filename:'2027-pilot-2-new-policy-supplement-a-20261128.json',batch:'2026-11-28-pilot-2-new-policy-supplement-a'},
 [SUPPLEMENT_MARKER_B]:{filename:'2027-pilot-2-new-policy-supplement-b-20261128.json',batch:'2026-11-28-pilot-2-new-policy-supplement-b'},
 [SUPPLEMENT_MARKER_C]:{filename:'2027-pilot-3-new-policy-supplement-c-20261129.json',batch:SUPPLEMENT_BATCH_C}
} as const;
export function selectedSupplementFile(message:string){
 const markers=message.split(/\r?\n/).filter(x=>x.includes('VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT'));
 if(markers.length!==1||!Object.hasOwn(SUPPLEMENT_FILES,markers[0]))throw Error('supplement_marker');
 return SUPPLEMENT_FILES[markers[0] as keyof typeof SUPPLEMENT_FILES];
}
export function supplementFiles(){return Object.values(SUPPLEMENT_FILES);}
export function validateHomepageDispositions(raw:string,rosterRaw:string,pilot:Parameters<typeof financeRoster>[1]){
 const m=JSON.parse(raw),roster=financeRoster(rosterRaw,pilot),isC=m.sourceRunId==='46266927525:1';
 const expected=isC?{n:20,general:14,sparse:6}:{n:9,general:4,sparse:5};
 if(m.schemaVersion!=='2027-preseason-policy-source-dispositions-v1'||m.session!=='2027-2028'||m.rosterSha256!==FINANCE_ROSTER_SHA||
   (isC?m.reviewedOn!=='2026-11-29':(m.sourceRunId!=='46153502912:1'||m.reviewedOn!=='2026-11-28'))||!Array.isArray(m.records)||m.records.length!==expected.n)throw Error('disposition_manifest');
 const seen=new Set();let general=0,sparse=0;
 for(const r of m.records){
  const p=roster.find(x=>x.lrlId===r.lrlId&&x.seat===r.seat&&x.name===r.memberName&&x.cohort==='incoming'),u=new URL(r.sourceUrl);
  if(!p||seen.has(r.sourceReceiptSha256)||u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port||
    !isSha(r.sourceReceiptSha256)||!isSha(r.sourceBodySha256)||!Number.isSafeInteger(r.sourceBodyBytes)||r.sourceBodyBytes<1||r.sourceBodyBytes>2*1024*1024||
    !Number.isFinite(Date.parse(r.observedAt))||r.observedAt.slice(0,10)>m.reviewedOn||!text(r.reason,1200)||
    !Array.isArray(r.priorReviewSha256s)||r.priorReviewSha256s.length<1||r.priorReviewSha256s.some((s:unknown)=>!isSha(s))||
    r.rawBodyRetained!==true||r.newPolicyObservationCount!==0||r.canonicalWriteAllowed!==false||r.servingEligible!==false||r.modelWeight!==0||r.repositoryCheckpointOnly!==true)throw Error('disposition_record');
  seen.add(r.sourceReceiptSha256);
  if(r.reviewOutcome==='general_or_overlapping_priorities')general++;
  else if(r.reviewOutcome==='no_substantive_policy_text')sparse++;
  else throw Error('disposition_outcome');
 }
 if(general!==expected.general||sparse!==expected.sparse||m.summary?.reviewedSources!==expected.n||m.summary?.newObservations!==0||m.summary?.generalOrOverlapping!==general||m.summary?.noSubstantivePolicyText!==sparse)throw Error('disposition_count');
 return m;
}

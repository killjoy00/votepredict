import {createHash} from 'node:crypto';
import {financeRoster,FINANCE_ROSTER_SHA} from '../evidence/2027-current-cfb-finance.js';
export const POLICY_VALIDATION_TYPE='application/vnd.votepredict.2027-preseason-exact-policy-validation+json';
export const POLICY_PRIOR_TYPE='application/vnd.votepredict.2027-preseason-browser-policy-review+json';
export const POLICY_MARKER='VOTEPREDICT_2027_PRESEASON_EXACT_POLICY_REVIEW_20261128';
export const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const sha=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const safeText=(s:unknown,max:number)=>typeof s==='string'&&s.length>0&&s.length<=max&&!/[\u0000-\u001f]/.test(s);
const flags=(j:any)=>j.session==='2027-2028'&&j.rosterSha256===FINANCE_ROSTER_SHA&&j.servingEligible===false&&j.canonicalWriteAllowed===false&&j.modelWeight===0&&j.reviewRequired===true;
export function policyReviewManifest(raw:string,rosterRaw:string,pilot:Parameters<typeof financeRoster>[1]){
 const m=JSON.parse(raw);
 const roster=financeRoster(rosterRaw,pilot);
 if(m.schemaVersion!=='2027-preseason-policy-review-manifest-v1'||m.session!=='2027-2028'||m.rosterSha256!==FINANCE_ROSTER_SHA||
   !/^2026-\d{2}-\d{2}-[a-z0-9-]{1,90}$/.test(m.batch)||!/^2026-\d{2}-\d{2}$/.test(m.reviewedOn)||!Number.isFinite(Date.parse(m.reviewedOn+'T00:00:00Z'))||
   !/^\d{1,20}:1$/.test(m.sourceRunId)||!safeText(m.reviewNotes,1200)||!Array.isArray(m.records)||m.records.length<1||m.records.length>29)throw Error('policy_manifest_scope');
 const prior=new Set<string>(),receipt=new Set<string>();let observations=0;
 for(const r of m.records){
   const person=roster.find(x=>x.lrlId===r.lrlId&&x.seat===r.seat&&x.name===r.memberName&&x.cohort==='incoming');
   const url=new URL(r.sourceUrl);
   if(!person||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.port||
      !sha(r.sourceReceiptSha256)||!sha(r.sourceBodySha256)||!sha(r.priorReviewSha256)||prior.has(r.priorReviewSha256)||receipt.has(r.sourceReceiptSha256)||
      !Number.isSafeInteger(r.sourceBodyBytes)||r.sourceBodyBytes<1||r.sourceBodyBytes>2*1024*1024||
      !Number.isFinite(Date.parse(r.observedAt))||r.observedAt.slice(0,10)>m.reviewedOn||
      !Array.isArray(r.validations)||r.validations.length<1||r.validations.length>30)throw Error('policy_manifest_record');
   prior.add(r.priorReviewSha256);receipt.add(r.sourceReceiptSha256);
   for(const [i,v] of r.validations.entries()){
     if(v.statementIndex!==i||!safeText(v.topic,150)||!safeText(v.sourceLocator,350)||
        !['supported','supported_with_clarification'].includes(v.status)||
        (v.status==='supported'?v.clarification!==null:!safeText(v.clarification,500)))throw Error('policy_manifest_statement');
     observations++;
   }
 }
 return {m,observations};
}
export function bindPolicyReview(m:any,r:any,receiptBody:Buffer,priorBody:Buffer,originalBody:Buffer){
 if(digest(receiptBody)!==r.sourceReceiptSha256||digest(priorBody)!==r.priorReviewSha256||digest(originalBody)!==r.sourceBodySha256||originalBody.length!==r.sourceBodyBytes)throw Error('policy_original_digest');
 const s=JSON.parse(receiptBody.toString('utf8')),p=JSON.parse(priorBody.toString('utf8'));
 if(!flags(s)||!flags(p)||s.schemaVersion!=='2027-preseason-source-review-v1'||p.schemaVersion!=='2027-preseason-browser-policy-review-v1'||
   s.runId!==m.sourceRunId||s.lrlId!==r.lrlId||p.lrlId!==r.lrlId||s.seat!==r.seat||p.seat!==r.seat||p.memberName!==r.memberName||
   s.sourceUrl!==r.sourceUrl||typeof p.sourceUrl!=='string'||p.sourceUrl.replace(/\/+$/,'')!==r.sourceUrl.replace(/\/+$/,'')||
   s.sourceKind!=='candidate_campaign_page'||p.sourceKind!=='candidate_campaign_page'||s.rawBodyRetained!==true||s.identityNameMentioned!==true||
   p.rosterStatus!=='projected_not_activation_verified'||s.bodySha256!==r.sourceBodySha256||s.bodyBytes!==r.sourceBodyBytes||s.observedAt!==r.observedAt||
   !Array.isArray(p.statements)||p.statements.length!==r.validations.length)throw Error('policy_source_binding');
 const validations=r.validations.map((v:any,i:number)=>{
   const statement=p.statements[i];
   if(statement.topic!==v.topic||statement.billId!==null||statement.voteChoice!==null||statement.representation!=='reviewer_paraphrase_of_candidate_position'||!safeText(statement.direction,120))throw Error('policy_prior_statement');
   return {...v,direction:statement.direction};
 });
 return {schemaVersion:'2027-preseason-exact-policy-validation-v1',session:'2027-2028',batch:m.batch,rosterSha256:m.rosterSha256,
  rosterStatus:'projected_not_activation_verified',lrlId:r.lrlId,seat:r.seat,memberName:r.memberName,sourceUrl:r.sourceUrl,observedAt:r.observedAt,
  reviewedOn:m.reviewedOn,sourceReceiptSha256:r.sourceReceiptSha256,sourceBodySha256:r.sourceBodySha256,sourceBodyBytes:r.sourceBodyBytes,
  priorReviewSha256:r.priorReviewSha256,validations,reviewNotes:m.reviewNotes,observedThrough:'manual_semantic_review_of_visible_candidate_campaign_text_from_exact_hash_verified_stored_html',
  identityAndAttribution:'candidate_campaign_and_projected_seat_binding_verified',exactRawBodyMatchingReviewProved:true,rawBodyRetained:true,
  independentEvidenceProved:false,availableBeforeObservationProved:false,newPolicyObservationCount:0,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}

export const POLICY_MARKER_B='VOTEPREDICT_2027_PRESEASON_EXACT_POLICY_REVIEW_B_20261128';
const REVIEW_FILES={
 [POLICY_MARKER]:'2027-pilot-2-exact-policy-review-a-20261128.json',
 [POLICY_MARKER_B]:'2027-pilot-2-exact-policy-review-b-20261128.json'
} as const;
export function selectedPolicyReviewFile(message:string){
 const markers=message.split(/\r?\n/).filter(x=>x.includes('VOTEPREDICT_2027_PRESEASON_EXACT_POLICY_REVIEW'));
 if(markers.length!==1||!Object.hasOwn(REVIEW_FILES,markers[0]))throw Error('policy_review_marker');
 return REVIEW_FILES[markers[0] as keyof typeof REVIEW_FILES];
}
export function policyReviewFiles(){return Object.values(REVIEW_FILES);}

import {createHash} from 'node:crypto';
import {financeRoster,FINANCE_ROSTER_SHA} from '../evidence/2027-current-cfb-finance.js';
export const POLICY_VALIDATION_TYPE='application/vnd.votepredict.2027-preseason-exact-policy-validation+json';
export const POLICY_PRIOR_TYPE='application/vnd.votepredict.2027-preseason-browser-policy-review+json';
export const POLICY_MARKER='VOTEPREDICT_2027_PRESEASON_EXACT_POLICY_REVIEW_20261128';
export const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const sha=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const safeText=(s:unknown,max:number)=>typeof s==='string'&&s.length>0&&s.length<=max&&!/[\u0000-\u001f]/.test(s);
export const POLICY_MARKER_C='VOTEPREDICT_2027_PRESEASON_EXACT_POLICY_REVIEW_C_20261129';
export const POLICY_BATCH_C='2026-11-29-pilot-3-exact-policy-review-c';
export const POLICY_PILOT3_RUN='46266927525:1';
export const POLICY_PILOT2_RUN='46153502912:1';
const flags=(j:any)=>j.session==='2027-2028'&&j.rosterSha256===FINANCE_ROSTER_SHA&&j.servingEligible===false&&j.canonicalWriteAllowed===false&&j.modelWeight===0&&j.reviewRequired===true;
export function policyReviewManifest(raw:string,rosterRaw:string,pilot:Parameters<typeof financeRoster>[1]){
 const m=JSON.parse(raw);
 const roster=financeRoster(rosterRaw,pilot);
 if(m.schemaVersion!=='2027-preseason-policy-review-manifest-v1'||m.session!=='2027-2028'||m.rosterSha256!==FINANCE_ROSTER_SHA||
   !/^2026-\d{2}-\d{2}-[a-z0-9-]{1,90}$/.test(m.batch)||!/^2026-\d{2}-\d{2}$/.test(m.reviewedOn)||!Number.isFinite(Date.parse(m.reviewedOn+'T00:00:00Z'))||
   !/^\d{1,20}:1$/.test(m.sourceRunId)||!safeText(m.reviewNotes,1200)||!Array.isArray(m.records)||m.records.length<1||m.records.length>29)throw Error('policy_manifest_scope');
 const prior=new Set<string>(),receipt=new Set<string>();let observations=0,paired=0;
 const isC=m.batch===POLICY_BATCH_C;
 if(isC&&(m.sourceRunId!==POLICY_PILOT3_RUN||m.reviewedOn!=='2026-11-29'||m.records.length!==7))throw Error('policy_c_scope');
 for(const r of m.records){
   const person=roster.find(x=>x.lrlId===r.lrlId&&x.seat===r.seat&&x.name===r.memberName&&x.cohort==='incoming');
   const url=new URL(r.sourceUrl);
   if(!person||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.port||
      !sha(r.sourceReceiptSha256)||!sha(r.sourceBodySha256)||!sha(r.priorReviewSha256)||prior.has(r.priorReviewSha256)||receipt.has(r.sourceReceiptSha256)||
      !Number.isSafeInteger(r.sourceBodyBytes)||r.sourceBodyBytes<1||r.sourceBodyBytes>2*1024*1024||
      !Number.isFinite(Date.parse(r.observedAt))||r.observedAt.slice(0,10)>m.reviewedOn||
      !Array.isArray(r.validations)||r.validations.length<1||r.validations.length>30)throw Error('policy_manifest_record');
   if(r.homepageAttribution!==undefined){
     const h=r.homepageAttribution,home=new URL(h.sourceUrl);
     if(!isC||!person||h.sourceRunId!==POLICY_PILOT3_RUN||home.origin!==url.origin||home.pathname!=='/'||home.search||home.hash||home.username||home.password||url.pathname==='/'||
       !sha(h.sourceReceiptSha256)||!sha(h.sourceBodySha256)||h.sourceReceiptSha256===r.sourceReceiptSha256||h.sourceBodySha256===r.sourceBodySha256||receipt.has(h.sourceReceiptSha256)||
       !Number.isSafeInteger(h.sourceBodyBytes)||h.sourceBodyBytes<1||h.sourceBodyBytes>2*1024*1024||
       !Number.isFinite(Date.parse(h.observedAt))||Date.parse(h.observedAt)<Date.parse(r.observedAt)||h.observedAt.slice(0,10)>m.reviewedOn||
       ![person.name,person.electionName].includes(h.identityName)||!safeText(h.seatLabel,80)||!h.seatLabel.endsWith(r.seat.split(':')[1]))throw Error('policy_home_manifest');
     paired++;receipt.add(h.sourceReceiptSha256);
   }
   prior.add(r.priorReviewSha256);receipt.add(r.sourceReceiptSha256);
   for(const [i,v] of r.validations.entries()){
     if(v.statementIndex!==i||!safeText(v.topic,150)||!safeText(v.sourceLocator,350)||
        !['supported','supported_with_clarification'].includes(v.status)||
        (v.status==='supported'?v.clarification!==null:!safeText(v.clarification,500)))throw Error('policy_manifest_statement');
     observations++;
   }
 }
 if(isC&&(paired!==4||observations!==26))throw Error('policy_c_count');
 return {m,observations};
}
function bindPolicyReviewInternal(m:any,r:any,receiptBody:Buffer,priorBody:Buffer,originalBody:Buffer,homeProof?:any){
 if(digest(receiptBody)!==r.sourceReceiptSha256||digest(priorBody)!==r.priorReviewSha256||digest(originalBody)!==r.sourceBodySha256||originalBody.length!==r.sourceBodyBytes)throw Error('policy_original_digest');
 const s=JSON.parse(receiptBody.toString('utf8')),p=JSON.parse(priorBody.toString('utf8'));
 if(!flags(s)||!flags(p)||s.schemaVersion!=='2027-preseason-source-review-v1'||p.schemaVersion!=='2027-preseason-browser-policy-review-v1'||
   s.runId!==(homeProof?POLICY_PILOT2_RUN:m.sourceRunId)||s.lrlId!==r.lrlId||p.lrlId!==r.lrlId||s.seat!==r.seat||p.seat!==r.seat||p.memberName!==r.memberName||
   s.sourceUrl!==r.sourceUrl||typeof p.sourceUrl!=='string'||p.sourceUrl.replace(/\/+$/,'')!==r.sourceUrl.replace(/\/+$/,'')||
   s.sourceKind!=='candidate_campaign_page'||p.sourceKind!=='candidate_campaign_page'||s.rawBodyRetained!==true||s.identityNameMentioned!==(homeProof?false:true)||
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
  identityAndAttribution:homeProof?'candidate_campaign_and_projected_seat_binding_verified_with_separate_exact_homepage':'candidate_campaign_and_projected_seat_binding_verified',...(homeProof?{homepageAttribution:homeProof,originalIdentityNameMentioned:false}:{}),exactRawBodyMatchingReviewProved:true,rawBodyRetained:true,
  independentEvidenceProved:false,availableBeforeObservationProved:false,newPolicyObservationCount:0,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}

export function bindPolicyReview(m:any,r:any,receiptBody:Buffer,priorBody:Buffer,originalBody:Buffer){
 if(r.homepageAttribution!==undefined)throw Error('policy_homeproof_required');
 return bindPolicyReviewInternal(m,r,receiptBody,priorBody,originalBody);
}
function visibleMarkup(body:Buffer){
 return body.toString('utf8').replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|svg|noscript|template|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
}
function normalizedText(s:string){return s.replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim().toLowerCase();}
export function bindHomepageAttributedPolicyReview(m:any,r:any,receiptBody:Buffer,priorBody:Buffer,originalBody:Buffer,homeReceipt:Buffer,homeBody:Buffer){
 const h=r.homepageAttribution;
 if(m.batch!==POLICY_BATCH_C||m.sourceRunId!==POLICY_PILOT3_RUN||!h||h.sourceRunId!==POLICY_PILOT3_RUN||
   digest(homeReceipt)!==h.sourceReceiptSha256||digest(homeBody)!==h.sourceBodySha256||homeBody.length!==h.sourceBodyBytes)throw Error('policy_home_digest');
 const q=JSON.parse(homeReceipt.toString('utf8')),url=new URL(r.sourceUrl),home=new URL(h.sourceUrl);
 if(!flags(q)||q.schemaVersion!=='2027-preseason-source-review-v1'||q.runId!==h.sourceRunId||q.lrlId!==r.lrlId||q.seat!==r.seat||
   q.sourceUrl!==h.sourceUrl||q.sourceKind!=='candidate_campaign_page'||q.rawBodyRetained!==true||q.identityNameMentioned!==true||
   q.bodySha256!==h.sourceBodySha256||q.bodyBytes!==h.sourceBodyBytes||q.observedAt!==h.observedAt||
   home.origin!==url.origin||home.pathname!=='/'||home.search||home.hash||home.username||home.password||url.pathname==='/'||
   Date.parse(h.observedAt)<Date.parse(r.observedAt))throw Error('policy_home_binding');
 const markup=visibleMarkup(homeBody),visible=normalizedText(markup);
 if(!visible.includes(normalizedText(h.identityName))||!visible.includes(normalizedText(h.seatLabel)))throw Error('policy_home_identity_text');
 let linked=false;
 for(const a of markup.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#]+)["'][^>]*>/gi)){
  try{const target=new URL(a[1],home);if(!target.username&&!target.password&&!target.search&&!target.hash&&target.origin===url.origin&&target.pathname.replace(/\/+$/,'')===url.pathname.replace(/\/+$/,'')){linked=true;break;}}catch{}
 }
 if(!linked)throw Error('policy_home_link');
 return bindPolicyReviewInternal(m,r,receiptBody,priorBody,originalBody,{...h,verifiedSameOriginPolicyLink:true,verifiedNamedHomepageAndDistrict:true,identityNameFromFrozenRoster:true});
}

export const POLICY_MARKER_B='VOTEPREDICT_2027_PRESEASON_EXACT_POLICY_REVIEW_B_20261128';
const REVIEW_FILES={
 [POLICY_MARKER]:'2027-pilot-2-exact-policy-review-a-20261128.json',
 [POLICY_MARKER_B]:'2027-pilot-2-exact-policy-review-b-20261128.json',
 [POLICY_MARKER_C]:'2027-pilot-3-exact-policy-review-c-20261129.json'
} as const;
export function selectedPolicyReviewFile(message:string){
 const markers=message.split(/\r?\n/).filter(x=>x.includes('VOTEPREDICT_2027_PRESEASON_EXACT_POLICY_REVIEW'));
 if(markers.length!==1||!Object.hasOwn(REVIEW_FILES,markers[0]))throw Error('policy_review_marker');
 return REVIEW_FILES[markers[0] as keyof typeof REVIEW_FILES];
}
export function policyReviewFiles(){return Object.values(REVIEW_FILES);}

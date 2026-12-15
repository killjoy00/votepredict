import {educationReviewTargets,educationReceipt,educationLedger,verifiedEducationPdf,type BlobRow} from '../legislators/preseason-education-original.js';
import {ROSTER_SHA} from '../legislators/preseason-preview.js';
import {digest,POLICY_PRIOR_TYPE} from './2027-preseason-exact-policy-review.js';
export const EDUCATION_CLOSEOUT_MARKER='VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT_EDUCATION_20261202';
export const EDUCATION_CLOSEOUT_BATCH='2026-12-02-incoming-education-closeout';
export const EDUCATION_CLOSEOUT_FILE='2027-incoming-final-education-review-20261202.json';
const METHOD='manual_visual_review_exact_pdf_page_instructions_and_embedded_glyphs';
const pin={
 '15679':{run:'46446775696:1',page:6,q:10,n:4},
 '15697':{run:'46717276194:1',page:7,q:15,n:2},
} as const;
type Statement={topic:string;direction:string;paraphrase:string;exactQuote:string};
type RecordReview={lrlId:keyof typeof pin;seat:string;memberName:string;sourceUrl:string;sourceRunId:string;sourceReceiptSha256:string;sourceBodySha256:string;sourceBodyBytes:number;observedAt:string;priorReviewSha256:string;pageNumber:number;questionNumber:number;questionAnchor:string;statements:Statement[]};
type Manifest={schemaVersion:string;session:string;batch:string;rosterSha256:string;reviewedOn:string;reviewMethod:string;sourceClaimedDate:null;sourceScreeningYear:number;records:RecordReview[]};
const sha=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const safe=(v:unknown,max:number)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f]/.test(v);
const key=(v:unknown)=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,149}$/.test(v);
const normalized=(v:string)=>v.normalize('NFC').replace(/\u200b/g,'').replace(/\s+/g,' ').trim();
export function educationCloseoutSelected(message:string){
 const markers=message.split(/\r?\n/).filter(x=>x.includes('VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT'));
 return markers.length===1&&markers[0]===EDUCATION_CLOSEOUT_MARKER;
}
export function educationPolicyManifest(raw:string){
 const m=JSON.parse(raw) as Manifest;
 if(m.schemaVersion!=='2027-incoming-final-education-review-v1'||m.session!=='2027-2028'||m.batch!==EDUCATION_CLOSEOUT_BATCH||m.rosterSha256!==ROSTER_SHA||m.reviewedOn!=='2026-12-02'||m.reviewMethod!==METHOD||m.sourceClaimedDate!==null||m.sourceScreeningYear!==2026||!Array.isArray(m.records)||m.records.length!==2||new Set(m.records.map(x=>x.lrlId)).size!==2)throw Error('education_review_scope');
 for(const r of m.records){
  if(!Object.hasOwn(pin,r.lrlId))throw Error('education_review_target');
  const p=pin[r.lrlId],t=educationReviewTargets().find(t=>t.lrlId===r.lrlId);
  if(!t||t.name!==r.memberName||t.seat!==r.seat||t.sourceUrl!==r.sourceUrl||r.sourceRunId!==p.run||r.pageNumber!==p.page||r.questionNumber!==p.q||!safe(r.questionAnchor,200)||!r.questionAnchor.startsWith('Q'+p.q+'. ')||
     !sha(r.sourceReceiptSha256)||!sha(r.sourceBodySha256)||!sha(r.priorReviewSha256)||!Number.isSafeInteger(r.sourceBodyBytes)||r.sourceBodyBytes<300||r.sourceBodyBytes>2*1024*1024||!Number.isFinite(Date.parse(r.observedAt))||r.observedAt.slice(0,10)>m.reviewedOn||
     !Array.isArray(r.statements)||r.statements.length!==p.n||new Set(r.statements.map(s=>s.topic)).size!==p.n)throw Error('education_review_record');
  for(const s of r.statements)if(!key(s.topic)||!key(s.direction)||!safe(s.paraphrase,600)||!safe(s.exactQuote,300)||s.exactQuote.length<15)throw Error('education_review_statement');
 }
 return m;
}
export function verifyReviewedEducationPage(r:RecordReview,pageText:string){
 const text=normalized(pageText);
 const seat=r.seat.split(':')[1];
 if(!text.includes('2026 Minnesota Legislative Screening')||!text.includes(r.memberName)||!text.includes(r.questionAnchor)||!new RegExp('(?:^|\\s)'+seat+'(?:\\s|$)').test(text))throw Error('education_review_page_identity');
 for(const s of r.statements)if(!text.includes(normalized(s.exactQuote)))throw Error('education_review_quote_not_found');
}
export async function bindEducationPolicy(m:Manifest,r:RecordReview,receipts:BlobRow[],originals:BlobRow[],events:BlobRow[],priorRows:BlobRow[]){
 const target=educationReviewTargets().find(t=>t.lrlId===r.lrlId);
 if(!target)throw Error('education_review_target');
 const receipt=educationReceipt(target,receipts);
 if(!receipt||receipt.receiptSha!==r.sourceReceiptSha256||receipt.sourceSha!==r.sourceBodySha256||receipt.bytes!==r.sourceBodyBytes||receipt.runId!==r.sourceRunId||receipt.observedAt!==r.observedAt||!educationLedger(target,receipt,events))throw Error('education_review_receipt');
 const pdf=verifiedEducationPdf(receipt,originals);
 if(!pdf)throw Error('education_review_original');
 if(priorRows.length!==1||priorRows[0].media_type!==POLICY_PRIOR_TYPE||priorRows[0].sha256!==r.priorReviewSha256||digest(priorRows[0].body)!==r.priorReviewSha256)throw Error('education_review_prior_inventory');
 const prior=JSON.parse(priorRows[0].body.toString('utf8'));
 if(prior.schemaVersion!=='2027-preseason-browser-policy-review-v1'||prior.session!==m.session||prior.rosterSha256!==m.rosterSha256||prior.rosterStatus!=='projected_not_activation_verified'||prior.lrlId!==r.lrlId||prior.seat!==r.seat||prior.memberName!==r.memberName||prior.servingEligible!==false||prior.canonicalWriteAllowed!==false||prior.modelWeight!==0||prior.reviewRequired!==true||!Array.isArray(prior.statements)||prior.statements.some((s:{topic:unknown})=>!key(s.topic)||r.statements.some(n=>n.topic===s.topic)))throw Error('education_review_prior_binding');
 // Parse the same SHA-verified original; no refetch or public page export.
 const {CanvasFactory}=await import('pdf-parse/worker');
 const {PDFParse}=await import('pdf-parse');
 const parser=new PDFParse({data:new Uint8Array(pdf),CanvasFactory});
 try{
  const result=await parser.getText();
  if(result.pages.length!==9||typeof result.pages[r.pageNumber-1]?.text!=='string')throw Error('education_review_pdf_pages');
  verifyReviewedEducationPage(r,result.pages[r.pageNumber-1].text);
 }finally{await parser.destroy();}
 return {schemaVersion:'2027-preseason-archived-policy-review-v1',session:m.session,batch:m.batch,rosterSha256:m.rosterSha256,rosterStatus:'projected_not_activation_verified',
  lrlId:r.lrlId,seat:r.seat,memberName:r.memberName,sourceUrl:r.sourceUrl,sourceKind:'published_education_questionnaire_pdf',publisher:'Education Minnesota',observedAt:r.observedAt,reviewedOn:m.reviewedOn,
  sourceReceiptSha256:r.sourceReceiptSha256,sourceBodySha256:r.sourceBodySha256,sourceBodyBytes:r.sourceBodyBytes,sourceRunId:r.sourceRunId,sourceClaimedDate:null,sourceScreeningYear:2026,
  priorObservationReviewSha256s:[r.priorReviewSha256],reviewMethod:METHOD,reviewOutcome:'candidate_attributed_positions_reviewed',observedThrough:'manual_visual_review_and_exact_pdf_text_verification',
  statements:r.statements.map(s=>({...s,pageNumber:r.pageNumber,questionNumber:r.questionNumber,sourceLocator:'Page '+r.pageNumber+', Q'+r.questionNumber+' candidate-written answer',billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_position',independentEvidenceProved:false})),
  exactRawBodyMatchingReviewProved:true,rawBodyRetained:true,availableBeforeObservationProved:false,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}

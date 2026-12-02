import {isDeepStrictEqual} from 'node:util';
import type {PoolClient} from 'pg';
import {previewRoster,isIncoming,ROSTER_SHA} from '../legislators/preseason-preview.js';
import {digest,POLICY_PRIOR_TYPE,POLICY_VALIDATION_TYPE} from './2027-preseason-exact-policy-review.js';
import {PRIOR_TYPES,SUPPLEMENT_TYPE} from './2027-preseason-policy-supplement.js';
import {PRESEASON_RECEIPT_TYPE,PRESEASON_EVENT_TYPE} from './2027-preseason-evidence-archive.js';
import {GAMBLING_POLICY_BATCH,GAMBLING_POLICY_METHOD,GAMBLING_POLICY_REVIEWED_ON,GAMBLING_POLICY_LEDGER,GAMBLING_POLICY_PINS,gamblingPolicyStatement,type GamblingPolicyPin} from '../evidence/2027-gambling-policy-pins.js';
type Blob={sha256:string;media_type:string;body:Buffer};
const scope=(v:any,p:GamblingPolicyPin)=>v.session==='2027-2028'&&v.rosterSha256===ROSTER_SHA&&v.lrlId===p.lrlId&&v.seat===p.seat&&v.servingEligible===false&&v.canonicalWriteAllowed===false&&v.modelWeight===0&&v.reviewRequired===true;
const projected=(v:any,p:GamblingPolicyPin)=>scope(v,p)&&v.rosterStatus==='projected_not_activation_verified'&&v.memberName===p.memberName;
function parse(row:Blob,type:string,sha:string){
 if(row.media_type!==type||row.sha256!==sha||digest(row.body)!==sha)throw Error('gambling_blob_binding');
 return JSON.parse(row.body.toString('utf8'));
}
export function gamblingPolicyPlan(){
 const roster=previewRoster();
 if(GAMBLING_POLICY_PINS.length!==3||new Set(GAMBLING_POLICY_PINS.map(p=>p.lrlId)).size!==3||
  GAMBLING_POLICY_PINS.some(p=>!roster.some(m=>isIncoming(m)&&m.lrlId===p.lrlId&&m.seat===p.seat&&m.name===p.memberName)||!GAMBLING_POLICY_LEDGER[p.sourceRunId]||!p.priorReviewSha256s.includes(p.priorReviewSha256)))throw Error('gambling_scope');
 return GAMBLING_POLICY_PINS;
}
// These three HTML structures were examined in the retained originals. Require
// one unambiguous question/answer block or campaign paragraph, not arbitrary
// co-occurring words, a script payload, another candidate or a nearby answer.
export function verifyGamblingAnswer(p:GamblingPolicyPin,raw:string){
 const html=raw.replace(/<!--[\s\S]*?-->/g,'').replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
 const visible=(s:string)=>s.replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/\s+/g,' ').trim();
 let blocks:string[]=[];
 if(p.lrlId==='15658'){
  blocks=[...html.matchAll(/<div class="mb-9">\s*<p\b[^>]*>\s*I support the expansion of gambling in my state\.\s*<\/p>\s*<div\b[^>]*>\s*<p\b[^>]*>([^<]*)<\/p>\s*<\/div>\s*<\/div>/g)].map(m=>visible(m[1]));
  if(blocks.length!==1||blocks[0]!==p.statement.exactQuote)throw Error('gambling_questionnaire_answer');
 }else if(p.lrlId==='15693'){
  blocks=[...html.matchAll(/<p\b[^>]*>(Kristy has been a relentless advocate of charitable gambling tax cuts[^<]*)<\/p>/g)].map(m=>visible(m[1]));
  if(blocks.length!==1||!blocks[0].includes(p.statement.exactQuote)||!blocks[0].includes('veterans service organizations'))throw Error('gambling_campaign_paragraph');
 }else if(p.lrlId==='15698'){
  const questions=[...html.matchAll(/<h3\b[^>]*>\s*4\. Do you support legalizing sports betting\?\s*<\/h3>([\s\S]*?)(?=<h3\b[^>]*>\s*5\.)/g)];
  if(questions.length!==1)throw Error('gambling_sports_question');
  blocks=[...questions[0][1].matchAll(/<li\b[^>]*>\s*<strong>\s*Paul Cumings:\s*<\/strong>([\s\S]*?)<\/li>/g)].map(m=>visible(m[1]));
  if(blocks.length!==1||!blocks[0].startsWith('I have reservations.')||!blocks[0].includes('deceptive marketing techniques.')||!blocks[0].endsWith(p.statement.exactQuote))throw Error('gambling_sports_answer');
 }else throw Error('gambling_unreviewed_candidate');
}
export function bindRetainedGamblingPolicy(p:GamblingPolicyPin,receipt:Blob,original:Blob,prior:Blob[],validation:Blob,events:Blob[]){
 if(original.media_type!=='application/octet-stream'||original.sha256!==p.sourceBodySha256||digest(original.body)!==p.sourceBodySha256||original.body.length!==p.sourceBodyBytes)throw Error('gambling_original');
 const s=parse(receipt,PRESEASON_RECEIPT_TYPE,p.sourceReceiptSha256);
 if(!scope(s,p)||s.schemaVersion!=='2027-preseason-source-review-v1'||s.runId!==p.sourceRunId||s.sourceUrl!==p.sourceUrl||
    s.sourceKind!==p.sourceKind||s.publisher!==p.publisher||s.identityNameMentioned!==true||s.rawBodyRetained!==true||
    s.bodySha256!==p.sourceBodySha256||s.bodyBytes!==p.sourceBodyBytes||s.observedAt!==p.observedAt||s.claimedPublicationAt!==p.claimedPublicationAt)throw Error('gambling_receipt');
 const l=GAMBLING_POLICY_LEDGER[p.sourceRunId];
 if(!l||events.length!==2)throw Error('gambling_archive_ledger');
 const start=parse(events.find(e=>e.sha256===l.start)??{sha256:'',media_type:'',body:Buffer.alloc(0)},PRESEASON_EVENT_TYPE,l.start);
 const end=parse(events.find(e=>e.sha256===l.end)??{sha256:'',media_type:'',body:Buffer.alloc(0)},PRESEASON_EVENT_TYPE,l.end);
 if(![start,end].every(v=>v.schemaVersion==='2027-preseason-archive-event-v1'&&v.runId===p.sourceRunId&&v.day===l.day&&v.batch===l.batch)||
    start.state!=='started'||end.state!==l.state||end.summary?.rawBodiesRetained!==l.retained||end.summary?.failed!==l.failed||
    end.summary?.servingEvidenceCreated!==0||end.summary?.attempted!==29||end.summary?.targets!==29)throw Error('gambling_archive_ledger');
 if(!isDeepStrictEqual(prior.map(x=>x.sha256).sort(),[...p.priorReviewSha256s].sort()))throw Error('gambling_prior_inventory');
 let same:any;
 for(const row of prior){
  if(!PRIOR_TYPES.includes(row.media_type))throw Error('gambling_prior_type');
  const v=parse(row,row.media_type,row.sha256);
  if(!projected(v,p)||!Array.isArray(v.statements)||v.statements.some((x:any)=>typeof x.topic!=='string'||x.topic===p.statement.topic))throw Error('gambling_duplicate_or_bad_prior');
  if(row.sha256===p.priorReviewSha256){
   if(row.media_type!==POLICY_PRIOR_TYPE||v.schemaVersion!=='2027-preseason-browser-policy-review-v1'||v.sourceUrl!==p.sourceUrl||v.sourceKind!==p.sourceKind)throw Error('gambling_prior_source');
   same=v;
  }
 }
 const v=parse(validation,POLICY_VALIDATION_TYPE,p.priorValidationSha256);
 if(!same||!projected(v,p)||v.schemaVersion!=='2027-preseason-exact-policy-validation-v1'||v.sourceUrl!==p.sourceUrl||v.sourceReceiptSha256!==p.sourceReceiptSha256||
    v.sourceBodySha256!==p.sourceBodySha256||v.sourceBodyBytes!==p.sourceBodyBytes||v.observedAt!==p.observedAt||v.priorReviewSha256!==p.priorReviewSha256||
    v.exactRawBodyMatchingReviewProved!==true||v.rawBodyRetained!==true||!Array.isArray(v.validations)||v.validations.length!==same.statements.length||
    v.validations.some((x:any,i:number)=>x.statementIndex!==i||x.topic!==same.statements[i].topic||x.direction!==same.statements[i].direction))throw Error('gambling_prior_validation');
 verifyGamblingAnswer(p,original.body.toString('utf8'));
 return {schemaVersion:'2027-preseason-archived-policy-review-v1',session:'2027-2028',batch:GAMBLING_POLICY_BATCH,rosterSha256:ROSTER_SHA,rosterStatus:'projected_not_activation_verified',
  lrlId:p.lrlId,seat:p.seat,memberName:p.memberName,sourceUrl:p.sourceUrl,sourceKind:p.sourceKind,publisher:p.publisher,observedAt:p.observedAt,reviewedOn:GAMBLING_POLICY_REVIEWED_ON,
  sourceRunId:p.sourceRunId,sourceReceiptSha256:p.sourceReceiptSha256,sourceBodySha256:p.sourceBodySha256,sourceBodyBytes:p.sourceBodyBytes,sourceClaimedDate:p.sourceClaimedDate,
  priorReviewSha256:p.priorReviewSha256,priorValidationSha256:p.priorValidationSha256,priorObservationReviewSha256s:p.priorReviewSha256s,
  reviewMethod:GAMBLING_POLICY_METHOD,reviewOutcome:'candidate_attributed_positions_reviewed',observedThrough:'manual_semantic_review_of_exact_hash_verified_stored_html',
  statements:[gamblingPolicyStatement(p)],exactRawBodyMatchingReviewProved:true,rawBodyRetained:true,availableBeforeObservationProved:false,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}

// This check is inside the existing serialized restricted transaction, not a
// replacement for exact prior inventory binding. A late prior push or partial
// batch must never trigger a second append or overwrite.
export async function assertNoPriorGamblingAdmission(client:Pick<PoolClient,'query'>){
 const rows=(await client.query<{n:number}>("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'batch'=$2",[SUPPLEMENT_TYPE,GAMBLING_POLICY_BATCH])).rows;
 if(rows.length!==1||rows[0].n!==0)throw Error('gambling_batch_already_present_or_unknown');
}

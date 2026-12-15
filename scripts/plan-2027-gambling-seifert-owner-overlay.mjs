import {readFileSync} from 'node:fs';
import {loadVerifiedBlaineResearch} from './plan-2027-gambling-blaine-overlay.mjs';
const path='docs/evaluation/source-proof/2027-gambling-seifert-owner-reviewed-video-20261215.json';

// An owner-reviewed historical statement is a separate research-only lane.
// Do not silently alter the independently verified replay or any production input.
export function planOwnerReviewedSeifert(base,record){
 const check=(v,m)=>{if(!v)throw Error(m);};
 const s=base.summary,member=record.member,source=record.source,review=record.ownerReview,scope=record.interpretation;
 check(record.schema==='2027-gambling-seifert-owner-reviewed-candidate-video-v1'&&record.issue===1696&&member.lrlId==='15688'&&member.seat==='senate:15'&&member.name==='Braxton Seifert'&&member.cohort==='incoming'&&member.party==='R','owner review identity');
 check(source.url==='https://vimeo.com/1181611136'&&source.publisher==='Lyon County Republicans'&&source.publicationDate==='2026-04-09'&&source.dateEvidenceUrl==='https://events.cd1gop.com/candidates/seifert','video source scope');
 check(review.reviewer==='repository owner'&&review.reviewedOn==='2026-12-15'&&review.candidateWordsVerified===false&&review.transcriptAvailable===false&&review.exactQuote===null&&review.timestampSeconds===null,'review provenance');
 check(scope.category==='owner_reviewed_candidate_statement'&&scope.topic==='charitable'&&scope.direction==='support'&&scope.electronicPulltabs==='unknown'&&scope.generalExpansion==='unknown'&&scope.presentPosition==='unknown'&&JSON.stringify(record.proposedAdditionalDirectTopics)==='["charitable"]','topic scope');
 check(record.researchOnly===true&&record.independentSemanticVerification===false&&record.originalRetentionVerified===false&&record.productionAdmissionVerified===false&&record.servingEligible===false&&record.canonicalWriteAllowed===false&&record.modelWeight===0,'admission flags');
 const rows=base.rows.filter(r=>String(r.lrlId)===member.lrlId);
 check(rows.length===1&&rows[0].seat===member.seat&&rows[0].cohort==='incoming','baseline identity');
 const row=rows[0];const cell=row.cells.charitable;
 check(cell.status==='reviewed_unknown'&&cell.presentPosition==='unknown'&&cell.productionAdmission==='not_certified'&&!Object.values(row.cells).some(c=>c.refs.some(r=>r.category==='direct')),'duplicate or baseline changed');
 const baseline={direct:s.direct,recent:s.recent,covered:s.covered,incomingDirect:s.incoming,incomingCovered:s.incomingCovered,incomingGap:51-s.incomingCovered};
 check(JSON.stringify(baseline)===JSON.stringify(record.verifiedBaseline),'baseline counters');
 const inclusive={direct:baseline.direct+1,recent:baseline.recent+1,covered:baseline.covered+1,incomingDirect:baseline.incomingDirect+1,incomingCovered:baseline.incomingCovered+1,incomingGap:baseline.incomingGap-1};
 check(JSON.stringify(inclusive)===JSON.stringify(record.ownerReviewedInclusiveProjection),'inclusive counters');
 return {independentlyVerified:baseline,ownerReviewedInclusive:inclusive,additionalOwnerReviewedStatements:1,member,recordKey:record.recordKey,source:source.url,topic:'charitable',historicalDirection:'support',presentPosition:'unknown',electronicPulltabs:'unknown',productionAdmissionVerified:false,servingEligible:false,modelWeight:0};
}
export function loadOwnerReviewedSeifert(){return planOwnerReviewedSeifert(loadVerifiedBlaineResearch(),JSON.parse(readFileSync(path,'utf8')));}
if(process.argv[1]?.endsWith('plan-2027-gambling-seifert-owner-overlay.mjs'))console.log(JSON.stringify(loadOwnerReviewedSeifert(),null,2));

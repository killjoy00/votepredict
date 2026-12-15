import ledger from '../../docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json';
import targeted from '../../docs/evaluation/source-proof/2027-gambling-incoming-targeted-source-review-20261214.json';
import candidate from '../../docs/evaluation/source-proof/2027-gambling-blaine-ford-candidate-20261214.json';
import proof from '../../docs/evaluation/source-proof/2027-gambling-blaine-ford-reviewed-20261214.json';
import retainedBlaine from '../../docs/evaluation/source-proof/2027-gambling-blaine-retention-verified-20261215.json';
import seifert from '../../docs/evaluation/source-proof/2027-gambling-seifert-owner-reviewed-video-20261215.json';
import questions from '../../docs/evaluation/source-proof/2027-gambling-roll-original-question-reconciliation-20261214.json';

// Presentation of the existing immutable research replay only. No DB writes,
// serving input, independent admission, or inference of a current position.
const labels:Record<string,string>={R:'Direct historical evidence (2023–26)',D:'Direct historical evidence (older)',P:'Package context only',L:'Unresolved source lead',C:'Procedural or other context only',U:'Reviewed; no direct evidence located'};
const direct=(code:string)=>code==='R'||code==='D';
const topics=ledger.topics;
const fordTopics=new Set(candidate.records.filter(r=>r.category==='direct').flatMap(r=>r.topics));
const targetedById=new Map(targeted.members.map(m=>[m.lrlId,m]));
const sourceReviewedBlaine=proof.researchSemanticVerified&&proof.member.lrlId===candidate.member.lrlId&&!proof.productionAdmissionVerified;
const rows=ledger.members.map(m=>({...m,topics:topics.map((topic,i)=>{
 const code=sourceReviewedBlaine&&m.id===candidate.member.lrlId&&fordTopics.has(topic)?'R':m.cells[i];
 return {topic,code,label:labels[code]??'Review unavailable'};
})}));
const byId=new Map(rows.map(m=>[m.id,m]));
const hash=(s:string)=>/^[a-f0-9]{64}$/.test(s);
const blaineVerified=retainedBlaine.primaryReadOnly===true&&retainedBlaine.state==='retained_verified'&&retainedBlaine.memberId===candidate.member.lrlId&&retainedBlaine.candidateBlob==='ac2b22ead1f329eedb21b8106689969aa4f5dc26'&&retainedBlaine.expectedSources===4&&retainedBlaine.expectedBytes===20368020&&retainedBlaine.reports.length===4&&new Set(retainedBlaine.reports.map(r=>r.receiptSha256)).size===4&&retainedBlaine.ledgerSha256.length===2&&retainedBlaine.ledgerSha256.every(hash)&&candidate.originals.every(p=>retainedBlaine.reports.filter(r=>r.id===p.id&&r.sha256===p.sha256&&r.bytes===p.bytes&&hash(r.receiptSha256)).length===1)&&!retainedBlaine.productionAdmissionVerified&&!retainedBlaine.servingEligible&&!retainedBlaine.canonicalWriteAllowed&&retainedBlaine.modelWeight===0;
function ownerReviewedStatement(id:string){
 const m=byId.get(id);
 if(!m||id!==seifert.member.lrlId||m.seat!==seifert.member.seat||m.party!==seifert.member.party||m.cohort!==seifert.member.cohort||m.topics.some(t=>direct(t.code))||seifert.interpretation.topic!=='charitable'||seifert.interpretation.direction!=='support'||seifert.interpretation.electronicPulltabs!=='unknown'||seifert.interpretation.presentPosition!=='unknown'||seifert.source.url!=='https://vimeo.com/1181611136'||!seifert.researchOnly||seifert.ownerReview.candidateWordsVerified||seifert.ownerReview.transcriptAvailable||seifert.ownerReview.exactQuote!==null||seifert.independentSemanticVerification||seifert.originalRetentionVerified||seifert.productionAdmissionVerified||seifert.servingEligible||seifert.canonicalWriteAllowed||seifert.modelWeight!==0)return undefined;
 return {key:seifert.recordKey,topic:'charitable',date:seifert.source.publicationDate,reviewDate:seifert.ownerReview.reviewedOn,title:seifert.source.title,publisher:seifert.source.publisher,scope:seifert.interpretation.scope,url:seifert.source.url,dateEvidenceUrl:seifert.source.dateEvidenceUrl,direction:'support' as const,review:'owner_reviewed' as const,independentlyVerified:false as const};
}
function totals(group:typeof rows){
 return {members:group.length,covered:group.filter(m=>m.topics.some(t=>direct(t.code))).length,
  direct:group.reduce((n,m)=>n+m.topics.filter(t=>direct(t.code)).length,0),
  recent:group.reduce((n,m)=>n+m.topics.filter(t=>t.code==='R').length,0)};
}
export function projectedGamblingCoverage(){
 const incoming=rows.filter(m=>m.cohort==='incoming');
 const gaps=incoming.filter(m=>!m.topics.some(t=>direct(t.code)));
 const all=totals(rows), incomingTotals=totals(incoming);
 const ownerStatements=rows.flatMap(m=>ownerReviewedStatement(m.id)?[m.id]:[]);
 const additional=ownerStatements.length, incomingAdditional=ownerStatements.filter(id=>incoming.some(m=>m.id===id)).length;
 return {...all,denominator:rows.length*topics.length,incoming:incomingTotals,incomingDenominator:incoming.length*topics.length,
  ownerReviewedInclusive:{covered:all.covered+additional,direct:all.direct+additional,recent:all.recent+additional,incomingCovered:incomingTotals.covered+incomingAdditional,incomingDirect:incomingTotals.direct+incomingAdditional,incomingGaps:gaps.length-incomingAdditional,additionalStatements:additional},
  blaineRetention: {verified:blaineVerified,originals:blaineVerified?retainedBlaine.expectedSources:0,observedAt:retainedBlaine.observedAt},
  gaps:gaps.map(m=>({id:m.id,name:m.name,seat:m.seat,access:targetedById.get(m.id)?.campaignSource.access??'unreviewed',targeted:targetedById.has(m.id)})),
  topics:topics.map(topic=>({topic,direct:rows.filter(m=>m.topics.some(t=>t.topic===topic&&direct(t.code))).length,recent:rows.filter(m=>m.topics.some(t=>t.topic===topic&&t.code==='R')).length,incoming:incoming.filter(m=>m.topics.some(t=>t.topic===topic&&direct(t.code))).length})),
  groups:[...new Set(rows.map(m=>'Chamber: '+m.seat.split(':')[0]))].map(label=>({label,...totals(rows.filter(m=>'Chamber: '+m.seat.split(':')[0]===label))})).concat(
   [...new Set(rows.map(m=>'Party: '+m.party))].map(label=>({label,...totals(rows.filter(m=>'Party: '+m.party===label))})),
   [...new Set(rows.map(m=>'Cohort: '+m.cohort))].map(label=>({label,...totals(rows.filter(m=>'Cohort: '+m.cohort===label))}))),
  researchOnly:true as const,productionAdmissionVerified:false as const,presentPosition:'unknown' as const};
}
export type ReviewedGamblingReference={key:string;proposal:string;date:string;choice:string;category:'direct'|'procedural'|'context';scope:string;question?:string;outcome?:string;tally?:string;sources:{url:string;label:string;receiptSha256?:string}[];originalsRetained:boolean;retentionKind?:'municipal'|'journal'};
type RollRecord={ref:string;eventKey:string;proposal:string;date:string;choice:string;category:string;proposalScope:string;sourceUrl:string};
function correctedRolls(id:string):ReviewedGamblingReference[]{
 // The ledger contains exact LRL-member operations verified by the existing
 // replay; do not identify a legislator by printed surname or tally alone.
 return ledger.operations.flatMap(op=>{
  if(op.id!==id||op.op!=='replace'||!op.record)return [];
  const r=op.record as unknown as RollRecord;
  if(!['V11','V12','V14'].includes(r.ref))return [];
  const q=questions.reports.find(q=>q.ref===r.ref&&q.eventKey===r.eventKey&&q.bill===r.proposal&&q.allPrintedChoicesMatchPinnedResearch);
  if(!q||!['yea','nay'].includes(r.choice)||r.category!==(r.ref==='V11'?'direct':'procedural'))return [];
  return [{key:r.eventKey,proposal:r.proposal,date:r.date,choice:r.choice,category:r.category as 'direct'|'procedural',scope:r.proposalScope,question:q.question,outcome:q.outcome,tally:q.yea+'–'+q.nay,sources:[{url:q.source.sourceUrl+'#page='+q.pdfPages[0],label:'Official Senate journal (PDF page '+q.pdfPages[0]+')'}],originalsRetained:true}];
 });
}
function blaineReferences(id:string):ReviewedGamblingReference[]{
 if(!sourceReviewedBlaine||id!==candidate.member.lrlId)return [];
 return candidate.records.flatMap(r=>{
  const finding=proof.verification.findings.find(f=>f.recordKey===r.recordKey);
  if(!finding||JSON.stringify(finding.sourceIds)!==JSON.stringify(r.sourceIds))return [];
  const sources=r.sourceIds.flatMap(id=>{const p=candidate.originals.find(x=>x.id===id);const retained=blaineVerified?retainedBlaine.reports.find(x=>x.id===id):undefined;return p?[{url:p.url,label:'Official Blaine '+p.id.replaceAll('-',' '),receiptSha256:retained?.receiptSha256}]:[]});
  if(sources.length!==r.sourceIds.length)return [];
  return [{key:r.recordKey,proposal:r.recordKey.split(':').at(-1)??r.recordKey,date:r.date,choice:r.choice,category:r.category==='direct'?'direct' as const:'context' as const,scope:r.scope,question:finding.question,sources,originalsRetained:blaineVerified&&sources.every(s=>!!s.receiptSha256),retentionKind:'municipal' as const}];
 });
}
export function projectedGamblingMember(id:string,seat:string,party:string){
 const m=byId.get(id);
 if(!m||m.seat!==seat||m.party!==party)return undefined;
 const target=targetedById.get(id);
 const refs=[...correctedRolls(id),...blaineReferences(id)];
 return {ownerReviewedStatement:ownerReviewedStatement(id),topics:m.topics,direct:m.topics.filter(t=>direct(t.code)).length,recent:m.topics.filter(t=>t.code==='R').length,
  targeted:target?{access:target.campaignSource.access,disposition:target.disposition}:null,
  references:refs.filter((r,i)=>refs.findIndex(x=>x.key===r.key)===i),presentPosition:'unknown' as const,productionAdmissionVerified:false as const};
}

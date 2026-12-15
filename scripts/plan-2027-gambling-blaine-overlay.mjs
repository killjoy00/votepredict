import {readFileSync} from 'node:fs';
import {loadResearchReplay} from './replay-2027-gambling-research.mjs';
const candidatePath='docs/evaluation/source-proof/2027-gambling-blaine-ford-candidate-20261214.json';
// Candidate arithmetic only. The immutable accepted research replay is not altered.
export function planBlaineResearchOverlay(base,candidate){
 const check=(v,m)=>{if(!v)throw Error(m);};
 check(candidate.schema==='2027-gambling-blaine-ford-candidate-v1'&&candidate.productionAdmissionVerified===false&&candidate.servingEligible===false&&candidate.canonicalWriteAllowed===false&&candidate.modelWeight===0,'candidate scope');
 const row=base.rows.find(r=>String(r.lrlId)===candidate.member.lrlId);
 check(row&&row.seat===candidate.member.seat&&row.cohort==='incoming','identity');
 const refs=new Set(Object.values(row.cells).flatMap(c=>c.refs.map(r=>r.recordKey)));
 const direct=new Set(),seen=new Set();
 for(const r of candidate.records){
   check(!seen.has(r.recordKey)&&!refs.has(r.recordKey)&&r.topics.every(t=>['charitable','tax_revenue_regulation'].includes(t)),'duplicate or unsupported topic');
   seen.add(r.recordKey);
   if(r.category==='direct'){check(r.choice==='yea'&&r.recency==='2023_2026','direct source scope');for(const t of r.topics)direct.add(t);}
   else check(r.category==='motionContext','unsupported classification');
 }
 const added=[...direct].filter(t=>!row.cells[t].refs.some(r=>r.category==='direct'));
 const recent=[...direct].filter(t=>!row.cells[t].refs.some(r=>r.category==='direct'&&r.recency==='2023_2026'));
 const newlyCovered=!Object.values(row.cells).some(c=>c.refs.some(r=>r.category==='direct'))&&added.length>0;
 const s=base.summary;
 return {candidateOnly:true,originalRetentionVerified:false,semanticVerification:false,productionAdmissionVerified:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,member:candidate.member,addedTopics:added,recentTopics:recent,newlyCovered,proposed:{direct:s.direct+added.length,recent:s.recent+recent.length,incoming:s.incoming+added.length,covered:s.covered+Number(newlyCovered),incomingCovered:s.incomingCovered+Number(newlyCovered),incomingGap:51-s.incomingCovered-Number(newlyCovered)},prior:{direct:s.direct,recent:s.recent,incoming:s.incoming,covered:s.covered,incomingCovered:s.incomingCovered}};
}
export function loadBlaineCandidate(){return planBlaineResearchOverlay(loadResearchReplay(),JSON.parse(readFileSync(candidatePath,'utf8')));}
if(process.argv[1]?.endsWith('plan-2027-gambling-blaine-overlay.mjs'))console.log(JSON.stringify(loadBlaineCandidate(),null,2));

// The verified research overlay preserves the immutable baseline and the
// separate candidate arithmetic. It does not admit evidence into production.
export function applyVerifiedBlaineOverlay(base,candidate,proof){
 const check=(v,m)=>{if(!v)throw Error(m);};
 const plan=planBlaineResearchOverlay(base,candidate);
 check(proof.schema==='2027-gambling-blaine-ford-reviewed-v1'&&proof.researchSemanticVerified===true&&proof.originalRetentionVerified===false&&proof.productionAdmissionVerified===false&&proof.servingEligible===false&&proof.canonicalWriteAllowed===false&&proof.modelWeight===0,'review scope');
 check(proof.member.lrlId===candidate.member.lrlId&&proof.member.seat===candidate.member.seat&&proof.sourceCapture.originals.length===4&&proof.sourceCapture.totalOriginalBytes===20368020&&proof.sourceCapture.runId===49448484209&&proof.sourceCapture.artifactId===16837321743,'proof identity');
 for(const pin of candidate.originals)check(proof.sourceCapture.originals.filter(p=>p.id===pin.id&&p.sha256===pin.sha256&&p.bytes===pin.bytes&&p.localHashRecomputed===true).length===1,'source fingerprint');
 check(proof.verification.findings.length===candidate.records.length&&new Set(proof.verification.findings.map(r=>r.recordKey)).size===candidate.records.length,'review inventory');
 const rows=structuredClone(base.rows),row=rows.find(r=>String(r.lrlId)===candidate.member.lrlId);
 for(const r of candidate.records){
  const finding=proof.verification.findings.find(f=>f.recordKey===r.recordKey);
  check(finding&&JSON.stringify(finding.sourceIds)===JSON.stringify(r.sourceIds)&&(r.category==='direct'?finding.classification.startsWith('direct municipal'):finding.classification==='context only'),'review classification');
  for(const topic of r.topics){
   const cell=row.cells[topic];
   cell.refs.push({recordKey:r.recordKey,category:r.category,choice:r.choice,recency:r.recency,scope:r.scope,reviewSource:{proof:'docs/evaluation/source-proof/2027-gambling-blaine-ford-reviewed-20261214.json',recordKey:r.recordKey,originals:r.sourceIds},productionAdmission:'not_certified'});
   if(r.category==='direct')cell.status='direct_proposal_evidence';
   check(cell.presentPosition==='unknown'&&cell.productionAdmission==='not_certified','serving or stance change');
  }
 }
 const summary={...base.summary,...plan.proposed,distinctMemberRefs:base.summary.distinctMemberRefs+candidate.records.length,ledgerOperations:base.summary.ledgerOperations+candidate.records.reduce((n,r)=>n+r.topics.length,0),statuses:{...base.summary.statuses,direct_proposal_evidence:base.summary.statuses.direct_proposal_evidence+plan.addedTopics.length,reviewed_unknown:base.summary.statuses.reviewed_unknown-plan.addedTopics.length}};
 check(summary.direct===797&&summary.recent===552&&summary.incoming===35&&summary.incomingCovered===14,'deduplication drift');
 return {rows,summary,researchSemanticVerified:true,originalRetentionVerified:false,productionAdmissionVerified:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}
export function loadVerifiedBlaineResearch(){return applyVerifiedBlaineOverlay(loadResearchReplay(),JSON.parse(readFileSync(candidatePath,'utf8')),JSON.parse(readFileSync('docs/evaluation/source-proof/2027-gambling-blaine-ford-reviewed-20261214.json','utf8')));}

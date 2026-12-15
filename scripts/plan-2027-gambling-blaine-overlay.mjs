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

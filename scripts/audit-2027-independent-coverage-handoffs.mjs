// Independent #1698 offline structural audit. No database, network, credentials, or writes.
// Fetch exact pinned Git objects, then run from repository root:
// node scripts/audit-2027-independent-coverage-handoffs.mjs
import {execFileSync} from 'node:child_process';
const pins={
  "matrix": [
    "bd2eb59b7f6be967249b14966f4347ad30d6cded",
    "docs/evaluation/source-proof/2027-independent-evidence-coverage-20261206.json",
    "a25e99acfb75a3afa9d50ff0ff9dcd945c2c54a3"
  ],
  "gambling": [
    "5f35981f4c5f7c4bfd92777be3fbb4277d15cfa3",
    "docs/evaluation/source-proof/2027-gambling-standalone-handoff-20261206.json",
    "d9ce661ea065e10c60ae966fca670ae4a40f5ec0"
  ],
  "base": [
    "e60e6e35eaaa8d9e685787bc3c6ac440cf701a48",
    "docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json",
    "5e751d46dbc247a4d9278c30a871abe409b6ca86"
  ],
  "roster": [
    "1f5ec9fa8f97ee8f29085de8d37718ad69fb5251",
    "docs/evaluation/source-proof/2027-preseason-roster-20261126.json",
    "3c67e79cc02d05d3fd3cbf0e2b635dfe7e544882"
  ],
  "incoming": [
    "1f5ec9fa8f97ee8f29085de8d37718ad69fb5251",
    "docs/evaluation/source-proof/2027-incoming-evidence-pilot-20261126-part1.json",
    "5878f24ae03dca0f992420a28a57fe82385fb3c0"
  ]
};
function readPin([commit,path,sha]){const ref=commit+':'+path;if(execFileSync('git',['rev-parse',ref],{encoding:'utf8'}).trim()!==sha)throw Error('Git blob mismatch: '+path);return JSON.parse(execFileSync('git',['show',ref],{encoding:'utf8',maxBuffer:16*1024*1024}));}
function auditCoverageAndGambling(d){
 const a=(ok,m)=>{if(!ok)throw Error("Audit invariant: "+m)},unique=x=>new Set(x).size===x.length,sha=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 const matrix=d.matrix.rows,roster=new Map(d.roster.members.map(x=>[x.lrlId,x])),incoming=new Set(d.incoming.targets.map(x=>x.lrlId)),mm=new Map(matrix.map(x=>[x.id,x]));
 a(matrix.length===201&&unique(matrix.map(x=>x.id))&&unique(matrix.map(x=>x.seat))&&roster.size===201&&incoming.size===51,"pinned roster");
 a(matrix.every(x=>{let r=roster.get(x.id);return r&&r.seat===x.seat&&r.party===x.party&&x.cohort===(incoming.has(x.id)?"incoming":"returning")}),"matrix roster join");
 a(matrix.every(x=>x.finance_integrity&&x.finance_lineage&&x.finance_arithmetic&&x.finance_timing&&sha(x.original)&&sha(x.review)&&sha(x.v2)),"finance flags and refs");
 for(const k of ["original","review","v2"])a(unique(matrix.map(x=>x[k])),"unique finance "+k);
 a(matrix.every(x=>x.policy_bound===x.policy_reviews&&(x.cohort!=="incoming"||x.policy_bound>0)),"policy original binding");
 a(matrix.filter(x=>x.cohort==="returning").every(x=>x.prior_votes>0&&x.current_session_votes>0&&x.vote_rows===x.prior_votes&&x.missing_vote_source_rows===0&&x.out_of_term_vote_rows===0),"returning vote coverage");
 a(d.matrix.decision==="BLOCKED","interim decision");
 const draft=d.base.members,topics=d.base.issueEvidenceMatrix.topics;
 a(draft.length===201&&unique(draft.map(x=>String(x.lrlId)))&&topics.length===13,"full draft scope");
 for(const r of draft){let b=mm.get(String(r.lrlId));a(b&&b.seat===r.seat&&b.party===r.party&&b.cohort===r.cohort&&Object.keys(r.issueEvidenceMatrix).length===topics.length,"draft member identity");for(const t of topics){let c=r.issueEvidenceMatrix[t],m=b.gambling_draft_topics[t];a(c&&m&&c.presentPosition==="unknown"&&c.productionAdmission==="not_certified"&&m.presentPosition===c.presentPosition&&m.productionAdmission===c.productionAdmission&&m.direct===c.direct.length&&m.package===c.package.length&&m.leads===c.leads.length,"draft position/admission/ref counts");}}
 const g=d.gambling,qs=new Map(g.newQuestionEvidence.map(x=>[x.id,x])),ms=new Map(g.newMemberEvidence.map(x=>[x.id,x]));
 a(g.base.commit==="e60e6e35eaaa8d9e685787bc3c6ac440cf701a48"&&g.base.ledgerBlob==="5e751d46dbc247a4d9278c30a871abe409b6ca86","standalone base pin");
 a(g.rows.length===201&&unique(g.rows.map(x=>x.lrlId))&&g.topics.length===10&&qs.size===g.newQuestionEvidence.length&&ms.size===g.newMemberEvidence.length,"standalone scope");
 let omitted=0;
 for(const q of g.newQuestionEvidence){
  a(q.originalRetentionVerified===false&&q.productionAdmissionVerified===false&&q.servingEligible===false&&q.modelWeight===0&&unique(q.choices.map(x=>x.lrlId)),"question safety and unique choices");
  for(const ch of q.choices){let m=mm.get(ch.lrlId);a(m&&m.cohort===ch.cohort&&["yea","nay"].includes(ch.choice),"historical choice identity");let ls=ch.choice==="yea"?q.namedYeaList:q.namedNayList;if(Array.isArray(ls))a(ls.includes(ch.printedName),"printed list choice");}
  for(const [choice,ls] of [["yea",q.namedYeaList],["nay",q.namedNayList]])if(Array.isArray(ls))a(unique(ls)&&ls.length===q.tally[choice],"printed list tally");
  if(q.nonAssignedPrintedChoices){let list=[...q.choices.map(x=>[x.printedName,x.choice]),...q.nonAssignedPrintedChoices];a(unique(list.map(x=>x[0])),"unique named procedural participants");let missing=["yea","nay"].reduce((n,k)=>{let z=q.tally[k]-list.filter(x=>x[1]===k).length;a(z>=0,"procedural count not above tally");return n+z},0);a((missing===0)===q.allNamedChoicesReconciled,"procedural omission label");omitted+=missing;}
 }
 for(const q of g.newMemberEvidence)a(mm.has(q.lrlId)&&q.originalRetentionVerified===false&&q.productionAdmissionVerified===false&&q.servingEligible===false&&q.modelWeight===0,"member evidence safety");
 let refs=0,proc=0;
 for(const r of g.rows){let m=mm.get(r.lrlId);a(m&&m.cohort===r.cohort&&m.seat===r.seat&&Object.keys(r.cells).length===g.topics.length,"standalone roster/cells");for(const t of g.topics){let c=r.cells[t];a(c&&c.presentPosition==="unknown","standalone unknown current position");a((c.conditionalOrConflictingRefs??[]).every(x=>typeof x==="string")&&unique(c.conditionalOrConflictingRefs??[]),"conditional/conflicting reference labels");for(const kind of ["direct","package","procedure","sportsShared","leads","unresolved"]){let list=c[kind]??[];a(unique(list.map(l=>l.ref+":"+l.choice+":"+l.type)),"duplicate cell refs");for(const l of list){if(qs.has(l.ref)){refs++;let q=qs.get(l.ref),ch=q.choices.find(x=>x.lrlId===r.lrlId);a(ch&&ch.choice===l.choice,"question ref choice/identity");if(/procedur/i.test(q.evidenceType)||/procedur/i.test(ch.classification??"")){proc++;a(kind==="procedure","procedure must remain separate from substantive evidence");}}else if(ms.has(l.ref)){let q=ms.get(l.ref);a(q.lrlId===r.lrlId&&q.choice===l.choice,"member ref choice/identity");}else a(!String(l.ref).startsWith("standalone-"),"unresolved standalone reference");}}}}
 for(const t of g.topics)for(const co of ["incoming","returning"]){let rows=g.rows.filter(x=>x.cohort===co),v=g.coverage[t][co];a(v.n===rows.length,"topic denominator");for(const st of ["proposal_specific_evidence","package_context_only","unresolved_source_lead","reviewed_unknown_in_bounded_screen"])a(v[st]===rows.filter(x=>x.cells[t].status===st).length,"topic status count");}
 return {members:matrix.length,finance:matrix.filter(x=>x.finance_integrity).length,policyReviews:matrix.reduce((n,x)=>n+x.policy_bound,0),returningVoteMembers:matrix.filter(x=>x.cohort==="returning"&&x.prior_votes>0).length,fullDraftCells:matrix.length*topics.length,standaloneCells:g.rows.length*g.topics.length,questionCount:qs.size,memberQuestionChoices:g.newQuestionEvidence.reduce((n,q)=>n+q.choices.length,0),matchedTopicRefs:refs,proceduralTopicRefs:proc,unprintedProceduralChoices:omitted,exceptionGroups:g.sourceExceptions.length,decision:"BLOCKED",qualification:"Pinned manifest structure only, not production admission or signed-in verification."};
}
function negativeCoverage(d){
 const cases=[["duplicate roster identity",d.matrix.rows[1],"id",d.matrix.rows[0].id],["finance overclaim",d.matrix.rows[0],"finance_integrity",false],["draft current stance",d.base.members[0].issueEvidenceMatrix.sports,"presentPosition","support"],["unretained admission",d.gambling.newQuestionEvidence[0],"productionAdmissionVerified",true],["standalone current stance",d.gambling.rows[0].cells.racing,"presentPosition","support"]];
 let passed=[];for(const [name,obj,k,v] of cases){let old=obj[k];obj[k]=v;let rejected=false;try{auditCoverageAndGambling(d)}catch(e){rejected=String(e).includes("Audit invariant:")}finally{obj[k]=old}if(!rejected)throw Error("Negative check failed: "+name);passed.push(name);}return passed;
}
const d=Object.fromEntries(Object.entries(pins).map(([k,p])=>[k,readPin(p)]));console.log(JSON.stringify({result:auditCoverageAndGambling(d),negativeChecks:negativeCoverage(d)},null,2));

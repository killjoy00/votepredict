// #1698 Dec 7 offline independent refresh. No network, DB, secrets or mutation.
// Fetch the exact pinned Git objects; run from repository root.
// node scripts/audit-2027-independent-dec7-refresh.mjs
import {execFileSync} from 'node:child_process';
const pins={
  "matrix": [
    "69024764d33a6eb280b8d5c45eb3acdcd65d02ad",
    "docs/evaluation/source-proof/2027-independent-evidence-coverage-20261207.json",
    "e698c7c7295ddc386580106ec4759d97fd1c9a21"
  ],
  "baseline": [
    "1f5ec9fa8f97ee8f29085de8d37718ad69fb5251",
    "docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json",
    "f1aef9720af6e05e3a5eb3df6d487a042cb90376"
  ],
  "crosswalk": [
    "30eef6d853ada0529e53a0fddf8041c0f72b98f5",
    "docs/evaluation/source-proof/2027-minnesota-baseline-acceptance-crosswalk-20261207.json",
    "a5696ba35fdeea547916b815f9c1b3ebecff5c40"
  ],
  "ledger": [
    "30eef6d853ada0529e53a0fddf8041c0f72b98f5",
    "docs/evaluation/source-proof/2027-minnesota-candidate-evidence-ledger-20261206.json",
    "098b82e3fd628202a40e4ed75bc15dd89d98f352"
  ],
  "packet": [
    "6d005fac164a331c4cd8ad375d9f1cfa6c2730d7",
    "docs/evaluation/source-proof/2027-minnesota-baseline-exception-recovery-20261207.json",
    "25f4c4ca9025c3eaeabac24793b7c3857d508eed"
  ],
  "standalone": [
    "2281feed0f109ba9d6a4aa911b888692d76c975c",
    "docs/evaluation/source-proof/2027-gambling-standalone-handoff-20261206.json",
    "0f78bb90160c04f5134e20fe44a98454e9cd98c5"
  ],
  "sports": [
    "2db7077428325e95b8afa6600faa95ec75f0a50c",
    "docs/evaluation/source-proof/2027-gambling-sports-review-delta-20261206.json",
    "045b5e1160971bb9c2c87f89303093c3a3ce4d54"
  ],
  "finance": [
    "d67f6159c21e6eaa649f8e7e8b852ae9c271a623",
    "docs/evaluation/source-proof/2027-gambling-finance-member-coverage-preflight-20261207.json",
    "aac8fd624577df8d63b0bd9d183c6d8b3aa722ea"
  ]
};
function readPin([commit,path,sha]){const ref=commit+':'+path;if(execFileSync('git',['rev-parse',ref],{encoding:'utf8'}).trim()!==sha)throw Error('Git blob mismatch: '+path);return JSON.parse(execFileSync('git',['show',ref],{encoding:'utf8',maxBuffer:16*1024*1024}));}
function auditRefresh(d){
const a=(ok,msg)=>{if(!ok)throw Error("Audit invariant: "+msg)},unique=xs=>new Set(xs).size===xs.length,strong=x=>["DUAL_PARSER","FULL_ROSTER_AND_QUESTION"].includes(x.tier),safe=x=>x.servingEligible===false&&x.canonicalWriteAllowed===false&&x.modelWeight===0;
const matrix=d.matrix.rows,roster=new Map(matrix.map(x=>[x.id,x]));a(matrix.length===201&&roster.size===201&&unique(matrix.map(x=>x.seat))&&d.matrix.decision==="BLOCKED","production snapshot scope");a(matrix.every(x=>x.finance_integrity&&x.finance_lineage&&x.finance_arithmetic&&x.finance_timing&&x.policy_reviews===x.policy_bound),"finance/policy flags");
const old=new Map([...d.baseline.receiptDocuments,...d.baseline.canonicalDocuments].flatMap(doc=>doc.votes.map(v=>[(v.lrlId??doc.lrlId)+":"+v.eventKey,{doc,v}]))),cw=new Map(d.crosswalk.rows.map(x=>[x.key,x])),ledger=new Map(d.ledger.rows.map(x=>[x.key,x])),packet=new Map(d.packet.rows.map(x=>[x.key,x]));
a(old.size===533&&cw.size===533&&d.crosswalk.rows.length===533&&ledger.size===3042&&d.ledger.rows.length===3042&&packet.size===178&&d.packet.rows.length===178,"historical distinct key denominators");
a(d.crosswalk.sources.length===179&&unique(d.crosswalk.sources.map(x=>x.sourceUrl)),"original source denominator");
for(const [k,x] of cw){let b=old.get(k),l=ledger.get(x.canonicalKey);a(b&&b.doc.oldBodySha===x.priorDetailSha256&&b.doc.url===x.sourceUrl&&b.v.choice===x.choice&&b.v.yeas===x.yeas&&b.v.nays===x.nays&&b.v.date===x.detailDate&&l?.tier===x.tier&&safe(x),"original baseline and ledger crosswalk");if(!strong(x)){let r=packet.get(k);a(r&&r.choice===x.choice&&r.yeas===x.yeas&&r.nays===x.nays&&r.expectedDetailSha256===x.priorDetailSha256&&r.canonicalKey===x.canonicalKey&&r.priorTier===x.tier&&safe(r),"non-strong exception packet");}}
a(d.crosswalk.sources.every(s=>s.rows.length===d.crosswalk.rows.filter(r=>r.sourceUrl===s.sourceUrl).length&&s.rows.every(r=>cw.get(r.key)?.sourceUrl===s.sourceUrl)),"source/member rows");a(d.packet.rows.every(r=>cw.has(r.key)&&!strong(cw.get(r.key))),"no strong or unknown key in exception packet");a(d.crosswalk.rows.filter(strong).length===355&&d.ledger.rows.filter(strong).length===2031,"strong staging denominators");
const g=d.standalone,s=d.sports,f=d.finance,qs=new Map(g.newQuestionEvidence.map(x=>[x.id,x])),ms=new Map(g.newMemberEvidence.map(x=>[x.id,x]));
a(qs.size===g.newQuestionEvidence.length&&ms.size===g.newMemberEvidence.length,"unique gambling action IDs");
for(const group of [g.rows,s.rows,f.members]){a(group.length===201&&unique(group.map(x=>x.lrlId))&&group.every(x=>roster.get(x.lrlId)?.seat===x.seat&&roster.get(x.lrlId)?.cohort===x.cohort),"overlay roster join");}
let refs=0,procedure=0,unprinted=0;
for(const q of g.newQuestionEvidence){a(q.originalRetentionVerified===false&&q.productionAdmissionVerified===false&&q.servingEligible===false&&q.modelWeight===0&&unique(q.choices.map(x=>x.lrlId)),"new question safety and uniqueness");for(const ch of q.choices){const r=roster.get(ch.lrlId),ls=ch.choice==="yea"?q.namedYeaList:q.namedNayList;a(r&&r.cohort===ch.cohort&&["yea","nay"].includes(ch.choice)&&(!Array.isArray(ls)||ls.includes(ch.printedName)),"choice matches roster and named list");}for(const [k,ls] of [["yea",q.namedYeaList],["nay",q.namedNayList]])if(Array.isArray(ls))a(unique(ls)&&ls.length===q.tally[k],"named-list tally");if(q.nonAssignedPrintedChoices){const rows=[...q.choices.map(x=>[x.printedName,x.choice]),...q.nonAssignedPrintedChoices],n=["yea","nay"].reduce((n,k)=>n+q.tally[k]-rows.filter(x=>x[1]===k).length,0);a(n>=0&&(n===0)===q.allNamedChoicesReconciled,"unprinted choice remains held");unprinted+=n;}}
for(const r of g.rows)for(const [topic,c] of Object.entries(r.cells)){a(c.presentPosition==="unknown","standalone current position not inferred");for(const [kind,ls] of Object.entries(c)){if(!Array.isArray(ls)||kind==="conditionalOrConflictingRefs")continue;a(unique(ls.map(x=>[x.type,x.ref,x.choice].join(":"))),"no duplicate cell links");for(const l of ls){let q=qs.get(l.ref);if(q){refs++;let ch=q.choices.find(x=>x.lrlId===r.lrlId);a(ch&&ch.choice===l.choice,"question reference member choice");if(/procedur/i.test(q.evidenceType)||/procedur/i.test(ch.classification??"")){procedure++;a(kind==="procedure","procedure not promoted");}}else if(ms.has(l.ref)){let m=ms.get(l.ref);a(m.lrlId===r.lrlId&&m.choice===l.choice,"member evidence reference");}else a(!String(l.ref).startsWith("standalone-"),"standalone reference resolved");}}}
for(const r of s.rows){a(roster.get(r.lrlId).party===r.party,"sports party join");for(const c of Object.values(r.cells))a(c.presentPosition==="unknown"&&!c.direct.some(x=>/procedural_rereferral|existing_reviewed_procedural_roll/i.test(x.type)),"sports procedure/current stance");}
for(const [t,v] of Object.entries(s.coverage.all.topics)){const cells=s.rows.map(r=>r.cells[t]),direct=cells.filter(c=>c.direct.length).length,pkg=cells.filter(c=>!c.direct.length&&c.package.length).length;a(direct===v.direct&&pkg===v.packageOnly&&cells.length-direct-pkg===v.reviewedUnknown,"sports coverage");}
for(const t of g.topics)for(const co of ["incoming","returning"]){let rows=g.rows.filter(x=>x.cohort===co);for(const k of ["proposal_specific_evidence","package_context_only","unresolved_source_lead","reviewed_unknown_in_bounded_screen"])a(rows.filter(x=>x.cells[t].status===k).length===g.coverage[t][co][k],"standalone coverage");}
for(const r of f.members){let m=roster.get(r.lrlId);a(r.current.originalSha256===m.original&&r.current.reviewSha256===m.review&&r.current.validationSha256===m.v2&&r.current.itemizedStatus==="not_scanned"&&r.current.verifiedTransactions===0&&r.historical.verifiedTransactions===0&&r.positionInferenceAllowed===false,"finance exact current triple; itemized verification not claimed");}
const dc=g.rows.reduce((n,r)=>n+Object.values(r.cells).filter(c=>c.direct?.length).length,0),dm=g.rows.filter(r=>Object.values(r.cells).some(c=>c.direct?.length)).length;a(dc===559&&dm===147,"standalone direct coverage");
return {matrix:matrix.length,baseline:old.size,baselineStrong:355,allKnown:ledger.size,allStrong:2031,openBaseline:packet.size,standaloneQuestions:qs.size,memberQuestionChoices:g.newQuestionEvidence.reduce((n,q)=>n+q.choices.length,0),standaloneRefs:refs,proceduralRefs:procedure,unprinted,standaloneDirectCells:dc,standaloneDirectMembers:dm,sportsCells:s.rows.reduce((n,r)=>n+Object.keys(r.cells).length,0),financeCurrentUnscanned:f.members.length,decision:"BLOCKED",qualification:"Offline structural reconciliation of pinned research and audit snapshot; no original replay or production admission."};
}
function negativeRefresh(d){const cases=[["wrong baseline tally",d.crosswalk.rows[0],"yeas",-1],["candidate becomes serving",d.packet.rows[0],"servingEligible",true],["current gambling position inferred",d.standalone.rows[0].cells.racing,"presentPosition","support"],["unverified finance becomes verified",d.finance.members[0].current,"verifiedTransactions",1]];let results=[];for(const [n,o,k,v] of cases){let old=o[k];o[k]=v;let rejected=false;try{auditRefresh(d)}catch(e){rejected=String(e).includes("Audit invariant:")}finally{o[k]=old}if(!rejected)throw Error("Negative check failed "+n);results.push(n);}return results;}
const d=Object.fromEntries(Object.entries(pins).map(([k,p])=>[k,readPin(p)]));console.log(JSON.stringify({result:auditRefresh(d),negative:negativeRefresh(d)},null,2));

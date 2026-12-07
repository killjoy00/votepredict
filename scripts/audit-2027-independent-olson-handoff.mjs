// Independent #1698 offline structural audit. No database/network access or writes.
// Fetch exact Git commit objects, then run from repo root:
// node scripts/audit-2027-independent-olson-handoff.mjs
import {execFileSync} from 'node:child_process';
const indexPin=["28e797ef1bcbd55dfd05e6e0ff27b356094145e7","docs/evaluation/source-proof/2027-olson-profile-integration-index-20261206.json","7afbf3657f8350e2bc0032783b2cd1e1fc91bdcf"],partPins=[
  [
    "28e797ef1bcbd55dfd05e6e0ff27b356094145e7",
    "docs/evaluation/source-proof/2027-olson-profile-floor-0-20261206.json",
    "71b47b5511ee2ab047c66ebd30de89e286ecc9b2"
  ],
  [
    "28e797ef1bcbd55dfd05e6e0ff27b356094145e7",
    "docs/evaluation/source-proof/2027-olson-profile-floor-1-20261206.json",
    "c744bcad38a8b2b874f3ec7978a297fcdf1188b6"
  ],
  [
    "28e797ef1bcbd55dfd05e6e0ff27b356094145e7",
    "docs/evaluation/source-proof/2027-olson-profile-floor-2-20261206.json",
    "9fc66e0f5e6f5086f71f3d558b430041b2abed11"
  ],
  [
    "28e797ef1bcbd55dfd05e6e0ff27b356094145e7",
    "docs/evaluation/source-proof/2027-olson-profile-floor-3-20261206.json",
    "e69b74eed1f41ea7cf22ed63b0a4cbe78427d11e"
  ],
  [
    "28e797ef1bcbd55dfd05e6e0ff27b356094145e7",
    "docs/evaluation/source-proof/2027-olson-profile-committee-20261206.json",
    "7b7844798643e38b8539794f9815f35d0935308a"
  ],
  [
    "28e797ef1bcbd55dfd05e6e0ff27b356094145e7",
    "docs/evaluation/source-proof/2027-olson-profile-nonchoices-20261206.json",
    "306b450783239385aea9a1368584385c1ff8ee78"
  ]
];
function readPin([commit,path,sha]){const ref=commit+':'+path;if(execFileSync('git',['rev-parse',ref],{encoding:'utf8'}).trim()!==sha)throw Error('Git blob mismatch: '+path);return JSON.parse(execFileSync('git',['show',ref],{encoding:'utf8',maxBuffer:16*1024*1024}));}
function auditOlson(i,parts){
 const a=(ok,m)=>{if(!ok)throw Error("Audit invariant: "+m)},unique=xs=>new Set(xs).size===xs.length,sha=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
 const f=parts.slice(0,4).flatMap(x=>x.rows),c=parts[4].rows,n=parts[5].rows,all=[...f,...c,...n],jm=new Map(i.journals.map(x=>[x.sourceUrl,x]));
 a(parts.every(x=>x.lrlId==="15701"&&x.servingEligible===false&&x.canonicalWriteAllowed===false&&x.modelWeight===0),"partition scope/safety");
 a(jm.size===i.summary.journalInventory&&jm.size===i.journals.length&&unique(all.map(x=>x.eventKey)),"unique journal/event keys");
 a(f.length===i.summary.namedFloorChoices&&c.length===i.summary.committeeNamedDecisions&&n.length===i.summary.noNamedChoiceMarkers&&f.length+c.length===i.summary.totalNamedDecisions&&f.length+n.length===i.summary.observedFloorMarkers,"marker accounting");
 for(const x of all){let j=jm.get(x.sourceUrl);a(j&&x.bodySha256===j.bodySha256&&x.bodyBytes===j.bodyBytes&&x.date===j.date&&x.journalNumber===j.journalNumber&&x.originalRetained===j.originalRetained&&x.servingEligible===false&&sha(x.bodySha256)&&sha(x.listProofSha256)&&x.firstPdfPage<=x.lastPdfPage&&x.firstPrintedPage<=x.lastPrintedPage,"journal source binding");}
 a(f.every(x=>["yea","nay"].includes(x.choice)&&x.lrlId==="15701"&&x.historicalDistrict==="55"&&x.historicalOffice==="Michigan House"&&x.historicalParty==="R"&&x.question&&x.outcome&&sha(x.questionContextSha256)),"floor identity/choice/question");
 a(c.every(x=>["yea","nay"].includes(x.choice)&&x.lrlId==="15701"&&x.historicalOffice==="Michigan House"&&x.reportedDate===x.date&&x.meetingDate===null&&x.question&&x.outcome),"committee date/context distinction");
 a(n.every(x=>x.choice===null),"no named choice is not a vote");
 for(const j of i.journals)a(j.namedFloor===f.filter(x=>x.sourceUrl===j.sourceUrl).length&&j.committeeChoices===c.filter(x=>x.sourceUrl===j.sourceUrl).length&&j.noNamedChoiceMarkers===n.filter(x=>x.sourceUrl===j.sourceUrl).length,"per-journal totals");
 const q=i.journals.filter(j=>!j.originalRetained&&j.namedFloor+j.committeeChoices>0);
 a(q.length===i.archiveQueue.length&&unique(i.archiveQueue.map(x=>x.sourceUrl))&&i.archiveQueue.every(x=>q.some(j=>j.sourceUrl===x.sourceUrl&&j.bodySha256===x.bodySha256&&j.bodyBytes===x.bodyBytes&&j.namedFloor===x.namedFloor&&j.committeeChoices===x.committeeChoices)),"archive queue");
 a(f.filter(x=>x.originalRetained).length===i.summary.retainedSourceFloorChoices&&c.filter(x=>x.originalRetained).length===i.summary.retainedSourceCommitteeChoices&&i.summary.admittedChoices===0,"retained source not admission");
 return {journals:jm.size,floor:f.length,committee:c.length,nonchoices:n.length,retainedJournals:i.journals.filter(x=>x.originalRetained).length,retainedFloor:f.filter(x=>x.originalRetained).length,retainedCommittee:c.filter(x=>x.originalRetained).length,additionalOriginals:q.length,qualification:"Structural source-reference audit, not a fresh publisher/source-byte replay or admission."};
}
function negativeOlson(i,p){
 const cases=[["omission inferred nay",p[5].rows[0],"choice","nay"],["source digest substitution",p[0].rows[0],"bodySha256","0".repeat(64)],["meeting date inferred",p[4].rows[0],"meetingDate",p[4].rows[0].date],["admission overclaim",i.summary,"admittedChoices",1]];
 let passed=[];for(const [name,obj,k,v] of cases){let old=obj[k];obj[k]=v;let ok=false;try{auditOlson(i,p)}catch(e){ok=String(e).includes("Audit invariant:")}finally{obj[k]=old}if(!ok)throw Error("Negative check failed: "+name);passed.push(name);}return passed;
}
const i=readPin(indexPin),p=partPins.map(readPin);console.log(JSON.stringify({result:auditOlson(i,p),negativeChecks:negativeOlson(i,p)},null,2));

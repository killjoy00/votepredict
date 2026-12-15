// Independent #1698 offline structural audit. No database, network, credentials, or writes.
// Fetch the exact pinned Git commit objects before running from repo root.
// node scripts/audit-2027-independent-minnesota-handoff.mjs
import {execFileSync} from 'node:child_process';
const indexPin=["c172e1a1e14e25c702d6f0bc23319fbaf3fae01b","docs/evaluation/source-proof/2027-minnesota-routed-journal-crossmatch-index-20261206.json","8eee80884369dce6f081f371b8d4bf5fa8fc190c"], baselinePin=["1f5ec9fa8f97ee8f29085de8d37718ad69fb5251","docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json","f1aef9720af6e05e3a5eb3df6d487a042cb90376"];
function readPin([commit,path,sha]){const ref=commit+':'+path; if(execFileSync('git',['rev-parse',ref],{encoding:'utf8'}).trim()!==sha)throw Error('Git blob mismatch: '+path);return JSON.parse(execFileSync('git',['show',ref],{encoding:'utf8',maxBuffer:16*1024*1024}));}
function auditMN(i,b,parts){
 const assert=(v,m)=>{if(!v)throw Error("Audit invariant: "+m)},sha=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s),unique=x=>new Set(x).size===x.length,key=x=>x.lrlId+":"+x.eventKey;
 const shards=parts.flatMap(x=>x.shards),sources=shards.flatMap(x=>x.sources),holds=shards.flatMap(x=>x.holds),rows=shards.flatMap(x=>x.rows),holdKeys=holds.flatMap(x=>x.targets),keys=[...rows.map(key),...holdKeys],sm=new Map(sources.map(x=>[x.sourceUrl,x]));
 assert(shards.length===i.shards.length&&unique(shards.map(x=>x.summary.shard)),"shard inventory");
 assert(unique([...sources.map(x=>x.sourceUrl),...holds.map(x=>x.sourceUrl)])&&sources.length===i.summary.parsed&&holds.length===i.summary.held&&sources.length+holds.length===i.summary.sourceCount,"source inventory");
 assert(unique(keys)&&keys.length===i.summary.targetCount&&keys.length+i.additionalManualPdfRoutes===i.fullCandidateDenominator,"disjoint candidate accounting");
 assert(rows.every(x=>["15393","15524","15496"].includes(x.lrlId)&&x.originalRetained===false&&x.servingEligible===false&&x.canonicalWriteAllowed===false&&x.modelWeight===0),"candidate safety/scope");
 for(const s of shards)assert(s.summary.parsed===s.sources.length&&s.summary.held===s.holds.length&&s.summary.matched===s.rows.filter(x=>x.status==="strict_machine_question_outcome_candidate").length&&s.summary.targetCount===s.rows.length+s.holds.reduce((n,h)=>n+h.targets.length,0),"shard counts");
 for(const [k,v] of Object.entries(i.states))assert(rows.filter(x=>x.status===k).length===v,"state "+k);
 for(const [k,v] of Object.entries(i.heldChoiceReasons))assert(holds.filter(x=>x.state===k).reduce((n,h)=>n+h.targets.length,0)===v,"hold "+k);
 const strict=rows.filter(x=>x.status==="strict_machine_question_outcome_candidate");
 assert(strict.length===i.summary.matched&&keys.length-strict.length===i.summary.unmatched,"candidate summary");
 for(const s of sources)assert(s.targetCount===rows.filter(x=>x.journalSourceUrl===s.sourceUrl).length&&s.matched===strict.filter(x=>x.journalSourceUrl===s.sourceUrl).length&&s.rawBodyRetained===false&&s.servingEligible===false,"source counts/safety");
 assert(holds.every(h=>h.rawBodyRetained===false),"held sources not retained");
 for(const x of strict){const s=sm.get(x.journalSourceUrl);assert(s&&s.bodySha256===x.journalBodySha256&&s.bodyBytes===x.journalBodyBytes&&sha(x.journalBodySha256)&&sha(x.namedListSha256)&&sha(x.journalContextSha256)&&!!x.question&&!!x.outcome&&x.firstPrintedPage<=x.lastPrintedPage&&["yea","nay"].includes(x.choice)&&x.independentSemanticReviewRequired===true,"strict candidate source/context binding");}
 const baseline=new Map([...b.receiptDocuments,...b.canonicalDocuments].flatMap(d=>d.votes.map(v=>[(v.lrlId??d.lrlId)+":"+v.eventKey,{d,v}])));
 assert(baseline.size===533,"prior choice denominator");
 const missing=strict.filter(x=>!sha(x.detailBodySha256)),linked=missing.filter(x=>baseline.has(key(x)));
 assert(linked.every(x=>{const q=baseline.get(key(x));return sha(q.d.oldBodySha)&&q.v.choice===x.choice&&q.v.yeas===x.yeas&&q.v.nays===x.nays&&q.v.date===x.detailDate}),"legacy detail pin recovery");
 return {distinctKeys:keys.length,strictCandidates:strict.length,unmatched:rows.length-strict.length,held:holdKeys.length,additionalManualRoutes:i.additionalManualPdfRoutes,missingDetailPins:missing.length,linkedToBaseline:linked.length,unlinkedDetailPins:missing.length-linked.length,qualification:"Machine candidates; not original replay or admission."};
}
function negativeMN(i,b,p){
 let x=p[0].shards[0].rows.find(x=>x.status==="strict_machine_question_outcome_candidate"),cases=[["serving flag",x,"servingEligible",true],["journal digest",x,"journalBodySha256","0".repeat(64)],["duplicate key",p[0].shards[0].rows[1],"eventKey",p[0].shards[0].rows[0].eventKey]];
 let results=[];for(const [name,obj,k,value] of cases){let old=obj[k];obj[k]=value;let ok=false;try{auditMN(i,b,p)}catch(e){ok=String(e).includes("Audit invariant:")}finally{obj[k]=old}if(!ok)throw Error("Negative check failed: "+name);results.push(name);}return results;
}
const index=readPin(indexPin),baseline=readPin(baselinePin),parts=index.files.map(p=>readPin([indexPin[0],p.path,p.blobSha]));
console.log(JSON.stringify({result:auditMN(index,baseline,parts),negativeChecks:negativeMN(index,baseline,parts)},null,2));

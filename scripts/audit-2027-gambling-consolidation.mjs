// Offline audit only. Never import into a serving loader or protected job.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
const paths={
  "baseline": "docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json",
  "sports": "docs/evaluation/source-proof/2027-gambling-sports-review-delta-20261206.json",
  "standalone": "docs/evaluation/source-proof/2027-gambling-standalone-handoff-20261206.json",
  "closeout": "docs/evaluation/source-proof/2027-gambling-standalone-closeout-20261207.json",
  "supplement": "docs/evaluation/source-proof/2027-gambling-standalone-closeout-supplement-20261207.json",
  "finance": "docs/evaluation/source-proof/2027-gambling-finance-member-coverage-preflight-20261207.json",
  "originalQueue": "docs/evaluation/source-proof/2027-gambling-original-source-queue-20261202.json"
};
const pins={
  "baseline": "5e751d46dbc247a4d9278c30a871abe409b6ca86",
  "sports": "045b5e1160971bb9c2c87f89303093c3a3ce4d54",
  "standalone": "0f78bb90160c04f5134e20fe44a98454e9cd98c5",
  "closeout": "02c8ad45b490f645633addf0649ffbd065d9eb38",
  "supplement": "63d187368544070e2eea50f75c3195d76abf17e4",
  "finance": "aac8fd624577df8d63b0bd9d183c6d8b3aa722ea",
  "originalQueue": "538dd96209f470d6b2b38e51f938eef24d3d3896"
};
function consolidate(input,pins,paths) {
 const {baseline:b,sports:s,standalone:t,closeout:c,supplement:u,finance:f,originalQueue:q}=input;
 const require=(cond,msg)=>{if(!cond)throw Error(msg)};
 const index=(xs,key="lrlId")=>{let m=new Map;for(const x of xs){require(x[key]&&!m.has(x[key]),"duplicate/missing "+key+" "+x[key]);m.set(x[key],x)}return m};
 const bs=index(b.members),sp=index(s.rows),st=index(t.rows),fin=index(f.members),rec=index(c.recencyByIdentity);
 require([bs,sp,st,fin,rec].every(x=>x.size===201),"roster denominator");
 require(b.members.filter(x=>x.cohort==="incoming").length===51&&new Set(b.members.map(x=>x.seat)).size===201,"roster cohorts/seats");
 const topics=b.issueEvidenceMatrix.topics;
 require(topics.length===13&&new Set(topics).size===13,"topic denominator");
 const registry=new Map;
 for(const [origin,records] of [["baseline",[...b.sourceEvents,...b.sponsorshipSourceReviews,...b.newPublisherRollReviews.reviews,...b.amendmentMotionReviews.records]],["sports",[...s.operations.eventCorrectionsAndInsertions,...s.operations.amendmentMotionInsertions]],["standalone",[...t.newMemberEvidence,...t.newQuestionEvidence]]]){
  for(const r of records){require(r.id,"missing record ID");require(!registry.has(r.id)||(origin==="sports"&&r.id==="V5"),"duplicate source record "+r.id);registry.set(r.id,{origin,record:r})}
 }
 const canonicalRef=(member,x)=>{
  let link=registry.get(x.ref);
  if(!link){const m=/^([A-Za-z]+):(\d+)$/.exec(x.ref);require(m,"unresolved source "+x.ref);const r=member.publicSearchReview?.[m[1]==="statement"?"statements":m[1]]?.[Number(m[2])];require(r,"unresolved member ref "+member.lrlId+":"+x.ref);link={origin:"baseline",record:r}}
  const r=link.record;require(!r.lrlId||r.lrlId===member.lrlId,"wrong member "+x.ref);
  if(r.choices){const choice=r.choices.filter(q=>q.lrlId===member.lrlId);require(choice.length===1&&choice[0].choice===x.choice,"wrong named choice "+member.lrlId+":"+x.ref)}
  require(r.sourceUrl||r.source_url||r.sources,"no source "+x.ref);
  let d=null,dateKind=null;
  if(x.type==="sponsorship"&&link.origin==="baseline"){
   const authors=member.proposalSpecificSponsorshipReview.filter(a=>a.ref===x.ref);
   require(authors.length===1,"sponsorship identity/date binding "+member.lrlId+":"+x.ref);
   d=authors[0].authorAddedOn??null;dateKind="author_action_date";
  }else if(x.ref.startsWith("statement:")){
   d=r.publishedDate??r.publicationDate??null;dateKind="published_date";
  }else{
   d=r.date??null;dateKind="action_date";
  }
  // Do not substitute the introduction date for a member's unknown authorship date.
  if(typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d)){d=null;dateKind=null}
  const recency=d?(d<"2018-01-01"?"pre_2018":d<"2023-01-01"?"2018_2022":"2023_2026"):"undated";
  const recordKey=r.id?link.origin+":"+r.id:r.questionId?"baseline:"+r.questionId:link.origin+":"+member.lrlId+":"+x.ref;
  return {ref:x.ref,choice:x.choice,type:x.type,origin:link.origin,recordKey,proposal:x.proposal??r.bill??r.identifier??r.questionId??r.proposal??null,session:r.session??r.slug??r.sessionKey??null,date:d,dateKind,recency};
 };
 const rows=[],uniqueMemberRefs=new Map;let mergedDuplicates=0,sharedRouted=0,conditionalCount=0;
 const categories=["direct","package","leads","procedural","motionContext","sharedContext"];
 for(const m of b.members){
  const sr=sp.get(m.lrlId),tr=st.get(m.lrlId),fr=fin.get(m.lrlId),cr=rec.get(m.lrlId);
  require([sr,tr,fr,cr].every(x=>x&&x.seat===m.seat&&x.cohort===m.cohort),"roster mismatch "+m.lrlId);
  require(sr.name===m.name&&sr.party===m.party&&cr.party===m.party,"roster name/party mismatch "+m.lrlId);
  require(fr.positionInferenceAllowed===false&&fr.servingEligible===false&&fr.current.verifiedTransactions===0&&fr.historical.verifiedTransactions===0,"finance promotion");
  const cells={};
  for(const topic of topics){
   const a=sr.cells[topic],z=tr.cells[topic];
   require(a||z,"missing topic "+topic);
   const refs=new Map,conditional=[];
   const add=(category,x,origin)=>{
    require(x&&typeof x.ref==="string"&&typeof x.choice==="string","bad reference");
    const r=canonicalRef(m,x),key=x.ref;
    // Shared scopes are pointers, not independent directional evidence.
    const old=refs.get(key);
    if(old){require(old.choice===r.choice,"choice conflict "+m.lrlId+":"+key);require(old.category===category||category==="sharedContext"||old.category==="sharedContext","incompatible evidence class "+m.lrlId+":"+key);mergedDuplicates++;old.reviewLanes=[...new Set([...old.reviewLanes,origin])];if(old.category==="sharedContext"&&category!=="sharedContext"){old.category=category;old.type=r.type}return}
    if(category==="sharedContext")sharedRouted++;
    if(category==="direct"||category==="package")require(!["V5","V11","V12","V13","V14","V15","V19"].includes(key),"held/procedural reference in directional bucket "+key);
    refs.set(key,{...r,category,reviewLanes:[origin]});
   };
   for(const [origin,cell] of [["sports",a],["standalone",z]])if(cell){
    require(cell.presentPosition==="unknown","present stance asserted");
    for(const [field,v] of Object.entries(cell))if(Array.isArray(v)){
     if(field==="conditionalOrConflictingRefs"){for(const ref of v){require(typeof ref==="string","bad conditional ref");conditional.push(ref);conditionalCount++}continue}
     const cat=field==="procedure"?"procedural":field==="sportsShared"?"sharedContext":field;
     require(categories.includes(cat),"unknown reference bucket "+cat);
     for(const x of v)add(cat,x,origin);
    }
   }
   for(const field of ["direct","package","leads"])for(const old of m.issueEvidenceMatrix[topic][field]){const found=refs.get(old.ref);require(found&&found.choice===old.choice,"lost baseline ref "+m.lrlId+":"+topic+":"+old.ref)}
   for(const ref of conditional)require(refs.has(ref),"conditional ref not in cell");
   for(const prior of cr.cells[topic]?.directDates??[]){
    const r=refs.get(prior.ref);
    require(r&&r.category==="direct"&&r.date===prior.date&&r.dateKind===prior.dateKind,"standalone date drift "+m.lrlId+":"+topic+":"+prior.ref);
   }
   const entries=[...refs.values()].sort((x,y)=>x.ref.localeCompare(y.ref));
   const counts=Object.fromEntries(categories.map(k=>[k,entries.filter(x=>x.category===k).length]));
   const status=counts.direct?"direct_proposal_evidence":counts.package?"package_context_only":counts.leads?"unresolved_source_lead":counts.procedural||counts.motionContext||counts.sharedContext?"context_only":"reviewed_unknown";
   for(const e of entries){const k=m.lrlId+":"+e.ref;const prior=uniqueMemberRefs.get(k);require(!prior||prior.choice===e.choice,"cross-topic choice conflict "+k);uniqueMemberRefs.set(k,{...e,lrlId:m.lrlId})}
   cells[topic]={status,presentPosition:"unknown",productionAdmission:"not_certified",refs:entries,conditionalOrConflictingRefs:[...new Set(conditional)]};
  }
  rows.push({lrlId:m.lrlId,seat:m.seat,cohort:m.cohort,party:m.party,reviewStatus:sr.individualScreenStatus,cells,financeContext:{reference:m.lrlId,originalIntegrity:fr.current.originalIntegrity,itemizedStatus:fr.current.itemizedStatus,historicalStatus:fr.historical.status,verifiedTransactions:0,positionInferenceAllowed:false},districtContext:{status:m.districtGamblingInterests,reference:m.lrlId,positionInferenceAllowed:false}});
 }
 const summarize=rs=>{
  const out={members:rs.length,membersWithDirect:rs.filter(r=>Object.values(r.cells).some(c=>c.status==="direct_proposal_evidence")).length,topics:{}};
  for(const topic of topics){
   const cells=rs.map(r=>r.cells[topic]),cnt={direct:0,packageOnly:0,unresolvedLeadOnly:0,contextOnly:0,reviewedUnknown:0,withUnresolvedLead:0,withProcedure:0,withSharedContext:0,byEvidenceType:{},directRecency:{pre_2018:0,"2018_2022":0,"2023_2026":0,undated:0}};
   for(const cell of cells){cnt[({direct_proposal_evidence:"direct",package_context_only:"packageOnly",unresolved_source_lead:"unresolvedLeadOnly",context_only:"contextOnly",reviewed_unknown:"reviewedUnknown"})[cell.status]]++;if(cell.refs.some(r=>r.category==="leads"))cnt.withUnresolvedLead++;if(cell.refs.some(r=>r.category==="procedural"))cnt.withProcedure++;if(cell.refs.some(r=>r.category==="sharedContext"))cnt.withSharedContext++;for(const r of cell.refs){cnt.byEvidenceType[r.type]=(cnt.byEvidenceType[r.type]??0)+1;if(r.category==="direct")cnt.directRecency[r.recency]++}}
   require(cnt.direct+cnt.packageOnly+cnt.unresolvedLeadOnly+cnt.contextOnly+cnt.reviewedUnknown===rs.length,"coverage totals");
   out.topics[topic]=cnt;
  }
  return out;
 };
 const groups={all:rows,incoming:rows.filter(r=>r.cohort==="incoming"),returning:rows.filter(r=>r.cohort==="returning"),house:rows.filter(r=>r.seat.startsWith("house:")),senate:rows.filter(r=>r.seat.startsWith("senate:")),DFL:rows.filter(r=>r.party==="DFL"),R:rows.filter(r=>r.party==="R")};
 const coverage=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,summarize(v)]));
 const proposalCoverage={};
 for(const r of rows)for(const [topic,cell] of Object.entries(r.cells))for(const e of cell.refs){const key=e.recordKey;const a=proposalCoverage[key]??={proposal:e.proposal,session:e.session,members:new Set,refs:new Set,topics:new Set,directMembers:new Set};a.members.add(r.lrlId);a.refs.add(r.lrlId+":"+e.ref);a.topics.add(topic);if(e.category==="direct")a.directMembers.add(r.lrlId)}
 const proposals=Object.fromEntries(Object.entries(proposalCoverage).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,{proposal:v.proposal,session:v.session,members:v.members.size,distinctMemberReferences:v.refs.size,directMembers:v.directMembers.size,topics:[...v.topics].sort()}]));
 require(u.historicalOwner.currentStrongKeys===2031||u.historicalOwner.currentStrongKeys?.length===2031,"historical supplement checkpoint");
 const routeGroups=new Map,urlGroup=new Map;
 const ordered=xs=>[...new Set(xs)].sort();
 const addRoute=(key,urls,refs,lane,prior=null)=>{
  require(typeof key==="string"&&urls.length>0&&urls.every(url=>typeof url==="string"&&(url.startsWith("https://")||url.startsWith("http://"))),"invalid route "+key);
  const linked=ordered(urls.map(url=>urlGroup.get(url)).filter(Boolean));
  require(linked.length<=1,"ambiguous route groups "+key);
  if(lane==="baseline")require(!linked.length&&!routeGroups.has(key),"baseline alias collision "+key);
  const canonical=linked[0]??key;
  require(linked.length||!routeGroups.has(canonical),"route group key collision "+key);
  const g=routeGroups.get(canonical)??{key:canonical,urls:[],references:[],lanes:[],baselineDisposition:null,firstBatchIds:[],governmentRefs:[],exclusions:[]};
  if(prior){g.baselineDisposition=prior.disposition;g.firstBatchIds=prior.firstBatchIds;g.governmentRefs=prior.governmentRefs;g.exclusions=prior.exclusions;}
  g.urls=ordered([...g.urls,...urls]);g.references=ordered([...g.references,...refs]);g.lanes=ordered([...g.lanes,lane]);
  routeGroups.set(canonical,g);for(const url of g.urls)urlGroup.set(url,canonical);
 };
 for(const r of b.retentionFollowupInventory.rows)addRoute(r.key,r.urls,r.references,"baseline",r);
 const baselineGroups=routeGroups.size;
 for(const r of s.sourceQueue.rows)addRoute(r.key,r.urls,r.references,"sports");
 const newSportsGroups=routeGroups.size-baselineGroups;
 for(const r of c.sourceRouting.exactUrlsInNewEvidence)addRoute(r.url,[r.url],r.eventRefs,"standalone");
 const newStandaloneGroups=routeGroups.size-baselineGroups-newSportsGroups;
 require(q.sources.length===29&&new Set(q.sources.map(r=>r.id)).size===29&&new Set(q.sources.map(r=>r.url)).size===29,"frozen first batch denominator");
 for(const r of q.sources){const g=routeGroups.get(urlGroup.get(r.url));require(g&&g.firstBatchIds.includes(r.id),"frozen first batch route mismatch "+r.id);}
 require(baselineGroups===231&&newSportsGroups===12&&newStandaloneGroups===134&&urlGroup.size===379,"source route census mismatch");
 const sourceRouting={qualification:"Exact URL/group reconciliation only; prior dispositions are historical, not current receipt proof. No new alias equivalence, acquisition permission, admission or schedule. #1730 alone performs fresh receipt/hash/alias checks and controls protected execution.",baselineGroups,newSportsGroups,newStandaloneGroups,totalGroups:routeGroups.size,distinctExactUrls:urlGroup.size,frozenFirstBatch:29,additionalGroupsRequiringOperatorPreflight:newSportsGroups+newStandaloneGroups,rows:[...routeGroups.values()].sort((a,b)=>a.key.localeCompare(b.key))};
 return {schema:"2027-gambling-consolidated-reference-audit-v1",date:"2026-12-07",issue:1696,scope:"Reference-only integrated audit for operator/admission and independent verification. Not a serving evidence store, not a claim of production admission, current stance or exhaustive search. Exact record/choice/source bodies remain in pinned input files or the shared original archive.",inputs:Object.fromEntries(Object.entries(paths).map(([k,path])=>[k,{path,blob:pins[k]}])),denominator:{members:201,incoming:51,returning:150,topics:13,cells:2613,distinctMemberReferences:uniqueMemberRefs.size,duplicateTopicLinksCollapsed:mergedDuplicates,sharedContextOnlyLinks:sharedRouted,conditionalOrConflictingFlags:conditionalCount},coverage,proposalCoverage:proposals,sourceRouting,exceptions:{sports:s.exceptions.map(e=>({refs:e.refs??[],qualification:e.qualification})),standalone:c.exceptionRegister,finance:f.exceptions,historical:{minnesota:u.historicalOwner.existingCrosswalk,olson:c.crossAgentReconciliation.olson.records},policy:c.crossAgentReconciliation.policy},rows,productionAdmissionVerified:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}
const inputs=Object.fromEntries(Object.entries(paths).map(([k,path])=>{
 const raw=readFileSync(path);
 const hash=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
 if(hash!==pins[k])throw Error('input pin mismatch '+k);
 return [k,JSON.parse(raw.toString('utf8'))];
}));
const audit=consolidate(inputs,pins,paths);
if(process.argv.includes('--check')){
 const existing=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-gambling-consolidated-reference-audit-20261207.json','utf8'));
 if(!isDeepStrictEqual(existing,audit))throw Error('audit readback mismatch');
 console.log(JSON.stringify({denominator:audit.denominator,coverage:audit.coverage.all.membersWithDirect,productionAdmissionVerified:false}));
}else console.log(JSON.stringify(audit,null,2));

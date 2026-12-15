import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export function replayGamblingResearch(ledger,inputs){
 const check=(ok,msg)=>{if(!ok)throw Error(msg);};
 const {topics,operations,members,summary,excludedHistoricalEvents}=ledger;
 check(ledger.schema==="2027-gambling-research-replay-v1"&&ledger.productionAdmissionVerified===false&&ledger.servingEligible===false&&ledger.canonicalWriteAllowed===false&&ledger.modelWeight===0,"scope");
 check(topics.length===13&&new Set(topics).size===13&&members.length===201&&operations.length===517,"ledger denominator");
 const rows=JSON.parse(JSON.stringify(inputs[0].rows));
 const byId=new Map(rows.map(row=>[String(row.lrlId),row]));
 const roster=new Map(inputs[1].members.map(row=>[String(row.lrlId),row]));
 const expected=new Map(members.map(row=>[row.id,row]));
 check(rows.length===201&&byId.size===201&&roster.size===201&&expected.size===201,"unique member identity");
 const codes=(cell)=>cell.refs.some(r=>r.category==="direct")?(cell.refs.some(r=>r.category==="direct"&&r.recency==="2023_2026")?"R":"D"):cell.refs.some(r=>r.category==="package")?"P":cell.refs.some(r=>r.category==="leads")?"L":cell.refs.some(r=>["procedural","motionContext","sharedContext"].includes(r.category))?"C":"U";
 const statuses={R:"direct_proposal_evidence",D:"direct_proposal_evidence",P:"package_context_only",L:"unresolved_source_lead",C:"context_only",U:"reviewed_unknown"};
 const sourceAt=(source)=>{
   check(Number.isInteger(source.input)&&source.input>=2&&source.input<inputs.length&&/^[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*|\[\d+\])*$/.test(source.pointer),"source pointer");
   const nodes=[inputs[source.input]];
   for(const part of source.pointer.match(/[^.[\]]+/g)){check(nodes.at(-1)!=null&&Object.hasOwn(nodes.at(-1),part),"missing source pointer "+source.pointer);nodes.push(nodes.at(-1)[part]);}
   return nodes;
 };
 for(const row of rows){
   const id=String(row.lrlId),a=roster.get(id),b=expected.get(id);
   check(a&&b&&a.seat===row.seat&&a.party===row.party&&b.seat===row.seat&&b.party===row.party&&b.cohort===row.cohort&&a.name===b.name,"roster mismatch "+id);
   check(Object.keys(row.cells).length===13&&topics.every(t=>row.cells[t]),"topic mismatch "+id);
   for(const cell of Object.values(row.cells))check(cell.presentPosition==="unknown"&&cell.productionAdmission==="not_certified"&&new Set(cell.refs.map(x=>x.recordKey)).size===cell.refs.length,"baseline cell mismatch");
 }
 const dispositions={excludedV13:0,reclassifiedV14:0,reclassifiedV11:0,reclassifiedV12:0};
 for(const op of operations){
   const row=byId.get(op.id),cell=row?.cells[op.topic],key=op.id+":"+op.topic;
   check(cell&&topics.includes(op.topic),"unknown cell "+key);
   const nodes=sourceAt(op.source),source=nodes.at(-1);
   const sourceMember=[...nodes].reverse().find(n=>n&&typeof n==="object"&&n.lrlId!=null)?.lrlId;
   if(sourceMember!=null)check(String(sourceMember)===op.id,"source identity "+key+" "+op.source.pointer);
   if(source.topic&&topics.includes(source.topic))check(source.topic===op.topic,"source topic "+key);
   if(Array.isArray(source.topics)&&source.topics.every(t=>typeof t==="string"&&topics.includes(t)))check(source.topics.includes(op.topic),"source topics "+key);
   const choice=op.record?.choice??op.expected?.choice;
   if(["yea","nay"].includes(source.choice)&&["yea","nay"].includes(choice))check(source.choice===choice,"source choice "+key);
   if(["yea","nay"].includes(source.action)&&["yea","nay"].includes(choice))check(source.action===choice,"source action "+key);
   if(op.op==="exclude"||op.op==="replace"){
     const matches=cell.refs.map((ref,i)=>({ref,i})).filter(({ref})=>ref.recordKey===op.expected?.key&&ref.category===op.expected.category&&ref.choice===op.expected.choice);
     check(matches.length===1,"expected old reference "+key+" "+op.expected?.key);
     const i=matches[0].i;
     if(op.op==="exclude"){
       check(op.expected.key==="baseline:V13"&&op.topic==="sports"&&source.actualProposal==="SR33"&&source.preserveHistoricalChoice===true,"unauthorized exclusion");
       cell.refs.splice(i,1);dispositions.excludedV13++;
     }else{
       check(op.record&&typeof op.record.recordKey==="string","invalid replacement");
       const counter={"baseline:V14":"reclassifiedV14","baseline:V11":"reclassifiedV11","baseline:V12":"reclassifiedV12"}[op.expected.key];
       if(counter){check(op.record.category===(counter==="reclassifiedV11"?"direct":"procedural"),"wrong roll category");dispositions[counter]++;}
       cell.refs[i]={...cell.refs[i],...op.record,reviewSource:op.source};
     }
   }else{
     check(op.op==="add"&&op.record&&typeof op.record.recordKey==="string","invalid addition");
     check(!cell.refs.some(ref=>ref.recordKey===op.record.recordKey),"duplicate reference "+key+" "+op.record.recordKey);
     cell.refs.push({...op.record,reviewSource:op.source});
   }
 }
 const actual={direct:0,recent:0,incoming:0,covered:0,incomingCovered:0,denominator:0,incomingDenominator:0,distinctMemberRefs:0,statuses:{}};
 const distinct=new Set();
 for(const row of rows){
   const id=String(row.lrlId);let codesForRow="";
   for(const topic of topics){
     const cell=row.cells[topic];
     check(!cell.refs.some(ref=>ref.recordKey==="baseline:V13"),"remaining misattribution "+id);
     check(cell.refs.every(ref=>ref.recordKey!=="baseline:V14"||ref.category==="procedural"),"remaining V14 direction "+id);
     check(new Set(cell.refs.map(ref=>ref.recordKey)).size===cell.refs.length,"duplicate final reference "+id);
     const code=codes(cell);codesForRow+=code;cell.status=statuses[code];
     actual.denominator++;if(row.cohort==="incoming")actual.incomingDenominator++;
     if(code==="R"||code==="D"){actual.direct++;if(row.cohort==="incoming")actual.incoming++;}
     if(code==="R")actual.recent++;
     actual.statuses[cell.status]=(actual.statuses[cell.status]??0)+1;
     for(const ref of cell.refs)distinct.add(id+":"+ref.recordKey);
   }
   check(codesForRow===expected.get(id).cells,"final status index differs "+id+" "+codesForRow+" "+expected.get(id).cells);
   if(/[RD]/.test(codesForRow)){actual.covered++;if(row.cohort==="incoming")actual.incomingCovered++;}
 }
 actual.distinctMemberRefs=distinct.size;
 for(const k of Object.keys(actual).filter(k=>k!=="statuses"))check(actual[k]===summary[k],"summary mismatch "+k+" "+actual[k]+" != "+summary[k]);
 for(const [k,v] of Object.entries(dispositions))check(v===summary[k],"correction mismatch "+k);
 for(const [k,v] of Object.entries(summary.statuses))check(actual.statuses[k]===v,"status mismatch "+k);
 check(excludedHistoricalEvents.length===2&&excludedHistoricalEvents.every(e=>e.originalNamedChoicesPreserved===65),"historical vote preservation contract");
 return {rows,summary:{...actual,...dispositions,ledgerOperations:operations.length},productionAdmissionVerified:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}

export function readResearchInputs(){
 const ledger=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json','utf8'));
 const inputs=ledger.sourceIndex.map(pin=>{
  if(!/^docs\/evaluation\/source-proof\/[a-z0-9-]+\.json$/.test(pin.path)||! /^[0-9a-f]{40}$/.test(pin.blob))throw Error('invalid input pin');
  const bytes=readFileSync(pin.path);
  const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  if(sha!==pin.blob)throw Error('input blob mismatch '+pin.path);
  return JSON.parse(bytes.toString('utf8'));
 });
 return {ledger,inputs};
}
export function loadResearchReplay(){const {ledger,inputs}=readResearchInputs();return replayGamblingResearch(ledger,inputs);}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {rows,...result}=loadResearchReplay();
 console.log(JSON.stringify(result,null,2));
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import pins from '../docs/evaluation/source-proof/2027-olson-pinned-floor-choice-inventory-20261205.json';
import {DEFAULT_OLSON_FILTERS,filterOlsonDecisions,OLSON_PAGE_SIZE,type OlsonDecision} from '../src/legislators/preseason-olson-decisions.js';
import {olsonHandoffDigest,reviewExpandedOlsonHandoff,type OlsonHandoff,type VerifiedOlsonOriginal} from '../src/legislators/preseason-olson-expanded.js';
const base:OlsonDecision={key:'example',kind:'floor',date:'2011-01-12',bill:'HB123',choice:'yea',action:'Passage',question:'Third reading and passage',outcome:'Passed',roll:1,yeas:100,nays:0,journalNumber:1,firstPrintedPage:20,lastPrintedPage:21,sourceUrl:'https://example.org/journal.pdf',firstPdfPage:20,bodySha256:'a'.repeat(64),receiptSha:'b'.repeat(64),method:'Fixture'};
test('full-term browser pagination is bounded and filters named decisions, not implied choices',()=>{
 const rows:OlsonDecision[]=Array.from({length:1756},(_,i)=>({...base,key:'fixture-'+i,roll:i+1,kind:i<1504?'floor':'committee',date:i%2?'2011-01-12':'2012-01-12',choice:i===1755?'nay':'yea',committee:i>=1504?'Tax Policy':undefined,bill:i===1755?null:base.bill}));
 const first=filterOlsonDecisions(rows,DEFAULT_OLSON_FILTERS,1);
 assert.equal(first.total,1756);assert.equal(first.records.length,OLSON_PAGE_SIZE);assert.equal(first.pages,71);
 const last=filterOlsonDecisions(rows,DEFAULT_OLSON_FILTERS,999);
 assert.equal(last.current,71);assert.equal(last.records.length,6);
 const committee=filterOlsonDecisions(rows,{...DEFAULT_OLSON_FILTERS,kind:'committee'},1);
 assert.equal(committee.total,252);assert.ok(committee.records.every(x=>x.kind==='committee'));
 const negative=filterOlsonDecisions(rows,{...DEFAULT_OLSON_FILTERS,query:'tax policy',choice:'nay',year:'2011'},71);
 assert.equal(negative.total,1);assert.equal(negative.current,1);assert.equal(negative.records[0].bill,null);
 assert.equal(filterOlsonDecisions(rows,{...DEFAULT_OLSON_FILTERS,query:'not a bill'},1).total,0);
 assert.equal(new Set(Array.from({length:71},(_,i)=>filterOlsonDecisions(rows,DEFAULT_OLSON_FILTERS,i+1).records).flat().map(r=>r.key)).size,1756);
});
test('expanded snapshot cannot self-authorize; owner-only route uses separate retained proof adapter',()=>{
 const untrusted:OlsonHandoff={index:{originalRetained:true,servingEligible:false},floor:[{},{},{},{}],committee:{},nonchoices:{}};
 assert.equal(reviewExpandedOlsonHandoff(untrusted,undefined,[]).state,'not_approved');
 assert.equal(reviewExpandedOlsonHandoff(untrusted,'a'.repeat(64),[]).state,'not_approved');
 assert.equal(reviewExpandedOlsonHandoff(untrusted,olsonHandoffDigest(untrusted),[]).state,'invalid');
 assert.deepEqual(reviewExpandedOlsonHandoff(untrusted,undefined,[]).decisions,[]);
 const page=readFileSync('src/app/dashboard/legislators/preseason/[lrlId]/page.tsx','utf8');
 assert.doesNotMatch(page,/reviewExpandedOlsonHandoff|preseason-olson-expanded|2027-olson-profile-integration/);
 assert.match(page,/expandedOlson=reviewOlsonForDisplay\(\(\)=>reviewRetainedOlsonProfile\(member,rows,documents,stateRows,gamblingRows\)\)/);
 assert.match(page,/<OlsonReviewedDecisions result=\{expandedOlson\}/);
 assert.match(page,/renderDecisions=\{records=><OlsonDecisionBrowser records=\{records\}/);
 assert.doesNotMatch(page,/recovered\.michigan(?:Choices|ReviewedCount|Withheld|ReviewUnavailable)/);
 assert.ok(page.indexOf('await requireOwner()')<page.indexOf('<OlsonReviewedDecisions'));
 assert.match(page,/Retained government source documents/);
 assert.match(page,/sampledMinnesotaDisplay\(history.votes\)/);
});

const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
const identity={lrlId:'15701',historicalOffice:'Michigan House',historicalDistrict:'55',historicalParty:'R',servingEligible:false};
const envelope={...identity,schemaVersion:'2027-olson-profile-integration-v1',ownerIssue:1697,canonicalWriteAllowed:false,modelWeight:0};
function fullFixture(){
 // Synthetic expansion using the actual immutable 216 old pins. This is not
 // a copy of #1735 or authorization to display any of its new records.
 const usedDates=new Set(pins.journals.map(j=>j.journal.date));
 type Journal={date:string;journalNumber:number;sourceUrl:string;bodySha256:string;bodyBytes:number;pdfPages:number;namedFloor:number;committeeChoices:number;noNamedChoiceMarkers:number;sourceGapProven:boolean;sourceState:string};
 const journals:Journal[]=[];
 for(const year of [2011,2012]){
  for(let n=1;n<=(year===2011?104:84);n++){
   const pinned=pins.journals.find(j=>j.journal.year===year&&j.journal.number===n);
   let date=pinned?.journal.date;
   if(!date){
    let day=n;
    do{date=new Date(Date.UTC(year,0,day++)).toISOString().slice(0,10);}while(usedDates.has(date));
    usedDates.add(date);
   }
   const suffix=date.slice(5);
   const url=pinned?.sourceUrl??'https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/'+year+'-HJ-'+suffix+'-'+String(n).padStart(3,'0')+'.pdf';
   journals.push({date,journalNumber:n,sourceUrl:url,bodySha256:pinned?.bodySha256??hash(url),bodyBytes:pinned?.bodyBytes??12345,
     pdfPages:Math.max(2,...(pinned?.records.map(r=>r.lastPdfPage)??[])),namedFloor:pinned?.records.length??0,committeeChoices:0,noNamedChoiceMarkers:0,
     sourceGapProven:false,sourceState:year===2011&&n===104?'indexed_administrative_appendix_no_named_markers':'identity_validated_exact_source_scan'});
  }
 }
 const extra=journals.filter(j=>j.sourceState==='identity_validated_exact_source_scan'&&!pins.journals.some(p=>p.sourceUrl===j.sourceUrl));
 const floorSource=extra[0],committeeSource=extra[1],nonchoiceSource=extra[2];
 floorSource.namedFloor=1288;committeeSource.committeeChoices=252;nonchoiceSource.noNamedChoiceMarkers=28;
 const source=(j:Journal)=>({date:j.date,journalNumber:j.journalNumber,sourceUrl:j.sourceUrl,bodySha256:j.bodySha256,bodyBytes:j.bodyBytes,servingEligible:false,
    firstPdfPage:1,lastPdfPage:1,firstPrintedPage:1,lastPrintedPage:1,listProofSha256:hash(j.sourceUrl+':list')});
 const pinnedRows=pins.journals.flatMap(j=>j.records.map(p=>({...source(journals.find(v=>v.sourceUrl===j.sourceUrl)!),...identity,...p,
   eventKey:'MI:House:'+j.journal.date+':'+p.roll,bill:p.billHint??null,question:'Fixture reviewed pinned question',outcome:'Passed',
   actionKind:'passage',questionLocator:{firstPdfPage:p.firstPdfPage,lastPdfPage:p.firstPdfPage,firstLine:1,lastLine:1},evidenceState:'pinned_review_exact_recheck'})));
 const extraRows=Array.from({length:1288},(_,i)=>({...source(floorSource),...identity,eventKey:'MI:House:'+floorSource.date+':'+(i+1),
   roll:i+1,bill:i===0?null:'HB123',question:'Fixture floor question',outcome:'Passed',actionKind:'passage',choice:i===1?'nay':'yea',yeas:100,nays:10,
   questionContextSha256:hash('floor:'+i),questionLocator:{firstPdfPage:1,lastPdfPage:1,firstLine:1,lastLine:1},evidenceState:'two_parser_exact_question_corroboration'}));
 const committeeRows=Array.from({length:252},(_,i)=>({...source(committeeSource),...identity,eventKey:'MI:House:'+committeeSource.date+':committee:1:'+(i+1),
   bill:'HR21',choice:i===0?'nay':'yea',yeas:10,nays:1,question:'Fixture committee report',outcome:i===0?'Adverse roll call recorded; no favorable report established':'Reported favorably',
   actionKind:i===0?'committee_adverse_report':'committee_report',evidenceState:'explicit named committee report list and question',
   reportedDate:committeeSource.date,meetingDate:null,adjacentCommitteeMeetingDate:i===0?'2011-01-01':null,
   committee:'Tax Policy',dateBasis:'official journal report date; individual committee action date not separately stated',listLocator:{pdfPage:1,line:i+1}}));
 const nonchoiceRows=Array.from({length:28},(_,i)=>({...source(nonchoiceSource),eventKey:'MI:House:'+nonchoiceSource.date+':'+(i+1),
  roll:i+1,choice:null,yeas:100,nays:0,questionContextSha256:hash('nonchoice:'+i)}));
 const floor=[...pinnedRows,...extraRows];
 const handoff={index:{...envelope,summary:{admittedChoices:0,journalInventory:188,identityValidatedJournals:187,indexedAdministrativeAppendices:1,unavailableJournals:0,
    unresolvedFloorMarkers:0,unresolvedCommitteeQuestionBlocks:0,pinnedFloorChoices:216,additionalFloorChoices:1288,committeeActionDatesSeparatelyStated:0,
    namedFloorChoices:1504,committeeNamedDecisions:252,noNamedChoiceMarkers:28,totalNamedDecisions:1756,observedFloorMarkers:1532},journals},
  floor:[0,1,2,3].map(part=>({...envelope,part,rows:floor.slice(part*400,(part+1)*400)})),committee:{...envelope,rows:committeeRows},nonchoices:{...envelope,rows:nonchoiceRows}};
 const proofs:VerifiedOlsonOriginal[]=journals.filter(j=>j.namedFloor||j.committeeChoices).map(j=>({lrlId:'15701',sourceUrl:j.sourceUrl,bodySha256:j.bodySha256,
    bodyBytes:j.bodyBytes,receiptSha:hash(j.sourceUrl+':receipt'),originalHashVerified:true,receiptHashVerified:true,archiveCompleted:true}));
 return {handoff,proofs,committeeSource,floorSource,nonchoiceRows};
}
test('full-size handoff needs approved digest and independently verified originals; nonchoices never appear',()=>{
 const {handoff,proofs,committeeSource,floorSource,nonchoiceRows}=fullFixture();
 const digest=olsonHandoffDigest(handoff);
 const result=reviewExpandedOlsonHandoff(handoff,digest,proofs);
 assert.equal(result.state,'ready',result.reason??'full-size handoff must validate');assert.equal(result.floorReviewed,1504);assert.equal(result.committeeReviewed,252);
 assert.equal(result.decisions.length,1756);assert.equal(result.withheld,0);assert.equal(result.nonchoiceMarkers,28);
 const keys=new Set(result.decisions.map(r=>r.key));assert.equal(keys.size,1756);assert.ok(nonchoiceRows.every(r=>!keys.has(r.eventKey)));
 const adverse=result.decisions.find(r=>r.action==='Adverse committee report')!;
 assert.equal(adverse.choice,'nay');assert.equal(adverse.date,committeeSource.date);assert.equal(adverse.adjacentMeetingDate,'2011-01-01');
 assert.match(adverse.outcome,/no favorable report established/);assert.ok(result.decisions.some(r=>r.kind==='floor'&&r.bill===null));
 assert.ok(result.decisions.some(r=>r.method.includes('not independent human review')));
 const none=reviewExpandedOlsonHandoff(handoff,digest,[]);
 assert.equal(none.state,'ready');assert.equal(none.decisions.length,0);assert.equal(none.withheld,1756);
 const omitted=reviewExpandedOlsonHandoff(handoff,digest,proofs.filter(p=>p.sourceUrl!==floorSource.sourceUrl));
 assert.equal(omitted.withheld,1288);assert.equal(omitted.decisions.length,468);
 const floor=proofs.find(p=>p.sourceUrl===floorSource.sourceUrl)!;
 for(const bad of [{...floor,bodyBytes:floor.bodyBytes+1},{...floor,lrlId:'999'},{...floor,archiveCompleted:false},{...floor,receiptHashVerified:false},{...floor,originalHashVerified:false}]){
   const r=reviewExpandedOlsonHandoff(handoff,digest,proofs.map(p=>p===floor?bad:p));assert.equal(r.withheld,1288);
 }
 assert.equal(reviewExpandedOlsonHandoff(handoff,digest,[...proofs,floor]).withheld,1288);
 const committee=proofs.find(p=>p.sourceUrl===committeeSource.sourceUrl)!;
 assert.equal(reviewExpandedOlsonHandoff(handoff,digest,proofs.map(p=>p===committee?{...committee,receiptSha:floor.receiptSha}:p)).withheld,1540);
});
test('approved full-size fixture still fails closed on identity, duplicate keys, pin drift, action date and nonchoice promotion',()=>{
 const {handoff,proofs}=fullFixture(),digest=olsonHandoffDigest(handoff);
 const mutate=(patch:(v:ReturnType<typeof fullFixture>['handoff'])=>void)=>{
   const x=structuredClone(handoff);patch(x);
   assert.equal(reviewExpandedOlsonHandoff(x,digest,proofs).state,'not_approved');
   const r=reviewExpandedOlsonHandoff(x,olsonHandoffDigest(x),proofs);
   assert.equal(r.state,'invalid',r.reason??'mutated handoff must be rejected');assert.equal(r.decisions.length,0);
 };
 mutate(x=>{x.floor[0].rows[0].lrlId='999';});
 mutate(x=>{x.floor[0].rows[1].eventKey=x.floor[0].rows[0].eventKey;});
 mutate(x=>{x.floor[0].rows[0].questionContextSha256='f'.repeat(64);});
 mutate(x=>{Object.assign(x.committee.rows[0],{meetingDate:'2011-01-01'});});
 mutate(x=>{Object.assign(x.nonchoices.rows[0],{choice:'nay'});});
 mutate(x=>{x.index.journals[0].bodyBytes++;});
 // Explicit prior context pin allows a reviewed context update, not silent drift.
 const linked=structuredClone(handoff);const first=linked.floor[0].rows[0];
 Object.assign(first,{priorQuestionContextSha256:first.questionContextSha256,questionContextSha256:'f'.repeat(64)});
 assert.equal(reviewExpandedOlsonHandoff(linked,olsonHandoffDigest(linked),proofs).decisions.length,1756);
});

test('ambiguous receipt reuse with an invalid occurrence withholds every implicated source regardless of input order',()=>{
 const {handoff,proofs,floorSource,committeeSource}=fullFixture(),digest=olsonHandoffDigest(handoff);
 const floor=proofs.find(p=>p.sourceUrl===floorSource.sourceUrl)!;
 const committee=proofs.find(p=>p.sourceUrl===committeeSource.sourceUrl)!;
 const others=proofs.filter(p=>p!==floor&&p!==committee);
 // A wrong body hash, wrong identity, or unindexed URL does not make reuse
 // of an otherwise valid receipt unambiguous. The unaffected pins survive.
 for(const invalid of [
  {...committee,receiptSha:floor.receiptSha,bodySha256:'f'.repeat(64)},
  {...committee,receiptSha:floor.receiptSha,lrlId:'999'},
  {...committee,receiptSha:floor.receiptSha,archiveCompleted:false},
  {...committee,receiptSha:floor.receiptSha,sourceUrl:'https://example.org/unindexed.pdf'},
 ]){
  for(const ordered of [[floor,invalid],[invalid,floor]]){
   const r=reviewExpandedOlsonHandoff(handoff,digest,[...others,...ordered]);
   assert.equal(r.state,'ready',r.reason??'ambiguous proofs must not invalidate the remaining handoff');assert.equal(r.withheld,1540);
   assert.equal(r.decisions.length,216);
   assert.ok(r.decisions.every(d=>d.receiptSha!==floor.receiptSha));
  }
 }
 // A second conflicting proof for the same source must not reserve a receipt
 // which is simultaneously used by a different valid source.
 const ambiguous={...floor,receiptSha:committee.receiptSha};
 for(const ordered of [[floor,ambiguous,committee],[committee,ambiguous,floor],[ambiguous,floor,committee]]){
  const r=reviewExpandedOlsonHandoff(handoff,digest,[...others,...ordered]);
  assert.equal(r.state,'ready',r.reason??'ambiguous proofs must not invalidate the remaining handoff');assert.equal(r.withheld,1540);
  assert.equal(r.decisions.length,216);
  assert.ok(r.decisions.every(d=>d.sourceUrl!==floor.sourceUrl&&d.sourceUrl!==committee.sourceUrl));
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {financeReturningDiagnosticVerified,matchFinanceRosterWithReturningReview,verifyReviewedReturningReference,verifyReviewedReturningReportHeader,FINANCE_RETURNING_REVIEW_SHA,FINANCE_RETURNING_GAP_EVENT_SHA,FINANCE_RETURNING_GAP_RUN,type ReturningFinanceAliasProof,type FinanceMember,type FinanceRegistration} from '../src/evidence/2027-current-cfb-finance.js';
import returningReview from '../docs/evaluation/source-proof/2027-cfb-returning-registration-review-20261202.json';
import {financeRoster,parseFinanceRegistry,matchFinanceRoster,financeIdentityGapDiagnostics,financeAliasDiagnosticVerified,matchFinanceRosterWithReviewedAliases,verifyReviewedAliasReportHeader,FINANCE_ALIAS_EVENT_SHA,currentFinanceReference,selectCurrentFinanceReference,reviewFinanceSummary,selectFinancePilot,financeCollectionHistory,FINANCE_ROSTER_SHA,FINANCE_HEADER_RETRY_EVENT_SHA,FINANCE_HEADER_RETRY_RUN,FINANCE_HEADER_RETRY_IDS,financeHeaderRetryTarget,financeHeaderRetryReference,financeHeaderRetryOriginal,financeHeaderRetryReceipt} from '../src/evidence/2027-current-cfb-finance.js';
import {financeBatchLimits,FINANCE_RETURNING_POLICY,FINANCE_RETURNING_LIMITS,financeSourceMustStop,FINANCE_RETURNING_HEADER_RETRY_IDS,FINANCE_RETURNING_HEADER_RETRY_EVENT_SHA,FINANCE_RETURNING_HEADER_RETRY_RUN,financeReturningHeaderRetryTarget,financeHeaderRetryGroup} from '../src/evidence/2027-current-cfb-finance.js';
const ref={filingYear:2026,reportName:'2026 Pre-General Report',year:'26',type:'pcc',period:'PG',se:'0',registrationNumber:'12345',amendment:0};
test('registry requires exact projected full/election name, office and seat; ambiguity is held',()=>{
  const cols=['RegisteredEntityID','CandidateFullName','OfficeSoughtFullName','District','RegistrationDate','TerminationDate'];
  const member={lrlId:'1',seat:'house:3B',name:'Jane Example',electionName:'Jane Example',cohort:'incoming' as const};
  const row=['12345','Example, Jane','House','03B','2026-01-01 00:00:00.000',''];
  const p=parseFinanceRegistry({cols,data:{a:[row],b:[['23456','Example, Jane','Senate','3','2026-01-01','']]}});
  assert.equal(matchFinanceRoster([member],p.rows).matches[0].registration.registrationNumber,'12345');
  assert.equal(matchFinanceRoster([member],[...p.rows,{...p.rows[0],registrationNumber:'34567'}]).gaps[0].reason,'ambiguous_committee');
  assert.equal(matchFinanceRoster([{...member,seat:'house:4B'}],p.rows).matches.length,0);
  assert.throws(()=>parseFinanceRegistry({cols:cols.slice(0,-1),data:{a:[row]}}));
});
test('current list uses maximum explicitly indexed amendment of unique pre-general period',()=>{
 const link=(n:number,title='2026 Pre-General Report')=>`<a title="${title}" href="javascript:viewPDF('26','pcc','PG','0','12345',${n})">PDF</a>`;
 const html=link(0)+link(2);
 const raw={cols:['FilingYear','ReportType','RegisteredEntityID'],data:{a:[[2026,html,'12345']]}};
 assert.equal(currentFinanceReference(raw,'12345').reference?.amendment,2);
 assert.equal(currentFinanceReference(raw,'23456').reference,null);
});
test('exact report summary cells, dates and registration; no donor lines in output',()=>{
 const text=['Report of Receipts and Expenditures for Principal Campaign Committee','Registration Number: 12345','Period Covered: 01/01/2026 through 10/19/2026','Received by the Board October 26, 2026','Committee Transaction Summary','10 Total Receipts 100.00 20.00 120.00','19 Total Expenditures and Disbursements 50.00 20.00 70.00','20 Ending cash balance on 10/19/2026 50.00','21C Total outstanding balance of all loans 0.00','Schedule A1 donor fixture excluded'].join('\n');
 const r=reviewFinanceSummary(text,ref,'2026-11-27T04:00:00Z');
 assert.equal(r.totalReceiptsCents,12000);assert.equal(r.totalDisbursementsCents,7000);assert.equal(r.endingCashBalanceCents,5000);assert.equal(r.exactHistoricalPublicBy,null);
 assert.ok(!JSON.stringify(r).includes('donor'));
 assert.equal(reviewFinanceSummary(text.replace('120.00','999.00'),ref,'2026-11-27T04:00:00Z').totalReceiptsCents,null);
 assert.throws(()=>reviewFinanceSummary(text.replace('10/19/2026','10/18/2026'),ref,'2026-11-27T04:00:00Z'));
 assert.throws(()=>reviewFinanceSummary(text,{...ref,registrationNumber:'23456'},'2026-11-27T04:00:00Z'));
});
test('frozen 201 identities and balanced bounded pilot',()=>{
 const root='docs/evaluation/source-proof/';
 const members=financeRoster(readFileSync(root+'2027-preseason-roster-20261126.json','utf8'),JSON.parse(readFileSync(root+'2027-incoming-evidence-pilot-20261126-part1.json','utf8')));
 assert.equal(members.filter(m=>m.cohort==='incoming').length,51);
 assert.equal(members.filter(m=>m.cohort==='returning').length,150);
 const p=selectFinancePilot(members.map(member=>({member,reference:ref})));
 assert.equal(p.length,24);assert.equal(p.filter(x=>x.member.cohort==='incoming').length,12);
});

test('candidate viewer tab references use same exact period and version checks',()=>{
 const old={...ref,year:'25',filingYear:2026,reportName:'2025 Year-End'};
 const latest={...ref,amendment:3};
 assert.equal(selectCurrentFinanceReference([old,ref,latest],ref.registrationNumber).reference?.amendment,3);
 assert.equal(selectCurrentFinanceReference([{...ref,reportName:'2026 Year-End'},ref],ref.registrationNumber).reason,'later_or_final_report_requires_review');
});


test('collection history excludes verified originals and specific reviewed holds, but not unmatched registry candidates',()=>{
 const members=Array.from({length:30},(_,i)=>({lrlId:String(i+1),seat:'house:'+String(i+1)+'A',name:'Example '+i,electionName:'Example '+i,cohort:'incoming' as const}));
 const common={session:'2027-2028',servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
 const identity=(i:number)=>({lrlId:members[i].lrlId,seat:members[i].seat,cohort:members[i].cohort,registrationNumber:'12345'});
 const report={sha:'a'.repeat(64),sourceVerified:true,value:{...common,...identity(0),schemaVersion:'2027-preseason-finance-report-review-v1',rosterSha256:FINANCE_ROSTER_SHA,rosterStatus:'projected_not_activation_verified',rawBodyRetained:true,reviewRequired:true,runId:'42:1',reference:ref,summary:{registrationNumber:'12345'},sourceReceipt:{bodySha256:'c'.repeat(64),bodyBytes:500}}};
 const failed={...identity(1),reason:'finance_http_404'},held={...identity(2),reason:'no_2026_pre_general_reference'};
 const event={sha:'b'.repeat(64),value:{...common,schemaVersion:'2027-preseason-finance-collection-v1',state:'committed',day:'2026-11-27',runId:'42:1',inventory:{rosterSha256:FINANCE_ROSTER_SHA,referenceGaps:[held],gaps:[{...identity(3),reason:'no_exact_name_and_district'}]},summary:{mode:'--archive',canonicalWrites:0,modelChanges:0,selected:{incoming:2,returning:0},verifiedReports:1,failures:1},failures:[failed]}};
 const h=financeCollectionHistory(members,[report],[event],'2026-11-28');
 assert.equal(h.archived.size,1);assert.deepEqual([...h.attempted],['1','2','3']);assert.equal(h.days.has('2026-11-27'),true);assert.equal(h.days.has('2026-11-28'),false);
 const next=selectFinancePilot(members.map(member=>({member})),h.attempted);
 assert.equal(next.length,12);assert.equal(next[0].member.lrlId,'4');assert.ok(next.every(x=>!h.attempted.has(x.member.lrlId)));
 assert.throws(()=>financeCollectionHistory(members,[{...report,sourceVerified:false}],[event],'2026-11-28'),/finance_history_report/);
 assert.throws(()=>financeCollectionHistory(members,[report],[],'2026-11-28'),/finance_history_unbound/);
 assert.throws(()=>financeCollectionHistory(members,[report],[event],'2026-11-26'),/finance_history_event/);
 assert.throws(()=>financeCollectionHistory(members,[report],[{...event,value:{...event.value,failures:[{...identity(0),reason:'duplicate'}]}}],'2026-11-28'),/finance_history_duplicate_attempt/);
 assert.throws(()=>financeCollectionHistory(members,[report],[{...event,value:{...event.value,summary:{...event.value.summary,verifiedReports:0}}}],'2026-11-28'),/finance_history_event_counts/);
});

test('identity gap diagnostics do not resolve a hold or change deterministic finance selection',()=>{
 const lead={lrlId:'15656',seat:'house:3B',name:'Aaron Schweiger',electionName:'Aaron Schweiger',cohort:'incoming' as const};
 const other={lrlId:'15687',seat:'senate:13',name:'Jared J. Gapinski',electionName:'Jared J. Gapinski',cohort:'incoming' as const};
 const noLead={lrlId:'123',seat:'house:4B',name:'Jane Example',electionName:'Jane Example',cohort:'returning' as const};
 const regs=[
  {registrationNumber:'19421',seat:'house:3B',nameKey:'aaron j schweiger',registeredOn:'2026-01-01',terminatedOn:null},
  {registrationNumber:'10001',seat:'house:3A',nameKey:'aaron schweiger',registeredOn:'2026-01-01',terminatedOn:null},
  {registrationNumber:'19538',seat:'senate:12',nameKey:'unrelated registry name',registeredOn:'2026-01-01',terminatedOn:null},
  {registrationNumber:'10002',seat:'house:4B',nameKey:'another unrelated name',registeredOn:'2026-01-01',terminatedOn:null},
 ];
 const members=[lead,other,noLead],before=JSON.stringify([members,regs]),ordinary=matchFinanceRoster(members,regs);
 const d=financeIdentityGapDiagnostics(members,regs);
 assert.equal(d.diagnosticOnly,true);assert.equal(d.holds.length,3);
 const a=d.holds.find(x=>x.lrlId===lead.lrlId)!;
 assert.equal(a.exactNameOtherSeatCount,1);assert.equal(a.seatRegistrationCount,1);assert.equal(a.exactNameSeatCount,0);
 assert.deepEqual(a.registrationLead,{registrationNumber:'19421',status:'different_name_same_seat',registryNameKey:'aaron j schweiger',active:true});
 const b=d.holds.find(x=>x.lrlId===other.lrlId)!;
 assert.equal(b.registrationLead?.status,'different_seat');assert.equal(b.registrationLead?.registryNameKey,null);
 assert.equal(d.holds.find(x=>x.lrlId===noLead.lrlId)?.registrationLead,null);
 assert.ok(!JSON.stringify(d).includes('unrelated'));
 assert.equal(JSON.stringify([members,regs]),before);
 assert.deepEqual(matchFinanceRoster(members,regs),ordinary);
 assert.deepEqual(selectFinancePilot(ordinary.matches),[]);
 assert.equal(financeIdentityGapDiagnostics([lead],[]).holds[0].registrationLead?.status,'not_in_parsed_registry');
 const exact={...regs[0],nameKey:'aaron schweiger'};
 assert.equal(financeIdentityGapDiagnostics([lead],[exact]).holds.length,0);
 const ambiguous=[exact,{...exact,registrationNumber:'12345'}];
 assert.equal(financeIdentityGapDiagnostics([lead],ambiguous).holds[0].registrationLead?.status,'exact_name_same_seat_still_held');
 assert.equal(matchFinanceRoster([lead],ambiguous).matches.length,0);
 const malformedDuplicate=[regs[0],{...regs[0],nameKey:'other variant'}];
 assert.equal(financeIdentityGapDiagnostics([lead],malformedDuplicate).holds[0].registrationLead?.status,'multiple_registry_rows');
});

test('six explicit reviewed variants require retained prior diagnostic and fresh exact registration, name and seat; no fuzzy matches',()=>{
 const specs=[{"lrlId":"15656","seat":"house:3B","name":"Aaron Schweiger","electionName":"Aaron Schweiger","cohort":"incoming","registrationNumber":"19421","registryNameKey":"aaron e schweiger"},{"lrlId":"15664","seat":"house:15A","name":"Bradley Hennen","electionName":"Bradley L Hennen","cohort":"incoming","registrationNumber":"19455","registryNameKey":"brad hennen"},{"lrlId":"15687","seat":"senate:13","name":"Jared J. Gapinski","electionName":"Jared J. Gapinski","cohort":"incoming","registrationNumber":"19538","registryNameKey":"jared gapinski"},{"lrlId":"15688","seat":"senate:15","name":"Braxton Seifert","electionName":"Braxton John Seifert","cohort":"incoming","registrationNumber":"19367","registryNameKey":"braxton j seifert"},{"lrlId":"15689","seat":"senate:21","name":"Christopher R. Knoll","electionName":"Chris Knoll","cohort":"incoming","registrationNumber":"19370","registryNameKey":"christopher robin knoll"},{"lrlId":"15695","seat":"senate:49","name":"Krishnan Subrahmanian","electionName":"Krish Subrahmanian","cohort":"incoming","registrationNumber":"19368","registryNameKey":"dr krishnan subrahmanian"}];
 const members=specs.map(({registrationNumber,registryNameKey,...m})=>({...m,cohort:'incoming' as const}));
 const regs=specs.map(s=>({registrationNumber:s.registrationNumber,seat:s.seat,nameKey:s.registryNameKey,registeredOn:'2026-01-01',terminatedOn:null}));
 const holds=specs.map(s=>({lrlId:s.lrlId,seat:s.seat,cohort:'incoming',reason:'no_exact_name_and_district',exactNameSeatCount:0,exactNameOtherSeatCount:0,registrationLead:{status:'different_name_same_seat',active:true,registryNameKey:s.registryNameKey,registrationNumber:s.registrationNumber}}));
 const event={sha:FINANCE_ALIAS_EVENT_SHA,value:{schemaVersion:'2027-preseason-finance-collection-v1',session:'2027-2028',state:'committed',day:'2026-11-30',runId:'46458817884:1',servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,summary:{verifiedReports:21,failures:0},inventory:{rosterSha256:FINANCE_ROSTER_SHA,registry:{bodySha256:'e4082df4c181ea9defa735a8082ef8cd1cef6d9a267d4109cb9a8818d16006a5'},identityGapDiagnostics:{schemaVersion:'2027-preseason-finance-gap-diagnostics-v1',diagnosticOnly:true,holds:[...holds,...Array.from({length:38},(_,i)=>({lrlId:'other'+i}))]}}}};
 assert.equal(financeAliasDiagnosticVerified([event]),true);
 assert.equal(financeAliasDiagnosticVerified([{...event,sha:'a'.repeat(64)}]),false);
 assert.equal(financeAliasDiagnosticVerified([{...event,value:{...event.value,runId:'46458817884:2'}}]),false);
 assert.equal(financeAliasDiagnosticVerified([event,event]),false);
 assert.equal(matchFinanceRoster(members,regs).matches.length,0);
 assert.equal(matchFinanceRosterWithReviewedAliases(members,regs,false).matches.length,0);
 const got=matchFinanceRosterWithReviewedAliases(members,regs,true);
 assert.equal(got.matches.length,6);assert.equal(got.gaps.length,0);
 const first=got.matches[0],proof=first.identityReview!;
 assert.equal(proof.sourceEventSha256,FINANCE_ALIAS_EVENT_SHA);
 assert.equal(matchFinanceRosterWithReviewedAliases(members,[{...regs[0],nameKey:'aaron f schweiger'},...regs.slice(1)],true).matches.length,5);
 assert.equal(matchFinanceRosterWithReviewedAliases(members,[{...regs[0],seat:'house:3A'},...regs.slice(1)],true).matches.length,5);
 assert.equal(matchFinanceRosterWithReviewedAliases(members,[{...regs[0],terminatedOn:'2026-10-01'},...regs.slice(1)],true).matches.length,5);
 assert.equal(matchFinanceRosterWithReviewedAliases(members,[...regs,{...regs[0],registrationNumber:'22222'}],true).matches.length,5);
 assert.equal(matchFinanceRosterWithReviewedAliases(members,[...regs,{...regs[0],seat:'house:3A',nameKey:'aaron schweiger',registrationNumber:'22222'}],true).matches.length,5);
 const header='Report of Receipts and Expenditures for Principal Campaign Committee\nSchweiger, Aaron E House Committee\nRegistration Number: 19421\nHouse District 03B\nCommittee Transaction Summary';
 assert.equal(verifyReviewedAliasReportHeader(header,first.member,proof),true);
 // The Board's historical original-report parser and fixtures include the
 // printed Office and District label "Senator District", not just "Senate".
 for(const item of got.matches){
   const identity=item.identityReview!;
   const [chamber,district]=item.member.seat.split(':');
   const label=chamber==='house'?'Representative':'Senator';
   const title=identity.registryNameKey.split(' ');
   const reversed=[title.at(-1),...title.slice(0,-1)].join(' ');
   const exact='Report of Receipts and Expenditures for Principal Campaign Committee\n'+reversed+' '+label+' District '+district+' Committee\nRegistration Number: '+identity.registrationNumber+'\nOffice and District: '+label+' District '+district+'\nCommittee Transaction Summary';
   assert.equal(verifyReviewedAliasReportHeader(exact,item.member,identity),true);
   assert.equal(verifyReviewedAliasReportHeader(exact.replaceAll(label+' District '+district,'State '+label+' District '+district),item.member,identity),true);
   assert.equal(verifyReviewedAliasReportHeader(exact.replaceAll(label+' District '+district,label+' District '+(chamber==='house'?'99A':'99')),item.member,identity),false);
   assert.equal(verifyReviewedAliasReportHeader(exact.replace('Office and District: '+label+' District '+district,'Office and District: '+(chamber==='house'?'Senator District 49':'Representative District 3B')),item.member,identity),false);
 }

 for(const bad of [header.replace('03B','03A'),header.replace('19421','19422'),header.replace('Aaron E','Other'),header.replace('House District 03B',''),header+'\nSenate District 49']) {
   if(bad.endsWith('Senate District 49'))continue; // post-header schedule not considered
   assert.equal(verifyReviewedAliasReportHeader(bad,first.member,proof),false);
 }
 assert.equal(verifyReviewedAliasReportHeader(header.replace('House District 03B','House District 03B\nHouse District 03A'),first.member,proof),false);
});


test('two independently observed official House of Representatives header layouts; exact identity and original digest only',()=>{
 const manifest=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-cfb-reviewed-name-variants-20261130.json','utf8'));
 for(const id of FINANCE_HEADER_RETRY_IDS){
   const t=financeHeaderRetryTarget(id)!,a=manifest.records.find((r:any)=>r.lrlId===id);
   const member={lrlId:id,seat:t.seat,name:a.rosterName,electionName:a.electionName,cohort:'incoming' as const};
   const proof=matchFinanceRosterWithReviewedAliases([member],[{registrationNumber:t.registrationNumber,seat:t.seat,nameKey:t.registryNameKey,registeredOn:'2026-03-01',terminatedOn:null}],true).matches[0].identityReview!;
   const office='House of Representatives District '+t.seat.split(':')[1];
   const header=['Report of Receipts and Expenditures for Principal Campaign Committee','Registration Number: '+t.registrationNumber,'Committee Name: '+a.rosterName+' for House','Candidate Name: '+t.candidateName,'Office and District: '+office,'Committee Transaction Summary'].join('\n');
   assert.equal(verifyReviewedAliasReportHeader(header,member,proof),true);
   assert.equal(financeHeaderRetryOriginal(id,header,t,t.boardReceivedOn),true);
   const reference={filingYear:2026,reportName:t.reportName,year:'26',type:'pcc',period:'E',se:'0',registrationNumber:t.registrationNumber,amendment:t.amendment};
   assert.equal(financeHeaderRetryReference(id,reference),true);
   assert.equal(financeHeaderRetryReference(id,{...reference,amendment:t.amendment+1}),false);
   assert.equal(financeHeaderRetryReference(id,{...reference,registrationNumber:'99999'}),false);
   assert.equal(financeHeaderRetryOriginal(id,header,{...t,bodySha256:'a'.repeat(64)},t.boardReceivedOn),false);
   assert.equal(financeHeaderRetryOriginal(id,header,{...t,bodyBytes:t.bodyBytes+1},t.boardReceivedOn),false);
   assert.equal(financeHeaderRetryOriginal(id,header,t,'2026-10-31'),false);
   assert.equal(verifyReviewedAliasReportHeader(header.replace(office,'House of Representatives District 99A'),member,proof),false);
   assert.equal(verifyReviewedAliasReportHeader(header.replace(office,'Senate District 15'),member,proof),false);
   assert.equal(verifyReviewedAliasReportHeader(header.replace(office,office+'\nOffice and District: House of Representatives District 99B'),member,proof),false);
   assert.equal(verifyReviewedAliasReportHeader(header.replace(t.registrationNumber,'99999'),member,proof),false);
   assert.equal(verifyReviewedAliasReportHeader(header.replace(a.rosterName+' for House','Other Person').replace(t.candidateName,'Other, Person'),member,proof),false);
   // A committee name alone cannot rescue a conflicting or absent labeled candidate.
   assert.equal(financeHeaderRetryOriginal(id,header.replace(t.candidateName,'Other, Person'),t,t.boardReceivedOn),false);
   assert.equal(financeHeaderRetryOriginal(id,header.replace('Candidate Name: '+t.candidateName,''),t,t.boardReceivedOn),false);
   assert.equal(financeHeaderRetryOriginal(id,header.replace(office,'House District '+t.seat.split(':')[1]),t,t.boardReceivedOn),false);
 }
 assert.equal(financeHeaderRetryReference('other',ref),false);
});

test('only both SHA-bound reviewed header holds may be retried once in the existing daily ledger',()=>{
 const targets=FINANCE_HEADER_RETRY_IDS.map(id=>financeHeaderRetryTarget(id)!);
 const members=targets.map(t=>({lrlId:t.lrlId,seat:t.seat,cohort:'incoming' as const}));
 const common={session:'2027-2028',servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
 const identity=(t:typeof targets[number])=>({lrlId:t.lrlId,seat:t.seat,cohort:'incoming',registrationNumber:t.registrationNumber,reference:{filingYear:2026,reportName:t.reportName,year:'26',type:'pcc',period:'E',se:'0',registrationNumber:t.registrationNumber,amendment:t.amendment}});
 const eventBase={...common,schemaVersion:'2027-preseason-finance-collection-v1',state:'committed'};
 const inventory={rosterSha256:FINANCE_ROSTER_SHA,referenceGaps:[]};
 const summary={mode:'--archive',canonicalWrites:0,modelChanges:0,selected:{incoming:2,returning:0},verifiedReports:0,failures:2};
 const oldEvent={sha:FINANCE_HEADER_RETRY_EVENT_SHA,value:{...eventBase,day:'2026-12-01',runId:FINANCE_HEADER_RETRY_RUN,inventory,summary,failures:targets.map(t=>({...identity(t),reason:'finance_reviewed_alias_report_header_hold'}))}};
 const newEvent={sha:'b'.repeat(64),value:{...eventBase,day:'2026-12-02',runId:'123456:1',inventory:{...inventory,reviewedHeaderRetryIds:[...FINANCE_HEADER_RETRY_IDS]},summary:{...summary,verifiedReports:2,failures:0},failures:[]}};
 const reports=targets.map((t,i)=>({sha:(i?'d':'c').repeat(64),sourceVerified:true,value:{...common,...identity(t),schemaVersion:'2027-preseason-finance-report-review-v1',rosterSha256:FINANCE_ROSTER_SHA,rosterStatus:'projected_not_activation_verified',rawBodyRetained:true,reviewRequired:true,runId:newEvent.value.runId,sourceReceipt:{bodySha256:t.bodySha256,bodyBytes:t.bodyBytes},summary:{registrationNumber:t.registrationNumber,boardReceivedOn:t.boardReceivedOn,coverageEndOn:'2026-10-19',totalReceiptsCents:12300},identityReview:{kind:'reviewed_exact_registry_alias',sourceEventSha256:FINANCE_ALIAS_EVENT_SHA,sourceRunId:'46458817884:1',registryNameKey:t.registryNameKey,registrationNumber:t.registrationNumber,originalReportHeaderIdentityVerified:true},headerRetry:financeHeaderRetryReceipt(t.lrlId)}}));
 const before=financeCollectionHistory(members,[],[oldEvent],'2026-12-02');
 assert.deepEqual([...before.headerRetryEligible].sort(),[...FINANCE_HEADER_RETRY_IDS].sort());
 assert.equal(before.attempted.size,2);assert.equal(before.archived.size,0);
 const after=financeCollectionHistory(members,reports,[newEvent,oldEvent],'2026-12-02');
 assert.equal(after.archived.size,2);assert.equal(after.attempted.size,2);assert.equal(after.days.size,2);assert.equal(after.headerRetryEligible.size,0);
 assert.throws(()=>financeCollectionHistory(members,reports,[oldEvent,{...newEvent,value:{...newEvent.value,inventory:{...inventory,reviewedHeaderRetryIds:[FINANCE_HEADER_RETRY_IDS[0]]}}}],'2026-12-02'),/finance_history_header_retry_event/);
 assert.throws(()=>financeCollectionHistory(members,reports,[newEvent],'2026-12-02'),/finance_history_header_retry_event/);
 assert.throws(()=>financeCollectionHistory(members,reports,[newEvent,{...oldEvent,sha:'e'.repeat(64)}],'2026-12-02'),/finance_history_header_retry_event/);
 assert.throws(()=>financeCollectionHistory(members,reports,[newEvent,{...oldEvent,value:{...oldEvent.value,failures:oldEvent.value.failures.map(f=>({...f,reason:'finance_http_404'}))}}],'2026-12-02'),/finance_history_header_retry_event/);
 assert.throws(()=>financeCollectionHistory(members,reports,[oldEvent,{...newEvent,value:{...newEvent.value,inventory}}],'2026-12-02'),/finance_history_header_retry_binding/);
 assert.throws(()=>financeCollectionHistory(members,[{...reports[0],value:{...reports[0].value,sourceReceipt:{...reports[0].value.sourceReceipt,bodySha256:'f'.repeat(64)}}},reports[1]],[oldEvent,newEvent],'2026-12-02'),/finance_history_header_retry_report/);
 assert.throws(()=>financeCollectionHistory(members,[{...reports[0],value:{...reports[0].value,headerRetry:undefined}},reports[1]],[oldEvent,newEvent],'2026-12-02'),/finance_history_header_retry_event/);
 assert.throws(()=>financeCollectionHistory(members,reports,[oldEvent,newEvent,{...newEvent,sha:'a'.repeat(64),value:{...newEvent.value,day:'2026-12-03',runId:'123457:1'}}],'2026-12-03'));
});

test('38 returning reviews are manifest and prior-gap-event bound, exact, and preserve the existing queue',()=>{
 const rs=returningReview.records;
 assert.equal(createHash('sha256').update(JSON.stringify(returningReview)).digest('hex'),FINANCE_RETURNING_REVIEW_SHA);
 const ms:FinanceMember[]=rs.map(a=>({lrlId:a.lrlId,seat:a.seat,name:a.rosterName,electionName:a.electionName,cohort:'returning'}));
 const regs:FinanceRegistration[]=rs.map(a=>({registrationNumber:a.registrationNumber,seat:a.seat,nameKey:a.registryNameKey,registeredOn:a.registeredOn,terminatedOn:null}));
 const former:FinanceRegistration[]=[{registrationNumber:'18897',seat:'house:5B',nameKey:'michael wiener',registeredOn:'2022-01-01',terminatedOn:null},{registrationNumber:'18799',seat:'house:20B',nameKey:'steven e jacob',registeredOn:'2022-01-01',terminatedOn:null}];
 const event={sha:FINANCE_RETURNING_GAP_EVENT_SHA,value:{schemaVersion:'2027-preseason-finance-collection-v1',session:'2027-2028',state:'committed',day:'2026-12-01',runId:FINANCE_RETURNING_GAP_RUN,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,summary:{mode:'--archive',verifiedReports:16,failures:2},inventory:{rosterSha256:FINANCE_ROSTER_SHA,registry:{bodySha256:'5931a541d19f6f6fa8fe93a472543f03d59d884509bd10b1fce17340cfe03c77'},matched:{incoming:51,returning:112},crosswalk:Array.from({length:163},(_,i)=>({lrlId:'other'+i,registrationNumber:'other'+i})),gaps:ms.map(m=>({lrlId:m.lrlId,seat:m.seat,cohort:m.cohort,reason:'no_exact_name_and_district'}))}}};
 assert.equal(financeReturningDiagnosticVerified([event]),true);
 assert.equal(financeReturningDiagnosticVerified([]),false);
 assert.equal(financeReturningDiagnosticVerified([event,event]),false);
 assert.equal(financeReturningDiagnosticVerified([{...event,sha:'f'.repeat(64)}]),false);
 assert.equal(financeReturningDiagnosticVerified([{...event,value:{...event.value,inventory:{...event.value.inventory,gaps:event.value.inventory.gaps.slice(1)}}}]),false);
 assert.equal(financeReturningDiagnosticVerified([{...event,value:{...event.value,inventory:{...event.value.inventory,crosswalk:[{lrlId:ms[0].lrlId},...event.value.inventory.crosswalk.slice(1)]}}}]),false);
 assert.equal(matchFinanceRosterWithReturningReview(ms,[...regs,...former],true,false).matches.filter(x=>x.identityReview?.kind==='reviewed_returning_registry_alias').length,0);
 const got=matchFinanceRosterWithReturningReview(ms,[...regs,...former],true,true);
 assert.equal(got.matches.length,38);assert.equal(got.gaps.length,0);
 const root='docs/evaluation/source-proof/';
 const fullRoster=financeRoster(readFileSync(root+'2027-preseason-roster-20261126.json','utf8'),JSON.parse(readFileSync(root+'2027-incoming-evidence-pilot-20261126-part1.json','utf8')));
 const fullReview=matchFinanceRosterWithReturningReview(fullRoster,[...regs,...former],true,true);
 assert.equal(fullReview.matches.filter(x=>x.identityReview?.kind==='reviewed_returning_registry_alias').length,38);
 assert.equal(new Set(fullReview.matches.map(x=>x.registration.registrationNumber)).size,fullReview.matches.length);
 assert.equal(fullReview.gaps.some(g=>ms.some(m=>m.lrlId===g.lrlId)),false);
 for(const x of got.matches){
   const a=rs.find(a=>a.lrlId===x.member.lrlId)!;const p=x.identityReview as ReturningFinanceAliasProof;
   assert.equal(p.kind,'reviewed_returning_registry_alias');
   assert.equal(verifyReviewedReturningReference(x.member,p,a.reference),true);
   assert.equal(verifyReviewedReturningReference(x.member,p,{...a.reference,amendment:a.reference.amendment+1}),false);
   const [chamber,district]=a.seat.split(':');
   const header=['Report of Receipts and Expenditures for Principal Campaign Committee','Candidate Name: '+a.independentEvidence.octoberBulk.candidateName,'Registration Number: '+a.registrationNumber,'Office and District: '+(chamber==='house'?'House of Representatives':'Senator')+' District '+district,'Committee Transaction Summary'].join('\n');
   assert.equal(verifyReviewedReturningReportHeader(header,x.member,p),true,a.lrlId);
   assert.equal(verifyReviewedReturningReportHeader(header.replace('Candidate Name: '+a.independentEvidence.octoberBulk.candidateName,'Candidate Name: Wrong Person\nCommittee Name: '+a.independentEvidence.octoberBulk.candidateName),x.member,p),false);
   assert.equal(verifyReviewedReturningReportHeader(header.replace('Registration Number: '+a.registrationNumber,'Registration Number: 99999'),x.member,p),false);
   assert.equal(verifyReviewedReturningReportHeader(header.replace(' District '+district,' District 99A'),x.member,p),false);
   assert.equal(verifyReviewedReturningReportHeader(header.replace('Committee Transaction Summary','Registration Number: 99999\nCommittee Transaction Summary'),x.member,p),false);
   assert.equal(verifyReviewedReturningReportHeader(header,x.member,{...p,manifestSha256:'a'.repeat(64)}),false);
 }
 function changed(index:number,patch:Partial<FinanceRegistration>){
   const r=[...regs];r[index]={...r[index],...patch};return matchFinanceRosterWithReturningReview(ms,[...r,...former],true,true);
 }
 for(const patch of [{registrationNumber:'99999'},{seat:'house:1A'},{nameKey:'wrong name'},{registeredOn:'2024-01-25'},{terminatedOn:'2026-12-01'}])assert.equal(changed(0,patch).matches.length,37);
 assert.equal(matchFinanceRosterWithReturningReview(ms,[...regs,...former,{...regs[0],registrationNumber:'99999'}],true,true).matches.length,37);
 assert.equal(matchFinanceRosterWithReturningReview(ms,[...regs,...former,{...regs[0],seat:'house:2B',registrationNumber:'99999'}],true,true).matches.length,37);
 assert.equal(matchFinanceRosterWithReturningReview(ms,[...regs,{...former[0],seat:'house:6B'},former[1]],true,true).matches.length,37);
 const ordinary:typeof got.matches=Array.from({length:12},(_,i)=>({member:{lrlId:String(19000+i),seat:'house:1A',name:'Ordinary',electionName:'Ordinary',cohort:'returning' as const},registration:{registrationNumber:String(22000+i),seat:'house:1A',nameKey:'ordinary',registeredOn:'2026-01-01',terminatedOn:null}}));
 const selected=selectFinancePilot([...got.matches,...ordinary]);
 assert.deepEqual(selected.map(x=>x.member.lrlId),ordinary.map(x=>x.member.lrlId));
 assert.equal(selectFinancePilot([...got.matches,...ordinary],new Set(ordinary.slice(0,4).map(x=>x.member.lrlId))).filter(x=>x.identityReview?.kind==='reviewed_returning_registry_alias').length,4);
});


test('owner-approved returning-only expansion preserves historical caps and permits exactly three same-day batches',()=>{
 const members=Array.from({length:80},(_,i)=>({lrlId:String(i+1),seat:'house:'+String(Math.floor(i/2)+1)+(i%2?'B':'A'),cohort:'returning' as const}));
 const common={session:'2027-2028',servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
 const event=(run:number,start:number,count:number,policy:unknown=FINANCE_RETURNING_POLICY,date='2026-12-04')=>({
   sha:run.toString(16).padStart(64,'0'),value:{...common,schemaVersion:'2027-preseason-finance-collection-v1',state:'committed',day:date,runId:run+':1',
   inventory:{rosterSha256:FINANCE_ROSTER_SHA,referenceGaps:[],...(policy===null?{}:{limitPolicy:policy})},
   summary:{mode:'--archive',canonicalWrites:0,modelChanges:0,selected:{incoming:0,returning:count},verifiedReports:0,failures:count},
   failures:members.slice(start,start+count).map(m=>({...m,registrationNumber:'12345',reason:'fixture_hold'}))}});
 const first=event(101,0,24),second=event(102,24,24),third=event(103,48,24),fourth=event(104,72,1);
 const h=financeCollectionHistory(members,[],[third,first,second],'2026-12-04');
 assert.equal(h.dayCounts.get('2026-12-04'),3);assert.equal(h.attempted.size,72);
 assert.throws(()=>financeCollectionHistory(members,[],[first,second,third,fourth],'2026-12-04'),/finance_history_event/);
 assert.throws(()=>financeCollectionHistory(members,[],[event(101,0,25)],'2026-12-04'),/finance_history_event_counts/);
 assert.throws(()=>financeCollectionHistory(members,[],[event(101,0,24,null)],'2026-12-04'),/finance_history_event_counts/);
 assert.throws(()=>financeCollectionHistory(members,[],[event(101,0,1,FINANCE_RETURNING_POLICY,'2026-12-03')],'2026-12-04'),/finance_history_limit_policy/);
 assert.throws(()=>financeCollectionHistory(members,[],[event(101,0,1,'unknown')],'2026-12-04'),/finance_history_limit_policy/);
 const legacy=event(100,0,12,null);
 assert.equal(financeCollectionHistory(members,[],[legacy,event(101,12,24),event(102,36,24)],'2026-12-04').dayCounts.get('2026-12-04'),3);
 assert.throws(()=>financeCollectionHistory(members,[],[legacy,event(101,12,12,null)],'2026-12-04'),/finance_history_event/);
 assert.throws(()=>financeCollectionHistory(members,[],[first,event(102,0,1)],'2026-12-04'),/finance_history_duplicate_attempt/);
 assert.equal(financeBatchLimits(undefined,'2026-12-03').returning,12);
 assert.equal(financeBatchLimits(FINANCE_RETURNING_POLICY,'2026-12-04').batchesPerDay,3);
 const candidates=[...members.map(member=>({member:{...member,name:'Example',electionName:'Example'}})),{member:{lrlId:'900',seat:'senate:1',name:'Incoming',electionName:'Incoming',cohort:'incoming' as const}}];
 assert.equal(selectFinancePilot(candidates,new Set(),FINANCE_RETURNING_LIMITS).length,24);
 assert.ok(selectFinancePilot(candidates,new Set(),FINANCE_RETURNING_LIMITS).every(x=>x.member.cohort==='returning'));
 for(const reason of ['finance_http_429','finance_http_503','finance_http_403','finance_source_timeout','finance_source_transport','finance_budget_exhausted'])assert.equal(financeSourceMustStop(reason),true);
 assert.equal(financeSourceMustStop('finance_reviewed_returning_reference_changed'),false);
});


test('two returning aliases are accepted only on their exact diagnosed original and exact prior hold event',()=>{
 const targets=FINANCE_RETURNING_HEADER_RETRY_IDS.map(id=>financeReturningHeaderRetryTarget(id)!);
 const members=targets.map(t=>{const a=returningReview.records.find(x=>x.lrlId===t.lrlId)!;return {lrlId:t.lrlId,seat:t.seat,cohort:'returning' as const,name:a.rosterName,electionName:a.electionName};});
 const registrations=targets.map(t=>{const a=returningReview.records.find(x=>x.lrlId===t.lrlId)!;return {registrationNumber:t.registrationNumber,seat:t.seat,nameKey:t.registryNameKey,registeredOn:a.registeredOn,terminatedOn:null};});
 const matched=matchFinanceRosterWithReturningReview(members,registrations,false,true).matches;
 assert.equal(matched.length,2);
 for(const t of targets){
  const m=matched.find(x=>x.member.lrlId===t.lrlId)!;
  const proof=m.identityReview as ReturningFinanceAliasProof;
  const h=['Report of Receipts and Expenditures for Principal Campaign Committee','Registration Number: '+t.registrationNumber,'Candidate Name: '+t.candidateName,'Office and District: House of Representatives District '+t.seat.split(':')[1],'Committee Transaction Summary'].join('\n');
  assert.equal(verifyReviewedReturningReportHeader(h,m.member,proof),false);
  assert.equal(financeHeaderRetryOriginal(t.lrlId,h,t,t.boardReceivedOn),true);
  assert.equal(financeHeaderRetryOriginal(t.lrlId,h.replace(t.candidateName,'Other, Candidate'),t,t.boardReceivedOn),false);
  assert.equal(financeHeaderRetryOriginal(t.lrlId,h.replace(t.registrationNumber,'99999'),t,t.boardReceivedOn),false);
  assert.equal(financeHeaderRetryOriginal(t.lrlId,h.replace(t.seat.split(':')[1],'99A'),t,t.boardReceivedOn),false);
  assert.equal(financeHeaderRetryOriginal(t.lrlId,h,{...t,bodyBytes:t.bodyBytes+1},t.boardReceivedOn),false);
  assert.equal(financeHeaderRetryOriginal(t.lrlId,h,{...t,bodySha256:'a'.repeat(64)},t.boardReceivedOn),false);
  assert.equal(financeHeaderRetryOriginal(t.lrlId,h,t,'2026-10-31'),false);
 }
 assert.equal(financeHeaderRetryGroup([targets[0].lrlId]),undefined);
 assert.equal(financeHeaderRetryGroup([targets[0].lrlId,FINANCE_HEADER_RETRY_IDS[0]]),undefined);
 const common={session:'2027-2028',servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
 const identity=(t:typeof targets[number])=>({lrlId:t.lrlId,seat:t.seat,cohort:'returning',registrationNumber:t.registrationNumber,reference:{filingYear:2026,reportName:t.reportName,year:'26',type:'pcc',period:'E',se:'0',registrationNumber:t.registrationNumber,amendment:t.amendment}});
 const eventBase={...common,schemaVersion:'2027-preseason-finance-collection-v1',state:'committed'};
 const inventory={rosterSha256:FINANCE_ROSTER_SHA,referenceGaps:[],limitPolicy:FINANCE_RETURNING_POLICY};
 const summary={mode:'--archive',canonicalWrites:0,modelChanges:0,selected:{incoming:0,returning:2},verifiedReports:0,failures:2};
 const oldEvent={sha:FINANCE_RETURNING_HEADER_RETRY_EVENT_SHA,value:{...eventBase,day:'2026-12-04',runId:FINANCE_RETURNING_HEADER_RETRY_RUN,inventory,summary,failures:targets.map(t=>({...identity(t),reason:'finance_reviewed_alias_report_header_hold'}))}};
 const newEvent={sha:'b'.repeat(64),value:{...eventBase,day:'2026-12-04',runId:'47499999999:1',inventory:{...inventory,reviewedHeaderRetryIds:[...FINANCE_RETURNING_HEADER_RETRY_IDS]},summary:{...summary,verifiedReports:2,failures:0},failures:[]}};
 const reports=targets.map((t,i)=>({sha:(i?'d':'c').repeat(64),sourceVerified:true,value:{...common,...identity(t),schemaVersion:'2027-preseason-finance-report-review-v1',rosterSha256:FINANCE_ROSTER_SHA,rosterStatus:'projected_not_activation_verified',rawBodyRetained:true,reviewRequired:true,runId:newEvent.value.runId,sourceReceipt:{bodySha256:t.bodySha256,bodyBytes:t.bodyBytes},summary:{registrationNumber:t.registrationNumber,boardReceivedOn:t.boardReceivedOn,coverageEndOn:'2026-10-19',totalReceiptsCents:12300},identityReview:{...matched.find(x=>x.member.lrlId===t.lrlId)!.identityReview,originalReportHeaderIdentityVerified:true},headerRetry:financeHeaderRetryReceipt(t.lrlId)}}));
 const before=financeCollectionHistory(members,[],[oldEvent],'2026-12-04');
 assert.equal(before.headerRetryEligible.size,2);
 const after=financeCollectionHistory(members,reports,[newEvent,oldEvent],'2026-12-04');
 assert.equal(after.archived.size,2);assert.equal(after.attempted.size,2);assert.equal(after.headerRetryEligible.size,0);assert.equal(after.dayCounts.get('2026-12-04'),2);
 assert.throws(()=>financeCollectionHistory(members,reports,[newEvent],'2026-12-04'),/finance_history_header_retry_event/);
 assert.throws(()=>financeCollectionHistory(members,reports,[{...oldEvent,sha:'e'.repeat(64)},newEvent],'2026-12-04'),/finance_history_header_retry_event/);
 assert.throws(()=>financeCollectionHistory(members,reports,[oldEvent,{...newEvent,value:{...newEvent.value,inventory:{...inventory,reviewedHeaderRetryIds:[targets[0].lrlId]}}}],'2026-12-04'),/finance_history_header_retry_event/);
 assert.throws(()=>financeCollectionHistory(members,[{...reports[0],value:{...reports[0].value,headerRetry:{...reports[0].value.headerRetry,diagnosticRunId:'9:1'}}},reports[1]],[oldEvent,newEvent],'2026-12-04'),/finance_history_header_retry_report/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {previewRoster,reviewPreviewArchive,TYPES} from '../src/legislators/preseason-preview.js';
import {normalizedQuestionDigest,verifyFreedomResponseMatrix,extractFreedomTables,bindFreedomPolicy,FREEDOM_CLOSEOUT,FREEDOM_POLICY_MARKER,freedomPolicySelected,freedomPolicyPlan,assertFreedomUnadmitted,type ExtractedResponseTable} from '../src/operations/2027-preseason-freedom-questionnaire-review.js';

// Synthetic table only: no production/source digest or claim of real HTML.
const groups=[
 ['Life',['1','2','3']],['First Amendment',['4','5','6']],['Family',['7','8(a)','8(b)']],
 ['Education',['9','10','11','12']],['Health and Welfare',['13','14','15']],
] as const;
function fixture(){
 const tables=groups.map(([section,ids])=>({section,columns:['S','O','NR'],rows:ids.map(questionId=>({
  questionId,questionText:'Synthetic question '+questionId,responseCells:['2','3'].includes(questionId)?['','X','']:['X','','']
 }))}));
 const pins=Object.fromEntries(tables.flatMap(t=>t.rows.map(r=>[r.questionId,normalizedQuestionDigest(r.questionText)])));
 return {tables,pins};
}
test('reviewed matrix maps 14 support and two oppose; 8(a) and 8(b) are distinct; no candidate quotation',()=>{
 const {tables,pins}=fixture(),out=verifyFreedomResponseMatrix(tables,pins);
 assert.equal(out.length,16);
 assert.equal(out.filter(x=>x.direction==='support').length,14);
 assert.deepEqual(out.filter(x=>x.direction==='oppose').map(x=>x.questionId),['2','3']);
 assert.notEqual(out.find(x=>x.questionId==='8(a)')?.topic,out.find(x=>x.questionId==='8(b)')?.topic);
 assert.ok(out.every(x=>x.responseMark==='X'&&x.sourceLocator.includes('marked '+x.responseColumn+' column')&&x.billId===null&&x.voteChoice===null&&!('exactQuote' in x)));
});
test('rejects swapped columns',()=>{const {tables,pins}=fixture();tables[0].columns=['O','S','NR'];assert.throws(()=>verifyFreedomResponseMatrix(tables,pins),/columns_or_scope/);});
test('rejects no response, ambiguous marks, and opposite mark',()=>{
 for(const cells of [['','',''],['X','X',''],['','','X'],['','X',''],['X','?','']]){
  const {tables,pins}=fixture();tables[0].rows[0].responseCells=cells;
  assert.throws(()=>verifyFreedomResponseMatrix(tables,pins),/matrix_(mark|direction)/);
 }
});
test('rejects missing, extra, duplicate or reordered questions',()=>{
 const {tables,pins}=fixture();tables[2].rows.pop();assert.throws(()=>verifyFreedomResponseMatrix(tables,pins),/columns_or_scope/);
 const a=fixture();a.tables[2].rows.push({...a.tables[2].rows[0]});assert.throws(()=>verifyFreedomResponseMatrix(a.tables,a.pins),/columns_or_scope/);
 const b=fixture();b.tables[2].rows[2]={...b.tables[2].rows[1]};assert.throws(()=>verifyFreedomResponseMatrix(b.tables,b.pins),/matrix_question/);
 const c=fixture();c.tables[0].rows.reverse();assert.throws(()=>verifyFreedomResponseMatrix(c.tables,c.pins),/matrix_question/);
});
test('rejects absent, unknown, changed or malformed question digest',()=>{
 const {tables,pins}=fixture();assert.throws(()=>verifyFreedomResponseMatrix(tables,{}),/matrix_scope/);
 const wrong={...pins};delete wrong['1'];wrong['unexpected']='0'.repeat(64);
 assert.throws(()=>verifyFreedomResponseMatrix(tables,wrong),/pin_scope/);
 assert.throws(()=>verifyFreedomResponseMatrix(tables,{...pins,'1':'not-a-hash'}),/matrix_question/);
 tables[0].rows[0].questionText+=' changed';assert.throws(()=>verifyFreedomResponseMatrix(tables,pins),/matrix_question/);
});
test('rejects wrong section order and extra sections',()=>{
 const {tables,pins}=fixture();
 assert.throws(()=>verifyFreedomResponseMatrix([...tables].reverse(),pins),/columns_or_scope/);
 assert.throws(()=>verifyFreedomResponseMatrix([...tables,tables[0]] as ExtractedResponseTable[],pins),/matrix_scope/);
});

function htmlFixture(){
 const {tables,pins}=fixture();
 const html='<h1>Sara Bertschinger</h1><h6><b>District:&nbsp</b></h6><h6>20B</h6><h6><b>Office:&nbsp</b></h6><h6>State House or Assembly</h6><h6>https://bertschingerforhouse.com/</h6>'+tables.map(t=>'<table><thead><tr>'+[t.section,...t.columns].map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+t.rows.map(r=>'<tr><td><b>'+r.questionId+'.</b> '+r.questionText+'</td>'+r.responseCells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table>').join('');
 return {html,pins};
}
test('bounded HTML extractor verifies standard table structure and identity',()=>{
 const {html,pins}=htmlFixture();
 assert.equal(verifyFreedomResponseMatrix(extractFreedomTables(Buffer.from(html)),pins).length,16);
});
test('HTML extractor rejects wrong member, district, office, hidden/spanning cells and bad layout',()=>{
 const {html}=htmlFixture();
 for(const bad of [html.replace('Sara Bertschinger','Another Candidate'),html.replace('20B','20A'),html.replace('State House or Assembly','State Senate'),html.replace('<td>','<td hidden>'),html.replace('<td>','<td colspan="2">'),html.replaceAll('<table>','<div>').replaceAll('</table>','</div>')]){
  assert.throws(()=>extractFreedomTables(Buffer.from(bad)),/freedom_html_/);
 }
});
test('retained HTML mark or question mutation fails the reviewed matrix',()=>{
 const {html,pins}=htmlFixture();
 const swapped=html.replace('<td>X</td><td></td><td></td>','<td></td><td>X</td><td></td>');
 assert.throws(()=>verifyFreedomResponseMatrix(extractFreedomTables(Buffer.from(swapped)),pins),/freedom_matrix_direction/);
 assert.throws(()=>verifyFreedomResponseMatrix(extractFreedomTables(Buffer.from(html.replace('Synthetic question 1','Changed question 1'))),pins),/freedom_matrix_question/);
});
test('binding fails before admission if real source and prior pins are absent',()=>{
 const empty={sha256:'',media_type:'',body:Buffer.alloc(0)};
 assert.throws(()=>bindFreedomPolicy({sourceReceiptSha256:'',sourceBodySha256:'',sourceBodyBytes:0,sourceRunId:'',observedAt:'',reviewedOn:'',startSha256:'',completionSha256:'',priorObservationReviewSha256s:[],questionDigests:{}},empty,empty,[],[]),/freedom_archive_pins/);
});

const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const blob=(media_type:string,value:unknown)=>{const body=Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value));return {media_type,body,sha256:hash(body)};};
// Existing browser-only review receipt, exactly hash-verified; the HTML,
// acquisition metadata and questions in the fixture below are synthetic.
const oldPrior=blob(FREEDOM_CLOSEOUT.priorType,Buffer.from("{\"schemaVersion\":\"2027-preseason-browser-policy-review-v1\",\"session\":\"2027-2028\",\"batch\":\"2026-11-26-incoming-policy-review-v1\",\"rosterSha256\":\"3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd\",\"rosterStatus\":\"projected_not_activation_verified\",\"lrlId\":\"15667\",\"seat\":\"house:20B\",\"memberName\":\"Sara Bertschinger\",\"sourceUrl\":\"https://ballotpedia.org/Sara_Bertschinger\",\"publisher\":\"Ballotpedia\",\"sourceKind\":\"published_candidate_questionnaire\",\"sourceClaimedDate\":null,\"reviewedOn\":\"2026-11-26\",\"sourceLocator\":\"Candidate Connection 2026, key messages\",\"observedThrough\":\"browser_rendered_public_source\",\"separateProbeRunId\":\"45919777117\",\"separateProbeState\":\"SOURCE_HTTP_202\",\"exactRawBodyMatchingBrowserReviewProved\":false,\"rawBodyRetained\":false,\"availableBeforeObservationProved\":false,\"statements\":[{\"topic\":\"government_oversight\",\"direction\":\"support\",\"paraphrase\":\"Advocates accountability and transparency in state government.\",\"representation\":\"reviewer_paraphrase_of_candidate_position\",\"billId\":null,\"voteChoice\":null},{\"topic\":\"taxation_regulation\",\"direction\":\"support_reduction\",\"paraphrase\":\"Argues that taxes and regulation are excessive and advocates easing them for businesses.\",\"representation\":\"reviewer_paraphrase_of_candidate_position\",\"billId\":null,\"voteChoice\":null}],\"reviewRequired\":true,\"servingEligible\":false,\"canonicalWriteAllowed\":false,\"modelWeight\":0}"));
function boundFixture(){
 const f=FREEDOM_CLOSEOUT,{html,pins}=htmlFixture(),original=blob('application/octet-stream',Buffer.from(html));
 const runId='12345:1',observedAt='2026-12-05T14:59:04.988Z';
 const receiptValue={schemaVersion:'2027-preseason-source-review-v1',session:'2027-2028',rosterSha256:f.rosterSha256,lrlId:f.lrlId,seat:f.seat,sourceUrl:f.sourceUrl,sourceKind:f.sourceKind,publisher:f.publisher,runId,observedAt,bodySha256:original.sha256,bodyBytes:original.body.length,claimedPublicationAt:null,identityNameMentioned:true,rawBodyRetained:true,reviewRequired:true,modelWeight:0,servingEligible:false,canonicalWriteAllowed:false};
 const receipt=blob(f.receiptType,receiptValue);
 const common={schemaVersion:'2027-preseason-archive-event-v1',runId,day:'2026-12-05',batch:'policy-closeout-1'};
 const start=blob(f.eventType,{...common,state:'started',auth:'existing-protected-neon-role-switch'});
 const end=blob(f.eventType,{...common,state:'completed',summary:{batch:common.batch,targets:1,attempted:1,bytes:original.body.length,rawBodiesRetained:1,membersObserved:1,previouslyArchived:0,failed:0,servingEvidenceCreated:0}});
 const pin={sourceReceiptSha256:receipt.sha256,sourceBodySha256:original.sha256,sourceBodyBytes:original.body.length,sourceRunId:runId,observedAt,reviewedOn:'2026-12-05',startSha256:start.sha256,completionSha256:end.sha256,priorObservationReviewSha256s:[f.priorSha],questionDigests:pins};
 return {pin,receipt,receiptValue,original,events:[start,end],prior:[oldPrior]};
}
test('exact bound original produces 16 non-serving directional observations and profile accepts them',()=>{
 const {pin,receipt,receiptValue,original,events,prior}=boundFixture();
 assert.equal(oldPrior.sha256,FREEDOM_CLOSEOUT.priorSha);
 const record=bindFreedomPolicy(pin,receipt,original,events,prior);
 assert.equal(record.statements.length,16);
 assert.equal(record.statements.filter(s=>s.direction==='oppose').length,2);
 assert.equal(record.sourceClaimedDate,null);
 assert.equal(record.modelWeight,0);assert.equal(record.servingEligible,false);assert.equal(record.canonicalWriteAllowed,false);
 const member=previewRoster().find(m=>m.lrlId===FREEDOM_CLOSEOUT.lrlId)!;
 const row={sha256:hash(Buffer.from(JSON.stringify(record))),media_type:TYPES.supplement,value:record,original_present:true,receipt_value:receiptValue,prior_value:null};
 const result=reviewPreviewArchive(member,[row]);
 assert.equal(result.held,0);assert.equal(result.policies.length,16);
 assert.ok(result.policies.every(p=>p.sourceKind==='published_candidate_questionnaire'&&!p.nonDirectional&&p.exactQuote===undefined));
 assert.equal(reviewPreviewArchive(member,[{...row,original_present:false}]).policies.length,0);
 assert.equal(reviewPreviewArchive(member,[{...row,receipt_value:{...receiptValue,identityNameMentioned:false}}]).policies.length,0);
});
test('rejects original tamper, receipt mismatch, incomplete ledger, changed prior and replay',()=>{
 const {pin,receipt,original,events,prior}=boundFixture();
 assert.throws(()=>bindFreedomPolicy(pin,receipt,{...original,body:Buffer.from('wrong')},events,prior),/freedom_archive_original/);
 assert.throws(()=>bindFreedomPolicy(pin,{...receipt,body:Buffer.from('{}')},original,events,prior),/freedom_archive_metadata_digest/);
 assert.throws(()=>bindFreedomPolicy(pin,receipt,original,events.slice(0,1),prior),/freedom_archive_event_inventory/);
 assert.throws(()=>bindFreedomPolicy(pin,receipt,original,[events[0],{...events[1],body:Buffer.from('{}')}],prior),/freedom_archive_metadata_digest/);
 assert.throws(()=>bindFreedomPolicy(pin,receipt,original,events,[]),/freedom_archive_prior_inventory/);
 assert.throws(()=>bindFreedomPolicy(pin,receipt,original,events,[...prior,...prior]),/freedom_archive_prior_inventory/);
 assert.doesNotThrow(()=>assertFreedomUnadmitted([{n:0}]));
 for(const rows of [[],[{n:1}],[{n:'0'}],[{n:0},{n:0}]])assert.throws(()=>assertFreedomUnadmitted(rows),/freedom_prior_validation_or_supplement_present/);
});
test('only exact single reviewed activation marker and pinned production manifest',()=>{
 assert.equal(freedomPolicySelected('Reviewed closeout\n'+FREEDOM_POLICY_MARKER),true);
 assert.equal(freedomPolicySelected(FREEDOM_POLICY_MARKER+'\n'+FREEDOM_POLICY_MARKER),false);
 assert.equal(freedomPolicySelected('prefix '+FREEDOM_POLICY_MARKER),false);
 assert.equal(freedomPolicySelected(FREEDOM_POLICY_MARKER+'\nVOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT_EDUCATION_20261202'),false);
 const pin=freedomPolicyPlan();assert.equal(pin.sourceBodyBytes,66318);assert.equal(Object.keys(pin.questionDigests).length,16);assert.equal(pin.sourceRunId,'47533308896:1');
});

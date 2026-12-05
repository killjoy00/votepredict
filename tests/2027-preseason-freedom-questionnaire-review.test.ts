import assert from 'node:assert/strict';
import test from 'node:test';
import {normalizedQuestionDigest,verifyFreedomResponseMatrix,extractFreedomTables,bindFreedomPolicy,type ExtractedResponseTable} from '../src/operations/2027-preseason-freedom-questionnaire-review.js';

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
 const html='<h1>Sara Bertschinger</h1><p>District: <b>20B</b></p><p>State House or Assembly</p><p>https://bertschingerforhouse.com/</p>'+tables.map(t=>'<table><thead><tr>'+[t.section,...t.columns].map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+t.rows.map(r=>'<tr><td><b>'+r.questionId+'.</b> '+r.questionText+'</td>'+r.responseCells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table>').join('');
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

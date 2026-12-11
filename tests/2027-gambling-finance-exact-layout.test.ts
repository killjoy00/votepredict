import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reviewExactHistoricalFinanceLocator as review} from '../src/evidence/2027-gambling-finance-exact-layout.js';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const head='Schedule A1 - Contributions from political committees';
const identity='Prairie Island Indian Community PAC  (30555)   Address';
const header='Date          Cash          In kind        Total';
const row='10/19/2024    250           0              250';
const source={originalSha256:'a'.repeat(64),page:3,reportVersionId:'12345:24:pcc:YE:0:0'};
const make=(lines=[head,identity,header,row],index=3)=>{
 const locator={...source,transactionLine:index+1,transactionLineSha256:sha(lines[index]),sourceUrl:'https://cfb.mn.gov/rptViewer/Main.php',amendment:0,layout:'modern',status:'pending'};
 const target={legacyRowKey:'b'.repeat(64),lrlId:'123',filerRegistration:'12345',counterpartyRegistration:'30555',date:'2024-10-19',amountCents:25000,requiredReview:'strict_retained_page_text_match_visual_pending',locators:[locator]};
 return {lines,locator,target};
};
test('exact source/row digest and independent cells allow review-only geometry candidate',()=>{
 const {lines,locator,target}=make();
 const r=review(lines.join('\n'),source,target,locator);
 assert.equal(r.disposition,'text_geometry_candidate');
 assert.equal(r.verifiedTransactions,0);
 assert.equal(r.visualCertifications,0);
 assert.equal(r.servingEligible,false);
 assert.equal(r.positionInferenceAllowed,false);
 assert.equal(r.canonicalWriteAllowed,false);
 assert.equal(r.visualReviewRequired,true);
 assert.equal(JSON.stringify(r).includes(identity),false);
 assert.equal(JSON.stringify(r).includes(row),false);
});
test('legacy geometry remains held even with modern-looking text',()=>{
 const {lines,locator,target}=make();
 assert.equal(review(lines.join('\n'),source,{...target,requiredReview:'legacy_column_geometry_hold'},locator).disposition,'geometry_hold');
});
test('no nearest identity, unknown header, duplicate row or source drift fallback',()=>{
 for(const lines of [
 [head,identity,'Other donor',header,row],
 [head,'Prairie Island Indian Community PAC  (30750)',header,row],
 [head,'Prairie Island Indian Community PAC  (30555)  Leech Lake PAC  40889',header,row],
 [head,identity,'Total          Cash          In kind        Date',row],
 [head,identity,header,'10/19/2024 250 0 250'],
 [head,identity,header,row,row],
 [head,identity,header,row,'Schedule B1 - Expenditures']
 ]){
  const index=lines.indexOf(row)>=0?lines.indexOf(row):lines.length-1;
  const {locator,target}=make(lines,index);
  assert.notEqual(review(lines.join('\n'),source,target,locator).disposition,'text_geometry_candidate');
 }
 const {lines,locator,target}=make();
 assert.equal(review(lines.join('\n'),{...source,page:4},target,locator).disposition,'source_pin_hold');
 assert.equal(review(lines.join('\n')+' changed',source,target,locator).disposition,'locator_hold');
});
test('wrong date, amount or arithmetic cannot yield candidate',()=>{
 for(const altered of ['10/20/2024    250           0              250','10/19/2024    250           5              250','10/19/2024    251           0              251']){
  const {lines,locator,target}=make([head,identity,header,altered]);
  assert.equal(review(lines.join('\n'),source,target,locator).disposition,'arithmetic_hold');
 }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const dir='docs/evaluation/source-proof/';
const read=(n:string)=>JSON.parse(readFileSync(dir+n,'utf8'));
const review=read('2027-olson-exception-semantic-qualification-20261211.json');
const sourceRows=[...read('2027-olson-profile-committee-20261206.json').rows,...read('2027-olson-profile-floor-3-20261206.json').rows];
const operator=read('2027-olson-operator-reconciliation-20261207.json');
test('seven exceptional Olson semantic qualifications preserve the immutable staged choices and exact original routing',()=>{
  assert.equal(review.rows.length,7);
  assert.equal(new Set(review.rows.map((x:any)=>x.eventKey)).size,7);
  assert.equal(review.summary.newNamedChoices,0);
  assert.equal(review.summary.originalsRetained,0);
  for(const p of review.inputs){
    const bytes=readFileSync(p.path);
    assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),p.blob);
  }
  for(const row of review.rows){
    const original=sourceRows.find(x=>x.eventKey===row.eventKey);
    assert.ok(original);
    for(const k of ['bill','choice','yeas','nays','outcome','firstPrintedPage','lastPrintedPage','actionKind'])assert.deepEqual(row[k],original[k]);
    assert.equal(row.journalPin.url,original.sourceUrl);
    assert.equal(row.journalPin.sha256,original.bodySha256);
    assert.equal(row.journalPin.bytes,original.bodyBytes);
    assert.equal(row.journalPin.originalRetained,false);
    const route=operator.rows.find((x:any)=>x.sourceUrl===original.sourceUrl);
    assert.ok(route.namedKeys.includes(row.eventKey));
    assert.equal(row.journalPin.archiveDisposition,'EXISTING_FROZEN_BATCH');
    assert.equal(row.journalPin.frozenBatch,route.frozenBatch);
    assert.equal(row.officialHistory.date,original.date);
    assert.equal(row.officialHistory.journal,original.journalNumber);
    assert.equal(row.officialHistory.page,original.firstPrintedPage);
    for(const k of ['servingEligible','canonicalWriteAllowed','activationAllowed'])assert.equal(row[k],false);
    assert.equal(row.modelWeight,0);
    assert.equal(row.independentReviewRequired,true);
  }
});
test('referrals and adverse reports remain distinct from favorable floor passage',()=>{
  const referral=review.rows.filter((x:any)=>x.semanticDisposition==='PROCEDURAL_REFERRAL_ONLY');
  const adverse=review.rows.filter((x:any)=>x.semanticDisposition==='ADVERSE_REPORT_NOT_PASSAGE');
  const passage=review.rows.filter((x:any)=>x.semanticDisposition==='EXACT_PASSAGE_EVENT_CORROBORATED');
  assert.equal(referral.length,4);
  assert.equal(adverse.length,1);
  assert.equal(passage.length,2);
  for(const row of [...referral,...adverse]){
    assert.equal(row.meetingDate,null);
    assert.equal(row.directionalPassageInferenceAllowed,false);
  }
  assert.equal(adverse[0].bill,'HB5333');
  assert.equal(adverse[0].choice,'yea');
  assert.match(adverse[0].outcome,/Adverse/);
  assert.ok(referral.find((x:any)=>x.bill==='HB4302').questionEvidenceLines.some((x:any)=>x.text==='Recreation.'));
  for(const row of passage){
    assert.equal(row.officialHistory.yeas,row.yeas);
    assert.equal(row.officialHistory.nays,row.nays);
    assert.equal(row.officialHistory.bill,row.bill);
  }
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  indexSenateOfficialBillLinkReceipt,querySenateOfficialBillLinks,replaySenateOfficialBillLinksFromLayout,
  verifySenateBillLinkSourceBytes,
} from '../src/operations/senate-official-bill-link-review.js';

const loaded = () => JSON.parse(readFileSync(new URL('../data/evaluation/senate-2026-null-bill-official-candidates-20261216.json', import.meta.url),'utf8'));
const indexed = () => indexSenateOfficialBillLinkReceipt(loaded());
const sha = (text:string|Uint8Array) => createHash('sha256').update(text).digest('hex');
test('public offline index conserves all 11 candidates and 731 choices with matter-level provenance and holds', () => {
  const i=indexed();
  assert.equal(i.rows.length,11);
  assert.equal(Object.keys(loaded().sources).length,6);
  assert.equal(i.rows.reduce((n,r)=>n+r.matchingNamedChoices,0),731);
  assert.equal(i.coverage.excludedNonBillResolutionQuestions,2);
  assert.equal(i.coverage.unassignedAmendmentQuestionsOutsideLiteralLabelBatch,59);
  const rows=querySenateOfficialBillLinks(i,{bill:'SF4401',amendment:'A21',disposition:'rejected'});
  assert.equal(rows.length,1);
  assert.equal(rows[0].event,'portion 2');
  assert.match(rows[0].provenance.motion,/#page=11$/);
  assert.match(rows[0].provenance.question,/#page=19$/);
  assert.match(rows[0].provenance.tally,/#page=19$/);
  assert.ok(i.rows.every(r=>!r.hold.canonicalWriteAllowed&&!r.hold.forecastEligible
    &&!r.hold.acceptedOriginalMatches&&!r.hold.asVotedVersionCertified));
});
test('repeated full-ballot fingerprint is not an event identity or same-day proxy', () => {
  const i=indexed();
  const a=querySenateOfficialBillLinks(i,{bill:'SF3699',amendment:'A52'})[0];
  const b=querySenateOfficialBillLinks(i,{bill:'SF4282',amendment:'A-4'})[0];
  assert.equal(a.namedChoiceSha256,b.namedChoiceSha256);
  assert.notEqual(a.key,b.key);
  assert.equal(querySenateOfficialBillLinks(i,{date:'2026-05-11',bill:'SF3699'}).length,2);
  const a101=querySenateOfficialBillLinks(i,{bill:'SF4612',amendment:'A101'})[0];
  assert.notEqual(a101.provenance.question,a101.provenance.tally);
  const first=querySenateOfficialBillLinks(i,{bill:'SF2077',amendment:'A58'})[0];
  assert.equal(first.disposition,'adopted');
  assert.deepEqual(first.laterDisposition?.questionLocation,{printedPage:4191,pdfPage:47});
  assert.equal(first.laterDisposition?.disposition,'rejected_after_reconsideration');
});
test('reject modified held flags, duplicate events and missing official source provenance', () => {
  for (const name of ['canonicalWriteAllowed','asVotedVersionCertified','forecastEligible']) {
    const r=loaded(); r[name]=true;
    assert.throws(()=>indexSenateOfficialBillLinkReceipt(r),/canonical source fingerprint/);
  }
  const r=loaded(); r.candidates[1]=r.candidates[0]; r.coverage.matchedNamedBinaryChoices++;
  assert.throws(()=>indexSenateOfficialBillLinkReceipt(r),/duplicate exact question/);
  const s=loaded(); s.sources['2026-05-12'].url='https://other.invalid/journals/2025-2026/20260512073.pdf';
  assert.throws(()=>indexSenateOfficialBillLinkReceipt(s),/original URL/);
  const m=loaded(); m.candidates[0].motionText=m.candidates[0].motionText.replace('4401','4301');
  assert.throws(()=>indexSenateOfficialBillLinkReceipt(m),/literally identify/);
  assert.throws(()=>querySenateOfficialBillLinks(indexed(),{bill:'SR69'}),/unknown bill-link filter/);
});
test('local original requires exact bytes and cannot match the legacy empty hash', () => {
  const body=Buffer.from('%PDF-EXAMPLE');
  assert.doesNotThrow(()=>verifySenateBillLinkSourceBytes({sha256:sha(body),bytes:body.length,url:'unused'},body));
  assert.throws(()=>verifySenateBillLinkSourceBytes({sha256:sha(''),bytes:body.length,url:'unused'},body),/SHA mismatch/);
  assert.throws(()=>verifySenateBillLinkSourceBytes({sha256:sha(body),bytes:body.length+1,url:'unused'},body),/bytes or SHA mismatch/);
});
test('parser matches exact question and immediate published result, and rejects swaps or extra names', () => {
  const privateFixture=loaded();
  const c=structuredClone(privateFixture.candidates.find((v:{billIdentifier:string})=>v.billIdentifier==='SF4612'));
  c.motionLocation={printedPage:901,pdfPage:1};
  c.questionLocation={printedPage:901,pdfPage:1};
  c.rollLocation={printedPages:[902],pdfPages:[2]};
  c.resultLocation={printedPage:902,pdfPage:2};
  c.yeas=2;c.nays=1;c.matchingNamedChoices=3;
  c.namedChoiceSha256=sha(JSON.stringify([['alex','yea'],['bailey','nay'],['casey','yea']]));
  privateFixture.candidates=[c];
  privateFixture.sources={'2026-04-29':privateFixture.sources['2026-04-29']};
  privateFixture.coverage.literalAmendmentLabelsReviewed=3;
  privateFixture.coverage.billLinks=1;
  privateFixture.coverage.matchedNamedBinaryChoices=3;
  const rows=indexSenateOfficialBillLinkReceipt(privateFixture).rows;
  const a='66TH DAY]  WEDNESDAY, APRIL 29, 2026  901';
  const b='902 JOURNAL OF THE SENATE [66TH DAY';
  const text=[a,c.motionText,c.questionText].join('\n')+'\f'
    +[b,'The roll was called, and there were yeas 2 and nays 1, as follows:',
      'Those who voted in the affirmative were:','Alex   Casey',
      'Pursuant to Rule 40, Senator Alex cast the affirmative vote on behalf of the following Senators: Casey.',
      'Those who voted in the negative were:','Bailey',c.resultText].join('\n')+'\f';
  const p=replaySenateOfficialBillLinksFromLayout(text,rows);
  assert.deepEqual(p.map(r=>[r.preservedNamedChoices,r.layoutMatchesReceipt,r.hold.canonicalWriteAllowed]),[[3,true,false]]);
  assert.throws(()=>replaySenateOfficialBillLinksFromLayout(text.replace('Alex   Casey','Alex   Bailey'),rows),/fingerprint differs or names duplicate/);
  assert.throws(()=>replaySenateOfficialBillLinksFromLayout(text.replace('\nBailey\n','\nBailey   Dev\n'),rows),/extra printed named/);
  assert.throws(()=>replaySenateOfficialBillLinksFromLayout(text.replace('WEDNESDAY, APRIL 29','THURSDAY, APRIL 30'),rows),/printed journal day or date/);
  assert.throws(()=>replaySenateOfficialBillLinksFromLayout(text.replace(c.questionText,c.questionText+'\n'+c.questionText),rows),/absent or repeated/);
  assert.throws(()=>replaySenateOfficialBillLinksFromLayout(text.replace(c.resultText,'The motion did not prevail. So the amendment was not adopted.'),rows),/result not immediate/);
});

import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareReviewedSenateJournalPassage, proveExactSenateJournalPassagePdf, verifyExactSenateJournalPassageText } from '../src/sources/minnesota/senate-journal-passage-proof.js';
import { parseSenateJournalText } from '../src/sources/minnesota/senate-journals.js';
import { reconcileHouseMemberName, senateJournalNameForms } from '../src/sources/minnesota/member-reconciliation.js';
import type { ExactSenatePassageExpectation } from '../src/sources/minnesota/senate-journal-passage-proof.js';
import type { MembershipCandidate } from '../src/sources/minnesota/member-reconciliation.js';

const x = JSON.parse(readFileSync(new URL('./fixtures/senate-hf100-apr28-reviewed-roll.json', import.meta.url), 'utf8')) as {
  excerpt: string; expected: ExactSenatePassageExpectation; roster: MembershipCandidate[]; expectedProxyCount: number;
};
const replay = (text = x.excerpt, expected = x.expected, roster = x.roster) =>
  verifyExactSenateJournalPassageText(text, expected, roster);

test('official HF100 excerpt matches exact published question, result, roll and public stable identities; Rule 40 is not counted twice', () => {
  const actual = replay();
  assert.deepEqual([actual.billIdentifier, actual.questionPrintedPage, actual.resultPrintedPage], ['HF100',6890,6891]);
  assert.deepEqual([actual.yeaCount,actual.nayCount,actual.passed,actual.ballots.length], [34,33,true,67]);
  assert.equal(new Set(actual.ballots.map(b=>b.legislatorId)).size,67);
  assert.equal(actual.ballots.filter(b=>b.proxyCastBy).length,x.expectedProxyCount);
  const note = actual.ballots.find(b=>b.sourceName==='Boldon');
  assert.equal(note?.choice,'yea');
  assert.equal(note?.proxyCastBy?.sourceName,'Morrison');
  const other = actual.ballots.find(b=>b.sourceName==='Westrom');
  assert.equal(other?.choice,'nay');
  assert.equal(other?.proxyCastBy?.sourceName,'Rasmusson');
  assert.equal(actual.asVotedVersionStatus,'not_established_by_journal_roll');
  assert.equal(actual.canonicalWriteAllowed,false);
});

test('the existing Senate candidate parser agrees with the independently extracted exact named roll', () => {
  const proof = replay();
  const candidates = parseSenateJournalText({text:x.excerpt,sourceUrl:x.expected.sourceUrl,sessionKey:'300',
    occurredOn:x.expected.occurredOn,knownMemberNames:x.roster.flatMap(senateJournalNameForms),allowRosterMismatch:true});
  const events = candidates.filter(e=>e.billIdentifier==='HF100'&&e.isPassage&&e.motionText===x.expected.question);
  assert.equal(events.length,1);
  const event = events[0];
  const choices = event.memberVotes.map(choice => {
    assert.ok(choice.choice==='yea'||choice.choice==='nay');
    const resolved = reconcileHouseMemberName(choice.sourceName,x.roster);
    assert.ok(resolved.status==='matched');
    return { ...choice, choice: choice.choice as 'yea' | 'nay',
      membershipId: resolved.membershipId, legislatorId: resolved.legislatorId };
  });
  const reviewed = { ...x.expected, yeaCount: event.yeaCount, nayCount: event.nayCount, otherCount: event.otherCount,
    passed: event.passed!, choices };
  assert.deepEqual(compareReviewedSenateJournalPassage(proof,reviewed),
    {journalRollMatchesReview:true,canonicalWriteAllowed:false});
  const wrong = structuredClone(reviewed);
  wrong.choices[0].legislatorId='lrl:wrong';
  assert.throws(()=>compareReviewedSenateJournalPassage(proof,wrong),/stable choice IDs/);
  assert.throws(()=>compareReviewedSenateJournalPassage(proof,{...reviewed,otherCount:1}),/reviewed candidate differ/);
});

test('do not select same-day repeated passage, tabling, motion, or a result after reconsideration', () => {
  const expected = x.expected;
  for (const question of ['The question was taken on the motion to table H.F. No. 100.',
    'The question was taken on the adoption of the Pratt motion.',
    'The question was taken on the repassage of H.F. No. 100, as amended.']) {
    assert.throws(()=>replay(x.excerpt.replace(expected.question,question)),/unique explicit bill question|literal question/);
  }
  assert.throws(()=>replay(x.excerpt.replace(expected.question,
    'The question was taken on the repassage of H.F. No. 100, as amended.\n'+expected.question)),/same-day passage/);
  assert.throws(()=>replay(x.excerpt.replace(expected.result,'The motion prevailed.\n'+expected.result)),/immediate exact/);
});

test('fail closed for wrong source/session, physical or printed pages, or different dates', () => {
  assert.throws(()=>replay(x.excerpt,{...x.expected,occurredOn:'2023-04-29'}),/session\/day/);
  assert.throws(()=>replay(x.excerpt,{...x.expected,sourceUrl:x.expected.sourceUrl+'?copy=1'}),/noncanonical/);
  assert.throws(()=>replay(x.excerpt,{...x.expected,questionPrintedPage:6891}),/literal question/);
  assert.throws(()=>replay(x.excerpt.replace('FRIDAY, APRIL 28, 2023','FRIDAY, APRIL 29, 2023')),/printed journal day/);
  assert.throws(()=>replay(x.excerpt.replace('-- 2 of 2 --','-- 3 of 3 --')),/physical page sequence/);
});

test('reject wrong tally, extra or duplicate named voters, stale roster or ambiguous surname', () => {
  const token = x.expected.question + '\nThe roll was called, and there were yeas 34 and nays 33, as follows:\nThose who voted in the affirmative were:\n';
  assert.ok(x.excerpt.includes(token+'Boldon'));
  assert.throws(()=>replay(x.excerpt.replace(token,token.replace('34 and nays 33','33 and nays 34'))),/printed roll and totals/);
  assert.throws(()=>replay(x.excerpt.replace(token,token+'Westrom\n')),/heading missing|duplicate voter|Rule 40/);
  assert.throws(()=>replay(x.excerpt.replace(token,token+'Carlson\n')),/duplicate voter/);
  const wrong = structuredClone(x.roster);
  const p = wrong.find(r=>r.aliases?.[0]==='Boldon')!;
  p.endsOn='2023-04-27';
  assert.throws(()=>replay(x.excerpt,x.expected,wrong),/unknown or ambiguous/);
  assert.throws(()=>replay(x.excerpt,x.expected,x.roster.map(r => ({...r,aliases:[...(r.aliases??[]),'Boldon']}))),/ambiguous/);
});

test('reject unsupported proxy attribution, false outcomes and old parser permissive trailing outcomes', () => {
  const marker='Pursuant to Rule 40, Senator Morrison cast the affirmative vote on behalf of the following\nSenators: Boldon, Dziedzic, Kunesh';
  assert.ok(x.excerpt.includes(marker));
  assert.throws(()=>replay(x.excerpt.replace(marker,marker.replace('Boldon','Westrom'))),/recipient absent/);
  assert.throws(()=>replay(x.excerpt.replace(marker,marker.replace('affirmative','negative'))),/wrong-side/);
  assert.throws(()=>replay(x.excerpt,{...x.expected,passed:false}),/immediate exact/);
  const wrong = 'So the bill, as amended, was passed over and its title was agreed to.';
  assert.throws(()=>replay(x.excerpt.replace(x.expected.result,wrong),{...x.expected,result:wrong}),/immediate exact/);
});

test('reject raw original byte/receipt mismatch before starting a PDF worker', async () => {
  const raw = new Uint8Array(1000); raw.set(Buffer.from('%PDF-'));
  await assert.rejects(proveExactSenateJournalPassagePdf(raw,{sha256:'f'.repeat(64),byteLength:1000},
    x.expected,x.roster),/original PDF fingerprint/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTexasQuestion,
  normalizeTexasBillIdentifier,
  parseTexasBillHistoryXml,
  parseTexasHouseJournalRecordVote,
  parseTexasSenateJournalRollCall,
  resolveTexasMemberName,
  type TexasRosterEntry,
} from '../src/sources/texas/tlo-rollcall-parser.js';

test('normalizeTexasBillIdentifier normalizes HB/SB/HJR/SJR formats cleanly', () => {
  assert.deepEqual(normalizeTexasBillIdentifier('H.B. No. 1942'), { identifier: 'HB1942', measureKind: 'HB' });
  assert.deepEqual(normalizeTexasBillIdentifier('HJR 155'), { identifier: 'HJR155', measureKind: 'HJR' });
  assert.deepEqual(normalizeTexasBillIdentifier('S.J.R. 0017'), { identifier: 'SJR17', measureKind: 'SJR' });
  assert.deepEqual(normalizeTexasBillIdentifier('no bill here'), { identifier: null, measureKind: null });
});

test('classifyTexasQuestion distinguishes 2nd reading, 3rd reading, amendments, and 2/3 constitutional resolutions', () => {
  const hjrPass = classifyTexasQuestion('HJR 155 was read third time and was finally passed by the following vote', 'HJR');
  assert.equal(hjrPass.voteKind, 'passage');
  assert.equal(hjrPass.isPassage, true);
  assert.equal(hjrPass.isConstitutionalResolution, true);
  assert.equal(hjrPass.requiresTwoThirds, true);

  const hbSecond = classifyTexasQuestion('HB 1942 was passed to engrossment on second reading', 'HB');
  assert.equal(hbSecond.voteKind, 'motion');
  assert.equal(hbSecond.isPassage, false);
  assert.equal(hbSecond.readingStage, '2nd_reading');

  const amend = classifyTexasQuestion('Amendment No. 7 to HJR 155 was adopted', 'HJR');
  assert.equal(amend.voteKind, 'amendment');
  assert.equal(amend.amendmentRef, '7');
  assert.equal(amend.isPassage, false);
});

test('parseTexasHouseJournalRecordVote parses Yeas, Nays, Present not voting, Absent, and verifies exact tally', () => {
  const sample = `
HJR 155 was read third time and was passed by (Record 1442): 3 Yeas, 2 Nays, 1 Present, not voting.
Yeas — Ashby; Bell, C.; Geren.
Nays — Cain; Harrison.
Present, not voting — Mr. Speaker.
Absent, Excused — Leach.
  `;
  const parsed = parseTexasHouseJournalRecordVote({
    session: '88R',
    occurredOn: '2023-05-10',
    journalPage: '3512',
    sourceUrl: 'https://journals.house.texas.gov/hjrnl/88r/pdf/88RDAY68FINAL.PDF',
    rawText: sample,
  });

  assert.equal(parsed.externalKey, 'tx-rv:88r:house:1442');
  assert.equal(parsed.billIdentifier, 'HJR155');
  assert.equal(parsed.measureKind, 'HJR');
  assert.equal(parsed.isPassage, true);
  assert.equal(parsed.requiresTwoThirds, true);
  assert.equal(parsed.yeaCount, 3);
  assert.equal(parsed.nayCount, 2);
  assert.equal(parsed.passed, true);
  assert.equal(parsed.tallyMatchesParsedNames, true);
  assert.equal(parsed.members.length, 7);
  assert.equal(parsed.members.find((m) => m.sourceMemberName === 'Bell, C.')?.choice, 'yea');
  assert.equal(parsed.members.find((m) => m.sourceMemberName === 'Leach')?.rawStatus, 'absent_excused');
});

test('parseTexasHouseJournalRecordVote flags tally mismatch when printed names disagree with counts', () => {
  const broken = `
HB 1942 was passed on third reading by (Record 999): 5 Yeas, 1 Nays.
Yeas — Ashby; Geren.
Nays — Cain.
  `;
  const parsed = parseTexasHouseJournalRecordVote({
    session: '88R',
    occurredOn: '05/11/2023',
    sourceUrl: 'https://journals.house.texas.gov/hjrnl/88r/pdf/sample.pdf',
    rawText: broken,
  });
  assert.equal(parsed.occurredOn, '2023-05-11');
  assert.equal(parsed.tallyMatchesParsedNames, false);
});

test('parseTexasSenateJournalRollCall parses comma-separated Senate journal roll calls accurately', () => {
  const senateSample = `
SB 12 was read third time and was finally passed by the following vote: Yeas 3, Nays 2.
Yeas: Bettencourt, Birdwell, Hughes.
Nays: Alvarado, Blanco.
Absent-excused: Gutierrez.
  `;
  const parsed = parseTexasSenateJournalRollCall({
    session: '88R',
    occurredOn: '2023-05-15',
    journalPage: '2104',
    sourceUrl: 'https://journals.senate.texas.gov/sjrnl/88r/pdf/88RSJ05-15-F.PDF',
    rawText: senateSample,
  });
  assert.equal(parsed.chamber, 'senate');
  assert.equal(parsed.billIdentifier, 'SB12');
  assert.equal(parsed.isPassage, true);
  assert.equal(parsed.requiresTwoThirds, false);
  assert.equal(parsed.tallyMatchesParsedNames, true);
  assert.equal(parsed.members.length, 6);
  assert.equal(parsed.members.filter((m) => m.choice === 'yea').length, 3);
  assert.equal(parsed.members.filter((m) => m.choice === 'nay').length, 2);
});

test('parseTexasBillHistoryXml extracts authors, sponsors, actions, and RV pointers', () => {
  const xml = `
<billhistory bill="HB 1942">
  <caption>Relating to the authorization and regulation of sports wagering.</caption>
  <authors>Leach | Geren</authors>
  <coauthors>Meyer; Kuempel</coauthors>
  <sponsors>Alvarado</sponsors>
  <cosponsors></cosponsors>
  <lastaction>05/12/2023 S Received from the House</lastaction>
  <actions>
    <action><date>02/06/2023</date><chamber>H</chamber><description>Filed</description></action>
    <action><date>05/11/2023</date><chamber>H</chamber><description>Passed RV #1488</description><journalPage>3601</journalPage></action>
  </actions>
</billhistory>
  `;
  const parsed = parseTexasBillHistoryXml({
    session: '88R',
    sourceUrl: 'ftp://ftp.legis.state.tx.us/bills/88r/billhistory/house_bills/HB01900_HB01999/HB%201942.xml',
    xml,
  });
  assert.equal(parsed.billIdentifier, 'HB1942');
  assert.deepEqual(parsed.authors, ['Leach', 'Geren']);
  assert.deepEqual(parsed.coauthors, ['Meyer', 'Kuempel']);
  assert.equal(parsed.actions.length, 2);
  assert.equal(parsed.actions[1].recordVoteNumber, 1488);
  assert.equal(parsed.actions[1].journalPage, '3601');
});

test('resolveTexasMemberName disambiguates surname+initial and holds ambiguous surnames fail-closed', () => {
  const roster: TexasRosterEntry[] = [
    { membershipId: 'm-cecil', lrlId: 101, fullName: 'Cecil Bell Jr.', normalizedFullName: 'cecil bell jr', lastName: 'bell', district: '3' },
    { membershipId: 'm-keith', lrlId: 102, fullName: 'Keith Bell', normalizedFullName: 'keith bell', lastName: 'bell', district: '4' },
    { membershipId: 'm-geren', lrlId: 103, fullName: 'Charlie Geren', normalizedFullName: 'charlie geren', lastName: 'geren', district: '99' },
  ];

  assert.equal(resolveTexasMemberName('Geren', roster).membershipId, 'm-geren');
  assert.equal(resolveTexasMemberName('Bell, C.', roster).membershipId, 'm-cecil');
  assert.equal(resolveTexasMemberName('Bell, K.', roster).membershipId, 'm-keith');

  const ambig = resolveTexasMemberName('Bell', roster);
  assert.equal(ambig.status, 'ambiguous');
  assert.equal(ambig.membershipId, null);
  assert.equal(ambig.candidates.length, 2);

  const missing = resolveTexasMemberName('Nonexistent', roster);
  assert.equal(missing.status, 'unresolved');
  assert.equal(missing.membershipId, null);
});

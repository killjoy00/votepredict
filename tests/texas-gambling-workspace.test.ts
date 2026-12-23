import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEXAS_GAMBLING_BILLS_SQL,
  TEXAS_GAMBLING_EVIDENCE_COUNT_SQL,
  classifyTexasGamblingTopic,
  loadTexasGamblingWorkspace,
} from '../src/sources/texas/gambling-workspace.js';
import {
  texasPublicEvidenceIngestionKey,
  validateTexasPublicEvidenceInput,
} from '../src/sources/texas/public-evidence.js';
import { TEXAS_MODEL_CORPUS_COUNTS_SQL } from '../src/sources/texas/forecast-readiness.js';

test('classifyTexasGamblingTopic classifies Texas gambling policy areas accurately', () => {
  assert.equal(classifyTexasGamblingTopic('Relating to authorizing interactive sports wagering in Texas'), 'sports_betting');
  assert.equal(classifyTexasGamblingTopic('Authorizing destination resort casinos'), 'casino_destination_resorts');
  assert.equal(classifyTexasGamblingTopic('Paid fantasy sports league definition'), 'fantasy_sports');
  assert.equal(classifyTexasGamblingTopic('Regulating eight-liner gambling devices'), 'sweepstakes_skill_machines');
  assert.equal(classifyTexasGamblingTopic('Relating to highway speed limits'), null);
});

test('loadTexasGamblingWorkspace returns verified 90R prefiles and historical events with us-tx SQL guards', async () => {
  const mockDb = {
    query: async () => ({ rows: [] }),
  };
  const data = await loadTexasGamblingWorkspace(mockDb as never);
  assert.equal(data.prefiles90R.length, 21);
  const hb598 = data.prefiles90R.find((prefile) => prefile.key === 'tx:90r:HB598:I');
  assert.equal(hb598?.measureKey, 'tx:90r:HB598');
  assert.equal(hb598?.filedOn, '2026-11-09');
  assert.equal(hb598?.actionStatus, 'prefiled_not_enacted');
  assert.ok(!data.verifiedHistoricalEvents.some((event) => event.measureKey === 'tx:90r:HB598'));
  for (const [bill, filedOn] of [
    ['SB194', '2026-11-09'],
    ['SB615', '2026-12-18'],
    ['HB1596', '2026-12-21'],
  ]) {
    const measureKey = `tx:90r:${bill}`;
    const prefile = data.prefiles90R.find((entry) => entry.key === `${measureKey}:I`);
    assert.equal(prefile?.measureKey, measureKey);
    assert.equal(prefile?.filedOn, filedOn);
    assert.equal(prefile?.actionStatus, 'prefiled_not_enacted');
    assert.ok(!data.verifiedHistoricalEvents.some((event) => event.measureKey === measureKey));
  }
  const eventTypes = Object.fromEntries(data.verifiedHistoricalEvents.map((event) => [event.key, event.eventType]));
  assert.equal(eventTypes['tx:88r:house:journal-record:1537'], 'third_reading_final_house_adoption');
  assert.equal(eventTypes['tx:89r:house:journal-record:3536'], 'amendment_adoption_not_bill_passage');
  assert.equal(eventTypes['tx:89r:house:journal-record:3537'], 'motion_to_table_amendment_not_bill_passage');
  assert.equal(eventTypes['tx:89r:house:journal-record:3538'], 'amendment_adoption_not_bill_passage');
  assert.equal(eventTypes['tx:89r:house:journal-record:3539'], 'second_reading_passage_to_engrossment');
  assert.equal(eventTypes['tx:89r:house:journal-record:3544'], 'third_reading_final_house_passage');
  assert.equal(eventTypes['tx:89r:house:journal-record:3632'], 'second_reading_passage_to_engrossment');
  assert.equal(eventTypes['tx:89r:house:journal-record:3679'], 'third_reading_final_house_passage');
  assert.equal(eventTypes['tx:89r:senate:journal:2025-02-27:SB28:floor-amendment-1'], 'senate_floor_amendment_failed_on_record_vote');
  assert.equal(data.priorOfficeCount, 18);
  assert.match(TEXAS_GAMBLING_BILLS_SQL, /j\.slug = 'us-tx'/);
  assert.match(TEXAS_GAMBLING_EVIDENCE_COUNT_SQL, /j\.slug = 'us-tx'/);
  assert.match(TEXAS_MODEL_CORPUS_COUNTS_SQL, /slug = 'us-tx'/);
});

test('validateTexasPublicEvidenceInput and ingestion key enforce provenance and determinism', () => {
  const valid = {
    lrlId: 5926,
    session: '90R' as const,
    billIdentifier: 'HB1031',
    stream: 'texas_media_interview' as const,
    evidenceKind: 'related_statement' as const,
    stance: 'neutral' as const,
    claim: 'Discussed fantasy sports legislation in local press interview.',
    sourceQuality: 'reputable_secondary' as const,
    fetchedAt: '2026-12-18T00:00:00Z',
    sourceUrl: 'https://www.texastribune.org/example-article',
    contentSha256: 'b'.repeat(64),
  };
  validateTexasPublicEvidenceInput(valid);
  const k1 = texasPublicEvidenceIngestionKey(valid);
  const k2 = texasPublicEvidenceIngestionKey({ ...valid, claim: '  DISCUSSED fantasy sports legislation in local press interview. ' });
  assert.equal(k1, k2);
  assert.throws(() => validateTexasPublicEvidenceInput({ ...valid, contentSha256: 'short' }));
});

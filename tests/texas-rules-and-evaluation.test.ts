import test from 'node:test';
import assert from 'node:assert/strict';
import { texasPassageRule, texasQuorumRequirement } from '../src/forecasting/texas-rules.js';
import {
  TEXAS_DEFAULT_HOLDOUT_SESSION,
  TEXAS_DEFAULT_TRAIN_SESSIONS,
  assessTexasModelReadiness,
  computeProbabilityMetrics,
  evaluateTexasFloorBaseline,
  evaluateTexasIntroductionBaseline,
  type TexasFloorVoteEventRecord,
  type TexasIntroRecord,
} from '../src/evaluation/texas-evaluation.js';

test('texasPassageRule enforces exact House/Senate ordinary, 2/3 quorum, 2/3 HJR/SJR, and Senate 5/9 blocker rules', () => {
  assert.equal(texasQuorumRequirement('house'), 100);
  assert.equal(texasQuorumRequirement('senate'), 21);

  assert.equal(texasPassageRule({ chamber: 'house', measureKind: 'HB' }).requiredYesBaseline, 76);
  assert.equal(texasPassageRule({ chamber: 'senate', measureKind: 'SB' }).requiredYesBaseline, 16);

  // Constitutional amendments require 2/3 of elected membership
  assert.equal(texasPassageRule({ chamber: 'house', measureKind: 'HJR' }).requiredYesBaseline, 100);
  assert.equal(texasPassageRule({ chamber: 'senate', measureKind: 'SJR' }).requiredYesBaseline, 21);

  // Immediate effect also requires 2/3 of elected membership
  assert.equal(texasPassageRule({ chamber: 'house', measureKind: 'HB', immediateEffect: true }).requiredYesBaseline, 100);

  // Senate 5/9 blocker-bill suspension (18 of 31)
  assert.equal(texasPassageRule({ chamber: 'senate', senateBlockerSuspension: true }).requiredYesBaseline, 18);
  assert.throws(() => texasPassageRule({ chamber: 'house', senateBlockerSuspension: true }));

  // Votes cast below 2/3 quorum must fail closed
  assert.throws(() => texasPassageRule({ chamber: 'house', measureKind: 'HB', votesCast: 99 }));
  assert.equal(texasPassageRule({ chamber: 'house', measureKind: 'HB', votesCast: 120 }).requiredYesBaseline, 61);
});

test('evaluateTexasIntroductionBaseline trains strictly on 87R/88R and scores untouched 89R holdout by measure slice', () => {
  const records: TexasIntroRecord[] = [
    ...Array.from({ length: 40 }, (_, i) => ({
      session: '87R' as const, chamber: 'house' as const, measureKind: 'HB' as const, identifier: `HB${i + 1}`, passedOriginatingChamber: i < 10,
    })),
    ...Array.from({ length: 40 }, (_, i) => ({
      session: '88R' as const, chamber: 'house' as const, measureKind: 'HJR' as const, identifier: `HJR${i + 1}`, passedOriginatingChamber: i < 2,
    })),
    ...Array.from({ length: 20 }, (_, i) => ({
      session: '89R' as const, chamber: 'house' as const, measureKind: 'HB' as const, identifier: `HB${i + 1}`, passedOriginatingChamber: i < 5,
    })),
    ...Array.from({ length: 20 }, (_, i) => ({
      session: '89R' as const, chamber: 'house' as const, measureKind: 'HJR' as const, identifier: `HJR${i + 1}`, passedOriginatingChamber: i < 1,
    })),
  ];

  const report = evaluateTexasIntroductionBaseline(records);
  assert.deepEqual(report.trainSessions, TEXAS_DEFAULT_TRAIN_SESSIONS);
  assert.equal(report.holdoutSession, TEXAS_DEFAULT_HOLDOUT_SESSION);
  assert.equal(report.trainCount, 80);
  assert.equal(report.holdoutCount, 40);
  assert.ok(report.overall.brierScore >= 0 && report.overall.brierScore < 0.25);
  assert.ok(report.bySlice['house:HB'].observations === 20);
  assert.ok(report.bySlice['house:HJR'].observations === 20);
});

test('evaluateTexasFloorBaseline performs leakage-safe prequential scoring across ordinary bills and 2/3 resolutions', () => {
  const mkSenators = (yesCount: number) =>
    Array.from({ length: 31 }, (_, i) => ({
      legislatorKey: `tx-lrl:${5000 + i}`,
      party: i < 19 ? 'REP' : 'DEM',
      choice: (i < yesCount ? 'yea' : 'nay') as 'yea' | 'nay',
    }));

  const events: TexasFloorVoteEventRecord[] = [
    { eventKey: 'tx-87r-1', session: '87R', chamber: 'senate', measureKind: 'SB', identifier: 'SB1', occurredOn: '2021-04-10', passed: true, memberVotes: mkSenators(20) },
    { eventKey: 'tx-88r-1', session: '88R', chamber: 'senate', measureKind: 'SB', identifier: 'SB2', occurredOn: '2023-04-12', passed: true, memberVotes: mkSenators(19) },
    { eventKey: 'tx-89r-early-1', session: '89R', chamber: 'senate', measureKind: 'SB', identifier: 'SB3', occurredOn: '2025-03-10', passed: true, memberVotes: mkSenators(19) },
    { eventKey: 'tx-89r-early-2', session: '89R', chamber: 'senate', measureKind: 'SB', identifier: 'SB4', occurredOn: '2025-03-18', passed: true, memberVotes: mkSenators(19) },
    { eventKey: 'tx-89r-early-3', session: '89R', chamber: 'senate', measureKind: 'SB', identifier: 'SB5', occurredOn: '2025-03-25', passed: true, memberVotes: mkSenators(19) },
    { eventKey: 'tx-89r-early-4', session: '89R', chamber: 'senate', measureKind: 'SB', identifier: 'SB6', occurredOn: '2025-04-02', passed: true, memberVotes: mkSenators(19) },
    // 89R holdout on same date: ordinary SB passes with 19/31 (>=16), constitutional SJR fails with 19/31 (<21)
    { eventKey: 'tx-89r-sb', session: '89R', chamber: 'senate', measureKind: 'SB', identifier: 'SB10', occurredOn: '2025-04-15', passed: true, memberVotes: mkSenators(19) },
    { eventKey: 'tx-89r-sjr', session: '89R', chamber: 'senate', measureKind: 'SJR', identifier: 'SJR10', occurredOn: '2025-04-15', passed: false, memberVotes: mkSenators(19) },
  ];

  const report = evaluateTexasFloorBaseline(events);
  assert.equal(report.trainEvents, 2);
  assert.equal(report.holdoutEvents, 6);
  assert.equal(report.memberMetrics.observations, 186);
  assert.equal(report.byMeasureType.ordinary_bill.events, 5);
  assert.equal(report.byMeasureType.constitutional_resolution.events, 1);
  assert.ok(report.memberMetrics.accuracy > 0.8);
  assert.equal(report.chamberPassageMetrics.accuracy, 1);
});

test('assessTexasModelReadiness fails closed until minimum corpus gates are met', () => {
  const empty = assessTexasModelReadiness({
    trainIntroBills: 0, holdoutIntroBills: 0, trainFloorEvents: 0, holdoutFloorEvents: 0, holdoutMemberVotes: 0,
  });
  assert.equal(empty.introReady, false);
  assert.equal(empty.floorReady, false);
  assert.equal(empty.blockers.length, 5);

  const ready = assessTexasModelReadiness({
    trainIntroBills: 14973, holdoutIntroBills: 8719, trainFloorEvents: 250, holdoutFloorEvents: 120, holdoutMemberVotes: 15000,
  });
  assert.equal(ready.introReady, true);
  assert.equal(ready.floorReady, true);
  assert.equal(ready.blockers.length, 0);

  const metrics = computeProbabilityMetrics([{ probability: 0.9, outcome: 1 }, { probability: 0.1, outcome: 0 }]);
  assert.equal(metrics.accuracy, 1);
  assert.ok(metrics.brierScore < 0.02);
});

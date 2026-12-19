import { estimateMemberProbability } from '@/forecasting/member-model';
import { simulateChamber } from '@/forecasting/chamber';
import { texasPassageRule, type TexasChamberSlug, type TexasMeasureKind } from '@/forecasting/texas-rules';
import { TEXAS_JURISDICTION_SLUG, type TexasRegularSessionCode } from '@/sources/texas/sessions';

export const TEXAS_INTRO_BASELINE_VERSION = 'tx-intro-eb-v1' as const;
export const TEXAS_MEMBER_BASELINE_VERSION = 'tx-member-eb-v1-decay180' as const;
export const TEXAS_DEFAULT_TRAIN_SESSIONS: readonly TexasRegularSessionCode[] = ['87R', '88R'];
export const TEXAS_DEFAULT_HOLDOUT_SESSION: TexasRegularSessionCode = '89R';
export const TEXAS_DECAY_HALF_LIFE_DAYS = 180;

export const TEXAS_READINESS_THRESHOLDS = {
  minTrainIntroBills: 5000,
  minHoldoutIntroBills: 2000,
  minTrainFloorEvents: 100,
  minHoldoutFloorEvents: 40,
  minHoldoutMemberVotes: 2000,
} as const;

export interface TexasIntroRecord {
  session: TexasRegularSessionCode;
  chamber: TexasChamberSlug;
  measureKind: TexasMeasureKind;
  identifier: string;
  passedOriginatingChamber: boolean;
}

export interface TexasFloorMemberVoteRecord {
  legislatorKey: string;
  party: string;
  choice: 'yea' | 'nay';
}

export interface TexasFloorVoteEventRecord {
  eventKey: string;
  session: TexasRegularSessionCode;
  chamber: TexasChamberSlug;
  measureKind: TexasMeasureKind;
  identifier: string;
  occurredOn: string;
  passed: boolean;
  immediateEffect?: boolean;
  senateBlockerSuspension?: boolean;
  memberVotes: readonly TexasFloorMemberVoteRecord[];
}

export interface TexasProbabilityMetrics {
  observations: number;
  positiveRate: number;
  brierScore: number;
  logLoss: number;
  accuracy: number;
  ece: number;
}

export interface TexasIntroEvaluationReport {
  jurisdiction: typeof TEXAS_JURISDICTION_SLUG;
  modelVersion: typeof TEXAS_INTRO_BASELINE_VERSION;
  trainSessions: readonly TexasRegularSessionCode[];
  holdoutSession: TexasRegularSessionCode;
  trainCount: number;
  holdoutCount: number;
  overall: TexasProbabilityMetrics;
  bySlice: Record<string, TexasProbabilityMetrics>;
}

export interface TexasFloorEvaluationReport {
  jurisdiction: typeof TEXAS_JURISDICTION_SLUG;
  modelVersion: typeof TEXAS_MEMBER_BASELINE_VERSION;
  trainSessions: readonly TexasRegularSessionCode[];
  holdoutSession: TexasRegularSessionCode;
  trainEvents: number;
  holdoutEvents: number;
  memberMetrics: TexasProbabilityMetrics;
  chamberPassageMetrics: TexasProbabilityMetrics;
  chamberYesCountMae: number;
  byMeasureType: Record<'ordinary_bill' | 'constitutional_resolution', {
    events: number;
    chamberPassageMetrics: TexasProbabilityMetrics;
    yesCountMae: number;
  }>;
}

export interface TexasModelReadinessAssessment {
  jurisdiction: typeof TEXAS_JURISDICTION_SLUG;
  introReady: boolean;
  floorReady: boolean;
  blockers: string[];
  observed: {
    trainIntroBills: number;
    holdoutIntroBills: number;
    trainFloorEvents: number;
    holdoutFloorEvents: number;
    holdoutMemberVotes: number;
  };
}

function clampProb(p: number): number {
  return Math.min(0.995, Math.max(0.005, p));
}

export function computeProbabilityMetrics(
  pairs: readonly { probability: number; outcome: 0 | 1 }[],
): TexasProbabilityMetrics {
  if (pairs.length === 0) {
    return { observations: 0, positiveRate: 0, brierScore: 0, logLoss: 0, accuracy: 0, ece: 0 };
  }
  let brier = 0;
  let ll = 0;
  let correct = 0;
  let pos = 0;
  const bins = Array.from({ length: 10 }, () => ({ n: 0, pSum: 0, ySum: 0 }));

  for (const { probability, outcome } of pairs) {
    const p = clampProb(probability);
    pos += outcome;
    brier += (p - outcome) ** 2;
    ll += -(outcome * Math.log(p) + (1 - outcome) * Math.log(1 - p));
    if ((p >= 0.5 ? 1 : 0) === outcome) correct += 1;
    const binIdx = Math.min(9, Math.floor(p * 10));
    bins[binIdx].n += 1;
    bins[binIdx].pSum += p;
    bins[binIdx].ySum += outcome;
  }

  let ece = 0;
  for (const bin of bins) {
    if (bin.n > 0) {
      ece += (bin.n / pairs.length) * Math.abs(bin.pSum / bin.n - bin.ySum / bin.n);
    }
  }

  return {
    observations: pairs.length,
    positiveRate: pos / pairs.length,
    brierScore: brier / pairs.length,
    logLoss: ll / pairs.length,
    accuracy: correct / pairs.length,
    ece,
  };
}

/**
 * Chronological empirical-Bayes introduction-stage evaluation for Texas
 * (default: 87R + 88R train -> untouched 89R holdout), stratified by chamber
 * and measure type (HB/SB vs HJR/SJR).
 */
export function evaluateTexasIntroductionBaseline(
  records: readonly TexasIntroRecord[],
  options: {
    trainSessions?: readonly TexasRegularSessionCode[];
    holdoutSession?: TexasRegularSessionCode;
    priorStrength?: number;
  } = {},
): TexasIntroEvaluationReport {
  const trainSessions = options.trainSessions ?? TEXAS_DEFAULT_TRAIN_SESSIONS;
  const holdoutSession = options.holdoutSession ?? TEXAS_DEFAULT_HOLDOUT_SESSION;
  const priorStrength = options.priorStrength ?? 20;

  const train = records.filter((r) => trainSessions.includes(r.session));
  const holdout = records.filter((r) => r.session === holdoutSession);

  const globalPos = train.filter((r) => r.passedOriginatingChamber).length;
  const globalRate = train.length > 0 ? globalPos / train.length : 0.15;

  const sliceStats = new Map<string, { pos: number; total: number }>();
  for (const r of train) {
    const key = `${r.chamber}:${r.measureKind}`;
    const cur = sliceStats.get(key) ?? { pos: 0, total: 0 };
    cur.total += 1;
    if (r.passedOriginatingChamber) cur.pos += 1;
    sliceStats.set(key, cur);
  }

  const allPairs: Array<{ probability: number; outcome: 0 | 1 }> = [];
  const slicePairs = new Map<string, Array<{ probability: number; outcome: 0 | 1 }>>();

  for (const r of holdout) {
    const key = `${r.chamber}:${r.measureKind}`;
    const stat = sliceStats.get(key);
    const probability = stat
      ? (stat.pos + priorStrength * globalRate) / (stat.total + priorStrength)
      : globalRate;
    const outcome: 0 | 1 = r.passedOriginatingChamber ? 1 : 0;
    allPairs.push({ probability, outcome });
    const list = slicePairs.get(key) ?? [];
    list.push({ probability, outcome });
    slicePairs.set(key, list);
  }

  const bySlice: Record<string, TexasProbabilityMetrics> = {};
  for (const [k, pairs] of slicePairs.entries()) {
    bySlice[k] = computeProbabilityMetrics(pairs);
  }

  return {
    jurisdiction: TEXAS_JURISDICTION_SLUG,
    modelVersion: TEXAS_INTRO_BASELINE_VERSION,
    trainSessions,
    holdoutSession,
    trainCount: train.length,
    holdoutCount: holdout.length,
    overall: computeProbabilityMetrics(allPairs),
    bySlice,
  };
}

function decayWeight(priorDate: string, targetDate: string, halfLifeDays: number): number {
  const days = Math.max(0, (Date.parse(`${targetDate}T00:00:00Z`) - Date.parse(`${priorDate}T00:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(days)) return 1;
  return Math.pow(0.5, days / halfLifeDays);
}

/**
 * Strict date-ordered prequential floor-vote evaluation for Texas.
 * All events occurring on date D are scored strictly before any outcome on
 * date D enters member or party history (zero same-day or future leakage).
 * Applies exact Texas constitutional thresholds (ordinary majority vs 2/3 HJR/SJR).
 */
export function evaluateTexasFloorBaseline(
  events: readonly TexasFloorVoteEventRecord[],
  options: {
    trainSessions?: readonly TexasRegularSessionCode[];
    holdoutSession?: TexasRegularSessionCode;
    halfLifeDays?: number;
  } = {},
): TexasFloorEvaluationReport {
  const trainSessions = options.trainSessions ?? TEXAS_DEFAULT_TRAIN_SESSIONS;
  const holdoutSession = options.holdoutSession ?? TEXAS_DEFAULT_HOLDOUT_SESSION;
  const halfLifeDays = options.halfLifeDays ?? TEXAS_DECAY_HALF_LIFE_DAYS;

  const relevant = [...events]
    .filter((e) => trainSessions.includes(e.session) || e.session === holdoutSession)
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.eventKey.localeCompare(b.eventKey));

  const byDate = new Map<string, TexasFloorVoteEventRecord[]>();
  for (const e of relevant) {
    const bucket = byDate.get(e.occurredOn) ?? [];
    bucket.push(e);
    byDate.set(e.occurredOn, bucket);
  }

  // Rolling strictly-past history observations
  const globalHistory: Array<{ date: string; yea: boolean }> = [];
  const partyHistory = new Map<string, Array<{ date: string; yea: boolean }>>();
  const memberHistory = new Map<string, Array<{ date: string; yea: boolean }>>();

  const memberPairs: Array<{ probability: number; outcome: 0 | 1 }> = [];
  const chamberPairs: Array<{ probability: number; outcome: 0 | 1 }> = [];
  let yesErrorSum = 0;
  let holdoutEvents = 0;

  const sliceBuckets: Record<'ordinary_bill' | 'constitutional_resolution', {
    pairs: Array<{ probability: number; outcome: 0 | 1 }>;
    yesErrorSum: number;
  }> = {
    ordinary_bill: { pairs: [], yesErrorSum: 0 },
    constitutional_resolution: { pairs: [], yesErrorSum: 0 },
  };

  const decayedRate = (rows: readonly { date: string; yea: boolean }[] | undefined, asOfDate: string) => {
    if (!rows || rows.length === 0) return { yes: 0, total: 0 };
    let yes = 0;
    let total = 0;
    for (const r of rows) {
      const w = decayWeight(r.date, asOfDate, halfLifeDays);
      total += w;
      if (r.yea) yes += w;
    }
    return { yes, total };
  };

  for (const [date, dayEvents] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    // 1. Score all holdout events on `date` BEFORE updating history with `date`
    for (const event of dayEvents) {
      if (event.session !== holdoutSession) continue;
      holdoutEvents += 1;

      const global = decayedRate(globalHistory, date);
      const memberProbs: number[] = [];
      let actualYeas = 0;

      for (const mv of event.memberVotes) {
        const partyKey = `${event.chamber}:${mv.party}`;
        const memKey = `${event.chamber}:${mv.legislatorKey}`;
        const est = estimateMemberProbability({
          memberId: mv.legislatorKey,
          party: mv.party,
          global,
          partyHistory: decayedRate(partyHistory.get(partyKey), date),
          memberHistory: decayedRate(memberHistory.get(memKey), date),
        }, { minimumGlobalSupport: 1 });
        const prob = est.probability ?? 0.5;
        const outcome: 0 | 1 = mv.choice === 'yea' ? 1 : 0;
        if (outcome === 1) actualYeas += 1;
        memberProbs.push(prob);
        memberPairs.push({ probability: prob, outcome });
      }

      const ruleSpec = texasPassageRule({
        chamber: event.chamber,
        measureKind: event.measureKind,
        immediateEffect: event.immediateEffect,
        senateBlockerSuspension: event.senateBlockerSuspension,
        votesCast: event.memberVotes.length >= (event.chamber === 'house' ? 100 : 21) ? event.memberVotes.length : undefined,
      });
      const sim = simulateChamber(memberProbs, ruleSpec.rule, { systematicSigmaVotes: 0 });
      const chamberOutcome: 0 | 1 = event.passed ? 1 : 0;
      const err = Math.abs(sim.expectedYes - actualYeas);

      chamberPairs.push({ probability: sim.passageProbability, outcome: chamberOutcome });
      yesErrorSum += err;

      const sliceKey = (event.measureKind === 'HJR' || event.measureKind === 'SJR')
        ? 'constitutional_resolution'
        : 'ordinary_bill';
      sliceBuckets[sliceKey].pairs.push({ probability: sim.passageProbability, outcome: chamberOutcome });
      sliceBuckets[sliceKey].yesErrorSum += err;
    }

    // 2. Append `date` outcomes to history AFTER scoring `date`
    for (const event of dayEvents) {
      for (const mv of event.memberVotes) {
        const yea = mv.choice === 'yea';
        globalHistory.push({ date, yea });
        const partyKey = `${event.chamber}:${mv.party}`;
        const pList = partyHistory.get(partyKey) ?? [];
        pList.push({ date, yea });
        partyHistory.set(partyKey, pList);

        const memKey = `${event.chamber}:${mv.legislatorKey}`;
        const mList = memberHistory.get(memKey) ?? [];
        mList.push({ date, yea });
        memberHistory.set(memKey, mList);
      }
    }
  }

  return {
    jurisdiction: TEXAS_JURISDICTION_SLUG,
    modelVersion: TEXAS_MEMBER_BASELINE_VERSION,
    trainSessions,
    holdoutSession,
    trainEvents: relevant.filter((e) => trainSessions.includes(e.session)).length,
    holdoutEvents,
    memberMetrics: computeProbabilityMetrics(memberPairs),
    chamberPassageMetrics: computeProbabilityMetrics(chamberPairs),
    chamberYesCountMae: holdoutEvents > 0 ? yesErrorSum / holdoutEvents : 0,
    byMeasureType: {
      ordinary_bill: {
        events: sliceBuckets.ordinary_bill.pairs.length,
        chamberPassageMetrics: computeProbabilityMetrics(sliceBuckets.ordinary_bill.pairs),
        yesCountMae: sliceBuckets.ordinary_bill.pairs.length > 0
          ? sliceBuckets.ordinary_bill.yesErrorSum / sliceBuckets.ordinary_bill.pairs.length
          : 0,
      },
      constitutional_resolution: {
        events: sliceBuckets.constitutional_resolution.pairs.length,
        chamberPassageMetrics: computeProbabilityMetrics(sliceBuckets.constitutional_resolution.pairs),
        yesCountMae: sliceBuckets.constitutional_resolution.pairs.length > 0
          ? sliceBuckets.constitutional_resolution.yesErrorSum / sliceBuckets.constitutional_resolution.pairs.length
          : 0,
      },
    },
  };
}

export function assessTexasModelReadiness(input: {
  trainIntroBills: number;
  holdoutIntroBills: number;
  trainFloorEvents: number;
  holdoutFloorEvents: number;
  holdoutMemberVotes: number;
}): TexasModelReadinessAssessment {
  const blockers: string[] = [];
  if (input.trainIntroBills < TEXAS_READINESS_THRESHOLDS.minTrainIntroBills) {
    blockers.push(`Need >= ${TEXAS_READINESS_THRESHOLDS.minTrainIntroBills} training introduced bills (have ${input.trainIntroBills})`);
  }
  if (input.holdoutIntroBills < TEXAS_READINESS_THRESHOLDS.minHoldoutIntroBills) {
    blockers.push(`Need >= ${TEXAS_READINESS_THRESHOLDS.minHoldoutIntroBills} holdout introduced bills (have ${input.holdoutIntroBills})`);
  }
  if (input.trainFloorEvents < TEXAS_READINESS_THRESHOLDS.minTrainFloorEvents) {
    blockers.push(`Need >= ${TEXAS_READINESS_THRESHOLDS.minTrainFloorEvents} training floor roll-call events (have ${input.trainFloorEvents})`);
  }
  if (input.holdoutFloorEvents < TEXAS_READINESS_THRESHOLDS.minHoldoutFloorEvents) {
    blockers.push(`Need >= ${TEXAS_READINESS_THRESHOLDS.minHoldoutFloorEvents} holdout floor roll-call events (have ${input.holdoutFloorEvents})`);
  }
  if (input.holdoutMemberVotes < TEXAS_READINESS_THRESHOLDS.minHoldoutMemberVotes) {
    blockers.push(`Need >= ${TEXAS_READINESS_THRESHOLDS.minHoldoutMemberVotes} holdout named member votes (have ${input.holdoutMemberVotes})`);
  }

  return {
    jurisdiction: TEXAS_JURISDICTION_SLUG,
    introReady: input.trainIntroBills >= TEXAS_READINESS_THRESHOLDS.minTrainIntroBills
      && input.holdoutIntroBills >= TEXAS_READINESS_THRESHOLDS.minHoldoutIntroBills,
    floorReady: input.trainFloorEvents >= TEXAS_READINESS_THRESHOLDS.minTrainFloorEvents
      && input.holdoutFloorEvents >= TEXAS_READINESS_THRESHOLDS.minHoldoutFloorEvents
      && input.holdoutMemberVotes >= TEXAS_READINESS_THRESHOLDS.minHoldoutMemberVotes,
    blockers,
    observed: input,
  };
}

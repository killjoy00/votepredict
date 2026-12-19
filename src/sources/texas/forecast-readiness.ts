import { pool } from '@/lib/db';
import type { Pool } from 'pg';
import { texasPassageRule, texasQuorumRequirement } from '@/forecasting/texas-rules';
import {
  assessTexasModelReadiness,
  TEXAS_DEFAULT_HOLDOUT_SESSION,
  TEXAS_DEFAULT_TRAIN_SESSIONS,
  TEXAS_READINESS_THRESHOLDS,
  type TexasModelReadinessAssessment,
} from '@/evaluation/texas-evaluation';

type Queryable = Pick<Pool, 'query'>;

export interface TexasForecastReadinessView {
  trainSessions: readonly string[];
  holdoutSession: string;
  thresholds: typeof TEXAS_READINESS_THRESHOLDS;
  readiness: TexasModelReadinessAssessment;
  rules: Array<{
    label: string;
    chamber: 'House' | 'Senate';
    requiredYes: number;
    quorum: number;
    basis: string;
  }>;
}

export const TEXAS_MODEL_CORPUS_COUNTS_SQL = `
  WITH tx AS (SELECT id FROM jurisdictions WHERE slug = 'us-tx' LIMIT 1)
  SELECT
    (SELECT count(*)::int FROM bills b JOIN legislative_sessions s ON s.id = b.session_id JOIN tx ON s.jurisdiction_id = tx.id WHERE s.slug IN ('87r', '88r')) AS train_intro_bills,
    (SELECT count(*)::int FROM bills b JOIN legislative_sessions s ON s.id = b.session_id JOIN tx ON s.jurisdiction_id = tx.id WHERE s.slug = '89r') AS holdout_intro_bills,
    (SELECT count(*)::int FROM vote_events ve JOIN legislative_sessions s ON s.id = ve.session_id JOIN tx ON s.jurisdiction_id = tx.id WHERE ve.is_passage AND s.slug IN ('87r', '88r')) AS train_floor_events,
    (SELECT count(*)::int FROM vote_events ve JOIN legislative_sessions s ON s.id = ve.session_id JOIN tx ON s.jurisdiction_id = tx.id WHERE ve.is_passage AND s.slug = '89r') AS holdout_floor_events,
    (SELECT count(*)::int FROM member_votes mv JOIN vote_events ve ON ve.id = mv.vote_event_id JOIN legislative_sessions s ON s.id = ve.session_id JOIN tx ON s.jurisdiction_id = tx.id WHERE ve.is_passage AND s.slug = '89r' AND mv.choice IN ('yea', 'nay')) AS holdout_member_votes
`;

export async function loadTexasForecastReadiness(db: Queryable = pool): Promise<TexasForecastReadinessView> {
  const houseOrd = texasPassageRule({ chamber: 'house', measureKind: 'HB' });
  const houseHjr = texasPassageRule({ chamber: 'house', measureKind: 'HJR' });
  const senateOrd = texasPassageRule({ chamber: 'senate', measureKind: 'SB' });
  const senateSjr = texasPassageRule({ chamber: 'senate', measureKind: 'SJR' });
  const senateBlocker = texasPassageRule({ chamber: 'senate', senateBlockerSuspension: true });

  let observed = {
    trainIntroBills: 0,
    holdoutIntroBills: 0,
    trainFloorEvents: 0,
    holdoutFloorEvents: 0,
    holdoutMemberVotes: 0,
  };

  try {
    const res = await db.query<{
      train_intro_bills: number;
      holdout_intro_bills: number;
      train_floor_events: number;
      holdout_floor_events: number;
      holdout_member_votes: number;
    }>(TEXAS_MODEL_CORPUS_COUNTS_SQL);
    const r = res.rows[0];
    if (r) {
      observed = {
        trainIntroBills: r.train_intro_bills,
        holdoutIntroBills: r.holdout_intro_bills,
        trainFloorEvents: r.train_floor_events,
        holdoutFloorEvents: r.holdout_floor_events,
        holdoutMemberVotes: r.holdout_member_votes,
      };
    }
  } catch {
    // Fail closed to zero observed counts
  }

  return {
    trainSessions: TEXAS_DEFAULT_TRAIN_SESSIONS,
    holdoutSession: TEXAS_DEFAULT_HOLDOUT_SESSION,
    thresholds: TEXAS_READINESS_THRESHOLDS,
    readiness: assessTexasModelReadiness(observed),
    rules: [
      { label: 'Ordinary House bill (HB / SB)', chamber: 'House', requiredYes: houseOrd.requiredYesBaseline, quorum: texasQuorumRequirement('house'), basis: houseOrd.basis },
      { label: 'House constitutional amendment (HJR / SJR)', chamber: 'House', requiredYes: houseHjr.requiredYesBaseline, quorum: texasQuorumRequirement('house'), basis: houseHjr.basis },
      { label: 'Ordinary Senate bill (SB / HB)', chamber: 'Senate', requiredYes: senateOrd.requiredYesBaseline, quorum: texasQuorumRequirement('senate'), basis: senateOrd.basis },
      { label: 'Senate regular-order suspension (blocker bill)', chamber: 'Senate', requiredYes: senateBlocker.requiredYesBaseline, quorum: texasQuorumRequirement('senate'), basis: senateBlocker.basis },
      { label: 'Senate constitutional amendment (SJR / HJR)', chamber: 'Senate', requiredYes: senateSjr.requiredYesBaseline, quorum: texasQuorumRequirement('senate'), basis: senateSjr.basis },
    ],
  };
}

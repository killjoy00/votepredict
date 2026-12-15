import { pool } from '@/lib/db';
import type { Pool, PoolClient } from 'pg';
import { ScorecardError, type ForecastOutcomeCandidate } from './scorecard';
import { PROSPECTIVE_EVIDENCE_OWNER_USER_ID, PROSPECTIVE_EVIDENCE_SESSION } from './prospective-evidence-plan';

// Canonical vote intake is independently authorized and verified. This matcher
// never promotes a staged candidate document, guesses an outcome, or matches
// by bill number alone across sessions.
export const SAFE_PASSAGE_MATCH_SQL = `
       ve.bill_id = f.bill_id
       AND ve.session_id = b.session_id
       AND (f.session_id IS NULL OR ve.session_id = f.session_id)
       AND ve.chamber_id = f.target_chamber_id
       AND ve.is_passage = true
       AND ve.passed IS NOT NULL
       AND ve.occurred_on > f.created_at::date
       AND f.target_kind = CASE c.slug WHEN 'house' THEN 'house_floor_passage' WHEN 'senate' THEN 'senate_floor_passage' END`;

// Only the authenticated owner Operations surface may opt into this exact
// system cohort. Ordinary callers and the scheduler retain exact owner scope.
export const OWNER_OPERATIONS_SCOPE_SQL = `
  (f.owner_user_id = $1 OR ($2::boolean
    AND f.owner_user_id = '${PROSPECTIVE_EVIDENCE_OWNER_USER_ID}'
    AND f.target_type = 'bill'
    AND EXISTS (SELECT 1 FROM legislative_sessions s WHERE s.id = f.session_id AND s.slug = '${PROSPECTIVE_EVIDENCE_SESSION}')))`;

export async function ownerOperationsForecastOwner(forecastId: string, authenticatedOwnerId: string): Promise<string> {
  const result = await pool.query<{owner_user_id:string}>(`
    SELECT f.owner_user_id FROM forecasts f
     WHERE ${OWNER_OPERATIONS_SCOPE_SQL}
       AND EXISTS (SELECT 1 FROM chambers c JOIN jurisdictions j ON j.id=c.jurisdiction_id AND j.slug='us-mn' WHERE c.id=f.target_chamber_id)
       AND f.id = $3 AND f.archived_at IS NULL
       AND f.target_type = 'bill'`, [authenticatedOwnerId, true, forecastId]);
  if (!result.rows[0]) throw new ScorecardError('NOT_FOUND','Forecast not found.');
  return result.rows[0].owner_user_id;
}

async function candidates(db: Pick<Pool | PoolClient, 'query'>, forecastId: string, ownerUserId: string): Promise<ForecastOutcomeCandidate[]> {
  const result = await db.query<{
    id: string; occurred_on: string; yea_count: number; nay_count: number;
    passed: boolean | null; motion_text: string; external_key: string;
  }>(`
    SELECT ve.id, ve.occurred_on::text, ve.yea_count, ve.nay_count,
           ve.passed, ve.motion_text, ve.external_key
      FROM forecasts f
      JOIN bills b ON b.id = f.bill_id
      JOIN chambers c ON c.id = f.target_chamber_id
      JOIN legislative_sessions s ON s.id=b.session_id AND s.jurisdiction_id=c.jurisdiction_id
      JOIN jurisdictions j ON j.id=c.jurisdiction_id AND j.slug='us-mn'
      JOIN vote_events ve ON ${SAFE_PASSAGE_MATCH_SQL}
     WHERE f.id = $1 AND f.owner_user_id = $2
       AND f.target_type = 'bill' AND f.archived_at IS NULL
     ORDER BY ve.occurred_on DESC, ve.id DESC`, [forecastId, ownerUserId]);
  return result.rows.map(row => ({
    id: row.id, occurredOn: row.occurred_on, yeaCount: Number(row.yea_count),
    nayCount: Number(row.nay_count), passed: row.passed,
    motionText: row.motion_text, externalKey: row.external_key,
  }));
}

export async function listSafeOutcomeCandidates(forecastId: string, ownerUserId: string): Promise<ForecastOutcomeCandidate[]> {
  return candidates(pool, forecastId, ownerUserId);
}

export async function resolveSafeForecastOutcome(input: {
  forecastId: string; ownerUserId: string; voteEventId: string;
}): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query(`
      SELECT f.id FROM forecasts f JOIN chambers c ON c.id=f.target_chamber_id JOIN jurisdictions j ON j.id=c.jurisdiction_id AND j.slug='us-mn' WHERE f.id=$1 AND f.owner_user_id=$2
       AND f.target_type='bill' AND f.archived_at IS NULL FOR UPDATE OF f`, [input.forecastId,input.ownerUserId]);
    if (!locked.rows.length) throw new ScorecardError('NOT_FOUND','Forecast not found.');
    const existing = await client.query<{vote_event_id:string}>(`
      SELECT vote_event_id FROM forecast_resolutions WHERE forecast_id=$1`, [input.forecastId]);
    if (existing.rows[0]) {
      if (existing.rows[0].vote_event_id !== input.voteEventId) {
        throw new ScorecardError('INVALID_OUTCOME','An official vote is already linked. Conflicting corrections require independent review.');
      }
      await client.query('COMMIT');
      return; // exact repeat: no resolution, timestamp, metadata or schedule mutation
    }
    const matching = await candidates(client,input.forecastId,input.ownerUserId);
    const selected = matching.find(row=>row.id===input.voteEventId);
    if (!selected) throw new ScorecardError('INVALID_OUTCOME','The selected vote must be an official matching passage event on a later calendar date than the frozen forecast.');
    const prospective = input.ownerUserId===PROSPECTIVE_EVIDENCE_OWNER_USER_ID;
    if (prospective && matching.length!==1) {
      throw new ScorecardError('INVALID_OUTCOME','Multiple official passage candidates require independent reconciliation before resolving the prospective forecast.');
    }
    // Alias collisions must not turn one member into two outcomes. A mapped
    // membership from another session/chamber is not an official member choice.
    const invalidMembers = await client.query(`
      SELECT mv.membership_id
        FROM member_votes mv
        JOIN vote_events ve ON ve.id=mv.vote_event_id
        LEFT JOIN memberships m ON m.id=mv.membership_id
       WHERE mv.vote_event_id=$1 AND mv.membership_id IS NOT NULL
       GROUP BY mv.membership_id
      HAVING count(*)>1 OR bool_or(m.id IS NULL OR m.session_id<>ve.session_id OR m.chamber_id<>ve.chamber_id)
       LIMIT 1`,[input.voteEventId]);
    if (invalidMembers.rows.length) throw new ScorecardError('INVALID_OUTCOME','Duplicate or mismatched member outcome requires independent reconciliation.');
    const preVote = await client.query(`
      SELECT id FROM forecast_revisions WHERE forecast_id=$1
       AND generated_at::date < $2::date
       AND (NOT $3::boolean OR research_mode='quick')
       LIMIT 1`,[input.forecastId,selected.occurredOn,prospective]);
    if (!preVote.rows.length) throw new ScorecardError('INVALID_OUTCOME','No strictly pre-vote forecast revision is available to score.');
    const inserted = await client.query(`
      INSERT INTO forecast_resolutions(forecast_id,vote_event_id,metadata)
      VALUES($1,$2,'{"resolutionSource":"verified_official_floor_vote"}'::jsonb)
      ON CONFLICT(forecast_id) DO NOTHING RETURNING id`,[input.forecastId,input.voteEventId]);
    if (!inserted.rows.length) {
      const winner=await client.query<{vote_event_id:string}>('SELECT vote_event_id FROM forecast_resolutions WHERE forecast_id=$1',[input.forecastId]);
      if (winner.rows[0]?.vote_event_id!==input.voteEventId) throw new ScorecardError('INVALID_OUTCOME','Conflicting concurrent resolution requires independent review.');
      await client.query('COMMIT');
      return;
    }
    await client.query('UPDATE forecast_schedules SET enabled=false, updated_at=now() WHERE forecast_id=$1 AND enabled=true',[input.forecastId]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

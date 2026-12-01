import { pool } from '@/lib/db';
import type { ChamberPartyCount, StoredSession } from './command-center-model';

export type SectionResult<T> = { ok: true; data: T } | { ok: false };
export async function readSection<T>(read: () => Promise<T>): Promise<SectionResult<T>> {
  try { return { ok: true, data: await read() }; }
  catch { return { ok: false }; }
}

// A recorded current flag is not proof of seating or that a chamber is meeting.
export const CURRENT_SESSION_SQL = `
  SELECT s.id, s.slug, s.name, s.starts_on::text, s.ends_on::text,
         current_date::text AS as_of
    FROM legislative_sessions s
    JOIN jurisdictions j ON j.id = s.jurisdiction_id
   WHERE j.slug = 'us-mn' AND s.is_current
   ORDER BY s.slug
   LIMIT 2`;

export async function loadCurrentSession() {
  const { rows } = await pool.query<StoredSession>(CURRENT_SESSION_SQL);
  return rows.length === 1 ? rows[0] : null;
}

export const COMPOSITION_SQL = `
  SELECT c.slug AS chamber_slug, c.name AS chamber_name, m.party,
         count(DISTINCT m.legislator_id)::int AS members
    FROM legislative_sessions s
    JOIN chambers c ON c.jurisdiction_id = s.jurisdiction_id
    LEFT JOIN memberships m ON m.chamber_id = c.id AND m.session_id = s.id
      AND (m.starts_on IS NULL OR m.starts_on <= current_date)
      AND (m.ends_on IS NULL OR m.ends_on >= current_date)
   WHERE s.id = $1 AND s.is_current
     AND s.starts_on <= current_date AND s.ends_on >= current_date
     AND c.slug IN ('house', 'senate')
   GROUP BY c.slug, c.name, m.party
   ORDER BY c.slug, members DESC, m.party`;

export async function loadComposition(sessionId: string) {
  return (await pool.query<ChamberPartyCount>(COMPOSITION_SQL, [sessionId])).rows;
}

export interface LegislativeActivity {
  kind: 'vote' | 'bill-action';
  id: string;
  bill_id: string | null;
  identifier: string | null;
  description: string;
  occurred_on: string;
  chamber_name: string | null;
  yea: number | null;
  nay: number | null;
  passed: boolean | null;
}

// Only actual dated records for the selected session; retrieval times are not legislative events.
export const ACTIVITY_SQL = `
  WITH recent_votes AS (
    SELECT 'vote'::text AS kind, v.id, b.id AS bill_id, b.identifier,
           left(v.motion_text, 240) AS description, v.occurred_on,
           c.name AS chamber_name, v.yea_count AS yea, v.nay_count AS nay, v.passed
      FROM vote_events v
      JOIN chambers c ON c.id = v.chamber_id
      LEFT JOIN bills b ON b.id = v.bill_id AND b.session_id = v.session_id
     WHERE v.session_id = $1 AND v.occurred_on <= current_date
     ORDER BY v.occurred_on DESC, v.id DESC LIMIT 6
  ), recent_actions AS (
    SELECT 'bill-action'::text AS kind, b.id, b.id AS bill_id, b.identifier,
           left(b.title, 240) AS description,
           (b.latest_action_at AT TIME ZONE 'America/Chicago')::date AS occurred_on,
           c.name AS chamber_name, NULL::int AS yea, NULL::int AS nay, NULL::boolean AS passed
      FROM bills b
      LEFT JOIN chambers c ON c.id = b.originating_chamber_id
     WHERE b.session_id = $1 AND b.latest_action_at IS NOT NULL
       AND b.latest_action_at <= now()
     ORDER BY b.latest_action_at DESC, b.id DESC LIMIT 6
  )
  SELECT kind, id, bill_id, identifier, description, occurred_on::text,
         chamber_name, yea, nay, passed
    FROM (SELECT * FROM recent_votes UNION ALL SELECT * FROM recent_actions) events
   ORDER BY occurred_on DESC, kind, id DESC
   LIMIT 8`;

export async function loadRecentActivity(sessionId: string) {
  return (await pool.query<LegislativeActivity>(ACTIVITY_SQL, [sessionId])).rows;
}

interface Freshness {
  latest_source_at: string | null;
  last_ingestion_at: string | null;
  last_ingestion_status: string | null;
}
export const FRESHNESS_SQL = `
  SELECT
    (SELECT max(fetched_at)::text FROM source_documents WHERE session_id = $1) AS latest_source_at,
    (SELECT started_at::text FROM ingestion_runs ORDER BY started_at DESC, id DESC LIMIT 1) AS last_ingestion_at,
    (SELECT status FROM ingestion_runs ORDER BY started_at DESC, id DESC LIMIT 1) AS last_ingestion_status`;

export async function loadFreshness(sessionId: string | null) {
  const { rows } = await pool.query<Freshness>(FRESHNESS_SQL, [sessionId]);
  return rows[0];
}

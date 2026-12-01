import { pool } from '@/lib/db';
import type { ChamberPartyCount, StoredSession } from './command-center-model';
import { ACTIVITY_SQL, COMPOSITION_SQL, CURRENT_SESSION_SQL, FRESHNESS_SQL } from './command-center-sql';

export type SectionResult<T> = { ok: true; data: T } | { ok: false };
export async function readSection<T>(read: () => Promise<T>): Promise<SectionResult<T>> {
  try { return { ok: true, data: await read() }; }
  catch { return { ok: false }; }
}

// A recorded current flag is not proof of seating or that a chamber is meeting.

export async function loadCurrentSession() {
  const { rows } = await pool.query<StoredSession>(CURRENT_SESSION_SQL);
  return rows.length === 1 ? rows[0] : null;
}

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
  source_url: string | null;
  bill_status: string | null;
  yea: number | null;
  nay: number | null;
  passed: boolean | null;
}

// Only actual dated records for the selected session; retrieval times are not legislative events.

export async function loadRecentActivity(sessionId: string) {
  return (await pool.query<LegislativeActivity>(ACTIVITY_SQL, [sessionId])).rows;
}

interface Freshness {
  latest_source_at: string | null;
  last_ingestion_at: string | null;
  last_ingestion_status: string | null;
}

export async function loadFreshness(sessionId: string | null) {
  const { rows } = await pool.query<Freshness>(FRESHNESS_SQL, [sessionId]);
  return rows[0];
}

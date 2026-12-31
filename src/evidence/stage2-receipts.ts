import type { PoolClient } from 'pg';
import { isDeepStrictEqual } from 'node:util';

export const STAGE2_VINTAGE = '20261230';
type Reader = Pick<PoolClient, 'query'>;
type State = 'us-mn' | 'us-tx';

export function isWaveReceipt(key: string) {
  return /^(?:receipt:mn-(?:house-cmte-(?:recovery-2025-26|minutes-2021-24|roster)|house-leadership|ext-scorecard)|tx:(?:senate-cmte-vote|floor-unanimous|floor-prev-roll|tec-outside-(?:notice|direct|spac)|stmt-wave|questionnaire-wave)):/.test(key);
}

// The reviewed source determines eligibility before the SQL lookup. Never let an
// added, stale, or reordered database row change the returned evidence.
export async function storedReceipts<T extends {usableAfter: string | null}>(
  db: Reader, state: State, subject: string, cutoff: number | null, approved: T[], key: (r: T) => string,
): Promise<T[]> {
  if (!approved.length) return approved;
  if (cutoff !== null && (!Number.isFinite(cutoff) ||
      approved.some(r => !(Date.parse(r.usableAfter ?? '') < cutoff)))) return [];
  if (state === 'us-mn' ? !/^lrl:[1-9]\d*$/.test(subject) :
      state !== 'us-tx' || !/^tx-(lrl|bill):/.test(subject)) return [];
  const keys = approved.map(key);
  let rows: { receipt_key: string; receipt: T }[];
  try {
    const schema = await db.query("SELECT to_regclass('public.stage2_receipts') IS NOT NULL AS present");
    if (!schema.rows[0]?.present) return approved;
    rows = (await db.query<{ receipt_key: string; receipt: T }>(
      `SELECT receipt_key, receipt FROM public.stage2_receipts
       WHERE jurisdiction=$1 AND vintage=$2 AND subject=$3 AND usable_after < $4::timestamptz
         AND receipt_key=ANY($5::text[])`,
      [state, STAGE2_VINTAGE, subject, cutoff === null ? 'infinity' : new Date(cutoff).toISOString(), keys],
    )).rows;
  } catch {
    // Offline and pre-migration installations use the same verified source bundle.
    return approved;
  }
  const found = new Map(rows.map(r => [r.receipt_key, r.receipt]));
  if (found.size !== approved.length || rows.length !== approved.length) return approved;
  const result: T[] = [];
  for (const row of approved) {
    const stored = found.get(key(row));
    if (!stored || !isDeepStrictEqual(stored, JSON.parse(JSON.stringify(row)))) return approved;
    result.push(stored);
  }
  return result;
}

export async function storedMemberReceipts<T extends { key: string; seatId?: string | null; usableAfter: string | null }>(
  db: Reader, state: State, subject: string, cutoff: number | null, records: T[],
): Promise<T[]> {
  const wave = records.filter(r => isWaveReceipt(r.key));
  if (!wave.length) return records;
  // Seat identity is resolved at the request clock, never persisted on the person.
  const approved = state === 'us-tx' ? wave.map(r => ({ ...r, seatId: null })) : wave;
  const stored = await storedReceipts(db, state, subject, cutoff, approved, r => r.key);
  if (stored === approved) return records;
  if (!stored.length) return records.filter(r => !isWaveReceipt(r.key));
  let i = 0;
  return records.map(r => {
    if (!isWaveReceipt(r.key)) return r;
    const data = stored[i++];
    if (state === 'us-tx') data.seatId = r.seatId;
    return data;
  });
}

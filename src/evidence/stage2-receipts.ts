import { isFollowup, loadMemberContext } from './stage2-followup';
import type { PoolClient } from 'pg';

export const STAGE2_VINTAGE = '20261230';
type Reader = Pick<PoolClient, 'query'>;
type State = 'us-mn' | 'us-tx';
type Kind = 'members' | 'pac' | 'bills';

/** Where a reader's Stage 2 receipts came from. Shown to callers, never inferred. */
export type Stage2ReceiptSource =
  | { source: 'db'; vintage: string }
  | { source: 'bundle'; reason: 'table_missing' | 'never_admitted' | 'database_unavailable' }
  | { source: 'none'; reason: 'invalid_request' };

// House committee ballots were extended after the 20261228 projection, so every one is stored here.
export function isWaveReceipt(key: string) {
  return /^(?:receipt:mn-(?:house-cmte-(?:rollcall|recovery-2025-26|minutes-2021-24|roster)|house-leadership|ext-scorecard)|tx:(?:senate-cmte-vote|floor-unanimous|floor-prev-roll|tec-outside-(?:notice|direct|spac)|stmt-wave|questionnaire-wave)):/.test(key);
}

/** Rows the frozen 20261228 projection covers. Later summaries are computed from other records at each cutoff. */
export function isInFrozenProjection(key: string) {
  return !key.startsWith('tx-document:') && !key.startsWith('mn-context:') && !isFollowup(key) && !isWaveReceipt(key) && !/^tx:(?:tec-outside-pac-summary|senate-committee-votes):/.test(key);
}

const MISSING_SCHEMA = new Set(['42P01', '42703', '42883', '3F000']);

/** A schema that predates the requested object. Any other SQL error is a real failure. */
export function isMissingSchema(error: unknown): boolean {
  return MISSING_SCHEMA.has((error as { code?: string } | null)?.code ?? '');
}

/** No answer from PostgreSQL at all, as opposed to a query it rejected or a bug here. */
export function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error) || error instanceof TypeError || error instanceof ReferenceError ||
      error instanceof RangeError || error instanceof SyntaxError) return false;
  const code = (error as { code?: string }).code ?? '';
  return !/^[0-9A-Z]{5}$/.test(code) || code.startsWith('08') || code.startsWith('57P0');
}

function validSubject(state: State, kind: Kind, subject: string) {
  if (state === 'us-mn') return kind === 'members' && /^lrl:[1-9]\d*$/.test(subject);
  return state === 'us-tx' && (kind === 'bills'
    ? /^tx-bill:(?:8[6-9]R|87[123]|88[1234]|89[12]):[A-Z]+\d+$/.test(subject)
    : /^tx-lrl:[1-9]\d*$/.test(subject));
}

/**
 * PostgreSQL is authoritative once a state's receipts are admitted. Corrections, removals
 * and additions there change what readers return. The reviewed source bundle answers only
 * when the table does not exist or that scope was never admitted, and the result says so.
 * Query errors propagate.
 */
export async function loadStage2Receipts<T>(
  db: Reader, state: State, kind: Kind, subjects: readonly string[], cutoff: number | null,
  bundled: (subject: string) => T[], options: { includeDerivedUnanimous?: boolean } = {},
): Promise<{ bySubject: Map<string, T[]>; origin: Stage2ReceiptSource }> {
  const bySubject = new Map<string, T[]>(subjects.map(s => [s, []]));
  if ((cutoff !== null && !Number.isFinite(cutoff)) || !subjects.every(s => validSubject(state, kind, s))) {
    return { bySubject, origin: { source: 'none', reason: 'invalid_request' } };
  }
  const fallback = (reason: 'table_missing' | 'never_admitted') => {
    for (const s of subjects) bySubject.set(s, bundled(s));
    return { bySubject, origin: { source: 'bundle' as const, reason } };
  };
  // Ask before reading, so a missing table cannot abort the caller's transaction.
  const schema = await db.query("SELECT to_regclass('public.stage2_receipts') IS NOT NULL AS present");
  if (!schema.rows[0]?.present) return fallback('table_missing');
  const { rows } = await db.query<{ subject: string; receipt: T }>(
    `SELECT subject, receipt FROM public.stage2_receipts
      WHERE jurisdiction=$1 AND vintage=$2 AND subject=ANY($3::text[]) AND usable_after < $4::timestamptz
        AND (receipt_key LIKE 'tx:tec-outside-purpose:%') = $5
        AND ($6 OR receipt_key NOT LIKE 'tx:floor-%')
      ORDER BY subject, usable_after DESC, receipt_key`,
    [state, STAGE2_VINTAGE, subjects, cutoff === null ? 'infinity' : new Date(cutoff).toISOString(),
      kind === 'pac', options.includeDerivedUnanimous === true],
  );
  if (!rows.length) {
    // Admission is one transaction per state and scope. Any row proves the scope is stored.
    const admitted = await db.query<{ admitted: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM public.stage2_receipts
         WHERE jurisdiction=$1 AND vintage=$2 AND (subject LIKE 'tx-bill:%') = $3) AS admitted`,
      [state, STAGE2_VINTAGE, kind === 'bills']);
    if (!admitted.rows[0]?.admitted) return fallback('never_admitted');
  }
  for (const row of rows) bySubject.get(row.subject)!.push(row.receipt);
  return { bySubject, origin: { source: 'db', vintage: STAGE2_VINTAGE } };
}

/** Replace the bundled wave rows of a member's records with the stored rows. Callers sort. */
export function replaceWaveReceipts<T extends { key: string; seatId?: string | null }>(
  records: T[], stored: T[], origin: Stage2ReceiptSource, seatId?: string | null,
): T[] {
  if (origin.source === 'bundle') return records;
  // Seat identity is resolved at the request clock, never persisted on the person.
  if (seatId !== undefined) for (const r of stored) r.seatId = seatId;
  const ballots = stored.some(r => r.key.startsWith('tx:senate-cmte-vote:'));
  return [...records.filter(r => !isWaveReceipt(r.key) &&
    !(ballots && r.key.startsWith('tx:senate-committee-votes:'))), ...stored];
}

export async function storedMemberReceipts<T extends { key: string; seatId?: string | null }>(
  db: Reader, state: State, subject: string, cutoff: number | null, records: T[],
  options: { includeDerivedUnanimous?: boolean; seatId?: string | null } = {},
): Promise<{ records: T[]; origin: Stage2ReceiptSource }> {
  const { bySubject, origin } = await loadStage2Receipts<T>(db, state, 'members', [subject], cutoff, () => [], options);
  const merged = replaceWaveReceipts(records, bySubject.get(subject)!, origin,
    state === 'us-tx' ? options.seatId ?? null : undefined);
  return { records: await loadMemberContext(db, state, merged, cutoff), origin };
}

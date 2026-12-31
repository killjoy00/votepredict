import type { PoolClient } from 'pg';
import { isDeepStrictEqual } from 'node:util';
import { isInFrozenProjection, isMissingSchema } from './stage2-receipts';

const SNAPSHOT = '20261228';

// Resolve identity and apply the state-specific cutoff first. Read the entire
// member snapshot before family filters or pagination. Match by stable key, not
// JSONB field order or PostgreSQL row order. Never splice two partial snapshots.
// This snapshot is a frozen review: rows that differ from the reviewed bundle are not
// served. The gambling tag is derived from the caption at read time, not reviewed here.
export async function storedProjection<T extends {key:string; gamblingRelated?:boolean}>(
  db: Pick<PoolClient,'query'>, state: 'us-mn'|'us-tx', key: string,
  cutoffMs: number|null, approved: T[], vintage: '20261228'|'20261229-publications'|'20261229-search'=SNAPSHOT,
): Promise<T[]> {
  if (!approved.length || (cutoffMs !== null && !Number.isFinite(cutoffMs))) return approved;
  const cutoff = cutoffMs === null ? 'infinity' : new Date(cutoffMs).toISOString();
  let rows: {receipt:T}[];
  try {
    rows = (await db.query<{receipt:T}>(`
      SELECT receipt FROM public.projected_evidence_asof($1,$2,$3,$4::timestamptz)`,
    [state,vintage,key,cutoff])).rows.filter(r=>isInFrozenProjection(r.receipt?.key ?? ''));
  } catch (error) {
    // The existing verified bundle supports pre-migration databases. Real failures propagate.
    if (!isMissingSchema(error)) throw error;
    return approved;
  }
  if (rows.length!==approved.length) return approved;
  const byKey = new Map(rows.map(r=>[r.receipt?.key,r.receipt]));
  if (byKey.size!==approved.length) return approved;
  const ordered: T[] = [];
  for (const row of approved) {
    const result = byKey.get(row.key);
    // JSONB omits optional undefined attributes in the serialized original.
    if (!result) return approved;
    if (row.gamblingRelated !== undefined) result.gamblingRelated = row.gamblingRelated;
    if (!isDeepStrictEqual(result,JSON.parse(JSON.stringify(row)))) return approved;
    ordered.push(result);
  }
  return ordered;
}

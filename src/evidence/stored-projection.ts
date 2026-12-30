import type { PoolClient } from 'pg';
import { isDeepStrictEqual } from 'node:util';

const SNAPSHOT = '20261228';

// Resolve identity and apply the state-specific cutoff first. Read the entire
// member snapshot before family filters or pagination. Match by stable key, not
// JSONB field order or PostgreSQL row order. Never splice two partial snapshots.
export async function storedProjection<T extends {key:string}>(
  db: Pick<PoolClient,'query'>, state: 'us-mn'|'us-tx', key: string,
  cutoffMs: number|null, approved: T[], vintage: '20261228'|'20261229-publications'|'20261229-search'=SNAPSHOT,
): Promise<T[]> {
  if (!approved.length || (cutoffMs !== null && !Number.isFinite(cutoffMs))) return approved;
  const cutoff = cutoffMs === null ? 'infinity' : new Date(cutoffMs).toISOString();
  let rows: {receipt:T}[];
  try {
    rows = (await db.query<{receipt:T}>(`
      SELECT receipt FROM public.projected_evidence_asof($1,$2,$3,$4::timestamptz)
      LIMIT $5`, [state,vintage,key,cutoff,approved.length+1])).rows;
  } catch {
    // The existing verified bundle supports offline readers and pre-migration databases.
    return approved;
  }
  if (rows.length!==approved.length) return approved;
  const byKey = new Map(rows.map(r=>[r.receipt?.key,r.receipt]));
  if (byKey.size!==approved.length) return approved;
  const ordered: T[] = [];
  for (const row of approved) {
    const result = byKey.get(row.key);
    // JSONB omits optional undefined attributes in the serialized original.
    if (!result || !isDeepStrictEqual(result,JSON.parse(JSON.stringify(row)))) return approved;
    ordered.push(result);
  }
  return ordered;
}

import { NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import {
  UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
  extractLrlId,
  filterUnifiedMinnesotaEvidence,
  loadMinnesotaUnifiedMemberEvidence,
  parseCutoffInstant,
  loadProjectedMinnesotaReceipts,
} from '@/evidence/minnesota-unified-evidence';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ legislatorId: string }> },
) {
  await requireOwner();

  const { legislatorId } = await context.params;
  const projected = /^lrl:[1-9]\d*$/.test(legislatorId);
  if (!projected && !UUID_RE.test(legislatorId)) {
    return NextResponse.json({ error: 'Invalid legislatorId' }, { status: 400 });
  }

  const url = new URL(request.url);
  const family = url.searchParams.get('family') ?? undefined;
  const origin = url.searchParams.get('origin') ?? undefined;
  const gamblingOnly = url.searchParams.get('gambling') === '1' || url.searchParams.get('gambling') === 'true';
  const query = url.searchParams.get('q') ?? undefined;
  const asOfRaw = url.searchParams.get('asOf');
  let asOf: string | undefined;
  if (asOfRaw !== null && asOfRaw.trim() !== '') {
    const trimmed = asOfRaw.trim();
    if (!parseCutoffInstant(trimmed).valid) {
      return NextResponse.json({ error: 'Invalid asOf timestamp. Expected a valid ISO-8601 date or timestamp.' }, { status: 400 });
    }
    asOf = trimmed;
  }
  const page = Number(url.searchParams.get('page') ?? '1');
  const pageSize = Number(url.searchParams.get('pageSize') ?? '25');

  const preview = projected ? await loadProjectedMinnesotaReceipts(pool, legislatorId, asOf) : null;
  if (projected && !preview) {
    return NextResponse.json({ error: 'Projection unavailable at cutoff' }, { status: 404 });
  }
  const identity = preview ? { id: null, name: preview.name, external_key: legislatorId } : (
    await pool.query<{ id: string; name: string; external_key: string | null }>(
      "SELECT l.id::text, l.name, l.external_key FROM legislators l JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-mn' WHERE l.id = $1::uuid",
      [legislatorId],
    )
  ).rows[0];
  if (!identity) {
    return NextResponse.json({ error: 'Legislator not found' }, { status: 404 });
  }

  const lrlId = extractLrlId(identity.external_key);
  const summary = preview?.summary ?? await loadMinnesotaUnifiedMemberEvidence(pool, {
    legislatorId,
    lrlId,
    memberName: identity.name,
    asOf,
    completeLedger: true,
  });

  const filtered = filterUnifiedMinnesotaEvidence(summary.recentRecords, {
    family,
    origin,
    gamblingOnly,
    query,
    page: Number.isFinite(page) ? page : 1,
    pageSize: Number.isFinite(pageSize) ? pageSize : 25,
  });

  return NextResponse.json({
    contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
    legislator: {
      id: identity.id,
      ...(preview ? { projectedKey: legislatorId, isProjection: true } : {}),
      name: identity.name,
      lrlId,
    },
    ...(preview && 'archiveUnavailable' in preview ? { policyArchiveUnavailable: preview.archiveUnavailable } : {}),
    asOf: asOf ?? null,
    summary: {
      total: summary.total,
      canonicalDbCount: summary.canonicalDbCount,
      verifiedReceiptCount: summary.verifiedReceiptCount,
      truncated: Boolean(summary.truncated),
      canonicalTotalCount: summary.canonicalTotalCount ?? summary.canonicalDbCount,
      canonicalFetchedCount: summary.canonicalFetchedCount ?? summary.canonicalDbCount,
      maxReturnedCanonicalRows: summary.maxReturnedCanonicalRows ?? 0,
      countsByFamily: summary.countsByFamily,
      latestUsableAfter: summary.latestUsableAfter,
      coverageDigestSha256: summary.coverageDigestSha256,
    },
    filter: {
      family: filtered.family,
      origin: filtered.origin,
      gamblingOnly: filtered.gamblingOnly,
      query: filtered.query,
      total: filtered.total,
      truncated: Boolean(summary.truncated),
      page: filtered.page,
      pageCount: filtered.pageCount,
      offset: filtered.offset,
    },
    records: filtered.rows,
  });
}

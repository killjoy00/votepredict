import { loadTexasPacReceipts } from '@/sources/texas/stored-research';
import { NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth/guard';
import { pool } from '@/lib/db';
import {
  filterUnifiedTexasEvidence,
  loadTexasUnifiedMemberEvidence,
  parseTexasCutoffInstant,
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
} from '@/sources/texas/unified-evidence';
import { TEXAS_LEGISLATOR_IDENTITY_SQL } from '@/sources/texas/legislators';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ legislatorId: string }> },
) {
  await requireOwner();
  const { legislatorId } = await context.params;
  const decoded = decodeURIComponent(legislatorId).trim();

  // Fail closed on Minnesota keys
  if (/^lrl:/i.test(decoded)) {
    return NextResponse.json({ error: 'Texas legislator not found' }, { status: 404 });
  }

  let lookupIdentifier = decoded;
  if (UUID_RE.test(decoded)) {
    const res = await pool
      .query<{ id: string; external_key: string; name: string }>(TEXAS_LEGISLATOR_IDENTITY_SQL, [decoded])
      .catch(() => ({ rows: [] as Array<{ id: string; external_key: string; name: string }> }));
    const row = res.rows[0];
    if (!row) {
      return NextResponse.json({ error: 'Texas legislator not found' }, { status: 404 });
    }
    lookupIdentifier = row.external_key;
  }

  const url = new URL(request.url);
  const family = url.searchParams.get('family') ?? undefined;
  const gamblingOnly = url.searchParams.get('gamblingOnly') === 'true' || url.searchParams.get('gamblingOnly') === '1';
  const query = url.searchParams.get('q') ?? undefined;
  const asOfRaw = url.searchParams.get('asOf');
  let asOf: string | undefined;
  if (asOfRaw !== null && asOfRaw.trim() !== '') {
    const trimmed = asOfRaw.trim();
    if (!parseTexasCutoffInstant(trimmed).valid) {
      return NextResponse.json(
        { error: 'Invalid asOf timestamp. Expected a valid ISO-8601 date or timestamp.' },
        { status: 400 },
      );
    }
    asOf = trimmed;
  }
  const page = Number(url.searchParams.get('page') ?? '1');
  const pageSize = Number(url.searchParams.get('pageSize') ?? '25');

  const dossier = await loadTexasUnifiedMemberEvidence(pool, {
    identifier: lookupIdentifier,
    includeDerivedUnanimous: url.searchParams.get('includeDerivedUnanimous') === 'true',
    asOf,
  });
  if (!dossier) {
    return NextResponse.json({ error: 'Texas legislator not found' }, { status: 404 });
  }

  const filtered = filterUnifiedTexasEvidence(dossier.records, {
    family,
    gamblingOnly,
    query,
    page: Number.isFinite(page) ? page : 1,
    pageSize: Number.isFinite(pageSize) ? pageSize : 25,
  });

  return NextResponse.json({
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-tx',
    stage3ForecastingStatus: 'held',
    legislator: {
      seatId: dossier.target.seatId,
      lrlId: dossier.target.lrlId,
      externalKey: dossier.target.lrlId ? `tx-lrl:${dossier.target.lrlId}` : dossier.target.seatId ?? lookupIdentifier,
      name: dossier.target.name,
      party: dossier.target.party,
      chamber: dossier.target.chamber,
      district: dossier.target.district,
      status90R: dossier.target.status90R,
      provisionalIdentity: dossier.provisionalIdentity ?? null,
      vacant: dossier.target.vacant,
    },
    summary: {
      total: dossier.summary.total,
      canonicalDbCount: dossier.summary.canonicalDbCount,
      stage1CorpusCount: dossier.summary.stage1CorpusCount,
      countsByFamily: dossier.summary.countsByFamily,
      latestUsableAfter: dossier.summary.latestUsableAfter,
      coverageDigestSha256: dossier.summary.coverageDigestSha256,
    },
    evidence: filtered,
    ...(url.searchParams.get('includePacPurposes') === 'true' && dossier.target.lrlId
      ? { pacPurposes: await loadTexasPacReceipts(pool, dossier.target.lrlId, asOf) } : {}),
  });
}

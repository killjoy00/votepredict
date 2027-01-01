import { loadBillContext } from '@/evidence/stage2-followup';
import { loadProjectedMinnesotaReceipts, parseCutoffInstant, matchesBill } from '@/evidence/minnesota-unified-evidence';
import { TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION } from '@/sources/texas/forecast-evidence-access';
import { loadTexasProjectionRecords, loadTexasMemberRecords, parseTexasCutoffInstant, readVerifiedTexasMemberEvidence, summarizeUnifiedTexasEvidence } from '@/sources/texas/unified-evidence';
import type { PoolClient } from 'pg';
import {
  loadMinnesotaUnifiedEvidenceCoverageForMemberships,
  loadTexasUnifiedEvidenceCoverageForMemberships,
  queryMinnesotaUnifiedForecastEvidence,
  queryTexasUnifiedForecastEvidence,
  type PaginatedMinnesotaForecastEvidencePage,
  type PaginatedTexasForecastEvidencePage,
} from '@/evidence/forecast-evidence-access';
import type {
  UnifiedEvidenceCoverageDigest,
  UnifiedMinnesotaEvidenceFamily,
} from '@/evidence/minnesota-unified-evidence';
import type { UnifiedTexasEvidenceCoverageDigest } from '@/sources/texas/forecast-evidence-access';
import type { UnifiedTexasEvidenceFamily } from '@/sources/texas/unified-evidence';

export const FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION = 'forecast-runtime-unified-evidence-v1' as const;

export type SupportedForecastEvidenceJurisdiction = 'us-mn' | 'us-tx';

export interface ForecastRuntimeUnifiedEvidenceSummary<
  TDigest = UnifiedEvidenceCoverageDigest | UnifiedTexasEvidenceCoverageDigest,
> {
  version: typeof FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION;
  jurisdiction: SupportedForecastEvidenceJurisdiction;
  stage3ForecastingStatus: 'held';
  servesProbabilityWeights: false;
  asOf: string;
  membersCovered: number;
  totalRecords: number;
  totalCanonicalDbRecords: number;
  totalOfflineBridgeRecords: number;
  paginatedAccessor: 'queryForecastRuntimeUnifiedEvidencePage';
  digests: Map<string, TDigest>;
}

/**
 * Jurisdiction-aware, strictly read-only Stage 2 unified evidence coverage
 * loader shared by Quick, Quick-Evidence Shadow, and Deep forecasting runtime
 * paths. Never mutates serving probabilities, model weights, or Stage 3 hold
 * boundaries.
 */
export async function loadForecastRuntimeUnifiedEvidenceCoverage(
  client: Pick<PoolClient, 'query'>,
  input: {
    jurisdiction: 'us-mn';
    membershipIds: readonly string[];
    asOf: string;
    maxItems?: number;
    forecastBill?: { billIdentifier: string; sessionSlug: string };
  },
): Promise<ForecastRuntimeUnifiedEvidenceSummary<UnifiedEvidenceCoverageDigest>>;
export async function loadForecastRuntimeUnifiedEvidenceCoverage(
  client: Pick<PoolClient, 'query'>,
  input: {
    jurisdiction: 'us-tx';
    membershipIds: readonly string[];
    asOf: string;
    maxItems?: number;
  },
): Promise<ForecastRuntimeUnifiedEvidenceSummary<UnifiedTexasEvidenceCoverageDigest>>;
export async function loadForecastRuntimeUnifiedEvidenceCoverage(
  client: Pick<PoolClient, 'query'>,
  input: {
    jurisdiction: SupportedForecastEvidenceJurisdiction;
    membershipIds: readonly string[];
    asOf: string;
    maxItems?: number;
    forecastBill?: { billIdentifier: string; sessionSlug: string };
  },
): Promise<ForecastRuntimeUnifiedEvidenceSummary> {
  if (input.jurisdiction === 'us-tx') {
    const digests = await loadTexasUnifiedEvidenceCoverageForMemberships(
      client,
      input.membershipIds,
      input.asOf,
      { maxItems: input.maxItems },
    );
    let totalRecords = 0;
    let totalCanonicalDbRecords = 0;
    let totalOfflineBridgeRecords = 0;
    for (const d of digests.values()) {
      totalRecords += d.total;
      totalCanonicalDbRecords += d.canonicalDbCount;
      totalOfflineBridgeRecords += d.stage1CorpusCount;
    }
    return {
      version: FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION,
      jurisdiction: 'us-tx',
      stage3ForecastingStatus: 'held',
      servesProbabilityWeights: false,
      asOf: input.asOf,
      membersCovered: digests.size,
      totalRecords,
      totalCanonicalDbRecords,
      totalOfflineBridgeRecords,
      paginatedAccessor: 'queryForecastRuntimeUnifiedEvidencePage',
      digests,
    };
  }

  const digests = await loadMinnesotaUnifiedEvidenceCoverageForMemberships(
    client,
    input.membershipIds,
    input.asOf,
    { maxItems: input.maxItems, forecastBill: input.forecastBill },
  );
  let totalRecords = 0;
  let totalCanonicalDbRecords = 0;
  let totalOfflineBridgeRecords = 0;
  for (const d of digests.values()) {
    totalRecords += d.total;
    totalCanonicalDbRecords += d.canonicalDbCount;
    totalOfflineBridgeRecords += d.verifiedReceiptCount;
  }
  return {
    version: FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION,
    jurisdiction: 'us-mn',
    stage3ForecastingStatus: 'held',
    servesProbabilityWeights: false,
    asOf: input.asOf,
    membersCovered: digests.size,
    totalRecords,
    totalCanonicalDbRecords,
    totalOfflineBridgeRecords,
    paginatedAccessor: 'queryForecastRuntimeUnifiedEvidencePage',
    digests,
  };
}

interface EvidenceFilters {
  includeDerivedUnanimous?: boolean;
  includePacPurposes?: boolean;
  asOf: string;
  family?: UnifiedMinnesotaEvidenceFamily | UnifiedTexasEvidenceFamily | 'all';
  billIdentifier?: string | null;
  /** Bill numbers restart each session. Set this whenever the bill is known. */
  sessionSlug?: string | null;
  limit?: number;
  offset?: number;
}

type ProjectedRequest = EvidenceFilters & {
  jurisdiction: SupportedForecastEvidenceJurisdiction;
  projectedKey: string;
  membershipId?: never;
};

export type RuntimeEvidenceRequest = ProjectedRequest | (EvidenceFilters & {
  jurisdiction?: SupportedForecastEvidenceJurisdiction;
  membershipId: string;
  projectedKey?: never;
});

type ProjectedPage<T> = Omit<T, 'membershipId'> & {
  projectedKey: string;
  isProjection: true;
  membershipId: null;
  stage3ForecastingStatus: 'held';
  runtimeBridgeVersion: typeof FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION;
  servesProbabilityWeights: false;
};

type TexasContext = {
  pacPurposes?: Awaited<ReturnType<typeof import('@/sources/texas/stored-research').loadTexasPacReceipts>>;
};

// Resolve term or projection first. Raw PAC purposes are separate context and
// must never inflate the member ledger, pagination or stance counts.
async function texasContext(client: Pick<PoolClient, 'query'>, input: EvidenceFilters, lrlId: number | null): Promise<TexasContext> {
  if (input.includePacPurposes !== true || !lrlId) return {};
  const { loadTexasPacReceipts } = await import('@/sources/texas/stored-research');
  return { pacPurposes: await loadTexasPacReceipts(client, lrlId, input.asOf) };
}

export type ForecastRuntimeUnifiedEvidencePage =
  | ProjectedPage<PaginatedMinnesotaForecastEvidencePage>
  | (ProjectedPage<PaginatedTexasForecastEvidencePage> & TexasContext)
  | (PaginatedMinnesotaForecastEvidencePage & {
      runtimeBridgeVersion: typeof FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION;
      jurisdiction: 'us-mn';
      servesProbabilityWeights: false;
    })
  | (PaginatedTexasForecastEvidencePage & TexasContext & {
      runtimeBridgeVersion: typeof FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION;
      servesProbabilityWeights: false;
    });

// Explicit projection lookup only. Never replace a failed term lookup with a projected identity.
async function projectedPage(
  client: Pick<PoolClient, 'query'>, input: ProjectedRequest,
): Promise<ForecastRuntimeUnifiedEvidencePage> {
  const { projectedKey, asOf } = input;
  const cutoff = input.jurisdiction === 'us-mn' ? parseCutoffInstant(asOf) : parseTexasCutoffInstant(asOf);
  if (!cutoff.valid || cutoff.ms === null || typeof projectedKey !== 'string' || input.membershipId !== undefined) {
    throw new RangeError('Expected a single projected key with a valid evidence cutoff');
  }
  const limit = Number.isFinite(input.limit) ? Math.min(500, Math.max(1, Math.trunc(input.limit!))) : 100;
  const offset = Number.isFinite(input.offset) ? Math.max(0, Math.trunc(input.offset!)) : 0;
  const family = input.family ?? 'all';
  function page<T extends { family: string; billIdentifier: string | null; billIdentifiers?: string[]; sessionSlug: string | null }>(records: T[]) {
    const matches = records.filter(r => (family === 'all' || r.family === family) &&
      matchesBill(r, input.billIdentifier, input.sessionSlug));
    return {
      projectedKey, asOf, membershipId: null, limit, offset, total: matches.length,
      runtimeBridgeVersion: FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION,
      stage3ForecastingStatus: 'held' as const, servesProbabilityWeights: false as const, isProjection: true as const,
      hasMore: offset + limit < matches.length, items: matches.slice(offset, offset + limit),
    };
  }
  if (input.jurisdiction === 'us-mn') {
    const preview = await loadProjectedMinnesotaReceipts(client, projectedKey, asOf);
    if (!preview) throw new RangeError('Minnesota projection unavailable at cutoff');
    const { summary, lrlId } = preview;
    return {
      ...(input.billIdentifier && input.sessionSlug ? {
        billContext: await loadBillContext(client, input.sessionSlug, input.billIdentifier, cutoff.ms),
      } : {}),
      ...page(summary.recentRecords), stage2Receipts: summary.stage2Receipts, jurisdiction: 'us-mn', legislatorId: null, lrlId,
      contractVersion: summary.contractVersion, countsByFamily: summary.countsByFamily,
      family: family as PaginatedMinnesotaForecastEvidencePage['family'],
    };
  }
  if (!/^TX-(?:H-[0-9]{3}|S-[0-9]{2})$/.test(projectedKey)) throw new RangeError('Invalid Texas seat');
  const dossier = readVerifiedTexasMemberEvidence(projectedKey, { asOf });
  if (!dossier || dossier.target.seatId !== projectedKey || dossier.target.vacant ||
      dossier.target.status90R === 'withheld_before_asof' || !dossier.target.seat?.electedMemberName) {
    throw new RangeError('Texas projection unavailable at cutoff');
  }
  const { records, stage2Receipts } = dossier.target.lrlId
    ? await loadTexasMemberRecords(client, dossier.target.lrlId, new Date(cutoff.ms).toISOString(), dossier, input)
    : { records: await loadTexasProjectionRecords(client, dossier, cutoff.ms), stage2Receipts: undefined };
  const summary = summarizeUnifiedTexasEvidence(records, 0);
  return {
    ...page(records), stage2Receipts, jurisdiction: 'us-tx', lrlId: dossier.target.lrlId,
    ...await texasContext(client, input, dossier.target.lrlId),
    accessVersion: TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION, contractVersion: summary.contractVersion,
    countsByFamily: summary.countsByFamily, family: family as PaginatedTexasForecastEvidencePage['family'],
  };
}

/**
 * Paginated, queryable, strictly as-of-filtered Stage 2 evidence reader for
 * Quick, Shadow, and Deep forecasting runtime callers across `us-mn` and `us-tx`.
 */
export async function queryForecastRuntimeUnifiedEvidencePage(
  client: Pick<PoolClient, 'query'>,
  input: RuntimeEvidenceRequest & { jurisdiction: SupportedForecastEvidenceJurisdiction },
): Promise<ForecastRuntimeUnifiedEvidencePage> {
  if (input.jurisdiction !== 'us-tx' && input.jurisdiction !== 'us-mn') throw new RangeError('Invalid jurisdiction');
  if (input.projectedKey !== undefined) return projectedPage(client, input);
  if (!input.membershipId) throw new RangeError('Missing membership ID');
  if (input.jurisdiction === 'us-tx') {
    const page = await queryTexasUnifiedForecastEvidence(client, {
      membershipId: input.membershipId,
      asOf: input.asOf,
      includeDerivedUnanimous: input.includeDerivedUnanimous === true,
      family: input.family as UnifiedTexasEvidenceFamily | 'all' | undefined,
      billIdentifier: input.billIdentifier,
      sessionSlug: input.sessionSlug,
      limit: input.limit,
      offset: input.offset,
    });
    return {
      ...page,
      ...await texasContext(client, input, page.lrlId),
      runtimeBridgeVersion: FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION,
      servesProbabilityWeights: false,
    };
  }

  const page = await queryMinnesotaUnifiedForecastEvidence(client, {
    membershipId: input.membershipId,
    asOf: input.asOf,
    family: input.family as UnifiedMinnesotaEvidenceFamily | 'all' | undefined,
    billIdentifier: input.billIdentifier,
    sessionSlug: input.sessionSlug,
    limit: input.limit,
    offset: input.offset,
  });
  return {
    ...page,
    runtimeBridgeVersion: FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION,
    jurisdiction: 'us-mn',
    servesProbabilityWeights: false,
  };
}

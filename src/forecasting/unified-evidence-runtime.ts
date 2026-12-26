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
    { maxItems: input.maxItems },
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

export type ForecastRuntimeUnifiedEvidencePage =
  | (PaginatedMinnesotaForecastEvidencePage & {
      runtimeBridgeVersion: typeof FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION;
      jurisdiction: 'us-mn';
      servesProbabilityWeights: false;
    })
  | (PaginatedTexasForecastEvidencePage & {
      runtimeBridgeVersion: typeof FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION;
      servesProbabilityWeights: false;
    });

/**
 * Paginated, queryable, strictly as-of-filtered Stage 2 evidence reader for
 * Quick, Shadow, and Deep forecasting runtime callers across `us-mn` and `us-tx`.
 */
export async function queryForecastRuntimeUnifiedEvidencePage(
  client: Pick<PoolClient, 'query'>,
  input: {
    jurisdiction: SupportedForecastEvidenceJurisdiction;
    membershipId: string;
    asOf: string;
    family?: UnifiedMinnesotaEvidenceFamily | UnifiedTexasEvidenceFamily | 'all';
    billIdentifier?: string | null;
    limit?: number;
    offset?: number;
  },
): Promise<ForecastRuntimeUnifiedEvidencePage> {
  if (input.jurisdiction === 'us-tx') {
    const page = await queryTexasUnifiedForecastEvidence(client, {
      membershipId: input.membershipId,
      asOf: input.asOf,
      family: input.family as UnifiedTexasEvidenceFamily | 'all' | undefined,
      billIdentifier: input.billIdentifier,
      limit: input.limit,
      offset: input.offset,
    });
    return {
      ...page,
      runtimeBridgeVersion: FORECAST_RUNTIME_UNIFIED_EVIDENCE_VERSION,
      servesProbabilityWeights: false,
    };
  }

  const page = await queryMinnesotaUnifiedForecastEvidence(client, {
    membershipId: input.membershipId,
    asOf: input.asOf,
    family: input.family as UnifiedMinnesotaEvidenceFamily | 'all' | undefined,
    billIdentifier: input.billIdentifier,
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

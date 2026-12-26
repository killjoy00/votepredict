import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  TEXAS_STAGE2_WIRED_SOURCES,
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
  UNIFIED_TX_EVIDENCE_FAMILIES,
  extractTexasLrlId,
  loadTexasUnifiedMemberEvidence,
  parseTexasCutoffInstant,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasBillDetail,
  readVerifiedTexasBillReceipts,
  readVerifiedTexasMemberCommitteeVotes,
  readVerifiedTexasMemberEvidence,
  readVerifiedTexasMemberFloorVotes,
  type UnifiedTexasEvidenceFamily,
  type UnifiedTexasEvidenceRecord,
} from './unified-evidence';

export const TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION = 'tx-forecast-evidence-access-v1' as const;

export interface UnifiedTexasForecastEvidenceItem {
  key: string;
  family: UnifiedTexasEvidenceFamily;
  origin: 'canonical_db' | 'stage1_corpus';
  billIdentifier: string | null;
  choice: 'yea' | 'nay' | 'other' | null;
  stance: string | null;
  usableAfter: string | null;
  gamblingRelated: boolean;
  sourceSha256: string | null;
}

export interface UnifiedTexasEvidenceCoverageDigest {
  accessVersion: typeof TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION;
  contractVersion: typeof UNIFIED_TX_EVIDENCE_CONTRACT_VERSION;
  jurisdiction: 'us-tx';
  stage3ForecastingStatus: 'held';
  total: number;
  canonicalDbCount: number;
  stage1CorpusCount: number;
  countsByFamily: Record<UnifiedTexasEvidenceFamily, number>;
  /** Complete named floor roll-call summary (excludes dissent-only shorthand rolls). */
  floorVoteSummary: {
    totalRecorded: number;
    yea: number;
    nay: number;
    other: number;
    specialSessionVotes: number;
  };
  /** Separate summary for Texas Senate dissent-only shorthand rolls where only nays/absences were printed. */
  dissentOnlyShorthandSummary: {
    totalRecorded: number;
    nay: number;
    other: number;
  };
  committeeVoteSummary: {
    totalRecorded: number;
    yea: number;
    nay: number;
    other: number;
    quarantinedExcluded: number;
  };
  latestUsableAfter: string | null;
  coverageDigestSha256: string;
  topRecordKeys: string[];
  items: UnifiedTexasForecastEvidenceItem[];
}

function emptyCounts(): Record<UnifiedTexasEvidenceFamily, number> {
  return {
    floor_vote: 0,
    committee_vote: 0,
    authorship: 0,
    statement: 0,
    website: 0,
    campaign_finance: 0,
    lobbying: 0,
    scorecard_questionnaire: 0,
    testimony_role: 0,
    context: 0,
  };
}

function toForecastItem(r: UnifiedTexasEvidenceRecord): UnifiedTexasForecastEvidenceItem {
  return {
    key: r.key,
    family: r.family,
    origin: r.origin,
    billIdentifier: r.billIdentifier,
    choice: r.choice,
    stance: r.stance,
    usableAfter: r.usableAfter,
    gamblingRelated: r.gamblingRelated,
    sourceSha256: r.sourceSha256,
  };
}

/**
 * Pure, offline Stage 2 coverage digest reader for a single Texas seat or
 * `tx-lrl:<id>` at a strict `asOf` timestamp. Read-only — never produces
 * Stage 3 serving probabilities. Fails closed (returns null) if `asOf` is invalid.
 */
export function readTexasSeatEvidenceCoverageDigest(
  identifier: string,
  asOf: string,
  options: { maxItems?: number } = {},
): UnifiedTexasEvidenceCoverageDigest | null {
  const cutoff = parseTexasCutoffInstant(asOf);
  if (!cutoff.valid || cutoff.ms === null) return null;
  const isoAsOf = new Date(cutoff.ms).toISOString();

  const dossier = readVerifiedTexasMemberEvidence(identifier, { asOf: isoAsOf });
  if (!dossier) return null;

  const floorVotes = readVerifiedTexasMemberFloorVotes(identifier, { asOf: isoAsOf, pageSize: 1 });
  const committeeVotes = readVerifiedTexasMemberCommitteeVotes(identifier, { asOf: isoAsOf, pageSize: 1 });
  const maxItems = Math.min(200, Math.max(1, Math.trunc(options.maxItems ?? 50)));
  const top = dossier.records.slice(0, maxItems);

  const digest = createHash('sha256')
    .update(
      `${identifier}|${isoAsOf}|${dossier.summary.coverageDigestSha256}|fv:${floorVotes?.completeRollCount ?? 0}|do:${floorVotes?.dissentOnlyCount ?? 0}|cv:${committeeVotes?.totalAllVotes ?? 0}`,
    )
    .digest('hex');

  return {
    accessVersion: TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION,
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-tx',
    stage3ForecastingStatus: 'held',
    total: dossier.summary.total,
    canonicalDbCount: 0,
    stage1CorpusCount: dossier.summary.stage1CorpusCount,
    countsByFamily: { ...dossier.summary.countsByFamily },
    floorVoteSummary: {
      totalRecorded: floorVotes?.completeRollCount ?? 0,
      yea: floorVotes?.completeYeaTotal ?? 0,
      nay: floorVotes?.completeNayTotal ?? 0,
      other: floorVotes?.completeOtherTotal ?? 0,
      specialSessionVotes: floorVotes?.completeSpecialSessionVotes ?? 0,
    },
    dissentOnlyShorthandSummary: {
      totalRecorded: floorVotes?.dissentOnlyCount ?? 0,
      nay: floorVotes?.dissentOnlyNayTotal ?? 0,
      other: floorVotes?.dissentOnlyOtherTotal ?? 0,
    },
    committeeVoteSummary: {
      totalRecorded: committeeVotes?.totalAllVotes ?? 0,
      yea: committeeVotes?.yeaTotal ?? 0,
      nay: committeeVotes?.nayTotal ?? 0,
      other: committeeVotes?.otherTotal ?? 0,
      quarantinedExcluded: committeeVotes?.quarantinedRollCount ?? 0,
    },
    latestUsableAfter: dossier.summary.latestUsableAfter,
    coverageDigestSha256: digest,
    topRecordKeys: top.slice(0, 20).map((r) => r.key),
    items: top.map(toForecastItem),
  };
}

/**
 * Strictly `us-tx`-scoped, strictly `asOf`-filtered batch coverage digest loader
 * mirroring Minnesota's `loadMinnesotaUnifiedEvidenceCoverageForMemberships`.
 * Guards minimal schemas with unqualified `to_regclass(...)`, rejects non-Texas
 * memberships, fails closed on invalid `asOf`, and carries `stage3ForecastingStatus: 'held'`.
 */
export async function loadTexasUnifiedEvidenceCoverageForMemberships(
  client: Pick<PoolClient, 'query'>,
  membershipIds: readonly string[],
  asOf: string,
  options: { maxItems?: number } = {},
): Promise<Map<string, UnifiedTexasEvidenceCoverageDigest>> {
  const result = new Map<string, UnifiedTexasEvidenceCoverageDigest>();
  if (membershipIds.length === 0) return result;
  const cutoff = parseTexasCutoffInstant(asOf);
  if (!cutoff.valid || cutoff.ms === null) return result;
  const isoAsOf = new Date(cutoff.ms).toISOString();

  const schemaCheck = await client.query<{ ready: boolean }>(
    "SELECT (to_regclass('legislators') IS NOT NULL AND to_regclass('jurisdictions') IS NOT NULL) AS ready",
  );
  if (!schemaCheck.rows[0]?.ready) return result;

  const identityRes = await client.query<{
    membership_id: string;
    legislator_id: string;
    external_key: string;
  }>(
    `SELECT m.id::text AS membership_id,
            l.id::text AS legislator_id,
            l.external_key
       FROM memberships m
       JOIN legislators l ON l.id = m.legislator_id
       JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
      WHERE m.id = ANY($1::uuid[])`,
    [membershipIds],
  );
  if (identityRes.rows.length === 0) return result;

  const countsRes = await client.query<{
    membership_id: string;
    evidence_count: number;
    vote_count: number;
  }>(
    `WITH targets AS (
       SELECT m.id AS membership_id, m.legislator_id
         FROM memberships m
         JOIN legislators l ON l.id = m.legislator_id
         JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
        WHERE m.id = ANY($1::uuid[])
     )
     SELECT t.membership_id::text,
            (SELECT count(*)::int
               FROM evidence_items ei
               JOIN memberships pm ON pm.id = ei.membership_id AND pm.legislator_id = t.legislator_id
               JOIN source_documents sd ON sd.id = ei.source_document_id
               JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
              WHERE sd.fetched_at < $2::timestamptz
                AND ei.created_at < $2::timestamptz
                AND (ei.published_at IS NULL OR ei.published_at < $2::timestamptz)
                AND NOT EXISTS (
                  SELECT 1 FROM evidence_relationships er
                   WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes'
                )) AS evidence_count,
            (SELECT count(*)::int
               FROM member_votes mv
               JOIN memberships pm ON pm.id = mv.membership_id AND pm.legislator_id = t.legislator_id
               JOIN vote_events ve ON ve.id = mv.vote_event_id
               JOIN source_documents sd ON sd.id = ve.source_document_id
               JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
              WHERE ve.occurred_on < ($2::timestamptz AT TIME ZONE 'UTC')::date
                AND sd.fetched_at < $2::timestamptz
                AND mv.created_at < $2::timestamptz) AS vote_count
       FROM targets t`,
    [membershipIds, isoAsOf],
  );

  const dbByMember = new Map(countsRes.rows.map((r) => [r.membership_id, r]));

  for (const row of identityRes.rows) {
    const lrlId = extractTexasLrlId(row.external_key);
    const offline = lrlId ? readTexasSeatEvidenceCoverageDigest(`tx-lrl:${lrlId}`, isoAsOf, options) : null;
    const dbCounts = dbByMember.get(row.membership_id);
    const dbEvidence = dbCounts?.evidence_count ?? 0;
    const dbVotes = dbCounts?.vote_count ?? 0;

    const countsByFamily = offline ? { ...offline.countsByFamily } : emptyCounts();
    countsByFamily.floor_vote += dbVotes;
    countsByFamily.context += dbEvidence;

    const canonicalDbCount = dbEvidence + dbVotes;
    const stage1CorpusCount = offline?.stage1CorpusCount ?? 0;
    const total = canonicalDbCount + stage1CorpusCount;
    const digest = createHash('sha256')
      .update(`${row.membership_id}|us-tx|${canonicalDbCount}|${JSON.stringify(countsByFamily)}|${offline?.coverageDigestSha256 ?? ''}`)
      .digest('hex');

    result.set(row.membership_id, {
      accessVersion: TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION,
      contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
      jurisdiction: 'us-tx',
      stage3ForecastingStatus: 'held',
      total,
      canonicalDbCount,
      stage1CorpusCount,
      countsByFamily,
      floorVoteSummary: offline?.floorVoteSummary ?? {
        totalRecorded: 0,
        yea: 0,
        nay: 0,
        other: 0,
        specialSessionVotes: 0,
      },
      dissentOnlyShorthandSummary: offline?.dissentOnlyShorthandSummary ?? {
        totalRecorded: 0,
        nay: 0,
        other: 0,
      },
      committeeVoteSummary: offline?.committeeVoteSummary ?? {
        totalRecorded: 0,
        yea: 0,
        nay: 0,
        other: 0,
        quarantinedExcluded: 0,
      },
      latestUsableAfter: offline?.latestUsableAfter ?? null,
      coverageDigestSha256: digest,
      topRecordKeys: offline?.topRecordKeys ?? [],
      items: offline?.items ?? [],
    });
  }

  return result;
}

export {
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
  UNIFIED_TX_EVIDENCE_FAMILIES,
  TEXAS_STAGE2_WIRED_SOURCES,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasMemberEvidence,
  readVerifiedTexasMemberFloorVotes,
  readVerifiedTexasMemberCommitteeVotes,
  readVerifiedTexasBillReceipts,
  readVerifiedTexasBillDetail,
  loadTexasUnifiedMemberEvidence,
};

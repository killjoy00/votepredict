import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  TEXAS_STAGE2_WIRED_SOURCES,
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
  UNIFIED_TX_EVIDENCE_FAMILIES,
  classifyCanonicalTexasEvidenceSourceKind,
  extractTexasLrlId,
  filterOfflineTexasRecordsForCanonicalFamilies,
  isTexasGamblingCaption,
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

  const maxItems = Math.min(500, Math.max(1, options.maxItems ?? 50));

  const evidenceCountsRes = await client.query<{
    membership_id: string;
    source_kind: string;
    row_count: number;
  }>(
    `WITH targets AS (
       SELECT m.id AS membership_id, m.legislator_id
         FROM memberships m
         JOIN legislators l ON l.id = m.legislator_id
         JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
        WHERE m.id = ANY($1::uuid[])
     )
     SELECT t.membership_id::text,
            sd.source_kind,
            count(*)::int AS row_count
       FROM targets t
       JOIN memberships pm ON pm.legislator_id = t.legislator_id
       JOIN evidence_items ei ON ei.membership_id = pm.id
       JOIN source_documents sd ON sd.id = ei.source_document_id
       JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
      WHERE (
              (ei.published_at IS NOT NULL AND ei.published_at < $2::timestamptz)
              OR (ei.published_at IS NULL AND sd.fetched_at < $2::timestamptz AND ei.created_at < $2::timestamptz)
            )
        AND NOT EXISTS (
          SELECT 1 FROM evidence_relationships er
           WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes'
        )
      GROUP BY t.membership_id, sd.source_kind`,
    [membershipIds, isoAsOf],
  );

  const voteCountsRes = await client.query<{
    membership_id: string;
    floor_vote_count: number;
    committee_vote_count: number;
  }>(
    `WITH targets AS (
       SELECT m.id AS membership_id, m.legislator_id
         FROM memberships m
         JOIN legislators l ON l.id = m.legislator_id
         JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
        WHERE m.id = ANY($1::uuid[])
     )
     SELECT t.membership_id::text,
            count(*) FILTER (WHERE sd.source_kind NOT ILIKE '%committee%')::int AS floor_vote_count,
            count(*) FILTER (WHERE sd.source_kind ILIKE '%committee%')::int AS committee_vote_count
       FROM targets t
       JOIN memberships pm ON pm.legislator_id = t.legislator_id
       JOIN member_votes mv ON mv.membership_id = pm.id
       JOIN vote_events ve ON ve.id = mv.vote_event_id
       JOIN source_documents sd ON sd.id = ve.source_document_id
       JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
      WHERE ve.occurred_on < ($2::timestamptz AT TIME ZONE 'UTC')::date
      GROUP BY t.membership_id`,
    [membershipIds, isoAsOf],
  );

  const canonicalItemsRes = await client.query<{
    membership_id: string;
    row_key: string;
    row_kind: 'vote' | 'evidence';
    source_kind: string;
    bill_identifier: string | null;
    bill_title: string | null;
    bill_is_gambling: boolean;
    choice: 'yea' | 'nay' | 'other' | null;
    stance: string | null;
    label_text: string | null;
    source_sha256: string | null;
    usable_after: string | null;
  }>(
    `WITH targets AS (
       SELECT m.id AS membership_id, m.legislator_id
         FROM memberships m
         JOIN legislators l ON l.id = m.legislator_id
         JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
        WHERE m.id = ANY($1::uuid[])
     ),
     ranked_evidence AS (
       SELECT t.membership_id::text AS membership_id,
              'tx:db:evidence:' || ei.id::text AS row_key,
              'evidence'::text AS row_kind,
              sd.source_kind,
              b.identifier AS bill_identifier,
              b.title AS bill_title,
              COALESCE((b.metadata->>'isGamblingRelated')::boolean, false) AS bill_is_gambling,
              NULL::text AS choice,
              ei.stance::text AS stance,
              ei.claim AS label_text,
              sd.content_sha256 AS source_sha256,
              COALESCE(ei.published_at, GREATEST(sd.fetched_at, ei.created_at))::text AS usable_after,
              row_number() OVER (PARTITION BY t.membership_id ORDER BY COALESCE(ei.published_at, ei.created_at) DESC, ei.id DESC) AS rn
         FROM targets t
         JOIN memberships pm ON pm.legislator_id = t.legislator_id
         JOIN evidence_items ei ON ei.membership_id = pm.id
         JOIN source_documents sd ON sd.id = ei.source_document_id
         JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
         LEFT JOIN bills b ON b.id = ei.bill_id
        WHERE (
                (ei.published_at IS NOT NULL AND ei.published_at < $2::timestamptz)
                OR (ei.published_at IS NULL AND sd.fetched_at < $2::timestamptz AND ei.created_at < $2::timestamptz)
              )
          AND NOT EXISTS (
            SELECT 1 FROM evidence_relationships er
             WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes'
          )
     ),
     ranked_votes AS (
       SELECT t.membership_id::text AS membership_id,
              'tx:db:vote:' || mv.id::text AS row_key,
              'vote'::text AS row_kind,
              sd.source_kind,
              b.identifier AS bill_identifier,
              b.title AS bill_title,
              COALESCE((b.metadata->>'isGamblingRelated')::boolean, false) AS bill_is_gambling,
              mv.choice::text AS choice,
              NULL::text AS stance,
              ve.motion_text AS label_text,
              sd.content_sha256 AS source_sha256,
              (to_char(ve.occurred_on, 'YYYY-MM-DD') || 'T23:59:59.999Z') AS usable_after,
              row_number() OVER (PARTITION BY t.membership_id ORDER BY ve.occurred_on DESC, mv.id DESC) AS rn
         FROM targets t
         JOIN memberships pm ON pm.legislator_id = t.legislator_id
         JOIN member_votes mv ON mv.membership_id = pm.id
         JOIN vote_events ve ON ve.id = mv.vote_event_id
         JOIN source_documents sd ON sd.id = ve.source_document_id
         JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
         LEFT JOIN bills b ON b.id = ve.bill_id
        WHERE ve.occurred_on < ($2::timestamptz AT TIME ZONE 'UTC')::date
     )
     SELECT membership_id, row_key, row_kind, source_kind, bill_identifier, bill_title, bill_is_gambling, choice, stance, label_text, source_sha256, usable_after
       FROM ranked_evidence
      WHERE rn <= $3
     UNION ALL
     SELECT membership_id, row_key, row_kind, source_kind, bill_identifier, bill_title, bill_is_gambling, choice, stance, label_text, source_sha256, usable_after
       FROM ranked_votes
      WHERE rn <= $3`,
    [membershipIds, isoAsOf, maxItems],
  );

  const dbEvidenceCountsByMember = new Map<string, Record<UnifiedTexasEvidenceFamily, number>>();
  const canonicalFamiliesByMember = new Map<string, Set<UnifiedTexasEvidenceFamily>>();
  for (const row of evidenceCountsRes.rows) {
    const bucket = dbEvidenceCountsByMember.get(row.membership_id) ?? emptyCounts();
    const fam = classifyCanonicalTexasEvidenceSourceKind(row.source_kind);
    bucket[fam] += row.row_count;
    dbEvidenceCountsByMember.set(row.membership_id, bucket);
    if (row.row_count > 0) {
      const fams = canonicalFamiliesByMember.get(row.membership_id) ?? new Set<UnifiedTexasEvidenceFamily>();
      fams.add(fam);
      canonicalFamiliesByMember.set(row.membership_id, fams);
    }
  }
  const dbVotesByMember = new Map(
    voteCountsRes.rows.map((r) => [r.membership_id, { floor: r.floor_vote_count, committee: r.committee_vote_count }]),
  );
  const dbItemsByMember = new Map<string, UnifiedTexasForecastEvidenceItem[]>();
  for (const row of canonicalItemsRes.rows) {
    const fam: UnifiedTexasEvidenceFamily =
      row.row_kind === 'vote'
        ? row.source_kind.toLowerCase().includes('committee')
          ? 'committee_vote'
          : 'floor_vote'
        : classifyCanonicalTexasEvidenceSourceKind(row.source_kind);
    const list = dbItemsByMember.get(row.membership_id) ?? [];
    list.push({
      key: row.row_key,
      family: fam,
      origin: 'canonical_db',
      billIdentifier: row.bill_identifier,
      choice: row.choice,
      stance: row.stance,
      usableAfter: row.usable_after,
      gamblingRelated:
        Boolean(row.bill_is_gambling) ||
        isTexasGamblingCaption(row.bill_title) ||
        isTexasGamblingCaption(row.label_text),
      sourceSha256: row.source_sha256,
    });
    dbItemsByMember.set(row.membership_id, list);
  }

  for (const row of identityRes.rows) {
    const lrlId = extractTexasLrlId(row.external_key);
    const offline = lrlId ? readTexasSeatEvidenceCoverageDigest(`tx-lrl:${lrlId}`, isoAsOf, { maxItems }) : null;
    const offlineDossier = lrlId ? readVerifiedTexasMemberEvidence(`tx-lrl:${lrlId}`, { asOf: isoAsOf }) : null;
    const dbEvByFamily = dbEvidenceCountsByMember.get(row.membership_id) ?? emptyCounts();
    const dbVotes = dbVotesByMember.get(row.membership_id) ?? { floor: 0, committee: 0 };
    const canonicalFamilies = new Set<UnifiedTexasEvidenceFamily>(
      canonicalFamiliesByMember.get(row.membership_id) ?? [],
    );
    if (dbVotes.floor > 0) canonicalFamilies.add('floor_vote');
    if (dbVotes.committee > 0) canonicalFamilies.add('committee_vote');

    // Compute exact non-overlapping Stage 1 offline records using the exact same
    // deduplication rules as `queryTexasUnifiedForecastEvidence` so digest totals
    // reconcile 1:1 with full paginated retrieval across every family.
    const nonOverlappingOffline = offlineDossier
      ? filterOfflineTexasRecordsForCanonicalFamilies(offlineDossier.records, canonicalFamilies)
      : [];

    const countsByFamily = emptyCounts();
    for (const r of nonOverlappingOffline) {
      countsByFamily[r.family] += 1;
    }

    let dbEvidenceTotal = 0;
    for (const fam of UNIFIED_TX_EVIDENCE_FAMILIES) {
      countsByFamily[fam] += dbEvByFamily[fam];
      dbEvidenceTotal += dbEvByFamily[fam];
    }
    countsByFamily.floor_vote += dbVotes.floor;
    countsByFamily.committee_vote += dbVotes.committee;

    const canonicalDbCount = dbEvidenceTotal + dbVotes.floor + dbVotes.committee;
    const stage1CorpusCount = nonOverlappingOffline.length;
    const total = canonicalDbCount + stage1CorpusCount;

    const dbItems = dbItemsByMember.get(row.membership_id) ?? [];
    const offlineItems = nonOverlappingOffline.map(toForecastItem);
    const combinedItems = [...dbItems, ...offlineItems].sort((a, b) => {
      const ta = a.usableAfter ? Date.parse(a.usableAfter) : 0;
      const tb = b.usableAfter ? Date.parse(b.usableAfter) : 0;
      if (tb !== ta) return tb - ta;
      return a.key.localeCompare(b.key);
    });
    const topItems = combinedItems.slice(0, maxItems);

    let latestMs = offline?.latestUsableAfter ? Date.parse(offline.latestUsableAfter) : Number.NaN;
    for (const item of topItems) {
      const ms = item.usableAfter ? Date.parse(item.usableAfter) : Number.NaN;
      if (Number.isFinite(ms) && (!Number.isFinite(latestMs) || ms > latestMs)) latestMs = ms;
    }
    const latestUsableAfter = Number.isFinite(latestMs) ? new Date(latestMs).toISOString() : null;

    const digest = createHash('sha256')
      .update(`${row.membership_id}|us-tx|${canonicalDbCount}|${JSON.stringify(countsByFamily)}|${topItems.map((i) => i.key).join(',')}`)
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
      latestUsableAfter,
      coverageDigestSha256: digest,
      topRecordKeys: topItems.slice(0, 20).map((i) => i.key),
      items: topItems,
    });
  }

  return result;
}

export interface PaginatedTexasForecastEvidencePage {
  accessVersion: typeof TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION;
  contractVersion: typeof UNIFIED_TX_EVIDENCE_CONTRACT_VERSION;
  jurisdiction: 'us-tx';
  stage3ForecastingStatus: 'held';
  membershipId: string;
  lrlId: number | null;
  asOf: string;
  family: UnifiedTexasEvidenceFamily | 'all';
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  countsByFamily: Record<UnifiedTexasEvidenceFamily, number>;
  items: UnifiedTexasEvidenceRecord[];
}

/**
 * Paginated, queryable Stage 2 Texas evidence interface shared across
 * presentation and read-only forecasting consumers (`stage3ForecastingStatus: 'held'`).
 * Queries ALL canonical `us-tx` PostgreSQL `evidence_items` AND `member_votes`
 * (floor + committee) plus non-overlapping Stage 1 corpus records, with exact
 * `countsByFamily` parity against `loadTexasUnifiedEvidenceCoverageForMemberships`,
 * SHA-256 provenance, and strict `asOf` safety.
 */
export async function queryTexasUnifiedForecastEvidence(
  client: Pick<PoolClient, 'query'>,
  input: {
    membershipId: string;
    asOf: string;
    family?: UnifiedTexasEvidenceFamily | 'all';
    billIdentifier?: string | null;
    limit?: number;
    offset?: number;
  },
): Promise<PaginatedTexasForecastEvidencePage> {
  const family = input.family ?? 'all';
  const limit = Math.min(500, Math.max(1, Math.trunc(input.limit ?? 100)));
  const offset = Math.max(0, Math.trunc(input.offset ?? 0));
  const empty: PaginatedTexasForecastEvidencePage = {
    accessVersion: TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION,
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-tx',
    stage3ForecastingStatus: 'held',
    membershipId: input.membershipId,
    lrlId: null,
    asOf: input.asOf,
    family,
    total: 0,
    limit,
    offset,
    hasMore: false,
    countsByFamily: emptyCounts(),
    items: [],
  };
  const cutoff = parseTexasCutoffInstant(input.asOf);
  if (!cutoff.valid || cutoff.ms === null) return empty;
  const isoAsOf = new Date(cutoff.ms).toISOString();

  const idRes = await client.query<{ legislator_id: string; external_key: string }>(
    `SELECT l.id::text AS legislator_id, l.external_key
       FROM memberships m
       JOIN legislators l ON l.id = m.legislator_id
       JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-tx'
      WHERE m.id = $1::uuid
      LIMIT 1`,
    [input.membershipId],
  );
  const extKey = idRes.rows[0]?.external_key;
  const legislatorId = idRes.rows[0]?.legislator_id;
  const lrlId = extKey ? extractTexasLrlId(extKey) : null;
  if (!lrlId || !legislatorId) return empty;

  const offlineDossier = readVerifiedTexasMemberEvidence(`tx-lrl:${lrlId}`, { asOf: isoAsOf });
  const seatId = offlineDossier?.target.seatId ?? null;

  const [evRes, voteRes] = await Promise.all([
    client.query<{
      id: string;
      claim: string;
      excerpt: string | null;
      stance: string | null;
      source_kind: string;
      source_url: string;
      source_sha256: string | null;
      usable_after: string | null;
      bill_identifier: string | null;
      bill_title: string | null;
      bill_is_gambling: boolean;
      session_slug: string | null;
    }>(
      `SELECT ei.id::text,
              ei.claim,
              ei.excerpt,
              ei.stance::text AS stance,
              sd.source_kind,
              sd.source_url,
              sd.content_sha256 AS source_sha256,
              COALESCE(ei.published_at, GREATEST(sd.fetched_at, ei.created_at))::text AS usable_after,
              b.identifier AS bill_identifier,
              b.title AS bill_title,
              COALESCE((b.metadata->>'isGamblingRelated')::boolean, false) AS bill_is_gambling,
              s.slug AS session_slug
         FROM memberships pm
         JOIN evidence_items ei ON ei.membership_id = pm.id
         JOIN source_documents sd ON sd.id = ei.source_document_id
         JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
         LEFT JOIN bills b ON b.id = ei.bill_id
         LEFT JOIN legislative_sessions s ON s.id = pm.session_id
        WHERE pm.legislator_id = $1::uuid
          AND (
                (ei.published_at IS NOT NULL AND ei.published_at < $2::timestamptz)
                OR (ei.published_at IS NULL AND sd.fetched_at < $2::timestamptz AND ei.created_at < $2::timestamptz)
              )
          AND NOT EXISTS (
            SELECT 1 FROM evidence_relationships er
             WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes'
          )
        ORDER BY COALESCE(ei.published_at, ei.created_at) DESC, ei.id DESC`,
      [legislatorId, isoAsOf],
    ),
    client.query<{
      id: string;
      source_kind: string;
      source_url: string;
      source_sha256: string | null;
      bill_identifier: string | null;
      bill_title: string | null;
      bill_is_gambling: boolean;
      session_slug: string | null;
      choice: 'yea' | 'nay' | 'other';
      motion_text: string;
      occurred_on: string;
      external_key: string;
      usable_after: string | null;
    }>(
      `SELECT mv.id::text,
              sd.source_kind,
              sd.source_url,
              sd.content_sha256 AS source_sha256,
              b.identifier AS bill_identifier,
              b.title AS bill_title,
              COALESCE((b.metadata->>'isGamblingRelated')::boolean, false) AS bill_is_gambling,
              s.slug AS session_slug,
              mv.choice::text AS choice,
              ve.motion_text,
              to_char(ve.occurred_on, 'YYYY-MM-DD') AS occurred_on,
              ve.external_key,
              (to_char(ve.occurred_on, 'YYYY-MM-DD') || 'T23:59:59.999Z') AS usable_after
         FROM memberships pm
         JOIN member_votes mv ON mv.membership_id = pm.id
         JOIN vote_events ve ON ve.id = mv.vote_event_id
         JOIN legislative_sessions s ON s.id = ve.session_id
         JOIN source_documents sd ON sd.id = ve.source_document_id
         JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
         LEFT JOIN bills b ON b.id = ve.bill_id
        WHERE pm.legislator_id = $1::uuid
          AND ve.occurred_on < ($2::timestamptz AT TIME ZONE 'UTC')::date
        ORDER BY ve.occurred_on DESC, mv.id DESC`,
      [legislatorId, isoAsOf],
    ),
  ]);

  const canonicalFamilies = new Set<UnifiedTexasEvidenceFamily>();
  const canonicalRecords: Array<{ rec: UnifiedTexasEvidenceRecord; sortMs: number }> = [];

  for (const row of evRes.rows) {
    const fam = classifyCanonicalTexasEvidenceSourceKind(row.source_kind);
    canonicalFamilies.add(fam);
    const sortMs = row.usable_after ? Date.parse(row.usable_after) || 0 : 0;
    canonicalRecords.push({
      sortMs,
      rec: {
        key: `tx:db:evidence:${row.id}`,
        family: fam,
        origin: 'canonical_db',
        seatId,
        lrlId,
        billIdentifier: row.bill_identifier,
        sessionSlug: row.session_slug,
        label: row.claim,
        excerpt: row.excerpt,
        choice: null,
        stance: row.stance,
        sourceUrl: row.source_url,
        sourceSha256: row.source_sha256,
        usableAfter: row.usable_after,
        gamblingRelated:
          Boolean(row.bill_is_gambling) ||
          isTexasGamblingCaption(row.bill_title) ||
          isTexasGamblingCaption(`${row.claim} ${row.excerpt ?? ''}`),
      },
    });
  }

  for (const row of voteRes.rows) {
    const isCommittee = row.source_kind.toLowerCase().includes('committee');
    const fam: UnifiedTexasEvidenceFamily = isCommittee ? 'committee_vote' : 'floor_vote';
    canonicalFamilies.add(fam);
    const occurredMs = Date.parse(`${row.occurred_on}T00:00:00.000Z`) || 0;
    canonicalRecords.push({
      sortMs: occurredMs,
      rec: {
        key: `tx:db:vote:${row.id}`,
        family: fam,
        origin: 'canonical_db',
        seatId,
        lrlId,
        billIdentifier: row.bill_identifier,
        sessionSlug: row.session_slug,
        label: `${(row.session_slug ?? '').toUpperCase()} ${row.occurred_on}${row.bill_identifier ? ` ${row.bill_identifier}` : ''}: ${row.motion_text}`,
        excerpt: `${isCommittee ? 'Committee' : 'Floor'} roll ${row.external_key} · choice: ${row.choice}`,
        choice: row.choice,
        stance: null,
        sourceUrl: row.source_url,
        sourceSha256: row.source_sha256,
        usableAfter: row.usable_after,
        gamblingRelated:
          Boolean(row.bill_is_gambling) ||
          isTexasGamblingCaption(row.bill_title) ||
          isTexasGamblingCaption(row.motion_text),
      },
    });
  }

  const nonOverlappingOffline = offlineDossier
    ? filterOfflineTexasRecordsForCanonicalFamilies(offlineDossier.records, canonicalFamilies)
    : [];

  const mergedWithSort: Array<{ rec: UnifiedTexasEvidenceRecord; sortMs: number }> = [
    ...canonicalRecords,
    ...nonOverlappingOffline.map((rec) => ({
      rec,
      sortMs: rec.usableAfter ? Date.parse(rec.usableAfter) || 0 : 0,
    })),
  ];

  mergedWithSort.sort((a, b) => {
    if (b.sortMs !== a.sortMs) return b.sortMs - a.sortMs;
    return a.rec.key.localeCompare(b.rec.key);
  });

  const countsByFamily = emptyCounts();
  for (const entry of mergedWithSort) {
    countsByFamily[entry.rec.family] += 1;
  }

  const billCompact = input.billIdentifier
    ? input.billIdentifier.toUpperCase().replace(/[^A-Z0-9]/g, '')
    : null;
  const filtered = mergedWithSort
    .map((e) => e.rec)
    .filter((r) => {
      if (family !== 'all' && r.family !== family) return false;
      if (billCompact && (!r.billIdentifier || r.billIdentifier.toUpperCase().replace(/[^A-Z0-9]/g, '') !== billCompact)) {
        return false;
      }
      return true;
    });

  return {
    accessVersion: TEXAS_FORECAST_EVIDENCE_ACCESS_VERSION,
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-tx',
    stage3ForecastingStatus: 'held',
    membershipId: input.membershipId,
    lrlId,
    asOf: input.asOf,
    family,
    total: filtered.length,
    limit,
    offset,
    hasMore: offset + limit < filtered.length,
    countsByFamily,
    items: filtered.slice(offset, offset + limit),
  };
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

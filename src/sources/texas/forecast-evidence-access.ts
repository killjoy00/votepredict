import { loadMemberContext } from '../../evidence/stage2-followup';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { loadStage2Receipts, replaceWaveReceipts, type Stage2ReceiptSource } from '../../evidence/stage2-receipts';
import {
  TEXAS_STAGE2_WIRED_SOURCES,
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
  UNIFIED_TX_EVIDENCE_FAMILIES,
  classifyCanonicalTexasEvidenceSourceKind,
  extractTexasLrlId,
  offlineTexasRecords,
  withFloorLedger,
  isTexasGamblingCaption,
  loadTexasUnifiedMemberEvidence,
  loadTexasMemberRecords,
  texasCanonicalOriginalKeys,
  texasDocumentTerms,
  TX_EVIDENCE_VISIBLE,
  TX_VOTE_VISIBLE,
  parseTexasCutoffInstant,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasBillDetail,
  readVerifiedTexasBillReceipts,
  readVerifiedTexasMemberCommitteeVotes,
  readVerifiedTexasMemberEvidence,
  readVerifiedTexasMemberFloorVotes,
  readVerifiedTexasMemberOutsideSpending,
  readVerifiedTexasMemberSenateFloorSupplement,
  type TexasSenateFloorSupplementSummary,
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
  documentTerms?: readonly string[];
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
  /** Separate summary for Texas Senate unanimous-tally derived & same-as-previous-roll supplement ballots (TX #3). */
  unanimousDerivedFloorVoteSummary: TexasSenateFloorSupplementSummary;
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
  stage2Receipts?: Stage2ReceiptSource;
  items: UnifiedTexasForecastEvidenceItem[];
}

function emptyUnanimousDerivedSummary(): TexasSenateFloorSupplementSummary {
  return {
    totalRecorded: 0,
    passageCount: 0,
    nonPassageCount: 0,
    yea: 0,
    nay: 0,
    other: 0,
    derivedUnanimousCount: 0,
    derivedUnanimousPassageCount: 0,
    derivedUnanimousNonPassageCount: 0,
    prevRollFullCount: 0,
    prevRollDissentOnlyCount: 0,
  };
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
    documentTerms: r.documentTerms,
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

  const base = readVerifiedTexasMemberEvidence(identifier, { asOf: isoAsOf });
  if (!base) return null;
  const dossier = withFloorLedger(base, cutoff.ms);

  const floorVotes = readVerifiedTexasMemberFloorVotes(identifier, { asOf: isoAsOf, pageSize: 1 });
  const committeeVotes = readVerifiedTexasMemberCommitteeVotes(identifier, { asOf: isoAsOf, pageSize: 1 });
  const maxItems = Math.min(200, Math.max(1, Math.trunc(options.maxItems ?? 50)));
  const top = dossier.records.slice(0, maxItems);
  const unanimousDerived = floorVotes?.unanimousDerivedSummary ?? emptyUnanimousDerivedSummary();

  const digest = createHash('sha256')
    .update(
      `${identifier}|${isoAsOf}|${dossier.summary.coverageDigestSha256}|fv:${floorVotes?.completeRollCount ?? 0}|do:${floorVotes?.dissentOnlyCount ?? 0}|ud:${unanimousDerived.totalRecorded}|cv:${committeeVotes?.totalAllVotes ?? 0}`,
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
    unanimousDerivedFloorVoteSummary: unanimousDerived,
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
       JOIN legislative_sessions ms ON ms.id = m.session_id AND ms.jurisdiction_id = j.id
       JOIN chambers mc ON mc.id = m.chamber_id AND mc.jurisdiction_id = j.id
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
       JOIN legislative_sessions ms ON ms.id = m.session_id AND ms.jurisdiction_id = j.id
       JOIN chambers mc ON mc.id = m.chamber_id AND mc.jurisdiction_id = j.id
        WHERE m.id = ANY($1::uuid[])
     )
     SELECT t.membership_id::text,
            COALESCE(ei.metadata->>'sourceKind', sd.source_kind) AS source_kind,
            count(*)::int AS row_count
       FROM targets t
       JOIN memberships pm ON pm.legislator_id = t.legislator_id
       JOIN legislative_sessions term ON term.id = pm.session_id
       JOIN chambers house ON house.id = pm.chamber_id AND house.jurisdiction_id = term.jurisdiction_id
       JOIN evidence_items ei ON ei.membership_id = pm.id
       JOIN source_documents sd ON sd.id = ei.source_document_id
       JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx' AND term.jurisdiction_id = j.id
       LEFT JOIN bills b ON b.id = ei.bill_id
      WHERE ${TX_EVIDENCE_VISIBLE}
      GROUP BY t.membership_id, COALESCE(ei.metadata->>'sourceKind', sd.source_kind)`,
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
       JOIN legislative_sessions ms ON ms.id = m.session_id AND ms.jurisdiction_id = j.id
       JOIN chambers mc ON mc.id = m.chamber_id AND mc.jurisdiction_id = j.id
        WHERE m.id = ANY($1::uuid[])
     )
     SELECT t.membership_id::text,
            count(*) FILTER (WHERE sd.source_kind NOT ILIKE '%committee%')::int AS floor_vote_count,
            count(*) FILTER (WHERE sd.source_kind ILIKE '%committee%')::int AS committee_vote_count
       FROM targets t
       JOIN memberships pm ON pm.legislator_id = t.legislator_id
       JOIN legislative_sessions term ON term.id = pm.session_id
       JOIN chambers house ON house.id = pm.chamber_id AND house.jurisdiction_id = term.jurisdiction_id
       JOIN member_votes mv ON mv.membership_id = pm.id
       JOIN vote_events ve ON ve.id = mv.vote_event_id
       JOIN legislative_sessions s ON s.id = ve.session_id
       JOIN source_documents sd ON sd.id = ve.source_document_id
       JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx' AND term.jurisdiction_id = j.id
       LEFT JOIN bills b ON b.id = ve.bill_id
      WHERE ${TX_VOTE_VISIBLE}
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
       JOIN legislative_sessions ms ON ms.id = m.session_id AND ms.jurisdiction_id = j.id
       JOIN chambers mc ON mc.id = m.chamber_id AND mc.jurisdiction_id = j.id
        WHERE m.id = ANY($1::uuid[])
     ),
     ranked_evidence AS (
       SELECT t.membership_id::text AS membership_id,
              'tx:db:evidence:' || ei.id::text AS row_key,
              'evidence'::text AS row_kind,
              COALESCE(ei.metadata->>'sourceKind', sd.source_kind) AS source_kind,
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
         JOIN legislative_sessions term ON term.id = pm.session_id
         JOIN chambers house ON house.id = pm.chamber_id AND house.jurisdiction_id = term.jurisdiction_id
         JOIN evidence_items ei ON ei.membership_id = pm.id
         JOIN source_documents sd ON sd.id = ei.source_document_id
         JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx' AND term.jurisdiction_id = j.id
         LEFT JOIN bills b ON b.id = ei.bill_id
        WHERE ${TX_EVIDENCE_VISIBLE}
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
         JOIN legislative_sessions term ON term.id = pm.session_id
         JOIN chambers house ON house.id = pm.chamber_id AND house.jurisdiction_id = term.jurisdiction_id
         JOIN member_votes mv ON mv.membership_id = pm.id
         JOIN vote_events ve ON ve.id = mv.vote_event_id
         JOIN legislative_sessions s ON s.id = ve.session_id
         JOIN source_documents sd ON sd.id = ve.source_document_id
         JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx' AND term.jurisdiction_id = j.id
         LEFT JOIN bills b ON b.id = ve.bill_id
        WHERE ${TX_VOTE_VISIBLE}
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
    const terms = row.row_kind === 'vote' ? undefined : texasDocumentTerms(row.source_kind, row.source_sha256);
    list.push({
      documentTerms: terms,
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
        isTexasGamblingCaption(terms?.join(' ')) ||
        isTexasGamblingCaption(row.label_text),
      sourceSha256: row.source_sha256,
    });
    dbItemsByMember.set(row.membership_id, list);
  }

  const originals = await texasCanonicalOriginalKeys(client, identityRes.rows.map(row => row.external_key), isoAsOf);
  const subjects = [...new Set(identityRes.rows.flatMap(row => extractTexasLrlId(row.external_key) ? ['tx-lrl:' + extractTexasLrlId(row.external_key)] : []))];
  const { bySubject, origin: stage2Receipts } = await loadStage2Receipts<UnifiedTexasEvidenceRecord>(
    client, 'us-tx', 'members', subjects, cutoff.ms, () => []);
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
      ? await loadMemberContext(client, 'us-tx', replaceWaveReceipts(
          offlineTexasRecords(offlineDossier, canonicalFamilies, cutoff.ms, originals.get(row.external_key)),
          bySubject.get(`tx-lrl:${lrlId}`)!, stage2Receipts, offlineDossier.target.seatId ?? null), cutoff.ms)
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
      unanimousDerivedFloorVoteSummary:
        offline?.unanimousDerivedFloorVoteSummary ?? emptyUnanimousDerivedSummary(),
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
      stage2Receipts,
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
  stage2Receipts?: Stage2ReceiptSource;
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
    includeDerivedUnanimous?: boolean;
    sessionSlug?: string | null;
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
       JOIN legislative_sessions ms ON ms.id = m.session_id AND ms.jurisdiction_id = j.id
       JOIN chambers mc ON mc.id = m.chamber_id AND mc.jurisdiction_id = j.id
      WHERE m.id = $1::uuid
      LIMIT 1`,
    [input.membershipId],
  );
  const extKey = idRes.rows[0]?.external_key;
  const legislatorId = idRes.rows[0]?.legislator_id;
  const lrlId = extKey ? extractTexasLrlId(extKey) : null;
  if (!lrlId || !legislatorId) return empty;

  const offlineDossier = readVerifiedTexasMemberEvidence(`tx-lrl:${lrlId}`, { asOf: isoAsOf });
  const { records, stage2Receipts } = await loadTexasMemberRecords(client, lrlId, isoAsOf, offlineDossier, {
    includeDerivedUnanimous: Boolean(input.includeDerivedUnanimous),
  });
  const countsByFamily = emptyCounts();
  for (const record of records) {
    countsByFamily[record.family] += 1;
  }

  const billCompact = input.billIdentifier
    ? input.billIdentifier.toUpperCase().replace(/[^A-Z0-9]/g, '')
    : null;
  const filtered = records
    .filter((r) => {
      if (family !== 'all' && r.family !== family) return false;
      if (input.sessionSlug && r.sessionSlug?.toLowerCase() !== input.sessionSlug.toLowerCase()) return false;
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
    stage2Receipts,
    items: filtered.slice(offset, offset + limit),
  };
}

export {
  UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
  UNIFIED_TX_EVIDENCE_FAMILIES,
  TEXAS_STAGE2_WIRED_SOURCES,
  TEXAS_COMPLETED_SESSION_SINE_DIE,
  readTexasStage2ReadinessSummary,
  readVerifiedTexasMemberEvidence,
  readVerifiedTexasMemberFloorVotes,
  readVerifiedTexasMemberSenateFloorSupplement,
  readVerifiedTexasMemberCommitteeVotes,
  readVerifiedTexasMemberOutsideSpending,
  readVerifiedTexasBillReceipts,
  readVerifiedTexasBillDetail,
  readVerifiedTexasBillTexts,
  readVerifiedTexasBillAnalysesAndFiscalNotes,
  readTexasBillResearchPacketForForecast,
  loadTexasUnifiedMemberEvidence,
} from './unified-evidence';

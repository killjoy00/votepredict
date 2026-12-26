import { pool } from '@/lib/db';
import type { PoolClient } from 'pg';
import { createQuickEvidenceReceipt, retainQuickEvidenceReceipt, type FeatureSource, type FeatureSources } from './quick-evidence-provenance';
import { evidenceLogitDelta, EVIDENCE_IMPACT_VERSION } from '@/evidence/impact';
// Keep the already-frozen shadow formula; serving Deep uses proof-required v2.
import { legacyEvidenceImpactPolicyV1 as evidenceImpactPolicy } from '@/evidence/policy';
import { supersessionAsOfSql } from '@/evidence/asof-supersession';
import { verifySealedShadowRetry } from './sealed-shadow-retry';
import { dedupeTemporalEvidenceHistory } from '@/evidence/temporal-statement-history';
import type { EvidenceDraft, EvidenceSignal } from '@/evidence/types';
import {
  authorshipAvailableAt,
  authorshipMembershipIdsAsOf,
  type StoredRevisorAuthorship,
} from './quick-evidence-authorship';
import type { UnifiedEvidenceCoverageDigest } from '@/evidence/minnesota-unified-evidence';
import {
  loadForecastRuntimeUnifiedEvidenceCoverage,
  queryForecastRuntimeUnifiedEvidencePage,
  type SupportedForecastEvidenceJurisdiction,
} from './unified-evidence-runtime';
import type { ForecastRuntimeRequest, ForecastRuntimeResult } from './runtime';

export const QUICK_EVIDENCE_SHADOW_VERSION = 'quick-evidence-v1' as const;
export const QUICK_EVIDENCE_PROSPECTIVE_EXPERIMENT = 'quick-evidence-prospective-v1' as const;
export const QUICK_EVIDENCE_PROSPECTIVE_SESSION = '2027-2028' as const;
export const QUICK_EVIDENCE_BASE_MODEL_VERSION = 'member-eb-v1.2-decay180' as const;
export const QUICK_EVIDENCE_MAX_ABS_LOGIT_DELTA = 1 as const;

export type QuickEvidenceStoredRow = {
  id: string;
  membership_id: string;
  evidence_kind: EvidenceSignal['kind'];
  claim: string;
  evidence_series_key: string | null;
  stance: EvidenceSignal['stance'];
  source_quality: EvidenceSignal['sourceQuality'];
  relevance: EvidenceSignal['relevance'];
  freshness: EvidenceSignal['freshness'];
  confidence: number | null;
  published_at: string | null;
  source_kind: string;
  fetched_at: string;
  metadata: Record<string, unknown> | null;
  provenance?: FeatureSource;
};

export type QuickEvidenceAvailabilityRow = {
  membership_id: string;
  total_items: number;
  campaign_finance_items: number;
  campaign_site_items: number;
  member_primary_items: number;
  news_items: number;
  source_kinds: number;
  newest_fetched_at: string | null;
  provenance?: FeatureSources;
};

export type QuickEvidencePriorVoteRow = {
  membership_id: string;
  same_yes: number;
  same_no: number;
  companion_yes: number;
  companion_no: number;
  same_amendment_yes: number;
  same_amendment_no: number;
  same_motion_procedural_yes: number;
  same_motion_procedural_no: number;
  same_other_yes: number;
  same_other_no: number;
  provenance?: FeatureSources;
};

export type QuickEvidenceStructuredPublicRow = {
  membership_id: string;
  floor_amendment_offers: number;
  floor_amendment_wins: number;
  conference_conferee: boolean;
  legislative_speech_items: number;
  district_election_context_available: boolean;
  district_election_top_two_margin_pct: number | null;
  district_election_uncontested: boolean | null;
  bill_summary_items: number;
  fiscal_note_items: number;
  committee_recommends_passage_aye?: number;
  committee_recommends_passage_nay?: number;
  advances_toward_floor_eligibility_aye?: number;
  advances_toward_floor_eligibility_nay?: number;
  continues_committee_review_aye?: number;
  continues_committee_review_nay?: number;
  impedes_current_bill_progress_aye?: number;
  impedes_current_bill_progress_nay?: number;
  defers_current_bill_action_aye?: number;
  defers_current_bill_action_nay?: number;
  unclassified_committee_motion_aye?: number;
  unclassified_committee_motion_nay?: number;
  provenance?: FeatureSources;
};
export interface QuickEvidenceFeatureVector {
  directSupport: number;
  directOppose: number;
  relatedSupport: number;
  relatedOppose: number;
  officialFactSupport: number;
  officialFactOppose: number;
  priorSameBillYes: number;
  priorSameBillNo: number;
  priorCompanionYes: number;
  priorCompanionNo: number;
  priorSameBillAmendmentYes: number;
  priorSameBillAmendmentNo: number;
  priorSameBillMotionProceduralYes: number;
  priorSameBillMotionProceduralNo: number;
  priorSameBillOtherYes: number;
  priorSameBillOtherNo: number;
  billAuthor: boolean;
  authorshipAvailable: boolean;
  floorAmendmentOffers: number;
  floorAmendmentWins: number;
  conferenceConferee: boolean;
  legislativeSpeechItems: number;
  districtElectionContextAvailable: boolean;
  districtElectionTopTwoMarginPct: number | null;
  districtElectionUncontested: boolean | null;
  billSummaryItems: number;
  fiscalNoteItems: number;
  committeeRecommendsPassageAye: number;
  committeeRecommendsPassageNay: number;
  advancesTowardFloorEligibilityAye: number;
  advancesTowardFloorEligibilityNay: number;
  continuesCommitteeReviewAye: number;
  continuesCommitteeReviewNay: number;
  impedesCurrentBillProgressAye: number;
  impedesCurrentBillProgressNay: number;
  defersCurrentBillActionAye: number;
  defersCurrentBillActionNay: number;
  unclassifiedCommitteeMotionAye: number;
  unclassifiedCommitteeMotionNay: number;
  candidateEvidenceItems: number;
  conflictingDirectionalEvidence: boolean;
  totalEvidenceItems: number;
  sourceKinds: number;
  campaignFinanceItems: number;
  campaignSiteItems: number;
  memberPrimaryItems: number;
  newsItems: number;
  newestFetchedAt: string | null;
  newestEvidenceAgeDays: number | null;
}

export interface QuickEvidenceMemberShadow {
  kind: 'quick_evidence_shadow';
  version: typeof QUICK_EVIDENCE_SHADOW_VERSION;
  impactVersion: typeof EVIDENCE_IMPACT_VERSION;
  experiment?: typeof QUICK_EVIDENCE_PROSPECTIVE_EXPERIMENT;
  servesTraffic: false;
  outcomeUseAtCapture: 'none';
  capturedAt: string;
  baseProbability: number | null;
  candidateProbability: number | null;
  uncappedLogitDelta: number;
  appliedLogitDelta: number;
  appliedEvidenceItems: number;
  features: QuickEvidenceFeatureVector;
  provenanceSha256?: string;
  unifiedEvidence?: UnifiedEvidenceCoverageDigest;
}

export interface QuickEvidenceCaptureResult {
  version: typeof QUICK_EVIDENCE_SHADOW_VERSION;
  revisionId: string;
  capturedMembers: number;
  changedMembers: number;
  membersWithDirectionalEvidence: number;
  membersWithPriorBillVotes: number;
  prospectiveEligible: boolean;
  servesTraffic: false;
}

function clampProbability(value: number): number {
  return Math.min(0.995, Math.max(0.005, value));
}

function logit(probability: number): number {
  const p = clampProbability(probability);
  return Math.log(p / (1 - p));
}

function logistic(value: number): number {
  return clampProbability(1 / (1 + Math.exp(-value)));
}

function count(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function candidateDecision(draft: EvidenceDraft): boolean {
  if (draft.metadata?.quickEvidenceCandidate === true) {
    if (draft.metadata?.sourceVerified !== true) return false;
    if (draft.metadata?.afterAsOf === true || draft.metadata?.publishedAtInvalid === true) return false;
    if (!['supports', 'opposes'].includes(draft.stance)) return false;
    if (!['direct_statement', 'related_statement', 'fact'].includes(draft.kind)) return false;
    if (!['official', 'member_primary', 'reputable_secondary'].includes(draft.sourceQuality)) return false;
    if (draft.relevance === 'low') return false;
    const minimumConfidence = draft.kind === 'direct_statement' ? 0.9 : 0.8;
    return (draft.confidence ?? 0) >= minimumConfidence;
  }
  return evidenceImpactPolicy(draft).mechanicallyActionable;
}

function rowDraft(row: QuickEvidenceStoredRow): EvidenceDraft {
  return {
    sourceUrl: 'stored://quick-evidence',
    publishedAt: row.published_at ?? undefined,
    kind: row.evidence_kind,
    stance: row.stance,
    claim: 'Stored bill-specific evidence',
    sourceQuality: row.source_quality,
    relevance: row.relevance,
    freshness: row.freshness,
    confidence: row.confidence ?? undefined,
    targetMembershipId: row.membership_id,
    metadata: row.metadata ?? {},
  };
}

function rowSignal(row: QuickEvidenceStoredRow): EvidenceSignal {
  return {
    evidenceId: row.id,
    kind: row.evidence_kind,
    stance: row.stance,
    sourceQuality: row.source_quality,
    relevance: row.relevance,
    freshness: row.freshness,
    confidence: row.confidence ?? undefined,
  };
}

function priorVoteSignals(row: QuickEvidencePriorVoteRow | undefined): EvidenceSignal[] {
  if (!row) return [];
  const signals: EvidenceSignal[] = [];
  const add = (id: string, stance: 'supports' | 'opposes') => signals.push({
    evidenceId: id,
    kind: 'fact',
    stance,
    sourceQuality: 'official',
    relevance: 'direct',
    freshness: 'current',
    confidence: 1,
  });
  if (count(row.same_yes) > 0) add('prior-same-bill-yes', 'supports');
  if (count(row.same_no) > 0) add('prior-same-bill-no', 'opposes');
  if (count(row.companion_yes) > 0) add('prior-companion-bill-yes', 'supports');
  if (count(row.companion_no) > 0) add('prior-companion-bill-no', 'opposes');
  return signals;
}

export function buildQuickEvidenceFeatureVector(input: {
  evidenceRows?: readonly QuickEvidenceStoredRow[];
  availability?: QuickEvidenceAvailabilityRow;
  priorVotes?: QuickEvidencePriorVoteRow;
  billAuthor?: boolean;
  authorshipAvailable?: boolean;
  structuredPublic?: QuickEvidenceStructuredPublicRow;
  capturedAt: string;
}): QuickEvidenceFeatureVector {
  const rows = input.evidenceRows ?? [];
  const directional = rows.filter((row) => candidateDecision(rowDraft(row)));
  const prior = input.priorVotes;
  const newestFetchedAt = input.availability?.newest_fetched_at ?? null;
  const newestEvidenceAgeDays = newestFetchedAt
    ? Math.max(0, (new Date(input.capturedAt).getTime() - new Date(newestFetchedAt).getTime()) / 86_400_000)
    : null;
  const supportCount = directional.filter((row) => row.stance === 'supports').length;
  const opposeCount = directional.filter((row) => row.stance === 'opposes').length;
  return {
    directSupport: directional.filter((row) => row.evidence_kind === 'direct_statement' && row.stance === 'supports').length,
    directOppose: directional.filter((row) => row.evidence_kind === 'direct_statement' && row.stance === 'opposes').length,
    relatedSupport: directional.filter((row) => row.evidence_kind === 'related_statement' && row.stance === 'supports').length,
    relatedOppose: directional.filter((row) => row.evidence_kind === 'related_statement' && row.stance === 'opposes').length,
    officialFactSupport: directional.filter((row) => row.evidence_kind === 'fact' && row.source_quality === 'official' && row.stance === 'supports').length,
    officialFactOppose: directional.filter((row) => row.evidence_kind === 'fact' && row.source_quality === 'official' && row.stance === 'opposes').length,
    priorSameBillYes: count(prior?.same_yes),
    priorSameBillNo: count(prior?.same_no),
    priorCompanionYes: count(prior?.companion_yes),
    priorCompanionNo: count(prior?.companion_no),
    priorSameBillAmendmentYes: count(prior?.same_amendment_yes),
    priorSameBillAmendmentNo: count(prior?.same_amendment_no),
    priorSameBillMotionProceduralYes: count(prior?.same_motion_procedural_yes),
    priorSameBillMotionProceduralNo: count(prior?.same_motion_procedural_no),
    priorSameBillOtherYes: count(prior?.same_other_yes),
    priorSameBillOtherNo: count(prior?.same_other_no),
    billAuthor: input.billAuthor === true,
    authorshipAvailable: input.authorshipAvailable === true,
    floorAmendmentOffers: count(input.structuredPublic?.floor_amendment_offers),
    floorAmendmentWins: count(input.structuredPublic?.floor_amendment_wins),
    conferenceConferee: input.structuredPublic?.conference_conferee === true,
    legislativeSpeechItems: count(input.structuredPublic?.legislative_speech_items),
    districtElectionContextAvailable: input.structuredPublic?.district_election_context_available === true,
    districtElectionTopTwoMarginPct: input.structuredPublic?.district_election_top_two_margin_pct ?? null,
    districtElectionUncontested: input.structuredPublic?.district_election_uncontested ?? null,
    billSummaryItems: count(input.structuredPublic?.bill_summary_items),
    fiscalNoteItems: count(input.structuredPublic?.fiscal_note_items),
    committeeRecommendsPassageAye: count(input.structuredPublic?.committee_recommends_passage_aye),
    committeeRecommendsPassageNay: count(input.structuredPublic?.committee_recommends_passage_nay),
    advancesTowardFloorEligibilityAye: count(input.structuredPublic?.advances_toward_floor_eligibility_aye),
    advancesTowardFloorEligibilityNay: count(input.structuredPublic?.advances_toward_floor_eligibility_nay),
    continuesCommitteeReviewAye: count(input.structuredPublic?.continues_committee_review_aye),
    continuesCommitteeReviewNay: count(input.structuredPublic?.continues_committee_review_nay),
    impedesCurrentBillProgressAye: count(input.structuredPublic?.impedes_current_bill_progress_aye),
    impedesCurrentBillProgressNay: count(input.structuredPublic?.impedes_current_bill_progress_nay),
    defersCurrentBillActionAye: count(input.structuredPublic?.defers_current_bill_action_aye),
    defersCurrentBillActionNay: count(input.structuredPublic?.defers_current_bill_action_nay),
    unclassifiedCommitteeMotionAye: count(input.structuredPublic?.unclassified_committee_motion_aye),
    unclassifiedCommitteeMotionNay: count(input.structuredPublic?.unclassified_committee_motion_nay),
    candidateEvidenceItems: directional.length,
    conflictingDirectionalEvidence: supportCount > 0 && opposeCount > 0,
    totalEvidenceItems: count(input.availability?.total_items),
    sourceKinds: count(input.availability?.source_kinds),
    campaignFinanceItems: count(input.availability?.campaign_finance_items),
    campaignSiteItems: count(input.availability?.campaign_site_items),
    memberPrimaryItems: count(input.availability?.member_primary_items),
    newsItems: count(input.availability?.news_items),
    newestFetchedAt,
    newestEvidenceAgeDays: Number.isFinite(newestEvidenceAgeDays ?? Number.NaN) ? newestEvidenceAgeDays : null,
  };
}

export function buildQuickEvidenceMemberShadow(input: {
  baseProbability?: number;
  evidenceRows?: readonly QuickEvidenceStoredRow[];
  availability?: QuickEvidenceAvailabilityRow;
  priorVotes?: QuickEvidencePriorVoteRow;
  billAuthor?: boolean;
  authorshipAvailable?: boolean;
  structuredPublic?: QuickEvidenceStructuredPublicRow;
  unifiedEvidence?: UnifiedEvidenceCoverageDigest;
  capturedAt: string;
  prospective?: boolean;
}): QuickEvidenceMemberShadow {
  const evidenceSignals = (input.evidenceRows ?? [])
    .filter((row) => candidateDecision(rowDraft(row)))
    .map(rowSignal);
  const signals = [...evidenceSignals, ...priorVoteSignals(input.priorVotes)];
  const uncappedLogitDelta = signals.reduce((sum, signal) => sum + evidenceLogitDelta(signal), 0);
  const appliedLogitDelta = Math.max(
    -QUICK_EVIDENCE_MAX_ABS_LOGIT_DELTA,
    Math.min(QUICK_EVIDENCE_MAX_ABS_LOGIT_DELTA, uncappedLogitDelta),
  );
  const candidateProbability = input.baseProbability === undefined
    ? null
    : logistic(logit(input.baseProbability) + appliedLogitDelta);
  return {
    kind: 'quick_evidence_shadow',
    version: QUICK_EVIDENCE_SHADOW_VERSION,
    impactVersion: EVIDENCE_IMPACT_VERSION,
    ...(input.prospective ? { experiment: QUICK_EVIDENCE_PROSPECTIVE_EXPERIMENT } : {}),
    servesTraffic: false,
    outcomeUseAtCapture: 'none',
    capturedAt: input.capturedAt,
    baseProbability: input.baseProbability ?? null,
    candidateProbability,
    uncappedLogitDelta,
    appliedLogitDelta,
    appliedEvidenceItems: signals.length,
    ...(input.unifiedEvidence ? { unifiedEvidence: input.unifiedEvidence } : {}),
    features: buildQuickEvidenceFeatureVector({
      evidenceRows: input.evidenceRows,
      availability: input.availability,
      priorVotes: input.priorVotes,
      billAuthor: input.billAuthor,
      authorshipAvailable: input.authorshipAvailable,
      structuredPublic: input.structuredPublic,
      capturedAt: input.capturedAt,
    }),
  };
}

async function loadAvailability(db: Pick<PoolClient,'query'>, membershipIds: readonly string[], asOf: string): Promise<Map<string, QuickEvidenceAvailabilityRow>> {
  const result = await db.query<QuickEvidenceAvailabilityRow>(`
    WITH current_evidence AS (
      SELECT ei.membership_id, sd.source_kind, sd.fetched_at, jsonb_build_object('kind','evidence','rowId',ei.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',ei.published_at,'admittedAt',ei.created_at) AS source_receipt
        FROM evidence_items ei
        JOIN source_documents sd ON sd.id=ei.source_document_id
       WHERE ei.membership_id = ANY($1::uuid[])
         AND ei.created_at <= $2::timestamptz
         AND sd.fetched_at <= $2::timestamptz
         AND (ei.published_at IS NULL OR ei.published_at <= $2::timestamptz)
         AND ${supersessionAsOfSql('$2')}
    )
    SELECT membership_id::text,
           count(*)::int AS total_items,
           count(*) FILTER (WHERE source_kind='campaign_finance_bulk')::int AS campaign_finance_items,
           count(*) FILTER (WHERE source_kind IN ('campaign_site','campaign_site_registry'))::int AS campaign_site_items,
           count(*) FILTER (WHERE source_kind IN ('member_primary_article','member_primary_registry'))::int AS member_primary_items,
           count(*) FILTER (WHERE source_kind='public_news_article')::int AS news_items,
           count(DISTINCT source_kind)::int AS source_kinds,
           max(fetched_at)::text AS newest_fetched_at,
           jsonb_build_object(
             'totalEvidenceItems',jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId'),
             'sourceKinds',jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId'),
             'newestFetchedAt',jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId'),
             'newestEvidenceAgeDays',jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId'),
             'campaignFinanceItems',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE source_kind='campaign_finance_bulk'),'[]'::jsonb),
             'campaignSiteItems',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE source_kind IN ('campaign_site','campaign_site_registry')),'[]'::jsonb),
             'memberPrimaryItems',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE source_kind IN ('member_primary_article','member_primary_registry')),'[]'::jsonb),
             'newsItems',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE source_kind='public_news_article'),'[]'::jsonb)
           ) AS provenance
      FROM current_evidence
     GROUP BY membership_id`, [membershipIds, asOf]);
  return new Map(result.rows.map((row) => [row.membership_id, row]));
}

export async function loadDirectionalEvidence(
  db: Pick<PoolClient,'query'>,
  membershipIds: readonly string[],
  billId: string,
  asOf: string,
): Promise<Map<string, QuickEvidenceStoredRow[]>> {
  const result = await db.query<QuickEvidenceStoredRow>(`
    WITH target_memberships AS (
      SELECT id AS target_membership_id, legislator_id
        FROM memberships
       WHERE id = ANY($1::uuid[])
    )
    SELECT ei.id::text,
           target.target_membership_id::text AS membership_id,
           ei.evidence_kind,
           ei.claim,
           NULLIF(ei.metadata->>'evidenceSeriesKey','') AS evidence_series_key,
           COALESCE(ei.stance,'unclear') AS stance,
           ei.source_quality,
           ei.relevance,
           ei.freshness,
           ei.confidence,
           ei.published_at::text,
           sd.source_kind,
           sd.fetched_at::text,
           ei.metadata, jsonb_build_object('kind','evidence','rowId',ei.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',ei.published_at,'admittedAt',ei.created_at) AS provenance
      FROM evidence_items ei
      JOIN memberships evidence_membership ON evidence_membership.id=ei.membership_id
      JOIN target_memberships target ON target.legislator_id=evidence_membership.legislator_id
      JOIN source_documents sd ON sd.id=ei.source_document_id
     WHERE ei.bill_id = $2::uuid
       AND ei.created_at <= $3::timestamptz
       AND sd.fetched_at <= $3::timestamptz
       AND (ei.published_at IS NULL OR ei.published_at <= $3::timestamptz)
       AND (
         ei.evidence_kind IN ('direct_statement','related_statement')
         OR ${supersessionAsOfSql('$3')}
       )
     ORDER BY target.target_membership_id, COALESCE(ei.published_at,sd.fetched_at) DESC, ei.id DESC`, [
    membershipIds,
    billId,
    asOf,
  ]);
  const byMembership = new Map<string, QuickEvidenceStoredRow[]>();
  for (const row of dedupeTemporalEvidenceHistory(result.rows)) {
    const rows = byMembership.get(row.membership_id) ?? [];
    rows.push(row);
    byMembership.set(row.membership_id, rows);
  }
  return byMembership;
}

async function loadStructuredPublic(
  db: Pick<PoolClient,'query'>,
  membershipIds: readonly string[],
  billId: string,
  asOf: string,
): Promise<Map<string, QuickEvidenceStructuredPublicRow>> {
  const result = await db.query<QuickEvidenceStructuredPublicRow>(`
    WITH eligible AS (
      SELECT ei.*, sd.fetched_at, jsonb_build_object('kind','evidence','rowId',ei.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',ei.published_at,'admittedAt',ei.created_at) AS source_receipt
        FROM evidence_items ei
        JOIN source_documents sd ON sd.id=ei.source_document_id
       WHERE ei.created_at <= $3::timestamptz
         AND sd.fetched_at <= $3::timestamptz
         AND (ei.published_at IS NULL OR ei.published_at <= $3::timestamptz)
         AND ${supersessionAsOfSql('$3')}
    ), member_bill AS (
      SELECT membership_id,
             count(*) FILTER (WHERE metadata->>'subtype'='floor_amendment_offer')::int AS floor_amendment_offers,
             count(*) FILTER (
               WHERE metadata->>'subtype'='floor_amendment_offer'
                 AND metadata->>'rollCallWon'='true'
             )::int AS floor_amendment_wins,
             bool_or(metadata->>'subtype'='conference_conferee') AS conference_conferee,
             count(*) FILTER (WHERE metadata->>'subtype'='legislative_speech')::int AS legislative_speech_items,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'committee_recommends_passage'
             )::int AS committee_recommends_passage_aye,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'committee_recommends_passage'
             )::int AS committee_recommends_passage_nay,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'advances_toward_floor_eligibility'
             )::int AS advances_toward_floor_eligibility_aye,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'advances_toward_floor_eligibility'
             )::int AS advances_toward_floor_eligibility_nay,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'continues_committee_review'
             )::int AS continues_committee_review_aye,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'continues_committee_review'
             )::int AS continues_committee_review_nay,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'impedes_current_bill_progress'
             )::int AS impedes_current_bill_progress_aye,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'impedes_current_bill_progress'
             )::int AS impedes_current_bill_progress_nay,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'defers_current_bill_action'
             )::int AS defers_current_bill_action_aye,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'defers_current_bill_action'
             )::int AS defers_current_bill_action_nay,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND jsonb_array_length(COALESCE(metadata->'mechanics','[]'::jsonb))=0
             )::int AS unclassified_committee_motion_aye,
             count(*) FILTER (
               WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND jsonb_array_length(COALESCE(metadata->'mechanics','[]'::jsonb))=0
             )::int AS unclassified_committee_motion_nay,
             jsonb_build_object(
               'floorAmendmentOffers',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='floor_amendment_offer'),'[]'::jsonb),
               'floorAmendmentWins',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='floor_amendment_offer'
                 AND metadata->>'rollCallWon'='true'
             ),'[]'::jsonb),
               'legislativeSpeechItems',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='legislative_speech'),'[]'::jsonb),
               'committeeRecommendsPassageAye',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'committee_recommends_passage'
             ),'[]'::jsonb),
               'committeeRecommendsPassageNay',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'committee_recommends_passage'
             ),'[]'::jsonb),
               'advancesTowardFloorEligibilityAye',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'advances_toward_floor_eligibility'
             ),'[]'::jsonb),
               'advancesTowardFloorEligibilityNay',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'advances_toward_floor_eligibility'
             ),'[]'::jsonb),
               'continuesCommitteeReviewAye',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'continues_committee_review'
             ),'[]'::jsonb),
               'continuesCommitteeReviewNay',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'continues_committee_review'
             ),'[]'::jsonb),
               'impedesCurrentBillProgressAye',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'impedes_current_bill_progress'
             ),'[]'::jsonb),
               'impedesCurrentBillProgressNay',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'impedes_current_bill_progress'
             ),'[]'::jsonb),
               'defersCurrentBillActionAye',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'defers_current_bill_action'
             ),'[]'::jsonb),
               'defersCurrentBillActionNay',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND COALESCE(metadata->'mechanics','[]'::jsonb) ? 'defers_current_bill_action'
             ),'[]'::jsonb),
               'unclassifiedCommitteeMotionAye',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='aye'
                 AND jsonb_array_length(COALESCE(metadata->'mechanics','[]'::jsonb))=0
             ),'[]'::jsonb),
               'unclassifiedCommitteeMotionNay',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='committee_rollcall'
                 AND (published_at AT TIME ZONE 'UTC')::date < ($3::timestamptz AT TIME ZONE 'UTC')::date
                 AND metadata->>'voteSide'='nay'
                 AND jsonb_array_length(COALESCE(metadata->'mechanics','[]'::jsonb))=0
             ),'[]'::jsonb),
               'conferenceConferee',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='conference_conferee'),'[]'::jsonb)
             ) AS member_provenance
        FROM eligible
       WHERE membership_id = ANY($1::uuid[])
         AND bill_id=$2::uuid
       GROUP BY membership_id
    ), district_latest AS (
      SELECT DISTINCT ON (membership_id)
             membership_id,
             true AS district_election_context_available,
             NULLIF(metadata->>'topTwoMarginPct','')::double precision AS district_election_top_two_margin_pct,
             NULLIF(metadata->>'uncontested','')::boolean AS district_election_uncontested,
             jsonb_build_object('districtElectionContextAvailable',jsonb_build_array(source_receipt),'districtElectionTopTwoMarginPct',jsonb_build_array(source_receipt),'districtElectionUncontested',jsonb_build_array(source_receipt)) AS district_provenance
        FROM eligible
       WHERE membership_id = ANY($1::uuid[])
         AND metadata->>'subtype'='district_election_context'
       ORDER BY membership_id,fetched_at DESC,id DESC
    ), bill_context AS (
      SELECT count(*) FILTER (WHERE metadata->>'subtype'='bill_summary')::int AS bill_summary_items,
             count(*) FILTER (WHERE metadata->>'subtype'='fiscal_note_context')::int AS fiscal_note_items,
             jsonb_build_object(
               'billSummaryItems',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='bill_summary'),'[]'::jsonb),
               'fiscalNoteItems',COALESCE(jsonb_agg(source_receipt ORDER BY source_receipt->>'rowId') FILTER (WHERE metadata->>'subtype'='fiscal_note_context'),'[]'::jsonb)
             ) AS bill_provenance
        FROM eligible
       WHERE bill_id=$2::uuid
    )
    SELECT target.membership_id::text,
           COALESCE(mb.floor_amendment_offers,0)::int AS floor_amendment_offers,
           COALESCE(mb.floor_amendment_wins,0)::int AS floor_amendment_wins,
           COALESCE(mb.conference_conferee,false) AS conference_conferee,
           COALESCE(mb.legislative_speech_items,0)::int AS legislative_speech_items,
           COALESCE(mb.committee_recommends_passage_aye,0)::int AS committee_recommends_passage_aye,
           COALESCE(mb.committee_recommends_passage_nay,0)::int AS committee_recommends_passage_nay,
           COALESCE(mb.advances_toward_floor_eligibility_aye,0)::int AS advances_toward_floor_eligibility_aye,
           COALESCE(mb.advances_toward_floor_eligibility_nay,0)::int AS advances_toward_floor_eligibility_nay,
           COALESCE(mb.continues_committee_review_aye,0)::int AS continues_committee_review_aye,
           COALESCE(mb.continues_committee_review_nay,0)::int AS continues_committee_review_nay,
           COALESCE(mb.impedes_current_bill_progress_aye,0)::int AS impedes_current_bill_progress_aye,
           COALESCE(mb.impedes_current_bill_progress_nay,0)::int AS impedes_current_bill_progress_nay,
           COALESCE(mb.defers_current_bill_action_aye,0)::int AS defers_current_bill_action_aye,
           COALESCE(mb.defers_current_bill_action_nay,0)::int AS defers_current_bill_action_nay,
           COALESCE(mb.unclassified_committee_motion_aye,0)::int AS unclassified_committee_motion_aye,
           COALESCE(mb.unclassified_committee_motion_nay,0)::int AS unclassified_committee_motion_nay,
           COALESCE(dl.district_election_context_available,false) AS district_election_context_available,
           dl.district_election_top_two_margin_pct,
           dl.district_election_uncontested,
           COALESCE(bc.bill_summary_items,0)::int AS bill_summary_items,
           COALESCE(bc.fiscal_note_items,0)::int AS fiscal_note_items,
           COALESCE(mb.member_provenance,'{}'::jsonb) || COALESCE(dl.district_provenance,'{}'::jsonb) || COALESCE(bc.bill_provenance,'{}'::jsonb) AS provenance
      FROM unnest($1::uuid[]) AS target(membership_id)
      LEFT JOIN member_bill mb ON mb.membership_id=target.membership_id
      LEFT JOIN district_latest dl ON dl.membership_id=target.membership_id
      CROSS JOIN bill_context bc`, [membershipIds, billId, asOf]);
  return new Map(result.rows.map((row) => [row.membership_id, row]));
}
async function loadAuthorship(
  db: Pick<PoolClient,'query'>,
  billId: string,
  asOf: string,
): Promise<{ available: boolean; membershipIds?: Set<string>; provenance?: FeatureSource; snapshot?: StoredRevisorAuthorship }> {
  const result = await db.query<{ authorship: StoredRevisorAuthorship | null }>(`
    SELECT metadata -> 'revisorAuthorship' AS authorship
      FROM bills
     WHERE id=$1::uuid`, [billId]);
  const authorship = result.rows[0]?.authorship ?? null;
  if (!authorship || !authorshipAvailableAt(authorship, asOf)) return { available: false };
  const membershipIds = authorshipMembershipIdsAsOf(authorship, asOf.slice(0, 10));
  return membershipIds ? { available: true, membershipIds, snapshot:authorship, provenance:{
    kind:'authorship',rowId:billId,sourceDocumentId:null,sourceUrl:authorship.sourceUrl??null,
    sourceSha256:authorship.contentSha256??null,sourceKind:'revisorAuthorship',fetchedAt:authorship.fetchedAt??null,
    publishedAt:null,admittedAt:null
  } } : { available: false };
}

async function loadPriorVotes(
  db: Pick<PoolClient,'query'>,
  membershipIds: readonly string[],
  billId: string,
  asOf: string,
): Promise<Map<string, QuickEvidencePriorVoteRow>> {
  const result = await db.query<QuickEvidencePriorVoteRow>(`
    WITH target_members AS (
      SELECT m.id, m.legislator_id
        FROM memberships m
       WHERE m.id = ANY($1::uuid[])
    ), target_bill AS (
      SELECT b.id, b.session_id, b.metadata #>> '{revisor,companionIdentifier}' AS companion_identifier
        FROM bills b
       WHERE b.id=$2::uuid
    ), bill_scope AS (
      SELECT id, 'same'::text AS relation FROM target_bill
      UNION ALL
      SELECT companion.id, 'companion'::text
        FROM target_bill target
        JOIN bills companion
          ON companion.session_id=target.session_id
         AND upper(companion.identifier)=upper(target.companion_identifier)
       WHERE target.companion_identifier IS NOT NULL
    )
    SELECT tm.id::text AS membership_id,
           count(*) FILTER (WHERE bs.relation='same' AND ve.is_passage=true AND mv.choice='yea')::int AS same_yes,
           count(*) FILTER (WHERE bs.relation='same' AND ve.is_passage=true AND mv.choice='nay')::int AS same_no,
           count(*) FILTER (WHERE bs.relation='companion' AND ve.is_passage=true AND mv.choice='yea')::int AS companion_yes,
           count(*) FILTER (WHERE bs.relation='companion' AND ve.is_passage=true AND mv.choice='nay')::int AS companion_no,
           count(*) FILTER (
             WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind='amendment'
               AND mv.choice='yea'
           )::int AS same_amendment_yes,
           count(*) FILTER (
             WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind='amendment'
               AND mv.choice='nay'
           )::int AS same_amendment_no,
           count(*) FILTER (
             WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind IN ('motion','procedural')
               AND mv.choice='yea'
           )::int AS same_motion_procedural_yes,
           count(*) FILTER (
             WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind IN ('motion','procedural')
               AND mv.choice='nay'
           )::int AS same_motion_procedural_no,
           count(*) FILTER (
             WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind='other'
               AND mv.choice='yea'
           )::int AS same_other_yes,
           count(*) FILTER (
             WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind='other'
               AND mv.choice='nay'
           )::int AS same_other_no,
           jsonb_build_object(
             'priorSameBillYes',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='same' AND ve.is_passage=true AND mv.choice='yea'),'[]'::jsonb),
             'priorSameBillNo',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='same' AND ve.is_passage=true AND mv.choice='nay'),'[]'::jsonb),
             'priorCompanionYes',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='companion' AND ve.is_passage=true AND mv.choice='yea'),'[]'::jsonb),
             'priorCompanionNo',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='companion' AND ve.is_passage=true AND mv.choice='nay'),'[]'::jsonb),
             'priorSameBillAmendmentYes',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind='amendment'
               AND mv.choice='yea'
           ),'[]'::jsonb),
             'priorSameBillAmendmentNo',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind='amendment'
               AND mv.choice='nay'
           ),'[]'::jsonb),
             'priorSameBillMotionProceduralYes',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind IN ('motion','procedural')
               AND mv.choice='yea'
           ),'[]'::jsonb),
             'priorSameBillMotionProceduralNo',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind IN ('motion','procedural')
               AND mv.choice='nay'
           ),'[]'::jsonb),
             'priorSameBillOtherYes',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind='other'
               AND mv.choice='yea'
           ),'[]'::jsonb),
             'priorSameBillOtherNo',COALESCE(jsonb_agg(jsonb_build_object('kind','vote','rowId',mv.id::text,'sourceDocumentId',sd.id::text,'sourceUrl',sd.source_url,'sourceSha256',sd.content_sha256,'sourceKind',sd.source_kind,'fetchedAt',sd.fetched_at,'publishedAt',NULL,'admittedAt',mv.created_at,'eventAdmittedAt',ve.created_at,'eventOn',ve.occurred_on,'voteEventId',ve.id::text,'originalMembershipId',mv.membership_id::text,'choice',mv.choice,'relation',bs.relation,'voteKind',ve.vote_kind) ORDER BY mv.id) FILTER (WHERE bs.relation='same'
               AND ve.is_passage=false
               AND ve.vote_kind='other'
               AND mv.choice='nay'
           ),'[]'::jsonb)
           ) AS provenance
      FROM target_members tm
      LEFT JOIN memberships prior_m ON prior_m.legislator_id=tm.legislator_id
      LEFT JOIN member_votes mv ON mv.membership_id=prior_m.id AND mv.choice IN ('yea','nay')
      LEFT JOIN vote_events ve
        ON ve.id=mv.vote_event_id
       AND ve.occurred_on < ($3::timestamptz AT TIME ZONE 'UTC')::date
       AND ve.created_at <= $3::timestamptz
       AND mv.created_at <= $3::timestamptz
       AND EXISTS (SELECT 1 FROM source_documents sd WHERE sd.id=ve.source_document_id AND sd.fetched_at <= $3::timestamptz)
      LEFT JOIN source_documents sd ON sd.id=ve.source_document_id
      LEFT JOIN bill_scope bs ON bs.id=ve.bill_id
     GROUP BY tm.id`, [membershipIds, billId, asOf]);
  return new Map(result.rows.map((row) => [row.membership_id, row]));
}

export async function captureQuickEvidenceShadow(
  request: ForecastRuntimeRequest,
  quick: ForecastRuntimeResult,
): Promise<QuickEvidenceCaptureResult | undefined> {
  if (request.subject.kind !== 'bill') return undefined;
  if (quick.researchMode !== 'quick') return undefined;
  if (quick.modelVersion !== QUICK_EVIDENCE_BASE_MODEL_VERSION) return undefined;
  if (quick.forecastId !== request.forecastId || quick.chamber.id !== request.chamberId) {
    throw new Error('Quick Evidence request/result lineage mismatch');
  }

  const membershipIds = quick.members.map((member) => member.membershipId);
  const prospectiveEligible = request.subject.sessionSlug === QUICK_EVIDENCE_PROSPECTIVE_SESSION;
  const client = await pool.connect();
  try {
    // Read and persist one consistent evidence snapshot. Never assemble a receipt
    // by re-querying mutable source tables after the shadow was calculated.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const [availability, evidence, priorVotes, authorship, structuredPublic, unifiedCoverageSummary] = await Promise.all([
    loadAvailability(client, membershipIds, quick.asOf),
    loadDirectionalEvidence(client, membershipIds, request.subject.billId, quick.asOf),
    loadPriorVotes(client, membershipIds, request.subject.billId, quick.asOf),
    loadAuthorship(client, request.subject.billId, quick.asOf),
    loadStructuredPublic(client, membershipIds, request.subject.billId, quick.asOf),
    loadForecastRuntimeUnifiedEvidenceCoverage(client, {
      jurisdiction: 'us-mn',
      membershipIds,
      asOf: quick.asOf,
    }),
  ]);
  const unifiedCoverage = unifiedCoverageSummary.digests;
  const shadows = quick.members.map((member) => ({
    membershipId: member.membershipId,
    shadow: buildQuickEvidenceMemberShadow({
      baseProbability: member.yesProbability,
      evidenceRows: evidence.get(member.membershipId),
      availability: availability.get(member.membershipId),
      priorVotes: priorVotes.get(member.membershipId),
      billAuthor: authorship.membershipIds?.has(member.membershipId) ?? false,
      authorshipAvailable: authorship.available,
      structuredPublic: structuredPublic.get(member.membershipId),
      unifiedEvidence: unifiedCoverage.get(member.membershipId),
      capturedAt: quick.asOf,
      prospective: prospectiveEligible,
    }),
  }));

  const marker = JSON.stringify([{ kind: 'quick_evidence_shadow', version: QUICK_EVIDENCE_SHADOW_VERSION }]);
    if (prospectiveEligible) {
      const receipt = createQuickEvidenceReceipt({
        revisionId:quick.revisionId,forecastId:quick.forecastId,billId:request.subject.billId,
        chamberId:quick.chamber.id,cutoff:quick.asOf,modelVersion:quick.modelVersion,
        authorshipSnapshot:authorship.snapshot??null,
        members:shadows.map(({membershipId,shadow})=>{
          const directional=(evidence.get(membershipId)??[]).filter(row=>candidateDecision(rowDraft(row)));
          const selected=(filter:(row:QuickEvidenceStoredRow)=>boolean)=>directional.filter(filter).map(row=>{
            if(!row.provenance)throw Error('Missing directional evidence provenance');
            return row.provenance;
          });
          const all=selected(()=>true);
          const byFeature:FeatureSources={
            ...availability.get(membershipId)?.provenance,
            ...priorVotes.get(membershipId)?.provenance,
            ...structuredPublic.get(membershipId)?.provenance,
            directSupport:selected(row=>row.evidence_kind==='direct_statement'&&row.stance==='supports'),
            directOppose:selected(row=>row.evidence_kind==='direct_statement'&&row.stance==='opposes'),
            relatedSupport:selected(row=>row.evidence_kind==='related_statement'&&row.stance==='supports'),
            relatedOppose:selected(row=>row.evidence_kind==='related_statement'&&row.stance==='opposes'),
            officialFactSupport:selected(row=>row.evidence_kind==='fact'&&row.source_quality==='official'&&row.stance==='supports'),
            officialFactOppose:selected(row=>row.evidence_kind==='fact'&&row.source_quality==='official'&&row.stance==='opposes'),
            candidateEvidenceItems:all,
            conflictingDirectionalEvidence:shadow.features.conflictingDirectionalEvidence?all:[],
            billAuthor:shadow.features.billAuthor&&authorship.provenance?[authorship.provenance]:[],
            authorshipAvailable:authorship.available&&authorship.provenance?[authorship.provenance]:[],
          };
          return {membershipId,shadow,byFeature,
            // Preserve the exact deduplicated inputs and decision, not only counts.
            directionalInputs:(evidence.get(membershipId)??[]).map(row=>({row,eligible:candidateDecision(rowDraft(row))}))};
        }),
      });
      await retainQuickEvidenceReceipt(client,receipt);
      for(const row of shadows) row.shadow.provenanceSha256=receipt.sha256;
    }
    let updated = 0;
    for (const row of shadows) {
      const result = await client.query(`
        UPDATE forecast_member_predictions
           SET context = COALESCE(context,'[]'::jsonb) || $3::jsonb
         WHERE revision_id=$1
           AND membership_id=$2
           AND NOT (COALESCE(context,'[]'::jsonb) @> $4::jsonb)`, [
        quick.revisionId,
        row.membershipId,
        JSON.stringify([row.shadow]),
        marker,
      ]);
      if ((result.rowCount ?? 0) === 0) await verifySealedShadowRetry(client,quick.revisionId,row.membershipId,row.shadow as unknown as Record<string,unknown>);
      updated += 1;
    }
    if (updated !== shadows.length) {
      throw new Error(`Quick Evidence shadow updated ${updated}/${shadows.length} member rows`);
    }
    await client.query('COMMIT');
    return {
      version: QUICK_EVIDENCE_SHADOW_VERSION,
      revisionId: quick.revisionId,
      capturedMembers: shadows.length,
      changedMembers: shadows.filter(row=>row.shadow.baseProbability!==null&&row.shadow.candidateProbability!==null&&Math.abs(row.shadow.candidateProbability-row.shadow.baseProbability)>1e-12).length,
      membersWithDirectionalEvidence: shadows.filter(row=>row.shadow.features.candidateEvidenceItems>0).length,
      membersWithPriorBillVotes: shadows.filter(row=>row.shadow.features.priorSameBillYes+row.shadow.features.priorSameBillNo+row.shadow.features.priorCompanionYes+row.shadow.features.priorCompanionNo>0).length,
      prospectiveEligible,servesTraffic:false,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Read-only Stage 2 paginated evidence accessor for Quick Evidence shadow
 * consumers across both `us-mn` and `us-tx` (Stage 3 held, zero serving weight).
 */
export async function loadQuickShadowUnifiedEvidencePage(
  input: {
    jurisdiction?: SupportedForecastEvidenceJurisdiction;
    membershipId: string;
    asOf: string;
    family?: Parameters<typeof queryForecastRuntimeUnifiedEvidencePage>[1]['family'];
    billIdentifier?: string | null;
    limit?: number;
    offset?: number;
  },
  db: Pick<PoolClient, 'query'> = pool,
) {
  return queryForecastRuntimeUnifiedEvidencePage(db, {
    ...input,
    jurisdiction: input.jurisdiction ?? 'us-mn',
  });
}

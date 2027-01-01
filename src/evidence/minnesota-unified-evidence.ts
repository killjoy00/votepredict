import { bundledMemberContext, bundledBillContext, loadMemberContext, loadBillContext, type ContextRow } from './stage2-followup';
import { isInFrozenProjection, loadStage2Receipts, replaceWaveReceipts, storedMemberReceipts, type Stage2ReceiptSource } from './stage2-receipts';
import { storedProjection } from './stored-projection';
import cfbPublicSnapshots from '../../data/evidence/mn-cfb-public-snapshots.json';
import reviewedRolls from '../../data/evidence/mn-roll-publication-20261229.json';
import journalAvailability from '../../data/evidence/mn-daily-journal-availability.json';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { readMinnesotaArchivedPublisherInput } from '@/forecasting/minnesota-archived-publisher-input';
import { readMinnesotaCandidateOriginalInput } from '@/forecasting/minnesota-candidate-original-input';
import { readMinnesotaCfbReportOriginalInput } from '@/forecasting/minnesota-cfb-report-original-input';
import { readMinnesotaMunicipalOriginalInput } from '@/forecasting/minnesota-municipal-original-input';
import type { MinnesotaInputObservation } from '@/forecasting/minnesota-input-preview';
import { reconciledHouseRolls } from '@/evidence/minnesota-house-reconciliation';
import { MN_SENATE_MEDIA_ARCHIVE_SOURCE_VERSION } from '@/evidence/minnesota-senate-media-archive';
import { PREVIEW_DATE, previewRoster, isIncoming, PREVIEW_ARCHIVE_SQL, archiveParams, reviewPreviewArchive, type ArchiveRow, type PolicyItem, type ProjectedMember } from '@/legislators/preseason-preview';
import correctedSenateRolls from '@/forecasting/data/minnesota-gambling-corrected-senate-rolls.json';
import gamblingCommitteeRolls from '@/forecasting/data/minnesota-hf2000-hf5274-committee-rolls.json';
import hf1938A35Roll from '@/forecasting/data/minnesota-hf1938-a35-floor-roll.json';
import sf1524HouseRolls from '@/forecasting/data/minnesota-sf1524-2003-house-rolls.json';
import senateSourceOnlyCommitteeRolls from '@/forecasting/data/minnesota-senate-source-only-committee-receipts.json';
import senateJournal20250203Coauthors from '@/forecasting/data/minnesota-senate-journal-20250203-coauthors.json';
import senateSportsBettingAuthorships from '@/forecasting/data/minnesota-senate-sports-betting-journal-authorships.json';
import senateAuthorshipBase from '@/forecasting/data/minnesota-senate-authorship-receipts.json';
import senateGamblingAuthorshipA from '@/forecasting/data/minnesota-senate-gambling-authorship-receipts.json';
import senateGamblingAuthorshipB from '@/forecasting/data/minnesota-senate-gambling-authorship-receipts-b.json';
import senateGamblingAuthorshipC from '@/forecasting/data/minnesota-senate-gambling-authorship-receipts-c.json';
import authorshipOriginals from '../../data/evidence/mn-authorship-input-originals-20261216.json';
import sf757HearingStatement from '../../data/evidence/mn-sf757-hearing-statement-original-20261216.json';
import verifiedSenateStatements from '../../data/evidence/senate-864-2026-verified-direct-positions-v1.json';
import hf3545BreederFund from '../../data/evidence/mn-hf3545-breeder-fund-passage-originals.json';
import hf778Referral from '../../data/evidence/mn-hf778-referral-20261217.json';
import sf4474Sweepstakes from '../../data/evidence/mn-senate-online-sweepstakes-passage-original.json';
import cfbSenateFilingsV41 from '../../data/cfb-senate-official-filings-2021-25-v41.json';
import cfbV46Availability from '../../data/cfb-2021-25-830-estimated-availability-v46.json';
import { resolveCampaignFinanceMember } from '@/evidence/campaign-finance-snapshot';
import cfb20252026Snapshot from '../../data/cfb-2025-2026-snapshot.json';
import senateMinuteGapRecovery from '../../data/collections/senate-minute-gap-recovery-20261016.json';
import mn2027IncomingSupplement from '../../data/evidence/mn-2027-incoming-and-recount-supplement-20261225.json';
import mnCuratedSourceReceipts from '../../data/evidence/mn-curated-source-receipts-20261225.json';
import mnScorecardsQuestionnaires from '../../data/evidence/mn-scorecards-and-questionnaires-20261225.json';
import gamblingCuratedV1 from '../../data/evidence/gambling-curated-v1.json';
import legislatorContextV1 from '../../data/evidence/legislator-context-v1.json';
import cfbIssueFinanceManifest from '../../data/evidence/cfb-issue-finance-source-observation-manifest-v1.json';
import cfbIssuePacAttestations from '../../data/evidence/cfb-issue-pac-attestation-candidates-v2.json';
import senatePressSources from '../../data/senate-press-sources.json';
import senateQuestionnaireSources from '../../data/senate-questionnaire-sources.json';
import senateScorecardSources from '../../data/senate-scorecard-sources.json';
import senateDflHistoricalOriginals from '../../data/senate-dfl-historical-originals.json';
import senateJournalPassageA from '../../data/evidence/mn-senate-journal-passage-batch-20261217.json';
import senateJournalPassageB from '../../data/evidence/mn-senate-journal-passage-batch-20261217-b.json';
import senateJournalPassageC from '../../data/evidence/mn-senate-journal-passage-batch-20261217-c.json';
import senateJournalPassageD from '../../data/evidence/mn-senate-journal-passage-batch-20261217-d.json';
import senateJournalAmendmentA from '../../data/evidence/mn-senate-journal-amendment-batch-20261217.json';
import senateJournalAmendmentB from '../../data/evidence/mn-senate-journal-amendment-batch-20261217-b.json';
import hf100HouseOriginals from '../../data/evidence/mn-hf100-house-journal-originals-20261216.json';
import hf778HouseOriginal from '../../data/evidence/mn-hf778-house-journal-original-20261217.json';
import sf2219HouseConflict from '../../data/evidence/mn-sf2219-house-scope-conflict-20261217.json';
import sf2219SenateJournal from '../../data/evidence/mn-sf2219-journal-input-20261217.json';
import incomingEvidencePilot from '../../docs/evaluation/source-proof/2027-incoming-evidence-pilot-20261126-part1.json';
import preseasonDistrictContext from '../../docs/evaluation/source-proof/2027-preseason-district-context-20261127.json';
import hf2540Research from '../../docs/evaluation/source-proof/2027-gambling-historical-licensing-and-fantasy-review-20261214.json';
import sf4760A12Research from '../../docs/evaluation/source-proof/2027-gambling-2026-amendment-and-incoming-screen-20261214.json';
import { getMnStage1Wave20261230Index } from './minnesota-stage1-wave-20261230';

export const UNIFIED_MN_EVIDENCE_CONTRACT_VERSION = 'mn-unified-stage2-v2' as const;

export const UNIFIED_MN_EVIDENCE_FAMILIES = [
  'floor_vote',
  'committee_vote',
  'authorship',
  'statement',
  'website',
  'campaign_finance',
  'questionnaire_scorecard',
  'testimony_role',
  'municipal',
  'context',
] as const;

export type UnifiedMinnesotaEvidenceFamily = (typeof UNIFIED_MN_EVIDENCE_FAMILIES)[number];

/**
 * Complete Stage 2 manifest documenting how all verified Minnesota input
 * modules, official CFB v41 + live 2025-26 CFB snapshot, 2027 incoming/recount
 * supplement, curated/context datasets, journal receipt batches, minute-gap
 * recovery, media archive, canonical DB tables, and `senate_evidence_v`
 * connect into the single unified reader shared by UI, API, and forecasting.
 */
export const MINNESOTA_STAGE2_WIRED_SOURCES = {
  canonicalDatabaseViews: [
    'evidence_items (us-mn, non-superseded, as-of filtered)',
    'member_votes + vote_events (us-mn, as-of filtered)',
    'senate_evidence_v (migration 0037: 14 source families including committee/raw votes, motions, authorships, testimony, press statements, elections, questionnaires, scorecards, district partisanship, leadership/committee roles)',
  ],
  directReceiptBridgeModules: [
    'stage2-followup',
    'minnesota-cfb-report-original-input',
    'cfb-senate-official-filings-2021-25-v41',
    'cfb-2025-2026-snapshot',
    'mn-cfb-public-snapshots',
    'mn-daily-journal-availability',
    'mn-2027-incoming-and-recount-supplement-20261225',
    'mn-house-committee-rollcalls-2025-2026-20261225',
    'mn-house-committee-votes-2025-2026-recovery-20261230',
    'mn-house-committee-votes-2021-2024-20261230',
    'mn-house-committee-rosters-and-leadership-2021-2028-20261230',
    'mn-cross-spectrum-scorecards-endorsements-2021-2026-20261230',
    'mn-scorecards-and-questionnaires-20261225',
    '2027-incoming-evidence-pilot-20261126-part1',
    '2027-preseason-district-context-20261127',
    'gambling-curated-v1',
    'legislator-context-v1',
    'senate-minute-gap-recovery-20261016',
    MN_SENATE_MEDIA_ARCHIVE_SOURCE_VERSION,
    'minnesota-candidate-original-input',
    'minnesota-municipal-original-input',
    'minnesota-archived-publisher-input',
    'minnesota-authorship-original-input',
    'minnesota-hearing-statement-original-input',
    'minnesota-verified-senate-statements-input',
    'minnesota-gambling-corrected-senate-input',
    'minnesota-hf2000-hf5274-committee-input',
    'minnesota-senate-authorship-receipts',
    'minnesota-hf3545-breeder-fund-input',
    'minnesota-hf778-referral-input',
    'minnesota-senate-passage-batch-input',
    'minnesota-house-passage-original-input',
    'minnesota-sf2219-journal-input',
    'minnesota-hf1938-a35-floor-input',
    'minnesota-sf1524-legacy-amendments-input',
    'minnesota-senate-source-only-committee-input',
    'minnesota-hf2540-passage-input',
    'minnesota-sf4760-a12-input',
    'minnesota-sf757-committee-roll-input',
    'minnesota-house-original-input',
  ],
  canonicalDbEnrichmentModules: [
    'minnesota-final-passage-original-input',
    'minnesota-house-passage-original-input',
    'minnesota-sf2219-journal-input',
    'minnesota-senate-committee-parent-input',
    'minnesota-senate-original-input',
    'minnesota-pinned-ie-input',
    'minnesota-certified-retained-input',
    'minnesota-historical-statement-input',
    'minnesota-named-house-floor-input',
  ],
  catalogReferenceSources: {
    senateQuestionnaireSourceCount: senateQuestionnaireSources.sources.length,
    senateScorecardSourceCount: senateScorecardSources.sources.length,
    senateDflHistoricalOriginalCount: senateDflHistoricalOriginals.length,
    cfb20252026CandidateCount: cfb20252026Snapshot.candidates.length,
    cfb20252026GeneratedAt: cfb20252026Snapshot.generatedAt,
  },
} as const;

export interface UnifiedMinnesotaEvidenceRecord {
  policyReview?: {
    reviewSha: string; observedAt: string; reviewedOn: string; locator: string;
    nonDirectional: boolean; reviewStatus: string;
    filingProof?: PolicyItem['filingProof'];
    servingEligible: false; canonicalWriteAllowed: false; modelWeight: 0;
  };
  key: string;
  family: UnifiedMinnesotaEvidenceFamily;
  origin: 'canonical_db' | 'verified_receipt';
  lrlId: string | null;
  billIdentifier: string | null;
  /** Every bill one roll call decided, when it decided more than one. */
  billIdentifiers?: string[];
  sessionSlug: string | null;
  label: string;
  excerpt: string | null;
  choice: 'yea' | 'nay' | 'other' | null;
  stance: string | null;
  sourceUrl: string;
  sourceSha256: string | null;
  usableAfter: string | null;
  gamblingRelated: boolean;
}

export interface UnifiedMinnesotaEvidenceSummary {
  /** Where the Stage 2 receipts in this result came from. */
  stage2Receipts?: Stage2ReceiptSource;
  contractVersion: typeof UNIFIED_MN_EVIDENCE_CONTRACT_VERSION;
  total: number;
  canonicalDbCount: number;
  verifiedReceiptCount: number;
  truncated?: boolean;
  canonicalTotalCount?: number;
  canonicalFetchedCount?: number;
  maxReturnedCanonicalRows?: number;
  countsByFamily: Record<UnifiedMinnesotaEvidenceFamily, number>;
  latestUsableAfter: string | null;
  coverageDigestSha256: string;
  recentRecords: UnifiedMinnesotaEvidenceRecord[];
}

export interface UnifiedForecastEvidenceItem {
  key: string;
  family: UnifiedMinnesotaEvidenceFamily;
  origin: 'canonical_db' | 'verified_receipt';
  billIdentifier: string | null;
  choice: 'yea' | 'nay' | 'other' | null;
  stance: string | null;
  usableAfter: string | null;
  gamblingRelated: boolean;
  sourceSha256: string | null;
}

/** Every eligible record on the forecast's own bill. Context only: no model reads it. */
export interface ForecastBillEvidence {
  billContext: ContextRow[];
  billIdentifier: string;
  sessionSlug: string;
  servesProbabilityWeights: false;
  records: UnifiedForecastEvidenceItem[];
}

export interface UnifiedEvidenceCoverageDigest {
  forecastBill?: ForecastBillEvidence;
  contractVersion: typeof UNIFIED_MN_EVIDENCE_CONTRACT_VERSION;
  total: number;
  canonicalDbCount: number;
  verifiedReceiptCount: number;
  countsByFamily: Record<UnifiedMinnesotaEvidenceFamily, number>;
  latestUsableAfter: string | null;
  coverageDigestSha256: string;
  topRecordKeys: string[];
  stage2Receipts?: Stage2ReceiptSource;
  items: UnifiedForecastEvidenceItem[];
}

type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

const GAMBLING_TEXT = /(?:gambl|sports\s+bett|casino|pull-?tab|horse\s+rac|breeder|lottery|sweepstakes|prediction\s+market|fantasy\s+sport|charitable\s+gaming|wagering|tribal\s+gaming)/i;
const FINANCE_KIND = /(?:campaign_finance|finance|contribution|expenditure|lobby)/i;
const WEBSITE_KIND = /(?:campaign_site|candidate_website|website)/i;
const QUESTIONNAIRE_KIND = /(?:questionnaire|scorecard|endorsement|rating)/i;
const TESTIMONY_ROLE_KIND = /(?:testimony|hearing|committee_role|leadership_role)/i;

// Verified district -> LRL mapping for the 13 frozen Senate 2026 direct statements
const VERIFIED_SENATE_STATEMENT_LRL_BY_DISTRICT = new Map<number, string>([
  [1, '15485'], [2, '15395'], [5, '15493'], [11, '15445'], [13, '15401'], [15, '15326'],
  [20, '15286'], [21, '15388'], [24, '10778'], [26, '15335'], [31, '15455'], [32, '15581'], [54, '15386'],
]);

// Official SF757 2025-02-13 Senate State & Local Government 6–6 committee roll
const SF757_COMMITTEE_ROLL = {
  bill: 'SF757',
  session: '2025-2026',
  day: '2025-02-13',
  pdfUrl: 'https://www.lrl.mn.gov/archive/minutes/senate/2025/finstlocalgov/20250213/finstlocalgov_20250213_Minutes.pdf',
  pdfSha256: 'f358a8d0bd6b536fc9e649a2fd2745d98bae53bf89dc1a8a0ce486bc7c02e0a1',
  question: 'Recommend passage of SF757 as amended and re-refer it to Judiciary and Public Safety',
  tally: 'Failed 6–6',
  yea: ['15520', '15582', '15489', '15245', '15478', '15555'],
  nay: ['15473', '15455', '15286', '15480', '15559', '15487'],
} as const;

const HF2540_ROLL = hf2540Research.rolls.find((r) => r.bill === 'HF2540' && r.date === '2016-04-11');
const SF4760_A12_ROLL = sf4760A12Research.rolls.find((r) => r.amendment === 'S4760A12');
const SF4474_RECORD = sf4474Sweepstakes.records[0];

export function extractLrlId(externalKey: string | null | undefined): string | null {
  if (!externalKey) return null;
  const match = /^lrl:([1-9][0-9]*)$/.exec(externalKey.trim());
  return match ? match[1] : null;
}

function emptyCounts(): Record<UnifiedMinnesotaEvidenceFamily, number> {
  return {
    floor_vote: 0,
    committee_vote: 0,
    authorship: 0,
    statement: 0,
    website: 0,
    campaign_finance: 0,
    questionnaire_scorecard: 0,
    testimony_role: 0,
    municipal: 0,
    context: 0,
  };
}

const STRICT_ISO_INSTANT_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|([+-])(\d{2}):?(\d{2})))?$/;

function parseInstant(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

export function parseCutoffInstant(asOf: string | null | undefined): { valid: boolean; ms: number | null } {
  if (asOf === undefined || asOf === null || asOf.trim() === '') {
    return { valid: true, ms: null };
  }
  const trimmed = asOf.trim();
  const match = STRICT_ISO_INSTANT_RE.exec(trimmed);
  if (!match) {
    return { valid: false, ms: null };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, ms: null };
  }
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return { valid: false, ms: null };
  }
  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) {
      return { valid: false, ms: null };
    }
  }
  if (match[8] !== undefined) {
    const tzH = Number(match[8]);
    const tzM = Number(match[9]);
    if (tzH > 14 || tzM > 59 || (tzH === 14 && tzM > 0)) {
      return { valid: false, ms: null };
    }
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) {
    return { valid: false, ms: null };
  }
  return { valid: true, ms };
}

function toIsoDateFloor(day: string): string {
  return `${day.slice(0, 10)}T23:59:59.999Z`;
}

function isAvailableAsOf(usableAfter: string | null, asOfMs: number | null): boolean {
  if (asOfMs === null) return true;
  const at = parseInstant(usableAfter);
  return at !== null && at < asOfMs;
}

const CFB_V46_BY_FILING_ID = new Map(
  cfbV46Availability.records.map((rec) => [rec.id, rec]),
);

const MN_CURATED_RECEIPT_BY_URL = new Map<string, { sha256: string; capturedAtUtc: string }>(
  Object.entries(mnCuratedSourceReceipts.receiptsByUrl).map(([url, rec]) => [
    url,
    { sha256: rec.sha256, capturedAtUtc: rec.capturedAtUtc },
  ]),
);

function isVerifiedLrlCaptureMatch(
  url: string,
  finalUrl: string | undefined,
  title: string | null | undefined,
  expectedLrlId: string,
  expectedName: string,
): boolean {
  for (const candidate of [url, finalUrl].filter((u): u is string => Boolean(u))) {
    const m = /[?&]ID=([0-9]+)\b/i.exec(candidate);
    if (!m || m[1] !== expectedLrlId) return false;
  }
  if (!title) return false;
  const head = title.split(' - ')[0] ?? '';
  const tokenize = (s: string) =>
    s
      .replace(/&[a-z#0-9]+;/gi, ' ')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2);
  const expectedTokens = tokenize(expectedName);
  const titleTokens = new Set(tokenize(head));
  if (expectedTokens.length === 0) return false;
  const surname = expectedTokens[expectedTokens.length - 1];
  const overlap = expectedTokens.filter((t) => titleTokens.has(t)).length;
  return titleTokens.has(surname) && overlap >= Math.min(2, expectedTokens.length);
}

function normalizeChoice(value: string | null | undefined): 'yea' | 'nay' | 'other' | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (v === 'yea' || v === 'yes' || v === 'aye') return 'yea';
  if (v === 'nay' || v === 'no') return 'nay';
  return 'other';
}

function mapObservationFamily(obs: MinnesotaInputObservation): UnifiedMinnesotaEvidenceFamily {
  if (obs.key.includes('questionnaire')) return 'questionnaire_scorecard';
  switch (obs.family) {
    case 'final_passage':
      return 'floor_vote';
    case 'committee_original':
    case 'other_legislative_vote':
      return 'committee_vote';
    case 'bill_authorship':
      return 'authorship';
    case 'attributed_statement':
      return 'statement';
    case 'candidate_website_text':
      return 'website';
    case 'finance':
      return 'campaign_finance';
    case 'municipal_decision':
    case 'municipal_permit_context':
      return 'municipal';
    default:
      return 'context';
  }
}

function fromInputObservation(obs: MinnesotaInputObservation): UnifiedMinnesotaEvidenceRecord | null {
  if (obs.hold) return null;
  const label = obs.question?.trim()
    || obs.scope?.trim()
    || (obs.financeReport
      ? `CFB ${obs.financeReport.versionKey} (${obs.financeReport.periodStart} to ${obs.financeReport.periodEnd})`
      : obs.key);
  return {
    key: `receipt:${obs.family}:${obs.key}`,
    family: mapObservationFamily(obs),
    origin: 'verified_receipt',
    lrlId: obs.lrlId,
    billIdentifier: obs.proposalKey,
    sessionSlug: null,
    label,
    excerpt: obs.excerpt,
    choice: obs.choice,
    stance: null,
    sourceUrl: obs.source.url,
    sourceSha256: obs.source.sha256,
    usableAfter: obs.usableAfter,
    gamblingRelated: GAMBLING_TEXT.test(`${label} ${obs.excerpt ?? ''} ${obs.scope ?? ''}`),
  };
}

const AUTHORSHIP_RECEIPT_SETS = [
  ...senateAuthorshipBase,
  ...senateGamblingAuthorshipA,
  ...senateGamblingAuthorshipB,
  ...senateGamblingAuthorshipC,
];

const PREVIEW_MEMBER_BY_LRL = new Map<string, ProjectedMember & { chamber: string }>(
  previewRoster().map((m) => [m.lrlId, { ...m, chamber: m.seat.startsWith('senate:') ? 'senate' : 'house' }]),
);

/** Projected seat evidence stays separate from service and canonical history. */
export function projectedMinnesotaReceipts(projectedKey: string, asOf?: string) {
  const cutoff = parseCutoffInstant(asOf);
  // PREVIEW_DATE is date-only in Minnesota (CST). Do not infer an intraday observation.
  const observedBy = Date.parse(PREVIEW_DATE + 'T00:00:00-06:00') + 86_400_000;
  if (!cutoff.valid || !Number.isFinite(observedBy) ||
      (cutoff.ms !== null && cutoff.ms <= observedBy) || !/^lrl:[1-9]\d*$/.test(projectedKey)) return null;
  const lrlId = projectedKey.slice(4);
  const member = PREVIEW_MEMBER_BY_LRL.get(lrlId);
  if (!member) return null;
  const rows = readVerifiedMinnesotaReceiptBridge(lrlId, { asOf, memberName: member.name });
  return { lrlId, name: member.name, summary: summarizeUnifiedMinnesotaEvidence(rows, rows.length) };
}

// Read-only context from the profile's validated archive. Do not create terms,
// canonical statements, stances, or forecast features from projected reviews.
export function projectedPolicyContext(
  lrlId: string, policies: readonly PolicyItem[], cutoff: number | null,
): UnifiedMinnesotaEvidenceRecord[] {
  const result: UnifiedMinnesotaEvidenceRecord[] = [];
  for (const p of policies) {
    // Review dates are Chicago calendar days. The first possible instant
    // after the full day in these November/December batches is 06:00 UTC.
    const reviewed = Date.parse(p.reviewedOn.slice(0,10) + 'T06:00:00Z') + 86400000;
    const clock = Math.max(reviewed, Date.parse(p.observedAt),
      p.filingProof ? Date.parse(p.filingProof.checkedAt) : 0);
    if (!Number.isFinite(clock) || (cutoff !== null && !(clock < cutoff))) continue;
    const nonDirectional = p.nonDirectional || p.direction === 'undecided';
    const topic = p.topic.replaceAll('_', ' ');
    const direction = nonDirectional ? 'No clear position' : p.direction.replaceAll('_', ' ');
    const excerpt = [direction, p.paraphrase, p.exactQuote, p.clarification, p.locator].filter(Boolean).join(' · ');
    result.push({
      key: 'mn:projected-policy:' + lrlId + ':' + p.key,
      family: p.sourceKind === 'published_candidate_questionnaire' ? 'questionnaire_scorecard'
        : p.sourceKind === 'candidate_campaign_page' ? 'website' : 'statement',
      origin: 'verified_receipt', lrlId, billIdentifier: null, sessionSlug: '2027-2028',
      label: 'Reviewed ' + p.sourceKind.replaceAll('_',' ') + ' · ' + topic,
      excerpt, choice: null, stance: null, sourceUrl: p.source, sourceSha256: p.bodySha,
      usableAfter: new Date(clock).toISOString(), gamblingRelated: GAMBLING_TEXT.test(topic + ' ' + excerpt),
      policyReview: {
        reviewSha: p.reviewSha, observedAt: p.observedAt, reviewedOn: p.reviewedOn,
        locator: p.locator, nonDirectional, reviewStatus: p.reviewStatus,
        ...(p.filingProof ? { filingProof: p.filingProof } : {}),
        servingEligible: false, canonicalWriteAllowed: false, modelWeight: 0,
      },
    });
  }
  return result;
}

export async function loadProjectedMinnesotaReceipts(db: Queryable, key: string, asOf?: string) {
  const preview = projectedMinnesotaReceipts(key, asOf);
  if (!preview) return null;
  const cutoff = parseCutoffInstant(asOf).ms;
  // The frozen projection predates the Stage 2 receipts, which are stored separately.
  const bundled = preview.summary.recentRecords;
  const projected = await storedProjection(db,'us-mn',key,cutoff,bundled.filter(r => isInFrozenProjection(r.key)));
  const { records, origin } = await storedMemberReceipts(db, 'us-mn', key, cutoff,
    [...projected, ...bundled.filter(r => !isInFrozenProjection(r.key))]);
  const recentRecords = deduplicateAndSortRecords(records);
  const stage2Receipts = origin;
  const member = PREVIEW_MEMBER_BY_LRL.get(preview.lrlId)!;
  if (!isIncoming(member)) {
    return { ...preview, summary: { ...summarizeUnifiedMinnesotaEvidence(recentRecords, recentRecords.length), stage2Receipts } };
  }
  let context: UnifiedMinnesotaEvidenceRecord[] = [];
  let archiveUnavailable = false;
  try {
    const rows = await db.query<ArchiveRow>(PREVIEW_ARCHIVE_SQL, archiveParams(member.lrlId));
    const checked = reviewPreviewArchive(member, rows.rows);
    context = projectedPolicyContext(member.lrlId, checked.policies, cutoff);
  } catch {
    // The separately verified core projection remains valid without the archive.
    archiveUnavailable = true;
  }
  const combined = [...recentRecords, ...context];
  return { ...preview, archiveUnavailable,
    summary: { ...summarizeUnifiedMinnesotaEvidence(combined, combined.length), stage2Receipts } };
}

function normalizeMnPersonName(value: string | null | undefined): string {
  if (!value) return '';
  const cleaned = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, ' ')
    .replace(/[^a-z\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = cleaned.split(' ').filter((p) => p.length > 1);
  if (parts.length >= 2) return `${parts[0]} ${parts[parts.length - 1]}`;
  return cleaned;
}

function extractSurname(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, ' ')
    .replace(/[^a-z\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = cleaned.split(' ').filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 1] : null;
}

const UNIQUE_SENATE_SURNAME_COUNTS = (() => {
  const counts = new Map<string, number>();
  for (const m of previewRoster()) {
    if (!m.seat.startsWith('senate:')) continue;
    const sur = extractSurname(m.name);
    if (sur) counts.set(sur, (counts.get(sur) ?? 0) + 1);
  }
  return counts;
})();

const CFB_V41_BY_NORM_NAME = (() => {
  const map = new Map<string, (typeof cfbSenateFilingsV41.senators)[number][]>();
  for (const senator of cfbSenateFilingsV41.senators) {
    const key = normalizeMnPersonName(senator.name);
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(senator);
    map.set(key, list);
  }
  return map;
})();

const CFB_2025_2026_BY_REG_NUMBER = new Map(
  cfb20252026Snapshot.candidates.map((cand) => [String(cand.registrationNumber), cand]),
);

const CFB_2025_2026_BY_NORM_CHAMBER = (() => {
  const map = new Map<string, (typeof cfb20252026Snapshot.candidates)[number][]>();
  for (const cand of cfb20252026Snapshot.candidates) {
    const norm = normalizeMnPersonName(cand.candidateName);
    if (!norm) continue;
    const key = `${cand.chamber}:${norm}`;
    const list = map.get(key) ?? [];
    list.push(cand);
    map.set(key, list);
  }
  return map;
})();

const INCOMING_PILOT_BY_LRL = new Map(
  incomingEvidencePilot.results.map((r) => [r.lrlId, r]),
);

const INCOMING_SUPPLEMENT_BY_LRL = new Map(
  mn2027IncomingSupplement.incomingMemberSupplements.map((r) => [r.lrlId, r]),
);

const DISTRICT_CONTEXT_BY_LRL = new Map(
  preseasonDistrictContext.rows.map((r) => [r.lrlId, r]),
);

const CERTIFIED_RECOUNT_BY_LRL = new Map(
  mn2027IncomingSupplement.certifiedRecountTallies.map((r) => [r.lrlId, r]),
);

type VerifiedHouseCommitteeBallotRef = {
  printedChoice: string;
  rollKey: string;
  session: string;
  committeeName: string;
  meetingOn: string | null;
  postedOn: string | null;
  billIdentifiers: string[];
  amendment: string | null;
  motion: string;
  outcome: string | null;
  printedAyes: number | null;
  printedNays: number | null;
  countedAyes: number;
  countedNays: number;
  tallyVerified: boolean;
  choice: 'yea' | 'nay' | 'other';
  sourceUrl: string;
  sourceSha256: string;
};

const HOUSE_COMMITTEE_ROLLCALLS_BY_LRL = (() => {
  const map = new Map<string, VerifiedHouseCommitteeBallotRef[]>();
  const seenRollKeys = new Set<string>();
  for (const roll of reconciledHouseRolls) {
    const isVerified = Boolean(
      roll.tallyVerified || (roll as { ballotExtractionVerified?: boolean }).ballotExtractionVerified,
    );
    if (!isVerified || roll.quarantined || seenRollKeys.has(roll.rollKey)) continue;
    seenRollKeys.add(roll.rollKey);
    const countedAyes = roll.countedTally?.ayes ?? roll.ballots.filter((x) => x.choice === 'yea').length;
    const countedNays = roll.countedTally?.nays ?? roll.ballots.filter((x) => x.choice === 'nay').length;
    const printedAyes = roll.printedTally?.ayes ?? null;
    const printedNays = roll.printedTally?.nays ?? null;
    const tallyVerified = Boolean(
      roll.tallyVerified && printedAyes !== null && printedNays !== null && printedAyes === countedAyes && printedNays === countedNays,
    );
    for (const b of roll.ballots) {
      const lid = String(b.lrlId);
      const choice: 'yea' | 'nay' | 'other' =
        b.choice === 'yea' ? 'yea' : b.choice === 'nay' ? 'nay' : 'other';
      const list = map.get(lid) ?? [];
      list.push({
        printedChoice: b.choice,
        rollKey: roll.rollKey,
        session: roll.session,
        committeeName: roll.committeeName,
        meetingOn: roll.meetingOn ?? null,
        postedOn: roll.postedOn ?? null,
        billIdentifiers: roll.billIdentifiers ?? [],
        amendment: roll.amendment ?? null,
        motion: roll.motion,
        outcome: roll.outcome ?? null,
        printedAyes,
        printedNays,
        countedAyes,
        countedNays,
        tallyVerified,
        choice,
        sourceUrl: `${roll.sourceUrl}#page=${roll.pdfPage}`,
        sourceSha256: roll.sourceSha256,
      });
      map.set(lid, list);
    }
  }
  return map;
})();

const SCORECARDS_BY_LRL = (() => {
  const map = new Map<string, (typeof mnScorecardsQuestionnaires.scorecards)[number][]>();
  for (const sc of mnScorecardsQuestionnaires.scorecards) {
    const lid = String(sc.lrlId);
    const list = map.get(lid) ?? [];
    list.push(sc);
    map.set(lid, list);
  }
  return map;
})();

const QUESTIONNAIRES_BY_LRL = (() => {
  const map = new Map<string, (typeof mnScorecardsQuestionnaires.questionnaires)[number][]>();
  for (const q of mnScorecardsQuestionnaires.questionnaires) {
    const lid = String(q.lrlId);
    const list = map.get(lid) ?? [];
    list.push(q);
    map.set(lid, list);
  }
  return map;
})();

const GAMBLING_CURATED_BY_NORM_NAME = (() => {
  const map = new Map<string, (typeof gamblingCuratedV1.records)[number][]>();
  for (const rec of gamblingCuratedV1.records) {
    const target = rec.target as { memberName?: string; memberNames?: string[] };
    const names = [
      ...(target.memberName ? [target.memberName] : []),
      ...(Array.isArray(target.memberNames) ? target.memberNames : []),
    ];
    for (const rawName of names) {
      const norm = normalizeMnPersonName(rawName);
      if (!norm) continue;
      const list = map.get(norm) ?? [];
      if (!list.includes(rec)) list.push(rec);
      map.set(norm, list);
    }
  }
  return map;
})();

const LEGISLATOR_CONTEXT_BY_LRL = (() => {
  const map = new Map<string, (typeof legislatorContextV1.records)[number][]>();
  for (const rec of legislatorContextV1.records) {
    const lid = extractLrlId(rec.target.legislatorExternalKey);
    if (!lid) continue;
    const list = map.get(lid) ?? [];
    list.push(rec);
    map.set(lid, list);
  }
  return map;
})();

export interface VerifiedMinnesotaCorpusJournalProof {
  key: string;
  billIdentifier: string;
  session: string;
  chamber: 'house' | 'senate';
  day: string;
  kind: 'final_passage' | 'amendment' | 'motion' | 'scope_conflict';
  question: string;
  tally: string;
  sourceUrl: string;
  sourceSha256: string;
  printedPages: number[];
  pdfPages: number[];
}

const ALL_CORPUS_JOURNAL_PROOFS: readonly VerifiedMinnesotaCorpusJournalProof[] = (() => {
  const out: VerifiedMinnesotaCorpusJournalProof[] = [];
  const senateBatches = [
    { batch: senateJournalPassageA, isAmendment: false },
    { batch: senateJournalPassageB, isAmendment: false },
    { batch: senateJournalPassageC, isAmendment: false },
    { batch: senateJournalPassageD, isAmendment: false },
    { batch: senateJournalAmendmentA, isAmendment: true },
    { batch: senateJournalAmendmentB, isAmendment: true },
  ];
  for (const { batch, isAmendment } of senateBatches) {
    for (const r of batch.records) {
      out.push({
        key: `corpus:senate-journal:${r.eventId}`,
        billIdentifier: r.billIdentifier,
        session: r.session,
        chamber: 'senate',
        day: r.day,
        kind: isAmendment ? 'amendment' : 'final_passage',
        question: r.question,
        tally: `${r.yeaCount}–${r.nayCount}`,
        sourceUrl: r.source.url,
        sourceSha256: r.source.sha256,
        printedPages: [...r.printedPages],
        pdfPages: [...r.pdfPages],
      });
    }
  }
  for (const original of [hf100HouseOriginals, hf778HouseOriginal, sf2219HouseConflict]) {
    for (const ev of original.events) {
      const hasConflict = 'scopeConflict' in ev;
      out.push({
        key: `corpus:house-journal:${original.session}:${original.billIdentifier}:${ev.day}:${ev.kind}`,
        billIdentifier: original.billIdentifier,
        session: original.session,
        chamber: 'house',
        day: ev.day,
        kind: hasConflict ? 'scope_conflict' : 'final_passage',
        question: ev.question,
        tally: `${ev.yeaCount}–${ev.nayCount}`,
        sourceUrl: ev.url,
        sourceSha256: ev.sha256,
        printedPages: [...ev.printedPages],
        pdfPages: [...ev.pdfPages],
      });
    }
  }
  for (const ev of sf2219SenateJournal.events) {
    out.push({
      key: `corpus:sf2219-senate:${ev.eventId}`,
      billIdentifier: sf2219SenateJournal.billIdentifier,
      session: sf2219SenateJournal.session,
      chamber: 'senate',
      day: sf2219SenateJournal.occurredOn,
      kind: ev.voteKind === 'passage' ? 'final_passage' : 'motion',
      question: ev.question,
      tally: `${ev.yea}–${ev.nay}`,
      sourceUrl: sf2219SenateJournal.source.sourceUrl,
      sourceSha256: sf2219SenateJournal.source.sha256,
      printedPages: [...ev.printedPages],
      pdfPages: [...ev.pdfPages],
    });
  }
  return out;
})();

const PROXY_CAST_RECORDS_BY_LRL = (() => {
  const map = new Map<string, Array<{
    eventId: string;
    billIdentifier: string;
    session: string;
    day: string;
    question: string;
    carrier: string;
    sourceUrl: string;
    sourceSha256: string;
    printedPages: number[];
  }>>();
  for (const r of senateJournalPassageC.records) {
    const proxies = (r as { proxyCastByLrl?: Record<string, string> }).proxyCastByLrl;
    if (!proxies) continue;
    for (const [lrl, carrier] of Object.entries(proxies)) {
      const list = map.get(lrl) ?? [];
      list.push({
        eventId: r.eventId,
        billIdentifier: r.billIdentifier,
        session: r.session,
        day: r.day,
        question: r.question,
        carrier,
        sourceUrl: r.source.url,
        sourceSha256: r.source.sha256,
        printedPages: [...r.printedPages],
      });
      map.set(lrl, list);
    }
  }
  return map;
})();

/**
 * Pure, deterministic Stage 2 bridge unifying all verified Minnesota evidence
 * receipts (votes, committee rolls, authorships, hearings, statements,
 * websites, questionnaires, campaign finance, municipal actions) behind a
 * single as-of-safe member reader.
 */
export function readVerifiedMinnesotaReceiptBridge(
  lrlId: string,
  options: { asOf?: string; memberName?: string | null } = {},
): UnifiedMinnesotaEvidenceRecord[] {
  if (!/^[1-9][0-9]*$/.test(lrlId)) return [];
  const cutoff = parseCutoffInstant(options.asOf);
  if (!cutoff.valid) return [];
  const asOfMs = cutoff.ms;
  const out: UnifiedMinnesotaEvidenceRecord[] = [];

  const pushIfAvailable = (record: UnifiedMinnesotaEvidenceRecord) => {
    if (isAvailableAsOf(record.usableAfter, asOfMs)) {
      out.push(record);
    }
  };

  const safePush = (observations: readonly MinnesotaInputObservation[]) => {
    for (const obs of observations) {
      const record = fromInputObservation(obs);
      if (record) pushIfAvailable(record);
    }
  };

  // 1. CFB finance reports, candidate websites/questionnaires, municipal records, archived publisher direct quotes
  safePush(readMinnesotaCfbReportOriginalInput(lrlId));
  safePush(readMinnesotaCandidateOriginalInput(lrlId));
  safePush(readMinnesotaMunicipalOriginalInput(lrlId));
  safePush(readMinnesotaArchivedPublisherInput(lrlId));

  // 2. Verified corrected Senate gambling floor rolls
  for (const roll of correctedSenateRolls) {
    const isYea = roll.yea.includes(lrlId);
    const isNay = roll.nay.includes(lrlId);
    if (!isYea && !isNay) continue;
    pushIfAvailable({
      key: `receipt:senate-gambling-roll:${roll.eventKey}:${lrlId}`,
      family: 'floor_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: roll.targetBill,
      sessionSlug: roll.sessionSlug,
      label: `${roll.targetBill} (${roll.date}): ${roll.question}`,
      excerpt: `${roll.disposition} · ${roll.yeas}–${roll.nays}`,
      choice: isYea ? 'yea' : 'nay',
      stance: null,
      sourceUrl: roll.source.sourceUrl,
      sourceSha256: roll.source.sha256,
      usableAfter: toIsoDateFloor(roll.date),
      gamblingRelated: true,
    });
  }

  // 3. Verified SF4474 online sweepstakes Senate passage (2026-04-30, 62–3)
  if (SF4474_RECORD) {
    const entry = SF4474_RECORD.historicalIdentityChoices.find((c) => c.lrlId === lrlId);
    if (entry) {
      pushIfAvailable({
        key: `receipt:sf4474-sweepstakes:${SF4474_RECORD.eventId}:${lrlId}`,
        family: 'floor_vote',
        origin: 'verified_receipt',
        lrlId,
        billIdentifier: SF4474_RECORD.billIdentifier,
        sessionSlug: SF4474_RECORD.session,
        label: `${SF4474_RECORD.billIdentifier} (${SF4474_RECORD.day}): Online sweepstakes passage`,
        excerpt: `${SF4474_RECORD.outcome} · ${SF4474_RECORD.yeaCount}–${SF4474_RECORD.nayCount}`,
        choice: normalizeChoice(entry.choice),
        stance: null,
        sourceUrl: SF4474_RECORD.source.url,
        sourceSha256: SF4474_RECORD.source.sha256,
        usableAfter: toIsoDateFloor(SF4474_RECORD.day),
        gamblingRelated: true,
      });
    }
  }

  // 4. Verified HF3545 horse-racing breeders fund passage (House 101–30, Senate 67–0)
  const hf3545House = hf3545BreederFund.house.named.find((n) => n.lrlId === lrlId);
  if (hf3545House) {
    pushIfAvailable({
      key: `receipt:hf3545-house:${hf3545BreederFund.house.eventKey}:${lrlId}`,
      family: 'floor_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: 'HF3545',
      sessionSlug: '2021-2022',
      label: 'HF3545 (2022-03-31): House final passage — racehorse breeders fund',
      excerpt: 'Passed 101–30',
      choice: normalizeChoice(hf3545House.choice),
      stance: null,
      sourceUrl: hf3545BreederFund.house.source.url,
      sourceSha256: hf3545BreederFund.house.source.sha256,
      usableAfter: toIsoDateFloor('2022-03-31'),
      gamblingRelated: true,
    });
  }
  const hf3545Senate = hf3545BreederFund.senate.named.find((n) => n.lrlId === lrlId);
  if (hf3545Senate) {
    pushIfAvailable({
      key: `receipt:hf3545-senate:${hf3545BreederFund.senate.eventKey}:${lrlId}`,
      family: 'floor_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: 'HF3545',
      sessionSlug: '2021-2022',
      label: 'HF3545 (2022-05-03): Senate final passage — racehorse breeders fund',
      excerpt: `${hf3545BreederFund.senate.outcome} · ${hf3545BreederFund.senate.yeaCount}–${hf3545BreederFund.senate.nayCount}`,
      choice: 'yea',
      stance: null,
      sourceUrl: hf3545BreederFund.senate.source.url,
      sourceSha256: hf3545BreederFund.senate.source.sha256,
      usableAfter: toIsoDateFloor('2022-05-03'),
      gamblingRelated: true,
    });
  }

  // 5. Verified HF2540 fantasy sports House passage (2016-04-11, 100–28)
  if (HF2540_ROLL) {
    const entry = HF2540_ROLL.namedChoices.find((c) => c.lrlId === lrlId);
    if (entry) {
      pushIfAvailable({
        key: `receipt:hf2540-fantasy:${HF2540_ROLL.date}:${lrlId}`,
        family: 'floor_vote',
        origin: 'verified_receipt',
        lrlId,
        billIdentifier: 'HF2540',
        sessionSlug: '2015-2016',
        label: `HF2540 (${HF2540_ROLL.date}): House final passage — fantasy sports authorization`,
        excerpt: `${HF2540_ROLL.question} · 100–28`,
        choice: normalizeChoice(entry.choice),
        stance: null,
        sourceUrl: HF2540_ROLL.journalUrl ?? HF2540_ROLL.sourceUrl,
        sourceSha256: '611edc888b85945b7f65319aa2c9f3c6717d3e9745bba4956cb314170d5dbe90',
        usableAfter: toIsoDateFloor(HF2540_ROLL.date),
        gamblingRelated: true,
      });
    }
  }

  // 6. Verified SF4760 S4760A12 prediction-market House floor amendment (2026-04-30, 72–59)
  if (SF4760_A12_ROLL) {
    const entry = SF4760_A12_ROLL.namedChoices.find((c) => c.lrlId === lrlId);
    if (entry) {
      pushIfAvailable({
        key: `receipt:sf4760-a12:${SF4760_A12_ROLL.date}:${lrlId}`,
        family: 'floor_vote',
        origin: 'verified_receipt',
        lrlId,
        billIdentifier: 'SF4760',
        sessionSlug: '2025-2026',
        label: `SF4760 S4760A12 (${SF4760_A12_ROLL.date}): Prediction-market restriction amendment`,
        excerpt: `${SF4760_A12_ROLL.outcome} · 72–59`,
        choice: normalizeChoice(entry.choice),
        stance: null,
        sourceUrl: SF4760_A12_ROLL.journalUrl ?? SF4760_A12_ROLL.sourceUrl,
        sourceSha256: 'e3ccca792a6b2902b92853aeb6822be5f718be994218767f5e4fce5083ece9bc',
        usableAfter: toIsoDateFloor(SF4760_A12_ROLL.date),
        gamblingRelated: true,
      });
    }
  }

  // 7. Verified HF1938 H1938A35 electronic pull-tab House floor amendment (2023-04-27, 64–64)
  const hf1938Entry = hf1938A35Roll.named.find((n) => n.lrlId === lrlId);
  if (hf1938Entry) {
    pushIfAvailable({
      key: `receipt:hf1938-a35:2023-04-27:${lrlId}`,
      family: 'floor_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: 'HF1938',
      sessionSlug: '2023-2024',
      label: 'HF1938 H1938A35 (2023-04-27): Retain prior electronic pull-tab rules',
      excerpt: 'Failed on 64–64 tie',
      choice: normalizeChoice(hf1938Entry.choice),
      stance: null,
      sourceUrl: 'https://www.house.mn.gov/cco/journals/2023-24/J0427058.htm',
      sourceSha256: hf1938A35Roll.canonicalSourceHash,
      usableAfter: toIsoDateFloor('2023-04-27'),
      gamblingRelated: true,
    });
  }

  // 8. Verified SF1524 2003 legacy House casino & lottery amendments
  for (const roll of sf1524HouseRolls) {
    const entry = roll.named.find((n) => n.lrlId === lrlId);
    if (!entry) continue;
    const isCasino = roll.code === 'A03-0660';
    pushIfAvailable({
      key: `receipt:sf1524-2003:${roll.code}:${lrlId}`,
      family: 'floor_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: 'SF1524',
      sessionSlug: '2003-2004',
      label: isCasino
        ? 'SF1524 A03-0660 (2003-05-01): Metropolitan casino-gaming facility amendment'
        : 'SF1524 HDA-294 (2003-05-01): Lottery advertising harm-warning amendment',
      excerpt: `Failed ${roll.count[0]}–${roll.count[1]}`,
      choice: normalizeChoice(entry.choice),
      stance: null,
      sourceUrl: 'https://www.house.mn.gov/cco/journals/2003-04/J0501047.htm',
      sourceSha256: '612fe5792b3aebfadb48e55e8a68f02734aa61a9c04e8b2dae70879d1c5d45a5',
      usableAfter: toIsoDateFloor('2003-05-01'),
      gamblingRelated: true,
    });
  }

  // 9. Verified House/Senate gambling committee rolls (HF2000 & HF5274)
  for (const roll of gamblingCommitteeRolls) {
    const entry = roll.choices.find((c) => c.historicalLrlId === lrlId);
    if (!entry) continue;
    pushIfAvailable({
      key: `receipt:gambling-committee-roll:${roll.bill}:${roll.ref}:${roll.day}:${lrlId}`,
      family: 'committee_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: roll.bill,
      sessionSlug: roll.day.startsWith('2023') || roll.day.startsWith('2024') ? '2023-2024' : '2025-2026',
      label: `${roll.bill} committee (${roll.day}): ${roll.question}`,
      excerpt: `${roll.outcome} · ${roll.scope}`,
      choice: normalizeChoice(entry.choice),
      stance: null,
      sourceUrl: roll.minutes.url,
      sourceSha256: roll.minutes.sha256,
      usableAfter: toIsoDateFloor(roll.day),
      gamblingRelated: true,
    });
  }

  // 10. Verified SF757 2025-02-13 Senate committee 6–6 roll
  const sf757Choice = SF757_COMMITTEE_ROLL.yea.includes(lrlId as (typeof SF757_COMMITTEE_ROLL.yea)[number])
    ? 'yea'
    : SF757_COMMITTEE_ROLL.nay.includes(lrlId as (typeof SF757_COMMITTEE_ROLL.nay)[number])
      ? 'nay'
      : null;
  if (sf757Choice) {
    pushIfAvailable({
      key: `receipt:sf757-committee:2025-02-13:${lrlId}`,
      family: 'committee_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: SF757_COMMITTEE_ROLL.bill,
      sessionSlug: SF757_COMMITTEE_ROLL.session,
      label: `${SF757_COMMITTEE_ROLL.bill} committee (${SF757_COMMITTEE_ROLL.day}): ${SF757_COMMITTEE_ROLL.question}`,
      excerpt: SF757_COMMITTEE_ROLL.tally,
      choice: sf757Choice,
      stance: null,
      sourceUrl: SF757_COMMITTEE_ROLL.pdfUrl,
      sourceSha256: SF757_COMMITTEE_ROLL.pdfSha256,
      usableAfter: toIsoDateFloor(SF757_COMMITTEE_ROLL.day),
      gamblingRelated: true,
    });
  }

  // 11. Verified HF778 2022-03-24 House committee referral roll
  const hf778Choice = hf778Referral.choices.find((c) => c.lrlId === lrlId);
  if (hf778Choice) {
    pushIfAvailable({
      key: `receipt:hf778-referral:${hf778Referral.occurredOn}:${lrlId}`,
      family: 'committee_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: hf778Referral.document,
      sessionSlug: hf778Referral.session,
      label: `${hf778Referral.document} committee (${hf778Referral.occurredOn}): ${hf778Referral.question}`,
      excerpt: hf778Referral.action.replaceAll('_', ' '),
      choice: normalizeChoice(hf778Choice.recordedChoice),
      stance: null,
      sourceUrl: hf778Referral.sources.minutes.url,
      sourceSha256: hf778Referral.sources.minutes.sha256,
      usableAfter: toIsoDateFloor(hf778Referral.occurredOn),
      gamblingRelated: true,
    });
  }

  // 12. Verified source-only Senate committee minute rolls (10 rolls)
  for (const roll of senateSourceOnlyCommitteeRolls) {
    const isYea = roll.yea.includes(lrlId);
    const isNay = roll.nay.includes(lrlId);
    if (!isYea && !isNay) continue;
    pushIfAvailable({
      key: `receipt:senate-committee-source-only:${roll.session}:${roll.bill}:${roll.ref}:${roll.day}:${lrlId}`,
      family: 'committee_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: roll.bill,
      sessionSlug: roll.session,
      label: `${roll.bill} Senate committee (${roll.day}): ${roll.ref} (moved by ${roll.mover})`,
      excerpt: `${roll.yea.length}–${roll.nay.length}`,
      choice: isYea ? 'yea' : 'nay',
      stance: null,
      sourceUrl: roll.url,
      sourceSha256: roll.sha,
      usableAfter: toIsoDateFloor(roll.day),
      gamblingRelated: GAMBLING_TEXT.test(`${roll.bill} ${roll.ref}`),
    });
  }

  // Pilot amendment ballots are reconciled into the archive below by document + page.

  // 14. Verified Senate authorship receipts (4 JSON sets)
  for (const bill of AUTHORSHIP_RECEIPT_SETS) {
    const author = bill.authors.find((a) => a.lrlId === lrlId);
    if (!author) continue;
    const usableAfter = parseInstant(bill.captured) !== null
      ? new Date(Date.parse(bill.captured)).toISOString()
      : null;
    pushIfAvailable({
      key: `receipt:senate-authorship:${bill.session}:${bill.identifier}:${lrlId}:${author.role}`,
      family: 'authorship',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: bill.identifier,
      sessionSlug: bill.session,
      label: `${bill.identifier} (${bill.session}) · ${author.role} (#${author.authorOrder})`,
      excerpt: null,
      choice: null,
      stance: 'supports',
      sourceUrl: bill.url,
      sourceSha256: bill.sha,
      usableAfter,
      gamblingRelated: true,
    });
  }

  // 15. Verified House gambling authorship originals (HF2000 etc.)
  for (const ev of authorshipOriginals.events) {
    const match = ev.people.find((p) => p.lrlId === lrlId);
    if (!match) continue;
    pushIfAvailable({
      key: `receipt:house-authorship:${authorshipOriginals.session}:${ev.bill}:${ev.date}:${ev.action}:${lrlId}`,
      family: 'authorship',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: ev.bill,
      sessionSlug: authorshipOriginals.session,
      label: `${ev.bill} (${ev.date}) · ${ev.action} (${ev.edition})`,
      excerpt: `Recorded as ${match.recordedName} on journal p. ${ev.printedPage}`,
      choice: null,
      stance: 'supports',
      sourceUrl: ev.original.url,
      sourceSha256: ev.original.sha256,
      usableAfter: toIsoDateFloor(ev.date),
      gamblingRelated: true,
    });
  }

  // 16. Verified 2025-02-03 Senate journal coauthor additions
  for (const act of senateJournal20250203Coauthors.actions) {
    if (act.lrlId !== lrlId) continue;
    pushIfAvailable({
      key: `receipt:senate-journal-coauthor:${senateJournal20250203Coauthors.day}:${act.identifier}:${lrlId}`,
      family: 'authorship',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: act.identifier,
      sessionSlug: senateJournal20250203Coauthors.session,
      label: `${act.identifier} (${senateJournal20250203Coauthors.day}) · Senate coauthor added`,
      excerpt: `Moved by ${act.mover}, journal PDF p. ${act.pdfPage}`,
      choice: null,
      stance: 'supports',
      sourceUrl: senateJournal20250203Coauthors.url,
      sourceSha256: senateJournal20250203Coauthors.sha,
      usableAfter: toIsoDateFloor(senateJournal20250203Coauthors.day),
      gamblingRelated: GAMBLING_TEXT.test(act.identifier),
    });
  }

  // 17. Verified Senate sports-betting journal authorships (SF757 etc.)
  for (const act of senateSportsBettingAuthorships.actions) {
    const person = act.people.find((p) => p.lrlId === lrlId);
    if (!person) continue;
    pushIfAvailable({
      key: `receipt:senate-sb-authorship:${act.session}:${act.identifier}:${act.day}:${act.kind}:${lrlId}`,
      family: 'authorship',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: act.identifier,
      sessionSlug: act.session,
      label: `${act.identifier} (${act.day}) · Senate sports-betting ${act.kind}`,
      excerpt: `Recorded as ${person.name}, printed p. ${act.page}`,
      choice: null,
      stance: 'supports',
      sourceUrl: act.url,
      sourceSha256: act.sha,
      usableAfter: toIsoDateFloor(act.day),
      gamblingRelated: true,
    });
  }

  // 18. Verified SF757 hearing statement original (Erin Maye Quade, LRL 15473)
  if (sf757HearingStatement.lrlId === lrlId) {
    pushIfAvailable({
      key: `receipt:hearing-statement:${sf757HearingStatement.bill}:${sf757HearingStatement.eventDate}:${lrlId}`,
      family: 'statement',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: sf757HearingStatement.bill,
      sessionSlug: sf757HearingStatement.session,
      label: `${sf757HearingStatement.bill} committee hearing statement (${sf757HearingStatement.eventDate})`,
      excerpt: sf757HearingStatement.excerpt,
      choice: null,
      stance: null,
      sourceUrl: sf757HearingStatement.captions.url,
      sourceSha256: sf757HearingStatement.captions.sha256,
      usableAfter: toIsoDateFloor(sf757HearingStatement.eventDate),
      gamblingRelated: true,
    });
  }

  // 19. Verified 2026 Senate direct statements (13 claims, conservative independent public-by clock)
  for (const claim of verifiedSenateStatements.claims) {
    const mappedLrl = VERIFIED_SENATE_STATEMENT_LRL_BY_DISTRICT.get(claim.district);
    if (mappedLrl !== lrlId) continue;
    pushIfAvailable({
      key: `receipt:verified-senate-statement:${claim.id}`,
      family: 'statement',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: claim.relatedBillIdentifier,
      sessionSlug: '2025-2026',
      label: `${claim.senator}: ${claim.scope}`,
      excerpt: claim.quote,
      choice: null,
      stance: claim.stance,
      sourceUrl: claim.sourceUrl,
      sourceSha256: claim.verifiedWholePublisherHtmlSha256,
      usableAfter: claim.firstIndependentlyObservedPublicAtUtc,
      gamblingRelated: GAMBLING_TEXT.test(`${claim.issueTopic} ${claim.scope} ${claim.quote}`),
    });
  }

  // 20. Official 2021-25 Minnesota Senate CFB campaign finance filings (v41, 95 senators / 830 official PDF versions)
  const previewMember = PREVIEW_MEMBER_BY_LRL.get(lrlId);
  const resolvedName = options.memberName?.trim() || previewMember?.name || null;
  if (resolvedName) {
    const normName = normalizeMnPersonName(resolvedName);
    const matches = CFB_V41_BY_NORM_NAME.get(normName) ?? [];
    if (matches.length === 1) {
      const senator = matches[0];
      // Each version has its own PDF. A Board stamp proves receipt only.
      // Never substitute the v46 estimated release for a public copy.
      for (const filing of senator.filings) {
        const proof = CFB_V46_BY_FILING_ID.get(filing.id);
        if (!proof?.sourceFullPdfSHA256 || !proof.websiteObservedByOn) continue;
        const received = proof.boardReceivedOnOriginal;
        const publicOn = [proof.websiteObservedByOn, received, proof.releaseFloorOn].filter(Boolean).sort().at(-1);
        pushIfAvailable({
          key: `receipt:cfb-v41:${filing.id}:${lrlId}`,
          family: 'campaign_finance', origin: 'verified_receipt', lrlId, billIdentifier: null,
          sessionSlug: sessionSlugForYear(filing.year),
          label: `MN CFB ${filing.year} Senate filing · ${proof.period} · ${filing.kind} (Reg #${senator.registrationNumber})`,
          excerpt: [received ? `Received ${received}` : null, `PDF observed by ${proof.websiteObservedByOn}`].filter(Boolean).join(' · '),
          choice: null, stance: null, sourceUrl: filing.url, sourceSha256: proof.sourceFullPdfSHA256,
          usableAfter: publicOn ? toIsoDateFloor(publicOn) : null, gamblingRelated: false,
        });
      }
    }

    // 21. Recovered official Senate committee minutes (8 LRL archive PDFs from senate-minute-gap-recovery-20261016)
    const surname = extractSurname(resolvedName);
    const isUniqueSenateSurname =
      surname !== null &&
      (previewMember?.chamber === 'senate' || matches.length === 1) &&
      (UNIQUE_SENATE_SURNAME_COUNTS.get(surname) ?? 0) <= 1;
    if (surname && isUniqueSenateSurname) {
      const surnameRe = new RegExp(`\\b${surname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      for (const doc of senateMinuteGapRecovery.documents) {
        const presentLine = doc.rawText.match(/Present:\s*([^\n]+)/i)?.[1] ?? '';
        const absentLine = doc.rawText.match(/Absent:\s*([^\n]+)/i)?.[1] ?? '';
        const wasPresent = surnameRe.test(presentLine);
        const wasAbsent = !wasPresent && surnameRe.test(absentLine);
        if (!wasPresent && !wasAbsent) continue;
        const firstBill = doc.rawText.match(/\bS\.?\s*F\.?\s*(\d{1,5})\b/i);
        const billIdentifier = firstBill ? `SF${firstBill[1]}` : null;
        pushIfAvailable({
          key: `receipt:senate-minute-gap:${doc.hearingDate}:${doc.contentSha256.slice(0, 12)}:${lrlId}`,
          family: 'testimony_role',
          origin: 'verified_receipt',
          lrlId,
          billIdentifier,
          sessionSlug: doc.year >= 2025 ? '2025-2026' : doc.year >= 2023 ? '2023-2024' : '2021-2022',
          label: `${doc.committeeName} minutes (${doc.hearingDate}) — ${wasPresent ? 'Present' : 'Absent'}`,
          excerpt: `Official LRL recovered Senate committee minutes PDF (${doc.printedDateText})`,
          choice: null,
          stance: null,
          sourceUrl: doc.sourceUrl,
          sourceSha256: doc.contentSha256,
          usableAfter: toIsoDateFloor(doc.hearingDate),
          gamblingRelated: GAMBLING_TEXT.test(doc.rawText),
        });
      }
    }

    // 22. Refreshed live 2025-2026 MN CFB Snapshot (582 legislative committees across House & Senate, incl. incoming 2027 freshmen)
    // Delegates to resolveCampaignFinanceMember() so nickname, middle-name, and hyphenated aliases resolve 201/201 projected seats.
    const cfbChamber = previewMember?.chamber ?? null;
    const rawLookupName = options.memberName?.trim() || previewMember?.name || '';
    const tryChambers: readonly ('house' | 'senate')[] =
      cfbChamber === 'senate' ? ['senate'] : cfbChamber === 'house' ? ['house'] : ['house', 'senate'];
    let cand: (typeof cfb20252026Snapshot.candidates)[number] | undefined;
    if (rawLookupName) {
      for (const ch of tryChambers) {
        const res = resolveCampaignFinanceMember({
          membershipId: lrlId,
          memberName: rawLookupName,
          chamber: ch,
        });
        if (res.status === 'resolved_with_activity' && res.context?.registrationNumber) {
          cand = CFB_2025_2026_BY_REG_NUMBER.get(String(res.context.registrationNumber));
          if (cand) break;
        }
      }
    }
    if (!cand) {
      const cfbCandidates = cfbChamber
        ? (CFB_2025_2026_BY_NORM_CHAMBER.get(`${cfbChamber}:${normName}`) ?? [])
        : [
            ...(CFB_2025_2026_BY_NORM_CHAMBER.get(`house:${normName}`) ?? []),
            ...(CFB_2025_2026_BY_NORM_CHAMBER.get(`senate:${normName}`) ?? []),
          ];
      if (cfbCandidates.length === 1) cand = cfbCandidates[0];
    }
    if (cand) {
      // Registration is the only historical join key. A current committee name,
      // donor or balance cannot be projected into the older archived releases.
      const reg = String(cand.registrationNumber);
      const names: Record<string, string> = {
        contributions: 'contributions', expenditures: 'campaign expenditures',
        independentExpenditures: 'independent expenditures affecting the candidate',
      };
      // For the same expense family, filing year and registration, select
      // only the last public release before this request's exclusive cutoff.
      const reported = new Set<string>();
      for (const source of [...cfbPublicSnapshots].sort((a,b)=>b.publicBy.localeCompare(a.publicBy))) {
        if (!isAvailableAsOf(source.publicBy, asOfMs)) continue;
        for (const row of source.rows) {
          const scope = source.kind + ':' + row.year;
          if (row.registrationNumber !== reg || reported.has(scope)) continue;
          reported.add(scope);
          pushIfAvailable({
            key: `receipt:cfb-public:${source.kind}:${row.year}:${reg}:${lrlId}`,
            family: 'campaign_finance', origin: 'verified_receipt', lrlId, billIdentifier: null,
            sessionSlug: sessionSlugForYear(row.year),
            label: `MN CFB ${row.year} reported ${names[source.kind]} (Reg #${reg})`,
            excerpt: `$${(row.cents / 100).toFixed(2)} across ${row.count} entries through ${row.through} · public snapshot ${source.publicBy.slice(0, 10)}`,
            choice: null, stance: null, sourceUrl: source.url, sourceSha256: source.sha256,
            usableAfter: source.publicBy, gamblingRelated: false,
          });
        }
      }
      for (const kind of ['contributions', 'expenditures', 'independentExpenditures'] as const) {
        const metric = cand[kind];
        if (!metric || (kind === 'independentExpenditures' && !metric.totalAmount)) continue;
        const source = cfb20252026Snapshot.provenance[kind];
        const donor = kind === 'contributions' ? cand.contributions.topContributors[0] : null;
        const amount = `$${metric.totalAmount.toLocaleString('en-US')}`;
        const excerpt = donor ? `${amount} · top contributor ${donor.name} ($${donor.amount.toLocaleString('en-US')})` : amount;
        pushIfAvailable({
          key: `receipt:cfb-2025-26:${reg}:${lrlId}:${kind}`,
          family: 'campaign_finance', origin: 'verified_receipt', lrlId, billIdentifier: null, sessionSlug: '2025-2026',
          label: `MN CFB 2025–2026 ${names[kind]} (${cand.committeeName}, Reg #${reg})`,
          excerpt, choice: null, stance: null, sourceUrl: source.url, sourceSha256: source.contentSha256,
          usableAfter: cfb20252026Snapshot.generatedAt, gamblingRelated: GAMBLING_TEXT.test(excerpt),
        });
      }
    }

    // 23. Curated Minnesota gambling public statements (gambling-curated-v1.json)
    const curatedMatches = GAMBLING_CURATED_BY_NORM_NAME.get(normName) ?? [];
    for (const rec of curatedMatches) {
      const urlReceipt = MN_CURATED_RECEIPT_BY_URL.get(rec.source.sourceUrl);
      const publishedDay = rec.publishedAt?.slice(0, 10) ?? rec.target.occurredOn ?? null;
      const usableAfter = publishedDay
        ? toIsoDateFloor(publishedDay)
        : (urlReceipt?.capturedAtUtc ?? null);
      pushIfAvailable({
        key: `receipt:gambling-curated:${rec.source.sourceUrl}:${lrlId}`,
        family: 'statement',
        origin: 'verified_receipt',
        lrlId,
        billIdentifier: null,
        sessionSlug: rec.source.sessionSlug,
        label: `${rec.source.publisher} · ${rec.metadata.topic.replaceAll('_', ' ')} statement`,
        excerpt: rec.claim,
        choice: null,
        stance: rec.stance,
        sourceUrl: rec.source.sourceUrl,
        sourceSha256: urlReceipt?.sha256 ?? null,
        usableAfter,
        gamblingRelated: true,
      });
    }
  }

  // 24. Curated legislator context records (legislator-context-v1.json, bound directly by lrlId)
  for (const ctxRec of LEGISLATOR_CONTEXT_BY_LRL.get(lrlId) ?? []) {
    const urlReceipt = MN_CURATED_RECEIPT_BY_URL.get(ctxRec.source.sourceUrl);
    pushIfAvailable({
      key: `receipt:legislator-context:${ctxRec.source.sessionSlug}:${ctxRec.metadata.subtype}:${lrlId}`,
      family: 'context',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: null,
      sessionSlug: ctxRec.source.sessionSlug,
      label: `${ctxRec.source.publisher} · ${ctxRec.metadata.subtype.replaceAll('_', ' ')}`,
      excerpt: ctxRec.claim,
      choice: null,
      stance: ctxRec.stance,
      sourceUrl: ctxRec.source.sourceUrl,
      sourceSha256: urlReceipt?.sha256 ?? null,
      usableAfter: urlReceipt?.capturedAtUtc ?? null,
      gamblingRelated: GAMBLING_TEXT.test(ctxRec.claim),
    });
  }

  // 25. 2027 Preseason district election context (198 SOS tallies + 3 certified post-recount tallies = 201/201 seats)
  const recountRow = CERTIFIED_RECOUNT_BY_LRL.get(lrlId);
  if (recountRow) {
    pushIfAvailable({
      key: `receipt:mn-2026-certified-recount:${recountRow.seat}:${lrlId}`,
      family: 'context',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: null,
      sessionSlug: '2027-2028',
      label: `MN SOS certified 2026 recount result (${recountRow.office})`,
      excerpt: `${recountRow.winner} (${recountRow.winnerParty}) ${recountRow.winnerVotes.toLocaleString('en-US')} (${recountRow.winnerPercent}%) vs ${recountRow.runnerUp ?? 'runner-up'} ${recountRow.runnerUpVotes.toLocaleString('en-US')} · margin +${recountRow.marginVotes} votes (canvassed ${recountRow.canvassedOn})`,
      choice: null,
      stance: null,
      sourceUrl: recountRow.sourceUrl,
      sourceSha256: recountRow.sourceSha256,
      usableAfter: toIsoDateFloor(recountRow.canvassedOn),
      gamblingRelated: false,
    });
  } else {
    const distRow = DISTRICT_CONTEXT_BY_LRL.get(lrlId);
    if (
      distRow &&
      distRow.status === 'reported_tally' &&
      typeof distRow.leaderVotes === 'number' &&
      typeof distRow.totalVotes === 'number' &&
      typeof distRow.leaderShare === 'number'
    ) {
      const isSenate = distRow.seat.startsWith('senate:');
      const sosSource = isSenate
        ? (preseasonDistrictContext.sources[1] ?? preseasonDistrictContext.sources[0])
        : preseasonDistrictContext.sources[0];
      const marginVotes = distRow.namedOpponentMarginVotes;
      pushIfAvailable({
        key: `receipt:mn-2026-district-tally:${distRow.seat}:${lrlId}`,
        family: 'context',
        origin: 'verified_receipt',
        lrlId,
        billIdentifier: null,
        sessionSlug: '2027-2028',
        label: `MN SOS 2026 general election result (${distRow.seat})`,
        excerpt: distRow.uncontested
          ? `Uncontested · ${distRow.leaderVotes.toLocaleString('en-US')} / ${distRow.totalVotes.toLocaleString('en-US')} votes (${(distRow.leaderShare * 100).toFixed(1)}%)`
          : `Won ${(distRow.leaderShare * 100).toFixed(1)}% (${distRow.leaderVotes.toLocaleString('en-US')} / ${distRow.totalVotes.toLocaleString('en-US')} votes${typeof marginVotes === 'number' ? `, margin +${marginVotes.toLocaleString('en-US')}` : ''})`,
        choice: null,
        stance: null,
        sourceUrl: sosSource.sourceUrl,
        sourceSha256: sosSource.sha256,
        usableAfter: sosSource.fetchedAt,
        gamblingRelated: false,
      });
    }
  }

  // 26. 2027 Incoming freshmen pilot verified campaign & housing questionnaire sources (40 attempted in pilot)
  const completeMhpQuestionnaireUrls = new Set(
    (QUESTIONNAIRES_BY_LRL.get(lrlId) ?? [])
      .filter((q) => q.sourceId === 'mhp_2026_housing_questionnaire' && q.sourceUrl)
      .map((q) => q.sourceUrl.replace(/\/+$/, '').toLowerCase()),
  );
  const pilotRow = INCOMING_PILOT_BY_LRL.get(lrlId);
  if (pilotRow) {
    for (const ev of pilotRow.evidence) {
      const sha = ev.bodySha256 ?? '';
      const excerptText = 'excerpt' in ev && typeof ev.excerpt === 'string' && ev.excerpt ? ev.excerpt : null;
      const isQuest = ev.kind.includes('questionnaire') || ev.kind.includes('housing');
      if (isQuest && completeMhpQuestionnaireUrls.has(ev.url.replace(/\/+$/, '').toLowerCase())) {
        // Prefer the complete verified MHP questionnaire (full structured Q&A + verified publisher timestamp).
        continue;
      }
      pushIfAvailable({
        key: `receipt:incoming-2027-pilot:${ev.kind}:${sha ? sha.slice(0, 12) : ev.url}:${lrlId}`,
        family: isQuest ? 'questionnaire_scorecard' : 'website',
        origin: 'verified_receipt',
        lrlId,
        billIdentifier: null,
        sessionSlug: '2027-2028',
        label: `2027 incoming member ${ev.kind.replaceAll('_', ' ')}${'title' in ev && ev.title ? ` · ${ev.title}` : ''}`,
        excerpt: excerptText ?? `Captured ${ev.bytes.toLocaleString('en-US')} B verified source`,
        choice: null,
        stance: null,
        sourceUrl: ev.url,
        sourceSha256: sha || null,
        usableAfter: ev.observedAt ?? toIsoDateFloor('2026-11-26'),
        gamblingRelated: GAMBLING_TEXT.test(excerptText ?? ''),
      });
    }
  }

  // 27. 2027 Incoming freshmen supplement (11 unattempted Senate + 5 retried House = 51/51 incoming members covered)
  const suppRow = INCOMING_SUPPLEMENT_BY_LRL.get(lrlId);
  if (suppRow) {
    for (const cap of suppRow.verifiedCaptures) {
      const isLrl = cap.url.includes('lrl.mn.gov');
      if (isLrl && !isVerifiedLrlCaptureMatch(cap.url, cap.finalUrl, cap.title, lrlId, suppRow.name)) {
        continue;
      }
      pushIfAvailable({
        key: `receipt:incoming-2027-supp:${cap.sha256.slice(0, 12)}:${lrlId}`,
        family: isLrl ? 'context' : 'website',
        origin: 'verified_receipt',
        lrlId,
        billIdentifier: null,
        sessionSlug: '2027-2028',
        label: isLrl
          ? `MN LRL 2027 incoming member profile (${suppRow.seat})`
          : `2027 incoming member campaign site (${cap.title ?? suppRow.name})`,
        excerpt: `Live verified capture (${cap.bytes.toLocaleString('en-US')} B, HTTP ${cap.status}) · Ballotpedia: ${suppRow.ballotpediaUrl}`,
        choice: null,
        stance: null,
        sourceUrl: cap.finalUrl || cap.url,
        sourceSha256: cap.sha256,
        usableAfter: cap.capturedAtUtc ?? toIsoDateFloor(mn2027IncomingSupplement.observedOn),
        gamblingRelated: false,
      });
    }
  }

  // 28. Verified Senate Rule-40 proxy cast receipts from minnesota-senate-passage-batch-input
  for (const px of PROXY_CAST_RECORDS_BY_LRL.get(lrlId) ?? []) {
    pushIfAvailable({
      key: `receipt:senate-rule40-proxy:${px.eventId}:${lrlId}`,
      family: 'floor_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: px.billIdentifier,
      sessionSlug: px.session,
      label: `${px.billIdentifier} (${px.day}) · Senate final passage (Rule 40 proxy by Sen. ${px.carrier})`,
      excerpt: `${px.question} · printed p. ${px.printedPages.join('–')}`,
      choice: 'yea',
      stance: null,
      sourceUrl: px.sourceUrl,
      sourceSha256: px.sourceSha256,
      usableAfter: toIsoDateFloor(px.day),
      gamblingRelated: GAMBLING_TEXT.test(px.question),
    });
  }

  // 29. Official 94th Session Minnesota House committee archive named roll calls
  for (const hr of HOUSE_COMMITTEE_ROLLCALLS_BY_LRL.get(lrlId) ?? []) {
    const primaryBill = hr.billIdentifiers[0] ?? null;
    const tallyStr =
      hr.tallyVerified && hr.printedAyes !== null && hr.printedNays !== null
        ? `printed tally ${hr.printedAyes}–${hr.printedNays} (reconciled)`
        : `extracted ballots ${hr.countedAyes}–${hr.countedNays} (no printed totals row reconciled)`;
    const dayTag = hr.meetingOn ?? hr.postedOn ?? '2025-2026';
    pushIfAvailable({
      key: `receipt:mn-house-cmte-rollcall:${hr.rollKey}:${lrlId}`,
      family: 'committee_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: primaryBill,
      ...(hr.billIdentifiers.length > 1 ? { billIdentifiers: [...hr.billIdentifiers] } : {}),
      sessionSlug: hr.session,
      label: `${hr.committeeName} (${dayTag}) · ${hr.billIdentifiers.join(', ') || hr.motion}${hr.amendment ? ` ${hr.amendment}` : ''} committee roll call`,
      excerpt: `${hr.motion} · ${hr.printedChoice} · ${tallyStr}${hr.outcome ? ` (${hr.outcome})` : ''} · posted ${hr.postedOn ?? 'archive'}`,
      choice: hr.choice,
      stance: null,
      sourceUrl: hr.sourceUrl,
      sourceSha256: hr.sourceSha256,
      usableAfter: hr.postedOn ? toIsoDateFloor(hr.postedOn) : null,
      gamblingRelated: GAMBLING_TEXT.test(`${hr.motion} ${hr.committeeName}`),
    });
  }

  // 30. Verified Minnesota multi-ideology legislative scorecards (LEA 2024-2026, MN Chamber 2025-26)
  for (const sc of SCORECARDS_BY_LRL.get(lrlId) ?? []) {
    const scoreStr = sc.scorePercent !== null ? `${sc.scorePercent}%` : 'n/a';
    const cumStr = sc.cumulativePercent !== null ? ` · cumulative ${sc.cumulativePercent}%` : '';
    pushIfAvailable({
      key: `receipt:${sc.key}`,
      family: 'questionnaire_scorecard',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: null,
      sessionSlug: sc.cycle === '2024' ? '2023-2024' : '2025-2026',
      label: `${sc.organization} ${sc.cycle} Scorecard (${scoreStr})`,
      excerpt: `Score: ${scoreStr} (${sc.alignedVotes} aligned, ${sc.opposedVotes} opposed${cumStr})`,
      choice: null,
      stance: null,
      sourceUrl: sc.sourceUrl,
      sourceSha256: sc.sourceSha256,
      usableAfter: toIsoDateFloor(sc.publishedOn),
      gamblingRelated: false,
    });
  }

  // 31. Verified 2026 Minnesota candidate questionnaires (MNCPA 67-district guide + all 35 complete MHP housing questionnaires)
  for (const q of QUESTIONNAIRES_BY_LRL.get(lrlId) ?? []) {
    const qAny = q as {
      publishedAt?: string | null;
      publishedOn?: string | null;
      observedOn?: string | null;
      responses?: Array<{ question: string; answer: string }>;
    };
    const usableAfter = qAny.publishedAt && parseInstant(qAny.publishedAt) !== null
      ? new Date(Date.parse(qAny.publishedAt)).toISOString()
      : qAny.publishedOn
        ? toIsoDateFloor(qAny.publishedOn)
        : qAny.observedOn
          ? toIsoDateFloor(qAny.observedOn)
          : null;
    const fullQaText = Array.isArray(qAny.responses) && qAny.responses.length > 0
      ? qAny.responses.map((qa) => `${qa.question}\n${qa.answer}`).join('\n\n')
      : q.excerpt;
    pushIfAvailable({
      key: `receipt:${q.key}`,
      family: 'questionnaire_scorecard',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: null,
      sessionSlug: '2027-2028',
      label: `${q.organization} ${q.cycle} Candidate Questionnaire (${q.questionCount} questions)`,
      excerpt: fullQaText,
      choice: null,
      stance: null,
      sourceUrl: q.sourceUrl,
      sourceSha256: q.sourceSha256,
      usableAfter,
      gamblingRelated: GAMBLING_TEXT.test(fullQaText),
    });
  }

  // 32. Stage 1 wave 2026-12-30: MN #1 (2025-26 recovery) & MN #2 (2021-24 House committee HTML minutes)
  const wave20261230 = getMnStage1Wave20261230Index();
  for (const hr of wave20261230.committeeBallotsByLrl.get(lrlId) ?? []) {
    const primaryBill = hr.billIdentifiers[0] ?? null;
    const tallyStr =
      hr.tallyVerified && hr.printedAyes !== null && hr.printedNays !== null
        ? `printed tally ${hr.printedAyes}–${hr.printedNays} (reconciled)`
        : `extracted ballots ${hr.countedAyes}–${hr.countedNays} (no printed totals row)`;
    const dayTag = hr.meetingOn ?? hr.postedOn ?? hr.session;
    pushIfAvailable({
      key: `receipt:${hr.keyPrefix}:${hr.rollKey}:${lrlId}`,
      family: 'committee_vote',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: primaryBill,
      ...(hr.billIdentifiers.length > 1 ? { billIdentifiers: [...hr.billIdentifiers] } : {}),
      sessionSlug: hr.session,
      label: `${hr.committeeName} (${dayTag}) · ${hr.billIdentifiers.join(', ') || hr.motion}${hr.amendment ? ` ${hr.amendment}` : ''} committee roll call`,
      excerpt: `${hr.motion} · ${hr.printedChoice} · ${tallyStr}${hr.outcome ? ` (${hr.outcome})` : ''} · source ${hr.sourceChannel}`,
      choice: hr.choice,
      stance: null,
      sourceUrl: hr.sourceUrl,
      sourceSha256: hr.sourceSha256,
      usableAfter: hr.usableAfter,
      gamblingRelated: GAMBLING_TEXT.test(`${hr.motion} ${hr.committeeName}`),
    });
  }

  // 33. Stage 1 wave 2026-12-30: MN #3 (2021-2028 official House committee rosters, chairs & chamber leadership)
  for (const role of wave20261230.committeeRolesByLrl.get(lrlId) ?? []) {
    const isLeadership = role.roleKind === 'leadership_role';
    const label = isLeadership
      ? `MN House ${role.sessionSlug} Leadership · ${role.roleLabel}`
      : `MN House ${role.sessionSlug} Committee · ${role.committeeName} (${role.roleLabel})`;
    const excerpt = isLeadership
      ? `Official ${role.legislature}th Session chamber leadership role: ${role.roleLabel}${role.party ? ` (${role.party})` : ''}`
      : `Official ${role.legislature}th Session committee assignment: ${role.committeeName} · ${role.roleLabel}${role.exOfficio ? ' (ex officio)' : ''}${role.party ? ` · ${role.party}` : ''}`;
    pushIfAvailable({
      key: role.key,
      family: 'testimony_role',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: null,
      sessionSlug: role.sessionSlug,
      label,
      excerpt,
      choice: null,
      stance: null,
      sourceUrl: role.sourceUrl,
      sourceSha256: role.sourceSha256,
      usableAfter: role.usableAfter,
      gamblingRelated: false,
    });
  }

  // 34. Stage 1 wave 2026-12-30: MN #4 (cross-spectrum House & Senate scorecards & endorsements across 6 publishers)
  for (const sc of wave20261230.scorecardsByLrl.get(lrlId) ?? []) {
    const sessionSlug =
      sc.legislature === 92
        ? '2021-2022'
        : sc.legislature === 93
          ? '2023-2024'
          : sc.legislature === 94
            ? '2025-2026'
            : '2027-2028';
    const metricParts: string[] = [];
    if (sc.scorePercent !== null) metricParts.push(`Score: ${sc.scorePercent}%`);
    if (sc.lifetimeScorePercent !== null) metricParts.push(`Lifetime: ${sc.lifetimeScorePercent}%`);
    if (sc.grade) metricParts.push(`Grade: ${sc.grade}`);
    if (sc.endorsed === true) metricParts.push('Endorsed');
    if (sc.returnedSurvey === true) metricParts.push('Returned survey');
    const summaryMetric = metricParts.length > 0 ? metricParts.join(' · ') : sc.recordType;
    pushIfAvailable({
      key: `receipt:mn-ext-scorecard:${sc.key}`,
      family: 'questionnaire_scorecard',
      origin: 'verified_receipt',
      lrlId,
      billIdentifier: null,
      sessionSlug,
      label: `${sc.organization} ${sc.cycle} (${sc.recordType.replace(/_/g, ' ')})`,
      excerpt: `${summaryMetric} · spectrum: ${sc.spectrum}${sc.district ? ` · district ${sc.district}` : ''}`,
      choice: null,
      stance: null,
      sourceUrl: sc.sourceUrl,
      sourceSha256: sc.sourceSha256,
      usableAfter: sc.usableAfter,
      gamblingRelated: false,
    });
  }

  for (const row of bundledMemberContext('lrl:'+lrlId, asOfMs)) {
    pushIfAvailable({ ...row, family: 'questionnaire_scorecard', origin: 'verified_receipt',
      lrlId, billIdentifier: null, gamblingRelated: false });
  }
  return deduplicateAndSortRecords(out);
}

/**
 * Summarizes all verified Minnesota gambling receipts across members for the
 * Gambling workspace presentation layer (exposing every wired floor roll,
 * committee roll, authorship receipt, and hearing statement).
 */
export function readVerifiedMinnesotaGamblingReceipts(options: { limit?: number } = {}) {
  const limit = options.limit ?? 50;

  type GamblingRollSummary = {
    key: string;
    kind: 'floor_vote' | 'committee_vote';
    bill: string;
    session: string;
    date: string;
    question: string;
    tally: string;
    namedChoices: number;
    sourceUrl: string;
  };

  const floorRolls: GamblingRollSummary[] = [
    ...correctedSenateRolls.map((r) => ({
      key: `senate-roll:${r.eventKey}`,
      kind: 'floor_vote' as const,
      bill: r.targetBill,
      session: r.sessionSlug,
      date: r.date,
      question: r.question,
      tally: `${r.yeas}–${r.nays}`,
      namedChoices: r.yea.length + r.nay.length,
      sourceUrl: r.source.sourceUrl,
    })),
    ...(SF4474_RECORD
      ? [{
          key: `sf4474-sweepstakes:${SF4474_RECORD.eventId}`,
          kind: 'floor_vote' as const,
          bill: SF4474_RECORD.billIdentifier,
          session: SF4474_RECORD.session,
          date: SF4474_RECORD.day,
          question: 'Online sweepstakes ban — Senate final passage',
          tally: `${SF4474_RECORD.yeaCount}–${SF4474_RECORD.nayCount}`,
          namedChoices: SF4474_RECORD.historicalIdentityChoices.length,
          sourceUrl: SF4474_RECORD.source.url,
        }]
      : []),
    {
      key: `hf3545-house:${hf3545BreederFund.house.eventKey}`,
      kind: 'floor_vote' as const,
      bill: 'HF3545',
      session: '2021-2022',
      date: '2022-03-31',
      question: 'House final passage — racehorse breeders fund aftercare uses',
      tally: '101–30',
      namedChoices: hf3545BreederFund.house.named.length,
      sourceUrl: hf3545BreederFund.house.source.url,
    },
    {
      key: `hf3545-senate:${hf3545BreederFund.senate.eventKey}`,
      kind: 'floor_vote' as const,
      bill: 'HF3545',
      session: '2021-2022',
      date: '2022-05-03',
      question: 'Senate final passage — racehorse breeders fund aftercare uses',
      tally: `${hf3545BreederFund.senate.yeaCount}–${hf3545BreederFund.senate.nayCount}`,
      namedChoices: hf3545BreederFund.senate.named.length,
      sourceUrl: hf3545BreederFund.senate.source.url,
    },
    ...(HF2540_ROLL
      ? [{
          key: `hf2540-fantasy:${HF2540_ROLL.date}`,
          kind: 'floor_vote' as const,
          bill: 'HF2540',
          session: '2015-2016',
          date: HF2540_ROLL.date,
          question: 'House final passage — fantasy sports authorization and regulation',
          tally: '100–28',
          namedChoices: HF2540_ROLL.namedChoices.length,
          sourceUrl: HF2540_ROLL.journalUrl ?? HF2540_ROLL.sourceUrl,
        }]
      : []),
    ...(SF4760_A12_ROLL
      ? [{
          key: `sf4760-a12:${SF4760_A12_ROLL.date}`,
          kind: 'floor_vote' as const,
          bill: 'SF4760',
          session: '2025-2026',
          date: SF4760_A12_ROLL.date,
          question: 'S4760A12 House floor amendment — restrict covered prediction markets',
          tally: '72–59',
          namedChoices: SF4760_A12_ROLL.namedChoices.length,
          sourceUrl: SF4760_A12_ROLL.journalUrl ?? SF4760_A12_ROLL.sourceUrl,
        }]
      : []),
    {
      key: 'hf1938-a35:2023-04-27',
      kind: 'floor_vote' as const,
      bill: 'HF1938',
      session: '2023-2024',
      date: '2023-04-27',
      question: 'H1938A35 House floor amendment — retain prior electronic pull-tab rules',
      tally: '64–64',
      namedChoices: hf1938A35Roll.named.length,
      sourceUrl: 'https://www.house.mn.gov/cco/journals/2023-24/J0427058.htm',
    },
    ...sf1524HouseRolls.map((r) => ({
      key: `sf1524-2003:${r.code}`,
      kind: 'floor_vote' as const,
      bill: 'SF1524',
      session: '2003-2004',
      date: '2003-05-01',
      question: r.code === 'A03-0660'
        ? 'A03-0660 House amendment — metro tribal-contract casino facility'
        : 'HDA-294 House amendment — lottery harm-warning ad expenditure',
      tally: `${r.count[0]}–${r.count[1]}`,
      namedChoices: r.named.length,
      sourceUrl: 'https://www.house.mn.gov/cco/journals/2003-04/J0501047.htm',
    })),
  ];

  const committeeRolls: GamblingRollSummary[] = [
    ...gamblingCommitteeRolls.map((r) => ({
      key: `committee-roll:${r.bill}:${r.ref}:${r.day}`,
      kind: 'committee_vote' as const,
      bill: r.bill,
      session: r.day.startsWith('2023') || r.day.startsWith('2024') ? '2023-2024' : '2025-2026',
      date: r.day,
      question: r.question,
      tally: r.outcome,
      namedChoices: r.choices.length,
      sourceUrl: r.minutes.url,
    })),
    {
      key: `sf757-committee:${SF757_COMMITTEE_ROLL.day}`,
      kind: 'committee_vote' as const,
      bill: SF757_COMMITTEE_ROLL.bill,
      session: SF757_COMMITTEE_ROLL.session,
      date: SF757_COMMITTEE_ROLL.day,
      question: SF757_COMMITTEE_ROLL.question,
      tally: SF757_COMMITTEE_ROLL.tally,
      namedChoices: SF757_COMMITTEE_ROLL.yea.length + SF757_COMMITTEE_ROLL.nay.length,
      sourceUrl: SF757_COMMITTEE_ROLL.pdfUrl,
    },
    {
      key: `hf778-referral:${hf778Referral.occurredOn}`,
      kind: 'committee_vote' as const,
      bill: hf778Referral.document,
      session: hf778Referral.session,
      date: hf778Referral.occurredOn,
      question: hf778Referral.question,
      tally: `${hf778Referral.choices.filter((c) => c.recordedChoice === 'yea').length}–${hf778Referral.choices.filter((c) => c.recordedChoice === 'nay').length}`,
      namedChoices: hf778Referral.choices.length,
      sourceUrl: hf778Referral.sources.minutes.url,
    },
  ];

  const rolls = [...floorRolls, ...committeeRolls].sort(
    (a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key),
  );

  const authoredBills = new Set<string>([
    ...AUTHORSHIP_RECEIPT_SETS.map((b) => `${b.session}:${b.identifier}`),
    ...authorshipOriginals.events.map((e) => `${authorshipOriginals.session}:${e.bill}`),
    ...senateSportsBettingAuthorships.actions.map((a) => `${a.session}:${a.identifier}`),
  ]);

  const uniqueLrlIds = new Set<string>();
  const addLrl = (id: string | null | undefined) => {
    if (id && /^[1-9][0-9]*$/.test(String(id))) uniqueLrlIds.add(String(id));
  };
  for (const r of correctedSenateRolls) {
    for (const id of [...r.yea, ...r.nay]) addLrl(String(id));
  }
  for (const c of SF4474_RECORD?.historicalIdentityChoices ?? []) addLrl(c.lrlId);
  for (const n of hf3545BreederFund.house.named) addLrl(n.lrlId);
  for (const n of hf3545BreederFund.senate.named) addLrl(n.lrlId);
  for (const c of HF2540_ROLL?.namedChoices ?? []) if ('lrlId' in c) addLrl(c.lrlId);
  for (const c of SF4760_A12_ROLL?.namedChoices ?? []) addLrl(c.lrlId);
  for (const n of hf1938A35Roll.named) addLrl(n.lrlId);
  for (const r of sf1524HouseRolls) for (const n of r.named) addLrl(n.lrlId);
  for (const r of gamblingCommitteeRolls) for (const c of r.choices) addLrl(c.historicalLrlId);
  for (const id of [...SF757_COMMITTEE_ROLL.yea, ...SF757_COMMITTEE_ROLL.nay]) addLrl(id);
  for (const c of hf778Referral.choices) addLrl(c.lrlId);
  for (const b of AUTHORSHIP_RECEIPT_SETS) for (const a of b.authors) addLrl(a.lrlId);
  for (const e of authorshipOriginals.events) for (const p of e.people) addLrl(p.lrlId);
  for (const a of senateSportsBettingAuthorships.actions) for (const p of a.people) addLrl(p.lrlId);
  addLrl(sf757HearingStatement.lrlId);

  return {
    contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
    floorRollCount: floorRolls.length,
    committeeRollCount: committeeRolls.length,
    authoredBillCount: authoredBills.size,
    statementCount: 1,
    coveredLegislatorCount: uniqueLrlIds.size,
    rolls: rolls.slice(0, limit),
  };
}

const MN_MEMBER_SCOPE = `
    JOIN legislators person ON person.id = m.legislator_id AND person.jurisdiction_id = j.id
    JOIN chambers seat ON seat.id = m.chamber_id AND seat.jurisdiction_id = j.id`;

const MN_REQUEST_SCOPE = `
      FROM memberships m
      JOIN legislators l ON l.id = m.legislator_id
      JOIN jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-mn'
      JOIN legislative_sessions s ON s.id = m.session_id AND s.jurisdiction_id = j.id
      JOIN chambers seat ON seat.id = m.chamber_id AND seat.jurisdiction_id = j.id`;

// A bill may originate across the aisle. Its session and originating chamber
// must still belong to the requested state.
const MN_BILL_SCOPE = `
     AND (b.id IS NULL OR (b.session_id = s.id AND EXISTS (
       SELECT 1 FROM chambers origin WHERE origin.id = b.originating_chamber_id AND origin.jurisdiction_id = j.id
     )))`;
const MN_DOCUMENT_SCOPE = `
     AND (sd.session_id IS NULL OR sd.session_id = s.id)
     AND (sd.chamber_id IS NULL OR sd.chamber_id = seat.id)`;

export const CANONICAL_MN_EVIDENCE_SQL = `
  SELECT ei.id::text AS row_id,
         ei.evidence_kind,
         ei.stance,
         ei.claim,
         ei.excerpt,
         sd.source_kind,
         sd.source_url,
         sd.content_sha256 AS source_sha256,
         GREATEST(sd.fetched_at, ei.created_at, COALESCE(ei.published_at, sd.fetched_at))::text AS usable_after,
         b.identifier AS bill_identifier,
         s.slug AS session_slug,
         ei.metadata->>'subtype' AS subtype
    FROM evidence_items ei
    JOIN source_documents sd ON sd.id = ei.source_document_id
    JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-mn'
    JOIN memberships m ON m.id = ei.membership_id
    JOIN legislative_sessions s ON s.id = m.session_id AND s.jurisdiction_id = j.id
    ${MN_MEMBER_SCOPE}
    LEFT JOIN bills b ON b.id = ei.bill_id
   WHERE m.legislator_id = $1::uuid
     ${MN_DOCUMENT_SCOPE}
     ${MN_BILL_SCOPE}
     AND NOT EXISTS (
       SELECT 1 FROM evidence_relationships er
         JOIN evidence_items newer ON newer.id = er.from_evidence_id AND newer.membership_id = m.id
         JOIN source_documents next_doc ON next_doc.id = newer.source_document_id AND next_doc.jurisdiction_id = j.id
        WHERE (next_doc.session_id IS NULL OR next_doc.session_id = s.id)
          AND (next_doc.chamber_id IS NULL OR next_doc.chamber_id = seat.id)
          AND (newer.bill_id IS NULL OR EXISTS (
            SELECT 1 FROM bills replacement JOIN chambers origin ON origin.id = replacement.originating_chamber_id
             WHERE replacement.id = newer.bill_id AND replacement.session_id = s.id AND origin.jurisdiction_id = j.id
          ))
          AND ($2::timestamptz IS NULL OR GREATEST(er.created_at, newer.created_at, newer.published_at, next_doc.fetched_at) < $2::timestamptz)
          AND er.to_evidence_id = ei.id
          AND er.relation_kind = 'supersedes'
     )
     AND ($2::timestamptz IS NULL OR (
       sd.fetched_at < $2::timestamptz
       AND ei.created_at < $2::timestamptz
       AND (ei.published_at IS NULL OR ei.published_at < $2::timestamptz)
     ))
   ORDER BY COALESCE(ei.published_at, ei.created_at) DESC, ei.id DESC
   LIMIT $3
`;

// Keep the observation clock for unsupported records. A daily journal is
// affirmative evidence of publication, scoped by state, body, session, day
// and official source. House vote detail is a separate dynamic page, so use
// the original journal and require the exact printed page and both tallies.
// Legacy Senate imports attached a zero-byte placeholder to events. The
// duplicate PDF must carry the verified digest under the SAME URL and scope.
export const MN_JOURNAL_PROOFS = JSON.stringify(journalAvailability.documents);
const EMPTY_DOCUMENT_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
// A separate proof must match the exact original event and the reviewed database entry.
// It never changes the voting date, original page, membership, choice or motion.
export const MN_REVIEWED_ROLLS = JSON.stringify(reviewedRolls);
const MN_VOTE_CLOCK = `COALESCE((extra.proof->>'publicBy')::timestamptz, proof."publicBy",
  GREATEST(sd.fetched_at, mv.created_at, ve.created_at))`;

export const CANONICAL_MN_VOTES_SQL = `
  SELECT mv.id::text AS row_id,
         ve.is_passage,
         ve.vote_kind,
         ve.motion_text,
         ve.occurred_on::text AS occurred_on,
         mv.choice,
         sd.source_kind,
         COALESCE(extra.proof->>'url', proof.url, sd.source_url) AS source_url,
         COALESCE(extra.proof->>'sha', proof.sha, NULLIF(sd.content_sha256, '${EMPTY_DOCUMENT_SHA}')) AS source_sha256,
         ${MN_VOTE_CLOCK}::text AS usable_after,
         b.identifier AS bill_identifier,
         s.slug AS session_slug
    FROM member_votes mv
    JOIN memberships m ON m.id = mv.membership_id
    JOIN vote_events ve ON ve.id = mv.vote_event_id AND ve.session_id = m.session_id AND ve.chamber_id = m.chamber_id
    JOIN legislative_sessions s ON s.id = ve.session_id
    JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-mn'
    JOIN source_documents sd ON sd.id = ve.source_document_id AND sd.jurisdiction_id = j.id
    ${MN_MEMBER_SCOPE}
    LEFT JOIN bills b ON b.id = ve.bill_id
    LEFT JOIN jsonb_to_recordset($4::jsonb) AS proof(
       session text, chamber text, day date, url text, sha text, "publicBy" timestamptz, rolls jsonb
    ) ON proof.session = s.slug AND proof.chamber = seat.slug AND proof.day = ve.occurred_on
       AND sd.session_id = s.id AND sd.chamber_id = seat.id
       AND (sd.metadata->>'sourceSystem') = (ve.metadata->>'sourceSystem')
       AND (
         (sd.source_kind = 'senate_journal_pdf' AND seat.slug = 'senate'
          AND ve.metadata->>'sourceSystem' = 'mn_senate_journals' AND sd.source_url = proof.url
          AND (sd.content_sha256 = proof.sha OR (
            sd.content_sha256 = '${EMPTY_DOCUMENT_SHA}' AND sd.metadata->>'byteLength' = '0'
            AND EXISTS (SELECT 1 FROM source_documents pdf
              WHERE pdf.jurisdiction_id = j.id AND pdf.chamber_id = seat.id AND pdf.session_id = s.id
              AND pdf.source_kind = sd.source_kind AND pdf.source_url = proof.url AND pdf.content_sha256 = proof.sha)
          )))
         OR
         (sd.source_kind = 'house_vote_detail' AND seat.slug = 'house'
          AND ve.metadata->>'sourceSystem' = 'mn_house_chamber_voting'
          AND sd.source_url LIKE 'https://www.house.mn.gov/Votes/Details?SessionKey=' ||
            CASE s.slug WHEN '2021-2022' THEN '257' WHEN '2023-2024' THEN '300' WHEN '2025-2026' THEN '302' END ||
            '&BillNumber=%'
          AND regexp_replace(split_part(sd.source_url, 'BillNumber=', 2), '^([A-Z]+)0*', '\\1')
              = upper(regexp_replace(b.identifier, '[^a-zA-Z0-9]', '', 'g'))
          AND proof.rolls ? (ve.journal_page || ':' || ve.yea_count || ':' || ve.nay_count))
       )
    LEFT JOIN jsonb_to_recordset($5::jsonb) AS extra(
      key text, day date, page text, y int, n int, kind text, passage boolean,
      motion text, system text, docsystem text, url text, source text, sha text,
      session text, chamber text, bill text, roster text, proof jsonb
    ) ON ve.external_key=extra.key AND ve.occurred_on=extra.day
      AND s.slug=extra.session AND seat.slug=extra.chamber
      AND sd.session_id=s.id AND sd.chamber_id=seat.id
      AND sd.source_kind=extra.source AND sd.content_sha256=extra.sha AND sd.source_url=extra.url
      AND (sd.metadata->>'sourceSystem') IS NOT DISTINCT FROM extra.docsystem
      AND (ve.metadata->>'sourceSystem') IS NOT DISTINCT FROM extra.system
      AND b.identifier IS NOT DISTINCT FROM extra.bill
      AND ve.journal_page IS NOT DISTINCT FROM extra.page
      AND ve.yea_count=extra.y AND ve.nay_count=extra.n
      AND ve.vote_kind=extra.kind AND ve.is_passage=extra.passage
      AND encode(sha256(convert_to(ve.motion_text,'UTF8')),'hex')=extra.motion
      AND ve.metadata->'mnPublicationV1'=jsonb_build_object('proof',extra.proof,'roster',extra.roster)
      AND (extra.proof->>'type'<>'archived_journal' OR (
        proof.url = extra.proof->>'originalUrl' AND proof.sha=extra.proof->>'currentSha'
        AND (extra.proof->>'publicBy')::timestamptz < proof."publicBy"
      ))
   WHERE m.legislator_id = $1::uuid
     ${MN_BILL_SCOPE}
     AND (sd.session_id IS NULL OR sd.session_id = ve.session_id)
     AND (sd.chamber_id IS NULL OR sd.chamber_id = ve.chamber_id)
     AND ($2::timestamptz IS NULL OR (
       ve.occurred_on < ($2::timestamptz AT TIME ZONE 'UTC')::date
       AND ${MN_VOTE_CLOCK} < $2::timestamptz
     ))
   ORDER BY ve.occurred_on DESC, mv.id DESC
   LIMIT $3
`;

/**
 * Migration 0037 `senate_evidence_v` reader for extended Minnesota Senate
 * sources (raw committee/floor votes & motions, bill authorships, committee
 * testimony, press statements, election results, candidate questionnaires,
 * interest-group scorecards, district partisanship, and leadership/committee
 * roles). Excludes `member_votes` and `evidence_items` to avoid double-counting
 * records already read by CANONICAL_MN_VOTES_SQL and CANONICAL_MN_EVIDENCE_SQL.
 */
const MN_SENATE_ATTACHMENT_SCOPE = `
     AND NOT EXISTS (
       SELECT 1 FROM source_documents attached
        WHERE (attached.source_url = se.source_url OR attached.id = CASE
          WHEN se.source_table IN ('senate_raw_member_votes_v', 'senate_raw_vote_records_v', 'senate_author_journal_events')
           AND split_part(se.source_row, ':', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
          THEN split_part(se.source_row, ':', 1)::uuid END)
          AND (attached.jurisdiction_id <> j.id OR attached.session_id <> s.id
            OR (attached.chamber_id IS NOT NULL AND attached.chamber_id <> m.chamber_id))
     )`;

export const CANONICAL_MN_SENATE_EVIDENCE_V_SQL = `
  SELECT se.evidence_type,
         se.observed_on::text AS observed_on,
         se.observed_basis,
         se.value_text,
         se.value_numeric::text AS value_numeric,
         se.detail,
         se.source_table,
         se.source_row,
         se.source_url,
         COALESCE(sd_by_id.content_sha256, sd_by_url.content_sha256) AS source_sha256,
         b.identifier AS bill_identifier,
         s.slug AS session_slug
    FROM senate_evidence_v se
    JOIN memberships m ON m.id = se.membership_id
    JOIN legislative_sessions s ON s.id = m.session_id
    JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-mn'
    ${MN_MEMBER_SCOPE}
    LEFT JOIN bills b ON b.id = se.bill_id
    LEFT JOIN source_documents sd_by_id
      ON sd_by_id.jurisdiction_id = j.id
     AND se.source_table IN ('senate_raw_member_votes_v', 'senate_raw_vote_records_v', 'senate_author_journal_events')
     AND split_part(se.source_row, ':', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     AND sd_by_id.id = split_part(se.source_row, ':', 1)::uuid
    LEFT JOIN LATERAL (
      SELECT sd.content_sha256
        FROM source_documents sd
       WHERE sd.jurisdiction_id = j.id
         ${MN_DOCUMENT_SCOPE}
         AND se.source_url IS NOT NULL
         AND sd.source_url = se.source_url
       ORDER BY sd.fetched_at ASC, sd.id ASC
       LIMIT 1
    ) sd_by_url ON sd_by_id.id IS NULL
   WHERE m.legislator_id = $1::uuid
     ${MN_BILL_SCOPE}
     ${MN_SENATE_ATTACHMENT_SCOPE}
     AND se.source_table NOT IN ('member_votes', 'evidence_items')
     AND ($2::timestamptz IS NULL OR se.observed_on < ($2::timestamptz AT TIME ZONE 'UTC')::date)
   ORDER BY se.observed_on DESC NULLS LAST, se.source_table ASC, se.source_row ASC
   LIMIT $3
`;

/**
 * Migration 0040+ `senate_evidence_v` reader projecting native original-document
 * `se.source_sha256` across all 20 UNION ALL branches (scorecard snapshots, role
 * snapshots, questionnaires, elections, district partisanship, bill text captures,
 * statements, testimony, raw votes, and authorships), with fallback to source_documents.
 */
export const CANONICAL_MN_SENATE_EVIDENCE_V_WITH_SHA_SQL = `
  SELECT se.evidence_type,
         se.observed_on::text AS observed_on,
         se.observed_basis,
         se.value_text,
         se.value_numeric::text AS value_numeric,
         se.detail,
         se.source_table,
         se.source_row,
         se.source_url,
         COALESCE(se.source_sha256, sd_by_id.content_sha256, sd_by_url.content_sha256) AS source_sha256,
         b.identifier AS bill_identifier,
         s.slug AS session_slug
    FROM senate_evidence_v se
    JOIN memberships m ON m.id = se.membership_id
    JOIN legislative_sessions s ON s.id = m.session_id
    JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-mn'
    ${MN_MEMBER_SCOPE}
    LEFT JOIN bills b ON b.id = se.bill_id
    LEFT JOIN source_documents sd_by_id
      ON se.source_sha256 IS NULL
     AND sd_by_id.jurisdiction_id = j.id
     AND se.source_table IN ('senate_raw_member_votes_v', 'senate_raw_vote_records_v', 'senate_author_journal_events')
     AND split_part(se.source_row, ':', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     AND sd_by_id.id = split_part(se.source_row, ':', 1)::uuid
    LEFT JOIN LATERAL (
      SELECT sd.content_sha256
        FROM source_documents sd
       WHERE sd.jurisdiction_id = j.id
         ${MN_DOCUMENT_SCOPE}
         AND se.source_url IS NOT NULL
         AND sd.source_url = se.source_url
       ORDER BY sd.fetched_at ASC, sd.id ASC
       LIMIT 1
    ) sd_by_url ON se.source_sha256 IS NULL AND sd_by_id.id IS NULL
   WHERE m.legislator_id = $1::uuid
     ${MN_BILL_SCOPE}
     ${MN_SENATE_ATTACHMENT_SCOPE}
     AND se.source_table NOT IN ('member_votes', 'evidence_items')
     AND ($2::timestamptz IS NULL OR se.observed_on < ($2::timestamptz AT TIME ZONE 'UTC')::date)
   ORDER BY se.observed_on DESC NULLS LAST, se.source_table ASC, se.source_row ASC
   LIMIT $3
`;

type CanonicalEvidenceDbRow = {
  row_id: string;
  evidence_kind: string;
  stance: string | null;
  claim: string;
  excerpt: string | null;
  source_kind: string;
  source_url: string;
  source_sha256: string | null;
  usable_after: string | null;
  bill_identifier: string | null;
  session_slug: string | null;
  subtype: string | null;
};

type CanonicalVoteDbRow = {
  row_id: string;
  is_passage: boolean;
  vote_kind: string;
  motion_text: string;
  occurred_on: string;
  choice: 'yea' | 'nay' | 'other';
  source_kind: string;
  source_url: string;
  source_sha256: string | null;
  usable_after: string | null;
  bill_identifier: string | null;
  session_slug: string | null;
};

type SenateEvidenceViewRow = {
  evidence_type: string;
  observed_on: string | null;
  observed_basis: string | null;
  value_text: string | null;
  value_numeric: string | null;
  detail: string | null;
  source_table: string;
  source_row: string;
  source_url: string | null;
  source_sha256: string | null;
  bill_identifier: string | null;
  session_slug: string | null;
};

function classifyCanonicalEvidenceFamily(row: Pick<CanonicalEvidenceDbRow, 'source_kind' | 'subtype' | 'evidence_kind'>): UnifiedMinnesotaEvidenceFamily {
  const combined = `${row.source_kind} ${row.subtype ?? ''}`;
  if (FINANCE_KIND.test(combined)) return 'campaign_finance';
  if (QUESTIONNAIRE_KIND.test(combined)) return 'questionnaire_scorecard';
  if (TESTIMONY_ROLE_KIND.test(combined)) return 'testimony_role';
  if (WEBSITE_KIND.test(combined)) return 'website';
  if (row.subtype === 'committee_rollcall') return 'committee_vote';
  if (row.subtype === 'bill_authorship' || row.source_kind === 'revisor_authorship') return 'authorship';
  if (row.evidence_kind === 'direct_statement' || row.evidence_kind === 'related_statement' || row.source_kind === 'member_primary_article') {
    return 'statement';
  }
  return 'context';
}

export function classifySenateEvidenceViewFamily(evidenceType: string): UnifiedMinnesotaEvidenceFamily {
  if (evidenceType === 'official_floor_vote' || evidenceType === 'raw_floor_vote' || evidenceType === 'raw_floor_motion') {
    return 'floor_vote';
  }
  if (evidenceType === 'committee_vote' || evidenceType === 'committee_motion') {
    return 'committee_vote';
  }
  if (evidenceType.startsWith('bill_') && evidenceType.includes('author')) {
    return 'authorship';
  }
  if (evidenceType.startsWith('press_statement') || evidenceType === 'durable_public_text') {
    return 'statement';
  }
  if (evidenceType === 'candidate_website_text') {
    return 'website';
  }
  if (evidenceType === 'candidate_questionnaire' || evidenceType.startsWith('scorecard_')) {
    return 'questionnaire_scorecard';
  }
  if (evidenceType === 'committee_testimony' || evidenceType === 'leadership_role' || evidenceType === 'committee_role') {
    return 'testimony_role';
  }
  return 'context';
}

function deduplicateAndSortRecords(records: readonly UnifiedMinnesotaEvidenceRecord[]): UnifiedMinnesotaEvidenceRecord[] {
  const seen = new Map<string, UnifiedMinnesotaEvidenceRecord>();
  for (const record of records) {
    if (!seen.has(record.key)) seen.set(record.key, record);
  }
  return [...seen.values()].sort((a, b) => {
    const ta = parseInstant(a.usableAfter) ?? 0;
    const tb = parseInstant(b.usableAfter) ?? 0;
    if (tb !== ta) return tb - ta;
    return a.key.localeCompare(b.key);
  });
}

export function summarizeUnifiedMinnesotaEvidence(
  records: readonly UnifiedMinnesotaEvidenceRecord[],
  maxRecent = 16,
): UnifiedMinnesotaEvidenceSummary {
  const deduped = deduplicateAndSortRecords(records);
  const countsByFamily = emptyCounts();
  let canonicalDbCount = 0;
  let verifiedReceiptCount = 0;
  let latestMs: number | null = null;

  for (const record of deduped) {
    countsByFamily[record.family] += 1;
    if (record.origin === 'canonical_db') canonicalDbCount += 1;
    else verifiedReceiptCount += 1;
    const at = parseInstant(record.usableAfter);
    if (at !== null && (latestMs === null || at > latestMs)) latestMs = at;
  }

  const latestUsableAfter = latestMs !== null ? new Date(latestMs).toISOString() : null;
  const digestPayload = deduped.map((r) => `${r.key}|${r.family}|${r.sourceSha256 ?? ''}|${r.usableAfter ?? ''}`).join('\n');
  const coverageDigestSha256 = createHash('sha256').update(digestPayload).digest('hex');

  return {
    contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
    total: deduped.length,
    canonicalDbCount,
    verifiedReceiptCount,
    countsByFamily,
    latestUsableAfter,
    coverageDigestSha256,
    recentRecords: deduped.slice(0, Math.max(0, maxRecent)),
  };
}

function toForecastEvidenceItem(record: UnifiedMinnesotaEvidenceRecord): UnifiedForecastEvidenceItem {
  return {
    key: record.key,
    family: record.family,
    origin: record.origin,
    billIdentifier: record.billIdentifier,
    choice: record.choice,
    stance: record.stance,
    usableAfter: record.usableAfter,
    gamblingRelated: record.gamblingRelated,
    sourceSha256: record.sourceSha256,
  };
}

export function toCoverageDigest(summary: UnifiedMinnesotaEvidenceSummary): UnifiedEvidenceCoverageDigest {
  const top = summary.recentRecords.slice(0, 25);
  return {
    contractVersion: summary.contractVersion,
    total: summary.total,
    canonicalDbCount: summary.canonicalDbCount,
    verifiedReceiptCount: summary.verifiedReceiptCount,
    countsByFamily: summary.countsByFamily,
    latestUsableAfter: summary.latestUsableAfter,
    coverageDigestSha256: summary.coverageDigestSha256,
    topRecordKeys: top.slice(0, 20).map((r) => r.key),
    items: top.map(toForecastEvidenceItem),
  };
}

export interface UnifiedEvidenceFilterOptions {
  family?: string;
  origin?: string;
  gamblingOnly?: boolean;
  query?: string;
  page?: number;
  pageSize?: number;
}

export interface FilteredUnifiedMinnesotaEvidence {
  family: UnifiedMinnesotaEvidenceFamily | 'all';
  origin: 'canonical_db' | 'verified_receipt' | 'all';
  gamblingOnly: boolean;
  query: string;
  total: number;
  page: number;
  pageCount: number;
  offset: number;
  rows: UnifiedMinnesotaEvidenceRecord[];
}

/**
 * Pure, fail-closed filter and paginator for the Stage 2 Unified Evidence
 * explorer UI (used by Legislator Evidence Library and Preseason profiles).
 */
export function filterUnifiedMinnesotaEvidence(
  records: readonly UnifiedMinnesotaEvidenceRecord[],
  options: UnifiedEvidenceFilterOptions = {},
): FilteredUnifiedMinnesotaEvidence {
  const allowedFamilies = new Set<string>(UNIFIED_MN_EVIDENCE_FAMILIES);
  const family: UnifiedMinnesotaEvidenceFamily | 'all' =
    options.family && allowedFamilies.has(options.family)
      ? (options.family as UnifiedMinnesotaEvidenceFamily)
      : 'all';
  const origin: 'canonical_db' | 'verified_receipt' | 'all' =
    options.origin === 'canonical_db' || options.origin === 'verified_receipt'
      ? options.origin
      : 'all';
  const gamblingOnly = Boolean(options.gamblingOnly);
  const query = (options.query ?? '').trim().slice(0, 120);
  const qLower = query.toLowerCase();
  const billQuery = normalizeMinnesotaBillIdentifier(qLower);

  const filtered = records.filter((r) => {
    if (family !== 'all' && r.family !== family) return false;
    if (origin !== 'all' && r.origin !== origin) return false;
    if (gamblingOnly && !r.gamblingRelated) return false;
    if (qLower) {
      const haystack = `${r.label} ${r.excerpt ?? ''} ${r.billIdentifier ?? ''} ${r.sessionSlug ?? ''} ${r.family}`.toLowerCase();
      if (!haystack.includes(qLower) && !(billQuery &&
          recordBills(r).some((bill) => bill.includes(billQuery)))) return false;
    }
    return true;
  });

  const pageSize = Math.min(100, Math.max(1, Math.trunc(options.pageSize ?? 20)));
  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const rawPage = Number.isFinite(options.page) ? Math.trunc(options.page as number) : 1;
  const page = Math.min(pageCount, Math.max(1, rawPage));
  const offset = (page - 1) * pageSize;

  return {
    family,
    origin,
    gamblingOnly,
    query,
    total,
    page,
    pageCount,
    offset,
    rows: filtered.slice(offset, offset + pageSize),
  };
}

export function normalizeMinnesotaBillIdentifier(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Normalized identifiers of every bill a record belongs to. */
export function recordBills(record: { billIdentifier: string | null; billIdentifiers?: string[] }): string[] {
  return (record.billIdentifiers ?? (record.billIdentifier ? [record.billIdentifier] : []))
    .map(normalizeMinnesotaBillIdentifier);
}

/** Bill numbers restart every session, so a session filter excludes undated matches too. */
export function matchesBill(
  record: { billIdentifier: string | null; billIdentifiers?: string[]; sessionSlug: string | null },
  bill: string | null | undefined, sessionSlug?: string | null,
): boolean {
  if (bill && !recordBills(record).includes(normalizeMinnesotaBillIdentifier(bill))) return false;
  return !sessionSlug || record.sessionSlug?.toLowerCase() === sessionSlug.toLowerCase();
}

function sessionSlugForYear(year: number): string {
  return year >= 2025 ? '2025-2026' : year >= 2023 ? '2023-2024' : '2021-2022';
}

/**
 * Bill-level Stage 2 lookup across all verified Minnesota receipt sets
 * (rolls, committee votes, authorships, and hearing statements), scoped
 * by session and optional historical cutoff so cross-session bill numbers
 * (e.g. 2023-2024 HF2000 vs 2025-2026 HF2000) never collide.
 */
export function readVerifiedMinnesotaBillReceipts(
  billIdentifier: string,
  options: { sessionSlug?: string | null; asOf?: string } = {},
) {
  const target = normalizeMinnesotaBillIdentifier(billIdentifier);
  const cutoff = parseCutoffInstant(options.asOf);
  const sessionFilter = options.sessionSlug?.trim() || null;
  const empty = {
    billIdentifier: target,
    sessionSlug: sessionFilter,
    billContext: [] as ContextRow[],
    rolls: [] as ReturnType<typeof readVerifiedMinnesotaGamblingReceipts>['rolls'],
    journalProofs: [] as VerifiedMinnesotaCorpusJournalProof[],
    authoredSessions: [] as string[],
    hearingStatementCount: 0,
    recoveredMinuteDocuments: [] as Array<{
      committeeName: string;
      hearingDate: string;
      sessionSlug: string;
      sourceUrl: string;
      contentSha256: string;
    }>,
    houseCommitteeRolls: [] as Array<{
      rollKey: string;
      session: string;
      committeeName: string;
      meetingOn: string | null;
      postedOn: string | null;
      billIdentifiers: string[];
      amendment: string | null;
      motion: string;
      outcome: string | null;
      printedAyes: number | null;
      printedNays: number | null;
      ballotCount: number;
      sourceUrl: string;
      sourceSha256: string;
    }>,
  };
  if (!target || !cutoff.valid) {
    return empty;
  }
  const asOfMs = cutoff.ms;
  const matchesSession = (session: string | null | undefined) =>
    !sessionFilter || session === sessionFilter;

  const gambling = readVerifiedMinnesotaGamblingReceipts({ limit: 500 });
  const rolls = gambling.rolls.filter(
    (r) =>
      normalizeMinnesotaBillIdentifier(r.bill) === target &&
      matchesSession(r.session) &&
      isAvailableAsOf(toIsoDateFloor(r.date), asOfMs),
  );
  const journalProofs = ALL_CORPUS_JOURNAL_PROOFS.filter(
    (p) =>
      normalizeMinnesotaBillIdentifier(p.billIdentifier) === target &&
      matchesSession(p.session) &&
      isAvailableAsOf(toIsoDateFloor(p.day), asOfMs),
  );
  const authoredSessions = [...new Set([
    ...AUTHORSHIP_RECEIPT_SETS
      .filter(
        (b) =>
          normalizeMinnesotaBillIdentifier(b.identifier) === target &&
          matchesSession(b.session) &&
          isAvailableAsOf(parseInstant(b.captured) !== null ? new Date(Date.parse(b.captured)).toISOString() : null, asOfMs),
      )
      .map((b) => b.session),
    ...authorshipOriginals.events
      .filter(
        (e) =>
          normalizeMinnesotaBillIdentifier(e.bill) === target &&
          matchesSession(authorshipOriginals.session) &&
          isAvailableAsOf(toIsoDateFloor(e.date), asOfMs),
      )
      .map(() => authorshipOriginals.session),
    ...senateSportsBettingAuthorships.actions
      .filter(
        (a) =>
          normalizeMinnesotaBillIdentifier(a.identifier) === target &&
          matchesSession(a.session) &&
          isAvailableAsOf(toIsoDateFloor(a.day), asOfMs),
      )
      .map((a) => a.session),
  ])].sort();
  const hearingStatementCount =
    normalizeMinnesotaBillIdentifier(sf757HearingStatement.bill) === target &&
    matchesSession(sf757HearingStatement.session) &&
    isAvailableAsOf(toIsoDateFloor(sf757HearingStatement.eventDate), asOfMs)
      ? 1
      : 0;

  const billPrefix = target.slice(0, 2);
  const billDigits = target.slice(2);
  const billPattern =
    (billPrefix === 'SF' || billPrefix === 'HF') && /^\d+$/.test(billDigits)
      ? new RegExp(`\\b${billPrefix[0]}\\.?\\s*${billPrefix[1]}\\.?\\s*0*${billDigits}\\b`, 'i')
      : null;
  const recoveredMinuteDocuments = billPattern
    ? senateMinuteGapRecovery.documents
        .filter((doc) => {
          const docSession = sessionSlugForYear(doc.year);
          return (
            billPattern.test(doc.rawText) &&
            matchesSession(docSession) &&
            isAvailableAsOf(toIsoDateFloor(doc.hearingDate), asOfMs)
          );
        })
        .map((doc) => ({
          committeeName: doc.committeeName,
          hearingDate: doc.hearingDate,
          sessionSlug: sessionSlugForYear(doc.year),
          sourceUrl: doc.sourceUrl,
          contentSha256: doc.contentSha256,
        }))
    : [];

  const seenHouseCommitteeKeys = new Set<string>();
  const houseCommitteeRolls: typeof empty.houseCommitteeRolls = reconciledHouseRolls
    .filter((roll) => {
      const isVerified = Boolean(
        roll.tallyVerified || (roll as { ballotExtractionVerified?: boolean }).ballotExtractionVerified,
      );
      if (!isVerified || roll.quarantined || seenHouseCommitteeKeys.has(roll.rollKey)) return false;
      if (!matchesSession(roll.session)) return false;
      const matchesBill = (roll.billIdentifiers ?? []).some(
        (b) => normalizeMinnesotaBillIdentifier(b) === target,
      );
      if (!matchesBill) return false;
      const avail = roll.postedOn ? toIsoDateFloor(roll.postedOn) : null;
      if (!isAvailableAsOf(avail, asOfMs)) return false;
      seenHouseCommitteeKeys.add(roll.rollKey);
      return true;
    })
    .map((roll) => ({
      rollKey: roll.rollKey,
      session: roll.session,
      committeeName: roll.committeeName,
      meetingOn: roll.meetingOn ?? null,
      postedOn: roll.postedOn ?? null,
      billIdentifiers: [...(roll.billIdentifiers ?? [])],
      amendment: roll.amendment ?? null,
      motion: roll.motion,
      outcome: roll.outcome ?? null,
      printedAyes: roll.printedTally?.ayes ?? null,
      printedNays: roll.printedTally?.nays ?? null,
      ballotCount: roll.ballots.length,
      sourceUrl: `${roll.sourceUrl}#page=${roll.pdfPage}`,
      sourceSha256: roll.sourceSha256,
    }));

  const wave20261230 = getMnStage1Wave20261230Index();
  for (const roll of wave20261230.committeeRollsByBill.get(target) ?? []) {
    if (seenHouseCommitteeKeys.has(roll.rollKey)) continue;
    if (!matchesSession(roll.session)) continue;
    if (!isAvailableAsOf(roll.usableAfter, asOfMs)) continue;
    seenHouseCommitteeKeys.add(roll.rollKey);
    houseCommitteeRolls.push({
      rollKey: roll.rollKey,
      session: roll.session,
      committeeName: roll.committeeName,
      meetingOn: roll.meetingOn,
      postedOn: roll.postedOn,
      billIdentifiers: [...roll.billIdentifiers],
      amendment: roll.amendment,
      motion: roll.motion,
      outcome: roll.outcome,
      printedAyes: roll.printedAyes,
      printedNays: roll.printedNays,
      ballotCount: roll.ballotCount,
      sourceUrl: roll.sourceUrl,
      sourceSha256: roll.sourceSha256,
    });
  }

  return {
    billIdentifier: target,
    sessionSlug: sessionFilter,
    billContext: bundledBillContext(sessionFilter ?? '', target, asOfMs),
    rolls,
    journalProofs,
    authoredSessions,
    hearingStatementCount,
    recoveredMinuteDocuments,
    houseCommitteeRolls,
  };
}

let cachedStage2ReadinessSummary: {
  contractVersion: typeof UNIFIED_MN_EVIDENCE_CONTRACT_VERSION;
  projectedSeatsTotal: number;
  projectedSeatsWithBridgedEvidence: number;
  projectedSeatsWithLiveCfb20252026: number;
  totalBridgedRecordsAcross201: number;
  countsByFamilyAcross201: Record<UnifiedMinnesotaEvidenceFamily, number>;
  cfb20252026Committees: number;
  cfb20252026GeneratedAt: string;
  certifiedRecountsResolved: number;
  incomingMembersCovered: number;
  corpusJournalProofsCount: number;
  questionnaireCatalogSources: number;
  scorecardCatalogSources: number;
  senatePressCatalogSources: number;
  issueFinanceObservationSources: number;
  issuePacAttestations: number;
} | null = null;

/**
 * Pure Stage 2 readiness summary across all 201 projected 2027 Minnesota seats
 * and verified file-backed receipt bridges (cached per process, read-only).
 */
export function readMinnesotaStage2ReadinessSummary() {
  if (cachedStage2ReadinessSummary) return cachedStage2ReadinessSummary;
  const roster = previewRoster();
  const countsByFamilyAcross201 = emptyCounts();
  let projectedSeatsWithBridgedEvidence = 0;
  let projectedSeatsWithLiveCfb20252026 = 0;
  let totalBridgedRecordsAcross201 = 0;

  for (const member of roster) {
    const records = readVerifiedMinnesotaReceiptBridge(member.lrlId, { memberName: member.name });
    if (records.length > 0) projectedSeatsWithBridgedEvidence += 1;
    if (records.some((r) => r.key.startsWith('receipt:cfb-2025-26:'))) projectedSeatsWithLiveCfb20252026 += 1;
    totalBridgedRecordsAcross201 += records.length;
    for (const r of records) {
      countsByFamilyAcross201[r.family] += 1;
    }
  }

  cachedStage2ReadinessSummary = {
    contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
    projectedSeatsTotal: roster.length,
    projectedSeatsWithBridgedEvidence,
    projectedSeatsWithLiveCfb20252026,
    totalBridgedRecordsAcross201,
    countsByFamilyAcross201,
    cfb20252026Committees: cfb20252026Snapshot.candidates.length,
    cfb20252026GeneratedAt: cfb20252026Snapshot.generatedAt,
    certifiedRecountsResolved: mn2027IncomingSupplement.summary.certifiedRecountSeatsResolved,
    incomingMembersCovered: mn2027IncomingSupplement.summary.cumulative2027IncomingMembersCovered,
    corpusJournalProofsCount: ALL_CORPUS_JOURNAL_PROOFS.length,
    questionnaireCatalogSources: senateQuestionnaireSources.sources.length,
    scorecardCatalogSources: senateScorecardSources.sources.length,
    senatePressCatalogSources: Array.isArray(senatePressSources) ? senatePressSources.length : 0,
    issueFinanceObservationSources: cfbIssueFinanceManifest.sources.length,
    issuePacAttestations: cfbIssuePacAttestations.candidates.length,
  };
  return cachedStage2ReadinessSummary;
}

function collectMemberRecords(
  input: { lrlId: string | null; memberName?: string | null },
  asOf: string | null,
  evRows: CanonicalEvidenceDbRow[],
  voteRows: CanonicalVoteDbRow[],
  senateRows: SenateEvidenceViewRow[],
): UnifiedMinnesotaEvidenceRecord[] {
  const records: UnifiedMinnesotaEvidenceRecord[] = [];
  for (const row of evRows) {
    records.push({
      key: `db:evidence:${row.row_id}`,
      family: classifyCanonicalEvidenceFamily(row),
      origin: 'canonical_db',
      lrlId: input.lrlId,
      billIdentifier: row.bill_identifier,
      sessionSlug: row.session_slug,
      label: row.claim,
      excerpt: row.excerpt,
      choice: null,
      stance: row.stance,
      sourceUrl: row.source_url,
      sourceSha256: row.source_sha256,
      usableAfter: row.usable_after ? new Date(row.usable_after).toISOString() : null,
      gamblingRelated: GAMBLING_TEXT.test(`${row.claim} ${row.excerpt ?? ''}`),
    });
  }

  for (const row of voteRows) {
    const isCommittee = row.source_kind.toLowerCase().includes('committee');
    records.push({
      key: `db:vote:${row.row_id}`,
      family: isCommittee ? 'committee_vote' : 'floor_vote',
      origin: 'canonical_db',
      lrlId: input.lrlId,
      billIdentifier: row.bill_identifier,
      sessionSlug: row.session_slug,
      label: row.bill_identifier ? `${row.bill_identifier}: ${row.motion_text}` : row.motion_text,
      excerpt: `${row.occurred_on} · ${row.choice.toUpperCase()}`,
      choice: row.choice,
      stance: null,
      sourceUrl: row.source_url,
      sourceSha256: row.source_sha256,
      usableAfter: row.usable_after ? new Date(row.usable_after).toISOString() : null,
      gamblingRelated: GAMBLING_TEXT.test(row.motion_text),
    });
  }

  for (const row of senateRows) {
    const family = classifySenateEvidenceViewFamily(row.evidence_type);
    const labelType = row.evidence_type.replaceAll('_', ' ');
    const label = row.bill_identifier
      ? `${row.bill_identifier} · ${labelType}${row.detail ? ` (${row.detail})` : ''}`
      : `${labelType}${row.detail ? ` · ${row.detail}` : ''}`;
    const excerptParts = [
      row.value_text ? row.value_text.slice(0, 220) : null,
      row.value_numeric ? `value: ${row.value_numeric}` : null,
    ].filter(Boolean);
    const isVote = family === 'floor_vote' || family === 'committee_vote';
    records.push({
      key: `db:senate_v:${row.evidence_type}:${row.source_table}:${row.source_row}`,
      family,
      origin: 'canonical_db',
      lrlId: input.lrlId,
      billIdentifier: row.bill_identifier,
      sessionSlug: row.session_slug,
      label,
      excerpt: excerptParts.length ? excerptParts.join(' · ') : null,
      choice: isVote ? normalizeChoice(row.value_text) : null,
      stance: null,
      sourceUrl: row.source_url ?? '',
      sourceSha256: row.source_sha256 ?? null,
      usableAfter: row.observed_on ? toIsoDateFloor(row.observed_on) : null,
      gamblingRelated: GAMBLING_TEXT.test(`${label} ${row.value_text ?? ''}`),
    });
  }

  if (input.lrlId) {
    records.push(...readVerifiedMinnesotaReceiptBridge(input.lrlId, { asOf: asOf ?? undefined, memberName: input.memberName }));
  }

  const before = asOf ? Date.parse(asOf) : null;
  return records.filter((record) => isAvailableAsOf(record.usableAfter, before));
}

/**
 * Single Stage 2 Minnesota evidence reader shared by UI presentation (legislator
 * profiles, gambling views, issue dossiers, committee votes, compare, API) and
 * forecasting shadow/accessor paths.
 */
export async function loadMinnesotaUnifiedMemberEvidence(
  db: Queryable,
  input: {
    legislatorId: string;
    lrlId: string | null;
    memberName?: string | null;
    asOf?: string;
    limit?: number;
    maxRecent?: number;
    // A single member's searchable ledger must be filtered before it is paged.
    // Bounded profile previews remain the default.
    completeLedger?: boolean;
  },
): Promise<UnifiedMinnesotaEvidenceSummary> {
  const cutoff = parseCutoffInstant(input.asOf);
  if (!cutoff.valid) {
    return summarizeUnifiedMinnesotaEvidence([], 0);
  }
  const limit = Math.min(25000, Math.max(1, input.limit ?? 10000));
  const asOf = cutoff.ms !== null ? new Date(cutoff.ms).toISOString() : null;

  const viewCheck = await db.query<{ has_senate_v: boolean; has_source_sha256: boolean; target_valid: boolean }>(`
    SELECT (to_regclass('senate_evidence_v') IS NOT NULL) AS has_senate_v,
           EXISTS (
             SELECT 1
               FROM pg_attribute
              WHERE attrelid = to_regclass('senate_evidence_v')
                AND attname = 'source_sha256'
                AND NOT attisdropped
           ) AS has_source_sha256,
           EXISTS (SELECT 1
             ${MN_REQUEST_SCOPE}
             WHERE l.id = $1::uuid AND ($2::text IS NULL OR l.external_key = 'lrl:' || $2)
           ) AS target_valid
  `, [input.legislatorId, input.lrlId]);
  if (viewCheck.rows[0]?.target_valid === false) return summarizeUnifiedMinnesotaEvidence([], 0);
  const hasSenateView = Boolean(viewCheck.rows[0]?.has_senate_v);
  const senateViewSql = viewCheck.rows[0]?.has_source_sha256
    ? CANONICAL_MN_SENATE_EVIDENCE_V_WITH_SHA_SQL
    : CANONICAL_MN_SENATE_EVIDENCE_V_SQL;

  const fetchLimit = input.completeLedger ? null : limit + 1;
  const [evidenceRes, votesRes, senateViewRes] = await Promise.all([
    db.query<CanonicalEvidenceDbRow>(CANONICAL_MN_EVIDENCE_SQL, [input.legislatorId, asOf, fetchLimit]),
    db.query<CanonicalVoteDbRow>(CANONICAL_MN_VOTES_SQL, [input.legislatorId, asOf, fetchLimit, MN_JOURNAL_PROOFS, MN_REVIEWED_ROLLS]),
    hasSenateView
      ? db.query<SenateEvidenceViewRow>(senateViewSql, [input.legislatorId, asOf, fetchLimit])
      : Promise.resolve({ rows: [] as SenateEvidenceViewRow[] }),
  ]);

  const evTruncated = !input.completeLedger && evidenceRes.rows.length > limit;
  const votesTruncated = !input.completeLedger && votesRes.rows.length > limit;
  const senateTruncated = !input.completeLedger && senateViewRes.rows.length > limit;
  const evRows = evTruncated ? evidenceRes.rows.slice(0, limit) : evidenceRes.rows;
  const voteRows = votesTruncated ? votesRes.rows.slice(0, limit) : votesRes.rows;
  const senateRows = senateTruncated ? senateViewRes.rows.slice(0, limit) : senateViewRes.rows;

  const merged = collectMemberRecords(input, asOf, evRows, voteRows, senateRows);
  const stored = input.lrlId
    ? await storedMemberReceipts(db, 'us-mn', 'lrl:' + input.lrlId, asOf ? Date.parse(asOf) : null, merged)
    : null;
  const records = stored?.records ?? merged;
  const summary = summarizeUnifiedMinnesotaEvidence(records, input.completeLedger ? records.length : input.maxRecent ?? 16);
  const canonicalFetchedCount = summary.canonicalDbCount;
  const truncated = evTruncated || votesTruncated || senateTruncated;

  let canonicalTotalCount = canonicalFetchedCount;
  if (truncated) {
    // Count the identical admitted set when a per-source page is truncated.
    const exact = (sql: string, needed: boolean, observed: number) => needed
      ? db.query<{ c: number }>(`SELECT count(*)::int AS c FROM (${sql}) admitted`,
          sql === CANONICAL_MN_VOTES_SQL ? [input.legislatorId, asOf, null, MN_JOURNAL_PROOFS, MN_REVIEWED_ROLLS] :
            [input.legislatorId, asOf, null])
      : Promise.resolve({ rows: [{ c: observed }] });
    const evExact = await exact(CANONICAL_MN_EVIDENCE_SQL, evTruncated, evRows.length);
    const votesExact = await exact(CANONICAL_MN_VOTES_SQL, votesTruncated, voteRows.length);
    const senateExact = await exact(senateViewSql, senateTruncated, senateRows.length);
    const extraCanonical =
      Math.max(0, (evExact.rows[0]?.c ?? evRows.length) - evRows.length) +
      Math.max(0, (votesExact.rows[0]?.c ?? voteRows.length) - voteRows.length) +
      Math.max(0, (senateExact.rows[0]?.c ?? senateRows.length) - senateRows.length);
    canonicalTotalCount = canonicalFetchedCount + extraCanonical;
  }

  return {
    ...summary,
    ...(stored ? { stage2Receipts: stored.origin } : {}),
    total: canonicalTotalCount + summary.verifiedReceiptCount,
    canonicalDbCount: canonicalTotalCount,
    truncated,
    canonicalTotalCount,
    canonicalFetchedCount,
    maxReturnedCanonicalRows: input.completeLedger ? canonicalFetchedCount : limit,
  };
}

/**
 * Batch loader for forecasting runtime / shadow capture: maps each Minnesota
 * membership UUID to its strictly as-of-filtered Stage 2 evidence coverage digest
 * spanning canonical DB tables, `senate_evidence_v`, and all bridged verified receipts.
 */
export async function loadMinnesotaUnifiedEvidenceCoverageForMemberships(
  client: Pick<PoolClient, 'query'>,
  membershipIds: readonly string[],
  asOf: string,
  options: { maxItems?: number; forecastBill?: { billIdentifier: string; sessionSlug: string } } = {},
): Promise<Map<string, UnifiedEvidenceCoverageDigest>> {
  const result = new Map<string, UnifiedEvidenceCoverageDigest>();
  if (membershipIds.length === 0) return result;
  const cutoff = parseCutoffInstant(asOf);
  if (!cutoff.valid || cutoff.ms === null) return result;
  asOf = new Date(cutoff.ms).toISOString();
  const maxItems = Math.min(500, Math.max(1, options.maxItems ?? 50));

  const schemaCheck = await client.query<{ ready: boolean; has_senate_v: boolean; has_source_sha256: boolean }>(
    `SELECT (to_regclass('legislators') IS NOT NULL AND to_regclass('jurisdictions') IS NOT NULL) AS ready,
            (to_regclass('senate_evidence_v') IS NOT NULL) AS has_senate_v,
            EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('senate_evidence_v')
              AND attname = 'source_sha256' AND NOT attisdropped) AS has_source_sha256`,
  );
  if (!schemaCheck.rows[0]?.ready) return result;
  const hasSenateView = Boolean(schemaCheck.rows[0]?.has_senate_v);

  const identityRes = await client.query<{
    membership_id: string;
    legislator_id: string;
    member_name: string | null;
    external_key: string;
  }>(`
    SELECT m.id::text AS membership_id,
           l.id::text AS legislator_id,
           l.name AS member_name,
           l.external_key
      ${MN_REQUEST_SCOPE}
     WHERE m.id = ANY($1::uuid[])
  `, [membershipIds]);
  if (identityRes.rows.length === 0) return result;

  const billContext = options.forecastBill
    ? await loadBillContext(client, options.forecastBill.sessionSlug, options.forecastBill.billIdentifier, cutoff.ms) : [];
  // Run the same predicates and record conversion for profile and batch.
  // Chunk by legislator to bound working memory even for full chambers.
  const senateSql = schemaCheck.rows[0]?.has_source_sha256
    ? CANONICAL_MN_SENATE_EVIDENCE_V_WITH_SHA_SQL
    : CANONICAL_MN_SENATE_EVIDENCE_V_SQL;
  for (let start = 0; start < identityRes.rows.length; start += 12) {
    const targets = identityRes.rows.slice(start, start + 12);
    const ids = [...new Set(targets.map((target) => target.legislator_id))];
    const group = async <T extends Record<string, unknown>>(memberSql: string) => {
      const grouped = new Map<string, T[]>();
      const sql = memberSql.replace('SELECT ', 'SELECT m.legislator_id::text AS actor_id, ')
        .replace('m.legislator_id = $1::uuid', 'm.legislator_id = ANY($1::uuid[])');
      const params = memberSql === CANONICAL_MN_VOTES_SQL
        ? [ids, asOf, null, MN_JOURNAL_PROOFS, MN_REVIEWED_ROLLS] : [ids, asOf, null];
      const { rows } = await client.query<T & { actor_id: string }>(sql, params);
      for (const row of rows) {
        const list = grouped.get(row.actor_id) ?? [];
        list.push(row);
        grouped.set(row.actor_id, list);
      }
      return grouped;
    };
    const evidence = await group<CanonicalEvidenceDbRow>(CANONICAL_MN_EVIDENCE_SQL);
    const votes = await group<CanonicalVoteDbRow>(CANONICAL_MN_VOTES_SQL);
    const senate = hasSenateView ? await group<SenateEvidenceViewRow>(senateSql) : null;
    const subjects = [...new Set(targets.flatMap((target) => {
      const lrlId = extractLrlId(target.external_key);
      return lrlId ? ['lrl:' + lrlId] : [];
    }))];
    const { bySubject, origin } = await loadStage2Receipts<UnifiedMinnesotaEvidenceRecord>(
      client, 'us-mn', 'members', subjects, cutoff.ms, () => []);
    for (const row of targets) {
      const id = row.legislator_id;
      const lrlId = extractLrlId(row.external_key);
      const collected = collectMemberRecords(
        { lrlId, memberName: row.member_name }, asOf,
        evidence.get(id) ?? [], votes.get(id) ?? [], senate?.get(id) ?? [],
      );
      const records = lrlId ? await loadMemberContext(client, 'us-mn',
        replaceWaveReceipts(collected, bySubject.get('lrl:' + lrlId)!, origin), cutoff.ms) : collected;
      const summary = summarizeUnifiedMinnesotaEvidence(records, maxItems);
      result.set(row.membership_id, {
        ...toCoverageDigest(summary),
        stage2Receipts: origin,
        items: summary.recentRecords.map(toForecastEvidenceItem),
        ...(options.forecastBill ? { forecastBill: {
          ...options.forecastBill, billContext, servesProbabilityWeights: false as const,
          records: deduplicateAndSortRecords(records.filter((r) =>
            matchesBill(r, options.forecastBill!.billIdentifier, options.forecastBill!.sessionSlug)))
            .map(toForecastEvidenceItem),
        } } : {}),
      });
    }
  }

  return result;
}

export interface PaginatedMinnesotaForecastEvidencePage {
  billContext?: ContextRow[];
  contractVersion: typeof UNIFIED_MN_EVIDENCE_CONTRACT_VERSION;
  jurisdiction: 'us-mn';
  membershipId: string;
  legislatorId: string | null;
  lrlId: string | null;
  asOf: string;
  family: UnifiedMinnesotaEvidenceFamily | 'all';
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  countsByFamily: Record<UnifiedMinnesotaEvidenceFamily, number>;
  /** Digest of the member's complete eligible record set, before any filter or page. */
  coverageDigestSha256?: string;
  stage2Receipts?: Stage2ReceiptSource;
  items: UnifiedMinnesotaEvidenceRecord[];
}

/**
 * Paginated, queryable Stage 2 Minnesota evidence interface shared by Quick,
 * shadow, and Deep runtimes (read-only; zero serving-weight mutations).
 * Retrieves every eligible canonical DB row (member_votes, evidence_items,
 * senate_evidence_v with resolved source_sha256) and verified receipt bridge
 * record as-of `asOf`, eliminating silent truncation between presentation and
 * forecasting consumers.
 */
export async function queryMinnesotaUnifiedForecastEvidence(
  db: Queryable,
  input: {
    membershipId: string;
    asOf: string;
    family?: UnifiedMinnesotaEvidenceFamily | 'all';
    billIdentifier?: string | null;
    sessionSlug?: string | null;
    limit?: number;
    offset?: number;
  },
): Promise<PaginatedMinnesotaForecastEvidencePage> {
  const family = input.family ?? 'all';
  const limit = Math.min(500, Math.max(1, Math.trunc(input.limit ?? 100)));
  const offset = Math.max(0, Math.trunc(input.offset ?? 0));
  const empty: PaginatedMinnesotaForecastEvidencePage = {
    contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-mn',
    membershipId: input.membershipId,
    legislatorId: null,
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
  const cutoff = parseCutoffInstant(input.asOf);
  if (!cutoff.valid || cutoff.ms === null) return empty;

  const idRes = await db.query<{
    legislator_id: string;
    member_name: string | null;
    external_key: string;
  }>(`
    SELECT l.id::text AS legislator_id,
           l.name AS member_name,
           l.external_key
      ${MN_REQUEST_SCOPE}
     WHERE m.id = $1::uuid
     LIMIT 1
  `, [input.membershipId]);
  const identity = idRes.rows[0];
  if (!identity) return empty;

  const lrlId = extractLrlId(identity.external_key);
  const full = await loadMinnesotaUnifiedMemberEvidence(db, {
    legislatorId: identity.legislator_id,
    lrlId,
    memberName: identity.member_name,
    asOf: new Date(cutoff.ms).toISOString(),
    completeLedger: true,
  });

  const filtered = full.recentRecords.filter((rec) => {
    if (family !== 'all' && rec.family !== family) return false;
    if (!matchesBill(rec, input.billIdentifier, input.sessionSlug)) return false;
    return true;
  });

  return {
    contractVersion: UNIFIED_MN_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-mn',
    membershipId: input.membershipId,
    legislatorId: identity.legislator_id,
    lrlId,
    asOf: input.asOf,
    family,
    total: filtered.length,
    limit,
    offset,
    hasMore: offset + limit < filtered.length,
    countsByFamily: full.countsByFamily,
    coverageDigestSha256: full.coverageDigestSha256,
    stage2Receipts: full.stage2Receipts,
    ...(input.billIdentifier && input.sessionSlug ? {
      billContext: await loadBillContext(db, input.sessionSlug, input.billIdentifier, cutoff.ms),
    } : {}),
    items: filtered.slice(offset, offset + limit),
  };
}

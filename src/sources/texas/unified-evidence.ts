import { bundledAmendments, bundledMemberContext, loadMemberContext, supplementalFilings, supplementalText, renderPrefileText } from '../../evidence/stage2-followup';
import {
  isDatabaseUnavailable, isMissingSchema, isInFrozenProjection, storedMemberReceipts, type Stage2ReceiptSource,
} from '../../evidence/stage2-receipts';
import searchReview from '../../../data/texas/platform-search-20261229.json';
import sourceReview from '../../../data/texas/source-review-20261229.json';
import sourceReviewSupplement from '../../../data/texas/source-review-supplement-20261230.json';

export const TEXAS_SEARCH_AT = '2026-12-29T22:28:50Z';
export const PLATFORM_PREFIX = 'tx:platform-review:';
const publicationTerms = new Map(searchReview.documents.map(row => [row.ordinal, row]));

export const TEXAS_REVIEWED_AT = '2026-12-29T19:45:00Z';
export const PUBLICATION_PREFIX = 'tx:publication-review:';
export const TEXAS_REVIEW_SUPPLEMENT_AT = '2026-12-30T05:00:00Z';
export const PUBLICATION_SUPPLEMENT_PREFIX = 'tx:reviewed-publication-supplement:';
import { storedProjection } from '../../evidence/stored-projection';
import documentTerms from '../../../data/texas/document-terms.json';
import { texasBillRoles, texasHistoricalRoles, texasRoleCaption, texasPrefileSeat, members86R } from './bill-roles';
import { ownedTexasSources, verifiedTexasCommittees, verifiedTexasScorecard } from './source-ownership';
import { texasProvisionalIdentity, type TexasProvisionalIdentity } from './original-receipts';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Pool } from 'pg';
import { resolveTexasHistoricalServiceWindow, type TexasLrlSessionServiceWindow } from './profile-finance-admission';
import { TEXAS_HISTORICAL_SOURCE_CODES } from './sessions';
import {
  getParsedWitnessHearingsForSession,
  getParsedWitnessStats87R88R,
  getTexasOutsidePacPurposeDeclarationsByLrl,
  getTexasOutsideSpendingAtCutoff,
  getTexasOutsideSpendingStats,
  getTexasSenateCommitteeBallotsByLrl,
  getTexasSenateCommitteeRollsByBill,
  getTexasSenateCommitteeSessionSummariesByLrl,
  getTexasSenateCommitteeStats,
  getTexasSenateFloorSupplementBallotsByLrl,
  getTexasSenateFloorSupplementRollsByBill,
  getTexasSenateFloorSupplementStats,
  getTexasWaveQuestionnairesByLrl,
  getTexasWaveStatementsByLrl,
  getTexasWaveStatementsStats,
  summarizeTexasSenateFloorSupplementBallots,
  type TexasFloorBallotProvenance,
  type TexasMemberOutsideSpendingSnapshot,
  type TexasOutsidePacPurposeItem,
  type TexasSenateCommitteeReportRoll,
  type TexasSenateFloorSupplementBallot,
  type TexasSenateFloorSupplementRoll,
  type TexasSenateFloorSupplementSummary,
  type TexasWaveQuestionnaireItem,
  type TexasWaveStatementItem,
} from './stage1-wave-20261230';
import {
  TEXAS_BILL_DOCUMENT_SHARD_FILES,
  TEXAS_COMPLETED_SESSION_SINE_DIE,
  getTexasHistoricalBillDocumentManifestStats,
  normalizeTexasDocumentId,
  readTexasBillResearchPacketForForecast,
  readVerifiedTexasBillAnalysesAndFiscalNotes,
  readVerifiedTexasBillTexts,
  type TexasForecastBillResearchPacket,
  type TexasHistoricalAnalysisOrFiscalNote,
  type TexasHistoricalBillDocumentManifestStats,
  type TexasHistoricalBillTextVersion,
} from './bill-documents-stage2';

export type {
  TexasFloorBallotProvenance,
  TexasMemberOutsideSpendingSnapshot,
  TexasOutsidePacPurposeItem,
  TexasSenateCommitteeReportRoll,
  TexasSenateFloorSupplementBallot,
  TexasSenateFloorSupplementRoll,
  TexasSenateFloorSupplementSummary,
  TexasWaveQuestionnaireItem,
  TexasWaveStatementItem,
};

export {
  TEXAS_BILL_DOCUMENT_SHARD_FILES,
  TEXAS_COMPLETED_SESSION_SINE_DIE,
  getTexasHistoricalBillDocumentManifestStats,
  readTexasBillResearchPacketForForecast,
  readVerifiedTexasBillAnalysesAndFiscalNotes,
  readVerifiedTexasBillTexts,
  type TexasForecastBillResearchPacket,
  type TexasHistoricalAnalysisOrFiscalNote,
  type TexasHistoricalBillDocumentManifestStats,
  type TexasHistoricalBillTextVersion,
};

type Queryable = Pick<Pool, 'query'>;

export const UNIFIED_TX_EVIDENCE_CONTRACT_VERSION = 'tx-unified-stage2-v1' as const;

export const UNIFIED_TX_EVIDENCE_FAMILIES = [
  'floor_vote',
  'committee_vote',
  'authorship',
  'statement',
  'website',
  'campaign_finance',
  'lobbying',
  'scorecard_questionnaire',
  'testimony_role',
  'context',
] as const;

export type UnifiedTexasEvidenceFamily = (typeof UNIFIED_TX_EVIDENCE_FAMILIES)[number];

/**
 * Complete Stage 2 manifest documenting all verified Texas Stage 1 datasets
 * wired into the unified `us-tx` evidence reader (strictly isolated from `us-mn`,
 * read-only, zero Stage 3 serving probability mutations).
 */
export const TEXAS_STAGE2_WIRED_SOURCES = {
  jurisdiction: 'us-tx' as const,
  canonicalDatabaseTables: [
    'evidence_items (us-tx, non-superseded, as-of filtered)',
    'member_votes + vote_events (us-tx, as-of filtered)',
    'bills + bill_versions (us-tx catalog)',
  ],
  stage1CorpusFiles: [
    '../evidence/closeout/members.json',
    '90r-elected-roster-20261225.json',
    'identity-crosswalk-20261225.json',
    'official-member-websites-20261225.json',
    'member-media-and-campaigns-20261225.json',
    'tec-campaign-finance-2021-2026-20261225.json',
    'tec-outside-spending-2021-2026-20261230.json.gz',
    'tec-lobbying-2021-2026-20261225.json',
    'scorecards-88r-89r-20261225.json',
    'district-elections-partisanship-20261225.json',
    '89r-committee-rosters-20261225.json',
    '90r-prefiles-20261225.json',
    'bill-role-bindings.json',
    'bill-role-supplement.json.gz',
    'original-receipts-20261227.json',
    'source-review-supplement-20261230.json',
    'statements-press-and-questionnaires-2021-2026-20261230.json.gz',
    '90r-bill-texts-20261225.json.gz',
    ...TEXAS_BILL_DOCUMENT_SHARD_FILES,
    'gambling-87r-89r-votes-20261225.json',
    'gambling-analyses-fiscalnotes-87r-89r-20261225.json',
    'gambling-witness-lists-87r-89r-20261225.json',
    'witness-lists-87r-20261230.json.gz',
    'witness-lists-88r-20261230.json.gz',
    'witness-lists-89r-20261225.json.gz',
    'committee-votes-87r-89r-20261225.json.gz',
    'senate-committee-votes-87r-89r-20261230.json.gz',
    'special-sessions-votes-87-89-20261225.json.gz',
    'senate-floor-votes-supplement-87r-89r-20261230.json.gz',
    'bill-histories-index-86r-89r-20261225.json.gz',
    'bill-histories-recovery-20261225.json.gz',
    'witness-lists-catalog-87r-89r-20261225.json.gz',
    'votes/87r-89r-{house,senate}-votes.json.gz',
  ],
} as const;

export interface UnifiedTexasEvidenceRecord {
  key: string;
  eventKey?: string;
  ballotProvenance?: TexasFloorBallotProvenance;
  isPassage?: boolean;
  family: UnifiedTexasEvidenceFamily;
  origin: 'canonical_db' | 'stage1_corpus';
  seatId: string | null;
  lrlId: number | null;
  billIdentifier: string | null;
  sessionSlug: string | null;
  label: string;
  // Literal document-level matches, never an attributed quotation or stance.
  documentTerms?: readonly string[];
  excerpt: string | null;
  choice: 'yea' | 'nay' | 'other' | null;
  stance: string | null;
  sourceUrl: string;
  sourceSha256: string | null;
  usableAfter: string | null;
  gamblingRelated: boolean;
}

export interface UnifiedTexasEvidenceSummary {
  contractVersion: typeof UNIFIED_TX_EVIDENCE_CONTRACT_VERSION;
  jurisdiction: 'us-tx';
  total: number;
  canonicalDbCount: number;
  stage1CorpusCount: number;
  countsByFamily: Record<UnifiedTexasEvidenceFamily, number>;
  latestUsableAfter: string | null;
  coverageDigestSha256: string;
  recentRecords: UnifiedTexasEvidenceRecord[];
}

export interface TexasBillWitnessSummary {
  totalHearings: number;
  totalWitnesses: number;
  forCount: number;
  againstCount: number;
  onCount: number;
  testifiedCount: number;
  registeredNotTestifyingCount: number;
  writtenTestimonyCount: number;
  topOrganizationsFor: Array<{ organization: string; count: number }>;
  topOrganizationsAgainst: Array<{ organization: string; count: number }>;
  hearingDates: string[];
}

export interface TexasStage2ReadinessSummary {
  contractVersion: typeof UNIFIED_TX_EVIDENCE_CONTRACT_VERSION;
  jurisdiction: 'us-tx';
  totalSeats90R: number;
  filledSeats90R: number;
  vacantSeats90R: number;
  seatsWithBridgedEvidence: number;
  filledSeatsWithBridgedEvidence: number;
  filledSeatsWithPositiveTecFinance: number;
  seatsWithTecLobbying: number;
  totalBridgedRecordsAcross181: number;
  countsByFamilyAcross181: Record<UnifiedTexasEvidenceFamily, number>;
  tecTotalRaised2021To2026: number;
  tecGamblingContribs2021To2026: number;
  tecLobbyActivityReports2021To2026: number;
  prefiles90RTotal: number;
  prefiles90RGambling: number;
  indexedBills86Rto89R: number;
  historicalBillTexts86Rto89R: number;
  historicalBillTextBills86Rto89R: number;
  analysesAndFiscalNotes87Rto89R: number;
  billAnalyses87Rto89R: number;
  fiscalNotes87Rto89R: number;
  gamblingFloorRolls87Rto89R: number;
  gamblingAnalysesAndFiscalNotes: number;
  gamblingWitnessHearings: number;
  gamblingWitnessEntries: number;
  parsedWitnessHearings89R: number;
  parsedWitnessEntries89R: number;
  parsedWitnessHearings87Rto89R: number;
  parsedWitnessEntries87Rto89R: number;
  committeeVotes87Rto89R: number;
  senateCommitteeRolls87Rto89R: number;
  senateCommitteeBallots87Rto89R: number;
  senateFloorDerivedUnanimousRolls: number;
  senateFloorPrevRollSupplementRolls: number;
  senateFloorProvenNotPublishedHolds: number;
  outsideSpendingDirectExpenditures: number;
  outsideSpendingCandidateNotices: number;
  outsideSpendingPacPurposeDeclarations: number;
  waveNetNewStatements: number;
  waveMatchedQuestionnaires: number;
  specialSessionFloorVotes: number;
  scorecardEntries: number;
  witnessListCatalogCount: number;
  stage3ForecastingStatus: 'held';
}

// ---------------------------------------------------------------------------
// Raw Stage 1 JSON shapes (read lazily from data/texas/* on server only)
// ---------------------------------------------------------------------------

interface RawRosterSeat {
  seatId: string;
  chamber: 'house' | 'senate';
  district: number;
  electedMemberName: string | null;
  party: string | null;
  status: string;
  vacant: boolean;
  vacancyNote?: string | null;
  vacancyProclamation?: {
    url: string;
    sha256: string;
    issuedOn: string;
    vacancyAroseOn?: string;
    specialElectionOn?: string;
    ineligibleGeneralCandidate?: string;
    ineligibleGeneralCandidateParty?: string;
  };
  lrlMemberId: number | null;
  wikiSlug: string | null;
  prior89RMember: { name: string; party: string; lrlMemberId: number | null } | null;
  flippedParty: boolean;
  election2026: {
    upIn2026?: boolean;
    uncontested?: boolean;
    winnerVotes?: number | null;
    winnerPct?: number | null;
    runnerUpName?: string | null;
    runnerUpParty?: string | null;
    runnerUpVotes?: number | null;
    marginPct?: number | null;
    totalVotes?: number | null;
    declaredIneligible?: boolean;
    recountCertifiedOn?: string | null;
    sourceTitle?: string | null;
    sourceUrl?: string | null;
    sourceSha256?: string | null;
  } | null;
  filed90RBillCount: number;
  districtPartisanship: {
    pres2024RepMinusDemPct?: number | null;
    sen2024RepMinusDemPct?: number | null;
    gov2022RepMinusDemPct?: number | null;
    composite2020To2024TopTicketRepMinusDemPct?: number | null;
    partisanBand?: string | null;
  } | null;
}

interface RawCrosswalkMember {
  lrlMemberId: number;
  fullName: string;
  sortName: string;
  party: string | null;
  latestChamber: string | null;
  latestDistrict: number | null;
  sessionsServed: string[];
  yearsRaw?: string;
  sessionSeats?: Record<string, { chamber: string; district: number }>;
  sessionServiceWindows?: Record<string, TexasLrlSessionServiceWindow>;
  homeCityCounty: string | null;
  lrlProfileUrl: string | null;
  officialPageUrl: string | null;
  committees89R: Array<{
    code?: string;
    name?: string;
    committeeCode?: string;
    committeeName?: string;
    role: string;
  }>;
  journalPrintedNames: Record<string, string[]>;
  is90RVerifiedReference: boolean;
}

interface RawOfficialWebsiteMember {
  chamber: 'house' | 'senate';
  district: number;
  memberCode: string;
  name: string;
  active: boolean;
  party: string | null;
  hometown: string | null;
  legislativeExperience: string | null;
  officialPageUrl: string;
  officialPageSha256: string | null;
  biographyUrl: string | null;
  biographySha256: string | null;
  biographyExcerpt: string | null;
  fetchedAtUtc: string;
  committees: string[];
  pressReleases: Array<{ date?: string | null; title: string; url: string }>;
}

interface RawMediaSeatProfile {
  seatId: string;
  chamber: 'house' | 'senate';
  district: number;
  electedMemberName: string | null;
  party: string | null;
  status: string;
  vacant: boolean;
  lrlMemberId: number | null;
  wikiUrl: string | null;
  bioSummary: string | null;
  campaignOrPersonalSites: string[];
  ballotpediaUrl: string | null;
  votesmartUrl: string | null;
  texasTribuneUrl: string | null;
  pressCitations2026: Array<{ url: string; title: string; date?: string | null; publisher?: string | null }>;
  officialHouseMediaCount: number;
  officialHouseNewsletterCount: number;
  officialSenatePressReleaseCount: number;
  atpeQuestionnaireUrl?: string | null;
  verifiedCampaignPageCaptures?: Array<{
    url: string;
    finalUrl?: string;
    sha256: string;
    bytes: number;
    title?: string | null;
    excerpt?: string | null;
    category?: string | null;
    capturedAtUtc?: string | null;
  }>;
}

interface RawTecFinanceReport {
  filerIdent: string;
  reportInfoIdent: number;
  cycle: string;
  periodStartDt?: string | null;
  reportType?: string | null;
  receivedDt: string | null;
  periodEndDt: string | null;
  supersededOnReceivedDt?: string | null;
  raised: number;
  spent: number;
  cashOnHand: number | null;
  loanBalance: number | null;
}

interface RawTecFinanceMember {
  targetKey: string;
  lrlMemberId: number | null;
  seatId90R: string | null;
  fullName: string;
  party: string | null;
  is90RMember: boolean;
  status90R: string | null;
  tecFilers: Array<{
    filerIdent: string;
    filerTypeCd: string;
    filerName: string;
    status: string;
    raised?: number;
    spent?: number;
    reports?: number;
    itemizedContribCount?: number;
    latestPeriodEnd?: string | null;
    latestReceivedDt?: string | null;
    latestCashOnHand?: number | null;
    latestLoanBalance?: number | null;
  }>;
  totals2021To2026: {
    raised: number;
    spent: number;
    reports: number;
    itemizedContribCount: number;
    itemizedContribAmount: number;
    latestPeriodEnd: string | null;
    latestReceivedDt?: string | null;
    latestCashOnHand: number | null;
    latestLoanBalance?: number | null;
    gamblingIndustryContribAmount: number;
    gamblingIndustryContribCount: number;
  };
  byCycle: Record<
    string,
    {
      raised: number;
      spent: number;
      reports: number;
      latestPeriodEnd: string | null;
      latestReceivedDt?: string | null;
      latestCashOnHand?: number | null;
      latestLoanBalance?: number | null;
    }
  >;
  reports?: RawTecFinanceReport[];
  reportHistory?: RawTecFinanceReport[];
  topDonors: Array<{ donor: string; amount: number; count: number }>;
  gamblingIndustryDonors: Array<{ donor: string; amount: number; count: number }>;
  isPointInTimeSnapshot?: boolean;
  itemizedDonorsHeldForHistoricalCutoff?: boolean;
}

interface RawTecLobbyMember {
  targetKey: string;
  lrlMemberId: number | null;
  seatId90R: string | null;
  fullName: string;
  party: string | null;
  is90RMember: boolean;
  totalLobbyRecipientItems: number;
  totalLobbyRecipientAmount: number;
  byKind: Record<string, number>;
  byYear: Record<string, number>;
  topLobbyists: Array<{ name: string; count: number }>;
  topClients: Array<{ client: string; count: number }>;
  gamblingRelatedItems: number;
  gamblingRelatedAmount: number;
  gamblingClients: Array<{ client: string; count: number }>;
}

interface RawScorecardEntry {
  scorecardKey: string;
  organization: string;
  session: string;
  chamber: string;
  district: number | null;
  memberName: string;
  party: string | null;
  lrlMemberId: number | null;
  metric: string;
  scoreNumeric: number | null;
  lifetimeScoreNumeric: number | null;
  scoreRaw: string | null;
  sourceUrl: string;
  datasetUrl: string | null;
}

interface RawGamblingVote {
  eventKey: string;
  session: string;
  chamber: 'house' | 'senate';
  occurredOn: string;
  recordNumber: number | null;
  billIdentifier: string;
  questionKind: string;
  isPassage: boolean;
  passed: boolean | null;
  motionText: string;
  printedYeas: number;
  printedNays: number;
  printedPresentNotVoting: number;
  namedVotesPrinted: boolean;
  tallyVerified: boolean;
  yeas: string[];
  nays: string[];
  presentNotVoting: string[];
  absentExcused: string[];
  absent: string[];
  sourceUrl: string;
  sourceSha256: string | null;
  dissentOnlyPrinted?: boolean;
}

interface RawPrefileBill {
  billIdentifier: string;
  displayIdentifier: string;
  billType: string;
  chamber: 'house' | 'senate';
  authors: string[];
  filedDate: string | null;
  lastAction: string;
  caption: string;
  sourceUrl: string;
  gamblingRelated: boolean;
  gamblingTopics: string[];
}

interface RawGamblingAnalysisDoc {
  session: string;
  billId: string;
  docType: string;
  stageCode: string;
  url: string;
  rawSha256: string;
  wordCount: number;
  text: string;
}

interface RawGamblingWitnessHearing {
  key: string;
  session: string;
  billIdentifier: string;
  chamber: string;
  committee: string;
  hearingDate: string | null;
  counts: { FOR: number; AGAINST: number; ON: number; testified: number; registeredNotTestifying: number; writtenTestimony: number };
  witnesses: Array<{
    mode: 'testified' | 'registered_not_testifying' | 'written_testimony';
    entry: string;
    position: string;
    organizations?: string[];
  }>;
  totalWitnesses: number;
  sourceUrl: string;
  sourceSha256: string;
}

interface RawIndexedBill {
  session: string;
  billId: string;
  billCode?: string;
  chamber: string;
  authors: string[];
  sponsors?: string[];
  lastActionDate: string | null;
  lastAction: string;
  caption: string;
  historyUrl: string;
  passedBothChambers?: boolean;
  disposition: string | null;
}

interface RawWitnessCatalogEntry {
  session: string;
  billId: string;
  billType: string;
  originChamber: string;
  hearingChamber: string;
  fileName: string;
  tloUrl: string;
}

// ---------------------------------------------------------------------------
// Lazy server-side JSON / gzip loaders (zero client bundle impact)
// ---------------------------------------------------------------------------

const TEXAS_DATA_DIR = path.resolve(process.cwd(), 'data', 'texas');
const jsonCache = new Map<string, unknown>();

function readTexasJson<T>(relativeFile: string): T {
  const cached = jsonCache.get(relativeFile);
  if (cached !== undefined) return cached as T;
  const fullPath = path.join(TEXAS_DATA_DIR, relativeFile);
  const raw = fs.readFileSync(fullPath);
  const text = relativeFile.endsWith('.gz')
    ? zlib.gunzipSync(raw).toString('utf8')
    : raw.toString('utf8');
  const parsed = JSON.parse(text) as T;
  jsonCache.set(relativeFile, parsed);
  return parsed;
}

// ---------------------------------------------------------------------------
// Normalization & strict Texas-only identity helpers
// ---------------------------------------------------------------------------

const GAMBLING_TEXT = /\b(gambl(?:ing|e)|sports?\s+(?:betting|wager(?:ing)?)|casino|destination\s+resort|lottery|lotteries|pari-?mutuel|horse\s+rac(?:ing|e)|greyhound|bingo|raffle\w*|eight-?liner\w*|amusement\s+redemption\s+machine\w*|sweepstakes|slot\s+machine\w*|fantasy\s+sports?|prediction\s+markets?|gaming\s+commission|gaming)\b/i;

export const TEXAS_GAMBLING_CAPTION_RE =
  /\b(?:gambl\w*|wager\w*|sports\s+bet\w*|casino\w*|destination\s+resort\w*|lottery|lotteries|bingo|raffle\w*|horse\s+rac\w*|greyhound|pari-?mutuel|eight-?liner\w*|gaming\s+commission|amusement\s+redemption\s+machine\w*|sweepstakes|slot\s+machine\w*)\b/i;

const termsByDigest: Readonly<Record<string, readonly string[]>> = documentTerms;
const originalKinds = new Set(['texas_member_media', 'texas_campaign_website', 'texas_directory', 'texas_questionnaire', 'texas_press']);
export function texasDocumentTerms(kind: string, sha: string | null) {
  if (!sha || !originalKinds.has(kind) || !Object.hasOwn(termsByDigest, sha)) return undefined;
  const terms = termsByDigest[sha];
  return terms.length ? terms : undefined;
}

export function isTexasGamblingCaption(caption: string | null | undefined): boolean {
  return Boolean(caption && TEXAS_GAMBLING_CAPTION_RE.test(caption));
}

/**
 * Strict Texas LRL parser: accepts ONLY `tx-lrl:<digits>`.
 * Deliberately rejects Minnesota `lrl:<digits>` keys to enforce state isolation.
 */
export function extractTexasLrlId(externalKey: string | null | undefined): number | null {
  if (!externalKey) return null;
  const match = externalKey.trim().match(/^tx-lrl:([1-9]\d*)$/i);
  return match ? Number(match[1]) : null;
}

/**
 * Normalizes Texas 90R seat identifiers across URL slugs (`house-1`, `senate-14`),
 * colon keys (`house:1`), or canonical `TX-H-001` / `TX-S-14` IDs.
 */
export function normalizeTexasSeatId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toUpperCase();
  let match = trimmed.match(/^TX-H-0*(\d{1,3})$/);
  if (match) {
    const num = Number(match[1]);
    if (num >= 1 && num <= 150) return `TX-H-${String(num).padStart(3, '0')}`;
  }
  match = trimmed.match(/^TX-S-0*(\d{1,2})$/);
  if (match) {
    const num = Number(match[1]);
    if (num >= 1 && num <= 31) return `TX-S-${String(num).padStart(2, '0')}`;
  }
  match = trimmed.match(/^HOUSE[-:]0*(\d{1,3})$/);
  if (match) {
    const num = Number(match[1]);
    if (num >= 1 && num <= 150) return `TX-H-${String(num).padStart(3, '0')}`;
  }
  match = trimmed.match(/^SENATE[-:]0*(\d{1,2})$/);
  if (match) {
    const num = Number(match[1]);
    if (num >= 1 && num <= 31) return `TX-S-${String(num).padStart(2, '0')}`;
  }
  return null;
}

export function texasSeatUrlSlug(seatId: string): string {
  const norm = normalizeTexasSeatId(seatId);
  if (!norm) return encodeURIComponent(seatId);
  const m = norm.match(/^TX-([HS])-0*(\d+)$/);
  if (!m) return encodeURIComponent(norm);
  return `${m[1] === 'H' ? 'house' : 'senate'}-${m[2]}`;
}

export function normalizeTexasBillIdentifier(value: string | null | undefined): string {
  if (!value) return '';
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizePersonName(value: string | null | undefined): string {
  if (!value) return '';
  let raw = value.replace(/"[^"]*"/g, ' ').trim();
  if (raw.includes(',')) {
    const [last, rest] = raw.split(',', 2);
    if (rest && rest.trim()) raw = `${rest.trim()} ${last.trim()}`;
  }
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/-/g, ' ')
    .toLowerCase()
    .replace(/\b(rep|sen|representative|senator|hon|the|jr|sr|ii|iii|iv|lll)\b\.?/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = cleaned.split(' ').filter((p) => p.length > 1);
  if (parts.length >= 2) return `${parts[0]} ${parts[parts.length - 1]}`;
  return cleaned;
}

function extractSurname(value: string | null | undefined): string {
  if (!value) return '';
  let raw = value.replace(/"[^"]*"/g, ' ').trim();
  if (raw.includes(',')) {
    raw = raw.split(',', 1)[0].trim();
  }
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/-/g, ' ')
    .toLowerCase()
    .replace(/\b(rep|sen|representative|senator|hon|the|jr|sr|ii|iii|iv|lll)\b\.?/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = cleaned.split(' ').filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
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

const STRICT_ISO_INSTANT_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|([+-])(\d{2}):?(\d{2})))?$/;

function parseInstant(value: string | null | undefined): number | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

export function parseTexasCutoffInstant(asOf: string | null | undefined): { valid: boolean; ms: number | null } {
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

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function buildValidUtcEndOfDay(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T23:59:59.999Z`;
}

function capIsoAtMax(iso: string | null, maxCapIso?: string | null): string | null {
  if (!iso) return null;
  const capMs = parseInstant(maxCapIso);
  const valMs = parseInstant(iso);
  if (capMs !== null && valMs !== null && valMs > capMs) {
    return new Date(capMs).toISOString();
  }
  return iso;
}

/**
 * Deterministic, timezone-independent conservative UTC availability floor.
 * Date-only, month-only, season-only, biennium, and year-only strings resolve to the
 * conservative end of the stated period in UTC (`T23:59:59.999Z`) without calling
 * local-timezone `Date.parse` on ambiguous text.
 */
export function toIsoDateFloor(dateStr: string | null | undefined, maxCapIso?: string | null): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // Full ISO timestamp with explicit timezone offset or Z
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = parseTexasCutoffInstant(trimmed);
    return parsed.valid && parsed.ms !== null ? new Date(parsed.ms).toISOString() : null;
  }
  // ISO timestamp without timezone suffix: treat calendar date conservatively in UTC
  const isoDatePrefix = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(trimmed);
  if (isoDatePrefix) {
    return capIsoAtMax(
      buildValidUtcEndOfDay(Number(isoDatePrefix[1]), Number(isoDatePrefix[2]), Number(isoDatePrefix[3])),
      maxCapIso,
    );
  }
  // Compact YYYYMMDD (e.g. TEC receivedDt "20250401")
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (compact) {
    return capIsoAtMax(
      buildValidUtcEndOfDay(Number(compact[1]), Number(compact[2]), Number(compact[3])),
      maxCapIso,
    );
  }
  // US slash date M/D/YYYY or MM/DD/YYYY (e.g. TLO committee appointmentDate "1/17/2025")
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slash) {
    return capIsoAtMax(
      buildValidUtcEndOfDay(Number(slash[3]), Number(slash[1]), Number(slash[2])),
      maxCapIso,
    );
  }
  // Natural-language Month D, YYYY (e.g. "August 15, 2025")
  const monthDayYear = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(trimmed);
  if (monthDayYear) {
    const m = MONTH_NAME_TO_NUM[monthDayYear[1].toLowerCase()];
    if (!m) return null;
    return capIsoAtMax(buildValidUtcEndOfDay(Number(monthDayYear[3]), m, Number(monthDayYear[2])), maxCapIso);
  }
  // Month-year only (e.g. "February 2025"): conservative LAST day of that month in UTC
  const monthYear = /^([A-Za-z]+)\.?\s+(\d{4})$/.exec(trimmed);
  if (monthYear) {
    const token = monthYear[1].toLowerCase();
    const year = Number(monthYear[2]);
    const m = MONTH_NAME_TO_NUM[token];
    if (m) {
      const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
      return capIsoAtMax(buildValidUtcEndOfDay(year, m, lastDay), maxCapIso);
    }
    if (token === 'spring') return capIsoAtMax(buildValidUtcEndOfDay(year, 6, 21), maxCapIso);
    if (token === 'summer') return capIsoAtMax(buildValidUtcEndOfDay(year, 9, 22), maxCapIso);
    if (token === 'fall' || token === 'autumn') return capIsoAtMax(buildValidUtcEndOfDay(year, 12, 21), maxCapIso);
    if (token === 'winter') return capIsoAtMax(buildValidUtcEndOfDay(year, 12, 31), maxCapIso);
    return null;
  }
  // Biennium year ranges (e.g. "2025-2026", "2015-2016") conservatively end Dec 31 of end year
  const biennium = /^(\d{4})\s*[-–]\s*(\d{4})$/.exec(trimmed);
  if (biennium) {
    return capIsoAtMax(buildValidUtcEndOfDay(Number(biennium[2]), 12, 31), maxCapIso);
  }
  // Year-only (e.g. "2025") conservatively ends Dec 31 in UTC
  const yearOnly = /^(\d{4})$/.exec(trimmed);
  if (yearOnly) {
    return capIsoAtMax(buildValidUtcEndOfDay(Number(yearOnly[1]), 12, 31), maxCapIso);
  }
  return null;
}

function isAvailableAsOf(usableAfter: string | null, asOfMs: number | null): boolean {
  if (asOfMs === null) return true;
  const at = parseInstant(usableAfter);
  if (at === null) return false;
  return at < asOfMs;
}

// ---------------------------------------------------------------------------
// Cached indexed corpus (built once per process on first server call)
// ---------------------------------------------------------------------------

interface TexasStage1Indexes {
  roster: { collectedAtUtc?: string; generatedAt?: string; seats: RawRosterSeat[]; sources: Array<{ url: string; sha256: string; title?: string }> };
  seatById: Map<string, RawRosterSeat>;
  seatByLrl: Map<number, RawRosterSeat>;
  crosswalkByLrl: Map<number, RawCrosswalkMember>;
  crosswalkByNormName: Map<string, RawCrosswalkMember[]>;
  officialWebsiteByChamberDist: Map<string, RawOfficialWebsiteMember>;
  districtPartisanshipShaByChamber: Record<'house' | 'senate', { url: string; sha256: string } | null>;
  committeeRosterShaByCode: Map<string, string>;
  committeeAppointmentDateByCode: Map<string, string>;
  committeeVotesShardSha: string | null;
  tecFinanceByFiler: Map<string, RawTecFinanceMember>;
  tecFinanceBySeat: Map<string, RawTecFinanceMember>;
  tecFinanceByLrl: Map<number, RawTecFinanceMember>;
  tecFinanceMeta: { url: string; sha256: string; collectedAtUtc: string; totalRaised: number; totalGambling: number };
  tecLobbyBySeat: Map<string, RawTecLobbyMember>;
  tecLobbyByLrl: Map<number, RawTecLobbyMember>;
  tecLobbyMeta: { url: string; sha256: string; collectedAtUtc: string; totalReports: number; topGamblingClients: Array<{ client: string; count: number }> };
  scorecardsByLrl: Map<number, RawScorecardEntry[]>;
  scorecardSourceSha: Map<string, string>;
  scorecardSourcePublishedOn: Map<string, string>;
  scorecardTotalCount: number;
  prefiles: RawPrefileBill[];
  gamblingPrefiles: RawPrefileBill[];
  prefilesBySeatId: Map<string, RawPrefileBill[]>;
  gamblingVotes: RawGamblingVote[];
  gamblingAnalyses: RawGamblingAnalysisDoc[];
  gamblingWitnessHearings: RawGamblingWitnessHearing[];
  gamblingWitnessTotalEntries: number;
  stage1InventorySummary: {
    committeeVotes87Rto89R: number;
    specialSessionFloorVotes: number;
    indexedBills86Rto89R: number;
    witnessListCatalogCount: number;
    parsedWitnessHearings89R: number;
    parsedWitnessEntries89R: number;
  };
}

let cachedIndexes: TexasStage1Indexes | null = null;

function parseUsSlashDateToIsoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

function getIndexes(): TexasStage1Indexes {
  if (cachedIndexes) return cachedIndexes;

  const roster = readTexasJson<{
    collectedAtUtc?: string;
    generatedAt?: string;
    sources: Array<{ url: string; sha256: string; title?: string }>;
    seats: RawRosterSeat[];
  }>('90r-elected-roster-20261225.json');

  const crosswalk = readTexasJson<{ members: RawCrosswalkMember[] }>('identity-crosswalk-20261225.json');
  const websites = readTexasJson<{ members: RawOfficialWebsiteMember[] }>('official-member-websites-20261225.json');
  const districtPartisanshipDoc = readTexasJson<{
    sources?: Array<{ chamber?: string; url?: string; sha256?: string }>;
  }>('district-elections-partisanship-20261225.json');
  const committeeRostersDoc = readTexasJson<{
    committees?: Array<{ committeeCode?: string; sourceSha256?: string; appointmentDate?: string | null }>;
  }>('89r-committee-rosters-20261225.json');
  const tecFin = readTexasJson<{
    collectedAtUtc?: string;
    source: { url: string; archiveSha256: string };
    summary: { totalRaised2021To2026: number; totalGamblingIndustryContribs2021To2026: number };
    members: RawTecFinanceMember[];
  }>('tec-campaign-finance-2021-2026-20261225.json');
  const tecLob = readTexasJson<{
    collectedAtUtc?: string;
    source: { url: string; archiveSha256: string };
    summary: { totalActivityReports2021To2026: number };
    topGamblingLobbyClients: Array<{ client: string; count: number }>;
    members: RawTecLobbyMember[];
  }>('tec-lobbying-2021-2026-20261225.json');
  const scorecards = readTexasJson<{
    sources: Array<{
      key: string;
      chamber?: string;
      session?: string;
      articleUrl?: string;
      datasetUrl?: string;
      sha256: string;
      publishedOn?: string | null;
      fetchedAtUtc?: string | null;
    }>;
    entries: RawScorecardEntry[];
  }>('scorecards-88r-89r-20261225.json');
  const prefilesDoc = readTexasJson<{
    sources?: Array<{ key?: string; sha256?: string }>;
    gamblingBills: RawPrefileBill[];
    bills: RawPrefileBill[];
  }>('90r-prefiles-20261225.json');
  const gamblingVotesDoc = readTexasJson<{ votes: RawGamblingVote[] }>('gambling-87r-89r-votes-20261225.json');
  const gamblingAnalysesDoc = readTexasJson<{ documents: RawGamblingAnalysisDoc[] }>(
    'gambling-analyses-fiscalnotes-87r-89r-20261225.json',
  );
  const gamblingWitnessDoc = readTexasJson<{
    summary: { totalWitnessEntries: number };
    hearings: RawGamblingWitnessHearing[];
  }>('gambling-witness-lists-87r-89r-20261225.json');
  const inv = readTexasJson<{
    datasets?: Record<string, Record<string, unknown>>;
  }>('stage1-inventory-20261225.json');

  const seatById = new Map<string, RawRosterSeat>();
  const seatByLrl = new Map<number, RawRosterSeat>();
  for (const seat of roster.seats) {
    seatById.set(seat.seatId, seat);
    if (seat.lrlMemberId) seatByLrl.set(seat.lrlMemberId, seat);
  }

  const crosswalkByLrl = new Map<number, RawCrosswalkMember>();
  const crosswalkByNormName = new Map<string, RawCrosswalkMember[]>();
  const officialByOwner = new Map(ownedTexasSources().filter(r => r.kind === 'official')
    .map(r => [r.lrlId, r.sourceUrl]));
  for (const raw of crosswalk.members) {
    const m = { ...raw, officialPageUrl: officialByOwner.get(raw.lrlMemberId) ?? null,
      committees89R: verifiedTexasCommittees.get(raw.lrlMemberId) ?? [] };
    crosswalkByLrl.set(m.lrlMemberId, m);
    const norm = normalizePersonName(m.fullName);
    if (norm) {
      const list = crosswalkByNormName.get(norm) ?? [];
      list.push(m);
      crosswalkByNormName.set(norm, list);
    }
  }

  // The 86R-only roster is an author identity index, never a new sworn membership.
  for (const [key, m] of Object.entries(members86R)) {
    const id = Number(key);
    if (!crosswalkByLrl.has(id)) crosswalkByLrl.set(id, {
      lrlMemberId: id, fullName: m.name, sortName: m.name, party: m.party, latestChamber: m.chamber,
      latestDistrict: m.district, sessionsServed: ['86R'], homeCityCounty: null, lrlProfileUrl: null,
      officialPageUrl: null, committees89R: [], journalPrintedNames: {}, is90RVerifiedReference: false,
    });
  }
  const officialWebsiteByChamberDist = new Map<string, RawOfficialWebsiteMember>();
  for (const w of websites.members) {
    officialWebsiteByChamberDist.set(`${w.chamber}:${w.district}`, w);
  }

  const dpHouse = districtPartisanshipDoc.sources?.find((s) => s.chamber === 'house' && s.sha256 && s.url);
  const dpSenate = districtPartisanshipDoc.sources?.find((s) => s.chamber === 'senate' && s.sha256 && s.url);
  const districtPartisanshipShaByChamber: Record<'house' | 'senate', { url: string; sha256: string } | null> = {
    house: dpHouse?.sha256 && dpHouse.url ? { url: dpHouse.url, sha256: dpHouse.sha256 } : null,
    senate: dpSenate?.sha256 && dpSenate.url ? { url: dpSenate.url, sha256: dpSenate.sha256 } : null,
  };

  const committeeRosterShaByCode = new Map<string, string>();
  const committeeAppointmentDateByCode = new Map<string, string>();
  for (const c of committeeRostersDoc.committees ?? []) {
    if (!c.committeeCode) continue;
    const code = c.committeeCode.toUpperCase();
    if (c.sourceSha256) {
      committeeRosterShaByCode.set(code, c.sourceSha256);
    }
    const isoDate = parseUsSlashDateToIsoDate(c.appointmentDate);
    if (isoDate) {
      committeeAppointmentDateByCode.set(code, isoDate);
    }
  }

  const tecFinanceBySeat = new Map<string, RawTecFinanceMember>();
  const tecFinanceByLrl = new Map<number, RawTecFinanceMember>();
  const tecFinanceByFiler = new Map<string, RawTecFinanceMember>();
  for (const fm of tecFin.members) {
    for (const f of fm.tecFilers) {
      if (tecFinanceByFiler.has(f.filerIdent)) throw new Error('Ambiguous Texas filer identity');
      tecFinanceByFiler.set(f.filerIdent, fm);
    }
    if (fm.seatId90R) tecFinanceBySeat.set(fm.seatId90R, fm);
    if (fm.lrlMemberId) tecFinanceByLrl.set(fm.lrlMemberId, fm);
  }

  const tecLobbyBySeat = new Map<string, RawTecLobbyMember>();
  const tecLobbyByLrl = new Map<number, RawTecLobbyMember>();
  for (const lm of tecLob.members) {
    if (lm.seatId90R) tecLobbyBySeat.set(lm.seatId90R, lm);
    if (lm.lrlMemberId) tecLobbyByLrl.set(lm.lrlMemberId, lm);
  }

  const scorecardsByLrl = new Map<number, RawScorecardEntry[]>();
  const scorecardSourceSha = new Map<string, string>();
  const scorecardSourcePublishedOn = new Map<string, string>();
  for (const source of scorecards.sources) {
    const after = source.publishedOn ?? source.fetchedAtUtc;
    if (!source.datasetUrl || !source.sha256 || !after) continue;
    scorecardSourceSha.set(source.datasetUrl, source.sha256);
    scorecardSourcePublishedOn.set(source.datasetUrl, after);
  }
  for (const entry of scorecards.entries) {
    if (!entry.lrlMemberId || !entry.datasetUrl || !scorecardSourceSha.has(entry.datasetUrl) ||
        !verifiedTexasScorecard(entry)) continue;
    const list = scorecardsByLrl.get(entry.lrlMemberId) ?? [];
    list.push(entry);
    scorecardsByLrl.set(entry.lrlMemberId, list);
  }
  const prefilesBySeatId = new Map<string, RawPrefileBill[]>();
  for (const bill of prefilesDoc.bills) {
    for (const rawAuthor of bill.authors) {
      const sid = texasPrefileSeat(bill.chamber, rawAuthor);
      if (!sid) continue;
      const list = prefilesBySeatId.get(sid) ?? [];
      if (!list.includes(bill)) list.push(bill);
      prefilesBySeatId.set(sid, list);
    }
  }

  const committeeVotesManifest = readTexasJson<{
    shard?: { sha256?: string };
    summary?: { totalCommitteeRollCalls?: number };
  }>('committee-votes-manifest-87r-89r-20261225.json');
  const specialManifest = readTexasJson<{ summary?: { totalFloorRollCalls?: number } }>(
    'special-sessions-manifest-87-89-20261225.json',
  );
  const billHistoryManifest = readTexasJson<{ summary?: { grandTotalBillsIndexed?: number } }>(
    'bill-histories-index-manifest-86r-89r-20261225.json',
  );
  const witnessCatalogManifest = readTexasJson<{ summary?: { totalWitnessListFiles?: number } }>(
    'witness-lists-catalog-manifest-87r-89r-20261225.json',
  );
  const witness89RManifest = readTexasJson<{
    summary?: { witnessListFilesCollected?: number; totalWitnessEntries?: number };
  }>('witness-lists-89r-manifest-20261225.json');

  void inv;

  cachedIndexes = {
    roster,
    seatById,
    seatByLrl,
    crosswalkByLrl,
    crosswalkByNormName,
    officialWebsiteByChamberDist,
    districtPartisanshipShaByChamber,
    committeeRosterShaByCode,
    committeeAppointmentDateByCode,
    committeeVotesShardSha: committeeVotesManifest.shard?.sha256 ?? null,
    tecFinanceBySeat,
    tecFinanceByFiler,
    tecFinanceByLrl,
    tecFinanceMeta: {
      url: tecFin.source.url,
      sha256: tecFin.source.archiveSha256,
      collectedAtUtc: tecFin.collectedAtUtc ?? '2026-12-25T23:59:59.999Z',
      totalRaised: tecFin.summary.totalRaised2021To2026,
      totalGambling: tecFin.summary.totalGamblingIndustryContribs2021To2026,
    },
    tecLobbyBySeat,
    tecLobbyByLrl,
    tecLobbyMeta: {
      url: tecLob.source.url,
      sha256: tecLob.source.archiveSha256,
      collectedAtUtc: tecLob.collectedAtUtc ?? '2026-12-25T23:59:59.999Z',
      totalReports: tecLob.summary.totalActivityReports2021To2026,
      topGamblingClients: tecLob.topGamblingLobbyClients,
    },
    scorecardsByLrl,
    scorecardSourceSha,
    scorecardSourcePublishedOn,
    scorecardTotalCount: scorecards.entries.length,
    prefiles: prefilesDoc.bills,
    gamblingPrefiles: prefilesDoc.gamblingBills,
    prefilesBySeatId,
    gamblingVotes: gamblingVotesDoc.votes,
    gamblingAnalyses: gamblingAnalysesDoc.documents,
    gamblingWitnessHearings: gamblingWitnessDoc.hearings,
    gamblingWitnessTotalEntries: gamblingWitnessDoc.summary.totalWitnessEntries,
    stage1InventorySummary: {
      committeeVotes87Rto89R: committeeVotesManifest.summary?.totalCommitteeRollCalls ?? 0,
      specialSessionFloorVotes: specialManifest.summary?.totalFloorRollCalls ?? 0,
      indexedBills86Rto89R: billHistoryManifest.summary?.grandTotalBillsIndexed ?? 0,
      witnessListCatalogCount: witnessCatalogManifest.summary?.totalWitnessListFiles ?? 0,
      parsedWitnessHearings89R: witness89RManifest.summary?.witnessListFilesCollected ?? 0,
      parsedWitnessEntries89R: witness89RManifest.summary?.totalWitnessEntries ?? 0,
    },
  };

  return cachedIndexes;
}

// ---------------------------------------------------------------------------
// Resolve member identity cleanly across seatId, tx-lrl:<id>, or LRL integer
// ---------------------------------------------------------------------------

export interface ResolvedTexasTarget {
  seatId: string | null;
  lrlId: number | null;
  name: string;
  party: string | null;
  chamber: 'house' | 'senate' | null;
  district: number | null;
  status90R: string | null;
  vacant: boolean;
  seat: RawRosterSeat | null;
  crosswalk: RawCrosswalkMember | null;
}

export function resolveTexasMemberTarget(identifier: string): ResolvedTexasTarget | null {
  const idx = getIndexes();
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  // Reject Minnesota keys fail-closed
  if (/^lrl:/i.test(trimmed)) return null;

  // A filer can be researched independently of election or legislative service.
  const filer = /^tx-tec:(\d+)$/.exec(trimmed)?.[1];
  if (filer) {
    if (!idx.tecFinanceByFiler.has(filer)) return null;
    return { seatId: null, lrlId: null, name: trimmed, party: null, chamber: null, district: null,
      status90R: 'withheld_before_asof', vacant: false, seat: null, crosswalk: null };
  }

  // 1. Canonical seatId or URL slug (`TX-H-001`, `house-1`, `senate-14`, `house:1`)
  const seatId = normalizeTexasSeatId(trimmed);
  if (seatId) {
    const seat = idx.seatById.get(seatId);
    if (!seat) return null;
    const crosswalk = seat.lrlMemberId ? (idx.crosswalkByLrl.get(seat.lrlMemberId) ?? null) : null;
    return {
      seatId: seat.seatId,
      lrlId: seat.lrlMemberId,
      name: seat.vacant ? `Vacant (${seat.chamber === 'senate' ? 'SD' : 'HD'}-${seat.district})` : (seat.electedMemberName ?? crosswalk?.fullName ?? seat.seatId),
      party: seat.party,
      chamber: seat.chamber,
      district: seat.district,
      status90R: seat.status,
      vacant: seat.vacant,
      seat,
      crosswalk,
    };
  }

  // 2. Strict `tx-lrl:<digits>` or pure positive LRL integer
  const lrlId = extractTexasLrlId(trimmed) ?? (/^[1-9]\d{1,6}$/.test(trimmed) ? Number(trimmed) : null);
  if (lrlId !== null) {
    const seat = idx.seatByLrl.get(lrlId) ?? null;
    const crosswalk = idx.crosswalkByLrl.get(lrlId) ?? null;
    if (!seat && !crosswalk) return null;
    const chamberRaw = seat?.chamber ?? (crosswalk?.latestChamber === 'senate' ? 'senate' : crosswalk?.latestChamber === 'house' ? 'house' : null);
    return {
      seatId: seat?.seatId ?? null,
      lrlId,
      name: seat?.electedMemberName ?? crosswalk?.fullName ?? `tx-lrl:${lrlId}`,
      party: seat?.party ?? crosswalk?.party ?? null,
      chamber: chamberRaw,
      district: seat?.district ?? crosswalk?.latestDistrict ?? null,
      status90R: seat?.status ?? 'former_member',
      vacant: seat?.vacant ?? false,
      seat,
      crosswalk,
    };
  }

  return null;
}

function matchPrintedNameInRoll(
  rollNames: readonly string[],
  printedSet: ReadonlySet<string>,
  fallbackSurname: string,
): boolean {
  for (const raw of rollNames) {
    const clean = raw.trim().toLowerCase();
    if (printedSet.has(clean)) return true;
    if (fallbackSurname && clean === fallbackSurname) return true;
  }
  return false;
}

function deduplicateAndSort(records: readonly UnifiedTexasEvidenceRecord[]): UnifiedTexasEvidenceRecord[] {
  const seen = new Map<string, UnifiedTexasEvidenceRecord>();
  for (const r of records) {
    if (!seen.has(r.key)) seen.set(r.key, r);
  }
  return [...seen.values()].sort((a, b) => {
    const ta = parseInstant(a.usableAfter) ?? 0;
    const tb = parseInstant(b.usableAfter) ?? 0;
    if (tb !== ta) return tb - ta;
    return a.key.localeCompare(b.key);
  });
}

export function summarizeUnifiedTexasEvidence(
  records: readonly UnifiedTexasEvidenceRecord[],
  maxRecent = 20,
): UnifiedTexasEvidenceSummary {
  const deduped = deduplicateAndSort(records);
  const countsByFamily = emptyCounts();
  let canonicalDbCount = 0;
  let stage1CorpusCount = 0;
  let latestMs: number | null = null;

  for (const record of deduped) {
    countsByFamily[record.family] += 1;
    if (record.origin === 'canonical_db') canonicalDbCount += 1;
    else stage1CorpusCount += 1;
    const at = parseInstant(record.usableAfter);
    if (at !== null && (latestMs === null || at > latestMs)) latestMs = at;
  }

  const latestUsableAfter = latestMs !== null ? new Date(latestMs).toISOString() : null;
  const digestPayload = deduped
    .map((r) => `${r.key}|${r.family}|${r.sourceSha256 ?? ''}|${r.usableAfter ?? ''}`)
    .join('\n');
  const coverageDigestSha256 = createHash('sha256').update(digestPayload).digest('hex');

  return {
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-tx',
    total: deduped.length,
    canonicalDbCount,
    stage1CorpusCount,
    countsByFamily,
    latestUsableAfter,
    coverageDigestSha256,
    recentRecords: deduped.slice(0, Math.max(0, maxRecent)),
  };
}

// ---------------------------------------------------------------------------
// Core Stage 2 Member Evidence Reader (strictly as-of safe)
// ---------------------------------------------------------------------------

export interface TexasMemberCommitteeVoteSessionSummary {
  session: string;
  totalVotes: number;
  ayes: number;
  nays: number;
  other: number;
  committees: string[];
  billIds: string[];
  latestDate: string;
  sampleSourceUrl: string;
}

let cachedCommitteeVotesByLrl: Map<number, TexasMemberCommitteeVoteSessionSummary[]> | null = null;

function isVerifiedCommitteeRoll(vote: {
  hasNamedBallots: boolean;
  tallyVerified?: boolean;
  uniqueMemberChoices?: boolean;
  quarantined?: boolean;
  ballots?: Array<{ id?: number | null }>;
}): boolean {
  if (!vote.hasNamedBallots || !Array.isArray(vote.ballots)) return false;
  if (vote.quarantined === true || vote.tallyVerified === false || vote.uniqueMemberChoices === false) return false;
  const seen = new Set<number>();
  for (const b of vote.ballots) {
    if (typeof b.id === 'number' && b.id > 0) {
      if (seen.has(b.id)) return false;
      seen.add(b.id);
    }
  }
  return true;
}

function getCommitteeVotesByLrl(): Map<number, TexasMemberCommitteeVoteSessionSummary[]> {
  if (cachedCommitteeVotesByLrl) return cachedCommitteeVotesByLrl;
  const doc = readTexasJson<{
    votes: Array<{
      session: string;
      committeeName: string;
      date: string;
      billId?: string | null;
      hasNamedBallots: boolean;
      tallyVerified?: boolean;
      uniqueMemberChoices?: boolean;
      quarantined?: boolean;
      ballots: Array<{ v: string; id?: number | null }>;
      sourcePath?: string;
    }>;
  }>('committee-votes-87r-89r-20261225.json.gz');

  const agg = new Map<
    string,
    {
      lrlId: number;
      session: string;
      totalVotes: number;
      ayes: number;
      nays: number;
      other: number;
      committees: Set<string>;
      billIds: Set<string>;
      latestDate: string;
      sampleSourceUrl: string;
    }
  >();

  for (const vote of doc.votes) {
    if (!isVerifiedCommitteeRoll(vote)) continue;
    const url = vote.sourcePath ? `https://capitol.texas.gov/${vote.sourcePath.replace(/^\/+/, '')}` : 'https://capitol.texas.gov/';
    for (const b of vote.ballots) {
      if (typeof b.id !== 'number' || b.id <= 0) continue;
      const key = `${b.id}:${vote.session}`;
      let cur = agg.get(key);
      if (!cur) {
        cur = {
          lrlId: b.id,
          session: vote.session,
          totalVotes: 0,
          ayes: 0,
          nays: 0,
          other: 0,
          committees: new Set<string>(),
          billIds: new Set<string>(),
          latestDate: vote.date,
          sampleSourceUrl: url,
        };
        agg.set(key, cur);
      }
      cur.totalVotes += 1;
      const vNorm = b.v.toLowerCase();
      if (vNorm === 'aye' || vNorm === 'yea') cur.ayes += 1;
      else if (vNorm === 'nay' || vNorm === 'no') cur.nays += 1;
      else cur.other += 1;
      if (vote.committeeName) cur.committees.add(vote.committeeName);
      if (vote.billId) cur.billIds.add(vote.billId);
      if (vote.date && vote.date > cur.latestDate) {
        cur.latestDate = vote.date;
        cur.sampleSourceUrl = url;
      }
    }
  }

  const out = new Map<number, TexasMemberCommitteeVoteSessionSummary[]>();
  for (const entry of agg.values()) {
    const list = out.get(entry.lrlId) ?? [];
    list.push({
      session: entry.session,
      totalVotes: entry.totalVotes,
      ayes: entry.ayes,
      nays: entry.nays,
      other: entry.other,
      committees: [...entry.committees].sort(),
      billIds: [...entry.billIds].sort(),
      latestDate: entry.latestDate,
      sampleSourceUrl: entry.sampleSourceUrl,
    });
    out.set(entry.lrlId, list);
  }
  for (const list of out.values()) {
    list.sort((a, b) => b.session.localeCompare(a.session));
  }
  cachedCommitteeVotesByLrl = out;
  return out;
}

export interface VerifiedTexasMemberDossier {
  provisionalIdentity?: TexasProvisionalIdentity | null;
  target: ResolvedTexasTarget;
  summary: UnifiedTexasEvidenceSummary;
  records: UnifiedTexasEvidenceRecord[];
  /** Where the Stage 2 receipts in this result came from. */
  stage2Receipts?: Stage2ReceiptSource;
  tecFinance: RawTecFinanceMember | null;
  tecLobbying: RawTecLobbyMember | null;
  scorecards: RawScorecardEntry[];
  committees89R: Array<{ committeeCode: string; committeeName: string; role: string }>;
  committeeVoteSessions: TexasMemberCommitteeVoteSessionSummary[];
  prefiles90R: RawPrefileBill[];
  gamblingVotes: Array<{
    eventKey: string;
    session: string;
    chamber: 'house' | 'senate';
    occurredOn: string;
    billIdentifier: string;
    motionText: string;
    choice: 'yea' | 'nay' | 'other';
    tally: string;
    sourceUrl: string;
  }>;
  officialWebsite: RawOfficialWebsiteMember | null;
  mediaProfile: RawMediaSeatProfile | null;
  tecOutsideSpending: TexasMemberOutsideSpendingSnapshot | null;
  waveStatements: TexasWaveStatementItem[];
  waveQuestionnaires: TexasWaveQuestionnaireItem[];
}

/**
 * Reads all verified Stage 1 Texas evidence records for a single Texas seat or
 * LRL legislator, applying strict fail-closed `asOf` temporal filtering across
 * BOTH `records` AND every nested dossier object.
 */
function rosterAvailable(ms: number | null): boolean {
  return ms === null || isAvailableAsOf(toIsoDateFloor(getIndexes().roster.collectedAtUtc), ms);
}

function pastTerms(member: RawCrosswalkMember, ms: number) {
  return TEXAS_HISTORICAL_SOURCE_CODES.flatMap((session) => {
    const seat = member.sessionSeats?.[session];
    if (!seat || !member.sessionsServed.includes(session)) return [];
    const window = resolveTexasHistoricalServiceWindow(session, member.yearsRaw, member.sessionServiceWindows?.[session]);
    if (!window || !isAvailableAsOf(toIsoDateFloor(window.startsOn), ms)) return [];
    return [{ ...seat, session, ...window }];
  });
}

// Resolve by historical service, never by the eventual winner of this district.
// A person lookup follows that person across seats. A seat lookup requires a unique incumbent.
function targetAtCutoff(target: ResolvedTexasTarget, identifier: string, ms: number | null): ResolvedTexasTarget {
  if (ms === null || rosterAvailable(ms)) return target;
  const bySeat = Boolean(normalizeTexasSeatId(identifier.trim()));
  const day = new Date(ms).toISOString().slice(0, 10);
  let member = target.crosswalk;
  if (bySeat) {
    const occupants = [...getIndexes().crosswalkByLrl.values()].filter((m) =>
      pastTerms(m, ms).some(t => t.chamber === target.chamber && t.district === target.district && t.endsOn >= day));
    member = occupants.length === 1 ? occupants[0] : null;
  }
  const terms = member ? pastTerms(member, ms) : [];
  const early = !bySeat && member ? members86R[member.lrlMemberId] : null;
  if (early && member && !terms.length && texasHistoricalRoles(member.lrlMemberId)
      .some(r => r.session === '86R' && isAvailableAsOf(r.usableAfter, ms))) {
    return { seatId: null, lrlId: member.lrlMemberId, name: early.name, party: early.party,
      chamber: early.chamber, district: early.district, status90R: 'withheld_before_asof',
      vacant: false, seat: null, crosswalk: null };
  }
  const last = terms.at(-1);
  const sessions = terms.map(t => t.session);
  const crosswalk: RawCrosswalkMember | null = member && last ? {
    lrlMemberId: member.lrlMemberId, fullName: member.fullName, sortName: member.sortName,
    party: member.party, latestChamber: last.chamber, latestDistrict: last.district,
    sessionsServed: sessions, homeCityCounty: null, lrlProfileUrl: member.lrlProfileUrl,
    officialPageUrl: null, committees89R: [], is90RVerifiedReference: false,
    journalPrintedNames: Object.fromEntries(Object.entries(member.journalPrintedNames)
      .filter(([key]) => sessions.some(session => key.startsWith(session + ':')))),
  } : null;
  const seat = bySeat ? target.seat : null;
  const historicalSeat: RawRosterSeat | null = seat ? {
    seatId: seat.seatId, chamber: seat.chamber, district: seat.district, electedMemberName: null,
    party: null, status: 'withheld_before_asof', vacant: false, lrlMemberId: crosswalk?.lrlMemberId ?? null,
    wikiSlug: null, prior89RMember: null, flippedParty: false, election2026: null, filed90RBillCount: 0,
    districtPartisanship: isAvailableAsOf(toIsoDateFloor('2025-01-15'), ms) ? seat.districtPartisanship : null,
  } : null;
  return {
    seatId: seat?.seatId ?? null, lrlId: crosswalk?.lrlMemberId ?? null,
    name: crosswalk?.fullName ?? seat?.seatId ?? identifier.trim(), party: crosswalk?.party ?? null,
    chamber: seat?.chamber ?? (last?.chamber === 'house' || last?.chamber === 'senate' ? last.chamber : null),
    district: seat?.district ?? last?.district ?? null, status90R: 'withheld_before_asof',
    vacant: false, seat: historicalSeat, crosswalk,
  };
}

export function readVerifiedTexasMemberEvidence(
  identifier: string,
  options: { asOf?: string } = {},
): VerifiedTexasMemberDossier | null {
  const target = resolveTexasMemberTarget(identifier);
  if (!target) return null;

  const cutoff = parseTexasCutoffInstant(options.asOf);
  if (!cutoff.valid) {
    return {
      target: targetAtCutoff(target, identifier, 0),
      summary: summarizeUnifiedTexasEvidence([], 0),
      records: [],
      tecFinance: null,
      tecLobbying: null,
      scorecards: [],
      committees89R: [],
      committeeVoteSessions: [],
      prefiles90R: [],
      gamblingVotes: [],
      officialWebsite: null,
      mediaProfile: null,
      tecOutsideSpending: null,
      waveStatements: [],
      waveQuestionnaires: [],
    };
  }

  const idx = getIndexes();
  const asOfMs = cutoff.ms;
  const safeTarget = targetAtCutoff(target, identifier, asOfMs);
  const current = rosterAvailable(asOfMs);
  const filerId = /^tx-tec:(\d+)$/.exec(identifier.trim())?.[1];
  const out: UnifiedTexasEvidenceRecord[] = [];

  const pushIfAvailable = (rec: UnifiedTexasEvidenceRecord): boolean => {
    if (isAvailableAsOf(rec.usableAfter, asOfMs)) {
      out.push(rec);
      return true;
    }
    return false;
  };

  const seat = safeTarget.seat;
  const crosswalk = safeTarget.crosswalk;
  const seatId = safeTarget.seatId;
  const lrlId = safeTarget.lrlId;

  // The review is a separate publication vintage. Discovery links and the
  // unverified queue are never evidence. A press mention implies no position.
  if (current && seat && !seat.vacant && seat.electedMemberName && isAvailableAsOf(TEXAS_REVIEWED_AT,asOfMs)) {
    const indexed = isAvailableAsOf(TEXAS_SEARCH_AT, asOfMs);
    if (indexed) {
      for (const item of searchReview.sources) {
        if (item.seatId !== seatId || item.owner !== seat.electedMemberName) continue;
        const website = item.kind === 'Campaign website';
        pushIfAvailable({
          key: PLATFORM_PREFIX + seatId + ':' + item.sha,
          family: website ? 'website' : 'scorecard_questionnaire',
          origin: 'stage1_corpus', seatId, lrlId, billIdentifier: null, sessionSlug: null,
          label: item.kind + ' · ' + item.owner, excerpt: item.summary,
          documentTerms: item.terms, choice: null, stance: null,
          sourceUrl: item.url, sourceSha256: item.sha,
          usableAfter: Date.parse(item.observed) > Date.parse(TEXAS_SEARCH_AT) ? item.observed : TEXAS_SEARCH_AT,
          gamblingRelated: isTexasGamblingCaption(item.terms.join(' ')),
        });
      }
    }
    for (const item of sourceReview.publications) {
      if (item.seatId!==seatId || item.owner!==seat.electedMemberName) continue;
      const proof = indexed ? publicationTerms.get(item.ordinal) : undefined;
      const terms = proof?.sha === item.sourceSha256 ? proof.terms : undefined;
      pushIfAvailable({
        key:PUBLICATION_PREFIX+item.ordinal, family:item.kind==='Candidate site'?'website':'context',
        origin:'stage1_corpus', seatId, lrlId, billIdentifier:null, sessionSlug:null,
        label:item.label, excerpt:null, choice:null, stance:null, sourceUrl:item.sourceUrl,
        ...(terms ? { documentTerms: terms } : {}),
        sourceSha256:item.sourceSha256, usableAfter:terms ? TEXAS_SEARCH_AT : Date.parse(item.observed)>Date.parse(TEXAS_REVIEWED_AT)
          ? item.observed : TEXAS_REVIEWED_AT,
        gamblingRelated:isTexasGamblingCaption(item.label) || isTexasGamblingCaption(terms?.join(" ")),
      });
    }
    if (isAvailableAsOf(TEXAS_REVIEW_SUPPLEMENT_AT, asOfMs)) {
      for (const item of sourceReviewSupplement.publications) {
        if (item.seatId !== seatId || item.owner !== seat.electedMemberName) continue;
        const usableAfter =
          Date.parse(item.observed) > Date.parse(TEXAS_REVIEW_SUPPLEMENT_AT)
            ? item.observed
            : TEXAS_REVIEW_SUPPLEMENT_AT;
        pushIfAvailable({
          key: PUBLICATION_SUPPLEMENT_PREFIX + item.ordinal,
          family: 'context',
          origin: 'stage1_corpus',
          seatId,
          lrlId,
          billIdentifier: null,
          sessionSlug: null,
          label: item.label,
          excerpt: null,
          documentTerms: item.terms,
          choice: null,
          stance: null,
          sourceUrl: item.sourceUrl,
          sourceSha256: item.sourceSha256,
          usableAfter,
          gamblingRelated: isTexasGamblingCaption(item.label) || isTexasGamblingCaption(item.terms.join(' ')),
        });
      }
    }
  }
  if (lrlId !== null && isAvailableAsOf(TEXAS_REVIEW_SUPPLEMENT_AT, asOfMs)) {
    for (const item of sourceReviewSupplement.publications) {
      if (item.seatId !== null || item.lrlId !== lrlId) continue;
      const usableAfter =
        Date.parse(item.observed) > Date.parse(TEXAS_REVIEW_SUPPLEMENT_AT)
          ? item.observed
          : TEXAS_REVIEW_SUPPLEMENT_AT;
      pushIfAvailable({
        key: PUBLICATION_SUPPLEMENT_PREFIX + item.ordinal,
        family: 'context',
        origin: 'stage1_corpus',
        seatId: null,
        lrlId,
        billIdentifier: null,
        sessionSlug: null,
        label: item.label,
        excerpt: null,
        documentTerms: item.terms,
        choice: null,
        stance: null,
        sourceUrl: item.sourceUrl,
        sourceSha256: item.sourceSha256,
        usableAfter,
        gamblingRelated: isTexasGamblingCaption(item.label) || isTexasGamblingCaption(item.terms.join(' ')),
      });
    }
  }

  // 1. 90R Seat context, 2026 election result, and TLC district partisanship
  if (seat) {
    const chamberRosterSrc =
      seat.chamber === 'senate'
        ? (idx.roster.sources.find((s) => /senate/i.test(s.url)) ?? idx.roster.sources[0])
        : (idx.roster.sources.find((s) => /house/i.test(s.url) && !/proc12212026/i.test(s.url)) ?? idx.roster.sources[0]);

    if (seat.election2026 && !seat.vacant) {
      const e = seat.election2026;
      const excerpt = e.uncontested
        ? `Uncontested (${seat.party ?? '—'}) · ${e.winnerVotes ? e.winnerVotes.toLocaleString('en-US') + ' votes' : 'uncontested'}`
        : e.upIn2026 === false
          ? `Senate holdover (${seat.party ?? '—'}) — not on 2026 ballot`
          : `${seat.electedMemberName} (${seat.party ?? '—'}) ${e.winnerPct?.toFixed(1) ?? '—'}% (${e.winnerVotes?.toLocaleString('en-US') ?? '—'} votes)${e.runnerUpName ? ` vs ${e.runnerUpName} (${e.runnerUpParty ?? '—'}) · margin +${e.marginPct?.toFixed(1) ?? '—'} pts` : ''}`;
      const electionSourceUrl = e.sourceUrl ?? chamberRosterSrc?.url ?? 'https://lrl.texas.gov/';
      const electionSourceSha256 = e.sourceSha256 ?? chamberRosterSrc?.sha256 ?? null;
      pushIfAvailable({
        key: `tx:roster-2026:${seat.seatId}`,
        family: 'context',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: '90r',
        label: `90R Texas seat & 2026 election (${seat.seatId} · ${seat.status.replaceAll('_', ' ')})`,
        excerpt,
        choice: null,
        stance: null,
        sourceUrl: electionSourceUrl,
        sourceSha256: electionSourceSha256,
        usableAfter: toIsoDateFloor(idx.roster.collectedAtUtc),
        gamblingRelated: false,
      });
    } else if (seat.vacant) {
      const proc = seat.vacancyProclamation;
      pushIfAvailable({
        key: `tx:roster-vacant:${seat.seatId}`,
        family: 'context',
        origin: 'stage1_corpus',
        seatId,
        lrlId: null,
        billIdentifier: null,
        sessionSlug: '90r',
        label: `90R Texas vacant seat hold (${seat.seatId})`,
        excerpt: seat.vacancyNote
          ? seat.vacancyNote
          : `Seat currently vacant pending special election / swearing-in · prior 89R member: ${seat.prior89RMember?.name ?? 'recorded'}`,
        choice: null,
        stance: null,
        sourceUrl: proc?.url ?? chamberRosterSrc?.url ?? 'https://lrl.texas.gov/',
        sourceSha256: proc?.sha256 ?? chamberRosterSrc?.sha256 ?? null,
        usableAfter: toIsoDateFloor(proc?.issuedOn ?? '2026-12-25'),
        gamblingRelated: false,
      });
    }

    if (seat.districtPartisanship) {
      const dp = seat.districtPartisanship;
      const dpSource = idx.districtPartisanshipShaByChamber[seat.chamber];
      const parts = [
        dp.partisanBand ? `Band: ${dp.partisanBand.replaceAll('_', ' ')}` : null,
        typeof dp.pres2024RepMinusDemPct === 'number' ? `2024 Pres R−D: ${dp.pres2024RepMinusDemPct > 0 ? '+' : ''}${dp.pres2024RepMinusDemPct.toFixed(1)}` : null,
        typeof dp.gov2022RepMinusDemPct === 'number' ? `2022 Gov R−D: ${dp.gov2022RepMinusDemPct > 0 ? '+' : ''}${dp.gov2022RepMinusDemPct.toFixed(1)}` : null,
        typeof dp.composite2020To2024TopTicketRepMinusDemPct === 'number'
          ? `2020–24 composite R−D: ${dp.composite2020To2024TopTicketRepMinusDemPct > 0 ? '+' : ''}${dp.composite2020To2024TopTicketRepMinusDemPct.toFixed(1)}`
          : null,
      ].filter(Boolean);
      pushIfAvailable({
        key: `tx:district-partisanship:${seat.seatId}`,
        family: 'context',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: '90r',
        label: `Texas Legislative Council district partisanship (${seat.chamber === 'senate' ? 'SD' : 'HD'}-${seat.district})`,
        excerpt: parts.join(' · '),
        choice: null,
        stance: null,
        sourceUrl: dpSource?.url ?? 'https://data.capitol.texas.gov/dataset/comprehensive-election-datasets-redistricting',
        sourceSha256: dpSource?.sha256 ?? null,
        usableAfter: toIsoDateFloor('2025-01-15'),
        gamblingRelated: false,
      });
    }
  }

  // 2. Official TEC Campaign Finance 2021-2026 (COH + SPAC + statewide)
  // Point-in-time reconstruction: when `asOf` is specified and amendment `reportHistory`
  // (or `reports`) is available, select the exact report version active on `asOf` using
  // half-open `[receivedDt, supersededOnReceivedDt)` intervals so amended filing periods
  // retain their pre-amendment report before replacement and never double-count.
  const rawTecFinance =
    (filerId ? idx.tecFinanceByFiler.get(filerId) : undefined) ??
    (current && seatId ? idx.tecFinanceBySeat.get(seatId) : undefined) ??
    (lrlId ? idx.tecFinanceByLrl.get(lrlId) : undefined) ??
    null;
  let eligibleTecFinance: RawTecFinanceMember | null = null;
  if (rawTecFinance && rawTecFinance.tecFilers.length > 0) {
    let projectedTec: RawTecFinanceMember | null = rawTecFinance;
    let tecUsableAfter =
      toIsoDateFloor(rawTecFinance.totals2021To2026.latestReceivedDt ?? idx.tecFinanceMeta.collectedAtUtc) ??
      idx.tecFinanceMeta.collectedAtUtc;

    const historyPool =
      Array.isArray(rawTecFinance.reportHistory) && rawTecFinance.reportHistory.length > 0
        ? rawTecFinance.reportHistory
        : (rawTecFinance.reports ?? []);

    if (asOfMs !== null || filerId) {
      const end = asOfMs ?? Number.POSITIVE_INFINITY;
      const eligibleReports = historyPool.filter((rep) => {
        if (filerId && rep.filerIdent !== filerId) return false;
        const repUsable = toIsoDateFloor(rep.receivedDt);
        const repMs = parseInstant(repUsable);
        if (repMs === null || repMs >= end) return false;
        if (rep.supersededOnReceivedDt) {
          const supMs = parseInstant(toIsoDateFloor(rep.supersededOnReceivedDt));
          if (supMs !== null && supMs < end) return false;
        }
        return true;
      });
      const sanitizedEligibleReports = eligibleReports.map((rep) => ({
        ...rep,
        isSuperseded: false,
        supersededOnReceivedDt: null,
      }));
      const currentActiveIds = new Set((rawTecFinance.reports ?? []).map((r) => r.reportInfoIdent));
      const matchesCurrentSnapshot =
        eligibleReports.length === currentActiveIds.size &&
        eligibleReports.every((r) => currentActiveIds.has(r.reportInfoIdent));

      if (eligibleReports.length === 0) {
        projectedTec = null;
      } else if (!current || filerId || !matchesCurrentSnapshot) {
        const byCycle: RawTecFinanceMember['byCycle'] = {
          '2021-2022': { raised: 0, spent: 0, reports: 0, latestPeriodEnd: null, latestReceivedDt: null, latestCashOnHand: null, latestLoanBalance: null },
          '2023-2024': { raised: 0, spent: 0, reports: 0, latestPeriodEnd: null, latestReceivedDt: null, latestCashOnHand: null, latestLoanBalance: null },
          '2025-2026': { raised: 0, spent: 0, reports: 0, latestPeriodEnd: null, latestReceivedDt: null, latestCashOnHand: null, latestLoanBalance: null },
        };
        const filerStats = new Map<
          string,
          { raised: number; spent: number; reports: number; latestPeriodEnd: string | null; latestReceivedDt: string | null; latestCashOnHand: number | null; latestLoanBalance: number | null }
        >();
        let totalRaised = 0;
        let totalSpent = 0;
        let latestPeriodEnd: string | null = null;
        let latestReceivedDt: string | null = null;
        let latestCashOnHand: number | null = null;
        let latestLoanBalance: number | null = null;

        for (const rep of sanitizedEligibleReports) {
          totalRaised += rep.raised;
          totalSpent += rep.spent;
          if (!byCycle[rep.cycle]) {
            byCycle[rep.cycle] = { raised: 0, spent: 0, reports: 0, latestPeriodEnd: null, latestReceivedDt: null, latestCashOnHand: null, latestLoanBalance: null };
          }
          const cb = byCycle[rep.cycle];
          cb.raised = Math.round((cb.raised + rep.raised) * 100) / 100;
          cb.spent = Math.round((cb.spent + rep.spent) * 100) / 100;
          cb.reports += 1;
          if (rep.periodEndDt && (!cb.latestPeriodEnd || rep.periodEndDt >= cb.latestPeriodEnd)) {
            cb.latestPeriodEnd = rep.periodEndDt;
            if (rep.cashOnHand !== null) cb.latestCashOnHand = rep.cashOnHand;
            if (rep.loanBalance !== null) cb.latestLoanBalance = rep.loanBalance;
          }
          if (rep.receivedDt && (!cb.latestReceivedDt || rep.receivedDt > cb.latestReceivedDt)) {
            cb.latestReceivedDt = rep.receivedDt;
          }

          const fs = filerStats.get(rep.filerIdent) ?? {
            raised: 0,
            spent: 0,
            reports: 0,
            latestPeriodEnd: null,
            latestReceivedDt: null,
            latestCashOnHand: null,
            latestLoanBalance: null,
          };
          fs.raised = Math.round((fs.raised + rep.raised) * 100) / 100;
          fs.spent = Math.round((fs.spent + rep.spent) * 100) / 100;
          fs.reports += 1;
          if (rep.periodEndDt && (!fs.latestPeriodEnd || rep.periodEndDt >= fs.latestPeriodEnd)) {
            fs.latestPeriodEnd = rep.periodEndDt;
            if (rep.cashOnHand !== null) fs.latestCashOnHand = rep.cashOnHand;
            if (rep.loanBalance !== null) fs.latestLoanBalance = rep.loanBalance;
          }
          if (rep.receivedDt && (!fs.latestReceivedDt || rep.receivedDt > fs.latestReceivedDt)) {
            fs.latestReceivedDt = rep.receivedDt;
          }
          filerStats.set(rep.filerIdent, fs);

          if (rep.periodEndDt && (!latestPeriodEnd || rep.periodEndDt >= latestPeriodEnd)) {
            latestPeriodEnd = rep.periodEndDt;
            if (rep.cashOnHand !== null) latestCashOnHand = rep.cashOnHand;
            if (rep.loanBalance !== null) latestLoanBalance = rep.loanBalance;
          }
          if (rep.receivedDt && (!latestReceivedDt || rep.receivedDt > latestReceivedDt)) {
            latestReceivedDt = rep.receivedDt;
          }
        }

        const filteredFilers = rawTecFinance.tecFilers
          .filter((f) => filerStats.has(f.filerIdent))
          .map((f) => {
            const fs = filerStats.get(f.filerIdent)!;
            return {
              filerIdent: f.filerIdent, filerTypeCd: f.filerTypeCd,
              filerName: f.filerName, status: 'withheld_before_asof',
              raised: fs.raised,
              spent: fs.spent,
              reports: fs.reports,
              itemizedContribCount: 0,
              itemizedContribAmount: 0,
              latestPeriodEnd: fs.latestPeriodEnd,
              latestReceivedDt: fs.latestReceivedDt,
              latestCashOnHand: fs.latestCashOnHand,
              latestLoanBalance: fs.latestLoanBalance,
            };
          });

        tecUsableAfter = toIsoDateFloor(latestReceivedDt ?? idx.tecFinanceMeta.collectedAtUtc) ?? idx.tecFinanceMeta.collectedAtUtc;
        projectedTec = {
          targetKey: filerId ? `tec:${filerId}` : `lrl:${lrlId}`,
          lrlMemberId: lrlId, seatId90R: null, is90RMember: false, status90R: 'withheld_before_asof',
          fullName: filerId ? filteredFilers[0]?.filerName ?? safeTarget.name : safeTarget.name,
          party: safeTarget.party,
          tecFilers: filteredFilers.length > 0 ? filteredFilers : rawTecFinance.tecFilers.slice(0, 0),
          totals2021To2026: {
            raised: Math.round(totalRaised * 100) / 100,
            spent: Math.round(totalSpent * 100) / 100,
            reports: sanitizedEligibleReports.length,
            itemizedContribCount: 0,
            itemizedContribAmount: 0,
            latestPeriodEnd,
            latestReceivedDt,
            latestCashOnHand,
            latestLoanBalance,
            gamblingIndustryContribAmount: 0,
            gamblingIndustryContribCount: 0,
          },
          byCycle,
          reports: sanitizedEligibleReports,
          reportHistory: sanitizedEligibleReports,
          topDonors: [],
          gamblingIndustryDonors: [],
          isPointInTimeSnapshot: true,
          itemizedDonorsHeldForHistoricalCutoff: true,
        };
      } else {
        // Current active snapshot matches eligible reports at asOfMs; still filter
        // reportHistory so no post-asOf supersededOnReceivedDt can ever leak.
        const safeHistory = historyPool
          .filter((rep) => {
            const repUsable = toIsoDateFloor(rep.receivedDt ?? idx.tecFinanceMeta.collectedAtUtc);
            const repMs = parseInstant(repUsable);
            return repMs !== null && repMs < end;
          })
          .map((rep) => {
            if (!rep.supersededOnReceivedDt) return rep;
            const supMs = parseInstant(toIsoDateFloor(rep.supersededOnReceivedDt));
            if (supMs === null || supMs >= end) {
              return { ...rep, isSuperseded: false, supersededOnReceivedDt: null };
            }
            return rep;
          });
        projectedTec = {
          ...rawTecFinance,
          reports: sanitizedEligibleReports,
          reportHistory: safeHistory,
        };
      }
    }

    if (projectedTec && projectedTec.tecFilers.length > 0) {
      const t = projectedTec.totals2021To2026;
      const filerTypes = [...new Set(projectedTec.tecFilers.map((f) => f.filerTypeCd))].join('/');
      const topDonor = projectedTec.topDonors[0];
      const parts = [
        projectedTec.isPointInTimeSnapshot
          ? `Point-in-time through ${t.latestReceivedDt ?? 'cutoff'}: Raised $${Math.round(t.raised).toLocaleString('en-US')} · Spent $${Math.round(t.spent).toLocaleString('en-US')} (${t.reports} reports)`
          : `Raised $${Math.round(t.raised).toLocaleString('en-US')} · Spent $${Math.round(t.spent).toLocaleString('en-US')} (${t.reports} reports, ${t.itemizedContribCount} itemized receipts)`,
        t.latestCashOnHand !== null ? `Cash on hand $${Math.round(t.latestCashOnHand).toLocaleString('en-US')}` : null,
        topDonor ? `Top donor: ${topDonor.donor} ($${Math.round(topDonor.amount).toLocaleString('en-US')})` : null,
        t.gamblingIndustryContribAmount > 0
          ? `Gambling-industry donors: $${Math.round(t.gamblingIndustryContribAmount).toLocaleString('en-US')} (${t.gamblingIndustryContribCount} receipts — non-inferential context)`
          : null,
      ].filter(Boolean);

      const kept = pushIfAvailable({
        key: `tx:tec-finance:${projectedTec.targetKey}`,
        family: 'campaign_finance',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: '89r',
        label: `TEC 2021–2026 campaign finance (${projectedTec.tecFilers.length} ${filerTypes} filer${projectedTec.tecFilers.length === 1 ? '' : 's'})`,
        excerpt: parts.join(' · '),
        choice: null,
        stance: null,
        sourceUrl: idx.tecFinanceMeta.url,
        sourceSha256: idx.tecFinanceMeta.sha256,
        usableAfter: tecUsableAfter,
        gamblingRelated: t.gamblingIndustryContribAmount > 0,
      });
      if (kept) {
        eligibleTecFinance = projectedTec;
        if (filerId) safeTarget.name = projectedTec.fullName;
      }
    }
  }

  // 3. Official TEC Lobbying Disclosures 2021-2026
  const rawTecLobbying =
    (current && seatId ? idx.tecLobbyBySeat.get(seatId) : undefined) ??
    (lrlId ? idx.tecLobbyByLrl.get(lrlId) : undefined) ??
    null;
  let eligibleTecLobbying: RawTecLobbyMember | null = null;
  if (current && rawTecLobbying && rawTecLobbying.totalLobbyRecipientItems > 0) {
    const years = Object.keys(rawTecLobbying.byYear).sort();
    const topClient = rawTecLobbying.topClients[0];
    const parts = [
      `${rawTecLobbying.totalLobbyRecipientItems} recipient-named lobby items ($${Math.round(rawTecLobbying.totalLobbyRecipientAmount).toLocaleString('en-US')}) across ${years.join(', ')}`,
      topClient ? `Top client: ${topClient.client} (${topClient.count})` : null,
      rawTecLobbying.gamblingRelatedItems > 0
        ? `Gambling-related lobby items: ${rawTecLobbying.gamblingRelatedItems} ($${Math.round(rawTecLobbying.gamblingRelatedAmount).toLocaleString('en-US')})`
        : null,
    ].filter(Boolean);
    const kept = pushIfAvailable({
      key: `tx:tec-lobby:${rawTecLobbying.targetKey}`,
      family: 'lobbying',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: null,
      sessionSlug: '89r',
      label: `TEC 2021–2026 lobbying recipient disclosures`,
      excerpt: parts.join(' · '),
      choice: null,
      stance: null,
      sourceUrl: idx.tecLobbyMeta.url,
      sourceSha256: idx.tecLobbyMeta.sha256,
      usableAfter: idx.tecLobbyMeta.collectedAtUtc,
      gamblingRelated: rawTecLobbying.gamblingRelatedItems > 0,
    });
    if (kept) eligibleTecLobbying = rawTecLobbying;
  }

  // 4. Scorecards (87R-89R Rice/Mark Jones, TAL, TFR, YCT, Environment Texas)
  // Availability uses verified publisher release timestamps (Texas Tribune / Datawrapper Last-Modified,
  // HTML article:published_time, PDF Last-Modified) where proven, and conservatively falls back to
  // fetchedAtUtc for dynamic live APIs (TFR, YCT).
  const rawScorecards = lrlId ? (idx.scorecardsByLrl.get(lrlId) ?? []) : [];
  const eligibleScorecards: RawScorecardEntry[] = [];
  for (const sc of rawScorecards) {
    const scoreDisplay = sc.scoreRaw ?? (sc.scoreNumeric !== null ? String(sc.scoreNumeric) : 'recorded');
    if (!sc.datasetUrl) continue;
    const scSha = idx.scorecardSourceSha.get(sc.datasetUrl);
    const scPublishedOn = idx.scorecardSourcePublishedOn.get(sc.datasetUrl);
    if (!scSha || !scPublishedOn) continue;
    const kept = pushIfAvailable({
      key: `tx:scorecard:${sc.scorecardKey}:${lrlId ?? seatId ?? sc.memberName}`,
      family: 'scorecard_questionnaire',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: null,
      sessionSlug: sc.session.toLowerCase(),
      label: `${sc.organization} (${sc.session}) · ${sc.metric.replaceAll('_', ' ')}`,
      excerpt: `Score: ${scoreDisplay}${sc.lifetimeScoreNumeric !== null ? ` · Lifetime: ${sc.lifetimeScoreNumeric}` : ''}`,
      choice: null,
      stance: null,
      sourceUrl: sc.datasetUrl,
      sourceSha256: scSha,
      usableAfter: toIsoDateFloor(scPublishedOn),
      gamblingRelated: false,
    });
    if (kept) eligibleScorecards.push(sc);
  }

  // 5. 89R Committee Assignments (from identity crosswalk; supports both {code,name} and {committeeCode,committeeName})
  // Availability uses each committee's official TLO appointmentDate from 89r-committee-rosters-20261225.json
  // (e.g., 2025-01-17, 2025-02-13, 2025-02-19), falling back conservatively to 2026-12-25 if absent.
  const rawCommittees89R = lrlId && crosswalk?.sessionsServed.includes('89R')
    ? idx.crosswalkByLrl.get(lrlId)?.committees89R ?? [] : [];
  const eligibleCommittees89R: Array<{ committeeCode: string; committeeName: string; role: string }> = [];
  for (const rawCmte of rawCommittees89R) {
    const committeeCode = (rawCmte.committeeCode ?? rawCmte.code ?? '').trim().toUpperCase();
    const committeeName = (rawCmte.committeeName ?? rawCmte.name ?? '').trim();
    if (!committeeCode || !committeeName) continue;
    const role = rawCmte.role || 'member';
    const appointmentDate = idx.committeeAppointmentDateByCode.get(committeeCode) ?? '2026-12-25';
    const kept = pushIfAvailable({
      key: `tx:committee-role-89r:${committeeCode}:${lrlId ?? seatId}`,
      family: 'testimony_role',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: null,
      sessionSlug: '89r',
      label: `89R Committee role · ${committeeName}`,
      excerpt: `Role: ${role.replaceAll('_', ' ')} (${committeeCode})`,
      choice: null,
      stance: null,
      sourceUrl: `https://capitol.texas.gov/Committees/MembershipCmte.aspx?LegSess=89R&CmteCode=${committeeCode}`,
      sourceSha256: idx.committeeRosterShaByCode.get(committeeCode) ?? null,
      usableAfter: toIsoDateFloor(appointmentDate),
      // Committee jurisdiction does not make an assignment gambling evidence.
      gamblingRelated: false,
    });
    if (kept) eligibleCommittees89R.push({ committeeCode, committeeName, role });
  }

  // Verified originals only. Seat-bound campaign material and term-bound official
  // sources have different owners even if the district number is identical.
  const provisional = current && seatId && !lrlId ? texasProvisionalIdentity(seatId) : null;
  const provisionalIdentity = provisional && isAvailableAsOf(provisional.fetchedAtUtc, asOfMs) ? provisional : null;
  const owned = ownedTexasSources().filter(row =>
    (row.seatId ? current && row.seatId === seatId : !!lrlId && row.lrlId === lrlId) &&
    isAvailableAsOf(row.usableAfter, asOfMs));
  for (const row of owned) {
    const terms = texasDocumentTerms(row.sourceKind, row.sourceSha256);
    pushIfAvailable({ key: row.key, family: row.family, origin: 'stage1_corpus', seatId, lrlId,
      documentTerms: terms,
      billIdentifier: null, sessionSlug: row.session.toLowerCase(), label: row.title, excerpt: null,
      choice: null, stance: null, sourceUrl: row.sourceUrl, sourceSha256: row.sourceSha256,
      usableAfter: row.usableAfter, gamblingRelated: GAMBLING_TEXT.test(row.title) || isTexasGamblingCaption(terms?.join(' ')) });
  }
  const site = owned.find(row => row.kind === 'official');
  const page = site && idx.officialWebsiteByChamberDist.get(`${site.chamber}:${site.district}`);
  const senatePress = owned.filter(row => row.kind === 'senate_press');
  const eligibleOfficialWebsite = page ? { ...page,
    pressReleases: senatePress.map(row => ({ title: row.title, date: row.publishedOn, url: row.sourceUrl })),
  } : null;
  const eligibleMediaProfile: RawMediaSeatProfile | null = current && seat && !seat.vacant && owned.length ? {
    seatId: seat.seatId, chamber: seat.chamber, district: seat.district, party: seat.party,
    electedMemberName: safeTarget.name, status: seat.status, vacant: false, lrlMemberId: lrlId,
    wikiUrl: null, bioSummary: null, ballotpediaUrl: null, votesmartUrl: null, texasTribuneUrl: null,
    campaignOrPersonalSites: owned.filter(r => r.kind === 'campaign').map(r => r.sourceUrl),
    pressCitations2026: owned.filter(r => r.kind === 'press').map(r => ({
      title: r.title, url: r.sourceUrl, date: r.publishedOn,
    })),
    officialHouseMediaCount: owned.filter(r => r.kind === 'house_media').length,
    officialHouseNewsletterCount: owned.filter(r => r.kind === 'house_newsletter').length,
    officialSenatePressReleaseCount: senatePress.length,
  } : null;

  // Linked by person across sessions, never by the present holder of a historical seat.
  if (lrlId) for (const row of texasHistoricalRoles(lrlId)) {
    const caption = texasRoleCaption(row);
    pushIfAvailable({
      key: `tx:history-role:${row.session}:${row.billIdentifier}:${row.role}:${lrlId}`,
      family: 'authorship', origin: 'stage1_corpus', seatId, lrlId,
      billIdentifier: row.billIdentifier, sessionSlug: row.session.toLowerCase(),
      label: `${row.session} ${row.billIdentifier} · ${row.role.replace('_', ' ')} · ${row.printedName}`,
      excerpt: caption, choice: null, stance: null, sourceUrl: row.sourceUrl,
      sourceSha256: row.sourceSha256, usableAfter: row.usableAfter, gamblingRelated: isTexasGamblingCaption(caption),
    });
  }
  // 90R roles remain provisional seat associations.
  const rawPrefiles90R: RawPrefileBill[] = current && !safeTarget.vacant && seatId ? [...(idx.prefilesBySeatId.get(seatId) ?? [])] : [];
  const eligiblePrefiles90R: RawPrefileBill[] = [];
  for (const bill of rawPrefiles90R) {
    const relation = texasBillRoles(bill.billIdentifier, '90R').find(r => r.seatId === seatId);
    if (!relation) continue;
    const kept = pushIfAvailable({
      key: `tx:90r-prefile:${bill.billIdentifier}:${seatId ?? lrlId}`,
      family: 'authorship',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: bill.billIdentifier,
      sessionSlug: '90r',
      label: `90R Prefiled ${bill.displayIdentifier} · ${bill.caption.slice(0, 140)}`,
      excerpt: `Filed ${bill.filedDate ?? '2026-11'} · Authors: ${bill.authors.join('; ')}${bill.gamblingTopics.length ? ` · Gambling topics: ${bill.gamblingTopics.join(', ')}` : ''}`,
      choice: null,
      stance: null,
      sourceUrl: relation.sourceUrl,
      sourceSha256: relation.sourceSha256,
      usableAfter: relation.usableAfter,
      gamblingRelated: bill.gamblingRelated,
    });
    if (kept) eligiblePrefiles90R.push(bill);
  }

  // 9. Verified 87R-89R Gambling Floor Roll-Call Votes (matched via official crosswalk printed names)
  const eligibleGamblingVotes: VerifiedTexasMemberDossier['gamblingVotes'] = [];
  if (crosswalk) {
    const printedByShard = new Map<string, Set<string>>();
    for (const [shardKey, names] of Object.entries(crosswalk.journalPrintedNames)) {
      printedByShard.set(shardKey, new Set(names.map((n) => n.trim().toLowerCase())));
    }
    const fallbackSur = extractSurname(crosswalk.fullName);

    for (const v of idx.gamblingVotes) {
      if (!v.namedVotesPrinted) continue;
      const shardKey = `${v.session}:${v.chamber}`;
      const printedSet = printedByShard.get(shardKey);
      if (!printedSet || printedSet.size === 0) continue;

      let choice: 'yea' | 'nay' | 'other' | null = null;
      if (matchPrintedNameInRoll(v.yeas, printedSet, '')) choice = 'yea';
      else if (matchPrintedNameInRoll(v.nays, printedSet, '')) choice = 'nay';
      else if (
        matchPrintedNameInRoll(v.presentNotVoting, printedSet, '') ||
        matchPrintedNameInRoll(v.absentExcused, printedSet, '') ||
        matchPrintedNameInRoll(v.absent, printedSet, '')
      ) {
        choice = 'other';
      } else if (fallbackSur && printedSet.has(fallbackSur)) {
        // Already covered by printedSet above
      }
      if (!choice) continue;

      const tally = `${v.printedYeas}–${v.printedNays}`;
      const kept = pushIfAvailable({
        key: `tx:gambling-vote:${v.eventKey}:${lrlId}`,
        eventKey: v.eventKey,
        family: 'floor_vote',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: v.billIdentifier,
        sessionSlug: v.session.toLowerCase(),
        label: `${v.billIdentifier} (${v.session} ${v.chamber}) · ${v.questionKind.replaceAll('_', ' ')} (${choice.toUpperCase()})`,
        excerpt: `${v.occurredOn} · Tally ${tally} · ${v.motionText.slice(0, 220)}`,
        choice,
        stance: null,
        sourceUrl: v.sourceUrl,
        sourceSha256: v.sourceSha256,
        usableAfter: toIsoDateFloor(v.occurredOn),
        gamblingRelated: true,
      });
      if (kept) {
        eligibleGamblingVotes.push({
          eventKey: v.eventKey,
          session: v.session,
          chamber: v.chamber,
          occurredOn: v.occurredOn,
          billIdentifier: v.billIdentifier,
          motionText: v.motionText,
          choice,
          tally,
          sourceUrl: v.sourceUrl,
        });
      }
    }
  }

  // 10. Official 87R-89R House Committee Minutes Votes (verified, non-quarantined rolls only)
  const rawCommitteeVoteSessions = lrlId ? (getCommitteeVotesByLrl().get(lrlId) ?? []) : [];
  const eligibleCommitteeVoteSessions: TexasMemberCommitteeVoteSessionSummary[] = [];
  for (const cv of rawCommitteeVoteSessions) {
    const kept = pushIfAvailable({
      key: `tx:committee-votes:${cv.session}:${lrlId}`,
      family: 'committee_vote',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: null,
      sessionSlug: cv.session.toLowerCase(),
      label: `${cv.session} House committee minutes votes (${cv.totalVotes} recorded ballots)`,
      excerpt: `${cv.ayes} Aye · ${cv.nays} Nay · ${cv.other} Other/Absent across ${cv.committees.slice(0, 4).join(', ')}${cv.committees.length > 4 ? ` (+${cv.committees.length - 4} more)` : ''}`,
      choice: null,
      stance: null,
      sourceUrl: 'https://raw.githubusercontent.com/killjoy00/votepredict/0277cb3cd785b8bec1be98b1e9a8f7012a8e4c7f/data/texas/committee-votes-87r-89r-20261225.json.gz',
      sourceSha256: idx.committeeVotesShardSha,
      usableAfter: toIsoDateFloor(cv.latestDate),
      gamblingRelated: cv.billIds.some((bill) => isTexasGamblingBill(cv.session, bill)),
    });
    if (kept) eligibleCommitteeVoteSessions.push(cv);
  }

  // 11. Official 87R-89R + Special-Session Senate Committee Report Votes (TX #2 — tally-verified senator ballots)
  const senateCmteSessions = lrlId ? getTexasSenateCommitteeSessionSummariesByLrl(lrlId, asOfMs) : [];
  for (const scv of senateCmteSessions) {
    pushIfAvailable({
      key: `tx:senate-committee-votes:${scv.session}:${lrlId}`,
      family: 'committee_vote',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: null,
      sessionSlug: scv.session.toLowerCase(),
      label: `${scv.session} Senate committee report votes (${scv.totalVotes} verified senator ballots)`,
      excerpt: `${scv.ayes} Yea · ${scv.nays} Nay · ${scv.other} Absent/PNV across ${scv.committees.slice(0, 4).join(', ')}${scv.committees.length > 4 ? ` (+${scv.committees.length - 4} more)` : ''}`,
      choice: null,
      stance: null,
      sourceUrl: scv.representativeSourceUrl,
      sourceSha256: scv.representativeSourceSha256,
      usableAfter: scv.latestUsableAfter,
      gamblingRelated: scv.billIds.some((bill) => isTexasGamblingBill(scv.session, bill)),
    });
  }

  // 12. TEC Third-Party Outside Spending Context (TX #6 — strictly campaign_finance context, never candidate fundraising or legislator stance)
  const eligibleOutsideSpending = lrlId ? getTexasOutsideSpendingAtCutoff(lrlId, asOfMs) : null;
  if (eligibleOutsideSpending && lrlId) {
    for (const d of eligibleOutsideSpending.directExpenditures) {
      pushIfAvailable({
        key: `tx:tec-outside-direct:${d.recordKey}:${lrlId}`,
        family: 'campaign_finance',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: null,
        label: `TEC outside direct expenditure (${d.position}) · ${d.filerName}`,
        excerpt: `Outside spending context (not candidate fundraising, not legislator stance) · $${d.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${d.expendDescr ? ` · ${d.expendDescr.slice(0, 140)}` : ''}`,
        choice: null,
        stance: null,
        sourceUrl: eligibleOutsideSpending.sourceUrl,
        sourceSha256: eligibleOutsideSpending.sourceSha256,
        usableAfter: d.usableAfter,
        gamblingRelated: isTexasGamblingCaption(`${d.filerName} ${d.expendDescr ?? ''}`),
      });
    }
    for (const n of eligibleOutsideSpending.candidateNotices) {
      pushIfAvailable({
        key: `tx:tec-outside-notice:${n.recordKey}:${lrlId}`,
        family: 'campaign_finance',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: null,
        label: `TEC outside PAC notice (${n.position}) · ${n.notifierName}`,
        excerpt: `Outside spending context (not candidate fundraising, not legislator stance) · ${n.noticeKind} filed ${n.receivedOn}`,
        choice: null,
        stance: null,
        sourceUrl: eligibleOutsideSpending.sourceUrl,
        sourceSha256: eligibleOutsideSpending.sourceSha256,
        usableAfter: n.usableAfter,
        gamblingRelated: isTexasGamblingCaption(n.notifierName),
      });
    }
    for (const s of eligibleOutsideSpending.spacLinks) {
      if (s.alreadyCountedInCandidateFinance) continue;
      pushIfAvailable({
        key: `tx:tec-outside-spac:${s.spacFilerIdent}:${lrlId}`,
        family: 'campaign_finance',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: null,
        label: `TEC outside SPAC link (${s.position}) · ${s.spacFilerName}`,
        excerpt: `Outside spending context (not candidate fundraising, not legislator stance) · $${s.coverTotalExpenditures2021To2026.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} SPAC cover expenditures`,
        choice: null,
        stance: null,
        sourceUrl: eligibleOutsideSpending.sourceUrl,
        sourceSha256: eligibleOutsideSpending.sourceSha256,
        usableAfter: s.usableAfter,
        gamblingRelated: isTexasGamblingCaption(s.spacFilerName),
      });
    }
    const pacPositions: Array<{
      pos: 'support' | 'oppose' | 'assist';
      count: number;
      distinctPacs: number;
      latestReceivedOn: string | null;
      topPacs: Array<{ pacFilerName: string; declarationCount: number }>;
    }> = [
      {
        pos: 'support',
        count: eligibleOutsideSpending.pacPurposeSupportDeclarations,
        distinctPacs: eligibleOutsideSpending.distinctSupportingPacs,
        latestReceivedOn: eligibleOutsideSpending.latestSupportPacReceivedOn,
        topPacs: eligibleOutsideSpending.topSupportingPacs,
      },
      {
        pos: 'oppose',
        count: eligibleOutsideSpending.pacPurposeOpposeDeclarations,
        distinctPacs: eligibleOutsideSpending.distinctOpposingPacs,
        latestReceivedOn: eligibleOutsideSpending.latestOpposePacReceivedOn,
        topPacs: eligibleOutsideSpending.topOpposingPacs,
      },
      {
        pos: 'assist',
        count: eligibleOutsideSpending.pacPurposeAssistDeclarations,
        distinctPacs: eligibleOutsideSpending.distinctAssistingPacs,
        latestReceivedOn: eligibleOutsideSpending.latestAssistPacReceivedOn,
        topPacs: eligibleOutsideSpending.topAssistingPacs,
      },
    ];
    for (const bucket of pacPositions) {
      if (bucket.count <= 0 || !bucket.latestReceivedOn) continue;
      const topLabel = bucket.topPacs.slice(0, 4).map((p) => p.pacFilerName).join(', ');
      pushIfAvailable({
        key: `tx:tec-outside-pac-summary:${lrlId}:${bucket.pos}`,
        family: 'campaign_finance',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: null,
        label: `TEC PAC purpose declarations (${bucket.pos.toUpperCase()}) · ${bucket.distinctPacs} PACs`,
        excerpt: `Outside spending context (not candidate fundraising, not legislator stance) · ${bucket.count} TEC purpose filings across ${bucket.distinctPacs} PACs${topLabel ? ` · Top: ${topLabel}` : ''}`,
        choice: null,
        stance: null,
        sourceUrl: eligibleOutsideSpending.sourceUrl,
        sourceSha256: eligibleOutsideSpending.sourceSha256,
        usableAfter: toIsoDateFloor(bucket.latestReceivedOn),
        gamblingRelated: isTexasGamblingCaption(topLabel),
      });
    }
  }

  // 13. Official Senate Press Releases, House Newsletters & VOTE411 Questionnaires (TX #7, net-new LRL-linked only)
  const eligibleWaveStatements = lrlId ? getTexasWaveStatementsByLrl(lrlId, asOfMs) : [];
  for (const st of eligibleWaveStatements) {
    pushIfAvailable({
      key: `tx:stmt-wave:${st.key}`,
      family: 'statement',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: null,
      sessionSlug: null,
      label: `${st.sourceFamily === 'official_senate_press_release' ? 'Senate press release' : 'House newsletter'} · ${st.title}`,
      excerpt: st.excerpt || null,
      choice: null,
      stance: null,
      sourceUrl: st.sourceUrl,
      sourceSha256: st.sourceSha256,
      usableAfter: st.usableAfter,
      gamblingRelated: isTexasGamblingCaption(`${st.title} ${st.excerpt}`),
    });
  }

  const eligibleWaveQuestionnaires = lrlId ? getTexasWaveQuestionnairesByLrl(lrlId, asOfMs) : [];
  for (const q of eligibleWaveQuestionnaires) {
    pushIfAvailable({
      key: `tx:questionnaire-wave:${q.key}`,
      family: 'scorecard_questionnaire',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: null,
      sessionSlug: null,
      label: `${q.organization} (${q.cycle}) · ${q.candidateName}`,
      excerpt: `${q.qaCount} questionnaire prompts captured (${q.responses.filter((r) => !/no response received/i.test(r.answer)).length} answered)`,
      choice: null,
      stance: null,
      sourceUrl: q.sourceUrl,
      sourceSha256: q.sourceSha256,
      usableAfter: q.usableAfter,
      gamblingRelated: isTexasGamblingCaption(q.responses.map((r) => `${r.question} ${r.answer}`).join(' ')),
    });
  }

  // Only the reviewed 90R winner may use an unlinked campaign. Never assign an LRL id or ballot.
  if (current && seatId && seat?.electedMemberName && !seat.vacant) {
    const subject = lrlId ? 'tx-lrl:'+lrlId : 'tx-90r:'+seatId;
    for (const row of bundledMemberContext(subject, asOfMs)) {
      if (row.owner !== seat.electedMemberName || row.rosterSeat !== seatId) continue;
      pushIfAvailable({ ...row, family: row.family === 'statement' ? 'statement' : 'scorecard_questionnaire',
        origin: 'stage1_corpus', seatId, lrlId, billIdentifier: null, gamblingRelated: false });
    }
  }

  const deduped = deduplicateAndSort(out);
  const summary = summarizeUnifiedTexasEvidence(deduped, 25);

  return {
    target: safeTarget,
    provisionalIdentity,
    summary,
    records: deduped,
    tecFinance: eligibleTecFinance,
    tecLobbying: eligibleTecLobbying,
    scorecards: eligibleScorecards,
    committees89R: eligibleCommittees89R,
    committeeVoteSessions: eligibleCommitteeVoteSessions,
    prefiles90R: eligiblePrefiles90R,
    gamblingVotes: eligibleGamblingVotes,
    officialWebsite: eligibleOfficialWebsite,
    mediaProfile: eligibleMediaProfile,
    tecOutsideSpending: eligibleOutsideSpending,
    waveStatements: eligibleWaveStatements,
    waveQuestionnaires: eligibleWaveQuestionnaires,
  };
}

// ---------------------------------------------------------------------------
// 181-Seat 90R Directory, Gambling Corpus, Bill Index Search, & Readiness Summary
// ---------------------------------------------------------------------------

export interface Texas90RSeatDirectoryRow {
  seatId: string;
  urlSlug: string;
  chamber: 'house' | 'senate';
  district: number;
  name: string;
  party: string | null;
  status: string;
  vacant: boolean;
  lrlMemberId: number | null;
  flippedParty: boolean;
  partisanBand: string | null;
  tecRaised2021To2026: number;
  tecGamblingRaised: number;
  tecLobbyItems: number;
  scorecardCount: number;
  prefiles90RCount: number;
  gamblingVoteCount: number;
  verifiedEvidenceCount: number;
  officialPageUrl: string | null;
}

export interface Texas90RDirectoryFilters {
  chamber: '' | 'house' | 'senate';
  party: '' | 'R' | 'D';
  status: '' | 'returning' | 'freshman' | 'vacant';
  q: string;
  page: number;
}

let cachedDirectoryRows: Texas90RSeatDirectoryRow[] | null = null;

function buildDirectoryRows(): Texas90RSeatDirectoryRow[] {
  if (cachedDirectoryRows) return cachedDirectoryRows;
  const idx = getIndexes();
  const rows: Texas90RSeatDirectoryRow[] = [];

  for (const seat of idx.roster.seats) {
    const dossier = readVerifiedTexasMemberEvidence(seat.seatId);
    rows.push({
      seatId: seat.seatId,
      urlSlug: texasSeatUrlSlug(seat.seatId),
      chamber: seat.chamber,
      district: seat.district,
      name: seat.vacant
        ? `Vacant (${seat.chamber === 'senate' ? 'SD' : 'HD'}-${seat.district})`
        : (seat.electedMemberName ?? seat.seatId),
      party: seat.party,
      status: seat.status,
      vacant: seat.vacant,
      lrlMemberId: seat.lrlMemberId,
      flippedParty: seat.flippedParty,
      partisanBand: seat.districtPartisanship?.partisanBand ?? null,
      tecRaised2021To2026: dossier?.tecFinance?.totals2021To2026.raised ?? 0,
      tecGamblingRaised: dossier?.tecFinance?.totals2021To2026.gamblingIndustryContribAmount ?? 0,
      tecLobbyItems: dossier?.tecLobbying?.totalLobbyRecipientItems ?? 0,
      scorecardCount: dossier?.scorecards.length ?? 0,
      prefiles90RCount: dossier?.prefiles90R.length ?? seat.filed90RBillCount ?? 0,
      gamblingVoteCount: dossier?.gamblingVotes.length ?? 0,
      verifiedEvidenceCount: dossier?.summary.total ?? 0,
      officialPageUrl: dossier?.officialWebsite?.officialPageUrl ?? null,
    });
  }

  rows.sort((a, b) => {
    if (a.chamber !== b.chamber) return a.chamber === 'senate' ? -1 : 1;
    return a.district - b.district;
  });
  cachedDirectoryRows = rows;
  return rows;
}

export function readTexas90RSeatDirectory(
  filters: Partial<Texas90RDirectoryFilters> = {},
  pageSize = 30,
) {
  const all = buildDirectoryRows();
  const chamber = filters.chamber === 'house' || filters.chamber === 'senate' ? filters.chamber : '';
  const rawParty = (filters.party ?? '').toUpperCase();
  const party: '' | 'R' | 'D' = rawParty === 'R' || rawParty === 'REP' ? 'R' : rawParty === 'D' || rawParty === 'DEM' ? 'D' : '';
  const status = filters.status === 'returning' || filters.status === 'freshman' || filters.status === 'vacant' ? filters.status : '';
  const q = (filters.q ?? '').trim().toLowerCase().slice(0, 120);

  const filtered = all.filter((row) => {
    if (chamber && row.chamber !== chamber) return false;
    if (party && row.party !== party) return false;
    if (status === 'vacant' && !row.vacant) return false;
    if (status === 'freshman' && !row.status.includes('freshman') && !row.status.includes('incoming')) return false;
    if (status === 'returning' && (row.vacant || row.status.includes('freshman'))) return false;
    if (q) {
      const hay = `${row.name} ${row.seatId} ${row.chamber} ${row.district} ${row.party ?? ''} tx-lrl:${row.lrlMemberId ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const safePageSize = Math.min(181, Math.max(1, pageSize));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / safePageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(filters.page ?? 1)));
  const offset = (page - 1) * safePageSize;

  return {
    total,
    page,
    pages,
    rows: filtered.slice(offset, offset + safePageSize),
  };
}

let cachedReadiness: TexasStage2ReadinessSummary | null = null;

export function readTexasStage2ReadinessSummary(): TexasStage2ReadinessSummary {
  if (cachedReadiness) return cachedReadiness;
  const idx = getIndexes();
  const countsByFamilyAcross181 = emptyCounts();
  let filledSeats90R = 0;
  let vacantSeats90R = 0;
  let seatsWithBridgedEvidence = 0;
  let filledSeatsWithBridgedEvidence = 0;
  let filledSeatsWithPositiveTecFinance = 0;
  let seatsWithTecLobbying = 0;
  let totalBridgedRecordsAcross181 = 0;

  for (const seat of idx.roster.seats) {
    if (seat.vacant) vacantSeats90R += 1;
    else filledSeats90R += 1;
    const dossier = readVerifiedTexasMemberEvidence(seat.seatId);
    if (!dossier) continue;
    if (dossier.summary.total > 0) {
      seatsWithBridgedEvidence += 1;
      if (!seat.vacant) filledSeatsWithBridgedEvidence += 1;
    }
    if (!seat.vacant && (dossier.tecFinance?.totals2021To2026.raised ?? 0) > 0) {
      filledSeatsWithPositiveTecFinance += 1;
    }
    if ((dossier.tecLobbying?.totalLobbyRecipientItems ?? 0) > 0) {
      seatsWithTecLobbying += 1;
    }
    totalBridgedRecordsAcross181 += dossier.summary.total;
    for (const fam of UNIFIED_TX_EVIDENCE_FAMILIES) {
      countsByFamilyAcross181[fam] += dossier.summary.countsByFamily[fam];
    }
  }

  const parsedWitness87R88R = getParsedWitnessStats87R88R();
  const senateCmteStats = getTexasSenateCommitteeStats();
  const senateFloorSuppStats = getTexasSenateFloorSupplementStats();
  const outsideSpendingStats = getTexasOutsideSpendingStats();
  const waveStatementsStats = getTexasWaveStatementsStats();
  const billDocStats = getTexasHistoricalBillDocumentManifestStats();

  cachedReadiness = {
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    jurisdiction: 'us-tx',
    totalSeats90R: idx.roster.seats.length,
    filledSeats90R,
    vacantSeats90R,
    seatsWithBridgedEvidence,
    filledSeatsWithBridgedEvidence,
    filledSeatsWithPositiveTecFinance,
    seatsWithTecLobbying,
    totalBridgedRecordsAcross181,
    countsByFamilyAcross181,
    tecTotalRaised2021To2026: Math.round(idx.tecFinanceMeta.totalRaised),
    tecGamblingContribs2021To2026: Math.round(idx.tecFinanceMeta.totalGambling),
    tecLobbyActivityReports2021To2026: idx.tecLobbyMeta.totalReports,
    prefiles90RTotal: idx.prefiles.length,
    prefiles90RGambling: idx.gamblingPrefiles.length,
    indexedBills86Rto89R: idx.stage1InventorySummary.indexedBills86Rto89R,
    historicalBillTexts86Rto89R: billDocStats.totalVersionedBillTexts,
    historicalBillTextBills86Rto89R: billDocStats.totalDistinctBillTextBills,
    analysesAndFiscalNotes87Rto89R: billDocStats.totalAnalysesAndFiscalNotes,
    billAnalyses87Rto89R: billDocStats.totalBillAnalyses,
    fiscalNotes87Rto89R: billDocStats.totalFiscalNotes,
    gamblingFloorRolls87Rto89R: idx.gamblingVotes.length,
    gamblingAnalysesAndFiscalNotes: idx.gamblingAnalyses.length,
    gamblingWitnessHearings: idx.gamblingWitnessHearings.length,
    gamblingWitnessEntries: idx.gamblingWitnessTotalEntries,
    parsedWitnessHearings89R: idx.stage1InventorySummary.parsedWitnessHearings89R,
    parsedWitnessEntries89R: idx.stage1InventorySummary.parsedWitnessEntries89R,
    parsedWitnessHearings87Rto89R:
      parsedWitness87R88R.hearings87R +
      parsedWitness87R88R.hearings88R +
      idx.stage1InventorySummary.parsedWitnessHearings89R,
    parsedWitnessEntries87Rto89R:
      parsedWitness87R88R.entries87R +
      parsedWitness87R88R.entries88R +
      idx.stage1InventorySummary.parsedWitnessEntries89R,
    committeeVotes87Rto89R: idx.stage1InventorySummary.committeeVotes87Rto89R,
    senateCommitteeRolls87Rto89R: senateCmteStats.totalRolls,
    senateCommitteeBallots87Rto89R: senateCmteStats.totalBallots,
    senateFloorDerivedUnanimousRolls: senateFloorSuppStats.derivedUnanimousRolls,
    senateFloorPrevRollSupplementRolls:
      senateFloorSuppStats.prevRollFullRolls + senateFloorSuppStats.prevRollDissentRolls,
    senateFloorProvenNotPublishedHolds: senateFloorSuppStats.provenNotPublishedHolds,
    outsideSpendingDirectExpenditures: outsideSpendingStats.totalDirectExpenditures,
    outsideSpendingCandidateNotices: outsideSpendingStats.totalCandidateNotices,
    outsideSpendingPacPurposeDeclarations: outsideSpendingStats.totalPacPurposeDeclarations,
    waveNetNewStatements: waveStatementsStats.netNewStatementsCount,
    waveMatchedQuestionnaires: waveStatementsStats.matchedQuestionnairesCount,
    specialSessionFloorVotes: idx.stage1InventorySummary.specialSessionFloorVotes,
    scorecardEntries: idx.scorecardTotalCount,
    witnessListCatalogCount: idx.stage1InventorySummary.witnessListCatalogCount,
    stage3ForecastingStatus: 'held',
  };
  return cachedReadiness;
}

export function readVerifiedTexasGamblingCorpus() {
  const idx = getIndexes();
  const topGamblingRecipients = buildDirectoryRows()
    .filter((r) => !r.vacant && r.tecGamblingRaised > 0)
    .sort((a, b) => b.tecGamblingRaised - a.tecGamblingRaised)
    .slice(0, 20);

  return {
    contractVersion: UNIFIED_TX_EVIDENCE_CONTRACT_VERSION,
    prefiles90R: idx.gamblingPrefiles,
    floorRolls87Rto89R: idx.gamblingVotes,
    analysesAndFiscalNotes: idx.gamblingAnalyses.map((d) => ({
      session: d.session,
      billId: d.billId,
      docType: d.docType,
      stageCode: d.stageCode,
      url: d.url,
      rawSha256: d.rawSha256,
      wordCount: d.wordCount,
    })),
    witnessHearings: idx.gamblingWitnessHearings,
    totalWitnessEntries: idx.gamblingWitnessTotalEntries,
    tecGamblingContribs2021To2026: Math.round(idx.tecFinanceMeta.totalGambling),
    topGamblingRecipients,
    topGamblingLobbyClients: idx.tecLobbyMeta.topGamblingClients,
  };
}

// ---------------------------------------------------------------------------
// Lazy bill-level lookup & search across 90R prefiles + 48,607 86R-89R bills
// ---------------------------------------------------------------------------

function getBillIndex(): RawIndexedBill[] {
  const doc = readTexasJson<{ bills: RawIndexedBill[] }>('bill-histories-index-86r-89r-20261225.json.gz');
  return doc.bills;
}

let gamblingBillKeys: Set<string> | null = null;

// Topic comes from the bill's official caption, never from the committee that heard it.
export function isTexasGamblingBill(session: string, billIdentifier: string | null | undefined): boolean {
  if (!billIdentifier) return false;
  gamblingBillKeys ??= new Set(getBillIndex()
    .filter((b) => GAMBLING_TEXT.test(b.caption) || isTexasGamblingCaption(b.caption))
    .map((b) => b.session.toUpperCase() + ':' + normalizeTexasBillIdentifier(b.billId)));
  return gamblingBillKeys.has(session.toUpperCase() + ':' + normalizeTexasBillIdentifier(billIdentifier));
}

// The index includes final dispositions and sponsors. An early action or vote
// does not establish that the complete history was available at that point.
function historyVisible(bill: RawIndexedBill, cutoff: number | null) {
  if (cutoff === null) return true;
  const end = TEXAS_COMPLETED_SESSION_SINE_DIE[bill.session.toUpperCase()];
  return Boolean(end && isAvailableAsOf(toIsoDateFloor(end), cutoff) &&
    isAvailableAsOf(toIsoDateFloor(bill.lastActionDate), cutoff));
}

function getWitnessCatalog(): RawWitnessCatalogEntry[] {
  const doc = readTexasJson<{ records: RawWitnessCatalogEntry[] }>('witness-lists-catalog-87r-89r-20261225.json.gz');
  return doc.records;
}

let cached89RWitnessHearingsByBill: Map<string, RawGamblingWitnessHearing[]> | null = null;

function get89RWitnessHearingsByBill(): Map<string, RawGamblingWitnessHearing[]> {
  if (cached89RWitnessHearingsByBill) return cached89RWitnessHearingsByBill;
  const doc = readTexasJson<{ hearings: RawGamblingWitnessHearing[] }>('witness-lists-89r-20261225.json.gz');
  const map = new Map<string, RawGamblingWitnessHearing[]>();
  for (const h of doc.hearings) {
    const normBill = normalizeTexasBillIdentifier(h.billIdentifier);
    if (!normBill) continue;
    const list = map.get(normBill) ?? [];
    list.push(h);
    map.set(normBill, list);
  }
  cached89RWitnessHearingsByBill = map;
  return map;
}

export function parseTexasWitnessHearingUsableAfter(hearingDate: string | null | undefined): string | null {
  if (!hearingDate) return null;
  const match = /^([A-Za-z]+\.?\s+\d{1,2},?\s+\d{4})/.exec(hearingDate.trim());
  return match ? toIsoDateFloor(match[1]) : null;
}

export function summarizeTexasBillWitnesses(hearings: RawGamblingWitnessHearing[]): TexasBillWitnessSummary {
  let totalWitnesses = 0;
  let forCount = 0;
  let againstCount = 0;
  let onCount = 0;
  let testifiedCount = 0;
  let registeredNotTestifyingCount = 0;
  let writtenTestimonyCount = 0;
  const orgFor = new Map<string, number>();
  const orgAgainst = new Map<string, number>();
  const hearingDatesSet = new Set<string>();

  for (const h of hearings) {
    totalWitnesses += h.totalWitnesses;
    forCount += h.counts.FOR ?? 0;
    againstCount += h.counts.AGAINST ?? 0;
    onCount += h.counts.ON ?? 0;
    testifiedCount += h.counts.testified ?? 0;
    registeredNotTestifyingCount += h.counts.registeredNotTestifying ?? 0;
    writtenTestimonyCount += h.counts.writtenTestimony ?? 0;
    if (h.hearingDate) hearingDatesSet.add(h.hearingDate);
    for (const w of h.witnesses) {
      const orgs = w.organizations ?? [];
      const targetMap = w.position === 'FOR' ? orgFor : w.position === 'AGAINST' ? orgAgainst : null;
      if (!targetMap) continue;
      for (const org of orgs) {
        const clean = org.trim();
        if (!clean || clean.toLowerCase() === 'self') continue;
        targetMap.set(clean, (targetMap.get(clean) ?? 0) + 1);
      }
    }
  }

  const topN = (m: Map<string, number>) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([organization, count]) => ({ organization, count }));

  return {
    totalHearings: hearings.length,
    totalWitnesses,
    forCount,
    againstCount,
    onCount,
    testifiedCount,
    registeredNotTestifyingCount,
    writtenTestimonyCount,
    topOrganizationsFor: topN(orgFor),
    topOrganizationsAgainst: topN(orgAgainst),
    hearingDates: [...hearingDatesSet].sort(),
  };
}

export function readVerifiedTexasBillReceipts(
  billIdentifier: string,
  session?: string,
  options: { asOf?: string } = {},
) {
  const idx = getIndexes();
  const normBill = normalizeTexasDocumentId(billIdentifier);
  const normSession = session ? session.trim().toUpperCase() : null;
  const cutoff = parseTexasCutoffInstant(options.asOf);
  if (!normBill || !cutoff.valid) {
    return {
      billIdentifier: normBill,
      authorRelationships: [],
      prefiles90R: [] as RawPrefileBill[],
      indexedHistories: [] as RawIndexedBill[],
      gamblingVotes: [] as RawGamblingVote[],
      analysesAndFiscalNotes: [] as Omit<RawGamblingAnalysisDoc, 'text'>[],
      witnessHearings: [] as RawGamblingWitnessHearing[],
      witnessCatalogCount: 0,
    };
  }
  const asOfMs = cutoff.ms;

  const prefiles90R =
    !normSession || normSession === '90R'
      ? [...idx.prefiles, ...supplementalFilings(asOfMs)].filter((b) => normalizeTexasBillIdentifier(b.billIdentifier) === normBill &&
          isAvailableAsOf(toIsoDateFloor(b.filedDate), asOfMs))
      : [];
  const indexedHistories = getBillIndex().filter(
    (b) => normalizeTexasBillIdentifier(b.billId) === normBill && (!normSession || b.session.toUpperCase() === normSession) &&
      historyVisible(b, asOfMs),
  );
  const gamblingVotes = idx.gamblingVotes.filter(
    (v) =>
      normalizeTexasBillIdentifier(v.billIdentifier) === normBill &&
      (!normSession || v.session.toUpperCase() === normSession) &&
      (asOfMs === null || isAvailableAsOf(toIsoDateFloor(v.occurredOn), asOfMs)),
  );
  const analysesByUrl = new Map<string, Omit<RawGamblingAnalysisDoc, 'text'>>();
  for (const d of idx.gamblingAnalyses) {
    if (normalizeTexasBillIdentifier(d.billId) !== normBill) continue;
    const dSess = d.session.toUpperCase();
    if (normSession && dSess !== normSession) continue;
    const sineDie = TEXAS_COMPLETED_SESSION_SINE_DIE[dSess];
    if (asOfMs !== null && (!sineDie || !isAvailableAsOf(`${sineDie}T23:59:59.999Z`, asOfMs))) continue;
    const { text: _text, ...rest } = d;
    analysesByUrl.set(rest.url, rest);
  }
  const analysisTargetSessions = normSession
    ? [normSession]
    : [...new Set(indexedHistories.map((h) => h.session.toUpperCase()))];
  for (const targetSession of analysisTargetSessions) {
    for (const d of readVerifiedTexasBillAnalysesAndFiscalNotes(targetSession, normBill, {
      asOf: options.asOf,
      includeFullText: false,
    })) {
      if (!analysesByUrl.has(d.sourceUrl)) {
        analysesByUrl.set(d.sourceUrl, {
          session: d.session,
          billId: d.billIdentifier,
          docType: d.docType,
          stageCode: d.stageCode,
          url: d.sourceUrl,
          rawSha256: d.sourceSha256,
          wordCount: d.wordCount,
        });
      }
    }
  }
  const analysesAndFiscalNotes = [...analysesByUrl.values()];

  // Merge caption-verified gambling hearings (87R-89R) with complete 87R, 88R, and 89R parsed witness lists, deduplicating by key.
  const hearingByKey = new Map<string, RawGamblingWitnessHearing>();
  for (const h of idx.gamblingWitnessHearings) {
    if (normalizeTexasBillIdentifier(h.billIdentifier) !== normBill) continue;
    if (normSession && h.session.toUpperCase() !== normSession) continue;
    if (asOfMs !== null && !isAvailableAsOf(parseTexasWitnessHearingUsableAfter(h.hearingDate), asOfMs)) continue;
    hearingByKey.set(h.key, h);
  }
  for (const parsedSession of ['87R', '88R'] as const) {
    if (!normSession || normSession === parsedSession) {
      for (const h of getParsedWitnessHearingsForSession(parsedSession, normBill)) {
        if (asOfMs !== null && !isAvailableAsOf(parseTexasWitnessHearingUsableAfter(h.hearingDate), asOfMs)) continue;
        if (!hearingByKey.has(h.key)) {
          hearingByKey.set(h.key, h);
        }
      }
    }
  }
  if (!normSession || normSession === '89R') {
    for (const h of get89RWitnessHearingsByBill().get(normBill) ?? []) {
      if (asOfMs !== null && !isAvailableAsOf(parseTexasWitnessHearingUsableAfter(h.hearingDate), asOfMs)) continue;
      if (!hearingByKey.has(h.key)) {
        hearingByKey.set(h.key, h);
      }
    }
  }
  const witnessHearings = [...hearingByKey.values()].sort((a, b) => a.key.localeCompare(b.key));

  const witnessCatalogCount = asOfMs !== null ? witnessHearings.length : getWitnessCatalog().filter(
    (w) => normalizeTexasBillIdentifier(w.billId) === normBill && (!normSession || w.session.toUpperCase() === normSession),
  ).length;

  return {
    billIdentifier: normBill,
    authorRelationships: texasBillRoles(normBill, normSession).filter(r => isAvailableAsOf(r.usableAfter, asOfMs)),
    prefiles90R,
    indexedHistories,
    gamblingVotes,
    analysesAndFiscalNotes,
    witnessHearings,
    witnessCatalogCount,
  };
}

export interface TexasStage1BillSearchResult {
  session: string;
  billIdentifier: string;
  chamber: string;
  authors: string[];
  caption: string;
  lastActionDate: string | null;
  lastAction: string;
  disposition: string | null;
  sourceUrl: string;
  gamblingRelated: boolean;
}

export function searchTexasStage1BillIndex(options: {
  asOf?: string;
  q?: string;
  session?: string;
  chamber?: string;
  gamblingOnly?: boolean;
  page?: number;
  pageSize?: number;
} = {}) {
  const idx = getIndexes();
  const q = (options.q ?? '').trim().toLowerCase().slice(0, 140);
  const qCompact = q.replace(/[^a-z0-9]/g, '');
  const session = (options.session ?? '').trim().toUpperCase();
  const chamber = (options.chamber ?? '').trim().toLowerCase();
  const gamblingOnly = Boolean(options.gamblingOnly);
  const pageSize = Math.min(50, Math.max(1, Math.trunc(options.pageSize ?? 20)));
  const matches: TexasStage1BillSearchResult[] = [];
  const cutoff = parseTexasCutoffInstant(options.asOf);
  if (!cutoff.valid) return { total: 0, pages: 1, page: 1, pageSize, rows: matches };

  if (!session || session === '90R') {
    for (const b of [...idx.prefiles, ...supplementalFilings(cutoff.ms)]) {
      if (!isAvailableAsOf(toIsoDateFloor(b.filedDate), cutoff.ms)) continue;
      if (chamber && b.chamber !== chamber) continue;
      if (gamblingOnly && !b.gamblingRelated) continue;
      if (q) {
        const hay = `${b.billIdentifier} ${b.displayIdentifier} ${b.caption} ${b.authors.join(' ')}`.toLowerCase();
        if (!hay.includes(q) && (!qCompact || !b.billIdentifier.toLowerCase().includes(qCompact))) continue;
      }
      matches.push({
        session: '90R',
        billIdentifier: b.displayIdentifier,
        chamber: b.chamber,
        authors: b.authors,
        caption: b.caption,
        lastActionDate: b.filedDate,
        lastAction: b.lastAction,
        disposition: 'prefiled',
        sourceUrl: b.sourceUrl,
        gamblingRelated: b.gamblingRelated,
      });
    }
  }

  if (session !== '90R') {
    for (const b of getBillIndex()) {
      if (!historyVisible(b, cutoff.ms)) continue;
      if (session && b.session.toUpperCase() !== session) continue;
      if (chamber && b.chamber.toLowerCase() !== chamber) continue;
      const isGambling = isTexasGamblingBill(b.session, b.billId);
      if (gamblingOnly && !isGambling) continue;
      if (q) {
        const hay = `${b.billId} ${b.caption} ${(b.authors ?? []).join(' ')}`.toLowerCase();
        const billCompact = b.billId.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!hay.includes(q) && (!qCompact || !billCompact.includes(qCompact))) continue;
      }
      matches.push({
        session: b.session,
        billIdentifier: b.billId,
        chamber: b.chamber,
        authors: b.authors ?? [],
        caption: b.caption,
        lastActionDate: b.lastActionDate,
        lastAction: b.lastAction,
        disposition: b.disposition,
        sourceUrl: b.historyUrl,
        gamblingRelated: isGambling,
      });
    }
  }

  const total = matches.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(options.page ?? 1)));
  const offset = (page - 1) * pageSize;

  return {
    total,
    page,
    pages,
    rows: matches.slice(offset, offset + pageSize),
  };
}

// ---------------------------------------------------------------------------
// Pure fail-closed filter/paginator for Texas Unified Evidence explorer
// ---------------------------------------------------------------------------

export function filterUnifiedTexasEvidence(
  records: readonly UnifiedTexasEvidenceRecord[],
  options: {
    family?: string;
    gamblingOnly?: boolean;
    query?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const allowed = new Set<string>(UNIFIED_TX_EVIDENCE_FAMILIES);
  const family: UnifiedTexasEvidenceFamily | 'all' =
    options.family && allowed.has(options.family) ? (options.family as UnifiedTexasEvidenceFamily) : 'all';
  const gamblingOnly = Boolean(options.gamblingOnly);
  const query = (options.query ?? '').trim().slice(0, 120);
  const qLower = query.toLowerCase();
  const compact = normalizeTexasBillIdentifier(qLower);

  const filtered = records.filter((r) => {
    if (family !== 'all' && r.family !== family) return false;
    if (gamblingOnly && !r.gamblingRelated) return false;
    if (qLower) {
      const hay = `${r.label} ${r.excerpt ?? ''} ${r.billIdentifier ?? ''} ${r.sessionSlug ?? ''} ${r.family}`.toLowerCase();
      if (!hay.includes(qLower) && !r.documentTerms?.some(term => term.includes(qLower)) &&
          !(compact && r.billIdentifier && normalizeTexasBillIdentifier(r.billIdentifier).includes(compact))) return false;
    }
    return true;
  });

  const pageSize = Math.min(100, Math.max(1, Math.trunc(options.pageSize ?? 25)));
  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const rawPage = Number.isFinite(options.page) ? Math.trunc(options.page as number) : 1;
  const page = Math.min(pageCount, Math.max(1, rawPage));
  const offset = (page - 1) * pageSize;

  return {
    family,
    gamblingOnly,
    query,
    total,
    page,
    pageCount,
    offset,
    rows: filtered.slice(offset, offset + pageSize),
  };
}

// ---------------------------------------------------------------------------
// Canonical DB + Stage 1 Corpus Unified Merger (us-tx scoped only)
// ---------------------------------------------------------------------------

export function classifyCanonicalTexasEvidenceSourceKind(sourceKind: string): UnifiedTexasEvidenceFamily {
  const k = sourceKind.toLowerCase();
  if (k.includes('committee') && (k.includes('minute') || k.includes('vote') || k.includes('roll'))) {
    return 'committee_vote';
  }
  if (k.includes('floor') && (k.includes('journal') || k.includes('vote') || k.includes('roll'))) {
    return 'floor_vote';
  }
  if (k.includes('finance') || k.includes('tec_campaign')) return 'campaign_finance';
  if (k.includes('lobby')) return 'lobbying';
  if (k.includes('scorecard') || k.includes('questionnaire')) return 'scorecard_questionnaire';
  if (k.includes('committee_assignment') || k.includes('witness') || k.includes('prior_office')) return 'testimony_role';
  if (k.includes('website')) return 'website';
  if (k.includes('media') || k.includes('press') || k.includes('statement') || k.includes('gambling')) return 'statement';
  if (k.includes('tec')) return 'campaign_finance';
  return 'context';
}

export function isOfflineTexasRecordSupersededByCanonicalFamily(
  recordKey: string,
  canonicalFamiliesPresent: ReadonlySet<UnifiedTexasEvidenceFamily>,
  canonicalOriginalKeys?: ReadonlySet<string>,
): boolean {
  if (recordKey.startsWith('tx:original:') || recordKey.startsWith('tx:official-site:')) {
    return canonicalOriginalKeys?.has(recordKey) ?? false;
  }
  if (canonicalFamiliesPresent.has('campaign_finance') && recordKey.startsWith('tx:tec-finance:')) return true;
  if (canonicalFamiliesPresent.has('lobbying') && recordKey.startsWith('tx:tec-lobby:')) return true;
  if (canonicalFamiliesPresent.has('scorecard_questionnaire') && recordKey.startsWith('tx:scorecard:')) return true;
  if (canonicalFamiliesPresent.has('testimony_role') && recordKey.startsWith('tx:committee-role-89r:')) return true;
  if (
    canonicalFamiliesPresent.has('statement') &&
    (recordKey.startsWith('tx:capture:') || recordKey.startsWith('tx:senate-press:') || recordKey.startsWith('tx:house-media:'))
  ) {
    return true;
  }
  if (canonicalFamiliesPresent.has('floor_vote') && recordKey.startsWith('tx:gambling-vote:')) return true;
  if (canonicalFamiliesPresent.has('committee_vote') && recordKey.startsWith('tx:committee-votes:')) return true;
  return false;
}

export function filterOfflineTexasRecordsForCanonicalFamilies<T extends { key: string }>(
  records: readonly T[],
  canonicalFamiliesPresent: ReadonlySet<UnifiedTexasEvidenceFamily>,
  canonicalOriginalKeys?: ReadonlySet<string>,
): T[] {
  return records.filter((r) => !isOfflineTexasRecordSupersededByCanonicalFamily(r.key, canonicalFamiliesPresent, canonicalOriginalKeys));
}

// Static predicates shared by full member pages and batch forecast counts/samples.
// All callers bind the exclusive UTC cutoff to $2. A later correction must not
// erase evidence from an earlier snapshot.
export const TX_EVIDENCE_VISIBLE = `
  COALESCE(ei.metadata->>'ownershipHold', 'false') <> 'true'
  AND (ei.metadata->>'ownerLrlId' IS NULL OR EXISTS (
    SELECT 1 FROM legislators owner WHERE owner.id = pm.legislator_id
      AND owner.external_key = 'tx-lrl:' || (ei.metadata->>'ownerLrlId')
  ))
  AND (b.id IS NULL OR EXISTS (
    SELECT 1 FROM legislative_sessions bs WHERE bs.id = b.session_id AND bs.jurisdiction_id = j.id
  ))
  AND COALESCE(ei.published_at, GREATEST(sd.fetched_at, ei.created_at)) < $2::timestamptz
  AND NOT EXISTS (
    SELECT 1 FROM evidence_relationships er
    JOIN evidence_items newer ON newer.id = er.from_evidence_id
    JOIN source_documents ns ON ns.id = newer.source_document_id AND ns.jurisdiction_id = j.id
    WHERE er.to_evidence_id = ei.id AND er.relation_kind = 'supersedes'
      AND er.created_at < $2::timestamptz
      AND COALESCE(newer.published_at, GREATEST(ns.fetched_at, newer.created_at)) < $2::timestamptz
  )`;

export const TX_VOTE_VISIBLE = `
  s.jurisdiction_id = j.id AND ve.chamber_id = pm.chamber_id
  AND (b.id IS NULL OR b.session_id = ve.session_id)
  AND ve.occurred_on BETWEEN pm.starts_on AND pm.ends_on
  AND ve.occurred_on < ($2::timestamptz AT TIME ZONE 'UTC')::date`;

// A partial import of one article must not suppress a member's other articles.
// Include held and superseded keys in the exclusion set, so none can reappear
// through the offline reader. This query returns identities only, never content.
export async function texasCanonicalOriginalKeys(db: Queryable, keys: string[], asOf: string) {
  const found = new Map<string, Set<string>>();
  if (!keys.length) return found;
  const { rows } = await db.query<{ external_key: string; original_key: string }>(`
    SELECT actor.external_key, ei.metadata->>'texasEvidenceKey' AS original_key
      FROM legislators actor
      JOIN jurisdictions j ON j.id=actor.jurisdiction_id AND j.slug='us-tx'
      JOIN memberships m ON m.legislator_id=actor.id
      JOIN legislative_sessions s ON s.id=m.session_id AND s.jurisdiction_id=j.id
      JOIN chambers c ON c.id=m.chamber_id AND c.jurisdiction_id=j.id
      JOIN evidence_items ei ON ei.membership_id=m.id
      JOIN source_documents sd ON sd.id=ei.source_document_id AND sd.jurisdiction_id=j.id
     WHERE actor.external_key=ANY($1::text[])
       AND (ei.metadata->>'texasEvidenceKey') ~ '^tx:(original|official-site):'
       AND COALESCE(ei.published_at,GREATEST(sd.fetched_at,ei.created_at)) < $2::timestamptz
  `, [keys, asOf]);
  for (const row of rows) {
    const seen = found.get(row.external_key) ?? new Set<string>();
    seen.add(row.original_key);
    found.set(row.external_key, seen);
  }
  return found;
}

export async function loadTexasProjectionRecords(
  db: Queryable, dossier: VerifiedTexasMemberDossier, cutoff: number|null,
) {
  const { seatId, vacant, status90R } = dossier.target;
  if (!seatId || vacant || status90R==='withheld_before_asof' || !rosterAvailable(cutoff)) return dossier.records;
  const isPublication=(r:UnifiedTexasEvidenceRecord)=>r.key.startsWith(PUBLICATION_PREFIX) || r.key.startsWith(PLATFORM_PREFIX);
  const publications=dossier.records.filter(isPublication);
  // The frozen projection predates the Stage 2 receipts, which are stored separately.
  const inProjection=(r:UnifiedTexasEvidenceRecord)=>!isPublication(r) && isInFrozenProjection(r.key);
  const original=await storedProjection(db,'us-tx',seatId,cutoff,dossier.records.filter(inProjection));
  const supplement=await storedProjection(db,'us-tx',seatId,cutoff,publications,
    isAvailableAsOf(TEXAS_SEARCH_AT, cutoff) ? '20261229-search' : '20261229-publications');
  let i=0,j=0;
  const merged = dossier.records.map(r=>isPublication(r)?supplement[i++]:inProjection(r)?original[j++]:r);
  return dossier.target.lrlId ? merged : loadMemberContext(db, 'us-tx', merged, cutoff);
}

// Single unpaginated union for the member profile, API and read-only forecast bridge.
// Apply family, bill, topic and search filters before slicing any pages.
export async function loadTexasMemberRecords(
  client: Queryable,
  lrlId: number,
  isoAsOf: string,
  offlineDossier: VerifiedTexasMemberDossier | null,
  options: { includeDerivedUnanimous?: boolean } = {},
): Promise<{ records: UnifiedTexasEvidenceRecord[]; stage2Receipts: Stage2ReceiptSource }> {
  const seatId = offlineDossier?.target.seatId ?? null;

  const evRes = await client.query<{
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
            COALESCE(ei.metadata->>'sourceKind', sd.source_kind) AS source_kind,
            sd.source_url,
            sd.content_sha256 AS source_sha256,
            COALESCE(ei.published_at, GREATEST(sd.fetched_at, ei.created_at))::text AS usable_after,
            b.identifier AS bill_identifier,
            b.title AS bill_title,
            COALESCE((b.metadata->>'isGamblingRelated')::boolean, false) AS bill_is_gambling,
            s.slug AS session_slug
       FROM memberships pm
       JOIN legislators actor ON actor.id = pm.legislator_id
       JOIN legislative_sessions term ON term.id = pm.session_id AND term.jurisdiction_id = actor.jurisdiction_id
       JOIN chambers house ON house.id = pm.chamber_id AND house.jurisdiction_id = actor.jurisdiction_id
       JOIN evidence_items ei ON ei.membership_id = pm.id
       JOIN source_documents sd ON sd.id = ei.source_document_id
       JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
       LEFT JOIN bills b ON b.id = ei.bill_id
       LEFT JOIN legislative_sessions s ON s.id = pm.session_id
      WHERE actor.external_key = $1 AND actor.jurisdiction_id = j.id
        AND ${TX_EVIDENCE_VISIBLE}
      ORDER BY COALESCE(ei.published_at, ei.created_at) DESC, ei.id DESC`,
    [`tx-lrl:${lrlId}`, isoAsOf],
  );
  const voteRes = await client.query<{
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
       JOIN legislators actor ON actor.id = pm.legislator_id
       JOIN legislative_sessions term ON term.id = pm.session_id AND term.jurisdiction_id = actor.jurisdiction_id
       JOIN chambers house ON house.id = pm.chamber_id AND house.jurisdiction_id = actor.jurisdiction_id
       JOIN member_votes mv ON mv.membership_id = pm.id
       JOIN vote_events ve ON ve.id = mv.vote_event_id
       JOIN legislative_sessions s ON s.id = ve.session_id
       JOIN source_documents sd ON sd.id = ve.source_document_id
       JOIN jurisdictions j ON j.id = sd.jurisdiction_id AND j.slug = 'us-tx'
       LEFT JOIN bills b ON b.id = ve.bill_id
      WHERE actor.external_key = $1 AND actor.jurisdiction_id = j.id
        AND ${TX_VOTE_VISIBLE}
      ORDER BY ve.occurred_on DESC, mv.id DESC`,
    [`tx-lrl:${lrlId}`, isoAsOf],
  );

  const canonicalFamilies = new Set<UnifiedTexasEvidenceFamily>();
  const canonicalRecords: Array<{ rec: UnifiedTexasEvidenceRecord; sortMs: number }> = [];

  for (const row of evRes.rows) {
    const fam = classifyCanonicalTexasEvidenceSourceKind(row.source_kind);
    canonicalFamilies.add(fam);
    const terms = texasDocumentTerms(row.source_kind, row.source_sha256);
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
        documentTerms: terms,
        excerpt: row.excerpt,
        choice: null,
        stance: row.stance,
        sourceUrl: row.source_url,
        sourceSha256: row.source_sha256,
        usableAfter: row.usable_after,
        gamblingRelated:
          Boolean(row.bill_is_gambling) ||
          isTexasGamblingCaption(row.bill_title) ||
          isTexasGamblingCaption(terms?.join(' ')) ||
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
        eventKey: row.external_key,
        ...(!isCommittee ? { ballotProvenance: 'printed' as const } : {}),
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

  const owner = `tx-lrl:${lrlId}`;
  const originals = offlineDossier ? (await texasCanonicalOriginalKeys(client, [owner], isoAsOf)).get(owner) : undefined;
  const offline = offlineDossier
    ? offlineTexasRecords({
        ...offlineDossier, records:await loadTexasProjectionRecords(client,offlineDossier,Date.parse(isoAsOf)),
      }, canonicalFamilies, Date.parse(isoAsOf), originals, options)
    : [];
  const { records: nonOverlappingOffline, origin: stage2Receipts } = await storedMemberReceipts(
    client, 'us-tx', owner, Date.parse(isoAsOf), offline, { ...options, seatId });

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

  return { records: mergedWithSort.map(e => e.rec), stage2Receipts };
}

export async function loadTexasUnifiedMemberEvidence(
  db: Queryable,
  input: {
    identifier: string;
    asOf?: string;
    includeDerivedUnanimous?: boolean;
    limit?: number;
  },
): Promise<VerifiedTexasMemberDossier | null> {
  const dossier = readVerifiedTexasMemberEvidence(input.identifier, { asOf: input.asOf });
  const cutoff = parseTexasCutoffInstant(input.asOf);
  if (!dossier || !cutoff.valid) return dossier;
  const asOf = new Date(cutoff.ms ?? Date.now()).toISOString();
  try {
    if (!dossier.target.lrlId) {
      const records = await loadTexasProjectionRecords(db,dossier,cutoff.ms);
      return { ...dossier, records, summary: summarizeUnifiedTexasEvidence(records, 25) };
    }
    const { records, stage2Receipts } = await loadTexasMemberRecords(db, dossier.target.lrlId, asOf, dossier, input);
    return { ...dossier, records, stage2Receipts, summary: summarizeUnifiedTexasEvidence(records, 25) };
  } catch (error) {
    // Only an absent database may use the complete local ledger, and the result says so.
    // A rejected query is a defect and must be visible.
    const missing = isMissingSchema(error);
    if (!missing && !isDatabaseUnavailable(error)) throw error;
    return { ...withFloorLedger(dossier, cutoff.ms, input),
      stage2Receipts: { source: 'bundle', reason: missing ? 'table_missing' : 'database_unavailable' } };
  }
}

export function withFloorLedger(
  dossier: VerifiedTexasMemberDossier,
  cutoff: number | null,
  options: { includeDerivedUnanimous?: boolean } = {},
) {
  const records = offlineTexasRecords(dossier, new Set(), cutoff, undefined, options);
  return { ...dossier, records, summary: summarizeUnifiedTexasEvidence(records, 25) };
}

export function offlineTexasRecords(
  dossier: VerifiedTexasMemberDossier,
  canonicalFamilies: ReadonlySet<UnifiedTexasEvidenceFamily>,
  cutoff: number | null,
  canonicalOriginalKeys?: ReadonlySet<string>,
  options: { includeDerivedUnanimous?: boolean } = {},
) {
  const { seatId, lrlId } = dossier.target;
  const input = filterOfflineTexasRecordsForCanonicalFamilies(dossier.records, canonicalFamilies, canonicalOriginalKeys);
  if (!lrlId) return input;

  const topics = new Set(dossier.gamblingVotes.map(v => v.eventKey));
  let records = input;

  if (!canonicalFamilies.has('floor_vote')) {
    records = records.filter(r => !r.key.startsWith('tx:gambling-vote:'));
    for (const v of collectMemberFloorVotes(lrlId, cutoff)) {
      records.push({
        ballotProvenance: 'printed',
        key: `tx:floor:${v.eventKey}:${lrlId}`, eventKey: v.eventKey, family: 'floor_vote', origin: 'stage1_corpus', seatId, lrlId,
        billIdentifier: v.billIdentifier, sessionSlug: v.session.toLowerCase(),
        label: `${v.session} ${v.occurredOn} · ${v.motionText}`, excerpt: `Floor roll ${v.eventKey} · ${v.tally}`,
        choice: v.choice, stance: null, sourceUrl: v.sourceUrl, sourceSha256: v.sourceSha256,
        usableAfter: toIsoDateFloor(v.occurredOn), gamblingRelated: topics.has(v.eventKey) || isTexasGamblingCaption(v.motionText),
      });
    }
  }

  // Expand individual verified Senate committee report ballots (TX #2) replacing the per-session summary receipt
  // so every senator committee ballot is individually retrievable across UI, API, and Quick/Shadow/Deep readers.
  const senateCmteBallots = getTexasSenateCommitteeBallotsByLrl(lrlId, cutoff);
  if (senateCmteBallots.length > 0) {
    records = records.filter(r => !r.key.startsWith('tx:senate-committee-votes:'));
    for (const b of senateCmteBallots) {
      records.push({
        key: `tx:senate-cmte-vote:${b.key}:${lrlId}`,
        eventKey: b.key,
        family: 'committee_vote',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: b.billId,
        sessionSlug: b.session.toLowerCase(),
        label: `${b.session} ${b.billId} · Senate ${b.committeeName} committee report (${b.choice.toUpperCase()})`,
        excerpt: `Senate committee report ballot (${b.date}) · Tally ${b.tally} · choice: ${b.choice}`,
        choice: b.choice,
        stance: null,
        sourceUrl: b.sourceUrl,
        sourceSha256: b.sourceSha256,
        usableAfter: b.usableAfter,
        gamblingRelated: isTexasGamblingBill(b.session, b.billId),
      });
    }
  }

  // Opt-in Senate floor unanimous-tally & same-as-previous-roll supplement (TX #3), kept distinct from printed ballots by default.
  if (options.includeDerivedUnanimous) {
    for (const b of getTexasSenateFloorSupplementBallotsByLrl(lrlId, cutoff)) {
      const prefix =
        b.ballotProvenance === 'derived_from_unanimous_tally' ? 'tx:floor-unanimous' : 'tx:floor-prev-roll';
      records.push({
        key: `${prefix}:${b.eventKey}:${lrlId}`,
        eventKey: b.eventKey,
        ballotProvenance: b.ballotProvenance,
        isPassage: b.isPassage,
        family: 'floor_vote',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: b.billIdentifier,
        sessionSlug: b.session.toLowerCase(),
        label: `${b.session} ${b.occurredOn} · ${b.motionText}`,
        excerpt: `Floor roll ${b.eventKey} · ${b.tally} · provenance: ${b.ballotProvenance}${b.isPassage ? ' (passage)' : ' (non-passage)'}`,
        choice: b.choice,
        stance: null,
        sourceUrl: b.sourceUrl,
        sourceSha256: b.sourceSha256,
        usableAfter: b.usableAfter,
        gamblingRelated: isTexasGamblingBill(b.session, b.billIdentifier) || isTexasGamblingCaption(b.motionText),
      });
    }
  }

  return deduplicateAndSort(records);
}

// ---------------------------------------------------------------------------
// Lazy Regular-Session (87R-89R) + 9-Special-Session (871-892) Floor Vote Ledger,
// Committee Vote Ledger, Legislator Comparison, & Full Bill Detail Receipts
// ---------------------------------------------------------------------------

interface RawFloorVoteShard {
  votes?: RawGamblingVote[];
  floorVotes?: RawGamblingVote[];
}

const REGULAR_FLOOR_VOTE_FILES = [
  'votes/89r-house-votes.json.gz',
  'votes/89r-senate-votes.json.gz',
  'votes/88r-house-votes.json.gz',
  'votes/88r-senate-votes.json.gz',
  'votes/87r-house-votes.json.gz',
  'votes/87r-senate-votes.json.gz',
] as const;

function parentRegularSession(sessionCode: string): string {
  const up = sessionCode.trim().toUpperCase();
  if (/^87[1-9]$/.test(up)) return '87R';
  if (/^88[1-9]$/.test(up)) return '88R';
  if (/^89[1-9]$/.test(up)) return '89R';
  return up;
}

let cachedAllFloorVotes: RawGamblingVote[] | null = null;

function getAllTexasFloorVotes(): RawGamblingVote[] {
  if (cachedAllFloorVotes) return cachedAllFloorVotes;
  const out: RawGamblingVote[] = [];
  for (const file of REGULAR_FLOOR_VOTE_FILES) {
    const doc = readTexasJson<RawFloorVoteShard>(file);
    for (const v of doc.votes ?? []) out.push(v);
  }
  const specialDoc = readTexasJson<RawFloorVoteShard>('special-sessions-votes-87-89-20261225.json.gz');
  for (const v of specialDoc.floorVotes ?? []) out.push(v);
  out.sort((a, b) => {
    if (b.occurredOn !== a.occurredOn) return b.occurredOn.localeCompare(a.occurredOn);
    return (b.recordNumber ?? 0) - (a.recordNumber ?? 0);
  });
  cachedAllFloorVotes = out;
  return out;
}

export interface TexasMemberFloorVoteRow {
  eventKey: string;
  session: string;
  isSpecialSession: boolean;
  chamber: 'house' | 'senate';
  occurredOn: string;
  recordNumber: number | null;
  billIdentifier: string | null;
  questionKind: string;
  isPassage: boolean;
  passed: boolean | null;
  dissentOnlyPrinted: boolean;
  ballotProvenance?: TexasFloorBallotProvenance;
  motionText: string;
  choice: 'yea' | 'nay' | 'other';
  tally: string;
  sourceUrl: string;
  sourceSha256: string | null;
}

export interface TexasMemberFloorVoteSessionSummary {
  session: string;
  isSpecialSession: boolean;
  totalVotes: number;
  yeaVotes: number;
  nayVotes: number;
  otherVotes: number;
  passageVotes: number;
  dissentOnlyVotes: number;
}

export function collectMemberFloorVotes(
  lrlId: number,
  asOfMs: number | null,
  options: { includeDerivedUnanimous?: boolean } = {},
): TexasMemberFloorVoteRow[] {
  const idx = getIndexes();
  const crosswalk = idx.crosswalkByLrl.get(lrlId);
  if (!crosswalk) return [];

  const printedByShard = new Map<string, Set<string>>();
  for (const [shardKey, names] of Object.entries(crosswalk.journalPrintedNames)) {
    printedByShard.set(shardKey, new Set(names.map((n) => n.trim().toLowerCase())));
  }

  const rows: TexasMemberFloorVoteRow[] = [];
  for (const v of getAllTexasFloorVotes()) {
    if (!v.namedVotesPrinted) continue;
    if (!isAvailableAsOf(toIsoDateFloor(v.occurredOn), asOfMs)) continue;

    const shardKey = `${parentRegularSession(v.session)}:${v.chamber}`;
    const printedSet = printedByShard.get(shardKey);
    if (!printedSet || printedSet.size === 0) continue;

    let choice: 'yea' | 'nay' | 'other' | null = null;
    if (matchPrintedNameInRoll(v.yeas, printedSet, '')) choice = 'yea';
    else if (matchPrintedNameInRoll(v.nays, printedSet, '')) choice = 'nay';
    else if (
      matchPrintedNameInRoll(v.presentNotVoting, printedSet, '') ||
      matchPrintedNameInRoll(v.absentExcused, printedSet, '') ||
      matchPrintedNameInRoll(v.absent, printedSet, '')
    ) {
      choice = 'other';
    }
    if (!choice) continue;

    rows.push({
      eventKey: v.eventKey,
      session: v.session,
      isSpecialSession: /^\d{3}$/.test(v.session),
      chamber: v.chamber,
      occurredOn: v.occurredOn,
      recordNumber: v.recordNumber,
      billIdentifier: v.billIdentifier ?? null,
      questionKind: v.questionKind,
      isPassage: Boolean(v.isPassage),
      passed: v.passed ?? null,
      dissentOnlyPrinted: Boolean(v.dissentOnlyPrinted),
      ballotProvenance: 'printed',
      motionText: v.motionText,
      choice,
      tally: `${v.printedYeas}–${v.printedNays}`,
      sourceUrl: v.sourceUrl,
      sourceSha256: v.sourceSha256 ?? null,
    });
  }

  if (options.includeDerivedUnanimous) {
    const seenKeys = new Set(rows.map((r) => r.eventKey));
    for (const s of getTexasSenateFloorSupplementBallotsByLrl(lrlId, asOfMs)) {
      if (seenKeys.has(s.eventKey)) continue;
      rows.push({
        eventKey: s.eventKey,
        session: s.session,
        isSpecialSession: s.isSpecialSession,
        chamber: s.chamber,
        occurredOn: s.occurredOn,
        recordNumber: s.recordNumber,
        billIdentifier: s.billIdentifier,
        questionKind: s.questionKind,
        isPassage: s.isPassage,
        passed: s.passed,
        dissentOnlyPrinted: s.dissentOnlyPrinted,
        ballotProvenance: s.ballotProvenance,
        motionText: s.motionText,
        choice: s.choice,
        tally: s.tally,
        sourceUrl: s.sourceUrl,
        sourceSha256: s.sourceSha256,
      });
    }
    rows.sort((a, b) => {
      if (b.occurredOn !== a.occurredOn) return b.occurredOn.localeCompare(a.occurredOn);
      return (b.recordNumber ?? 0) - (a.recordNumber ?? 0);
    });
  }
  return rows;
}

export function readVerifiedTexasMemberFloorVotes(
  identifier: string,
  options: {
    asOf?: string;
    session?: string;
    choice?: string;
    passageOnly?: boolean;
    includeDerivedUnanimous?: boolean;
    q?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const raw = resolveTexasMemberTarget(identifier);
  if (!raw) return null;
  const cutoff = parseTexasCutoffInstant(options.asOf);
  const target = targetAtCutoff(raw, identifier, cutoff.valid ? cutoff.ms : 0);
  const includeDerived = Boolean(options.includeDerivedUnanimous);
  const allRows =
    cutoff.valid && target.lrlId
      ? collectMemberFloorVotes(target.lrlId, cutoff.ms, { includeDerivedUnanimous: includeDerived })
      : [];
  const supplementBallots =
    cutoff.valid && target.lrlId ? getTexasSenateFloorSupplementBallotsByLrl(target.lrlId, cutoff.ms) : [];
  const unanimousDerivedSummary = summarizeTexasSenateFloorSupplementBallots(supplementBallots);
  const completeRows = allRows.filter((r) => !r.dissentOnlyPrinted);
  const dissentRows = allRows.filter((r) => r.dissentOnlyPrinted);

  const bySessionMap = new Map<string, TexasMemberFloorVoteSessionSummary>();
  for (const r of allRows) {
    let cur = bySessionMap.get(r.session);
    if (!cur) {
      cur = {
        session: r.session,
        isSpecialSession: r.isSpecialSession,
        totalVotes: 0,
        yeaVotes: 0,
        nayVotes: 0,
        otherVotes: 0,
        passageVotes: 0,
        dissentOnlyVotes: 0,
      };
      bySessionMap.set(r.session, cur);
    }
    cur.totalVotes += 1;
    if (r.choice === 'yea') cur.yeaVotes += 1;
    else if (r.choice === 'nay') cur.nayVotes += 1;
    else cur.otherVotes += 1;
    if (r.isPassage) cur.passageVotes += 1;
    if (r.dissentOnlyPrinted) cur.dissentOnlyVotes += 1;
  }
  const sessions = [...bySessionMap.values()].sort((a, b) => b.session.localeCompare(a.session));

  const sessionFilter = (options.session ?? '').trim().toUpperCase();
  const choiceFilter = (options.choice ?? '').trim().toLowerCase();
  const passageOnly = Boolean(options.passageOnly);
  const q = (options.q ?? '').trim().toLowerCase().slice(0, 120);

  const filtered = allRows.filter((r) => {
    if (sessionFilter && r.session.toUpperCase() !== sessionFilter) return false;
    if ((choiceFilter === 'yea' || choiceFilter === 'nay' || choiceFilter === 'other') && r.choice !== choiceFilter) {
      return false;
    }
    if (passageOnly && !r.isPassage) return false;
    if (q) {
      const hay = `${r.billIdentifier ?? ''} ${r.motionText} ${r.occurredOn} ${r.session}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const pageSize = Math.min(100, Math.max(1, Math.trunc(options.pageSize ?? 25)));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(options.page ?? 1)));
  const offset = (page - 1) * pageSize;

  return {
    target,
    totalAllVotes: allRows.length,
    yeaTotal: allRows.filter((r) => r.choice === 'yea').length,
    nayTotal: allRows.filter((r) => r.choice === 'nay').length,
    otherTotal: allRows.filter((r) => r.choice === 'other').length,
    specialSessionVotes: allRows.filter((r) => r.isSpecialSession).length,
    completeRollCount: completeRows.length,
    completeYeaTotal: completeRows.filter((r) => r.choice === 'yea').length,
    completeNayTotal: completeRows.filter((r) => r.choice === 'nay').length,
    completeOtherTotal: completeRows.filter((r) => r.choice === 'other').length,
    completeSpecialSessionVotes: completeRows.filter((r) => r.isSpecialSession).length,
    dissentOnlyCount: dissentRows.length,
    dissentOnlyNayTotal: dissentRows.filter((r) => r.choice === 'nay').length,
    dissentOnlyOtherTotal: dissentRows.filter((r) => r.choice !== 'nay').length,
    unanimousDerivedSummary,
    sessions,
    total,
    page,
    pages,
    rows: filtered.slice(offset, offset + pageSize),
  };
}

/**
 * Dedicated Stage 2 reader for Texas Senate unanimous-tally derived & same-as-previous-roll
 * floor supplement ballots (TX #3), keeping them explicitly distinct from printed named rolls.
 */
export function readVerifiedTexasMemberSenateFloorSupplement(
  identifier: string,
  options: {
    asOf?: string;
    session?: string;
    passageOnly?: boolean;
    provenance?: 'derived_from_unanimous_tally' | 'printed_via_same_as_previous_roll_call';
    page?: number;
    pageSize?: number;
  } = {},
) {
  const raw = resolveTexasMemberTarget(identifier);
  if (!raw) return null;
  const cutoff = parseTexasCutoffInstant(options.asOf);
  const target = targetAtCutoff(raw, identifier, cutoff.valid ? cutoff.ms : 0);
  const allRows =
    cutoff.valid && target.lrlId ? getTexasSenateFloorSupplementBallotsByLrl(target.lrlId, cutoff.ms) : [];
  const summary = summarizeTexasSenateFloorSupplementBallots(allRows);

  const sessionFilter = (options.session ?? '').trim().toUpperCase();
  const filtered = allRows.filter((r) => {
    if (sessionFilter && r.session.toUpperCase() !== sessionFilter) return false;
    if (options.passageOnly && !r.isPassage) return false;
    if (options.provenance && r.ballotProvenance !== options.provenance) return false;
    return true;
  });

  const pageSize = Math.min(100, Math.max(1, Math.trunc(options.pageSize ?? 25)));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(options.page ?? 1)));
  const offset = (page - 1) * pageSize;

  return {
    target,
    summary,
    total,
    page,
    pages,
    rows: filtered.slice(offset, offset + pageSize),
  };
}

/**
 * Dedicated Stage 2 reader for Texas Ethics Commission third-party outside spending
 * (TX #6 — strictly campaign_finance context, never candidate fundraising or legislator stance),
 * exposing all individual direct expenditures, candidate notices, SPAC links, and PAC purpose
 * declarations filtered strictly by TEC `receivedOn < asOf`.
 */
export function readVerifiedTexasMemberOutsideSpending(
  identifier: string,
  options: { asOf?: string } = {},
) {
  const raw = resolveTexasMemberTarget(identifier);
  if (!raw) return null;
  const cutoff = parseTexasCutoffInstant(options.asOf);
  const target = targetAtCutoff(raw, identifier, cutoff.valid ? cutoff.ms : 0);
  if (!cutoff.valid || !target.lrlId) {
    return {
      target,
      snapshot: null as TexasMemberOutsideSpendingSnapshot | null,
      pacPurposeDeclarations: [] as TexasOutsidePacPurposeItem[],
    };
  }
  return {
    target,
    snapshot: getTexasOutsideSpendingAtCutoff(target.lrlId, cutoff.ms),
    pacPurposeDeclarations: getTexasOutsidePacPurposeDeclarationsByLrl(target.lrlId, cutoff.ms),
  };
}

export interface TexasMemberCommitteeVoteRow {
  key: string;
  session: string;
  chamber: string;
  committeeCode: string;
  committeeName: string;
  date: string;
  billId: string | null;
  outcome: string | null;
  motion: string;
  choice: 'yea' | 'nay' | 'other';
  tally: string;
  sourceUrl: string;
  sourceSha256?: string | null;
  ballotSource?: 'house_committee_minutes' | 'senate_committee_report';
}

export function readVerifiedTexasMemberCommitteeVotes(
  identifier: string,
  options: {
    asOf?: string;
    session?: string;
    committee?: string;
    choice?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const raw = resolveTexasMemberTarget(identifier);
  if (!raw) return null;
  const cutoff = parseTexasCutoffInstant(options.asOf);
  const target = targetAtCutoff(raw, identifier, cutoff.valid ? cutoff.ms : 0);
  const allRows: TexasMemberCommitteeVoteRow[] = [];
  let quarantinedRollCount = 0;
  if (cutoff.valid && target.lrlId) {
    const doc = readTexasJson<{
      votes: Array<{
        session: string;
        chamber: string;
        committeeCode: string;
        committeeName: string;
        date: string;
        seq: number;
        billId: string | null;
        outcome: string | null;
        motion: string;
        printedTally?: { ayes?: number; nays?: number; pnv?: number; absent?: number };
        hasNamedBallots: boolean;
        tallyVerified?: boolean;
        uniqueMemberChoices?: boolean;
        quarantined?: boolean;
        ballots: Array<{ v: string; id?: number | null }>;
        sourcePath?: string;
      }>;
    }>('committee-votes-87r-89r-20261225.json.gz');

    for (const vote of doc.votes) {
      if (!vote.hasNamedBallots || !Array.isArray(vote.ballots)) continue;
      if (!isAvailableAsOf(toIsoDateFloor(vote.date), cutoff.ms)) continue;
      const ballot = vote.ballots.find((b) => b.id === target.lrlId);
      if (!ballot) continue;
      if (!isVerifiedCommitteeRoll(vote)) {
        quarantinedRollCount += 1;
        continue;
      }
      const vNorm = ballot.v.toLowerCase();
      const choice: 'yea' | 'nay' | 'other' =
        vNorm === 'aye' || vNorm === 'yea' ? 'yea' : vNorm === 'nay' || vNorm === 'no' ? 'nay' : 'other';
      const tally = vote.printedTally
        ? `${vote.printedTally.ayes ?? 0}–${vote.printedTally.nays ?? 0}`
        : '—';
      const sourceUrl = vote.sourcePath
        ? `https://capitol.texas.gov/${vote.sourcePath.replace(/^\/+/, '')}`
        : 'https://capitol.texas.gov/';
      const meetingBase = (vote.sourcePath ?? '').split('/').pop() ?? '';
      const meetingStem = meetingBase.replace(/\.[^.]+$/, '').trim().toUpperCase() || `${vote.committeeCode}:${vote.date}`;
      allRows.push({
        key: `${vote.session}:${meetingStem}:${vote.seq}`,
        session: vote.session,
        chamber: vote.chamber,
        committeeCode: vote.committeeCode,
        committeeName: vote.committeeName,
        date: vote.date,
        billId: vote.billId ?? null,
        outcome: vote.outcome ?? null,
        motion: vote.motion ?? '',
        choice,
        tally,
        sourceUrl,
        sourceSha256: null,
        ballotSource: 'house_committee_minutes',
      });
    }

    // Merge tally-verified Senate committee report senator ballots (TX #2)
    for (const sb of getTexasSenateCommitteeBallotsByLrl(target.lrlId, cutoff.ms)) {
      allRows.push({
        key: sb.key,
        session: sb.session,
        chamber: 'senate',
        committeeCode: sb.committeeCode,
        committeeName: sb.committeeName,
        date: sb.date,
        billId: sb.billId,
        outcome: 'reported',
        motion: `Senate ${sb.committeeName} committee report on ${sb.billId}`,
        choice: sb.choice,
        tally: sb.tally,
        sourceUrl: sb.sourceUrl,
        sourceSha256: sb.sourceSha256,
        ballotSource: 'senate_committee_report',
      });
    }

    allRows.sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
  }

  const committees = [...new Set(allRows.map((r) => r.committeeName))].sort();
  const sessions = [...new Set(allRows.map((r) => r.session))].sort((a, b) => b.localeCompare(a));

  const sessionFilter = (options.session ?? '').trim().toUpperCase();
  const committeeFilter = (options.committee ?? '').trim().toLowerCase();
  const choiceFilter = (options.choice ?? '').trim().toLowerCase();
  const q = (options.q ?? '').trim().toLowerCase().slice(0, 120);

  const filtered = allRows.filter((r) => {
    if (sessionFilter && r.session.toUpperCase() !== sessionFilter) return false;
    if (committeeFilter && r.committeeName.toLowerCase() !== committeeFilter) return false;
    if ((choiceFilter === 'yea' || choiceFilter === 'nay' || choiceFilter === 'other') && r.choice !== choiceFilter) {
      return false;
    }
    if (q) {
      const hay = `${r.billId ?? ''} ${r.committeeName} ${r.motion} ${r.date}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const pageSize = Math.min(100, Math.max(1, Math.trunc(options.pageSize ?? 25)));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(options.page ?? 1)));
  const offset = (page - 1) * pageSize;

  return {
    target,
    totalAllVotes: allRows.length,
    yeaTotal: allRows.filter((r) => r.choice === 'yea').length,
    nayTotal: allRows.filter((r) => r.choice === 'nay').length,
    otherTotal: allRows.filter((r) => r.choice === 'other').length,
    quarantinedRollCount,
    sessions,
    committees,
    total,
    page,
    pages,
    rows: filtered.slice(offset, offset + pageSize),
  };
}

export interface TexasLegislatorComparisonResult {
  left: VerifiedTexasMemberDossier;
  right: VerifiedTexasMemberDossier;
  sharedBinaryRolls: number;
  dissentOnlyRollsExcluded: number;
  agreements: number;
  disagreements: number;
  agreementRate: number | null;
  sharedGamblingBinaryRolls: number;
  gamblingAgreements: number;
  gamblingAgreementRate: number | null;
  recentDisagreements: Array<{
    eventKey: string;
    session: string;
    occurredOn: string;
    billIdentifier: string | null;
    motionText: string;
    leftChoice: 'yea' | 'nay';
    rightChoice: 'yea' | 'nay';
    tally: string;
    sourceUrl: string;
    gamblingRelated: boolean;
  }>;
}

export function compareTexasLegislators(
  identifierA: string,
  identifierB: string,
  options: { asOf?: string; session?: string } = {},
): TexasLegislatorComparisonResult | null {
  const left = readVerifiedTexasMemberEvidence(identifierA, { asOf: options.asOf });
  const right = readVerifiedTexasMemberEvidence(identifierB, { asOf: options.asOf });
  if (!left || !right) return null;

  const cutoff = parseTexasCutoffInstant(options.asOf);
  const sessionFilter = (options.session ?? '').trim().toUpperCase();
  const leftVotes = cutoff.valid && left.target.lrlId ? collectMemberFloorVotes(left.target.lrlId, cutoff.ms) : [];
  const rightVotes = cutoff.valid && right.target.lrlId ? collectMemberFloorVotes(right.target.lrlId, cutoff.ms) : [];

  const leftByEvent = new Map<string, TexasMemberFloorVoteRow>();
  for (const l of leftVotes) {
    if (sessionFilter && l.session.toUpperCase() !== sessionFilter) continue;
    if (!leftByEvent.has(l.eventKey)) leftByEvent.set(l.eventKey, l);
  }

  const rightByEvent = new Map<string, TexasMemberFloorVoteRow>();
  for (const r of rightVotes) {
    if (sessionFilter && r.session.toUpperCase() !== sessionFilter) continue;
    if (!rightByEvent.has(r.eventKey)) rightByEvent.set(r.eventKey, r);
  }

  let sharedBinaryRolls = 0;
  let dissentOnlyRollsExcluded = 0;
  let agreements = 0;
  let disagreements = 0;
  let sharedGamblingBinaryRolls = 0;
  let gamblingAgreements = 0;
  const allDisagreements: TexasLegislatorComparisonResult['recentDisagreements'] = [];

  const idx = getIndexes();
  const gamblingEventKeys = new Set(idx.gamblingVotes.map((v) => v.eventKey));

  for (const [eventKey, lv] of leftByEvent) {
    const rv = rightByEvent.get(eventKey);
    if (!rv) continue;
    if (lv.dissentOnlyPrinted || rv.dissentOnlyPrinted) {
      dissentOnlyRollsExcluded += 1;
      continue;
    }
    if ((lv.choice !== 'yea' && lv.choice !== 'nay') || (rv.choice !== 'yea' && rv.choice !== 'nay')) continue;

    sharedBinaryRolls += 1;
    const isGambling = gamblingEventKeys.has(lv.eventKey) || GAMBLING_TEXT.test(`${lv.billIdentifier ?? ''} ${lv.motionText}`);
    if (isGambling) sharedGamblingBinaryRolls += 1;

    if (lv.choice === rv.choice) {
      agreements += 1;
      if (isGambling) gamblingAgreements += 1;
    } else {
      disagreements += 1;
      allDisagreements.push({
        eventKey: lv.eventKey,
        session: lv.session,
        occurredOn: lv.occurredOn,
        billIdentifier: lv.billIdentifier,
        motionText: lv.motionText,
        leftChoice: lv.choice,
        rightChoice: rv.choice,
        tally: lv.tally,
        sourceUrl: lv.sourceUrl,
        gamblingRelated: isGambling,
      });
    }
  }

  allDisagreements.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.eventKey.localeCompare(a.eventKey));
  const recentDisagreements = allDisagreements.slice(0, 40);

  return {
    left,
    right,
    sharedBinaryRolls,
    dissentOnlyRollsExcluded,
    agreements,
    disagreements,
    agreementRate: sharedBinaryRolls > 0 ? agreements / sharedBinaryRolls : null,
    sharedGamblingBinaryRolls,
    gamblingAgreements,
    gamblingAgreementRate: sharedGamblingBinaryRolls > 0 ? gamblingAgreements / sharedGamblingBinaryRolls : null,
    recentDisagreements,
  };
}

interface Raw90RBillText {
  collectedAtUtc: string;
  billId?: string;
  billIdentifier?: string;
  stageCode?: string;
  url: string;
  rawSha256: string;
  wordCount: number;
  text: string;
}

interface RawRecoveredBillHistory {
  fetchedAtUtc: string;
  session: string;
  bill: string;
  caption?: string;
  committees?: string[];
  subjects?: string[];
  actionCount: number;
  actions?: Array<{ date?: string; action?: string; description?: string }>;
  sourceUrl: string;
  sourceSha256: string;
}

let cached90RBillTextById: Map<string, Raw90RBillText> | null = null;
function get90RBillTextById(): Map<string, Raw90RBillText> {
  if (cached90RBillTextById) return cached90RBillTextById;
  const doc = readTexasJson<{ collectedAtUtc: string; bills: Omit<Raw90RBillText, 'collectedAtUtc'>[] }>('90r-bill-texts-20261225.json.gz');
  const map = new Map<string, Raw90RBillText>();
  for (const b of doc.bills) {
    const key = normalizeTexasBillIdentifier(b.billIdentifier ?? b.billId);
    if (key) map.set(key, { ...b, collectedAtUtc: doc.collectedAtUtc });
  }
  cached90RBillTextById = map;
  return map;
}

let cachedRecoveredHistoriesByKey: Map<string, RawRecoveredBillHistory[]> | null = null;
function getRecoveredHistoriesByBill(): Map<string, RawRecoveredBillHistory[]> {
  if (cachedRecoveredHistoriesByKey) return cachedRecoveredHistoriesByKey;
  const doc = readTexasJson<{ bills: RawRecoveredBillHistory[] }>('bill-histories-recovery-20261225.json.gz');
  const map = new Map<string, RawRecoveredBillHistory[]>();
  for (const b of doc.bills) {
    const key = normalizeTexasBillIdentifier(b.bill);
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(b);
    map.set(key, list);
  }
  cachedRecoveredHistoriesByKey = map;
  return map;
}

export function readVerifiedTexasBillDetail(
  billIdentifier: string,
  session?: string,
  options: { asOf?: string } = {},
) {
  const base = readVerifiedTexasBillReceipts(billIdentifier, session, options);
  const normBill = base.billIdentifier;
  const normSession = session ? session.trim().toUpperCase() : null;
  const cutoff = parseTexasCutoffInstant(options.asOf);
  const witnessSummary = summarizeTexasBillWitnesses(base.witnessHearings);
  if (!normBill || !cutoff.valid) {
    return {
      ...base,
      witnessSummary,
      prefile90RText: null as {
        stageCode: string | null;
        wordCount: number;
        excerpt: string;
        fullText: string;
        sourceUrl: string;
        sourceSha256: string;
      } | null,
      recoveredHistories: [] as Array<{
        session: string;
        actionCount: number;
        committees: string[];
        subjects: string[];
        sourceUrl: string;
        sourceSha256: string;
      }>,
      floorRollCalls: [] as Array<{
        eventKey: string;
        session: string;
        chamber: string;
        occurredOn: string;
        motionText: string;
        tally: string;
        passed: boolean | null;
        dissentOnlyPrinted: boolean;
        sourceUrl: string;
      }>,
      committeeRollCalls: [] as Array<{
        session: string;
        chamber: string;
        committeeName: string;
        date: string;
        outcome: string | null;
        tally: string;
        sourceUrl: string;
      }>,
      senateCommitteeRollCalls: [] as TexasSenateCommitteeReportRoll[],
      senateFloorSupplementRolls: [] as TexasSenateFloorSupplementRoll[],
      amendmentDocuments: [] as ReturnType<typeof bundledAmendments>,
      historicalBillTexts: [] as TexasHistoricalBillTextVersion[],
      historicalAnalysesAndFiscalNotes: [] as TexasHistoricalAnalysisOrFiscalNote[],
    };
  }
  const asOfMs = cutoff.ms;

  const additional = base.prefiles90R.length && supplementalText(normBill, asOfMs);
  const original = !additional && base.prefiles90R.length ? get90RBillTextById().get(normBill) : null;
  const rawText = original && isAvailableAsOf(original.collectedAtUtc, asOfMs) ? original : null;
  const prefile90RText = additional ? renderPrefileText(additional) : rawText
    ? {
        stageCode: rawText.stageCode ?? null,
        wordCount: rawText.wordCount,
        excerpt: rawText.text.slice(0, 1200),
        fullText: rawText.text,
        sourceUrl: rawText.url,
        sourceSha256: rawText.rawSha256,
        contextSource: 'bundle' as const,
        usableAfter: rawText.collectedAtUtc,
        publishedOn: null,
      }
    : null;

  const targetDocSessions = normSession
    ? [normSession]
    : [...new Set(base.indexedHistories.map((h) => h.session.toUpperCase()))];
  const historicalBillTexts: TexasHistoricalBillTextVersion[] = [];
  const historicalAnalysesAndFiscalNotes: TexasHistoricalAnalysisOrFiscalNote[] = [];
  for (const targetSession of targetDocSessions) {
    for (const v of readVerifiedTexasBillTexts(targetSession, normBill, { asOf: options.asOf })) {
      historicalBillTexts.push(v);
    }
    for (const d of readVerifiedTexasBillAnalysesAndFiscalNotes(targetSession, normBill, { asOf: options.asOf })) {
      historicalAnalysesAndFiscalNotes.push(d);
    }
  }

  const recoveredHistories = (getRecoveredHistoriesByBill().get(normBill) ?? [])
    .filter((h) => (!normSession || h.session.toUpperCase() === normSession) && isAvailableAsOf(h.fetchedAtUtc, asOfMs))
    .map((h) => ({
      session: h.session,
      actionCount: h.actionCount,
      committees: h.committees ?? [],
      subjects: h.subjects ?? [],
      sourceUrl: h.sourceUrl,
      sourceSha256: h.sourceSha256,
    }));

  const floorRollCalls = getAllTexasFloorVotes()
    .filter(
      (v) =>
        normalizeTexasBillIdentifier(v.billIdentifier) === normBill &&
        (!normSession || v.session.toUpperCase() === normSession) &&
        (asOfMs === null || isAvailableAsOf(toIsoDateFloor(v.occurredOn), asOfMs)),
    )
    .slice(0, 50)
    .map((v) => ({
      eventKey: v.eventKey,
      session: v.session,
      chamber: v.chamber,
      occurredOn: v.occurredOn,
      motionText: v.motionText,
      tally: `${v.printedYeas}–${v.printedNays}`,
      passed: v.passed ?? null,
      dissentOnlyPrinted: Boolean(v.dissentOnlyPrinted),
      sourceUrl: v.sourceUrl,
    }));

  const cvDoc = readTexasJson<{
    votes: Array<{
      session: string;
      chamber: string;
      committeeName: string;
      date: string;
      billId: string | null;
      outcome: string | null;
      printedTally?: { ayes?: number; nays?: number };
      tallyVerified?: boolean;
      uniqueMemberChoices?: boolean;
      quarantined?: boolean;
      sourcePath?: string;
    }>;
  }>('committee-votes-87r-89r-20261225.json.gz');

  const senateCommitteeRollCalls = getTexasSenateCommitteeRollsByBill(normBill, normSession, asOfMs);
  const senateFloorSupplementRolls = getTexasSenateFloorSupplementRollsByBill(normBill, normSession, asOfMs);

  const houseCommitteeRollCalls = cvDoc.votes
    .filter(
      (v) =>
        v.quarantined !== true &&
        v.tallyVerified !== false &&
        v.uniqueMemberChoices !== false &&
        normalizeTexasBillIdentifier(v.billId) === normBill &&
        (!normSession || v.session.toUpperCase() === normSession) &&
        (asOfMs === null || isAvailableAsOf(toIsoDateFloor(v.date), asOfMs)),
    )
    .slice(0, 50)
    .map((v) => ({
      session: v.session,
      chamber: v.chamber,
      committeeName: v.committeeName,
      date: v.date,
      outcome: v.outcome ?? null,
      tally: v.printedTally ? `${v.printedTally.ayes ?? 0}–${v.printedTally.nays ?? 0}` : '—',
      sourceUrl: v.sourcePath ? `https://capitol.texas.gov/${v.sourcePath.replace(/^\/+/, '')}` : 'https://capitol.texas.gov/',
    }));

  const committeeRollCalls = [
    ...houseCommitteeRollCalls,
    ...senateCommitteeRollCalls.map((s) => ({
      session: s.session,
      chamber: 'senate',
      committeeName: s.committeeName,
      date: s.date,
      outcome: 'reported',
      tally: s.tally,
      sourceUrl: s.sourceUrl,
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date) || a.committeeName.localeCompare(b.committeeName))
    .slice(0, 50);

  return {
    ...base,
    witnessSummary,
    prefile90RText,
    amendmentDocuments: targetDocSessions.flatMap(s => bundledAmendments(s, normBill, asOfMs)),
    historicalBillTexts,
    historicalAnalysesAndFiscalNotes,
    recoveredHistories,
    floorRollCalls,
    committeeRollCalls,
    senateCommitteeRollCalls,
    senateFloorSupplementRolls,
  };
}


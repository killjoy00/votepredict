import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Pool } from 'pg';
import { resolveTexasHistoricalServiceWindow, type TexasLrlSessionServiceWindow } from './profile-finance-admission';
import { TEXAS_HISTORICAL_SOURCE_CODES } from './sessions';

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
    '90r-elected-roster-20261225.json',
    'identity-crosswalk-20261225.json',
    'official-member-websites-20261225.json',
    'member-media-and-campaigns-20261225.json',
    'tec-campaign-finance-2021-2026-20261225.json',
    'tec-lobbying-2021-2026-20261225.json',
    'scorecards-88r-89r-20261225.json',
    'district-elections-partisanship-20261225.json',
    '89r-committee-rosters-20261225.json',
    '90r-prefiles-20261225.json',
    '90r-bill-texts-20261225.json.gz',
    'gambling-87r-89r-votes-20261225.json',
    'gambling-analyses-fiscalnotes-87r-89r-20261225.json',
    'gambling-witness-lists-87r-89r-20261225.json',
    'committee-votes-87r-89r-20261225.json.gz',
    'special-sessions-votes-87-89-20261225.json.gz',
    'bill-histories-index-86r-89r-20261225.json.gz',
    'bill-histories-recovery-20261225.json.gz',
    'witness-lists-catalog-87r-89r-20261225.json.gz',
    'votes/87r-89r-{house,senate}-votes.json.gz',
  ],
} as const;

export interface UnifiedTexasEvidenceRecord {
  key: string;
  eventKey?: string;
  family: UnifiedTexasEvidenceFamily;
  origin: 'canonical_db' | 'stage1_corpus';
  seatId: string | null;
  lrlId: number | null;
  billIdentifier: string | null;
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
  gamblingFloorRolls87Rto89R: number;
  gamblingAnalysesAndFiscalNotes: number;
  gamblingWitnessHearings: number;
  gamblingWitnessEntries: number;
  committeeVotes87Rto89R: number;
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

interface RawHouseMediaEntry {
  district: number;
  name: string;
  mediaUrl: string;
  newslettersUrl: string;
  mediaItems: Array<{ title: string; url: string; date?: string | null }>;
  newsletterItems: Array<{ title: string; url: string; date?: string | null }>;
  mediaSha256?: string | null;
  newslettersSha256?: string | null;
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
  witnesses: Array<{ mode: 'testified' | 'registered_not_testifying' | 'written_testimony'; entry: string; position: string }>;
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

function cleanAuthorTokens(raw: string): string[] {
  return raw
    .replace(/"[^"]*"/g, ' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/-/g, ' ')
    .toLowerCase()
    .replace(/\b(rep|sen|representative|senator|hon|the|jr|sr|ii|iii|iv|lll)\b\.?/g, ' ')
    .replace(/[^a-z?\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function wildcardPhraseMatches(patternPhrase: string, targetPhrase: string): boolean {
  if (!patternPhrase || !targetPhrase) return false;
  if (!patternPhrase.includes('?')) return patternPhrase === targetPhrase;
  const escaped = patternPhrase.replace(/[.*+^${}()|[\]\\]/g, '\\$&').replace(/\?/g, '[a-z]');
  return new RegExp(`^${escaped}$`).test(targetPhrase);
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
  mediaBySeat: Map<string, RawMediaSeatProfile>;
  houseMediaByDistrict: Map<number, RawHouseMediaEntry>;
  mediaSourceShaByChamber: Record<'house' | 'senate', string | null>;
  districtPartisanshipShaByChamber: Record<'house' | 'senate', { url: string; sha256: string } | null>;
  committeeRosterShaByCode: Map<string, string>;
  committeeAppointmentDateByCode: Map<string, string>;
  prefileSourceShaByChamber: Record<'house' | 'senate', string | null>;
  committeeVotesShardSha: string | null;
  tecFinanceByFiler: Map<string, RawTecFinanceMember>;
  tecFinanceBySeat: Map<string, RawTecFinanceMember>;
  tecFinanceByLrl: Map<number, RawTecFinanceMember>;
  tecFinanceMeta: { url: string; sha256: string; collectedAtUtc: string; totalRaised: number; totalGambling: number };
  tecLobbyBySeat: Map<string, RawTecLobbyMember>;
  tecLobbyByLrl: Map<number, RawTecLobbyMember>;
  tecLobbyMeta: { url: string; sha256: string; collectedAtUtc: string; totalReports: number; topGamblingClients: Array<{ client: string; count: number }> };
  scorecardsByLrl: Map<number, RawScorecardEntry[]>;
  scorecardsByNormName: Map<string, RawScorecardEntry[]>;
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
  const media = readTexasJson<{
    sources?: Array<{ page?: string; url?: string; sha256?: string }>;
    houseOfficialMediaAndNewsletters: RawHouseMediaEntry[];
    seatProfiles90R: RawMediaSeatProfile[];
  }>('member-media-and-campaigns-20261225.json');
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
  for (const m of crosswalk.members) {
    crosswalkByLrl.set(m.lrlMemberId, m);
    const norm = normalizePersonName(m.fullName);
    if (norm) {
      const list = crosswalkByNormName.get(norm) ?? [];
      list.push(m);
      crosswalkByNormName.set(norm, list);
    }
  }

  const officialWebsiteByChamberDist = new Map<string, RawOfficialWebsiteMember>();
  for (const w of websites.members) {
    officialWebsiteByChamberDist.set(`${w.chamber}:${w.district}`, w);
  }

  const mediaBySeat = new Map<string, RawMediaSeatProfile>();
  for (const mp of media.seatProfiles90R) {
    mediaBySeat.set(mp.seatId, mp);
  }

  const houseMediaByDistrict = new Map<number, RawHouseMediaEntry>();
  for (const hm of media.houseOfficialMediaAndNewsletters) {
    houseMediaByDistrict.set(hm.district, hm);
  }

  const houseMediaSrc = media.sources?.find((s) => s.sha256 && /house/i.test(`${s.page ?? ''} ${s.url ?? ''}`));
  const senateMediaSrc = media.sources?.find((s) => s.sha256 && /senate/i.test(`${s.page ?? ''} ${s.url ?? ''}`));
  const fallbackMediaSha = media.sources?.find((s) => s.sha256)?.sha256 ?? null;
  const mediaSourceShaByChamber: Record<'house' | 'senate', string | null> = {
    house: houseMediaSrc?.sha256 ?? fallbackMediaSha,
    senate: senateMediaSrc?.sha256 ?? fallbackMediaSha,
  };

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

  const prefileSourceShaByChamber: Record<'house' | 'senate', string | null> = {
    house: prefilesDoc.sources?.find((s) => s.key === 'house_filed')?.sha256 ?? null,
    senate: prefilesDoc.sources?.find((s) => s.key === 'senate_filed')?.sha256 ?? null,
  };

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
  const scorecardsByNormName = new Map<string, RawScorecardEntry[]>();
  for (const entry of scorecards.entries) {
    if (entry.lrlMemberId) {
      const list = scorecardsByLrl.get(entry.lrlMemberId) ?? [];
      list.push(entry);
      scorecardsByLrl.set(entry.lrlMemberId, list);
    }
    const norm = normalizePersonName(entry.memberName);
    if (norm) {
      const list = scorecardsByNormName.get(norm) ?? [];
      list.push(entry);
      scorecardsByNormName.set(norm, list);
    }
  }
  const scorecardSourceSha = new Map<string, string>();
  const scorecardSourcePublishedOn = new Map<string, string>();
  for (const s of scorecards.sources) {
    if (s.sha256) {
      scorecardSourceSha.set(s.key, s.sha256);
      if (s.articleUrl) scorecardSourceSha.set(`url:${s.articleUrl}`, s.sha256);
      if (s.datasetUrl) scorecardSourceSha.set(`url:${s.datasetUrl}`, s.sha256);
      if (s.key.startsWith('rice_mark_jones_') && s.session && s.chamber) {
        const alias = `rice_mark_jones_${s.session.toLowerCase()}:${s.chamber.toLowerCase()}`;
        if (!scorecardSourceSha.has(alias)) scorecardSourceSha.set(alias, s.sha256);
      }
    }
    const pub = s.publishedOn ?? s.fetchedAtUtc ?? null;
    if (pub) {
      scorecardSourcePublishedOn.set(s.key, pub);
      if (s.articleUrl) scorecardSourcePublishedOn.set(`url:${s.articleUrl}`, pub);
      if (s.datasetUrl) scorecardSourcePublishedOn.set(`url:${s.datasetUrl}`, pub);
      if (s.key.startsWith('rice_mark_jones_') && s.session && s.chamber) {
        const alias = `rice_mark_jones_${s.session.toLowerCase()}:${s.chamber.toLowerCase()}`;
        if (!scorecardSourcePublishedOn.has(alias)) scorecardSourcePublishedOn.set(alias, pub);
      }
    }
  }

  const prefilesBySeatId = new Map<string, RawPrefileBill[]>();
  const rosterCandidatesByChamber: Record<
    'house' | 'senate',
    Array<{ seatId: string; first: string; tokens: string[]; last1: string; last2: string; tail: string }>
  > = { house: [], senate: [] };
  for (const s of roster.seats) {
    if (s.vacant || !s.electedMemberName) continue;
    const tokens = cleanAuthorTokens(s.electedMemberName);
    const first = tokens[0] ?? '';
    const last1 = tokens[tokens.length - 1] ?? '';
    const last2 = tokens.length >= 3 ? `${tokens[tokens.length - 2]} ${last1}` : '';
    const tail = tokens.slice(1).join(' ');
    rosterCandidatesByChamber[s.chamber].push({ seatId: s.seatId, first, tokens, last1, last2, tail });
  }

  // First pass: detect seats that file using an explicit compound/first-name variant (e.g. "Garcia Hernandez, Cassandra")
  const explicitDisambiguatedSeatIds = new Set<string>();
  const resolvePrefileAuthor = (chamber: 'house' | 'senate', rawAuthor: string, allowImplicitResidual: boolean): string | null => {
    const candidates = rosterCandidatesByChamber[chamber];
    const hasComma = rawAuthor.includes(',');
    const [lastRaw, firstRaw] = hasComma ? rawAuthor.split(',', 2) : [rawAuthor, ''];
    const lastTokens = cleanAuthorTokens(lastRaw);
    const firstTokens = cleanAuthorTokens(firstRaw);
    const lastPhrase = lastTokens.join(' ');
    const firstHint = firstTokens[0] ?? '';
    if (!lastPhrase || lastPhrase === 'et al') return null;

    const exact = candidates.filter((c) => {
      const surnameMatch =
        wildcardPhraseMatches(lastPhrase, c.tail) ||
        wildcardPhraseMatches(lastPhrase, c.last2) ||
        wildcardPhraseMatches(lastPhrase, c.last1);
      if (surnameMatch) {
        if (firstHint) return c.first.startsWith(firstHint) || firstHint.startsWith(c.first) || c.tokens.includes(firstHint);
        return true;
      }
      if (firstHint && lastTokens.length >= 2 && wildcardPhraseMatches(lastTokens[lastTokens.length - 1], c.last1)) {
        return c.first.startsWith(firstHint) || firstHint.startsWith(c.first);
      }
      return false;
    });

    if (exact.length === 1) return exact[0].seatId;
    if (exact.length > 1) {
      const strictTail = exact.filter((c) => wildcardPhraseMatches(lastPhrase, c.tail));
      if (strictTail.length === 1) return strictTail[0].seatId;
      if (firstHint) {
        const byFirst = exact.filter((c) => c.first.startsWith(firstHint) || firstHint.startsWith(c.first));
        if (byFirst.length === 1) return byFirst[0].seatId;
      }
      if (allowImplicitResidual && !firstHint) {
        const residual = exact.filter((c) => !explicitDisambiguatedSeatIds.has(c.seatId));
        if (residual.length === 1) return residual[0].seatId;
      }
    }

    const authorLast1 = lastTokens[lastTokens.length - 1];
    const byLast1 = candidates.filter((c) => wildcardPhraseMatches(authorLast1, c.last1));
    if (byLast1.length === 1) return byLast1[0].seatId;
    return null;
  };

  for (const bill of prefilesDoc.bills) {
    for (const rawAuthor of bill.authors) {
      if (rawAuthor.includes(',')) {
        const sid = resolvePrefileAuthor(bill.chamber, rawAuthor, false);
        if (sid) explicitDisambiguatedSeatIds.add(sid);
      }
    }
  }
  for (const bill of prefilesDoc.bills) {
    for (const rawAuthor of bill.authors) {
      const sid = resolvePrefileAuthor(bill.chamber, rawAuthor, true);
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

  void inv;

  cachedIndexes = {
    roster,
    seatById,
    seatByLrl,
    crosswalkByLrl,
    crosswalkByNormName,
    officialWebsiteByChamberDist,
    mediaBySeat,
    houseMediaByDistrict,
    mediaSourceShaByChamber,
    districtPartisanshipShaByChamber,
    committeeRosterShaByCode,
    committeeAppointmentDateByCode,
    prefileSourceShaByChamber,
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
    scorecardsByNormName,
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
  target: ResolvedTexasTarget;
  summary: UnifiedTexasEvidenceSummary;
  records: UnifiedTexasEvidenceRecord[];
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
  const rawScorecards = lrlId
    ? (idx.scorecardsByLrl.get(lrlId) ?? [])
    : (idx.scorecardsByNormName.get(normalizePersonName(safeTarget.name)) ?? []);
  const eligibleScorecards: RawScorecardEntry[] = [];
  for (const sc of rawScorecards) {
    const scoreDisplay = sc.scoreRaw ?? (sc.scoreNumeric !== null ? String(sc.scoreNumeric) : 'recorded');
    const scSha =
      idx.scorecardSourceSha.get(sc.scorecardKey) ??
      (sc.datasetUrl ? idx.scorecardSourceSha.get(`url:${sc.datasetUrl}`) : undefined) ??
      idx.scorecardSourceSha.get(`url:${sc.sourceUrl}`) ??
      idx.scorecardSourceSha.get(`${sc.scorecardKey}:${sc.chamber.toLowerCase()}`) ??
      null;
    const scPublishedOn =
      idx.scorecardSourcePublishedOn.get(sc.scorecardKey) ??
      (sc.datasetUrl ? idx.scorecardSourcePublishedOn.get(`url:${sc.datasetUrl}`) : undefined) ??
      idx.scorecardSourcePublishedOn.get(`url:${sc.sourceUrl}`) ??
      idx.scorecardSourcePublishedOn.get(`${sc.scorecardKey}:${sc.chamber.toLowerCase()}`) ??
      '2026-12-25';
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
      sourceUrl: sc.sourceUrl,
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
      gamblingRelated: /state affairs|licensing|ways & means|finance/i.test(committeeName),
    });
    if (kept) eligibleCommittees89R.push({ committeeCode, committeeName, role });
  }

  // 6. Official Texas House/Senate Website, Biography, & Senate Press Releases
  const rawOfficialWebsite =
    safeTarget.chamber && safeTarget.district && !safeTarget.vacant
      ? (idx.officialWebsiteByChamberDist.get(`${safeTarget.chamber}:${safeTarget.district}`) ?? null)
      : null;
  const websiteMatchesMember =
    rawOfficialWebsite &&
    (normalizePersonName(rawOfficialWebsite.name) === normalizePersonName(safeTarget.name) ||
      extractSurname(rawOfficialWebsite.name) === extractSurname(safeTarget.name));
  let eligibleOfficialWebsite: RawOfficialWebsiteMember | null = null;
  if (rawOfficialWebsite && websiteMatchesMember) {
    // Official member pages observed on fetchedAtUtc must not be backdated to 2025-01-14
    const pageUsableAfter = rawOfficialWebsite.fetchedAtUtc || toIsoDateFloor('2026-12-25');
    const keptPage = pushIfAvailable({
      key: `tx:official-site:${rawOfficialWebsite.chamber}:${rawOfficialWebsite.district}`,
      family: 'website',
      origin: 'stage1_corpus',
      seatId,
      lrlId,
      billIdentifier: null,
      sessionSlug: '89r',
      label: `Official Texas ${rawOfficialWebsite.chamber === 'senate' ? 'Senate' : 'House'} member page (${rawOfficialWebsite.name})`,
      excerpt: rawOfficialWebsite.biographyExcerpt
        ? rawOfficialWebsite.biographyExcerpt.slice(0, 260)
        : [rawOfficialWebsite.hometown ? `Hometown: ${rawOfficialWebsite.hometown}` : null, rawOfficialWebsite.committees.length ? `${rawOfficialWebsite.committees.length} committees listed` : null]
            .filter(Boolean)
            .join(' · ') || 'Official legislative biography & profile',
      choice: null,
      stance: null,
      sourceUrl: rawOfficialWebsite.officialPageUrl,
      sourceSha256: rawOfficialWebsite.officialPageSha256,
      usableAfter: pageUsableAfter,
      gamblingRelated: GAMBLING_TEXT.test(rawOfficialWebsite.biographyExcerpt ?? ''),
    });
    if (keptPage) eligibleOfficialWebsite = { ...rawOfficialWebsite,
      pressReleases: rawOfficialWebsite.pressReleases?.filter(r => isAvailableAsOf(toIsoDateFloor(r.date), asOfMs)) };

    for (const pr of rawOfficialWebsite.pressReleases.slice(0, 15)) {
      pushIfAvailable({
        key: `tx:senate-press:${rawOfficialWebsite.district}:${pr.url}`,
        family: 'statement',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: '89r',
        label: `Official Senate press release · ${pr.title}`,
        excerpt: pr.date ? `Published ${pr.date}` : null,
        choice: null,
        stance: null,
        sourceUrl: pr.url,
        sourceSha256: rawOfficialWebsite.officialPageSha256,
        usableAfter: toIsoDateFloor(pr.date ?? rawOfficialWebsite.fetchedAtUtc, rawOfficialWebsite.fetchedAtUtc) ?? pageUsableAfter,
        gamblingRelated: GAMBLING_TEXT.test(pr.title),
      });
    }
  }

  // 7. Campaign sites, ATPE questionnaires, verified captures, press citations, & House media/newsletters
  const rawMediaProfile = current && seatId ? (idx.mediaBySeat.get(seatId) ?? null) : null;
  let eligibleMediaProfile: RawMediaSeatProfile | null = null;
  if (rawMediaProfile && !rawMediaProfile.vacant) {
    const mediaFallbackSha = idx.mediaSourceShaByChamber[rawMediaProfile.chamber];
    const profileCaptureEligible = isAvailableAsOf(toIsoDateFloor('2026-12-25'), asOfMs);
    const eligibleCaptures: NonNullable<RawMediaSeatProfile['verifiedCampaignPageCaptures']> = [];
    const eligiblePressCitations: NonNullable<RawMediaSeatProfile['pressCitations2026']> = [];

    for (const cap of rawMediaProfile.verifiedCampaignPageCaptures ?? []) {
      const isQuest = cap.category === 'atpe_questionnaire' || cap.url.includes('atpe.org');
      const kept = pushIfAvailable({
        key: `tx:capture:${cap.sha256.slice(0, 16)}:${seatId}`,
        family: isQuest ? 'scorecard_questionnaire' : 'website',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: '90r',
        label: isQuest
          ? `ATPE Teach the Vote 2026 questionnaire (${safeTarget.name})`
          : `Verified ${cap.category?.replaceAll('_', ' ') ?? 'campaign website'} capture · ${cap.title ?? safeTarget.name}`,
        excerpt: cap.excerpt ? cap.excerpt.slice(0, 260) : `Live verified capture (${cap.bytes.toLocaleString('en-US')} B)`,
        choice: null,
        stance: null,
        sourceUrl: cap.finalUrl ?? cap.url,
        sourceSha256: cap.sha256,
        usableAfter: toIsoDateFloor(cap.capturedAtUtc ?? '2026-12-25'),
        gamblingRelated: GAMBLING_TEXT.test(`${cap.title ?? ''} ${cap.excerpt ?? ''}`),
      });
      if (kept) eligibleCaptures.push(cap);
    }

    for (const siteUrl of rawMediaProfile.campaignOrPersonalSites ?? []) {
      if ((rawMediaProfile.verifiedCampaignPageCaptures ?? []).some((c) => c.url === siteUrl || c.finalUrl === siteUrl)) {
        continue;
      }
      pushIfAvailable({
        key: `tx:campaign-site:${siteUrl}:${seatId}`,
        family: 'website',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: '90r',
        label: `Campaign / personal website (${safeTarget.name})`,
        excerpt: rawMediaProfile.bioSummary ? rawMediaProfile.bioSummary.slice(0, 220) : null,
        choice: null,
        stance: null,
        sourceUrl: siteUrl,
        sourceSha256: mediaFallbackSha,
        usableAfter: toIsoDateFloor('2026-12-25'),
        gamblingRelated: GAMBLING_TEXT.test(rawMediaProfile.bioSummary ?? ''),
      });
    }

    for (const cite of (rawMediaProfile.pressCitations2026 ?? []).slice(0, 10)) {
      if (!/^https?:\/\//.test(cite.url)) continue;
      const kept = pushIfAvailable({
        key: `tx:press-2026:${cite.url}:${seatId}`,
        family: 'statement',
        origin: 'stage1_corpus',
        seatId,
        lrlId,
        billIdentifier: null,
        sessionSlug: '90r',
        label: `${cite.publisher ? `${cite.publisher.replace(/^\[\[|\([^)]*\)/g, '').trim()} · ` : ''}${cite.title}`,
        excerpt: cite.date ? `Published ${cite.date}` : '2026 Texas election / legislative press citation',
        choice: null,
        stance: null,
        sourceUrl: cite.url.split(',')[0].trim(),
        sourceSha256: mediaFallbackSha,
        usableAfter: toIsoDateFloor(cite.date ?? '2026-12-25', '2026-12-25T23:59:59.999Z') ?? toIsoDateFloor('2026-12-25'),
        gamblingRelated: GAMBLING_TEXT.test(cite.title),
      });
      if (kept) eligiblePressCitations.push(cite);
    }

    if (safeTarget.chamber === 'house' && safeTarget.district && websiteMatchesMember) {
      const hm = idx.houseMediaByDistrict.get(safeTarget.district);
      if (hm) {
        for (const item of [...(hm.mediaItems ?? []).slice(0, 8), ...(hm.newsletterItems ?? []).slice(0, 6)]) {
          if (!item.url) continue;
          pushIfAvailable({
            key: `tx:house-media:${safeTarget.district}:${item.url}`,
            family: 'statement',
            origin: 'stage1_corpus',
            seatId,
            lrlId,
            billIdentifier: null,
            sessionSlug: '89r',
            label: `Official Texas House media / newsletter · ${item.title}`,
            excerpt: item.date ? `Date: ${item.date}` : null,
            choice: null,
            stance: null,
            sourceUrl: item.url,
            sourceSha256: hm.mediaSha256 ?? hm.newslettersSha256 ?? mediaFallbackSha,
            usableAfter: toIsoDateFloor(item.date ?? '2026-12-25', '2026-12-25T23:59:59.999Z') ?? toIsoDateFloor('2026-12-25'),
            gamblingRelated: GAMBLING_TEXT.test(item.title),
          });
        }
      }
    }

    // Strictly whitelist mediaProfile fields by asOfMs so earlier press citations never leak
    // untyped 2026 fields (e.g. district2026Summary, externalLinks), bioSummary, or campaign sites.
    if (profileCaptureEligible) {
      eligibleMediaProfile = {
        ...rawMediaProfile,
        verifiedCampaignPageCaptures: eligibleCaptures,
        pressCitations2026: eligiblePressCitations,
      };
    } else if (eligibleCaptures.length > 0 || eligiblePressCitations.length > 0) {
      eligibleMediaProfile = {
        seatId: rawMediaProfile.seatId,
        chamber: rawMediaProfile.chamber,
        district: rawMediaProfile.district,
        electedMemberName: safeTarget.name,
        party: safeTarget.party,
        status: safeTarget.status90R ?? 'withheld_before_asof',
        vacant: safeTarget.vacant,
        lrlMemberId: safeTarget.lrlId,
        wikiUrl: null,
        bioSummary: null,
        campaignOrPersonalSites: [],
        ballotpediaUrl: null,
        votesmartUrl: null,
        texasTribuneUrl: null,
        atpeQuestionnaireUrl: null,
        officialHouseMediaCount: 0,
        officialHouseNewsletterCount: 0,
        officialSenatePressReleaseCount: 0,
        verifiedCampaignPageCaptures: eligibleCaptures,
        pressCitations2026: eligiblePressCitations,
      };
    }
  }

  // 8. 90R Prefiled Bills authored by this member (exact compound-surname & Latin-1 wildcard resolved per 90R seat)
  const rawPrefiles90R: RawPrefileBill[] = current && !safeTarget.vacant && seatId ? [...(idx.prefilesBySeatId.get(seatId) ?? [])] : [];
  const eligiblePrefiles90R: RawPrefileBill[] = [];
  for (const bill of rawPrefiles90R) {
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
      sourceUrl: bill.sourceUrl,
      sourceSha256: idx.prefileSourceShaByChamber[bill.chamber] ?? null,
      usableAfter: toIsoDateFloor(bill.filedDate ?? '2026-11-09'),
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
      sourceUrl: cv.sampleSourceUrl,
      sourceSha256: idx.committeeVotesShardSha,
      usableAfter: toIsoDateFloor(cv.latestDate),
      gamblingRelated: cv.committees.some((c) => /state affairs|licensing|ways & means|finance/i.test(c)),
    });
    if (kept) eligibleCommitteeVoteSessions.push(cv);
  }

  const deduped = deduplicateAndSort(out);
  const summary = summarizeUnifiedTexasEvidence(deduped, 25);

  return {
    target: safeTarget,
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
    gamblingFloorRolls87Rto89R: idx.gamblingVotes.length,
    gamblingAnalysesAndFiscalNotes: idx.gamblingAnalyses.length,
    gamblingWitnessHearings: idx.gamblingWitnessHearings.length,
    gamblingWitnessEntries: idx.gamblingWitnessTotalEntries,
    committeeVotes87Rto89R: idx.stage1InventorySummary.committeeVotes87Rto89R,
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

function getWitnessCatalog(): RawWitnessCatalogEntry[] {
  const doc = readTexasJson<{ records: RawWitnessCatalogEntry[] }>('witness-lists-catalog-87r-89r-20261225.json.gz');
  return doc.records;
}

export function readVerifiedTexasBillReceipts(billIdentifier: string, session?: string) {
  const idx = getIndexes();
  const normBill = normalizeTexasBillIdentifier(billIdentifier);
  const normSession = session ? session.trim().toUpperCase() : null;
  if (!normBill) {
    return {
      billIdentifier: '',
      prefiles90R: [] as RawPrefileBill[],
      indexedHistories: [] as RawIndexedBill[],
      gamblingVotes: [] as RawGamblingVote[],
      analysesAndFiscalNotes: [] as Omit<RawGamblingAnalysisDoc, 'text'>[],
      witnessHearings: [] as RawGamblingWitnessHearing[],
      witnessCatalogCount: 0,
    };
  }

  const prefiles90R =
    !normSession || normSession === '90R'
      ? idx.prefiles.filter((b) => normalizeTexasBillIdentifier(b.billIdentifier) === normBill)
      : [];
  const indexedHistories = getBillIndex().filter(
    (b) => normalizeTexasBillIdentifier(b.billId) === normBill && (!normSession || b.session.toUpperCase() === normSession),
  );
  const gamblingVotes = idx.gamblingVotes.filter(
    (v) => normalizeTexasBillIdentifier(v.billIdentifier) === normBill && (!normSession || v.session.toUpperCase() === normSession),
  );
  const analysesAndFiscalNotes = idx.gamblingAnalyses
    .filter((d) => normalizeTexasBillIdentifier(d.billId) === normBill && (!normSession || d.session.toUpperCase() === normSession))
    .map(({ text: _text, ...rest }) => rest);
  const witnessHearings = idx.gamblingWitnessHearings.filter(
    (h) => normalizeTexasBillIdentifier(h.billIdentifier) === normBill && (!normSession || h.session.toUpperCase() === normSession),
  );
  const witnessCatalogCount = getWitnessCatalog().filter(
    (w) => normalizeTexasBillIdentifier(w.billId) === normBill && (!normSession || w.session.toUpperCase() === normSession),
  ).length;

  return {
    billIdentifier: normBill,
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

  if (!session || session === '90R') {
    for (const b of idx.prefiles) {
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
      if (session && b.session.toUpperCase() !== session) continue;
      if (chamber && b.chamber.toLowerCase() !== chamber) continue;
      const isGambling = GAMBLING_TEXT.test(b.caption);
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

  const filtered = records.filter((r) => {
    if (family !== 'all' && r.family !== family) return false;
    if (gamblingOnly && !r.gamblingRelated) return false;
    if (qLower) {
      const hay = `${r.label} ${r.excerpt ?? ''} ${r.billIdentifier ?? ''} ${r.sessionSlug ?? ''} ${r.family}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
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
): boolean {
  if (canonicalFamiliesPresent.has('campaign_finance') && recordKey.startsWith('tx:tec-finance:')) return true;
  if (canonicalFamiliesPresent.has('lobbying') && recordKey.startsWith('tx:tec-lobby:')) return true;
  if (canonicalFamiliesPresent.has('scorecard_questionnaire') && recordKey.startsWith('tx:scorecard:')) return true;
  if (canonicalFamiliesPresent.has('testimony_role') && recordKey.startsWith('tx:committee-role-89r:')) return true;
  if (canonicalFamiliesPresent.has('website') && recordKey.startsWith('tx:official-site:')) return true;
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
): T[] {
  return records.filter((r) => !isOfflineTexasRecordSupersededByCanonicalFamily(r.key, canonicalFamiliesPresent));
}

// Static predicates shared by full member pages and batch forecast counts/samples.
// All callers bind the exclusive UTC cutoff to $2. A later correction must not
// erase evidence from an earlier snapshot.
export const TX_EVIDENCE_VISIBLE = `
  (b.id IS NULL OR EXISTS (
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

// Single unpaginated union for the member profile, API and read-only forecast bridge.
// Apply family, bill, topic and search filters before slicing any pages.
export async function loadTexasMemberRecords(
  client: Queryable,
  lrlId: number,
  isoAsOf: string,
  offlineDossier: VerifiedTexasMemberDossier | null,
) {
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
            sd.source_kind,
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
        eventKey: row.external_key,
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
    ? offlineTexasRecords(offlineDossier, canonicalFamilies, Date.parse(isoAsOf))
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

  return mergedWithSort.map(e => e.rec);
}

export async function loadTexasUnifiedMemberEvidence(
  db: Queryable,
  input: {
    identifier: string;
    asOf?: string;
    limit?: number;
  },
): Promise<VerifiedTexasMemberDossier | null> {
  const dossier = readVerifiedTexasMemberEvidence(input.identifier, { asOf: input.asOf });
  const cutoff = parseTexasCutoffInstant(input.asOf);
  if (!dossier || !cutoff.valid || !dossier.target.lrlId) return dossier;
  const asOf = new Date(cutoff.ms ?? Date.now()).toISOString();
  try {
    const records = await loadTexasMemberRecords(db, dossier.target.lrlId, asOf, dossier);
    return { ...dossier, records, summary: summarizeUnifiedTexasEvidence(records, 25) };
  } catch {
    // Use the same complete local ledger as a database with no admitted votes.
    return withFloorLedger(dossier, cutoff.ms);
  }
}

export function withFloorLedger(dossier: VerifiedTexasMemberDossier, cutoff: number | null) {
  const records = offlineTexasRecords(dossier, new Set(), cutoff);
  return { ...dossier, records, summary: summarizeUnifiedTexasEvidence(records, 25) };
}

export function offlineTexasRecords(
  dossier: VerifiedTexasMemberDossier,
  canonicalFamilies: ReadonlySet<UnifiedTexasEvidenceFamily>,
  cutoff: number | null,
) {
  const { seatId, lrlId } = dossier.target;
  const input = filterOfflineTexasRecordsForCanonicalFamilies(dossier.records, canonicalFamilies);
  if (!lrlId || canonicalFamilies.has('floor_vote')) return input;
  const topics = new Set(dossier.gamblingVotes.map(v => v.eventKey));
  const records = input.filter(r => !r.key.startsWith('tx:gambling-vote:'));
  for (const v of collectMemberFloorVotes(lrlId, cutoff)) {
    records.push({
      key: `tx:floor:${v.eventKey}:${lrlId}`, eventKey: v.eventKey, family: 'floor_vote', origin: 'stage1_corpus', seatId, lrlId,
      billIdentifier: v.billIdentifier, sessionSlug: v.session.toLowerCase(),
      label: `${v.session} ${v.occurredOn} · ${v.motionText}`, excerpt: `Floor roll ${v.eventKey} · ${v.tally}`,
      choice: v.choice, stance: null, sourceUrl: v.sourceUrl, sourceSha256: v.sourceSha256,
      usableAfter: toIsoDateFloor(v.occurredOn), gamblingRelated: topics.has(v.eventKey) || isTexasGamblingCaption(v.motionText),
    });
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
      motionText: v.motionText,
      choice,
      tally: `${v.printedYeas}–${v.printedNays}`,
      sourceUrl: v.sourceUrl,
      sourceSha256: v.sourceSha256 ?? null,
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
    q?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const raw = resolveTexasMemberTarget(identifier);
  if (!raw) return null;
  const cutoff = parseTexasCutoffInstant(options.asOf);
  const target = targetAtCutoff(raw, identifier, cutoff.valid ? cutoff.ms : 0);
  const allRows = cutoff.valid && target.lrlId ? collectMemberFloorVotes(target.lrlId, cutoff.ms) : [];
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
    sessions,
    total,
    page,
    pages,
    rows: filtered.slice(offset, offset + pageSize),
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
  billId?: string;
  billIdentifier?: string;
  stageCode?: string;
  url: string;
  rawSha256: string;
  wordCount: number;
  text: string;
}

interface RawRecoveredBillHistory {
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
  const doc = readTexasJson<{ bills: Raw90RBillText[] }>('90r-bill-texts-20261225.json.gz');
  const map = new Map<string, Raw90RBillText>();
  for (const b of doc.bills) {
    const key = normalizeTexasBillIdentifier(b.billIdentifier ?? b.billId);
    if (key) map.set(key, b);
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

export function readVerifiedTexasBillDetail(billIdentifier: string, session?: string) {
  const base = readVerifiedTexasBillReceipts(billIdentifier, session);
  const normBill = base.billIdentifier;
  const normSession = session ? session.trim().toUpperCase() : null;
  if (!normBill) {
    return {
      ...base,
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
    };
  }

  const rawText = !normSession || normSession === '90R' ? get90RBillTextById().get(normBill) ?? null : null;
  const prefile90RText = rawText
    ? {
        stageCode: rawText.stageCode ?? null,
        wordCount: rawText.wordCount,
        excerpt: rawText.text.slice(0, 1200),
        fullText: rawText.text,
        sourceUrl: rawText.url,
        sourceSha256: rawText.rawSha256,
      }
    : null;

  const recoveredHistories = (getRecoveredHistoriesByBill().get(normBill) ?? [])
    .filter((h) => !normSession || h.session.toUpperCase() === normSession)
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
        (!normSession || v.session.toUpperCase() === normSession),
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

  const committeeRollCalls = cvDoc.votes
    .filter(
      (v) =>
        v.quarantined !== true &&
        v.tallyVerified !== false &&
        v.uniqueMemberChoices !== false &&
        normalizeTexasBillIdentifier(v.billId) === normBill &&
        (!normSession || v.session.toUpperCase() === normSession),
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

  return {
    ...base,
    prefile90RText,
    recoveredHistories,
    floorRollCalls,
    committeeRollCalls,
  };
}


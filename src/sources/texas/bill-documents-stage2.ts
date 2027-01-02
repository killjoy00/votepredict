import { bundledAmendments, type ContextRow } from '../../evidence/stage2-followup';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

/**
 * Lazy per-session Stage 2 loader for Texas historical bill texts (TX #1, 86R-89R + 9 specials,
 * 92,977 versioned documents across 9 shards) and official bill analyses & fiscal notes (TX #5,
 * 87R-89R + 9 specials, 39,360 documents across 4 shards).
 *
 * Design invariants:
 * - Strictly `us-tx`-scoped, read-only, zero Stage 3 serving mutations.
 * - Lazy per-session shard decompression: NEVER loads all 100+ MB of compressed texts into RAM.
 *   For 87R-89R + specials bill texts, checks the `voted` shard first and only loads `unvoted`
 *   if the bill is absent from the `voted` shard.
 * - Strict two-clock `asOf` safety: per-document `publishedOn` is NOT present in TLO bulk HTML
 *   shards and is NEVER fabricated (`publishedOn: null`). Instead, historical availability uses
 *   each completed session's official sine die adjournment date as the earliest instant
 *   (`availabilityBasis: 'session_sine_die_conservative_upper_bound'`), so mid-session backtests
 *   (e.g., `2025-04-01` during `89R`) NEVER see `89R` documents, while completed prior sessions
 *   (`86R`, `87R`, `88R` and their specials) are safely available for historical backtesting.
 * - Senate Research Center analyses and LBB fiscal notes print their own date (`printedOn`).
 *   Enrolled analyses are routinely dated weeks after sine die, so the later of the two dates
 *   applies (`printed_document_date`). An enrolled analysis with no readable date waits for
 *   its capture time.
 * - Fails closed on any invalid `asOf` timestamp (e.g., `"bad"`, `"2026-02-30"`, timezone-less datetime).
 */

const TEXAS_DATA_DIR = path.resolve(process.cwd(), 'data', 'texas');

/**
 * Official Texas Legislature sine die dates (matching `src/sources/texas/corpus-admission.ts`
 * and Texas LRL `https://lrl.texas.gov/sessions/sessionYears.cfm`).
 */
export const TEXAS_COMPLETED_SESSION_SINE_DIE: Readonly<Record<string, string>> = {
  '86R': '2019-05-27',
  '87R': '2021-05-31',
  '871': '2021-08-06',
  '872': '2021-09-02',
  '873': '2021-10-18',
  '88R': '2023-05-29',
  '881': '2023-06-27',
  '882': '2023-07-13',
  '883': '2023-11-07',
  '884': '2023-12-05',
  '89R': '2025-06-02',
  '891': '2025-08-15',
  '892': '2025-09-04',
};

export const TEXAS_BILL_DOCUMENT_SHARD_FILES = [
  'historical-bill-texts-manifest-86r-89r-20261230.json',
  'bill-texts/bill-texts-86r-all-20261230.json.gz',
  'bill-texts/bill-texts-87r-voted-20261230.json.gz',
  'bill-texts/bill-texts-87r-unvoted-20261230.json.gz',
  'bill-texts/bill-texts-88r-voted-20261230.json.gz',
  'bill-texts/bill-texts-88r-unvoted-20261230.json.gz',
  'bill-texts/bill-texts-89r-voted-20261230.json.gz',
  'bill-texts/bill-texts-89r-unvoted-20261230.json.gz',
  'bill-texts/bill-texts-specials-87-89-voted-20261230.json.gz',
  'bill-texts/bill-texts-specials-87-89-unvoted-20261230.json.gz',
  'analyses-fiscalnotes-manifest-87r-89r-20261230.json',
  'analyses-fiscalnotes/analyses-fiscalnotes-87r-20261230.json.gz',
  'analyses-fiscalnotes/analyses-fiscalnotes-88r-20261230.json.gz',
  'analyses-fiscalnotes/analyses-fiscalnotes-89r-20261230.json.gz',
  'analyses-fiscalnotes/analyses-fiscalnotes-specials-87-89-20261230.json.gz',
] as const;

const SPECIAL_SESSIONS = new Set(['871', '872', '873', '881', '882', '883', '884', '891', '892']);
const VERSION_ORDER: Readonly<Record<string, number>> = { I: 1, H: 2, E: 3, S: 4, A: 5, C: 6, F: 7 };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TS_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function normalizeTexasDocumentId(value: string | null | undefined): string {
  if (!value) return '';
  // The TLO filenames omit the R in joint and concurrent resolutions.
  // Preserve the original subject and receipt in the frozen admission.
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^([HS][JC])(?=[1-9]\d*$)/, '$1R');
}

function normalizeSession(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

function parseStrictCutoffMs(asOf: string | null | undefined): { valid: boolean; ms: number | null } {
  if (asOf === undefined || asOf === null) return { valid: true, ms: null };
  const trimmed = asOf.trim();
  if (!trimmed) return { valid: true, ms: null };
  if (ISO_DATE_RE.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      return { valid: false, ms: null };
    }
    return { valid: true, ms: dt.getTime() };
  }
  if (!ISO_TS_TZ_RE.test(trimmed)) return { valid: false, ms: null };
  const datePart = trimmed.slice(0, 10);
  const [y, m, d] = datePart.split('-').map(Number);
  const dateCheck = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  if (dateCheck.getUTCFullYear() !== y || dateCheck.getUTCMonth() !== m - 1 || dateCheck.getUTCDate() !== d) {
    return { valid: false, ms: null };
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? { valid: true, ms } : { valid: false, ms: null };
}

export type TexasDocumentAvailabilityBasis =
  | 'session_sine_die_conservative_upper_bound'
  | 'printed_document_date'
  | 'collection_timestamp';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december'];

/**
 * The date an analysis or fiscal note prints for itself. It stands alone on one of the
 * opening lines; dates inside the narrative (effective dates, expirations) are not used.
 */
export function printedTexasDocumentDate(text: string): string | null {
  for (const line of text.split('\n', 16)) {
    const numeric = line.trim().match(/^(\d{1,2})\/(\d{1,2})\/(20\d{2})$/);
    const named = line.trim().match(/^([A-Za-z]+) (\d{1,2}), (20\d{2})$/);
    const parts = numeric ? [numeric[3], Number(numeric[1]), numeric[2]]
      : named ? [named[3], MONTHS.indexOf(named[1].toLowerCase()) + 1, named[2]] : null;
    if (!parts || !parts[1]) continue;
    const day = `${parts[0]}-${String(parts[1]).padStart(2, '0')}-${String(parts[2]).padStart(2, '0')}`;
    if (parseStrictCutoffMs(day).valid) return day;
  }
  return null;
}

function documentAvailability(rec: RawBillTextRecord | RawAnalysisOrFiscalNoteRecord): {
  printedOn?: string | null;
  usableAfter: string;
  availabilityBasis: TexasDocumentAvailabilityBasis;
} {
  const session = sessionAvailability(rec.session, rec.fetchedAtUtc);
  if (!('docType' in rec)) return session;
  const printedOn = printedTexasDocumentDate(rec.text);
  if (session.availabilityBasis === 'collection_timestamp') return { printedOn, ...session };
  if (printedOn) {
    const printed = `${printedOn}T23:59:59.999Z`;
    return printed > session.usableAfter
      ? { printedOn, usableAfter: printed, availabilityBasis: 'printed_document_date' }
      : { printedOn, ...session };
  }
  return rec.docType === 'bill_analysis' && rec.stageCode.toUpperCase() === 'F'
    ? { printedOn, usableAfter: rec.fetchedAtUtc, availabilityBasis: 'collection_timestamp' }
    : { printedOn, ...session };
}

function sessionAvailability(
  session: string,
  fetchedAtUtc: string,
): {
  usableAfter: string;
  availabilityBasis: 'session_sine_die_conservative_upper_bound' | 'collection_timestamp';
} {
  const sineDie = TEXAS_COMPLETED_SESSION_SINE_DIE[session];
  if (sineDie) {
    return {
      usableAfter: `${sineDie}T23:59:59.999Z`,
      availabilityBasis: 'session_sine_die_conservative_upper_bound',
    };
  }
  return {
    usableAfter: fetchedAtUtc,
    availabilityBasis: 'collection_timestamp',
  };
}

function isBeforeCutoff(usableAfter: string, asOfMs: number | null): boolean {
  if (asOfMs === null) return true;
  const ms = Date.parse(usableAfter);
  if (!Number.isFinite(ms)) return false;
  return ms < asOfMs;
}

// ---------------------------------------------------------------------------
// Manifest Summaries (tiny JSON reads — zero shard decompression)
// ---------------------------------------------------------------------------

export interface TexasHistoricalBillDocumentManifestStats {
  totalVersionedBillTexts: number;
  totalDistinctBillTextBills: number;
  votedWindowBillTexts: number;
  unvotedWindowBillTexts: number;
  session86RBillTexts: number;
  totalAnalysesAndFiscalNotes: number;
  totalBillAnalyses: number;
  totalFiscalNotes: number;
  distinctAnalysesBillsCovered: number;
}

let cachedManifestStats: TexasHistoricalBillDocumentManifestStats | null = null;

export function getTexasHistoricalBillDocumentManifestStats(): TexasHistoricalBillDocumentManifestStats {
  if (cachedManifestStats) return cachedManifestStats;
  const textMan = JSON.parse(
    fs.readFileSync(path.join(TEXAS_DATA_DIR, 'historical-bill-texts-manifest-86r-89r-20261230.json'), 'utf8'),
  ) as {
    summary: {
      totalVersionedBillTexts: number;
      totalDistinctSessionBills: number;
      votedBillsWindow87Rto89RFiles: number;
      unvotedBillsWindow87Rto89RFiles: number;
      session86RFiles: number;
    };
  };
  const afMan = JSON.parse(
    fs.readFileSync(path.join(TEXAS_DATA_DIR, 'analyses-fiscalnotes-manifest-87r-89r-20261230.json'), 'utf8'),
  ) as {
    summary: {
      totalDocuments: number;
      totalBillAnalyses: number;
      totalFiscalNotes: number;
      distinctBillsCovered: number;
    };
  };
  cachedManifestStats = {
    totalVersionedBillTexts: textMan.summary.totalVersionedBillTexts,
    totalDistinctBillTextBills: textMan.summary.totalDistinctSessionBills,
    votedWindowBillTexts: textMan.summary.votedBillsWindow87Rto89RFiles,
    unvotedWindowBillTexts: textMan.summary.unvotedBillsWindow87Rto89RFiles,
    session86RBillTexts: textMan.summary.session86RFiles,
    totalAnalysesAndFiscalNotes: afMan.summary.totalDocuments,
    totalBillAnalyses: afMan.summary.totalBillAnalyses,
    totalFiscalNotes: afMan.summary.totalFiscalNotes,
    distinctAnalysesBillsCovered: afMan.summary.distinctBillsCovered,
  };
  return cachedManifestStats;
}

// ---------------------------------------------------------------------------
// TX #1 — Historical Versioned Bill Texts (9 Lazy Per-Session Shards)
// ---------------------------------------------------------------------------

export interface RawBillTextRecord {
  session: string;
  billIdentifier: string;
  versionCode: string;
  versionLabel: string;
  isVotedBill: boolean;
  sourceUrl: string;
  sourceSha256: string;
  sourceBytes: number;
  fetchedAtUtc: string;
  charCount: number;
  wordCount: number;
  text: string;
}

export interface TexasHistoricalBillTextVersion {
  session: string;
  billIdentifier: string;
  versionCode: string;
  versionLabel: string;
  isVotedBill: boolean;
  wordCount: number;
  charCount: number;
  excerpt: string;
  fullText: string | null;
  sourceUrl: string;
  sourceSha256: string;
  publishedOn: null;
  usableAfter: string;
  availabilityBasis: TexasDocumentAvailabilityBasis;
  fetchedAtUtc: string;
}

type BillTextShardKey =
  | '86r-all'
  | '87r-voted'
  | '87r-unvoted'
  | '88r-voted'
  | '88r-unvoted'
  | '89r-voted'
  | '89r-unvoted'
  | 'specials-voted'
  | 'specials-unvoted';

const BILL_TEXT_SHARD_PATHS: Readonly<Record<BillTextShardKey, string>> = {
  '86r-all': 'bill-texts/bill-texts-86r-all-20261230.json.gz',
  '87r-voted': 'bill-texts/bill-texts-87r-voted-20261230.json.gz',
  '87r-unvoted': 'bill-texts/bill-texts-87r-unvoted-20261230.json.gz',
  '88r-voted': 'bill-texts/bill-texts-88r-voted-20261230.json.gz',
  '88r-unvoted': 'bill-texts/bill-texts-88r-unvoted-20261230.json.gz',
  '89r-voted': 'bill-texts/bill-texts-89r-voted-20261230.json.gz',
  '89r-unvoted': 'bill-texts/bill-texts-89r-unvoted-20261230.json.gz',
  'specials-voted': 'bill-texts/bill-texts-specials-87-89-voted-20261230.json.gz',
  'specials-unvoted': 'bill-texts/bill-texts-specials-87-89-unvoted-20261230.json.gz',
};

const billTextShardCache = new Map<BillTextShardKey, Map<string, RawBillTextRecord[]>>();

function loadBillTextShard(shardKey: BillTextShardKey): Map<string, RawBillTextRecord[]> {
  const existing = billTextShardCache.get(shardKey);
  if (existing) return existing;
  const fullPath = path.join(TEXAS_DATA_DIR, BILL_TEXT_SHARD_PATHS[shardKey]);
  const parsed = JSON.parse(gunzipSync(fs.readFileSync(fullPath)).toString('utf8')) as {
    records: RawBillTextRecord[];
  };
  const index = new Map<string, RawBillTextRecord[]>();
  for (const rec of parsed.records) {
    const key = `${rec.session.toUpperCase()}:${normalizeTexasDocumentId(rec.billIdentifier)}`;
    const list = index.get(key) ?? [];
    list.push(rec);
    index.set(key, list);
  }
  billTextShardCache.set(shardKey, index);
  return index;
}

function billTextShardKeysForSession(session: string): BillTextShardKey[] {
  if (session === '86R') return ['86r-all'];
  if (session === '87R') return ['87r-voted', '87r-unvoted'];
  if (session === '88R') return ['88r-voted', '88r-unvoted'];
  if (session === '89R') return ['89r-voted', '89r-unvoted'];
  if (SPECIAL_SESSIONS.has(session)) return ['specials-voted', 'specials-unvoted'];
  return [];
}

/**
 * Reads all official published versions (`I`, `H`, `E`, `S`, `F`) of a historical Texas bill
 * (`86R`–`89R` and `871`–`892`), decompressing ONLY the target session shard on demand.
 */
export function readVerifiedTexasBillTexts(
  session: string,
  billIdentifier: string,
  options: {
    asOf?: string;
    versionCode?: string;
    includeFullText?: boolean;
    maxExcerptChars?: number;
  } = {},
): TexasHistoricalBillTextVersion[] {
  const normSession = normalizeSession(session);
  const normBill = normalizeTexasDocumentId(billIdentifier);
  if (!normSession || !normBill) return [];

  const cutoff = parseStrictCutoffMs(options.asOf);
  if (!cutoff.valid) return [];

  const shardKeys = billTextShardKeysForSession(normSession);
  if (shardKeys.length === 0) return [];

  // Fail-fast before decompressing any shard if the entire session is post-cutoff!
  const sessionSineDie = TEXAS_COMPLETED_SESSION_SINE_DIE[normSession];
  if (cutoff.ms !== null && sessionSineDie && !isBeforeCutoff(`${sessionSineDie}T23:59:59.999Z`, cutoff.ms)) {
    return [];
  }

  const lookupKey = `${normSession}:${normBill}`;
  let matched: RawBillTextRecord[] = [];
  for (const shardKey of shardKeys) {
    const found = loadBillTextShard(shardKey).get(lookupKey);
    if (found && found.length > 0) {
      matched = found;
      break;
    }
  }
  if (matched.length === 0) return [];

  const versionFilter = options.versionCode ? options.versionCode.trim().toUpperCase() : null;
  const includeFullText = options.includeFullText !== false;
  const maxExcerptChars = Math.min(4000, Math.max(120, Math.trunc(options.maxExcerptChars ?? 1200)));

  const out: TexasHistoricalBillTextVersion[] = [];
  for (const rec of matched) {
    if (versionFilter && rec.versionCode.toUpperCase() !== versionFilter) continue;
    const doc = texasHistoricalDocument(rec, includeFullText, maxExcerptChars);
    if (isBeforeCutoff(doc.usableAfter, cutoff.ms)) out.push({ ...doc, billIdentifier: normBill });
  }

  out.sort(
    (a, b) =>
      (VERSION_ORDER[a.versionCode.toUpperCase()] ?? 99) - (VERSION_ORDER[b.versionCode.toUpperCase()] ?? 99) ||
      a.versionCode.localeCompare(b.versionCode),
  );
  return out;
}

// ---------------------------------------------------------------------------
// TX #5 — Official Bill Analyses & Fiscal Notes (4 Lazy Per-Session Shards)
// ---------------------------------------------------------------------------

export interface RawAnalysisOrFiscalNoteRecord {
  session: string;
  billIdentifier: string;
  docType: 'bill_analysis' | 'fiscal_note';
  stageCode: string;
  stageLabel: string;
  isVotedBill: boolean;
  sourceUrl: string;
  sourceSha256: string;
  sourceBytes: number;
  fetchedAtUtc: string;
  charCount: number;
  wordCount: number;
  text: string;
}

export interface TexasHistoricalAnalysisOrFiscalNote {
  session: string;
  billIdentifier: string;
  docType: 'bill_analysis' | 'fiscal_note';
  stageCode: string;
  stageLabel: string;
  isVotedBill: boolean;
  wordCount: number;
  charCount: number;
  excerpt: string;
  fullText: string | null;
  sourceUrl: string;
  sourceSha256: string;
  /** Date the document prints for itself. Not evidence of when it was posted. */
  printedOn: string | null;
  publishedOn: null;
  usableAfter: string;
  availabilityBasis: TexasDocumentAvailabilityBasis;
  fetchedAtUtc: string;
}

export function texasHistoricalDocument(
  rec: RawBillTextRecord, includeFullText?: boolean, maxExcerptChars?: number,
): TexasHistoricalBillTextVersion;
export function texasHistoricalDocument(
  rec: RawAnalysisOrFiscalNoteRecord, includeFullText?: boolean, maxExcerptChars?: number,
): TexasHistoricalAnalysisOrFiscalNote;
export function texasHistoricalDocument(
  rec: RawBillTextRecord | RawAnalysisOrFiscalNoteRecord,
): TexasHistoricalBillTextVersion | TexasHistoricalAnalysisOrFiscalNote;
export function texasHistoricalDocument(
  rec: RawBillTextRecord | RawAnalysisOrFiscalNoteRecord, includeFullText = true, maxExcerptChars = 1200,
) {
  const common = {
    session: rec.session, billIdentifier: rec.billIdentifier, isVotedBill: Boolean(rec.isVotedBill),
    wordCount: rec.wordCount ?? 0, charCount: rec.charCount ?? rec.text.length,
    excerpt: rec.text.slice(0, maxExcerptChars), fullText: includeFullText ? rec.text : null,
    sourceUrl: rec.sourceUrl, sourceSha256: rec.sourceSha256, publishedOn: null,
    ...documentAvailability(rec), fetchedAtUtc: rec.fetchedAtUtc,
  };
  return 'docType' in rec
    ? { ...common, docType: rec.docType, stageCode: rec.stageCode, stageLabel: rec.stageLabel }
    : { ...common, versionCode: rec.versionCode, versionLabel: rec.versionLabel };
}

type AnalysisShardKey = '87r' | '88r' | '89r' | 'specials';

const ANALYSIS_SHARD_PATHS: Readonly<Record<AnalysisShardKey, string>> = {
  '87r': 'analyses-fiscalnotes/analyses-fiscalnotes-87r-20261230.json.gz',
  '88r': 'analyses-fiscalnotes/analyses-fiscalnotes-88r-20261230.json.gz',
  '89r': 'analyses-fiscalnotes/analyses-fiscalnotes-89r-20261230.json.gz',
  specials: 'analyses-fiscalnotes/analyses-fiscalnotes-specials-87-89-20261230.json.gz',
};

const analysisShardCache = new Map<AnalysisShardKey, Map<string, RawAnalysisOrFiscalNoteRecord[]>>();

function loadAnalysisShard(shardKey: AnalysisShardKey): Map<string, RawAnalysisOrFiscalNoteRecord[]> {
  const existing = analysisShardCache.get(shardKey);
  if (existing) return existing;
  const fullPath = path.join(TEXAS_DATA_DIR, ANALYSIS_SHARD_PATHS[shardKey]);
  const parsed = JSON.parse(gunzipSync(fs.readFileSync(fullPath)).toString('utf8')) as {
    records: RawAnalysisOrFiscalNoteRecord[];
  };
  const index = new Map<string, RawAnalysisOrFiscalNoteRecord[]>();
  for (const rec of parsed.records) {
    const key = `${rec.session.toUpperCase()}:${normalizeTexasDocumentId(rec.billIdentifier)}`;
    const list = index.get(key) ?? [];
    list.push(rec);
    index.set(key, list);
  }
  analysisShardCache.set(shardKey, index);
  return index;
}

function analysisShardKeyForSession(session: string): AnalysisShardKey | null {
  if (session === '87R') return '87r';
  if (session === '88R') return '88r';
  if (session === '89R') return '89r';
  if (SPECIAL_SESSIONS.has(session)) return 'specials';
  return null;
}

/**
 * Reads all official TLO bill analyses and fiscal notes for a Texas bill (`87R`–`89R` and `871`–`892`),
 * decompressing ONLY the target session shard on demand with strict `asOf` safety.
 */
export function readVerifiedTexasBillAnalysesAndFiscalNotes(
  session: string,
  billIdentifier: string,
  options: {
    asOf?: string;
    docType?: 'bill_analysis' | 'fiscal_note';
    stageCode?: string;
    includeFullText?: boolean;
    maxExcerptChars?: number;
  } = {},
): TexasHistoricalAnalysisOrFiscalNote[] {
  const normSession = normalizeSession(session);
  const normBill = normalizeTexasDocumentId(billIdentifier);
  if (!normSession || !normBill) return [];

  const cutoff = parseStrictCutoffMs(options.asOf);
  if (!cutoff.valid) return [];

  const shardKey = analysisShardKeyForSession(normSession);
  if (!shardKey) return [];

  // Fail-fast before decompressing any shard if the entire session is post-cutoff!
  const sessionSineDie = TEXAS_COMPLETED_SESSION_SINE_DIE[normSession];
  if (cutoff.ms !== null && sessionSineDie && !isBeforeCutoff(`${sessionSineDie}T23:59:59.999Z`, cutoff.ms)) {
    return [];
  }

  const lookupKey = `${normSession}:${normBill}`;
  const matched = loadAnalysisShard(shardKey).get(lookupKey) ?? [];
  if (matched.length === 0) return [];

  const stageFilter = options.stageCode ? options.stageCode.trim().toUpperCase() : null;
  const includeFullText = options.includeFullText !== false;
  const maxExcerptChars = Math.min(4000, Math.max(120, Math.trunc(options.maxExcerptChars ?? 1200)));

  const out: TexasHistoricalAnalysisOrFiscalNote[] = [];
  for (const rec of matched) {
    if (options.docType && rec.docType !== options.docType) continue;
    if (stageFilter && rec.stageCode.toUpperCase() !== stageFilter) continue;
    const doc = texasHistoricalDocument(rec, includeFullText, maxExcerptChars);
    if (isBeforeCutoff(doc.usableAfter, cutoff.ms)) out.push({ ...doc, billIdentifier: normBill });
  }

  out.sort(
    (a, b) =>
      a.docType.localeCompare(b.docType) ||
      (VERSION_ORDER[a.stageCode.toUpperCase()] ?? 99) - (VERSION_ORDER[b.stageCode.toUpperCase()] ?? 99) ||
      a.stageCode.localeCompare(b.stageCode),
  );
  return out;
}

// ---------------------------------------------------------------------------
// Deep Forecast Read-Only Bill Research Packet
// ---------------------------------------------------------------------------

export interface TexasForecastBillResearchPacket {
  jurisdiction: 'us-tx';
  stage3ForecastingStatus: 'held';
  session: string;
  billIdentifier: string;
  asOf: string;
  billTextVersions: TexasHistoricalBillTextVersion[];
  amendmentDocuments: ContextRow[];
  billAnalyses: TexasHistoricalAnalysisOrFiscalNote[];
  fiscalNotes: TexasHistoricalAnalysisOrFiscalNote[];
}

/**
 * Read-only Stage 2 Deep-forecast bill research accessor returning official versioned
 * bill texts (TX #1), bill analyses, and fiscal notes (TX #5) at a strict `asOf` cutoff.
 * Fails closed (returns `null`) on invalid `asOf` or unsupported session/bill.
 */
export function readTexasBillResearchPacketForForecast(
  session: string,
  billIdentifier: string,
  options: { asOf: string; includeFullText?: boolean; maxExcerptChars?: number },
): TexasForecastBillResearchPacket | null {
  const normSession = normalizeSession(session);
  const normBill = normalizeTexasDocumentId(billIdentifier);
  const cutoff = parseStrictCutoffMs(options.asOf);
  if (!Object.hasOwn(TEXAS_COMPLETED_SESSION_SINE_DIE, normSession) ||
      !/^[HS](?:B|JR|CR|R)[1-9]\d*$/.test(normBill) || !cutoff.valid || cutoff.ms === null) return null;

  const isoAsOf = new Date(cutoff.ms).toISOString();
  const billTextVersions = readVerifiedTexasBillTexts(normSession, normBill, {
    asOf: isoAsOf,
    includeFullText: options.includeFullText,
    maxExcerptChars: options.maxExcerptChars,
  });
  const docs = readVerifiedTexasBillAnalysesAndFiscalNotes(normSession, normBill, {
    asOf: isoAsOf,
    includeFullText: options.includeFullText,
    maxExcerptChars: options.maxExcerptChars,
  });

  return {
    jurisdiction: 'us-tx',
    stage3ForecastingStatus: 'held',
    session: normSession,
    billIdentifier: normBill,
    asOf: isoAsOf,
    billTextVersions,
    amendmentDocuments: bundledAmendments(normSession, normBill, cutoff.ms).map(r => options.includeFullText === false
      ? { ...r, excerpt: r.excerpt.slice(0, Math.min(4000, Math.max(120, options.maxExcerptChars ?? 1200))) } : r),
    billAnalyses: docs.filter((d) => d.docType === 'bill_analysis'),
    fiscalNotes: docs.filter((d) => d.docType === 'fiscal_note'),
  };
}

type TexasDocument = TexasHistoricalBillTextVersion | TexasHistoricalAnalysisOrFiscalNote;

/** Texts before analyses before fiscal notes, each in legislative stage order. */
export function compareTexasDocuments(a: TexasDocument, b: TexasDocument): number {
  const rank = (d: TexasDocument) => 'docType' in d
    ? [d.docType === 'bill_analysis' ? 1 : 2, d.stageCode] as const : [0, d.versionCode] as const;
  const [ka, sa] = rank(a);
  const [kb, sb] = rank(b);
  return ka - kb || (VERSION_ORDER[sa.toUpperCase()] ?? 99) - (VERSION_ORDER[sb.toUpperCase()] ?? 99) ||
    sa.localeCompare(sb);
}

/** Expose currently loaded shard keys for test verification of lazy loading. */
export function getLoadedTexasBillDocumentShardsForTest(): {
  billTextShardsLoaded: string[];
  analysisShardsLoaded: string[];
} {
  return {
    billTextShardsLoaded: [...billTextShardCache.keys()].sort(),
    analysisShardsLoaded: [...analysisShardCache.keys()].sort(),
  };
}

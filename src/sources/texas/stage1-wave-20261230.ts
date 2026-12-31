import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

/**
 * Stage 2 loader & index for the five 2026-12-30 Texas Stage 1 datasets:
 *  - TX #2: Senate committee votes by senator name (87R-89R + specials)
 *  - TX #3: Senate floor unanimous-tally & previous-roll supplement (87R-89R + specials)
 *  - TX #4: 87R & 88R parsed bill witness lists (matching 89R schema)
 *  - TX #6: TEC third-party outside spending (2021-2026, context only — never stance)
 *  - TX #7: Official Senate press releases, House newsletters & VOTE411 questionnaires
 *
 * Strictly isolated to `us-tx`, read-only, lazy-loaded, with strict two-clock `asOf`
 * safety and exact SHA-256 provenance. Never fabricates missing publication dates.
 */

const TEXAS_DATA_DIR = path.resolve(process.cwd(), 'data', 'texas');

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function readTexasGzJson<T>(filename: string): T {
  const fullPath = path.join(TEXAS_DATA_DIR, filename);
  const raw = fs.readFileSync(fullPath);
  return JSON.parse(gunzipSync(raw).toString('utf8')) as T;
}

function normalizeBillId(value: string | null | undefined): string {
  if (!value) return '';
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function toStrictIsoDateFloor(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  if (ISO_DATE_RE.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return dt.toISOString();
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function isAvailableBeforeCutoff(usableAfter: string | null | undefined, asOfMs: number | null): boolean {
  if (asOfMs === null) return true;
  if (!usableAfter) return false;
  const ms = Date.parse(usableAfter);
  if (!Number.isFinite(ms)) return false;
  return ms < asOfMs;
}

// Printed bills carry the line-number range "1-4" or "1-5" beside the committee
// line, and PDF extraction drops it into the name. Without this one committee
// appears as several.
export function cleanTexasCommitteeName(hint: string | null | undefined): string {
  const name = (hint ?? '')
    .replace(/(?:^|\s)1-\d(?=\s|$)/g, ' ')
    .replace(/,?\s+(?:and|&)\s+/gi, ' & ')
    .replace(/\s+/g, ' ')
    .trim();
  return name || 'Senate Committee';
}

// ---------------------------------------------------------------------------
// TX #2 — Senate Committee Votes by Senator Name (87R-89R + Specials)
// ---------------------------------------------------------------------------

interface RawSenateCommitteeBallot {
  printedName: string;
  lrlMemberId: number | null;
  fullName: string | null;
  choice: string;
}

interface RawSenateCommitteeRecord {
  key: string;
  session: string;
  billIdentifier: string;
  sourceUrl: string;
  sourceSha256: string;
  fetchedAtUtc: string;
  status: string;
  committeeHint: string | null;
  reportedOn: string | null;
  publishedOn: string | null;
  printedTally?: { yeas?: number; nays?: number; pnv?: number };
  countedTally?: { yeas?: number; nays?: number; absent?: number; pnv?: number };
  tallyVerified: boolean;
  ballots: RawSenateCommitteeBallot[];
  minutesCommittees?: string[];
  gapStatus?: string;
}

interface RawSenateCommitteeFile {
  schemaVersion: string;
  collectedAtUtc: string;
  records: RawSenateCommitteeRecord[];
  holds?: Array<{ key: string; session: string; billIdentifier: string; status: string; gapStatus?: string }>;
}

export interface TexasSenateCommitteeVoteBallot {
  key: string;
  session: string;
  chamber: 'senate';
  committeeCode: string;
  committeeName: string;
  date: string;
  reportedOn: string | null;
  usableAfter: string;
  billId: string;
  choice: 'yea' | 'nay' | 'other';
  tally: string;
  printedName: string;
  fullName: string | null;
  lrlMemberId: number;
  sourceUrl: string;
  sourceSha256: string;
  ballotSource: 'senate_committee_report';
}

export interface TexasSenateCommitteeReportRoll {
  key: string;
  session: string;
  chamber: 'senate';
  billIdentifier: string;
  committeeCode: string;
  committeeName: string;
  date: string;
  reportedOn: string | null;
  usableAfter: string;
  tally: string;
  printedTally: { yeas: number; nays: number; pnv: number };
  countedTally: { yeas: number; nays: number; absent: number; pnv: number };
  tallyVerified: true;
  sourceUrl: string;
  sourceSha256: string;
  ballots: Array<{
    lrlMemberId: number | null;
    printedName: string;
    fullName: string | null;
    choice: 'yea' | 'nay' | 'other';
  }>;
}

export interface TexasSenateCommitteeSessionSummary {
  session: string;
  totalVotes: number;
  ayes: number;
  nays: number;
  other: number;
  committees: string[];
  billIds: string[];
  latestDate: string;
  latestUsableAfter: string;
  representativeSourceUrl: string;
  representativeSourceSha256: string;
}

interface SenateCommitteeIndex {
  byLrl: Map<number, TexasSenateCommitteeVoteBallot[]>;
  byBill: Map<string, TexasSenateCommitteeReportRoll[]>;
  totalRolls: number;
  totalBallots: number;
  totalHolds: number;
}

let cachedSenateCommitteeIndex: SenateCommitteeIndex | null = null;

function normalizeVoteChoice(raw: string): 'yea' | 'nay' | 'other' {
  const v = raw.trim().toLowerCase();
  if (v === 'yea' || v === 'aye') return 'yea';
  if (v === 'nay' || v === 'no') return 'nay';
  return 'other';
}

function getSenateCommitteeIndex(): SenateCommitteeIndex {
  if (cachedSenateCommitteeIndex) return cachedSenateCommitteeIndex;
  const doc = readTexasGzJson<RawSenateCommitteeFile>('senate-committee-votes-87r-89r-20261230.json.gz');
  const byLrl = new Map<number, TexasSenateCommitteeVoteBallot[]>();
  const byBill = new Map<string, TexasSenateCommitteeReportRoll[]>();
  let totalRolls = 0;
  let totalBallots = 0;

  for (const rec of doc.records) {
    if (rec.status !== 'ok' || !rec.tallyVerified) continue;
    const dateStr = rec.publishedOn ?? rec.reportedOn;
    const usableAfter = toStrictIsoDateFloor(dateStr) ?? rec.fetchedAtUtc;
    const dateDisplay = dateStr ?? rec.fetchedAtUtc.slice(0, 10);
    const committeeCode = (rec.minutesCommittees?.[0] ?? 'SENATE').trim().toUpperCase();
    const committeeName = cleanTexasCommitteeName(rec.committeeHint);
    const yeas = rec.printedTally?.yeas ?? rec.countedTally?.yeas ?? 0;
    const nays = rec.printedTally?.nays ?? rec.countedTally?.nays ?? 0;
    const tally = `${yeas}–${nays}`;
    const normBill = normalizeBillId(rec.billIdentifier);

    const rollBallots: TexasSenateCommitteeReportRoll['ballots'] = [];
    for (const b of rec.ballots) {
      const choice = normalizeVoteChoice(b.choice);
      rollBallots.push({
        lrlMemberId: b.lrlMemberId ?? null,
        printedName: b.printedName,
        fullName: b.fullName ?? null,
        choice,
      });
      if (!b.lrlMemberId) continue;
      totalBallots += 1;
      const list = byLrl.get(b.lrlMemberId) ?? [];
      list.push({
        key: `senate-cmte:${rec.key}`,
        session: rec.session,
        chamber: 'senate',
        committeeCode,
        committeeName,
        date: dateDisplay,
        reportedOn: rec.reportedOn ?? null,
        usableAfter,
        billId: rec.billIdentifier,
        choice,
        tally,
        printedName: b.printedName,
        fullName: b.fullName ?? null,
        lrlMemberId: b.lrlMemberId,
        sourceUrl: rec.sourceUrl,
        sourceSha256: rec.sourceSha256,
        ballotSource: 'senate_committee_report',
      });
      byLrl.set(b.lrlMemberId, list);
    }

    totalRolls += 1;
    if (normBill) {
      const list = byBill.get(normBill) ?? [];
      list.push({
        key: rec.key,
        session: rec.session,
        chamber: 'senate',
        billIdentifier: rec.billIdentifier,
        committeeCode,
        committeeName,
        date: dateDisplay,
        reportedOn: rec.reportedOn ?? null,
        usableAfter,
        tally,
        printedTally: {
          yeas,
          nays,
          pnv: rec.printedTally?.pnv ?? 0,
        },
        countedTally: {
          yeas: rec.countedTally?.yeas ?? yeas,
          nays: rec.countedTally?.nays ?? nays,
          absent: rec.countedTally?.absent ?? 0,
          pnv: rec.countedTally?.pnv ?? 0,
        },
        tallyVerified: true,
        sourceUrl: rec.sourceUrl,
        sourceSha256: rec.sourceSha256,
        ballots: rollBallots,
      });
      byBill.set(normBill, list);
    }
  }

  for (const list of byLrl.values()) {
    list.sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
  }
  for (const list of byBill.values()) {
    list.sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
  }

  cachedSenateCommitteeIndex = {
    byLrl,
    byBill,
    totalRolls,
    totalBallots,
    totalHolds: doc.holds?.length ?? 0,
  };
  return cachedSenateCommitteeIndex;
}

export function getTexasSenateCommitteeBallotsByLrl(
  lrlId: number,
  asOfMs: number | null,
): TexasSenateCommitteeVoteBallot[] {
  const rows = getSenateCommitteeIndex().byLrl.get(lrlId) ?? [];
  if (asOfMs === null) return rows;
  return rows.filter((r) => isAvailableBeforeCutoff(r.usableAfter, asOfMs));
}

export function getTexasSenateCommitteeSessionSummariesByLrl(
  lrlId: number,
  asOfMs: number | null,
): TexasSenateCommitteeSessionSummary[] {
  const ballots = getTexasSenateCommitteeBallotsByLrl(lrlId, asOfMs);
  if (ballots.length === 0) return [];
  const bySession = new Map<
    string,
    {
      session: string;
      totalVotes: number;
      ayes: number;
      nays: number;
      other: number;
      committees: Set<string>;
      billIds: Set<string>;
      latestDate: string;
      latestUsableAfter: string;
      representativeSourceUrl: string;
      representativeSourceSha256: string;
    }
  >();

  for (const b of ballots) {
    let cur = bySession.get(b.session);
    if (!cur) {
      cur = {
        session: b.session,
        totalVotes: 0,
        ayes: 0,
        nays: 0,
        other: 0,
        committees: new Set<string>(),
        billIds: new Set<string>(),
        latestDate: b.date,
        latestUsableAfter: b.usableAfter,
        representativeSourceUrl: b.sourceUrl,
        representativeSourceSha256: b.sourceSha256,
      };
      bySession.set(b.session, cur);
    }
    cur.totalVotes += 1;
    if (b.choice === 'yea') cur.ayes += 1;
    else if (b.choice === 'nay') cur.nays += 1;
    else cur.other += 1;
    cur.committees.add(b.committeeName);
    cur.billIds.add(b.billId);
    if (b.usableAfter > cur.latestUsableAfter) {
      cur.latestDate = b.date;
      cur.latestUsableAfter = b.usableAfter;
      cur.representativeSourceUrl = b.sourceUrl;
      cur.representativeSourceSha256 = b.sourceSha256;
    }
  }

  return [...bySession.values()]
    .map((v) => ({
      session: v.session,
      totalVotes: v.totalVotes,
      ayes: v.ayes,
      nays: v.nays,
      other: v.other,
      committees: [...v.committees].sort(),
      billIds: [...v.billIds].sort(),
      latestDate: v.latestDate,
      latestUsableAfter: v.latestUsableAfter,
      representativeSourceUrl: v.representativeSourceUrl,
      representativeSourceSha256: v.representativeSourceSha256,
    }))
    .sort((a, b) => b.session.localeCompare(a.session));
}

export function getTexasSenateCommitteeRollsByBill(
  normBill: string,
  normSession: string | null,
  asOfMs: number | null,
): TexasSenateCommitteeReportRoll[] {
  const rows = getSenateCommitteeIndex().byBill.get(normBill) ?? [];
  return rows.filter(
    (r) =>
      (!normSession || r.session.toUpperCase() === normSession) &&
      isAvailableBeforeCutoff(r.usableAfter, asOfMs),
  );
}

export function getTexasSenateCommitteeStats(): {
  totalRolls: number;
  totalBallots: number;
  totalHolds: number;
} {
  const idx = getSenateCommitteeIndex();
  return {
    totalRolls: idx.totalRolls,
    totalBallots: idx.totalBallots,
    totalHolds: idx.totalHolds,
  };
}

// ---------------------------------------------------------------------------
// TX #3 — Senate Floor Unanimous-Tally & Previous-Roll Supplement (87R-89R)
// ---------------------------------------------------------------------------

export type TexasFloorBallotProvenance =
  | 'printed'
  | 'derived_from_unanimous_tally'
  | 'printed_via_same_as_previous_roll_call';

interface RawSenateFloorSupplementBallot {
  lrlMemberId: number | null;
  fullName?: string | null;
  printedName?: string | null;
  choice: string;
  ballotSource?: string | null;
}

interface RawSenateFloorSupplementRecord {
  eventKey: string;
  session: string;
  chamber: 'senate';
  occurredOn: string;
  recordNumber: number | null;
  billIdentifier: string | null;
  questionKind: string;
  isPassage: boolean;
  passed: boolean | null;
  printedYeas: number;
  printedNays: number;
  printedPresentNotVoting: number;
  activeSenatorsServing: number | null;
  sourceUrl: string;
  sourceSha256: string;
  fetchedAtUtc: string;
  publishedOn: string | null;
  resolutionKind: string;
  gapStatus: 'collected' | 'proven_not_published';
  ballotSource: string | null;
  referencedEventKey?: string | null;
  unprintedYeaCount?: number | null;
  ballots: RawSenateFloorSupplementBallot[];
}

interface RawSenateFloorSupplementFile {
  schemaVersion: string;
  collectedAtUtc: string;
  records: RawSenateFloorSupplementRecord[];
}

export interface TexasSenateFloorSupplementBallot {
  eventKey: string;
  session: string;
  isSpecialSession: boolean;
  chamber: 'senate';
  occurredOn: string;
  usableAfter: string;
  recordNumber: number | null;
  billIdentifier: string | null;
  questionKind: string;
  isPassage: boolean;
  passed: boolean | null;
  resolutionKind: string;
  ballotProvenance: Exclude<TexasFloorBallotProvenance, 'printed'>;
  dissentOnlyPrinted: boolean;
  referencedEventKey: string | null;
  choice: 'yea' | 'nay' | 'other';
  tally: string;
  motionText: string;
  sourceUrl: string;
  sourceSha256: string;
}

export interface TexasSenateFloorSupplementRoll {
  eventKey: string;
  session: string;
  chamber: 'senate';
  occurredOn: string;
  usableAfter: string;
  billIdentifier: string | null;
  questionKind: string;
  isPassage: boolean;
  passed: boolean | null;
  tally: string;
  resolutionKind: string;
  gapStatus: 'collected' | 'proven_not_published';
  ballotProvenance: Exclude<TexasFloorBallotProvenance, 'printed'> | null;
  dissentOnlyPrinted: boolean;
  referencedEventKey: string | null;
  ballotCount: number;
  sourceUrl: string;
  sourceSha256: string;
}

export interface TexasSenateFloorSupplementSummary {
  totalRecorded: number;
  passageCount: number;
  nonPassageCount: number;
  yea: number;
  nay: number;
  other: number;
  derivedUnanimousCount: number;
  derivedUnanimousPassageCount: number;
  derivedUnanimousNonPassageCount: number;
  prevRollFullCount: number;
  prevRollDissentOnlyCount: number;
}

interface SenateFloorSupplementIndex {
  byLrl: Map<number, TexasSenateFloorSupplementBallot[]>;
  byBill: Map<string, TexasSenateFloorSupplementRoll[]>;
  derivedUnanimousRolls: number;
  prevRollFullRolls: number;
  prevRollDissentRolls: number;
  provenNotPublishedHolds: number;
  totalSupplementBallots: number;
}

let cachedSenateFloorSupplementIndex: SenateFloorSupplementIndex | null = null;

function getSenateFloorSupplementIndex(): SenateFloorSupplementIndex {
  if (cachedSenateFloorSupplementIndex) return cachedSenateFloorSupplementIndex;
  const doc = readTexasGzJson<RawSenateFloorSupplementFile>(
    'senate-floor-votes-supplement-87r-89r-20261230.json.gz',
  );
  const byLrl = new Map<number, TexasSenateFloorSupplementBallot[]>();
  const byBill = new Map<string, TexasSenateFloorSupplementRoll[]>();
  let derivedUnanimousRolls = 0;
  let prevRollFullRolls = 0;
  let prevRollDissentRolls = 0;
  let provenNotPublishedHolds = 0;
  let totalSupplementBallots = 0;

  for (const rec of doc.records) {
    // The journal prints no publication date. Availability rests on the vote date.
    const usableAfter = toStrictIsoDateFloor(rec.occurredOn) ?? rec.fetchedAtUtc;
    const tally = `${rec.printedYeas}–${rec.printedNays}`;
    const isDerived = rec.resolutionKind === 'derived_from_unanimous_tally';
    const isPrevFull = rec.resolutionKind === 'printed_full_via_same_as_previous_roll_call';
    const isPrevDissent = rec.resolutionKind === 'printed_dissent_or_pnv_via_same_as_previous_roll_call';

    let ballotProvenance: Exclude<TexasFloorBallotProvenance, 'printed'> | null = null;
    if (isDerived) {
      ballotProvenance = 'derived_from_unanimous_tally';
      derivedUnanimousRolls += 1;
    } else if (isPrevFull) {
      ballotProvenance = 'printed_via_same_as_previous_roll_call';
      prevRollFullRolls += 1;
    } else if (isPrevDissent) {
      ballotProvenance = 'printed_via_same_as_previous_roll_call';
      prevRollDissentRolls += 1;
    } else {
      provenNotPublishedHolds += 1;
    }

    const normBill = normalizeBillId(rec.billIdentifier);
    if (normBill) {
      const list = byBill.get(normBill) ?? [];
      list.push({
        eventKey: rec.eventKey,
        session: rec.session,
        chamber: 'senate',
        occurredOn: rec.occurredOn,
        usableAfter,
        billIdentifier: rec.billIdentifier,
        questionKind: rec.questionKind,
        isPassage: Boolean(rec.isPassage),
        passed: rec.passed ?? null,
        tally,
        resolutionKind: rec.resolutionKind,
        gapStatus: rec.gapStatus,
        ballotProvenance,
        dissentOnlyPrinted: isPrevDissent,
        referencedEventKey: rec.referencedEventKey ?? null,
        ballotCount: ballotProvenance ? rec.ballots.length : 0,
        sourceUrl: rec.sourceUrl,
        sourceSha256: rec.sourceSha256,
      });
      byBill.set(normBill, list);
    }

    if (!ballotProvenance || !Array.isArray(rec.ballots) || rec.ballots.length === 0) continue;

    const provenanceLabel =
      ballotProvenance === 'derived_from_unanimous_tally'
        ? `Derived from unanimous ${tally} Senate roll (${rec.activeSenatorsServing ?? rec.printedYeas}/${rec.activeSenatorsServing ?? rec.printedYeas} active senators)`
        : isPrevDissent
          ? `Printed dissent/PNV via same-as-previous roll ${rec.referencedEventKey ?? ''}`.trim()
          : `Printed full roll via same-as-previous roll ${rec.referencedEventKey ?? ''}`.trim();
    const motionText = `${rec.billIdentifier ? `${rec.billIdentifier} ` : ''}${rec.questionKind} · ${provenanceLabel}`;

    for (const b of rec.ballots) {
      if (!b.lrlMemberId) continue;
      totalSupplementBallots += 1;
      const choice = normalizeVoteChoice(b.choice);
      const list = byLrl.get(b.lrlMemberId) ?? [];
      list.push({
        eventKey: rec.eventKey,
        session: rec.session,
        isSpecialSession: /^\d{3}$/.test(rec.session),
        chamber: 'senate',
        occurredOn: rec.occurredOn,
        usableAfter,
        recordNumber: rec.recordNumber ?? null,
        billIdentifier: rec.billIdentifier ?? null,
        questionKind: rec.questionKind,
        isPassage: Boolean(rec.isPassage),
        passed: rec.passed ?? null,
        resolutionKind: rec.resolutionKind,
        ballotProvenance,
        dissentOnlyPrinted: isPrevDissent,
        referencedEventKey: rec.referencedEventKey ?? null,
        choice,
        tally,
        motionText,
        sourceUrl: rec.sourceUrl,
        sourceSha256: rec.sourceSha256,
      });
      byLrl.set(b.lrlMemberId, list);
    }
  }

  for (const list of byLrl.values()) {
    list.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || (b.recordNumber ?? 0) - (a.recordNumber ?? 0));
  }
  for (const list of byBill.values()) {
    list.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.eventKey.localeCompare(a.eventKey));
  }

  cachedSenateFloorSupplementIndex = {
    byLrl,
    byBill,
    derivedUnanimousRolls,
    prevRollFullRolls,
    prevRollDissentRolls,
    provenNotPublishedHolds,
    totalSupplementBallots,
  };
  return cachedSenateFloorSupplementIndex;
}

export function getTexasSenateFloorSupplementBallotsByLrl(
  lrlId: number,
  asOfMs: number | null,
): TexasSenateFloorSupplementBallot[] {
  const rows = getSenateFloorSupplementIndex().byLrl.get(lrlId) ?? [];
  if (asOfMs === null) return rows;
  return rows.filter((r) => isAvailableBeforeCutoff(r.usableAfter, asOfMs));
}

export function summarizeTexasSenateFloorSupplementBallots(
  ballots: readonly TexasSenateFloorSupplementBallot[],
): TexasSenateFloorSupplementSummary {
  let passageCount = 0;
  let nonPassageCount = 0;
  let yea = 0;
  let nay = 0;
  let other = 0;
  let derivedUnanimousCount = 0;
  let derivedUnanimousPassageCount = 0;
  let derivedUnanimousNonPassageCount = 0;
  let prevRollFullCount = 0;
  let prevRollDissentOnlyCount = 0;

  for (const b of ballots) {
    if (b.isPassage) passageCount += 1;
    else nonPassageCount += 1;
    if (b.choice === 'yea') yea += 1;
    else if (b.choice === 'nay') nay += 1;
    else other += 1;

    if (b.ballotProvenance === 'derived_from_unanimous_tally') {
      derivedUnanimousCount += 1;
      if (b.isPassage) derivedUnanimousPassageCount += 1;
      else derivedUnanimousNonPassageCount += 1;
    } else if (b.dissentOnlyPrinted) {
      prevRollDissentOnlyCount += 1;
    } else {
      prevRollFullCount += 1;
    }
  }

  return {
    totalRecorded: ballots.length,
    passageCount,
    nonPassageCount,
    yea,
    nay,
    other,
    derivedUnanimousCount,
    derivedUnanimousPassageCount,
    derivedUnanimousNonPassageCount,
    prevRollFullCount,
    prevRollDissentOnlyCount,
  };
}

export function getTexasSenateFloorSupplementRollsByBill(
  normBill: string,
  normSession: string | null,
  asOfMs: number | null,
): TexasSenateFloorSupplementRoll[] {
  const rows = getSenateFloorSupplementIndex().byBill.get(normBill) ?? [];
  return rows.filter(
    (r) =>
      (!normSession || r.session.toUpperCase() === normSession) &&
      isAvailableBeforeCutoff(r.usableAfter, asOfMs),
  );
}

export function getTexasSenateFloorSupplementStats(): {
  derivedUnanimousRolls: number;
  prevRollFullRolls: number;
  prevRollDissentRolls: number;
  provenNotPublishedHolds: number;
  totalSupplementBallots: number;
} {
  const idx = getSenateFloorSupplementIndex();
  return {
    derivedUnanimousRolls: idx.derivedUnanimousRolls,
    prevRollFullRolls: idx.prevRollFullRolls,
    prevRollDissentRolls: idx.prevRollDissentRolls,
    provenNotPublishedHolds: idx.provenNotPublishedHolds,
    totalSupplementBallots: idx.totalSupplementBallots,
  };
}

// ---------------------------------------------------------------------------
// TX #4 — 87R & 88R Parsed Bill Witness Lists (matching 89R schema)
// ---------------------------------------------------------------------------

export interface RawTexasParsedWitnessHearing {
  key: string;
  session: string;
  billIdentifier: string;
  chamber: string;
  committee: string;
  hearingDate: string;
  counts: {
    FOR: number;
    AGAINST: number;
    ON: number;
    testified: number;
    registeredNotTestifying: number;
    writtenTestimony: number;
  };
  totalWitnesses: number;
  sourceUrl: string;
  sourceSha256: string;
  witnesses: Array<{
    mode: 'testified' | 'registered_not_testifying' | 'written_testimony';
    position: string;
    entry: string;
    organizations: string[];
  }>;
}

interface ParsedWitnessSessionCache {
  byBill: Map<string, RawTexasParsedWitnessHearing[]>;
  totalHearings: number;
  totalEntries: number;
}

const parsedWitnessCache = new Map<'87R' | '88R', ParsedWitnessSessionCache>();

function loadParsedWitnessSession(session: '87R' | '88R'): ParsedWitnessSessionCache {
  const existing = parsedWitnessCache.get(session);
  if (existing) return existing;
  const filename =
    session === '87R' ? 'witness-lists-87r-20261230.json.gz' : 'witness-lists-88r-20261230.json.gz';
  const doc = readTexasGzJson<{
    summary?: { witnessListFilesCollected?: number; totalWitnessEntries?: number };
    hearings: RawTexasParsedWitnessHearing[];
  }>(filename);
  const byBill = new Map<string, RawTexasParsedWitnessHearing[]>();
  let totalEntries = 0;
  for (const h of doc.hearings) {
    totalEntries += h.totalWitnesses ?? 0;
    const normBill = normalizeBillId(h.billIdentifier);
    if (!normBill) continue;
    const list = byBill.get(normBill) ?? [];
    list.push(h);
    byBill.set(normBill, list);
  }
  const cache: ParsedWitnessSessionCache = {
    byBill,
    totalHearings: doc.hearings.length,
    totalEntries,
  };
  parsedWitnessCache.set(session, cache);
  return cache;
}

export function getParsedWitnessHearingsForSession(
  session: '87R' | '88R',
  normBill: string,
): RawTexasParsedWitnessHearing[] {
  return loadParsedWitnessSession(session).byBill.get(normBill) ?? [];
}

export function getParsedWitnessStats87R88R(): {
  hearings87R: number;
  entries87R: number;
  hearings88R: number;
  entries88R: number;
} {
  const s87 = loadParsedWitnessSession('87R');
  const s88 = loadParsedWitnessSession('88R');
  return {
    hearings87R: s87.totalHearings,
    entries87R: s87.totalEntries,
    hearings88R: s88.totalHearings,
    entries88R: s88.totalEntries,
  };
}

// ---------------------------------------------------------------------------
// TX #6 — TEC Third-Party Outside Spending (2021-2026, Context Only)
// ---------------------------------------------------------------------------

interface RawOutsideSpacLink {
  spacFilerIdent: string;
  spacFilerName: string;
  spacFilerTypeCd: string;
  spacCommitteeStatusCd: string;
  position: string;
  candidateFilerIdent: string;
  lrlMemberId: number | null;
  alreadyCountedInCandidateFinance: boolean;
  singleCandidateSpac: boolean;
  activeReportCount2021To2026: number;
  coverTotalExpenditures2021To2026: number;
  itemizedExpenditures2021To2026: number;
  earliestReceivedOn: string | null;
  latestReceivedOn: string | null;
}

interface RawOutsideCandidateNotice {
  recordKey: string;
  reportInfoIdent: string;
  receivedOn: string | null;
  candidateFilerIdent: string;
  lrlMemberId: number | null;
  noticeKind: string;
  position: string;
  notifierName: string;
}

interface RawOutsidePacPurpose {
  recordKey: string;
  reportInfoIdent: string;
  receivedOn: string | null;
  pacFilerIdent: string;
  pacFilerTypeCd: string;
  pacFilerName: string;
  position: string;
  lrlMemberId: number | null;
  singleCandidateReport: boolean;
  reportTotalExpendAmount: number | null;
}

interface RawOutsideDirectExpenditure {
  recordKey: string;
  sourceTable: string;
  reportInfoIdent: string;
  receivedOn: string | null;
  expendOn: string | null;
  filerIdent: string;
  filerTypeCd: string;
  formTypeCd: string;
  filerName: string;
  amount: number;
  position: string;
  isDirectContribution: boolean;
  expendDescr: string | null;
  payeeName: string | null;
  lrlMemberId: number | null;
}

interface RawTecOutsideSpendingFile {
  schemaVersion: string;
  collectedAtUtc: string;
  evidenceSemantics: string;
  source: {
    url: string;
    archiveSha256: string;
  };
  spacLinks: RawOutsideSpacLink[];
  candidateNotices: RawOutsideCandidateNotice[];
  pacPurposeDeclarations: RawOutsidePacPurpose[];
  directExpenditures: RawOutsideDirectExpenditure[];
}

export interface TexasOutsideDirectExpenditureItem {
  recordKey: string;
  receivedOn: string;
  usableAfter: string;
  expendOn: string | null;
  filerIdent: string;
  filerName: string;
  filerTypeCd: string;
  amount: number;
  position: string;
  expendDescr: string | null;
  payeeName: string | null;
  // Later reports, visible at the cutoff, that repeat this same expenditure.
  alsoReportedIn: Array<{ reportInfoIdent: string; receivedOn: string; usableAfter: string }>;
}

export interface TexasOutsideCandidateNoticeItem {
  recordKey: string;
  receivedOn: string;
  usableAfter: string;
  noticeKind: string;
  position: string;
  notifierName: string;
}

export interface TexasOutsideSpacLinkItem {
  spacFilerIdent: string;
  spacFilerName: string;
  position: string;
  alreadyCountedInCandidateFinance: boolean;
  singleCandidateSpac: boolean;
  coverTotalExpenditures2021To2026: number;
  latestReceivedOn: string;
  usableAfter: string;
}

export interface TexasOutsidePacPurposeItem {
  recordKey: string;
  receivedOn: string;
  usableAfter: string;
  pacFilerIdent: string;
  pacFilerName: string;
  pacFilerTypeCd: string;
  position: string;
  singleCandidateReport: boolean;
  reportTotalExpendAmount: number | null;
}

export interface TexasMemberOutsideSpendingSnapshot {
  evidenceSemantics: 'campaign_finance_context_never_legislator_stance';
  sourceUrl: string;
  sourceSha256: string;
  earliestReceivedOn: string | null;
  latestReceivedOn: string | null;
  directExpenditures: TexasOutsideDirectExpenditureItem[];
  candidateNotices: TexasOutsideCandidateNoticeItem[];
  spacLinks: TexasOutsideSpacLinkItem[];
  pacPurposeDeclarationsCount: number;
  pacPurposeSupportDeclarations: number;
  pacPurposeOpposeDeclarations: number;
  pacPurposeAssistDeclarations: number;
  distinctSupportingPacs: number;
  distinctOpposingPacs: number;
  distinctAssistingPacs: number;
  latestSupportPacReceivedOn: string | null;
  latestOpposePacReceivedOn: string | null;
  latestAssistPacReceivedOn: string | null;
  topSupportingPacs: Array<{ pacFilerIdent: string; pacFilerName: string; declarationCount: number }>;
  topOpposingPacs: Array<{ pacFilerIdent: string; pacFilerName: string; declarationCount: number }>;
  topAssistingPacs: Array<{ pacFilerIdent: string; pacFilerName: string; declarationCount: number }>;
  directExpenditureSupportDollars: number;
  directExpenditureOpposeDollars: number;
  directExpenditureUnspecifiedDollars: number;
}

interface OutsideSpendingIndex {
  sourceUrl: string;
  sourceSha256: string;
  directByLrl: Map<number, TexasOutsideDirectExpenditureItem[]>;
  noticesByLrl: Map<number, TexasOutsideCandidateNoticeItem[]>;
  spacsByLrl: Map<number, TexasOutsideSpacLinkItem[]>;
  purposesByLrl: Map<number, TexasOutsidePacPurposeItem[]>;
  totalDirect: number;
  totalRepeatedDirect: number;
  totalNotices: number;
  totalPurposes: number;
  totalSpacLinks: number;
}

let cachedOutsideSpendingIndex: OutsideSpendingIndex | null = null;

function getOutsideSpendingIndex(): OutsideSpendingIndex {
  if (cachedOutsideSpendingIndex) return cachedOutsideSpendingIndex;
  const doc = readTexasGzJson<RawTecOutsideSpendingFile>('tec-outside-spending-2021-2026-20261230.json.gz');
  const directByLrl = new Map<number, TexasOutsideDirectExpenditureItem[]>();
  const noticesByLrl = new Map<number, TexasOutsideCandidateNoticeItem[]>();
  const spacsByLrl = new Map<number, TexasOutsideSpacLinkItem[]>();
  const purposesByLrl = new Map<number, TexasOutsidePacPurposeItem[]>();
  let totalDirect = 0;
  let totalRepeatedDirect = 0;
  let totalNotices = 0;
  let totalPurposes = 0;
  let totalSpacLinks = 0;

  // One expenditure can appear in a daily report and again in the periodic report.
  // Walk reports in receipt order and add only occurrences beyond those already
  // held, so an earlier cutoff sees the same rows and repeats inside one report stay.
  const heldExpenditures = new Map<string, TexasOutsideDirectExpenditureItem[]>();
  const seenInReport = new Map<string, number>();
  const directInReceiptOrder = [...doc.directExpenditures].sort((a, b) =>
    (a.receivedOn ?? '').localeCompare(b.receivedOn ?? '') ||
    a.reportInfoIdent.localeCompare(b.reportInfoIdent) || a.recordKey.localeCompare(b.recordKey));
  for (const d of directInReceiptOrder) {
    if (!d.lrlMemberId || !d.receivedOn) continue;
    const usableAfter = toStrictIsoDateFloor(d.receivedOn);
    if (!usableAfter) continue;
    const identity = JSON.stringify([d.lrlMemberId, d.filerIdent, d.position || 'UNSPECIFIED',
      Number(d.amount ?? 0), d.expendOn ?? null, d.payeeName ?? null]);
    const held = heldExpenditures.get(identity) ?? [];
    const occurrence = seenInReport.get(d.reportInfoIdent + identity) ?? 0;
    seenInReport.set(d.reportInfoIdent + identity, occurrence + 1);
    // Without an expenditure date and payee the match is not specific enough to merge.
    if (d.expendOn && d.payeeName && occurrence < held.length) {
      held[occurrence].alsoReportedIn.push({ reportInfoIdent: d.reportInfoIdent, receivedOn: d.receivedOn, usableAfter });
      totalRepeatedDirect += 1;
      continue;
    }
    totalDirect += 1;
    const list = directByLrl.get(d.lrlMemberId) ?? [];
    const item: TexasOutsideDirectExpenditureItem = {
      recordKey: d.recordKey,
      receivedOn: d.receivedOn,
      usableAfter,
      expendOn: d.expendOn ?? null,
      filerIdent: d.filerIdent,
      filerName: d.filerName,
      filerTypeCd: d.filerTypeCd,
      amount: Number(d.amount ?? 0),
      position: d.position || 'UNSPECIFIED',
      expendDescr: d.expendDescr ?? null,
      payeeName: d.payeeName ?? null,
      alsoReportedIn: [],
    };
    list.push(item);
    heldExpenditures.set(identity, [...held, item]);
    directByLrl.set(d.lrlMemberId, list);
  }

  for (const n of doc.candidateNotices) {
    if (!n.lrlMemberId || !n.receivedOn) continue;
    const usableAfter = toStrictIsoDateFloor(n.receivedOn);
    if (!usableAfter) continue;
    totalNotices += 1;
    const list = noticesByLrl.get(n.lrlMemberId) ?? [];
    list.push({
      recordKey: n.recordKey,
      receivedOn: n.receivedOn,
      usableAfter,
      noticeKind: n.noticeKind,
      position: n.position || 'SUPPORT',
      notifierName: n.notifierName,
    });
    noticesByLrl.set(n.lrlMemberId, list);
  }

  for (const s of doc.spacLinks) {
    if (!s.lrlMemberId || !s.latestReceivedOn) continue;
    const usableAfter = toStrictIsoDateFloor(s.latestReceivedOn);
    if (!usableAfter) continue;
    totalSpacLinks += 1;
    const list = spacsByLrl.get(s.lrlMemberId) ?? [];
    list.push({
      spacFilerIdent: s.spacFilerIdent,
      spacFilerName: s.spacFilerName,
      position: s.position || 'SUPPORT',
      alreadyCountedInCandidateFinance: Boolean(s.alreadyCountedInCandidateFinance),
      singleCandidateSpac: Boolean(s.singleCandidateSpac),
      coverTotalExpenditures2021To2026: Number(s.coverTotalExpenditures2021To2026 ?? 0),
      latestReceivedOn: s.latestReceivedOn,
      usableAfter,
    });
    spacsByLrl.set(s.lrlMemberId, list);
  }

  for (const p of doc.pacPurposeDeclarations) {
    if (!p.lrlMemberId || !p.receivedOn) continue;
    const usableAfter = toStrictIsoDateFloor(p.receivedOn);
    if (!usableAfter) continue;
    totalPurposes += 1;
    const list = purposesByLrl.get(p.lrlMemberId) ?? [];
    list.push({
      recordKey: p.recordKey,
      receivedOn: p.receivedOn,
      usableAfter,
      pacFilerIdent: p.pacFilerIdent,
      pacFilerName: p.pacFilerName,
      pacFilerTypeCd: p.pacFilerTypeCd,
      position: p.position || 'SUPPORT',
      singleCandidateReport: Boolean(p.singleCandidateReport),
      reportTotalExpendAmount: p.reportTotalExpendAmount ?? null,
    });
    purposesByLrl.set(p.lrlMemberId, list);
  }

  cachedOutsideSpendingIndex = {
    sourceUrl: doc.source.url,
    sourceSha256: doc.source.archiveSha256,
    directByLrl,
    noticesByLrl,
    spacsByLrl,
    purposesByLrl,
    totalDirect,
    totalRepeatedDirect,
    totalNotices,
    totalPurposes,
    totalSpacLinks,
  };
  return cachedOutsideSpendingIndex;
}

export function getTexasOutsideSpendingAtCutoff(
  lrlId: number,
  asOfMs: number | null,
): TexasMemberOutsideSpendingSnapshot | null {
  const idx = getOutsideSpendingIndex();
  const direct = (idx.directByLrl.get(lrlId) ?? []).filter((d) => isAvailableBeforeCutoff(d.usableAfter, asOfMs))
    .map((d) => ({ ...d, alsoReportedIn: d.alsoReportedIn.filter((r) => isAvailableBeforeCutoff(r.usableAfter, asOfMs)) }));
  const notices = (idx.noticesByLrl.get(lrlId) ?? []).filter((n) => isAvailableBeforeCutoff(n.usableAfter, asOfMs));
  const spacs = (idx.spacsByLrl.get(lrlId) ?? []).filter((s) => isAvailableBeforeCutoff(s.usableAfter, asOfMs));
  const purposes = (idx.purposesByLrl.get(lrlId) ?? []).filter((p) => isAvailableBeforeCutoff(p.usableAfter, asOfMs));

  if (direct.length === 0 && notices.length === 0 && spacs.length === 0 && purposes.length === 0) {
    return null;
  }

  let earliest: string | null = null;
  let latest: string | null = null;
  const trackDate = (d: string) => {
    if (!earliest || d < earliest) earliest = d;
    if (!latest || d > latest) latest = d;
  };

  let directSupport = 0;
  let directOppose = 0;
  let directUnspec = 0;
  for (const d of direct) {
    trackDate(d.receivedOn);
    const pos = d.position.toUpperCase();
    if (pos === 'SUPPORT') directSupport += d.amount;
    else if (pos === 'OPPOSE') directOppose += d.amount;
    else directUnspec += d.amount;
  }
  for (const n of notices) trackDate(n.receivedOn);
  for (const s of spacs) trackDate(s.latestReceivedOn);

  const supportPacs = new Map<string, { pacFilerIdent: string; pacFilerName: string; declarationCount: number }>();
  const opposePacs = new Map<string, { pacFilerIdent: string; pacFilerName: string; declarationCount: number }>();
  const assistPacs = new Map<string, { pacFilerIdent: string; pacFilerName: string; declarationCount: number }>();
  let supportCount = 0;
  let opposeCount = 0;
  let assistCount = 0;
  let latestSupportPac: string | null = null;
  let latestOpposePac: string | null = null;
  let latestAssistPac: string | null = null;

  for (const p of purposes) {
    trackDate(p.receivedOn);
    const pos = p.position.toUpperCase();
    const target =
      pos === 'OPPOSE' ? opposePacs : pos === 'ASSIST' ? assistPacs : supportPacs;
    if (pos === 'OPPOSE') {
      opposeCount += 1;
      if (!latestOpposePac || p.receivedOn > latestOpposePac) latestOpposePac = p.receivedOn;
    } else if (pos === 'ASSIST') {
      assistCount += 1;
      if (!latestAssistPac || p.receivedOn > latestAssistPac) latestAssistPac = p.receivedOn;
    } else {
      supportCount += 1;
      if (!latestSupportPac || p.receivedOn > latestSupportPac) latestSupportPac = p.receivedOn;
    }
    const existing = target.get(p.pacFilerIdent);
    if (existing) {
      existing.declarationCount += 1;
    } else {
      target.set(p.pacFilerIdent, {
        pacFilerIdent: p.pacFilerIdent,
        pacFilerName: p.pacFilerName,
        declarationCount: 1,
      });
    }
  }

  const topN = (m: Map<string, { pacFilerIdent: string; pacFilerName: string; declarationCount: number }>) =>
    [...m.values()]
      .sort((a, b) => b.declarationCount - a.declarationCount || a.pacFilerName.localeCompare(b.pacFilerName))
      .slice(0, 10);

  return {
    evidenceSemantics: 'campaign_finance_context_never_legislator_stance',
    sourceUrl: idx.sourceUrl,
    sourceSha256: idx.sourceSha256,
    earliestReceivedOn: earliest,
    latestReceivedOn: latest,
    directExpenditures: [...direct].sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.amount - a.amount),
    candidateNotices: [...notices].sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || a.recordKey.localeCompare(b.recordKey)),
    spacLinks: [...spacs].sort((a, b) => b.latestReceivedOn.localeCompare(a.latestReceivedOn)),
    pacPurposeDeclarationsCount: purposes.length,
    pacPurposeSupportDeclarations: supportCount,
    pacPurposeOpposeDeclarations: opposeCount,
    pacPurposeAssistDeclarations: assistCount,
    distinctSupportingPacs: supportPacs.size,
    distinctOpposingPacs: opposePacs.size,
    distinctAssistingPacs: assistPacs.size,
    latestSupportPacReceivedOn: latestSupportPac,
    latestOpposePacReceivedOn: latestOpposePac,
    latestAssistPacReceivedOn: latestAssistPac,
    topSupportingPacs: topN(supportPacs),
    topOpposingPacs: topN(opposePacs),
    topAssistingPacs: topN(assistPacs),
    directExpenditureSupportDollars: Math.round(directSupport * 100) / 100,
    directExpenditureOpposeDollars: Math.round(directOppose * 100) / 100,
    directExpenditureUnspecifiedDollars: Math.round(directUnspec * 100) / 100,
  };
}

export function getTexasOutsidePacPurposeDeclarationsByLrl(
  lrlId: number,
  asOfMs: number | null,
): TexasOutsidePacPurposeItem[] {
  const rows = getOutsideSpendingIndex().purposesByLrl.get(lrlId) ?? [];
  if (asOfMs === null) return rows;
  return rows.filter((p) => isAvailableBeforeCutoff(p.usableAfter, asOfMs));
}

export function getTexasOutsideSpendingStats(): {
  totalDirectExpenditures: number;
  repeatedDirectExpenditures: number;
  totalCandidateNotices: number;
  totalPacPurposeDeclarations: number;
  totalSpacLinks: number;
} {
  const idx = getOutsideSpendingIndex();
  return {
    totalDirectExpenditures: idx.totalDirect,
    repeatedDirectExpenditures: idx.totalRepeatedDirect,
    totalCandidateNotices: idx.totalNotices,
    totalPacPurposeDeclarations: idx.totalPurposes,
    totalSpacLinks: idx.totalSpacLinks,
  };
}

// ---------------------------------------------------------------------------
// TX #7 — Official Statements, Press Releases, Newsletters & VOTE411 Q&As
// ---------------------------------------------------------------------------

interface RawWaveStatementRecord {
  key: string;
  status: string;
  sourceFamily: string;
  origin: string;
  lrlMemberId: number | null;
  fullName: string | null;
  chamber: string | null;
  district: number | null;
  title: string;
  publishedOn: string | null;
  sourceUrl: string;
  sourceSha256: string;
  format: string;
  fetchedAtUtc: string;
  alreadyInOriginalReceipts: boolean;
  wordCount: number;
  text: string;
}

interface RawWaveQuestionnaireRecord {
  key: string;
  organization: string;
  cycle: string;
  chamber: string;
  district: number;
  candidateName: string;
  lrlMemberId: number | null;
  candidateStatus: string;
  qaCount: number;
  responses: Array<{ question: string; answer: string }>;
  sourceUrl: string;
  sourceSha256: string;
  publishedOn: string | null;
  fetchedAtUtc: string;
}

interface RawStatementsWaveFile {
  schemaVersion: string;
  collectedAtUtc: string;
  records: RawWaveStatementRecord[];
  questionnaires: RawWaveQuestionnaireRecord[];
}

export interface TexasWaveStatementItem {
  key: string;
  sourceFamily: string;
  lrlMemberId: number;
  title: string;
  publishedOn: string | null;
  usableAfter: string;
  dateIsProvenPublication: boolean;
  sourceUrl: string;
  sourceSha256: string;
  wordCount: number;
  excerpt: string;
}

export interface TexasWaveQuestionnaireItem {
  key: string;
  organization: string;
  cycle: string;
  lrlMemberId: number;
  candidateName: string;
  qaCount: number;
  responses: Array<{ question: string; answer: string }>;
  publishedOn: string | null;
  usableAfter: string;
  dateIsProvenPublication: boolean;
  sourceUrl: string;
  sourceSha256: string;
}

interface StatementsWaveIndex {
  statementsByLrl: Map<number, TexasWaveStatementItem[]>;
  questionnairesByLrl: Map<number, TexasWaveQuestionnaireItem[]>;
  netNewStatementsCount: number;
  recoveredPublicationRepeats: number;
  matchedQuestionnairesCount: number;
}

let cachedStatementsWaveIndex: StatementsWaveIndex | null = null;

function cleanWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function getStatementsWaveIndex(): StatementsWaveIndex {
  if (cachedStatementsWaveIndex) return cachedStatementsWaveIndex;
  const doc = readTexasGzJson<RawStatementsWaveFile>('statements-press-and-questionnaires-2021-2026-20261230.json.gz');
  const statementsByLrl = new Map<number, TexasWaveStatementItem[]>();
  const questionnairesByLrl = new Map<number, TexasWaveQuestionnaireItem[]>();
  let netNewStatementsCount = 0;
  let recoveredPublicationRepeats = 0;
  // PostgreSQL already holds these as evidence items (scripts/recover-texas-publications.ts).
  const recovered = new Set((JSON.parse(fs.readFileSync(path.join(TEXAS_DATA_DIR, 'verified-publications-20261229.json'), 'utf8')) as
    Array<{ lrlId: number; url: string }>).map((p) => `${p.lrlId}:${p.url}`));
  let matchedQuestionnairesCount = 0;

  for (const r of doc.records) {
    if (r.status !== 'ok' || !r.lrlMemberId) continue;
    // Skip items already represented verbatim in original-receipts-20261227.json to prevent double-counting.
    if (r.alreadyInOriginalReceipts) continue;
    if (recovered.has(`${r.lrlMemberId}:${r.sourceUrl}`)) {
      recoveredPublicationRepeats += 1;
      continue;
    }
    const provenUsable = r.publishedOn ? toStrictIsoDateFloor(r.publishedOn) : null;
    const usableAfter = provenUsable ?? r.fetchedAtUtc;
    const cleanTitle = cleanWhitespace(r.title).slice(0, 180) || `${r.sourceFamily.replaceAll('_', ' ')}`;
    const cleanSnippet = cleanWhitespace(r.text).slice(0, 260);
    netNewStatementsCount += 1;
    const list = statementsByLrl.get(r.lrlMemberId) ?? [];
    list.push({
      key: r.key,
      sourceFamily: r.sourceFamily,
      lrlMemberId: r.lrlMemberId,
      title: cleanTitle,
      publishedOn: r.publishedOn ?? null,
      usableAfter,
      dateIsProvenPublication: provenUsable !== null,
      sourceUrl: r.sourceUrl,
      sourceSha256: r.sourceSha256,
      wordCount: r.wordCount ?? 0,
      excerpt: cleanSnippet,
    });
    statementsByLrl.set(r.lrlMemberId, list);
  }

  for (const q of doc.questionnaires) {
    if (!q.lrlMemberId || q.candidateStatus !== 'matched_lrl_member') continue;
    const provenUsable = q.publishedOn ? toStrictIsoDateFloor(q.publishedOn) : null;
    const usableAfter = provenUsable ?? q.fetchedAtUtc;
    matchedQuestionnairesCount += 1;
    const list = questionnairesByLrl.get(q.lrlMemberId) ?? [];
    list.push({
      key: q.key,
      organization: q.organization,
      cycle: q.cycle,
      lrlMemberId: q.lrlMemberId,
      candidateName: q.candidateName,
      qaCount: q.qaCount,
      responses: q.responses,
      publishedOn: q.publishedOn ?? null,
      usableAfter,
      dateIsProvenPublication: provenUsable !== null,
      sourceUrl: q.sourceUrl,
      sourceSha256: q.sourceSha256,
    });
    questionnairesByLrl.set(q.lrlMemberId, list);
  }

  cachedStatementsWaveIndex = {
    statementsByLrl,
    questionnairesByLrl,
    netNewStatementsCount,
    recoveredPublicationRepeats,
    matchedQuestionnairesCount,
  };
  return cachedStatementsWaveIndex;
}

export function getTexasWaveStatementsByLrl(
  lrlId: number,
  asOfMs: number | null,
): TexasWaveStatementItem[] {
  const rows = getStatementsWaveIndex().statementsByLrl.get(lrlId) ?? [];
  if (asOfMs === null) return rows;
  return rows.filter((r) => isAvailableBeforeCutoff(r.usableAfter, asOfMs));
}

export function getTexasWaveQuestionnairesByLrl(
  lrlId: number,
  asOfMs: number | null,
): TexasWaveQuestionnaireItem[] {
  const rows = getStatementsWaveIndex().questionnairesByLrl.get(lrlId) ?? [];
  if (asOfMs === null) return rows;
  return rows.filter((q) => isAvailableBeforeCutoff(q.usableAfter, asOfMs));
}

export function getTexasWaveStatementsStats(): {
  netNewStatementsCount: number;
  recoveredPublicationRepeats: number;
  matchedQuestionnairesCount: number;
} {
  const idx = getStatementsWaveIndex();
  return {
    netNewStatementsCount: idx.netNewStatementsCount,
    recoveredPublicationRepeats: idx.recoveredPublicationRepeats,
    matchedQuestionnairesCount: idx.matchedQuestionnairesCount,
  };
}

// Use the source keys, including former members, rather than the next elected roster.
export function texasWaveMemberIds(): number[] {
  const spending = getOutsideSpendingIndex();
  const statements = getStatementsWaveIndex();
  return [...new Set([
    ...getSenateCommitteeIndex().byLrl.keys(), ...getSenateFloorSupplementIndex().byLrl.keys(),
    ...spending.directByLrl.keys(), ...spending.noticesByLrl.keys(), ...spending.spacsByLrl.keys(),
    ...spending.purposesByLrl.keys(), ...statements.statementsByLrl.keys(), ...statements.questionnairesByLrl.keys(),
  ])].sort((a, b) => a - b);
}

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { reconciledHouseRolls } from './minnesota-house-reconciliation';

export interface MnWaveCommitteeRollBallotItem {
  keyPrefix: 'mn-house-cmte-recovery-2025-26' | 'mn-house-cmte-minutes-2021-24';
  rollKey: string;
  session: string;
  committeeName: string;
  meetingOn: string | null;
  postedOn: string | null;
  billIdentifiers: string[];
  amendment: string | null;
  motion: string;
  outcome: string | null;
  tallyVerified: boolean;
  printedAyes: number | null;
  printedNays: number | null;
  countedAyes: number;
  countedNays: number;
  sourceChannel: string;
  sourceUrl: string;
  sourceSha256: string;
  usableAfter: string;
  choice: 'yea' | 'nay' | 'other';
  printedChoice: string;
}

export interface MnWaveCommitteeBillRollItem {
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
  usableAfter: string;
}

export interface MnWaveCommitteeRoleItem {
  key: string;
  sessionSlug: string;
  legislature: number;
  roleKind: 'committee_role' | 'leadership_role';
  committeeName: string | null;
  roleLabel: string;
  party: string | null;
  exOfficio: boolean;
  lrlId: string;
  sourceUrl: string;
  sourceSha256: string;
  usableAfter: string;
}

export interface MnWaveScorecardItem {
  key: string;
  sourceId: string;
  organization: string;
  spectrum: string;
  recordType: string;
  cycle: string;
  legislature: number;
  chamber: string;
  district: string | null;
  lrlId: string;
  scorePercent: number | null;
  lifetimeScorePercent: number | null;
  grade: string | null;
  endorsed: boolean | null;
  returnedSurvey: boolean | null;
  sourceUrl: string;
  sourceSha256: string;
  publishedOn: string | null;
  usableAfter: string;
}

export interface MnWave20261230Index {
  committeeBallotsByLrl: Map<string, MnWaveCommitteeRollBallotItem[]>;
  committeeRollsByBill: Map<string, MnWaveCommitteeBillRollItem[]>;
  committeeRolesByLrl: Map<string, MnWaveCommitteeRoleItem[]>;
  scorecardsByLrl: Map<string, MnWaveScorecardItem[]>;
  stats: {
    recovery202526PdfRolls: number;
    recovery202526NonOverlappingHtmlRolls: number;
    recovery202526DeduplicatedHtmlRolls: number;
    minutes202124Rolls: number;
    minutes202124Ballots: number;
    minutes202124RepeatedMeetingRolls: number;
    committeeAssignmentsWired: number;
    leadershipRolesWired: number;
    scorecardEndorsementsWired: number;
  };
}

// A date-only source proves nothing about the hour. Hold it through the end of that
// day, as the main Minnesota reader does.
function toIsoDateFloor(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T23:59:59.999Z`;
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

function extractWaybackIso(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/web\.archive\.org\/web\/(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/i);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`;
}

function maxIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

function normalizeMnBill(raw: string): string {
  const m = raw.trim().toUpperCase().match(/^(HF|SF)\s*0*(\d+)$/);
  return m ? `${m[1]}${Number(m[2])}` : raw.trim().toUpperCase();
}

function binaryBallotSignature(
  committeeName: string,
  meetingOn: string | null,
  ballots: Array<{ lrlId: string; choice: string }>,
): string | null {
  if (!meetingOn) return null;
  const pairs = ballots
    .filter((b) => b.choice === 'yea' || b.choice === 'nay')
    .map((b) => `${b.lrlId}:${b.choice}`)
    .sort();
  if (pairs.length < 3) return null;
  return `${committeeName.trim().toLowerCase()}|${meetingOn}|${pairs.join(',')}`;
}

// Missing evidence must stop the reader. Skipping a file would look like a shorter record.
function requireData(file: string): void {
  if (!fs.existsSync(file)) throw new Error('Missing Minnesota Stage 1 data file ' + path.basename(file));
}

type SignedRoll = {
  committeeName: string; meetingOn?: string | null; billIdentifiers?: string[];
  ballots: Array<{ lrlId: string; choice: string }>;
};

// The PDF and the typed minutes sometimes differ by one unreadable or omitted ballot.
// Treat them as one roll only when committee, day and bill agree, every shared ballot
// agrees, and exactly one binary ballot is missing from one side.
function sameRollMissingOneBallot(a: SignedRoll, b: SignedRoll): boolean {
  if (!a.meetingOn || a.meetingOn !== b.meetingOn ||
      a.committeeName.trim().toLowerCase() !== b.committeeName.trim().toLowerCase()) return false;
  const bills = new Set((a.billIdentifiers ?? []).map(normalizeMnBill));
  if (!(b.billIdentifiers ?? []).some((bill) => bills.has(normalizeMnBill(bill)))) return false;
  const binary = (r: SignedRoll) => new Map(r.ballots
    .filter((x) => x.choice === 'yea' || x.choice === 'nay').map((x) => [x.lrlId, x.choice]));
  const left = binary(a);
  const right = binary(b);
  const [small, large] = left.size < right.size ? [left, right] : [right, left];
  return small.size >= 3 && large.size === small.size + 1 &&
    [...small].every(([id, choice]) => large.get(id) === choice);
}

function mapChoice(choice: string): 'yea' | 'nay' | 'other' {
  if (choice === 'yea') return 'yea';
  if (choice === 'nay') return 'nay';
  return 'other';
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

let cachedIndex: MnWave20261230Index | null = null;

// Rows the publisher misspelled. Each is confirmed by the member's official LRL record.
// MCCL printed "Christiansen, Shelly" for 39B. Michelle "Shelly" Christensen held that seat
// from 2021-01-04 to 2023-01-01: https://www.lrl.mn.gov/legdb/fulldetail?id=15509
const CONFIRMED_SCORECARD_IDS: Readonly<Record<string, string>> = {
  'mn-ext:mccl_2021_house:house:39B:19': '15509',
};

export function getMnStage1Wave20261230Index(): MnWave20261230Index {
  if (cachedIndex) return cachedIndex;

  const committeeBallotsByLrl = new Map<string, MnWaveCommitteeRollBallotItem[]>();
  const committeeRollsByBill = new Map<string, MnWaveCommitteeBillRollItem[]>();
  const committeeRolesByLrl = new Map<string, MnWaveCommitteeRoleItem[]>();
  const scorecardsByLrl = new Map<string, MnWaveScorecardItem[]>();

  const pushBallot = (lrlId: string, item: MnWaveCommitteeRollBallotItem) => {
    const arr = committeeBallotsByLrl.get(lrlId) ?? [];
    arr.push(item);
    committeeBallotsByLrl.set(lrlId, arr);
  };
  const pushBillRoll = (roll: MnWaveCommitteeBillRollItem) => {
    for (const rawBill of roll.billIdentifiers) {
      const nb = normalizeMnBill(rawBill);
      const arr = committeeRollsByBill.get(nb) ?? [];
      arr.push(roll);
      committeeRollsByBill.set(nb, arr);
    }
  };
  const pushRole = (lrlId: string, item: MnWaveCommitteeRoleItem) => {
    const arr = committeeRolesByLrl.get(lrlId) ?? [];
    arr.push(item);
    committeeRolesByLrl.set(lrlId, arr);
  };
  const pushScorecard = (lrlId: string, item: MnWaveScorecardItem) => {
    const arr = scorecardsByLrl.get(lrlId) ?? [];
    arr.push(item);
    scorecardsByLrl.set(lrlId, arr);
  };

  const dataDir = path.join(process.cwd(), 'data', 'evidence');

  // Seed deduplication multiset from existing 233 reconciled baseline PDF rolls
  // (Multiset preserves distinct party-line amendment rolls from the same meeting.)
  const unmatchedPdfRolls = new Map<string, SignedRoll[]>();
  const existingPdfRollKeys = new Set<string>();
  const addPdfRoll = (roll: SignedRoll) => {
    const sig = binaryBallotSignature(roll.committeeName, roll.meetingOn ?? null, roll.ballots);
    if (sig) unmatchedPdfRolls.set(sig, [...(unmatchedPdfRolls.get(sig) ?? []), roll]);
  };
  for (const r of reconciledHouseRolls) {
    existingPdfRollKeys.add(r.rollKey);
    addPdfRoll(r);
  }

  let recovery202526PdfRolls = 0;
  let recovery202526NonOverlappingHtmlRolls = 0;
  let recovery202526DeduplicatedHtmlRolls = 0;
  let minutes202124Rolls = 0;
  let minutes202124Ballots = 0;
  let minutes202124RepeatedMeetingRolls = 0;
  let committeeAssignmentsWired = 0;
  let leadershipRolesWired = 0;
  let scorecardEndorsementsWired = 0;

  // 1. MN #1 — 2025-2026 House committee deep recovery (22 PDF recoveries + non-overlapping 94th HTML minutes)
  const recoveryPath = path.join(dataDir, 'mn-house-committee-votes-2025-2026-recovery-20261230.json.gz');
  requireData(recoveryPath);
  {
    const payload = JSON.parse(zlib.gunzipSync(fs.readFileSync(recoveryPath)).toString('utf8')) as {
      collectedAtUtc: string;
      pdfEngineRecoveredRolls: Array<{
        rollKey: string;
        session: string;
        committeeName: string;
        meetingOn: string | null;
        postedOn: string | null;
        billIdentifiers: string[];
        amendment: string | null;
        motion: string;
        outcome: string | null;
        tallyVerified: boolean;
        printedTally?: { ayes: number | null; nays: number | null };
        countedTally: { ayes: number; nays: number };
        ballots: Array<{ lrlId: string; choice: string }>;
        sourceUrl: string;
        sourceSha256: string;
        pdfPage?: number;
        fetchedAtUtc?: string;
        quarantined?: boolean;
      }>;
      htmlMinutesVerifiedRolls: Array<{
        rollKey: string;
        session: string;
        committeeName: string;
        meetingOn: string | null;
        publishedOn: string | null;
        billIdentifiers: string[];
        amendment: string | null;
        motion: string;
        outcome: string | null;
        tallyVerified: boolean;
        printedTally?: { ayes: number | null; nays: number | null };
        countedTally: { ayes: number; nays: number };
        ballots: Array<{ lrlId: string; choice: string }>;
        sourceUrl: string;
        sourceSha256: string;
        fetchedAtUtc?: string;
        quarantined?: boolean;
      }>;
    };

    const defaultAvail = toIsoDateFloor(payload.collectedAtUtc) ?? '2026-12-30T19:45:00.000Z';

    for (const r of payload.pdfEngineRecoveredRolls ?? []) {
      if (r.quarantined || existingPdfRollKeys.has(r.rollKey)) continue;
      const avail = toIsoDateFloor(r.postedOn) ?? toIsoDateFloor(r.fetchedAtUtc) ?? defaultAvail;
      const urlWithPage = r.pdfPage ? `${r.sourceUrl}#page=${r.pdfPage}` : r.sourceUrl;
      addPdfRoll(r);
      existingPdfRollKeys.add(r.rollKey);
      recovery202526PdfRolls += 1;

      pushBillRoll({
        rollKey: r.rollKey,
        session: r.session,
        committeeName: r.committeeName,
        meetingOn: r.meetingOn,
        postedOn: r.postedOn,
        billIdentifiers: r.billIdentifiers ?? [],
        amendment: r.amendment ?? null,
        motion: r.motion,
        outcome: r.outcome ?? null,
        printedAyes: r.printedTally?.ayes ?? null,
        printedNays: r.printedTally?.nays ?? null,
        ballotCount: r.ballots.length,
        sourceUrl: urlWithPage,
        sourceSha256: r.sourceSha256,
        usableAfter: avail,
      });

      for (const b of r.ballots) {
        pushBallot(b.lrlId, {
          keyPrefix: 'mn-house-cmte-recovery-2025-26',
          rollKey: r.rollKey,
          session: r.session,
          committeeName: r.committeeName,
          meetingOn: r.meetingOn,
          postedOn: r.postedOn,
          billIdentifiers: r.billIdentifiers ?? [],
          amendment: r.amendment ?? null,
          motion: r.motion,
          outcome: r.outcome ?? null,
          tallyVerified: Boolean(r.tallyVerified),
          printedAyes: r.printedTally?.ayes ?? null,
          printedNays: r.printedTally?.nays ?? null,
          countedAyes: r.countedTally.ayes,
          countedNays: r.countedTally.nays,
          sourceChannel: 'archive_pdf_engine_recovery',
          sourceUrl: urlWithPage,
          sourceSha256: r.sourceSha256,
          usableAfter: avail,
          choice: mapChoice(b.choice),
          printedChoice: b.choice,
        });
      }
    }

    // Exact matches first, so a near match can only claim a PDF roll nothing else explains.
    const unexplainedHtmlRolls = (payload.htmlMinutesVerifiedRolls ?? []).filter((r) => {
      if (r.quarantined) return false;
      const matches = unmatchedPdfRolls.get(binaryBallotSignature(r.committeeName, r.meetingOn, r.ballots) ?? '');
      if (!matches?.length) return true;
      matches.shift();
      recovery202526DeduplicatedHtmlRolls += 1;
      return false;
    });
    const leftoverPdfRolls = [...unmatchedPdfRolls.values()].flat();
    for (const r of unexplainedHtmlRolls) {
      const near = leftoverPdfRolls.filter((pdf) => sameRollMissingOneBallot(pdf, r));
      if (near.length === 1 && unexplainedHtmlRolls.filter((other) => sameRollMissingOneBallot(near[0], other)).length === 1) {
        recovery202526DeduplicatedHtmlRolls += 1;
        continue;
      }
      // HTML minutes have publishedOn: null -> strictly use conservative observation timestamp
      const avail = toIsoDateFloor(r.publishedOn) ?? toIsoDateFloor(r.fetchedAtUtc) ?? defaultAvail;
      recovery202526NonOverlappingHtmlRolls += 1;

      pushBillRoll({
        rollKey: r.rollKey,
        session: r.session,
        committeeName: r.committeeName,
        meetingOn: r.meetingOn,
        postedOn: r.publishedOn,
        billIdentifiers: r.billIdentifiers ?? [],
        amendment: r.amendment ?? null,
        motion: r.motion,
        outcome: r.outcome ?? null,
        printedAyes: r.printedTally?.ayes ?? null,
        printedNays: r.printedTally?.nays ?? null,
        ballotCount: r.ballots.length,
        sourceUrl: r.sourceUrl,
        sourceSha256: r.sourceSha256,
        usableAfter: avail,
      });

      for (const b of r.ballots) {
        pushBallot(b.lrlId, {
          keyPrefix: 'mn-house-cmte-recovery-2025-26',
          rollKey: r.rollKey,
          session: r.session,
          committeeName: r.committeeName,
          meetingOn: r.meetingOn,
          postedOn: r.publishedOn,
          billIdentifiers: r.billIdentifiers ?? [],
          amendment: r.amendment ?? null,
          motion: r.motion,
          outcome: r.outcome ?? null,
          tallyVerified: Boolean(r.tallyVerified),
          printedAyes: r.printedTally?.ayes ?? null,
          printedNays: r.printedTally?.nays ?? null,
          countedAyes: r.countedTally.ayes,
          countedNays: r.countedTally.nays,
          sourceChannel: 'official_94th_html_minutes',
          sourceUrl: r.sourceUrl,
          sourceSha256: r.sourceSha256,
          usableAfter: avail,
          choice: mapChoice(b.choice),
          printedChoice: b.choice,
        });
      }
    }
  }

  // 2. MN #2 — 2021-2024 House committee roll calls (1,774 collected HTML minutes rolls; 5 repeat a meeting served under a second ID)
  const histPath = path.join(dataDir, 'mn-house-committee-votes-2021-2024-20261230.json.gz');
  requireData(histPath);
  {
    const payload = JSON.parse(zlib.gunzipSync(fs.readFileSync(histPath)).toString('utf8')) as {
      collectedAtUtc: string;
      verifiedRolls: Array<{
        rollKey: string;
        session: string;
        committeeName: string;
        meetingOn: string | null;
        publishedOn: string | null;
        billIdentifiers: string[];
        amendment: string | null;
        motion: string;
        outcome: string | null;
        tallyVerified: boolean;
        printedTally?: { ayes: number | null; nays: number | null };
        countedTally: { ayes: number; nays: number };
        ballots: Array<{ lrlId: string; choice: string }>;
        sourceUrl: string;
        sourceSha256: string;
        fetchedAtUtc?: string;
        quarantined?: boolean;
      }>;
    };
    const defaultAvail = toIsoDateFloor(payload.collectedAtUtc) ?? '2026-12-30T19:18:00.000Z';

    // The House site serves some minutes under two meeting IDs. Drop a roll only when another
    // meeting page already gave the same committee, day, motion and named ballots. Identical
    // rolls inside one meeting are separate votes and stay.
    const meetingByRoll = new Map<string, string>();
    for (const r of payload.verifiedRolls ?? []) {
      if (r.quarantined) continue;
      const roll = JSON.stringify([r.committeeName, r.meetingOn, r.motion, r.billIdentifiers,
        r.ballots.map((b) => `${b.lrlId}:${b.choice}`).sort()]);
      const meeting = meetingByRoll.get(roll) ?? r.sourceUrl;
      meetingByRoll.set(roll, meeting);
      if (meeting !== r.sourceUrl) {
        minutes202124RepeatedMeetingRolls += 1;
        continue;
      }
      // HTML minutes lack verified posting timestamp -> strictly conservative fetchedAtUtc
      const avail = toIsoDateFloor(r.publishedOn) ?? toIsoDateFloor(r.fetchedAtUtc) ?? defaultAvail;
      minutes202124Rolls += 1;

      pushBillRoll({
        rollKey: r.rollKey,
        session: r.session,
        committeeName: r.committeeName,
        meetingOn: r.meetingOn,
        postedOn: r.publishedOn,
        billIdentifiers: r.billIdentifiers ?? [],
        amendment: r.amendment ?? null,
        motion: r.motion,
        outcome: r.outcome ?? null,
        printedAyes: r.printedTally?.ayes ?? null,
        printedNays: r.printedTally?.nays ?? null,
        ballotCount: r.ballots.length,
        sourceUrl: r.sourceUrl,
        sourceSha256: r.sourceSha256,
        usableAfter: avail,
      });

      for (const b of r.ballots) {
        minutes202124Ballots += 1;
        pushBallot(b.lrlId, {
          keyPrefix: 'mn-house-cmte-minutes-2021-24',
          rollKey: r.rollKey,
          session: r.session,
          committeeName: r.committeeName,
          meetingOn: r.meetingOn,
          postedOn: r.publishedOn,
          billIdentifiers: r.billIdentifiers ?? [],
          amendment: r.amendment ?? null,
          motion: r.motion,
          outcome: r.outcome ?? null,
          tallyVerified: Boolean(r.tallyVerified),
          printedAyes: r.printedTally?.ayes ?? null,
          printedNays: r.printedTally?.nays ?? null,
          countedAyes: r.countedTally.ayes,
          countedNays: r.countedTally.nays,
          sourceChannel: 'official_92_93_html_minutes',
          sourceUrl: r.sourceUrl,
          sourceSha256: r.sourceSha256,
          usableAfter: avail,
          choice: mapChoice(b.choice),
          printedChoice: b.choice,
        });
      }
    }
  }

  // 3. MN #3 — Official House committee rosters, chairs & leadership (2021-2028)
  const rostersPath = path.join(dataDir, 'mn-house-committee-rosters-and-leadership-2021-2028-20261230.json');
  requireData(rostersPath);
  {
    const payload = JSON.parse(fs.readFileSync(rostersPath, 'utf8')) as {
      collectedAtUtc: string;
      sessions: Array<{
        legislature: number;
        sessionSlug: string;
        sources: {
          comrosterPdf?: { url: string; sha256: string; publishedOn?: string | null; fetchedAtUtc?: string | null };
          leadershipPage?: { url: string; sha256: string; publishedOn?: string | null; fetchedAtUtc?: string | null };
        };
        chamberLeadership?: Array<{
          role: string;
          lrlId: string | null;
          party?: string | null;
        }>;
        committees: Array<{
          committeeName: string;
          members: Array<{
            lrlId: string | null;
            party?: string | null;
            role?: string;
            roleLabel?: string;
            exOfficio?: boolean;
            vacant?: boolean;
          }>;
        }>;
      }>;
    };

    for (const sess of payload.sessions ?? []) {
      const pdfSrc = sess.sources?.comrosterPdf;
      if (pdfSrc) {
        const wbIso = extractWaybackIso(pdfSrc.url);
        const pubIso = toIsoDateFloor(pdfSrc.publishedOn);
        const fetchIso = toIsoDateFloor(pdfSrc.fetchedAtUtc) ?? toIsoDateFloor(payload.collectedAtUtc) ?? '2026-12-30T15:04:34.000Z';
        // Conservative two-clock rule: if Wayback-archived, use max(publishedOn, archiveCapture); else if publishedOn null, use fetchedAtUtc
        const pdfAvail = wbIso ? maxIso(pubIso, wbIso)! : (pubIso ?? fetchIso);

        for (const cmte of sess.committees ?? []) {
          const cSlug = slugify(cmte.committeeName);
          for (const m of cmte.members ?? []) {
            if (!m.lrlId || m.vacant) continue;
            committeeAssignmentsWired += 1;
            pushRole(m.lrlId, {
              key: `receipt:mn-house-cmte-roster:${sess.sessionSlug}:${cSlug}:${m.lrlId}`,
              sessionSlug: sess.sessionSlug,
              legislature: sess.legislature,
              roleKind: 'committee_role',
              committeeName: cmte.committeeName,
              roleLabel: m.roleLabel ?? m.role ?? 'Member',
              party: m.party ?? null,
              exOfficio: Boolean(m.exOfficio),
              lrlId: m.lrlId,
              sourceUrl: pdfSrc.url,
              sourceSha256: pdfSrc.sha256,
              usableAfter: pdfAvail,
            });
          }
        }
      }

      const leadSrc = sess.sources?.leadershipPage ?? pdfSrc;
      if (leadSrc && Array.isArray(sess.chamberLeadership)) {
        const wbIso = extractWaybackIso(leadSrc.url);
        const pubIso = toIsoDateFloor(leadSrc.publishedOn);
        const fetchIso = toIsoDateFloor(leadSrc.fetchedAtUtc) ?? toIsoDateFloor(payload.collectedAtUtc) ?? '2026-12-30T15:04:34.000Z';
        const leadAvail = wbIso ? maxIso(pubIso, wbIso)! : (pubIso ?? fetchIso);

        for (const ldr of sess.chamberLeadership) {
          if (!ldr.lrlId) continue;
          leadershipRolesWired += 1;
          pushRole(ldr.lrlId, {
            key: `receipt:mn-house-leadership:${sess.sessionSlug}:${slugify(ldr.role)}:${ldr.lrlId}`,
            sessionSlug: sess.sessionSlug,
            legislature: sess.legislature,
            roleKind: 'leadership_role',
            committeeName: null,
            roleLabel: ldr.role,
            party: ldr.party ?? null,
            exOfficio: false,
            lrlId: ldr.lrlId,
            sourceUrl: leadSrc.url,
            sourceSha256: leadSrc.sha256,
            usableAfter: leadAvail,
          });
        }
      }
    }
  }

  // 4. MN #4 — Cross-spectrum House & Senate scorecards and endorsements (6 publishers)
  const scorePath = path.join(dataDir, 'mn-cross-spectrum-scorecards-endorsements-2021-2026-20261230.json');
  requireData(scorePath);
  {
    const payload = JSON.parse(fs.readFileSync(scorePath, 'utf8')) as {
      collectedAtUtc: string;
      records: Array<{
        key: string;
        sourceId: string;
        organization: string;
        spectrum: string;
        recordType: string;
        cycle: string;
        legislature: number;
        chamber: string;
        district?: string | null;
        lrlId: string | null;
        scorePercent?: number | null;
        lifetimeScorePercent?: number | null;
        grade?: string | null;
        endorsed?: boolean | null;
        returnedSurvey?: boolean | null;
        sourceUrl: string;
        sourceSha256: string;
        publishedOn?: string | null;
        fetchedAtUtc?: string | null;
      }>;
    };
    const defaultAvail = toIsoDateFloor(payload.collectedAtUtc) ?? '2026-12-30T15:18:22.000Z';

    for (const rec of payload.records ?? []) {
      const lrlId = rec.lrlId ?? CONFIRMED_SCORECARD_IDS[rec.key];
      if (!lrlId) continue;
      const avail = toIsoDateFloor(rec.publishedOn) ?? toIsoDateFloor(rec.fetchedAtUtc) ?? defaultAvail;
      scorecardEndorsementsWired += 1;
      pushScorecard(lrlId, {
        key: rec.key,
        sourceId: rec.sourceId,
        organization: rec.organization,
        spectrum: rec.spectrum,
        recordType: rec.recordType,
        cycle: rec.cycle,
        legislature: rec.legislature,
        chamber: rec.chamber,
        district: rec.district ?? null,
        lrlId,
        scorePercent: rec.scorePercent ?? null,
        lifetimeScorePercent: rec.lifetimeScorePercent ?? null,
        grade: rec.grade ?? null,
        endorsed: rec.endorsed ?? null,
        returnedSurvey: rec.returnedSurvey ?? null,
        sourceUrl: rec.sourceUrl,
        sourceSha256: rec.sourceSha256,
        publishedOn: rec.publishedOn ?? null,
        usableAfter: avail,
      });
    }
  }

  cachedIndex = {
    committeeBallotsByLrl,
    committeeRollsByBill,
    committeeRolesByLrl,
    scorecardsByLrl,
    stats: {
      recovery202526PdfRolls,
      recovery202526NonOverlappingHtmlRolls,
      recovery202526DeduplicatedHtmlRolls,
      minutes202124Rolls,
      minutes202124Ballots,
      minutes202124RepeatedMeetingRolls,
      committeeAssignmentsWired,
      leadershipRolesWired,
      scorecardEndorsementsWired,
    },
  };
  return cachedIndex;
}

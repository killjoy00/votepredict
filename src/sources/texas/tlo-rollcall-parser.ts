import { createHash } from 'node:crypto';
import type { TexasRegularSessionCode } from './sessions';

export type TexasVoteChoice = 'yea' | 'nay' | 'other';
export type TexasVoteKind = 'passage' | 'amendment' | 'motion' | 'procedural' | 'other';

export interface ParsedTexasMemberVote {
  sourceMemberName: string;
  normalizedMemberName: string;
  choice: TexasVoteChoice;
  rawStatus: 'yea' | 'nay' | 'present_not_voting' | 'absent' | 'absent_excused' | 'paired';
  sourceOrdinal: number;
}

export interface ParsedTexasVoteEvent {
  externalKey: string;
  session: TexasRegularSessionCode;
  chamber: 'house' | 'senate';
  billIdentifier: string | null;
  measureKind: 'HB' | 'SB' | 'HJR' | 'SJR' | 'HCR' | 'SCR' | 'HR' | 'SR' | null;
  recordVoteNumber: number | null;
  journalPage: string | null;
  occurredOn: string;
  voteKind: TexasVoteKind;
  isPassage: boolean;
  isFinalPassage: boolean;
  isConstitutionalResolution: boolean;
  requiresTwoThirds: boolean;
  readingStage: '2nd_reading' | '3rd_reading' | 'amendment' | 'conference' | 'motion' | 'unknown';
  motionText: string;
  amendmentRef: string | null;
  yeaCount: number;
  nayCount: number;
  otherCount: number;
  passed: boolean | null;
  tallyMatchesParsedNames: boolean;
  members: ParsedTexasMemberVote[];
  sourceUrl: string;
  sourceSha256: string;
}

export interface ParsedTexasBillHistory {
  session: TexasRegularSessionCode;
  billIdentifier: string;
  chamber: 'house' | 'senate';
  caption: string;
  authors: string[];
  coauthors: string[];
  sponsors: string[];
  cosponsors: string[];
  lastAction: string | null;
  lastActionDate: string | null;
  actions: Array<{
    date: string;
    chamber: 'H' | 'S' | 'E' | 'G' | string;
    description: string;
    recordVoteNumber: number | null;
    journalPage: string | null;
  }>;
  sourceUrl: string;
  sourceSha256: string;
}

export interface TexasRosterEntry {
  membershipId: string;
  lrlId: number | null;
  fullName: string;
  normalizedFullName: string;
  lastName: string;
  district: string;
}

export interface TexasMemberResolution {
  membershipId: string | null;
  status: 'resolved' | 'ambiguous' | 'unresolved';
  candidates: string[];
}

export function normalizeTexasMemberName(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:rep|sen|representative|senator|mr|ms|mrs|dr)\.?\b/gi, ' ')
    .replace(/['’`]/g, '')
    .replace(/[^a-zA-Z0-9,\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeTexasBillIdentifier(raw: string | null | undefined): {
  identifier: string | null;
  measureKind: ParsedTexasVoteEvent['measureKind'];
} {
  if (!raw) return { identifier: null, measureKind: null };
  const compact = raw.replace(/\./g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const match = /\b(HB|SB|HJR|SJR|HCR|SCR|HR|SR)\s*(?:NO\s*)?0*([1-9][0-9]*)\b/.exec(compact);
  if (!match) return { identifier: null, measureKind: null };
  const kind = match[1] as NonNullable<ParsedTexasVoteEvent['measureKind']>;
  return { identifier: `${kind}${match[2]}`, measureKind: kind };
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function parseTexasDate(raw: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const mdy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw.trim());
  if (mdy) {
    return `${mdy[3]}-${mdy[1].padStart(2, '0')}-${mdy[2].padStart(2, '0')}`;
  }
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  throw new Error(`Unparseable Texas vote date: ${raw}`);
}

export function classifyTexasQuestion(
  motionText: string,
  measureKind: ParsedTexasVoteEvent['measureKind'],
): {
  voteKind: TexasVoteKind;
  isPassage: boolean;
  isFinalPassage: boolean;
  readingStage: ParsedTexasVoteEvent['readingStage'];
  amendmentRef: string | null;
  isConstitutionalResolution: boolean;
  requiresTwoThirds: boolean;
} {
  const lower = motionText.toLowerCase();
  const isConstitutionalResolution = measureKind === 'HJR' || measureKind === 'SJR';
  const amendMatch = /\bamendment\s+(?:no\.?\s*)?([a-z0-9\-]+)/i.exec(motionText);
  const amendmentRef = amendMatch ? amendMatch[1] : null;

  if (/\bamendment\b/i.test(lower) && !/\bas\s+amended\b.*\b(final\s+passage|third\s+reading|read\s+(?:a\s+)?third\s+time|passed)\b/i.test(lower)) {
    return {
      voteKind: 'amendment',
      isPassage: false,
      isFinalPassage: false,
      readingStage: 'amendment',
      amendmentRef,
      isConstitutionalResolution,
      requiresTwoThirds: false,
    };
  }

  if (/\bconference\s+committee\s+report\b/i.test(lower)) {
    return {
      voteKind: 'passage',
      isPassage: true,
      isFinalPassage: true,
      readingStage: 'conference',
      amendmentRef: null,
      isConstitutionalResolution,
      requiresTwoThirds: isConstitutionalResolution,
    };
  }

  if (/\b(table|postpone|reconsider|suspend|previous\s+question|adjourn|recess|quorum|point\s+of\s+order|blocker)\b/i.test(lower)) {
    return {
      voteKind: 'procedural',
      isPassage: false,
      isFinalPassage: false,
      readingStage: 'motion',
      amendmentRef,
      isConstitutionalResolution,
      requiresTwoThirds: /\b2\/3|two-thirds\b/i.test(lower),
    };
  }

  const isThirdOrFinal = /\b(third\s+reading|3rd\s+reading|read\s+(?:a\s+)?third\s+time|final\s+passage|finally\s+passed|adopted\s+by\s+the\s+following\s+vote)\b/i.test(lower);
  const isSecond = /\b(second\s+reading|2nd\s+reading|read\s+(?:a\s+)?second\s+time|passed\s+to\s+engrossment|passed\s+to\s+third\s+reading)\b/i.test(lower);

  if (isThirdOrFinal) {
    return {
      voteKind: 'passage',
      isPassage: true,
      isFinalPassage: true,
      readingStage: '3rd_reading',
      amendmentRef: null,
      isConstitutionalResolution,
      requiresTwoThirds: isConstitutionalResolution || /\bimmediate\s+effect\b/i.test(lower),
    };
  }

  if (isSecond) {
    return {
      voteKind: 'motion',
      isPassage: false,
      isFinalPassage: false,
      readingStage: '2nd_reading',
      amendmentRef: null,
      isConstitutionalResolution,
      requiresTwoThirds: false,
    };
  }

  return {
    voteKind: 'other',
    isPassage: false,
    isFinalPassage: false,
    readingStage: 'unknown',
    amendmentRef,
    isConstitutionalResolution,
    requiresTwoThirds: false,
  };
}

function splitNameList(block: string): string[] {
  const cleaned = block
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\.$/, '')
    .trim();
  if (!cleaned || /^none$/i.test(cleaned)) return [];
  return cleaned
    .split(/;\s*/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^none$/i.test(part));
}

function addMembersFromBlock(
  members: ParsedTexasMemberVote[],
  seen: Set<string>,
  block: string,
  choice: TexasVoteChoice,
  rawStatus: ParsedTexasMemberVote['rawStatus'],
): void {
  for (const rawName of splitNameList(block)) {
    const normalized = normalizeTexasMemberName(rawName);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    members.push({
      sourceMemberName: rawName,
      normalizedMemberName: normalized,
      choice,
      rawStatus,
      sourceOrdinal: members.length + 1,
    });
  }
}

/**
 * Parses official Texas House Journal Record Vote blocks, e.g.:
 *   HB 1942 was passed by (Record 1442): 101 Yeas, 42 Nays, 2 Present, not voting.
 *   Yeas — Ashby; Bell, C.; ...
 *   Nays — Cain; Harrison; ...
 *   Present, not voting — Mr. Speaker; ...
 *   Absent, Excused — ...
 */
export function parseTexasHouseJournalRecordVote(input: {
  session: TexasRegularSessionCode;
  occurredOn: string;
  journalPage?: string | null;
  sourceUrl: string;
  rawText: string;
}): ParsedTexasVoteEvent {
  const text = input.rawText.trim();
  const occurredOn = parseTexasDate(input.occurredOn);
  const rvMatch = /Record(?:\s+Vote)?\s*(?:No\.?|#)?\s*(\d+)/i.exec(text);
  const recordVoteNumber = rvMatch ? Number(rvMatch[1]) : null;

  const firstLine = text.split(/\r?\n/)[0] ?? text.slice(0, 240);
  const { identifier: billIdentifier, measureKind } = normalizeTexasBillIdentifier(firstLine);
  const tallyMatch = /(\d+)\s+Yeas?,\s*(\d+)\s+Nays?(?:,\s*(\d+)\s+Present,\s*not\s+voting)?/i.exec(text);
  if (!tallyMatch) {
    throw new Error(`Unable to parse Texas House tally from record vote text: ${firstLine}`);
  }
  const yeaCount = Number(tallyMatch[1]);
  const nayCount = Number(tallyMatch[2]);
  const pnvCount = tallyMatch[3] ? Number(tallyMatch[3]) : 0;

  const sectionPattern = /(Yeas|Nays|Present,\s*not\s+voting|Absent,\s*Excused|Absent|Paired)\s*[—–-]+\s*([\s\S]*?)(?=(?:\r?\n\s*(?:Yeas|Nays|Present,\s*not\s+voting|Absent,\s*Excused|Absent|Paired)\s*[—–-]+)|$)/gi;
  const members: ParsedTexasMemberVote[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = sectionPattern.exec(text)) !== null) {
    const label = match[1].toLowerCase().replace(/\s+/g, ' ');
    const body = match[2];
    if (label === 'yeas') addMembersFromBlock(members, seen, body, 'yea', 'yea');
    else if (label === 'nays') addMembersFromBlock(members, seen, body, 'nay', 'nay');
    else if (label.startsWith('present')) addMembersFromBlock(members, seen, body, 'other', 'present_not_voting');
    else if (label === 'absent, excused') addMembersFromBlock(members, seen, body, 'other', 'absent_excused');
    else if (label === 'absent') addMembersFromBlock(members, seen, body, 'other', 'absent');
    else if (label === 'paired') addMembersFromBlock(members, seen, body, 'other', 'paired');
  }

  const parsedYeas = members.filter((m) => m.choice === 'yea').length;
  const parsedNays = members.filter((m) => m.choice === 'nay').length;
  const parsedOthers = members.filter((m) => m.choice === 'other').length;
  const tallyMatchesParsedNames = parsedYeas === yeaCount && parsedNays === nayCount;

  const classification = classifyTexasQuestion(firstLine, measureKind);
  const passed = /\b(was\s+passed|was\s+adopted|prevailed)\b/i.test(firstLine)
    ? true
    : /\b(failed\s+to\s+pass|failed\s+of\s+adoption|was\s+not\s+adopted|failed)\b/i.test(firstLine)
      ? false
      : null;

  const sourceSha256 = sha256(text);
  const externalKey = recordVoteNumber !== null
    ? `tx-rv:${input.session.toLowerCase()}:house:${recordVoteNumber}`
    : `tx-rv:${input.session.toLowerCase()}:house:${occurredOn}:${sourceSha256.slice(0, 12)}`;

  return {
    externalKey,
    session: input.session,
    chamber: 'house',
    billIdentifier,
    measureKind,
    recordVoteNumber,
    journalPage: input.journalPage ?? null,
    occurredOn,
    ...classification,
    motionText: firstLine,
    yeaCount,
    nayCount,
    otherCount: Math.max(pnvCount, parsedOthers),
    passed,
    tallyMatchesParsedNames,
    members,
    sourceUrl: input.sourceUrl,
    sourceSha256,
  };
}

/**
 * Parses official Texas Senate Journal roll-call vote blocks, e.g.:
 *   The bill was read third time and was passed by the following vote: Yeas 21, Nays 10.
 *   Yeas: Bettencourt, Birdwell, ...
 *   Nays: Alvarado, Blanco, ...
 *   Absent-excused: ...
 */
export function parseTexasSenateJournalRollCall(input: {
  session: TexasRegularSessionCode;
  occurredOn: string;
  billIdentifierHint?: string | null;
  journalPage?: string | null;
  sourceUrl: string;
  rawText: string;
}): ParsedTexasVoteEvent {
  const text = input.rawText.trim();
  const occurredOn = parseTexasDate(input.occurredOn);
  const firstLine = text.split(/\r?\n/)[0] ?? text.slice(0, 240);
  const detected = normalizeTexasBillIdentifier(firstLine);
  const fallback = normalizeTexasBillIdentifier(input.billIdentifierHint);
  const billIdentifier = detected.identifier ?? fallback.identifier;
  const measureKind = detected.measureKind ?? fallback.measureKind;

  const tallyMatch = /Yeas\s+(\d+),\s*Nays\s+(\d+)/i.exec(text);
  if (!tallyMatch) {
    throw new Error(`Unable to parse Texas Senate tally from roll-call text: ${firstLine}`);
  }
  const yeaCount = Number(tallyMatch[1]);
  const nayCount = Number(tallyMatch[2]);

  const members: ParsedTexasMemberVote[] = [];
  const seen = new Set<string>();
  const sectionPattern = /(Yeas|Nays|Present-not\s+voting|Absent-excused|Absent)\s*[:—–-]\s*([\s\S]*?)(?=(?:\r?\n\s*(?:Yeas|Nays|Present-not\s+voting|Absent-excused|Absent)\s*[:—–-])|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = sectionPattern.exec(text)) !== null) {
    const label = match[1].toLowerCase();
    // Senate journals separate senator surnames with commas rather than semicolons
    const body = match[2].replace(/,\s*/g, '; ');
    if (label === 'yeas') addMembersFromBlock(members, seen, body, 'yea', 'yea');
    else if (label === 'nays') addMembersFromBlock(members, seen, body, 'nay', 'nay');
    else if (label.startsWith('present')) addMembersFromBlock(members, seen, body, 'other', 'present_not_voting');
    else if (label === 'absent-excused') addMembersFromBlock(members, seen, body, 'other', 'absent_excused');
    else if (label === 'absent') addMembersFromBlock(members, seen, body, 'other', 'absent');
  }

  const parsedYeas = members.filter((m) => m.choice === 'yea').length;
  const parsedNays = members.filter((m) => m.choice === 'nay').length;
  const parsedOthers = members.filter((m) => m.choice === 'other').length;
  const tallyMatchesParsedNames = parsedYeas === yeaCount && parsedNays === nayCount;

  const classification = classifyTexasQuestion(firstLine, measureKind);
  const passed = /\b(was\s+passed|was\s+adopted|was\s+finally\s+passed|prevailed)\b/i.test(firstLine)
    ? true
    : /\b(failed\s+to\s+pass|failed\s+of\s+adoption|failed)\b/i.test(firstLine)
      ? false
      : null;

  const sourceSha256 = sha256(text);
  const externalKey = `tx-rv:${input.session.toLowerCase()}:senate:${occurredOn}:${billIdentifier ?? 'unknown'}:${sourceSha256.slice(0, 12)}`;

  return {
    externalKey,
    session: input.session,
    chamber: 'senate',
    billIdentifier,
    measureKind,
    recordVoteNumber: null,
    journalPage: input.journalPage ?? null,
    occurredOn,
    ...classification,
    motionText: firstLine,
    yeaCount,
    nayCount,
    otherCount: parsedOthers,
    passed,
    tallyMatchesParsedNames,
    members,
    sourceUrl: input.sourceUrl,
    sourceSha256,
  };
}

/**
 * Parses official TLO FTP billhistory XML (`ftp.legis.state.tx.us/bills/<sess>/billhistory/`).
 */
export function parseTexasBillHistoryXml(input: {
  session: TexasRegularSessionCode;
  sourceUrl: string;
  xml: string;
}): ParsedTexasBillHistory {
  const xml = input.xml;
  const billAttr = /<billhistory[^>]*\bbill="([^"]+)"/i.exec(xml)?.[1];
  const { identifier } = normalizeTexasBillIdentifier(billAttr);
  if (!identifier) throw new Error('Missing or invalid bill attribute in TLO billhistory XML');
  const chamber: 'house' | 'senate' = identifier.startsWith('S') ? 'senate' : 'house';

  const tag = (name: string): string => {
    const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
    return m ? decodeXmlEntities(m[1]) : '';
  };
  const splitPipe = (value: string) =>
    value.split(/[|;]/).map((s) => s.trim()).filter(Boolean);

  const actions: ParsedTexasBillHistory['actions'] = [];
  const actionRe = /<action>([\s\S]*?)<\/action>/gi;
  let m: RegExpExecArray | null;
  while ((m = actionRe.exec(xml)) !== null) {
    const block = m[1];
    const field = (name: string) => {
      const fm = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block);
      return fm ? decodeXmlEntities(fm[1]) : '';
    };
    const dateRaw = field('date');
    const description = field('description');
    const rvMatch = /RV\s*#?\s*(\d+)/i.exec(description);
    const pageRaw = field('journalPage') || null;
    if (dateRaw && description) {
      actions.push({
        date: parseTexasDate(dateRaw),
        chamber: field('chamber') || (chamber === 'house' ? 'H' : 'S'),
        description,
        recordVoteNumber: rvMatch ? Number(rvMatch[1]) : null,
        journalPage: pageRaw,
      });
    }
  }

  const lastAction = tag('lastaction') || (actions.at(-1)?.description ?? null);
  const lastActionDate = actions.at(-1)?.date ?? null;

  return {
    session: input.session,
    billIdentifier: identifier,
    chamber,
    caption: tag('caption'),
    authors: splitPipe(tag('authors')),
    coauthors: splitPipe(tag('coauthors')),
    sponsors: splitPipe(tag('sponsors')),
    cosponsors: splitPipe(tag('cosponsors')),
    lastAction,
    lastActionDate,
    actions,
    sourceUrl: input.sourceUrl,
    sourceSha256: sha256(xml),
  };
}

/**
 * Conservatively matches a parsed Texas Journal surname/initial label (e.g.
 * "Bell, C.", "Money", "Alvarado") against a session-chamber roster.
 * Never guesses on ambiguous surnames — marks them `ambiguous` instead.
 */
export function resolveTexasMemberName(
  sourceMemberName: string,
  roster: readonly TexasRosterEntry[],
): TexasMemberResolution {
  const norm = normalizeTexasMemberName(sourceMemberName);
  if (!norm) return { membershipId: null, status: 'unresolved', candidates: [] };

  // 1. Exact full normalized name match
  const exactFull = roster.filter((r) => r.normalizedFullName === norm);
  if (exactFull.length === 1) {
    return { membershipId: exactFull[0].membershipId, status: 'resolved', candidates: [exactFull[0].fullName] };
  }

  // 2. "Last, Initial" or "Last, First" pattern (common in Texas House Journals: "Bell, C.", "Bell, K.")
  const commaParts = norm.split(',').map((s) => s.trim()).filter(Boolean);
  const targetLast = commaParts[0];
  const targetFirstHint = commaParts[1] ?? null;

  const byLast = roster.filter((r) => r.lastName === targetLast);
  if (byLast.length === 1 && !targetFirstHint) {
    return { membershipId: byLast[0].membershipId, status: 'resolved', candidates: [byLast[0].fullName] };
  }
  if (byLast.length > 0 && targetFirstHint) {
    const narrowed = byLast.filter((r) => {
      const firstToken = r.normalizedFullName.split(' ')[0] ?? '';
      return firstToken === targetFirstHint || firstToken.startsWith(targetFirstHint);
    });
    if (narrowed.length === 1) {
      return { membershipId: narrowed[0].membershipId, status: 'resolved', candidates: [narrowed[0].fullName] };
    }
    if (narrowed.length > 1) {
      return { membershipId: null, status: 'ambiguous', candidates: narrowed.map((r) => r.fullName) };
    }
  }
  if (byLast.length > 1) {
    return { membershipId: null, status: 'ambiguous', candidates: byLast.map((r) => r.fullName) };
  }

  return { membershipId: null, status: 'unresolved', candidates: [] };
}

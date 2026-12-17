import { createHash } from 'node:crypto';
import { normalizeMemberName } from './house-votes';
import type { MembershipCandidate } from './member-reconciliation';
import { parseSenateJournalPdfBytes, snapshotSenateJournalPdfIntegrity } from './senate-journals';

type Choice = 'yea' | 'nay';
type PageLine = { value: string; printedPage: number; pdfPage: number };
export type ExactSenatePassageExpectation = {
  session: string; sourceUrl: string; occurredOn: string; billIdentifier: string;
  question: string; result: string; questionPrintedPage: number; resultPrintedPage: number;
  yeaCount: number; nayCount: number; passed: boolean;
};
export type ExactSenatePassageBallot = {
  membershipId: string; legislatorId: string; sourceName: string; normalizedName: string;
  sourceOrdinal: number; choice: Choice; printedPage: number;
  proxyCastBy: null | { membershipId: string; legislatorId: string; sourceName: string; printedPage: number };
};
const sha = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const clean = (s: string) => s.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();
function argument(condition: unknown, why: string): asserts condition {
  if (!condition) throw Error('Senate journal proof held: ' + why);
};
function canonicalDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}
function validateLocator(e: ExactSenatePassageExpectation) {
  const valid = typeof e.sourceUrl === 'string'
    && /^https:\/\/www\.senate\.mn\/journals\/\d{4}-\d{4}\/\d{10,11}\.pdf$/.test(e.sourceUrl);
  argument(valid, 'noncanonical official Senate source URL');
  const day = e.occurredOn.replaceAll('-', '');
  const native = e.sourceUrl.match(/\/journals\/(\d{4})-(\d{4})\/(\d{8})(\d{2,3})\.pdf$/)!;
  argument(canonicalDay(e.occurredOn) && native[1] + '-' + native[2] === e.session
    && Number(native[2]) === Number(native[1]) + 1
    && native[3] === day && [native[1], native[2]].includes(e.occurredOn.slice(0, 4))
    && Number(native[4]) > 0, 'session/day is not bound to the official source path');
  argument(/^[HS]F[1-9]\d{0,4}$/.test(e.billIdentifier)
    && [e.questionPrintedPage, e.resultPrintedPage].every(n => Number.isInteger(n) && n > 0 && n <= 100000)
    && e.resultPrintedPage >= e.questionPrintedPage && e.resultPrintedPage - e.questionPrintedPage <= 2
    && [e.yeaCount, e.nayCount].every(n => Number.isInteger(n) && n >= 0)
    && e.yeaCount + e.nayCount >= 1 && e.yeaCount + e.nayCount <= 67
    && typeof e.passed === 'boolean', 'invalid passage expectations');
  return {
    dayNumber: Number(native[4]),
    printedDay: new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long',
      day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(e.occurredOn + 'T00:00:00Z')).toUpperCase(),
  };
}
const headerPattern = /^(?:\[?(\d{1,3})(?:ST|ND|RD|TH) DAY\s+JOURNAL OF THE SENATE\s+(\d{1,5})|(\d{1,5})\s+([A-Z]+, [A-Z]+ \d{1,2}, \d{4})\s+(\d{1,3})(?:ST|ND|RD|TH) DAY\])$/;
const questionPattern = /^The question was taken on the ((?:final )?passage|repassage) of ([HS])\.\s*F\.\s*No\.\s*([1-9]\d{0,4})(, as amended)?\.$/;
const conferenceQuestion = 'The question was taken on the repassage of the bill, as amended by the Conference Committee.';
const conferencePlacement = /^([HS])\.\s*F\.\s*No\.\s*([1-9]\d{0,4}) was read the third time, as amended by the Conference Committee, and placed on its repassage\.$/;
const conferenceOutcome = 'So the bill, as amended by the Conference Committee, was repassed and its title was agreed to.';
const rollPattern = /^The roll was called, and there were yeas (\d{1,2}) and nays (\d{1,2}), as follows:$/;
const yeaHeading = 'Those who voted in the affirmative were:';
const nayHeading = 'Those who voted in the negative were:';
const proxyPattern = /^Pursuant to Rule 40, Senator (.+?) cast the (affirmative|negative) vote on behalf of the following Senators: (.+)\.$/;
function exactOutcome(result: string, kind: 'passage' | 'repassage', amended: boolean): boolean | undefined {
  const subject = amended ? 'the bill, as amended,' : 'the bill';
  const verb = kind === 'repassage' ? 'repassed' : 'passed';
  const active = kind === 'repassage' ? 'repass' : 'pass';
  const affirmatives = new Set([
    `So ${subject} was ${verb} and its title was agreed to.`,
    `So ${subject} was ${verb}.`,
    `So ${subject} ${verb} and its title was agreed to.`,
  ]);
  const negatives = new Set([
    `So ${subject} failed to ${active}.`,
    `So, not having received a three-fifths vote, ${subject} failed to ${active}.`,
    `So, not having received a two-thirds vote, ${subject} failed to ${active}.`,
  ]);
  if (affirmatives.has(result)) return true;
  if (negatives.has(result)) return false;
  return undefined;
}

/** Offline replay of a COMPLETE PDFParse transcript, never free-form HTML or partial pages. The raw-PDF
 * wrapper below authenticates the original bytes. Unknown page/question/result forms fail closed. */
export function verifyExactSenateJournalPassageText(
  text: string, expectation: ExactSenatePassageExpectation, roster: readonly MembershipCandidate[],
) {
  const native = validateLocator(expectation);
  argument(typeof text === 'string' && text.length > 100 && text.length <= 12_000_000,
    'unsupported transcript byte scope');
  const lines: PageLine[] = [];
  let priorPage = 0;
  const seen = new Set<number>();
  const physicalToPrinted = new Map<number, number>();
  let verifiedDateHeader = false;
  // PDFParse provides physical page number trailers. Headers are sometimes extracted at the end.
  const parts = text.split(/^--\s*(\d+)\s+of\s+(\d+)\s*--\s*$/m);
  argument(parts.length > 3 && (parts.length - 1) % 3 === 0 && !parts.at(-1)?.trim(), 'physical page trailers missing');
  const totalPages = (parts.length - 1) / 3;
  for (let i = 0; i < parts.length - 1; i += 3) {
    const pdfPage = i / 3 + 1;
    argument(Number(parts[i + 1]) === pdfPage && Number(parts[i + 2]) === totalPages,
      'physical page sequence is incomplete');
    const raw = parts[i].split(/\r?\n/).map(clean).filter(Boolean);
    const headers = raw.map((line, index) => ({ match: headerPattern.exec(line), index })).filter(row => row.match);
    // Blank, image-only or separately typeset insert pages do not provide passage evidence.
    if (headers.length !== 1) continue;
    const { match, index } = headers[0];
    const h = match!;
    const printedPage = Number(h[2] ?? h[3]);
    argument(Number(h[1] ?? h[5]) === native.dayNumber
      && (!h[4] || h[4] === native.printedDay) && !seen.has(printedPage) && printedPage > priorPage,
      'printed journal day, date or page disagrees');
    seen.add(printedPage);
    physicalToPrinted.set(pdfPage, printedPage);
    verifiedDateHeader ||= h[4] === native.printedDay;
    priorPage = printedPage;
    for (const [j, value] of raw.entries()) if (j !== index) lines.push({ value, pdfPage, printedPage });
  }
  argument(verifiedDateHeader && seen.has(expectation.questionPrintedPage) && seen.has(expectation.resultPrintedPage),
    'reviewed printed page missing');
  const matches = lines.flatMap((line, i) => {
    const q = questionPattern.exec(line.value);
    if(q && q[2] + 'F' + Number(q[3]) === expectation.billIdentifier)
      return [{line,i,kind:q[1]==='repassage'?'repassage' as const:'passage' as const,amended:Boolean(q[4]),conference:false}];
    if(line.value!==conferenceQuestion) return [];
    const placement=conferencePlacement.exec(lines[i-1]?.value??'') ??
      conferencePlacement.exec((lines[i-2]?.value??'')+' '+(lines[i-1]?.value??''));
    if(placement && placement[1]+'F'+Number(placement[2])===expectation.billIdentifier &&
       lines[i-1]?.pdfPage===line.pdfPage)
      return [{line,i,kind:'repassage' as const,amended:true,conference:true}];
    return [];
  });
  argument(matches.length === 1, 'no unique explicit bill question; same-day passage/repassage needs separate review');
  const {line,i,kind,amended,conference}=matches[0];
  argument(line.value === clean(expectation.question) && line.printedPage === expectation.questionPrintedPage,
    'reviewed literal question or page differs');
  const tally = rollPattern.exec(lines[i + 1]?.value ?? '');
  argument(tally && Number(tally[1]) === expectation.yeaCount && Number(tally[2]) === expectation.nayCount,
    'immediate printed roll and totals differ');

  const active = roster.filter(r => r.startsOn && r.endsOn && canonicalDay(r.startsOn) && canonicalDay(r.endsOn)
    && r.startsOn <= expectation.occurredOn && expectation.occurredOn <= r.endsOn);
  argument(active.length > 0 && active.length <= 67
    && active.every(r => r.membershipId && r.legislatorId)
    && new Set(active.map(r => r.membershipId)).size === active.length
    && new Set(active.map(r => r.legislatorId)).size === active.length, 'active dated roster missing or ambiguous');
  const names = new Map<string, Map<string, MembershipCandidate>>();
  for (const p of active) for (const raw of [p.name, ...(p.aliases ?? [])]) {
    const name = normalizeMemberName(raw);
    if (!name) continue;
    if (!names.has(name)) names.set(name, new Map());
    names.get(name)!.set(p.membershipId, p);
  }
  const resolve = (sourceName: string) => {
    const exact = names.get(normalizeMemberName(sourceName));
    argument(exact?.size === 1, 'unknown or ambiguous exact journal member label');
    return exact.values().next().value!;
  };
  const membershipSeen = new Set<string>();
  const ballots: ExactSenatePassageBallot[] = [];
  const read = (choice: Choice, count: number, cursor: number) => {
    const used = new Map<string, ExactSenatePassageBallot>();
    for (let n = 0; n < count; n++) {
      const raw = lines[cursor++];
      argument(raw && raw.pdfPage >= line.pdfPage && raw.pdfPage <= line.pdfPage + 2,
        'named roll escaped the bounded printed passage window');
      const sourceName = raw.value;
      const membership = resolve(sourceName);
      argument(!membershipSeen.has(membership.membershipId), 'duplicate voter, including proxy double-count');
      membershipSeen.add(membership.membershipId);
      const ballot: ExactSenatePassageBallot = { membershipId: membership.membershipId,
        legislatorId: membership.legislatorId, sourceName, normalizedName: normalizeMemberName(sourceName),
        choice, sourceOrdinal: ballots.length, printedPage: raw.printedPage, proxyCastBy: null };
      ballots.push(ballot);
      used.set(membership.membershipId, ballot);
    }
    // Preserve explicit Rule 40 identities. The printed category controls the recorded choice.
    // Proxy statements cannot add members to a list or become extra votes.
    for (let blocks = 0; /^Pursuant to Rule 40,/.test(lines[cursor]?.value ?? ''); blocks++) {
      argument(blocks < 4, 'too many proxy blocks');
      const first = lines[cursor++];
      let statement = first.value;
      for (let n = 0; !statement.endsWith('.') && n < 5 && lines[cursor]; n++) statement += ' ' + lines[cursor++].value;
      const p = proxyPattern.exec(statement);
      argument(p && p[2] === (choice === 'yea' ? 'affirmative' : 'negative'), 'unproved or wrong-side Rule 40 statement');
      const actor = resolve(p[1]);
      argument(used.has(actor.membershipId), 'Rule 40 caster not in the exact printed side');
      const labels = p[3].split(/,\s*(?:and\s+)?|\s+and\s+/);
      argument(labels.length > 0 && labels.length <= count, 'Rule 40 recipients out of bounds');
      for (const label of labels) {
        const proxyFor = resolve(label);
        const voter = used.get(proxyFor.membershipId);
        argument(voter && !voter.proxyCastBy && voter.membershipId !== actor.membershipId,
          'Rule 40 recipient absent, duplicate or self-assigned');
        voter.proxyCastBy = { membershipId: actor.membershipId, legislatorId: actor.legislatorId,
          sourceName: p[1], printedPage: first.printedPage };
      }
    }
    return cursor;
  };
  argument(lines[i + 2]?.value === yeaHeading, 'affirmative heading missing');
  let cursor = read('yea', expectation.yeaCount, i + 3);
  if (expectation.nayCount || lines[cursor]?.value === nayHeading) {
    argument(lines[cursor]?.value === nayHeading, 'negative heading missing');
    cursor = read('nay', expectation.nayCount, cursor + 1);
  }
  const outcome = lines[cursor];
  argument(outcome && outcome.printedPage === expectation.resultPrintedPage
    && outcome.pdfPage - line.pdfPage === outcome.printedPage - line.printedPage
    && outcome.value === clean(expectation.result)
    && (conference ? (outcome.value===conferenceOutcome ? true : undefined) : exactOutcome(outcome.value,kind,amended))===expectation.passed,
    'immediate exact same-window passage result absent or differs');
  for (let p = line.pdfPage; p <= outcome.pdfPage; p++) {
    argument(physicalToPrinted.get(p) === line.printedPage + p - line.pdfPage,
      'unverified page inside the passage source window');
  }
  argument(ballots.every(b => b.proxyCastBy === null ||
    ballots.some(a => a.membershipId === b.proxyCastBy!.membershipId && a.proxyCastBy === null)),
    'Rule 40 caster also represented by another member; requires independent review');
  return { billIdentifier: expectation.billIdentifier, occurredOn: expectation.occurredOn,
    question: line.value, questionPrintedPage: line.printedPage, questionPdfPage: line.pdfPage,
    result: outcome.value, resultPrintedPage: outcome.printedPage, resultPdfPage: outcome.pdfPage,
    kind, passed: expectation.passed, yeaCount: expectation.yeaCount, nayCount: expectation.nayCount, ballots,
    asVotedVersionStatus: 'not_established_by_journal_roll' as const, canonicalWriteAllowed: false as const };
}

/** Read-only adapter for retained raw PDF bytes. It proves a journal event and named roll,
 * never an as-voted bill text, database event identity, production admission or a forecast. */
export async function proveExactSenateJournalPassagePdf(
  bytes: Uint8Array, receipt: { sha256: string; byteLength: number },
  expectation: ExactSenatePassageExpectation, roster: readonly MembershipCandidate[],
) {
  validateLocator(expectation);
  argument(bytes.byteLength <= 45_000_000, 'original PDF exceeds bounded scope');
  const integrity = snapshotSenateJournalPdfIntegrity(bytes);
  argument(receipt.sha256 === integrity.pdfSha256 && receipt.byteLength === integrity.byteLength,
    'original PDF fingerprint or byte length differs');
  const original = await parseSenateJournalPdfBytes(new Uint8Array(bytes), expectation.sourceUrl);
  argument(original.pdfSha256 === receipt.sha256 && original.byteLength === receipt.byteLength,
    'PDF parser source receipt differs');
  const proof = verifyExactSenateJournalPassageText(original.text, expectation, roster);
  return { ...proof, url: expectation.sourceUrl, sourcePdfSha256: original.pdfSha256,
    sourcePdfByteLength: original.byteLength, extractedTextSha256: sha(original.text) };
}

/** Cross-check a separately reconciled intake/review against independent exact journal evidence.
 * A successful comparison is not an approved canonical admission. Input IDs must come from the
 * caller's own dated roster; historical public IDs must not be substituted for database IDs. */
export function compareReviewedSenateJournalPassage(
  proof: ReturnType<typeof verifyExactSenateJournalPassageText>,
  reviewed: { billIdentifier: string; occurredOn: string; question: string; result: string; passed: boolean;
    yeaCount: number; nayCount: number; otherCount: number; choices: Array<Pick<ExactSenatePassageBallot,
    'membershipId' | 'legislatorId' | 'sourceName' | 'normalizedName' | 'sourceOrdinal' | 'choice'>> },
) {
  argument(proof.billIdentifier === reviewed.billIdentifier && proof.occurredOn === reviewed.occurredOn
    && proof.question === clean(reviewed.question) && proof.result === clean(reviewed.result)
    && proof.yeaCount === reviewed.yeaCount && proof.nayCount === reviewed.nayCount
    && proof.passed === reviewed.passed && reviewed.otherCount === 0
    && proof.ballots.length === reviewed.choices.length, 'recorded event and reviewed candidate differ');
  const choices = [...reviewed.choices].sort((a,b) => a.sourceOrdinal - b.sourceOrdinal);
  argument(proof.ballots.every((a,i) => {
    const b = choices[i];
    return a.membershipId === b.membershipId && a.legislatorId === b.legislatorId
      && a.sourceOrdinal === b.sourceOrdinal && a.choice === b.choice
      && a.normalizedName === b.normalizedName && a.normalizedName === normalizeMemberName(b.sourceName);
  }), 'stable choice IDs, source names, ordering or sides disagree');
  return { journalRollMatchesReview: true as const, canonicalWriteAllowed: false as const };
}

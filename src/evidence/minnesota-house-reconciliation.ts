import pilot from '../../data/evidence/mn-house-committee-amendment-context-v1.json';
import archive from '../../data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json';
import index from '../../data/evidence/mn-house-committee-rollcalls-index.json';

type ArchiveRoll = (typeof archive.verifiedRolls)[number];
type Roll = Pick<ArchiveRoll,
  'rollKey' | 'session' | 'committeeName' | 'meetingOn' | 'postedOn' | 'billIdentifiers' |
  'amendment' | 'motion' | 'outcome' | 'sourceUrl' | 'sourceSha256' | 'pdfPage' |
  'tallyVerified' | 'ballotExtractionVerified' | 'quarantined'
> & {
  printedTally: { ayes: number | null; nays: number | null } | null;
  countedTally: { ayes: number; nays: number };
  ballots: Array<{ lrlId: string; choice: string }>;
};

// Provenance is per PDF page, never just bill, meeting, surname or motion.
// Keep the collector's key for overlapping records. The two extra reviewed
// sheets have minutes-confirmed ballots but no independently parsed totals row.
export const reconciledHouseRolls: Roll[] = (() => {
  const byPage = new Map<string, Roll>();
  for (const roll of archive.verifiedRolls) {
    const page = `${roll.sourceSha256}:${roll.pdfPage}`;
    if (byPage.has(page)) throw new Error(`Duplicate Minnesota roll page ${page}`);
    byPage.set(page, roll);
  }
  for (const question of pilot.questions) {
    const location = question.sourceLocators;
    const sheet = pilot.sources[location.originalRollSheet as keyof typeof pilot.sources];
    const pdfPage = location.originalRollSheetPdfPage;
    const page = `${sheet.sha256}:${pdfPage}`;
    const prior = byPage.get(page);
    const posting = index.items.find(item => item.sourceSha256 === sheet.sha256 && item.url === sheet.url);
    if (!posting || posting.meetingOn !== question.meetingOn || posting.sourceBytes !== sheet.bytes ||
        !('listedPostedOn' in sheet) || posting.postedOn !== sheet.listedPostedOn) {
      throw new Error(`Missing Minnesota archive posting for ${question.candidateKey}`);
    }
    const ballots = question.ballot.filter(b => b.choice === 'yea' || b.choice === 'nay');
    const ayes = ballots.filter(b => b.choice === 'yea').length;
    const nays = ballots.length - ayes;
    const priorBinary = prior ? prior.ballots.filter(b => b.choice === 'yea' || b.choice === 'nay') : null;
    if (new Set(ballots.map(b => b.lrlId)).size !== ballots.length ||
        ayes !== question.statedMinutesTally.yea || nays !== question.statedMinutesTally.nay ||
        (prior && (prior.quarantined || priorBinary!.length !== ballots.length ||
          !ballots.every(b => priorBinary!.some(v => v.lrlId === b.lrlId && v.choice === b.choice))))) {
      throw new Error(`Conflicting Minnesota amendment ballots for ${question.candidateKey}`);
    }
    byPage.set(page, {
      rollKey: prior?.rollKey ?? `mn-house-minutes:2025-2026:${sheet.sha256.slice(0, 12)}:p${pdfPage}`,
      session: posting.session, committeeName: question.committee, meetingOn: question.meetingOn,
      postedOn: posting.postedOn, billIdentifiers: [question.bill],
      amendment: prior?.amendment ?? question.amendment, motion: question.question,
      outcome: question.statedOutcome, sourceUrl: posting.url, sourceSha256: sheet.sha256, pdfPage,
      tallyVerified: prior?.tallyVerified ?? false, printedTally: prior?.printedTally ?? null,
      ballotExtractionVerified: true, quarantined: false, countedTally: { ayes, nays }, ballots,
    });
  }
  return [...byPage.values()];
})();

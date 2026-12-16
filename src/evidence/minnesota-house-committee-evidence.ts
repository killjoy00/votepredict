import corpus from '../../data/evidence/mn-house-committee-amendment-context-v1.json';

export interface MinnesotaHouseCommitteeEvidenceQuery {
  lrlId: string;
  bill: string;
  amendment: string;
  meetingOn: string;
}
type CorpusQuestion = (typeof corpus.questions)[number];
type SourceKind = 'meetingPage'|'officialMinutesPdf'|'namedRollSheet'|'exactAmendment'|'sessionRoster';
type SourceReceipt = {url:string; bytes:number; sha256:string; listedPostedOn?:string};
const receipts: Readonly<Record<string, SourceReceipt>> = corpus.sources;

function isValidDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const time = Date.parse(day);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===day;
}

function source(kind: SourceKind, key: string) {
  const receipt = receipts[key];
  if (!receipt) throw new Error('Missing Minnesota House committee source receipt');
  return {...receipt, kind};
}

function context(q: CorpusQuestion) {
  const {ballot: _ballot, sourceLocators: p, sourceSpecificNonbinary: _conflict, ...question} = q;
  return {...question, sources: [
    {...source('meetingPage', p.officialMinutesPage), heading: p.officialMinutesLocatorHeading},
    ...(p.officialMinutesOriginal ? [{...source('officialMinutesPdf', p.officialMinutesOriginal), pdfPages: p.officialMinutesPdfPages}] : []),
    {...source('namedRollSheet', p.originalRollSheet), pdfPages: [p.originalRollSheetPdfPage]},
    source('exactAmendment', p.exactAmendmentPdf),
    source('sessionRoster', 'house94Roster'),
  ]};
}

/**
 * Offline counterpart to the retained-corpus reader: the keys below are official
 * source identifiers, not canonical membership, bill or vote-event UUIDs.
 * A meeting date or listed posting date is not as-of public availability proof.
 */
export function readMinnesotaHouseCommitteeEvidence(input: MinnesotaHouseCommitteeEvidenceQuery) {
  const bill = /^HF([1-9]\d{0,4})$/.exec(input.bill);
  if (!/^[1-9]\d{0,5}$/.test(input.lrlId) || !bill || !/^H[1-9]\d{0,4}A[1-9]\d{0,3}$/.test(input.amendment) || !isValidDay(input.meetingOn))
    throw new Error('Exact LRL ID, House bill, amendment and meeting day are required');
  const base = {
    version: 'mn-house-committee-amendment-context-v1',
    scope: 'bounded_public_source_pilot',
    session: '2026R',
    allowedUse: 'context',
    servingAllowed: false,
    historicalFeatureEligible: false,
    availableAt: null,
    missingMeans: 'unknown',
    query: {...input},
  } as const;
  const matches = corpus.questions.filter(q=>q.bill===input.bill && q.amendment===input.amendment && q.meetingOn===input.meetingOn);
  if (matches.length>1) throw new Error('Ambiguous Minnesota House committee question in pilot corpus');
  const q = matches[0];
  if (!q) return {...base, status:'question_not_retained', observation:null, question:null} as const;
  const question = context(q);
  const ballot = q.ballot.filter(b=>b.lrlId===input.lrlId);
  if (ballot.length>1) throw new Error('Duplicate Minnesota House committee ballot identity in pilot corpus');
  const b = ballot[0];
  if (!b) return {...base, status:'member_not_observed', observation:null, question} as const;
  const member = corpus.memberTable.find(m=>m.lrlId===input.lrlId);
  if (!member) throw new Error('Missing Minnesota House session roster identity');
  const person = {...member, minutesPrintedName:b.minutesPrintedName};
  if (b.choice==='yea' || b.choice==='nay')
    return {...base, status:'recorded', observation:{...person, choice:b.choice}, question} as const;
  if (b.choice!=='unresolved_nonbinary' || q.sourceSpecificNonbinary?.lrlId!==input.lrlId)
    throw new Error('Unproved Minnesota House committee nonbinary conflict');
  return {...base, status:'source_conflict_held', observation:{...person, choice:null, sourceReports:{...q.sourceSpecificNonbinary}}, question} as const;
}

/** Read-only research index and offline replay for the checked-in official Senate receipt.
 * Not an application loader, write adapter, or model feature. */
import { createHash } from 'node:crypto';

type Locator = { printedPage: number; pdfPage: number };
type Amendment = 'adopted' | 'rejected';
type Source = { url: string; bytes: number; sha256: string };
type Candidate = {
  date: string; billIdentifier: string; mover: string; amendmentId: string; event: string;
  motionText: string; motionLocation: Locator; questionText: string; questionLocation: Locator;
  rollLocation: { printedPages: number[]; pdfPages: number[] };
  resultText: string; resultLocation: Locator; yeas: number; nays: number;
  disposition: Amendment; matchingNamedChoices: number; namedChoiceSha256: string;
  laterDisposition?: { disposition: 'rejected_after_reconsideration'; yeas: number; nays: number; questionLocation: Locator };
};
type Receipt = {
  schemaVersion: 'mn-senate-official-bill-link-candidates-v1'; scope: string; observedDate: string; issue: 1498;
  choiceFingerprintMethod: string;
  legacyOriginalDefect: { linkedSourceDocumentHash: string; meaning: string; canonicalOriginalMatched: false };
  canonicalWriteAllowed: false; asVotedVersionCertified: false; forecastEligible: false;
  coverage: { literalAmendmentLabelsReviewed: number; billLinks: number; matchedNamedBinaryChoices: number;
    excludedNonBillResolutionQuestions: number; unassignedAmendmentQuestionsOutsideLiteralLabelBatch: number;
    excludedResolution: { date: string; measure: string; reason: string } };
  sources: Record<string, Source>; candidates: Candidate[];
};
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const EMPTY_SHA = hash('');
const SHA = /^[a-f0-9]{64}$/;
const BILL = /^(SF|HF)[1-9]\d{0,4}$/;
const AMEND = /^A-?[1-9]\d{0,4}$/;
const clean = (s: string) => s.replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const positive = (v: number, max: number) => Number.isSafeInteger(v) && v > 0 && v <= max;
const day = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v))
  && new Date(v).toISOString().slice(0, 10) === v;
function requireProof(value: unknown, reason: string): asserts value {
  if (!value) throw Error('Senate bill-link evidence held: ' + reason);
}
function checkKeys(row: object, expected: readonly string[]) {
  requireProof(row && Object.keys(row).every(k => expected.includes(k)), 'unrecognized receipt fields');
}
function native(source: Source, date: string) {
  const match = /^https:\/\/www\.mnsenate\.gov\/journals\/(\d{4})-(\d{4})\/(\d{8})(\d{2,3})\.pdf$/.exec(source.url);
  requireProof(match && Number(match[2]) === Number(match[1]) + 1 && [match[1], match[2]].includes(date.slice(0,4))
    && match[3] === date.replaceAll('-', '') && positive(Number(match[4]), 999), 'original URL does not bind this date/session');
  return { legislativeDay: Number(match[4]), dateLabel: new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z')).toUpperCase() };
}
function loc(p: Locator) {
  checkKeys(p, ['printedPage','pdfPage']);
  return positive(p.printedPage, 100000) && positive(p.pdfPage, 3000);
}
const hold = { status: 'source_repair_and_review_required', acceptedOriginalMatches: false,
  canonicalWriteAllowed: false, asVotedVersionCertified: false, forecastEligible: false } as const;
export type SenateOfficialBillLink = Candidate & {
  key: string; source: Source; provenance: {
    motion: string; question: string; tally: string; result: string; ballotSha256: string;
    legacyAcceptedSourceSha256: string; independentlyRetrievedOriginalSha256: string;
  }; hold: typeof hold;
};
export type SenateBillLinkQuery = { bill?: string; date?: string; amendment?: string; disposition?: Amendment };
function checkedCandidate(c: Candidate, source: Source) {
  checkKeys(c,['date','billIdentifier','mover','amendmentId','event','motionText','motionLocation',
    'questionText','questionLocation','rollLocation','resultText','resultLocation','yeas','nays','disposition',
    'matchingNamedChoices','namedChoiceSha256','laterDisposition']);
  requireProof(day(c.date) && BILL.test(c.billIdentifier) && AMEND.test(c.amendmentId)
    && /^[A-Za-z][A-Za-z .'-]{0,50}$/.test(c.mover)
    && typeof c.event === 'string' && c.event.length > 0 && c.event.length <= 280
    && loc(c.motionLocation) && loc(c.questionLocation) && loc(c.resultLocation), 'candidate identity or locators invalid');
  native(source, c.date);
  checkKeys(c.rollLocation,['printedPages','pdfPages']);
  const p = c.rollLocation;
  requireProof(Array.isArray(p.pdfPages) && p.pdfPages.length >= 1 && p.pdfPages.length <= 2
    && p.pdfPages.length === p.printedPages.length
    && p.pdfPages.every((n,i) => positive(n,3000) && positive(p.printedPages[i],100000))
    && c.motionLocation.pdfPage <= c.questionLocation.pdfPage
    && c.questionLocation.pdfPage - c.motionLocation.pdfPage <= 20
    && p.pdfPages[0] - c.questionLocation.pdfPage >= 0 && p.pdfPages[0] - c.questionLocation.pdfPage <= 1
    && p.pdfPages.at(-1) === c.resultLocation.pdfPage && p.printedPages.at(-1) === c.resultLocation.printedPage,
    'unproved physical roll window');
  const samePageWindow = [c.motionLocation,c.questionLocation,{pdfPage:p.pdfPages[0],printedPage:p.printedPages[0]},c.resultLocation];
  requireProof(samePageWindow.every(l => l.printedPage - l.pdfPage === c.motionLocation.printedPage - c.motionLocation.pdfPage),
    'printed/physical page disagreement');
  const billLiteral = c.billIdentifier[0] + '.F. No. ' + c.billIdentifier.slice(2);
  requireProof(c.motionText.length <= 500 && c.motionText.startsWith('Senator ' + c.mover + ' moved to amend ')
    && c.motionText.includes(billLiteral) && c.motionText.endsWith('(' + c.amendmentId + '):')
    && c.questionText.length <= 500 && c.questionText.startsWith('The question was taken on the adoption of ')
    && c.questionText.includes(c.mover + ' (' + c.amendmentId + ') amendment') && c.questionText.endsWith('amendment.'),
    'motion or question does not literally identify an eligible amendment');
  requireProof([c.yeas,c.nays].every(n => Number.isInteger(n) && n >= 0 && n <= 67)
    && positive(c.matchingNamedChoices,67) && c.yeas+c.nays === c.matchingNamedChoices
    && SHA.test(c.namedChoiceSha256) && c.namedChoiceSha256 !== EMPTY_SHA
    && ['adopted','rejected'].includes(c.disposition), 'recorded total, result or named fingerprint invalid');
  const prefix = c.disposition === 'adopted' ? 'The motion prevailed. So the ' : 'The motion did not prevail. So the ';
  const suffix = c.disposition === 'adopted' ? ' was adopted.' : ' was not adopted.';
  requireProof(['amendment','amendment to the amendment','first portion of the amendment','second portion of the amendment']
    .some(subject => c.resultText === prefix + subject + suffix), 'no explicit same-roll amendment result');
  if (c.laterDisposition) {
    const h = c.laterDisposition;
    checkKeys(h, ['disposition','yeas','nays','questionLocation']);
    requireProof(h.disposition === 'rejected_after_reconsideration' && c.disposition === 'adopted'
      && positive(h.yeas+h.nays,67) && [h.yeas,h.nays].every(n=>Number.isInteger(n)&&n>=0)
      && loc(h.questionLocation) && h.questionLocation.pdfPage > c.resultLocation.pdfPage
      && h.questionLocation.printedPage-h.questionLocation.pdfPage === c.motionLocation.printedPage-c.motionLocation.pdfPage,
      'invalid later distinct reconsidered event');
  }
}

/** Return reviewed SOURCE candidates only, with sortable semantic keys, explicit holds, and physical source URLs.
 * Never use an equal ballot fingerprint by itself to dedupe two events. */
export function indexSenateOfficialBillLinkReceipt(value: unknown) {
  const x = value as Receipt;
  checkKeys(x, ['schemaVersion','scope','observedDate','issue','choiceFingerprintMethod','legacyOriginalDefect',
    'canonicalWriteAllowed','asVotedVersionCertified','forecastEligible','coverage','sources','candidates']);
  requireProof(x.schemaVersion === 'mn-senate-official-bill-link-candidates-v1' && x.issue === 1498
    && day(x.observedDate) && x.canonicalWriteAllowed === false && x.asVotedVersionCertified === false
    && x.forecastEligible === false && x.legacyOriginalDefect.canonicalOriginalMatched === false
    && x.legacyOriginalDefect.linkedSourceDocumentHash === EMPTY_SHA,
    'canonical source fingerprint is unresolved; no write/version/model inference allowed');
  checkKeys(x.legacyOriginalDefect,['linkedSourceDocumentHash','meaning','canonicalOriginalMatched']);
  checkKeys(x.coverage,['literalAmendmentLabelsReviewed','billLinks','matchedNamedBinaryChoices',
    'excludedNonBillResolutionQuestions','unassignedAmendmentQuestionsOutsideLiteralLabelBatch','excludedResolution']);
  checkKeys(x.coverage.excludedResolution,['date','measure','reason']);
  requireProof(Array.isArray(x.candidates) && positive(x.candidates.length,50)
    && x.coverage.billLinks === x.candidates.length && x.coverage.excludedNonBillResolutionQuestions === 2
    && x.coverage.literalAmendmentLabelsReviewed === x.candidates.length+2
    && x.coverage.matchedNamedBinaryChoices === x.candidates.reduce((n,r)=>n+r.matchingNamedChoices,0)
    && x.coverage.excludedResolution.measure === 'Senate Resolution 69', 'receipt coverage does not conserve bill/choice populations');
  const usedSources = new Set<string>();
  const keys = new Set<string>();
  const rows: SenateOfficialBillLink[] = [];
  for (const c of x.candidates) {
    const source = x.sources[c.date];
    requireProof(source && SHA.test(source.sha256) && source.sha256 !== EMPTY_SHA
      && positive(source.bytes,45_000_000), 'verified independent official PDF receipt missing');
    checkKeys(source,['url','bytes','sha256']);
    checkedCandidate(c,source);
    usedSources.add(c.date);
    const key = ['mn-senate',c.date,c.billIdentifier,c.amendmentId,c.questionLocation.pdfPage,
      hash(c.questionText).slice(0,16)].join(':');
    requireProof(!keys.has(key), 'duplicate exact question event');
    keys.add(key);
    const link = (page: number) => source.url + '#page=' + page;
    rows.push({ ...c,key,source,provenance:{
      motion:link(c.motionLocation.pdfPage),question:link(c.questionLocation.pdfPage),
      tally:link(c.rollLocation.pdfPages[0]),result:link(c.resultLocation.pdfPage),
      ballotSha256:c.namedChoiceSha256,legacyAcceptedSourceSha256:EMPTY_SHA,
      independentlyRetrievedOriginalSha256:source.sha256,
    },hold:{...hold} });
  }
  requireProof(usedSources.size === Object.keys(x.sources).length, 'unused source outside the verified receipt scope');
  rows.sort((a,b)=>cmp(a.key,b.key));
  return { observedDate:x.observedDate,coverage:x.coverage,rows };
}
export function querySenateOfficialBillLinks(index: ReturnType<typeof indexSenateOfficialBillLinkReceipt>, filter: SenateBillLinkQuery = {}) {
  checkKeys(filter,['bill','date','amendment','disposition']);
  requireProof((!filter.bill||BILL.test(filter.bill)) && (!filter.date||day(filter.date))
    && (!filter.amendment||AMEND.test(filter.amendment))
    && (!filter.disposition||['adopted','rejected'].includes(filter.disposition)), 'unknown bill-link filter');
  return index.rows.filter(row =>
    (!filter.bill || row.billIdentifier === filter.bill) && (!filter.date || row.date === filter.date)
    && (!filter.amendment || row.amendmentId === filter.amendment)
    && (!filter.disposition || row.disposition === filter.disposition));
}

/** Bind verified original entity bytes before any layout extraction. */
export function verifySenateBillLinkSourceBytes(source: Source, bytes: Uint8Array) {
  requireProof(bytes.byteLength === source.bytes && bytes.byteLength <= 45_000_000
    && new TextDecoder('ascii').decode(bytes.subarray(0,5)) === '%PDF-'
    && hash(bytes) === source.sha256, 'exact original PDF bytes or SHA mismatch');
}
type Line = { raw: string; printedPage: number; pdfPage: number };
const header = /^(?:(\d{1,5}) JOURNAL OF THE SENATE \[(\d+)(?:ST|ND|RD|TH) DAY|(\d+)(?:ST|ND|RD|TH) DAY\] ([A-Z]+, [A-Z]+ \d{1,2}, \d{4}) (\d{1,5}))$/;
const yeaHeading = 'Those who voted in the affirmative were:';
const nayHeading = 'Those who voted in the negative were:';
function pages(layout: string,date:string,source: Source) {
  requireProof(typeof layout === 'string' && layout.length > 200 && layout.length < 50_000_000, 'unknown original PDF layout');
  const tag = native(source,date);
  const lines: Line[] = [];
  const printed = new Map<number,number>();
  let verifiedDate = false;
  for (const [i,page] of layout.replace(/[\u200b\ufeff]/g,'').split('\f').entries()) {
    const raw = page.split(/\r?\n/).filter(row=>row.trim());
    if (!raw.length) continue;
    const m = header.exec(clean(raw[0]));
    if (!m) continue;
    const pageNo = Number(m[1] ?? m[5]);
    requireProof(Number(m[2] ?? m[3]) === tag.legislativeDay && (!m[4] || m[4] === tag.dateLabel),
      'printed journal day or date differs');
    verifiedDate ||= m[4] === tag.dateLabel;
    requireProof(![...printed.values()].includes(pageNo),'duplicate printed page number');
    printed.set(i+1,pageNo);
    for (const rawText of raw.slice(1)) lines.push({raw:rawText.trim(),printedPage:pageNo,pdfPage:i+1});
  }
  requireProof(verifiedDate,'official sitting date header not found');
  return { lines,printed };
}
function exactSpan(lines: Line[], target: string, at: Locator) {
  const entries: { i:number; end:number }[] = [];
  for (let i=0;i<lines.length;i++) {
    const line = lines[i];
    if (line.printedPage!==at.printedPage || line.pdfPage!==at.pdfPage) continue;
    let actual = '';
    for (let j=i;j<Math.min(i+4,lines.length);j++) {
      actual=clean(actual+' '+lines[j].raw);
      if (actual===target) { entries.push({i,end:j+1});break; }
      if (!target.startsWith(actual+' ')) break;
    }
  }
  requireProof(entries.length===1,'literal motion, question or result absent or repeated on the reviewed page');
  return entries[0];
}
function tally(lines: Line[],start:number, at:Locator, yeas:number,nays:number) {
  const t=lines[start];
  requireProof(t && t.pdfPage===at.pdfPage && t.printedPage===at.printedPage
    && clean(t.raw)===`The roll was called, and there were yeas ${yeas} and nays ${nays}, as follows:`,
  'immediate roll/tally does not match reviewed question');
}
function choices(lines:Line[], i:number, n:number, heading:string, side:'yea'|'nay') {
  requireProof(clean(lines[i++]?.raw??'')===heading,'missing exact named-side heading');
  const rows: [string,'yea'|'nay'][]=[];
  while (rows.length<n) {
    const raw=lines[i++]?.raw??'';
    const tokens=raw.split(/\s{2,}/).map(v=>v.trim());
    requireProof(tokens.length>0 && tokens.length<=7 && tokens.every(t=>/^[\p{L}][\p{L} .’'-]{0,50}$/u.test(t))
      && !/^(Pursuant|Senators:|The motion|So the|Those who|The roll)/.test(raw),'unexpected text inside named side');
    for (const s of tokens) {
      const name=s.toLowerCase().replace(/[^a-z]/g,'');
      requireProof(name.length>0,'unsupported printed name normalization');
      rows.push([name,side]);
    }
  }
  requireProof(rows.length===n,'extra printed named choice');
  // Explicit proxy paragraphs are not individual ballots. The exact named list is the fingerprint input.
  for (let block=0; (lines[i]?.raw??'').startsWith('Pursuant to Rule 40,'); block++) {
    requireProof(block<4,'too many proxy statement continuations');
    let text=lines[i++].raw;
    for (let n=0;!text.endsWith('.')&&n<6&&lines[i];n++) text+=' '+lines[i++].raw;
    requireProof(/^Pursuant to Rule 40, Senator .+ cast the (affirmative|negative) vote on behalf of the following Senators?:\s*.+\.$/.test(clean(text))
      && text.includes(side==='yea'?'affirmative':'negative'),'unrecognized Rule 40 note or wrong printed side');
  }
  return {rows,i};
}

/** Verify literal printed bill motion, vote question, full list, and result. Input is the layout
 * extracted from previously verified raw original bytes. This does not repair the legacy original. */
export function replaySenateOfficialBillLinksFromLayout(layout: string, candidates: readonly SenateOfficialBillLink[]) {
  requireProof(candidates.length>0 && candidates.length<=50,'bounded review candidates required');
  const source=candidates[0].source;
  const date=candidates[0].date;
  const out=pages(layout,date,source);
  const returned=[];
  for (const c of candidates) {
    requireProof(c.date===date && c.source.sha256===source.sha256 && c.source.url===source.url,
      'mixed original receipts in one replay');
    const {key,source:_,provenance,hold:declaredHold,...candidate}=c;
    checkedCandidate(candidate,source);
    requireProof(key && provenance.ballotSha256===candidate.namedChoiceSha256
      && declaredHold.canonicalWriteAllowed===false && declaredHold.acceptedOriginalMatches===false
      && declaredHold.asVotedVersionCertified===false && declaredHold.forecastEligible===false,
      'consumer row lost a source or hold');
    for (let i=c.motionLocation.pdfPage;i<=c.resultLocation.pdfPage;i++) {
      requireProof(out.printed.get(i)===c.motionLocation.printedPage+i-c.motionLocation.pdfPage,
        'missing or noncontiguous printed page between initiating motion and reviewed roll');
    }
    const motion=exactSpan(out.lines,c.motionText,c.motionLocation);
    const question=exactSpan(out.lines,c.questionText,c.questionLocation);
    requireProof(motion.end<=question.i,'initiating motion does not precede reviewed question');
    tally(out.lines,question.end,{pdfPage:c.rollLocation.pdfPages[0],printedPage:c.rollLocation.printedPages[0]},c.yeas,c.nays);
    const yea=choices(out.lines,question.end+1,c.yeas,yeaHeading,'yea');
    const nay=choices(out.lines,yea.i,c.nays,nayHeading,'nay');
    const result=out.lines[nay.i];
    requireProof(result && clean(result.raw)===c.resultText && result.pdfPage===c.resultLocation.pdfPage
      && result.printedPage===c.resultLocation.printedPage,'result not immediate after the exact named roll');
    const names=[...yea.rows,...nay.rows].sort((a,b)=>cmp(a[0],b[0]));
    requireProof(new Set(names.map(x=>x[0])).size===names.length
      && hash(JSON.stringify(names))===c.namedChoiceSha256,'full named ballot fingerprint differs or names duplicate');
    if (c.laterDisposition) {
      const later=exactSpan(out.lines,c.questionText,c.laterDisposition.questionLocation);
      requireProof(later.i>nay.i&&out.lines.slice(Math.max(0,later.i-70),later.i)
        .some(r=>clean(r.raw)==='The motion prevailed. So the vote was reconsidered.'),'later same-question reconsideration not independently observed');
      const next=out.lines[later.end];
      tally(out.lines,later.end,next,c.laterDisposition.yeas,c.laterDisposition.nays);
      const y2=choices(out.lines,later.end+1,c.laterDisposition.yeas,yeaHeading,'yea');
      const n2=choices(out.lines,y2.i,c.laterDisposition.nays,nayHeading,'nay');
      requireProof(clean(out.lines[n2.i]?.raw??'')==='The motion did not prevail. So the amendment was not adopted.',
        'later renewed vote did not record the held rejection');
    }
    returned.push({key:c.key,billIdentifier:c.billIdentifier,date:c.date,amendmentId:c.amendmentId,
      preservedNamedChoices:names.length,originalSha256:source.sha256,provenance:c.provenance,
      hold:{...hold},layoutMatchesReceipt:true as const});
  }
  return returned;
}

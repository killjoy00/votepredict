// #1696: conservative A1 row candidates from layout-preserving text.
// No IO, credentials, serving/admission, or changes to the approved locator.
import { createHash } from 'node:crypto';
import { ORGANIZATION_LEADS } from './2027-gambling-finance-schedule-review.js';
import { classifyFinanceScheduleHeading } from './2027-gambling-finance-schedule-classification.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const anchor = (s: string) => ORGANIZATION_LEADS.find(o => {
  const n = norm(s), name = norm(o.name);
  return n === name + ' ' + o.registration ||
    n === name + ' registration ' + o.registration ||
    n === name + ' registration number ' + o.registration;
});
const heading = (s: string) => classifyFinanceScheduleHeading(s)?.kind === 'contribution_received';
const otherHeading = (s: string) => { const hint=classifyFinanceScheduleHeading(s); return (hint!==null&&hint.kind!=='contribution_received') || (!heading(s)&&/^(?:schedule\s*[ab][- ]?\d*\b|disbursements?\b|expenditures?\b|independent expenditures?\b|(?:contribution )?refunds?\b|transfers?\b|contributions? made\b)/i.test(s.trim())); };
const dateToken = '(?:\\d{1,2}/\\d{1,2}/\\d{4}|\\d{4}-\\d{2}-\\d{2})';
const moneyToken = '\\$?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{2})?';
const rowPattern = new RegExp('^\\s*(' + dateToken + ')\\s+(' + moneyToken + ')\\s+(' + moneyToken + ')\\s+(' + moneyToken + ')\\s*$');
const hasDate = new RegExp('(?:^|\\s)' + dateToken + '(?:\\s|$)');
function isoDate(s: string): string | null {
  const parts = s.includes('/') ? s.split('/').map(Number) : s.split('-').map(Number);
  const [y,m,d] = s.includes('/') ? [parts[2],parts[0],parts[1]] : parts;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = new Date(Date.UTC(y,m-1,d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m-1 && t.getUTCDate() === d
    ? t.toISOString().slice(0,10) : null;
}
function cents(s: string): number | null {
  const [whole, fraction = '00'] = s.replace(/[$,]/g,'').split('.');
  const n = Number(whole)*100 + Number(fraction);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
type Locator = { page: number; organizationLine: number; headerLine: number; transactionLine: number; organizationLineSha256: string; headerLineSha256: string; transactionLineSha256: string; registration: string };
type Candidate = Locator & { disposition: 'text_candidate'; date: string; cashCents: number; inKindCents: number; totalCents: number; transactionType: 'contribution_received'; visualReviewRequired: true };
type Hold = Locator & { disposition: 'geometry_hold' | 'row_format_hold' | 'arithmetic_hold'; visualReviewRequired: true };
export function reviewFinanceContributionBlocks(text: string) {
  if (typeof text !== 'string' || !text.trim() || text.length > 2_000_000) throw Error('FINANCE_BLOCK_TEXT');
  const pages = text.split('\f');
  if (!pages.at(-1)?.trim()) pages.pop();
  if (!pages.length || pages.length > 200) throw Error('FINANCE_BLOCK_PAGES');
  const candidates: Candidate[] = [], holds: Hold[] = [];
  let anchors = 0, unparsedAnchors = 0, blankPages = 0, ambiguousPages = 0;
  for (let p=0; p<pages.length; p++) {
    const lines = pages[p].split(/\r?\n/);
    if (lines.length > 10000) throw Error('FINANCE_BLOCK_LINES');
    if (!pages[p].trim()) blankPages++;
    // Explicit page-level contribution heading; a mixed expense/contribution
    // page is not sufficiently attributable by this small helper.
    const contribution = lines.some(heading), mixed = contribution && lines.some(otherHeading);
    if (mixed) ambiguousPages++;
    for (let i=0; i<lines.length; i++) {
      const org = anchor(lines[i]);
      if (!org) continue;
      anchors++;
      if (!contribution || mixed || !lines.slice(0,i).some(heading)) { unparsedAnchors++; continue; }
      // Only a header immediately following the organization identity, with at
      // most one blank line. Never walk through unrelated names/addresses.
      let h = i+1;
      if (h < lines.length && !lines[h].trim()) h++;
      if (h >= lines.length) { unparsedAnchors++; continue; }
      const header = norm(lines[h]);
      const modern = header === 'date cash in kind total';
      const legacy = header === 'total cash date' || header === 'total cash in kind date' || header === 'date total cash in kind';
      if (!modern && !legacy) { unparsedAnchors++; continue; }
      let seen = false;
      for (let j=h+1; j<lines.length; j++) {
        const line = lines[j];
        // A blank, another name, subtotal or any non-date row ends the block.
        // Do not attribute the next block/page to this organization.
        if (!hasDate.test(line)) break;
        if (candidates.length + holds.length >= 2000) throw Error('FINANCE_BLOCK_HIT_LIMIT');
        const loc: Locator = { page:p+1, organizationLine:i+1, headerLine:h+1, transactionLine:j+1,
          organizationLineSha256:sha(lines[i]), headerLineSha256:sha(lines[h]), transactionLineSha256:sha(line), registration:org.registration };
        seen = true;
        if (legacy) { holds.push({...loc,disposition:'geometry_hold',visualReviewRequired:true}); continue; }
        const match = line.match(rowPattern);
        const date = match ? isoDate(match[1]) : null;
        if (!match || !date) { holds.push({...loc,disposition:'row_format_hold',visualReviewRequired:true}); break; }
        const cash = cents(match[2]), inKind = cents(match[3]), total = cents(match[4]);
        if (cash === null || inKind === null || total === null || total <= 0 || cash + inKind !== total) {
          holds.push({...loc,disposition:'arithmetic_hold',visualReviewRequired:true}); break;
        }
        candidates.push({...loc,disposition:'text_candidate',date,cashCents:cash,inKindCents:inKind,totalCents:total,transactionType:'contribution_received',visualReviewRequired:true});
      }
      if (!seen) unparsedAnchors++;
    }
  }
  return {pageCount:pages.length,blankPages,ambiguousPages,anchors,unparsedAnchors,candidates,holds,
    reviewRequired:true,visualCertifications:0,verifiedTransactions:0,completeCoverage:false,
    servingEligible:false,canonicalWriteAllowed:false,positionInferenceAllowed:false,modelWeight:0};
}

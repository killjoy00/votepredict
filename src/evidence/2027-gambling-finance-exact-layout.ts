// #1696: targeted exact historical locator replay; no IO, admissions or certifications.
// Do not infer an identity from arbitrary neighboring text. Only an exact named
// cell and exact registration cell on the immediately preceding identity row,
// under an explicit incoming schedule, can yield a review-only candidate.
import {createHash} from 'node:crypto';
import {ORGANIZATION_LEADS} from './2027-gambling-finance-schedule-review.js';
import {classifyFinanceScheduleHeading} from './2027-gambling-finance-schedule-classification.js';
import type {HistoricalPage} from './2027-gambling-finance-execution-plan.js';

type Target=HistoricalPage['targets'][number];
type Locator=Target['locators'][number];
type Source={originalSha256:string;page:number;reportVersionId:string};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const rowRe=/^\s*(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})\s+(\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)\s+(\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)\s+(\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)\s*$/;
function parseDate(s:string){
 const a=s.split(/[/-]/).map(Number),[y,m,d]=s.includes('/')?[a[2],a[0],a[1]]:a;
 const t=new Date(Date.UTC(y,m-1,d));
 return y>=1900&&y<=2100&&t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d?t.toISOString().slice(0,10):null;
}
function cents(s:string){const [a,b='00']=s.replace(/[$,]/g,'').split('.');const n=Number(a)*100+Number(b);return Number.isSafeInteger(n)&&n>=0?n:null;}
function cells(line:string){
 const out:Array<{text:string;start:number;end:number}>=[];
 // Fixed-width layout: two or more spaces delimit separate cells. Single
 // spaces within a printed name or the "In kind" header remain in that cell.
 for(const match of line.matchAll(/\S+(?: \S+)*/g)){
  const start=match.index!;out.push({text:match[0],start,end:start+match[0].length});
 }
 return out;
}
function explicitIdentity(line:string,registration:string){
 const org=ORGANIZATION_LEADS.find(o=>o.registration===registration);
 if(!org)return false;
 const parts=cells(line).map(c=>norm(c.text));
 const name=norm(org.name),reg=registration;
 const identities=parts.map((p,i)=>({p,i})).filter(({p})=>p===name||p===name+' '+reg||p===name+' registration '+reg||p===name+' registration number '+reg);
 if(identities.length!==1)return false;
 const {p,i}=identities[0];
 const exactReg=(s:string)=>s===reg||s==='registration '+reg||s==='registration number '+reg;
 const regCells=parts.map((p,i)=>({p,i})).filter(({p})=>exactReg(p));
 if(p===name?(regCells.length!==1||regCells[0].i!==i+1):regCells.length!==0)return false;
 // Other known organization names or registrations anywhere on the row
 // indicate ambiguous donor cells; require separate visual resolution.
 for(const other of ORGANIZATION_LEADS)if(other.registration!==reg&&parts.some(p=>(' '+p+' ').includes(' '+other.registration+' ')||(' '+p+' ').includes(' '+norm(other.name)+' ')))return false;
 return true;
}
function alignedRow(line:string,header:string){
 const a=cells(line),h=cells(header);
 if(a.length!==4||h.length!==4||h.map(c=>norm(c.text)).join('|')!=='date|cash|in kind|total')return false;
 // Each printed cell must overlap its own heading's horizontal span and
 // cannot overlap the adjacent headings. This is deliberately conservative:
 // ambiguous alignment stays held, even if the values happen to sum.
 return a.every((c,i)=>c.end>h[i].start&&c.start<h[i].end&&
  (i===0||c.start>=h[i-1].end)&&(i===3||c.end<=h[i+1].start));
}
type Disposition='geometry_hold'|'source_pin_hold'|'locator_hold'|'schedule_hold'|'identity_hold'|'column_hold'|'arithmetic_hold'|'text_geometry_candidate';
const result=(disposition:Disposition,proof?:{page:number;identityLine:number;headerLine:number;transactionLine:number;identityLineSha256:string;headerLineSha256:string;transactionLineSha256:string})=>({
 disposition,...(proof??{}),visualReviewRequired:true as const,visualCertifications:0,verifiedTransactions:0,completeCoverage:false,servingEligible:false,canonicalWriteAllowed:false,positionInferenceAllowed:false,modelWeight:0
});
function sourcePinMatches(source:Source,target:Target,locator:Locator){
 return target.locators.some(l=>l.reportVersionId===locator.reportVersionId&&l.page===locator.page&&l.originalSha256===locator.originalSha256&&l.transactionLine===locator.transactionLine&&l.transactionLineSha256===locator.transactionLineSha256&&l.sourceUrl===locator.sourceUrl&&l.amendment===locator.amendment)&&
    source.originalSha256===locator.originalSha256&&source.page===locator.page&&source.reportVersionId===locator.reportVersionId&&/^[a-f0-9]{64}$/.test(locator.originalSha256)&&/^[a-f0-9]{64}$/.test(locator.transactionLineSha256)&&Number.isInteger(source.page)&&source.page>=1&&source.page<=200;
}
function singlePageLines(text:string){
 if(!text.trim()||text.length>2_000_000||/\t/.test(text))return null;
 const pages=text.split('\f');if(!pages.at(-1)?.trim())pages.pop();
 if(pages.length!==1)return null;
 const lines=pages[0].split(/\r?\n/);
 return lines.length<=10000?lines:null;
}
export function reviewExactHistoricalFinanceLocator(fresh:string,source:Source,target:Target,locator:Locator){
 if(target.requiredReview!=='strict_retained_page_text_match_visual_pending')return result('geometry_hold');
 if(!sourcePinMatches(source,target,locator))return result('source_pin_hold');
 const lines=singlePageLines(fresh),j=locator.transactionLine-1;
 if(!lines||!Number.isInteger(j)||j<2||j>=lines.length||sha(lines[j])!==locator.transactionLineSha256||lines.filter(l=>sha(l)===locator.transactionLineSha256).length!==1)return result('locator_hold');
 return reviewFreshGeometry(lines,j,source,target);
}
// Cache-v1 strips horizontal spacing; preserve its original exact locator and
// require uniqueness in BOTH full pages before evaluating untouched fresh geometry.
// ASCII spaces alone may be folded; no punctuation/case/amount/date normalization.
const foldSpaces=(s:string)=>s.replace(/^ +| +$/g,'').replace(/ +/g,' ');
export function reviewBridgedHistoricalFinanceLocator(cache:string,fresh:string,source:Source,target:Target,locator:Locator){
 if(target.requiredReview!=='strict_retained_page_text_match_visual_pending')return result('geometry_hold');
 if(!sourcePinMatches(source,target,locator))return result('source_pin_hold');
 const cached=singlePageLines(cache),current=singlePageLines(fresh),j=locator.transactionLine-1;
 if(!cached||!current||!Number.isInteger(j)||j<2||j>=cached.length||sha(cached[j])!==locator.transactionLineSha256||!rowRe.test(cached[j]))return result('locator_hold');
 const key=foldSpaces(cached[j]);
 if(cached.filter(l=>foldSpaces(l)===key).length!==1)return result('locator_hold');
 const indices=current.flatMap((l,i)=>foldSpaces(l)===key?[i]:[]);
 if(indices.length!==1||indices[0]<2||!rowRe.test(current[indices[0]]))return result('locator_hold');
 const index=indices[0],review=reviewFreshGeometry(current,index,source,target);
 return {...review,locatorBridge:{method:'unique_ascii_space_only_v1',cachedLine:locator.transactionLine,cachedLineSha256:locator.transactionLineSha256,freshLine:index+1,freshLineSha256:sha(current[index]),foldedRowSha256:sha(key)}};
}
function reviewFreshGeometry(lines:string[],j:number,source:Source,target:Target){
 const schedule=lines.map((l,i)=>({i,kind:classifyFinanceScheduleHeading(l)?.kind}));
 if(schedule.filter(s=>s.kind==='contribution_received').length!==1||schedule.some(s=>s.kind&&s.kind!=='contribution_received')||lines.some(l=>/^(?:schedule\s*b|disbursements?\b|expenditures?\b|refunds?\b|transfers?\b|contributions?\s+made\b)/i.test(l.trim())))return result('schedule_hold');
 const heading=schedule.find(s=>s.kind==='contribution_received')!.i;
 let h=j-1;
 // Only consecutive date rows belonging to the same printed block; never
 // walk through blanks, a second header, a donor, or a subtotal.
 while(h>heading&&rowRe.test(lines[h]))h--;
 if(h<=heading||norm(lines[h])!=='date cash in kind total')return result('column_hold');
 let i=h-1;if(i>heading&&!lines[i].trim())i--;
 if(i<=heading||!explicitIdentity(lines[i],target.counterpartyRegistration))return result('identity_hold');
 for(let k=h+1;k<=j;k++)if(!alignedRow(lines[k],lines[h]))return result('column_hold');
 const m=rowRe.exec(lines[j]);
 if(!m)return result('column_hold');
 const d=parseDate(m[1]),cash=cents(m[2]),kind=cents(m[3]),total=cents(m[4]);
 if(!d||d!==target.date||cash===null||kind===null||total===null||total<=0||!Number.isSafeInteger(cash+kind)||cash+kind!==total||total!==target.amountCents)return result('arithmetic_hold');
 return result('text_geometry_candidate',{page:source.page,identityLine:i+1,headerLine:h+1,transactionLine:j+1,identityLineSha256:sha(lines[i]),headerLineSha256:sha(lines[h]),transactionLineSha256:sha(lines[j])});
}

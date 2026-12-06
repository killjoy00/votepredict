// #1696: retained-original, read-only finance locator. Never an admitted transaction.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

export const ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
export const REVIEW_TYPE='application/vnd.votepredict.2027-preseason-finance-report-review+json';
export const V2_TYPE='application/vnd.votepredict.2027-preseason-finance-summary-validation-v2+json';
const MAX_REPORT=2*1024*1024, SHARD_SIZE=20;
export const ORGANIZATION_LEADS=[
 {registration:'30315',name:'Fond du Lac Committee of Political Ed'},
 {registration:'30555',name:'Prairie Island Indian Community PAC'},
 {registration:'30563',name:'Bois Forte Political Education Fund'},
 {registration:'30750',name:'Campaign Fund of Canterbury Park'},
 {registration:'40550',name:'Shakopee Mdewakanton Sioux'},
 {registration:'40889',name:'Leech Lake PAC'},
] as const;
const digest=(body:Buffer|string)=>createHash('sha256').update(body).digest('hex');
const isSha=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export type FinanceTarget={lrlId:string;seat:string;cohort:'incoming'|'returning';registration:string;reviewSha256:string;validationSha256:string;originalSha256:string;bytes:number;reportUrl:string};
type Member={lrlId:string;seat:string;name:string;party:string};
type AuditMember=Member&{cohort:FinanceTarget['cohort'];financeContextReview:{exact2026PreGeneralSummary:Omit<FinanceTarget,'lrlId'|'seat'|'cohort'>;positionInferenceAllowed:boolean;modelWeight:number}};
export function buildGamblingFinanceScanPlan(rosterRaw:string,auditRaw:string){
 const roster=JSON.parse(rosterRaw) as {session:string;members:Member[]};
 const audit=JSON.parse(auditRaw) as {rosterSha256:string;tracker:number;members:AuditMember[]};
 if(digest(rosterRaw)!==ROSTER_SHA||roster.session!=='2027-2028'||audit.rosterSha256!==ROSTER_SHA||audit.tracker!==1696||
 roster.members.length!==201||audit.members.length!==201||new Set(roster.members.map(m=>m.lrlId)).size!==201||new Set(audit.members.map(m=>m.lrlId)).size!==201)throw Error('FINANCE_SCAN_ROSTER');
 const targets:FinanceTarget[]=roster.members.map(r=>{
  const m=audit.members.find(x=>x.lrlId===r.lrlId);
  if(!m||m.name!==r.name||m.seat!==r.seat||m.party!==r.party||!['incoming','returning'].includes(m.cohort)||m.financeContextReview.positionInferenceAllowed!==false||m.financeContextReview.modelWeight!==0)throw Error('FINANCE_SCAN_IDENTITY');
  const f=m.financeContextReview.exact2026PreGeneralSummary;
  if(!f||!isSha(f.reviewSha256)||!isSha(f.validationSha256)||!isSha(f.originalSha256)||!Number.isInteger(f.bytes)||f.bytes<300||f.bytes>MAX_REPORT||!/^\d{4,8}$/.test(f.registration))throw Error('FINANCE_SCAN_PIN');
  const u=new URL(f.reportUrl);
  if(u.origin!=='https://cfb.mn.gov'||u.pathname!=='/rptViewer/Main.php'||u.hash||u.username||u.password||
  [...u.searchParams.keys()].length!==8||new Set(u.searchParams.keys()).size!==8||u.searchParams.get('do')!=='viewPDF'||u.searchParams.get('downloadpdf')!=='false'||u.searchParams.get('year')!=='26'||u.searchParams.get('type')!=='pcc'||!['E','H','K'].includes(u.searchParams.get('period')??'')||u.searchParams.get('se')!=='0'||u.searchParams.get('regnum')!==f.registration||!/^\d+$/.test(u.searchParams.get('amend')??''))throw Error('FINANCE_SCAN_REFERENCE');
  return {lrlId:m.lrlId,seat:m.seat,cohort:m.cohort,registration:f.registration,reviewSha256:f.reviewSha256,validationSha256:f.validationSha256,originalSha256:f.originalSha256,bytes:f.bytes,reportUrl:f.reportUrl};
 });
 if(targets.filter(t=>t.cohort==='incoming').length!==51||new Set(targets.map(t=>t.registration)).size!==201||new Set(targets.flatMap(t=>[t.reviewSha256,t.validationSha256,t.originalSha256])).size!==603)throw Error('FINANCE_SCAN_DUPLICATE');
 return Array.from({length:Math.ceil(targets.length/SHARD_SIZE)},(_,i)=>targets.slice(i*SHARD_SIZE,(i+1)*SHARD_SIZE));
}
export type BlobRow={sha256:string;media_type:string;body:Buffer};
function verifiedBlob(rows:BlobRow[],sha:string,type:string){
 const matches=rows.filter(r=>r.sha256===sha);
 if(matches.length!==1||matches[0].media_type!==type||digest(matches[0].body)!==sha)throw Error('FINANCE_SCAN_BLOB');
 return matches[0].body;
}
export function verifyFinanceScanOriginal(t:FinanceTarget,rows:BlobRow[]){
 if(rows.length!==3)throw Error('FINANCE_SCAN_BLOB_COUNT');
 const raw=verifiedBlob(rows,t.originalSha256,'application/pdf');
 if(raw.length!==t.bytes||raw.length>MAX_REPORT||raw.subarray(0,5).toString('ascii')!=='%PDF-')throw Error('FINANCE_SCAN_PDF');
 const r=JSON.parse(verifiedBlob(rows,t.reviewSha256,REVIEW_TYPE).toString('utf8'));
 const v=JSON.parse(verifiedBlob(rows,t.validationSha256,V2_TYPE).toString('utf8'));
 for(const x of [r,v])if(x.session!=='2027-2028'||x.rosterSha256!==ROSTER_SHA||x.lrlId!==t.lrlId||x.seat!==t.seat||x.cohort!==t.cohort||x.registrationNumber!==t.registration||x.rawBodyRetained!==true||x.reviewRequired!==true||x.servingEligible!==false||x.canonicalWriteAllowed!==false||x.modelWeight!==0)throw Error('FINANCE_SCAN_LINEAGE');
 const q=new URL(t.reportUrl).searchParams;
 const amendment=Number(q.get('amend'));
 const reportName='2026 Pre-General Report'+(amendment===0?'':' - Amendment #'+amendment);
 if(r.schemaVersion!=='2027-preseason-finance-report-review-v1'||v.schemaVersion!=='2027-preseason-finance-summary-validation-v2'||r.sourceReceipt?.url!==t.reportUrl||r.sourceReceipt?.finalUrl!==t.reportUrl||r.sourceReceipt?.bodySha256!==t.originalSha256||r.sourceReceipt?.bodyBytes!==t.bytes||
 v.sourceBodySha256!==t.originalSha256||v.sourceBodyBytes!==t.bytes||v.priorReviewSha256!==t.reviewSha256||v.sourceRunId!==r.runId||v.detail?.aggregateScope!=='printed_report_summary_not_transaction_reconciliation'||
 !isDeepStrictEqual(r.reference,v.reference)||r.reference?.registrationNumber!==t.registration||r.reference?.reportName!==reportName||r.reference?.filingYear!==2026||r.reference?.period!==q.get('period')||String(r.reference?.amendment)!==q.get('amend'))throw Error('FINANCE_SCAN_REPORT_VERSION');
 return raw;
}
const normalize=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const bounded=(line:string,value:string)=>(' '+line+' ').includes(' '+value+' ');
const keyword=/\b(?:casino|racetrack|race track|horse racing|sports betting|sports wagering|gambling|gaming|pull tabs?|canterbury park|running aces)\b/i;
const contributionHeading=/\b(?:contributions? (?:received|from)|receipts? from (?:political|committees)|schedule\s*a[- ]?\d*)\b/i;
const expenseHeading=/\b(?:disbursements?|expenditures?|schedule\s*b[- ]?\d*)\b/i;
export function locateFinanceScheduleLeads(text:string){
 if(typeof text!=='string'||!text.trim()||text.length>2_000_000)throw Error('FINANCE_SCAN_TEXT');
 const pages=text.split('\f');if(!pages.at(-1)?.trim())pages.pop();
 if(!pages.length||pages.length>200)throw Error('FINANCE_SCAN_PAGES');
 const hits:Array<{page:number;line:number;lineSha256:string;registration:string;name:string;match:'name_and_registration_same_line'|'name_only'|'registration_only';pageHeading:'contribution_hint'|'expenditure_hint'|'ambiguous_or_unclassified'}>=[];
 let keywordLines=0,blankPages=0;
 for(let p=0;p<pages.length;p++){
  const page=pages[p];if(!page.trim())blankPages++;
  const contrib=contributionHeading.test(page),expense=expenseHeading.test(page);
  const heading=contrib&&!expense?'contribution_hint':expense&&!contrib?'expenditure_hint':'ambiguous_or_unclassified';
  const lines=page.split(/\r?\n/);if(lines.length>10000)throw Error('FINANCE_SCAN_LINES');
  for(let i=0;i<lines.length;i++){
   const raw=lines[i],n=normalize(raw);if(keyword.test(n))keywordLines++;
   for(const o of ORGANIZATION_LEADS){
    const name=bounded(n,normalize(o.name)),reg=bounded(n,o.registration);
    if(!name&&!reg)continue;
    if(hits.length>=2000)throw Error('FINANCE_SCAN_HIT_LIMIT');
    hits.push({page:p+1,line:i+1,lineSha256:digest(raw),registration:o.registration,name:o.name,match:name&&reg?'name_and_registration_same_line':name?'name_only':'registration_only',pageHeading:heading});
   }
  }
 }
 // No raw lines, donor addresses or guessed amounts leave this function.
 // Even name+registration on a contribution page is not a verified row.
 return {pageCount:pages.length,blankPages,keywordLines,hits,reviewRequired:true,positionInferenceAllowed:false,verifiedTransactions:0,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}

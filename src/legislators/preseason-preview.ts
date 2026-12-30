import { isDeepStrictEqual } from 'node:util';
import {GAMBLING_POLICY_BATCH,GAMBLING_POLICY_METHOD,GAMBLING_POLICY_REVIEWED_ON,GAMBLING_POLICY_PINS,gamblingPolicyStatement} from '../evidence/2027-gambling-policy-pins';
import roster from '../../docs/evaluation/source-proof/2027-preseason-roster-20261126.json';
import district from '../../docs/evaluation/source-proof/2027-preseason-district-context-20261127.json';
import incoming from '../../docs/evaluation/source-proof/2027-incoming-evidence-pilot-20261126-part1.json';
import recountSupplement from '../../data/evidence/mn-2027-incoming-and-recount-supplement-20261225.json';

export const ROSTER_SHA = '3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
export type ProjectedMember = (typeof roster.members)[number];
export type DistrictRow = (typeof district.rows)[number];
export type CertifiedRecountRow = (typeof recountSupplement.certifiedRecountTallies)[number];
export const PREVIEW_DATE = roster.observedOn;
export const PREVIEW_TARGET = roster.targetOn;
export const DISTRICT_OBSERVATION_DATE = '2026-11-27';
export const DISTRICT_SOURCE_URL = district.sources[0].sourceUrl;
const incomingIds = new Set(incoming.targets.map(x=>x.lrlId));
export function previewRoster() {
  if (roster.session!=='2027-2028'||!roster.complete||roster.authoritativeRosterVerified||roster.readyForActivation||
      roster.members.length!==201||new Set(roster.members.map(m=>m.lrlId)).size!==201||
      new Set(roster.members.map(m=>m.seat)).size!==201||
      roster.members.filter(m=>m.seat.startsWith('house:')).length!==134||
      roster.members.filter(m=>m.seat.startsWith('senate:')).length!==67||
      incoming.summary.rosterSha256!==ROSTER_SHA||incomingIds.size!==51||
      incoming.targets.some(t=>!roster.members.some(m=>m.lrlId===t.lrlId&&m.seat===t.seat&&m.name===t.name))||
      district.rosterSha256!==ROSTER_SHA||district.servingEligible||district.rows.length!==201||
      new Set(district.rows.map(r=>r.lrlId)).size!==201||
      district.rows.some(r=>!roster.members.some(m=>m.lrlId===r.lrlId&&m.seat===r.seat))) {
    throw new Error('Pinned preseason preview identity mismatch');
  }
  return roster.members;
}
export function isIncoming(member:ProjectedMember) { return incomingIds.has(member.lrlId); }
export function districtFor(member:ProjectedMember):DistrictRow|undefined {
  return district.rows.find(r=>r.lrlId===member.lrlId&&r.seat===member.seat);
}
export function certifiedRecountFor(member:ProjectedMember):CertifiedRecountRow|undefined {
  return recountSupplement.certifiedRecountTallies.find(r=>r.lrlId===member.lrlId&&r.seat===member.seat);
}
export type Params=Record<string,string|string[]|undefined>;
function single(v:string|string[]|undefined) {return typeof v==='string'?v:'';}
export function filterPreview(params:Params) {
  const chamber=single(params.chamber), scope=single(params.scope), q=single(params.q).trim().slice(0,120);
  const needle=q.toLowerCase().replace(/\s+/g,' ');
  const filters={chamber:['house','senate'].includes(chamber)?chamber:'all',scope:['incoming','continuing'].includes(scope)?scope:'all',q};
  return {filters,rows:previewRoster().filter(m=>
    (filters.chamber==='all'||m.seat.startsWith(filters.chamber+':'))&&
    (filters.scope==='all'||isIncoming(m)===(filters.scope==='incoming'))&&
    (!needle||[m.name,m.electionName,m.seat,m.party].join(' ').toLowerCase().replace(/\s+/g,' ').includes(needle)))};
}

const PREFIX='application/vnd.votepredict.2027-preseason-';
const EDUCATION_CLOSEOUT_BATCH='2026-12-02-incoming-education-closeout';
const EDUCATION_REVIEW_METHOD='manual_visual_review_exact_pdf_page_instructions_and_embedded_glyphs';
const EDUCATION_CLOSEOUT_SCOPE:Record<string,{page:number;question:number;url:string;run:string}>={
 '15679':{page:6,question:10,url:'https://www.edmnvotes.org/wp-content/uploads/2026/07/41A-Cole-Birkeland.pdf',run:'46446775696:1'},
 '15697':{page:7,question:15,url:'https://www.edmnvotes.org/wp-content/uploads/2026/07/51-Simon-Trautmann-Cordova.pdf',run:'46717276194:1'},
};
export const TYPES={
  validation:PREFIX+'exact-policy-validation+json',
  supplement:PREFIX+'archived-policy-review+json',
  prior:PREFIX+'browser-policy-review+json',
  housingPrior:PREFIX+'housing-questionnaire-review+json',
  receipt:PREFIX+'source-review+json',
  finance:PREFIX+'finance-report-review+json',
  financeDetail:PREFIX+'finance-summary-validation-v2+json',
  financeDetailV1:PREFIX+'finance-summary-validation+json',
  financeEvent:PREFIX+'finance-collection+json',
} as const;
export type ArchiveRow={sha256:string;media_type:string;value:unknown;original_present:boolean;receipt_value:unknown;prior_value:unknown;lineage_value?:unknown;lineage_type?:string|null;homepage_receipt?:unknown;homepage_original_present?:boolean};
// Only bounded metadata for the selected pinned identity is returned; original
// bodies stay in the archive. The existing table has a hash/body CHECK and
// append-only trigger. No query interprets unreviewed website content as policy.
export const PREVIEW_ARCHIVE_SQL=`
  WITH matching AS MATERIALIZED (
    SELECT sha256, media_type, convert_from(body,'UTF8')::jsonb AS value
      FROM evidence_content_blobs
     WHERE media_type=ANY($2::text[]) AND octet_length(body)<=131072
  ), selected AS (
    SELECT * FROM matching WHERE value->>'lrlId'=$1 ORDER BY sha256 LIMIT 501
  )
  SELECT s.sha256,s.media_type,s.value,
         COALESCE(original.sha256 IS NOT NULL AND
           octet_length(original.body)::text=COALESCE(s.value->>'sourceBodyBytes',s.value#>>'{sourceReceipt,bodyBytes}')
           AND (CASE WHEN s.media_type IN ($5,$6) OR (s.media_type='${TYPES.supplement}' AND s.value->>'batch'='${EDUCATION_CLOSEOUT_BATCH}' AND s.value->>'sourceKind'='published_education_questionnaire_pdf') THEN original.media_type='application/pdf'
                ELSE (original.media_type='application/octet-stream' OR original.media_type LIKE 'text/html%') END),false) AS original_present,
         CASE WHEN receipt.media_type=$3 AND octet_length(receipt.body)<=131072
           THEN convert_from(receipt.body,'UTF8')::jsonb END AS receipt_value,
         CASE WHEN prior.media_type IN ($4,$9) AND octet_length(prior.body)<=131072
           THEN convert_from(prior.body,'UTF8')::jsonb END AS prior_value,
         CASE WHEN lineage.media_type IN ($7,$8) AND octet_length(lineage.body)<=262144
           THEN convert_from(lineage.body,'UTF8')::jsonb END AS lineage_value,
         lineage.media_type AS lineage_type,
         CASE WHEN home_receipt.media_type=$3 AND octet_length(home_receipt.body)<=131072
           THEN convert_from(home_receipt.body,'UTF8')::jsonb END AS homepage_receipt,
         COALESCE(home_original.sha256 IS NOT NULL AND
           octet_length(home_original.body)::text=s.value#>>'{homepageAttribution,sourceBodyBytes}' AND
           (home_original.media_type='application/octet-stream' OR home_original.media_type LIKE 'text/html%'),false) AS homepage_original_present
    FROM selected s
    LEFT JOIN evidence_content_blobs original ON original.sha256=COALESCE(s.value->>'sourceBodySha256',s.value#>>'{sourceReceipt,bodySha256}')
    LEFT JOIN evidence_content_blobs receipt ON receipt.sha256=s.value->>'sourceReceiptSha256'
    LEFT JOIN evidence_content_blobs prior ON prior.sha256=s.value->>'priorReviewSha256'
    LEFT JOIN evidence_content_blobs lineage ON lineage.sha256=COALESCE(s.value->>'previousValidationSha256',s.value->>'sourceCollectionEventSha256')
    LEFT JOIN evidence_content_blobs home_receipt ON home_receipt.sha256=s.value#>>'{homepageAttribution,sourceReceiptSha256}'
    LEFT JOIN evidence_content_blobs home_original ON home_original.sha256=s.value#>>'{homepageAttribution,sourceBodySha256}'
   ORDER BY s.sha256
`;
export function archiveParams(id:string) {
  return [id,[TYPES.validation,TYPES.supplement,TYPES.finance,TYPES.financeDetail],TYPES.receipt,TYPES.prior,TYPES.finance,TYPES.financeDetail,TYPES.financeDetailV1,TYPES.financeEvent,TYPES.housingPrior];
}

type Obj=Record<string,unknown>;
function obj(v:unknown):Obj|undefined {return v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:undefined;}
function str(v:unknown,max=800):string|undefined {return typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f]/.test(v)?v:undefined;}
function sha(v:unknown):v is string {return typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);}
function integer(v:unknown):number|undefined {return typeof v==='number'&&Number.isSafeInteger(v)?v:undefined;}
function date(v:unknown):string|undefined {const s=str(v,40);return s&&/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(s)&&Number.isFinite(Date.parse(s))?s:undefined;}
// reviewedOn is the Chicago calendar day of the review, while observedAt
// is an instant stored in UTC. The first archive batch crossed UTC midnight.
const chicagoCalendarDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
function chicagoDay(timestamp:string){
  const p=chicagoCalendarDay.formatToParts(new Date(timestamp));
  const part=(type:string)=>p.find(x=>x.type===type)?.value;
  return part('year')+'-'+part('month')+'-'+part('day');
}
function web(v:unknown):string|undefined {
  const s=str(v,2000);if(!s)return undefined;
  try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?u.href:undefined;}catch{return undefined;}
}
function bound(v:Obj,m:ProjectedMember) {
  return v.session==='2027-2028'&&v.rosterSha256===ROSTER_SHA&&v.lrlId===m.lrlId&&v.seat===m.seat&&
    v.servingEligible===false&&v.canonicalWriteAllowed===false&&v.modelWeight===0&&v.reviewRequired===true;
}
function projected(v:Obj,m:ProjectedMember) {
  return bound(v,m)&&v.rosterStatus==='projected_not_activation_verified';
}
export type PolicySourceKind='candidate_campaign_page'|'published_candidate_questionnaire'|'candidate_interview';
export type PolicyItem={key:string;topic:string;direction:string;paraphrase?:string;exactQuote?:string;locator:string;clarification?:string;source:string;observedAt:string;reviewedOn:string;bodySha:string;reviewSha:string;sourceKind:PolicySourceKind;nonDirectional:boolean;reviewStatus:string;homepageSource?:string;filingProof?:{url:string;checkedAt:string}};
export const POLICY_SOURCE_LABELS:Record<PolicySourceKind,string>={
  candidate_campaign_page:'Campaign platforms',
  published_candidate_questionnaire:'Candidate questionnaires',
  candidate_interview:'Candidate interviews',
};
const NON_DIRECTIONAL_STATUSES=new Set(['supported_non_directional_conflict','supported_non_directional_no_proposal','supported_non_directional_general_context']);
function sourceKind(v:unknown):PolicySourceKind|undefined{
  return v==='candidate_campaign_page'||v==='published_candidate_questionnaire'||v==='candidate_interview'?v:undefined;
}
function samePolicyUrl(a:unknown,b:string){return typeof a==='string'&&a.replace(/\/+$/,'')===b.replace(/\/+$/,'');}
function homepageProof(member:ProjectedMember,row:ArchiveRow,v:Obj,receipt:Obj):string|undefined{
  const h=obj(v.homepageAttribution),r=obj(row.homepage_receipt),u=web(v.sourceUrl),home=web(h?.sourceUrl);
  if(v.batch!=='2026-11-29-pilot-3-exact-policy-review-c'||v.originalIdentityNameMentioned!==false||
     v.identityAndAttribution!=='candidate_campaign_and_projected_seat_binding_verified_with_separate_exact_homepage'||
     receipt.identityNameMentioned!==false||receipt.runId!=='46153502912:1'||!h||!r||!u||!home||!row.homepage_original_present||
     h.sourceRunId!=='46266927525:1'||h.verifiedSameOriginPolicyLink!==true||h.verifiedNamedHomepageAndDistrict!==true||
     h.identityNameFromFrozenRoster!==true||![member.name,member.electionName].includes(String(h.identityName))||
     !str(h.seatLabel,80)?.endsWith(member.seat.split(':')[1])||
     !sha(h.sourceReceiptSha256)||!sha(h.sourceBodySha256)||h.sourceBodySha256===v.sourceBodySha256||
     h.sourceReceiptSha256===v.sourceReceiptSha256||!integer(h.sourceBodyBytes)||
     !date(h.observedAt)||Date.parse(String(h.observedAt))<Date.parse(String(v.observedAt))||
     !bound(r,member)||r.schemaVersion!=='2027-preseason-source-review-v1'||r.runId!==h.sourceRunId||
     r.sourceKind!=='candidate_campaign_page'||r.rawBodyRetained!==true||r.identityNameMentioned!==true||
     r.sourceUrl!==h.sourceUrl||r.bodySha256!==h.sourceBodySha256||r.bodyBytes!==h.sourceBodyBytes||r.observedAt!==h.observedAt)return;
  const site=new URL(u),homepage=new URL(home);
  if(site.origin!==homepage.origin||site.pathname==='/'||homepage.pathname!=='/'||homepage.search||homepage.hash)return;
  return home;
}
// Two early campaign reviews use distinct archive conventions. Bind only
// those exact append-only review, receipt and original objects. All ordinary
// member, statement, time and non-serving checks still apply.
const lobergFiling = {
  url: 'https://candidates.sos.mn.gov/CandidateFilingResults.aspx?executive=True&judicial=True&representative=True&senate=True',
  checkedAt: '2026-12-30T00:55:24Z',
};
function earlyCampaignReview(member:ProjectedMember,row:ArchiveRow,v:Obj,receipt:Obj){
  if(row.media_type!==TYPES.supplement || v.sourceKind!=='candidate_campaign_page' ||
     receipt.sourceKind!==v.sourceKind || receipt.runId!=='45941461152:1' ||
     v.publisher!=='Candidate campaign' || receipt.publisher!==v.publisher ||
     v.homepageAttribution!==undefined || !Array.isArray(v.statements))return;
  if(member.lrlId==='15662' && member.seat==='house:13B' && v.statements.length===1 &&
     v.batch==='2026-11-27-archived-policy-supplement-v1' && receipt.identityNameMentioned===false &&
     v.sourceUrl==='https://lobergformnhouse.com/' && v.sourceBodyBytes===99268 &&
     row.sha256==='76b4a79c170c0b2c6f423acda7bc8304f8db0eeb472b31444ef1dd164948bcd5' &&
     v.sourceReceiptSha256==='9ab10433f46e08e5f06c97f112e518e6c8ddfbd60dbfa64856f6be9857a21e2b' &&
     v.sourceBodySha256==='14ff8dc174784661f9e5ec6c1952f15bd92b9ecb9f95a0d309a1aa5bdc1e80f7')return 'filing';
  if(member.lrlId==='15669' && member.seat==='house:23A' && v.statements.length===11 &&
     v.batch==='2026-11-26-ronnenberg-archived-policy-review-v4' && receipt.identityNameMentioned===true &&
     v.sourceUrl==='https://www.ronnenbergformn.com/' && v.sourceBodyBytes===584688 &&
     row.sha256==='0f7825b5043cb713c6ed8fa8ff2268279f3fb5354abbc789c30574749573befc' &&
     v.sourceReceiptSha256==='28f71994b6b84e69afbb57228a1c29e9e5f82d8d8d54d8e2ece5a57c39e84f9d' &&
     v.sourceBodySha256==='5cd4ea32a90f3d586fec77c97d38c2316fcc03e11e9a0312a92a6d5576506f66')return 'legacy';
}
function archivedAttribution(member:ProjectedMember,row:ArchiveRow,v:Obj,receipt:Obj,kind:PolicySourceKind,exact:boolean){
  if(v.homepageAttribution!==undefined){
    const home=exact&&kind==='candidate_campaign_page'?homepageProof(member,row,v,receipt):undefined;
    return {ok:!!home,home};
  }
  if(receipt.identityNameMentioned===true)return {ok:true,home:undefined};
  if(!exact||receipt.identityNameMentioned!==false)return {ok:false,home:undefined};
  // The initial manually reconciled batches explicitly verified attribution
  // in context even when the literal-name heuristic was false. Only these
  // known, immutable reviewed batch contracts qualify; no general bypass.
  const contextual=v.batch==='2026-11-26-archived-policy-validation-v1'&&
    v.identityAndAttribution==='candidate_response_or_campaign_position_verified_in_context';
  const platform=v.batch==='2026-11-27-platform-original-validation-v1'&&kind==='candidate_campaign_page'&&
    v.identityAndAttribution==='candidate_campaign_and_projected_seat_binding_verified';
  return {ok:contextual||platform,home:undefined};
}
/** Count explicitly undecided responses without changing their archived labels. */
export function countPoliciesWithoutClearPosition(items:readonly Pick<PolicyItem,'nonDirectional'|'direction'>[]){
  return items.filter(item=>item.nonDirectional||item.direction==='undecided').length;
}
export function groupPolicyObservations(items:readonly PolicyItem[]){
  return (Object.keys(POLICY_SOURCE_LABELS) as PolicySourceKind[]).map(kind=>{
    const rows=items.filter(x=>x.sourceKind===kind).sort((a,b)=>a.topic.localeCompare(b.topic)||a.source.localeCompare(b.source)||a.key.localeCompare(b.key));
    const byTopic=new Map<string,PolicyItem[]>();
    for(const item of rows)byTopic.set(item.topic,[...(byTopic.get(item.topic)??[]),item]);
    return {kind,label:POLICY_SOURCE_LABELS[kind],count:rows.length,topics:[...byTopic].map(([topic,observations])=>({topic,observations}))};
  }).filter(g=>g.count>0);
}
export type FinanceDetail={key:string;reviewedAt:string;disbursementsCents?:number;beginningCashCents?:number;endingCashCents?:number;reportedLoansCents?:number;cashReceiptsCents:number;inKindReceiptsCents:number;cashDisbursementsCents?:number;unpaidBillsCents?:number;inKindDisbursementsCents?:number};
export type FinanceItem={key:string;registration:string;reportUrl:string;filingVersion?:string;periodStart?:string;periodEnd?:string;received?:string;observedAt:string;receiptsCents?:number;bodySha:string;detail?:FinanceDetail};

function exactFinanceDetail(member:ProjectedMember,row:ArchiveRow,report:ArchiveRow,item:FinanceItem):FinanceDetail|undefined {
  const v=obj(row.value),r=obj(report.value);
  if(!v||!r||row.media_type!==TYPES.financeDetail||!row.original_present||!report.original_present||!sha(row.sha256)||
     !projected(v,member)||v.schemaVersion!=='2027-preseason-finance-summary-validation-v2'||v.rawBodyRetained!==true||
     v.priorReviewSha256!==report.sha256||v.sourceRunId!==r.runId||v.cohort!==r.cohort||v.registrationNumber!==r.registrationNumber||
     !isDeepStrictEqual(v.reference,r.reference))return;
  const source=obj(r.sourceReceipt),summary=obj(r.summary),d=obj(v.detail),diagnostics=obj(d?.diagnostics);
  const reviewedAt=date(v.reviewedAt);
  if(!source||!summary||!d||!diagnostics||!reviewedAt||reviewedAt<item.observedAt||
     v.sourceBodySha256!==item.bodySha||v.sourceBodyBytes!==source.bodyBytes||!integer(v.sourceBodyBytes)||
     v.observedAt!==source.observedAt||d.aggregateScope!=='printed_report_summary_not_transaction_reconciliation')return;
  const lineage=obj(row.lineage_value);
  if(!lineage)return;
  if(sha(v.previousValidationSha256)){
    if(row.lineage_type!==TYPES.financeDetailV1||v.sourceCollectionEventSha256!=null||
       !projected(lineage,member)||lineage.schemaVersion!=='2027-preseason-finance-summary-validation-v1'||
       lineage.rawBodyRetained!==true||lineage.sourceRunId!==v.sourceRunId||lineage.priorReviewSha256!==report.sha256||
       lineage.sourceBodySha256!==item.bodySha||lineage.sourceBodyBytes!==v.sourceBodyBytes||lineage.observedAt!==v.observedAt||
       lineage.cohort!==r.cohort||lineage.registrationNumber!==r.registrationNumber||!isDeepStrictEqual(lineage.reference,r.reference)||
       obj(lineage.detail)?.totalReceiptsCents!==item.receiptsCents)return;
  }else{
    if(v.previousValidationSha256!==null||!sha(v.sourceCollectionEventSha256)||
       v.validationLineage!=='direct_from_archived_report_review'||row.lineage_type!==TYPES.financeEvent||
       lineage.schemaVersion!=='2027-preseason-finance-collection-v1'||lineage.session!=='2027-2028'||
       lineage.runId!==v.sourceRunId||lineage.state!=='committed'||lineage.servingEligible!==false||
       lineage.canonicalWriteAllowed!==false||lineage.modelWeight!==0||
       obj(lineage.inventory)?.rosterSha256!==ROSTER_SHA||obj(lineage.summary)?.mode!=='--archive'||
       obj(lineage.summary)?.canonicalWrites!==0||obj(lineage.summary)?.modelChanges!==0)return;
  }
  const cash=integer(d.cashReceiptsCents),kind=integer(d.inKindReceiptsCents),receipts=integer(d.totalReceiptsCents);
  const add=(values:number[])=>{const n=values.reduce((a,b)=>a+b,0);return Number.isSafeInteger(n)?n:undefined;};
  if(receipts===undefined||receipts!==item.receiptsCents||cash===undefined||kind===undefined||
     add([cash,kind])!==receipts||diagnostics.receiptsAgree!==true)return;
  const result:FinanceDetail={key:row.sha256,reviewedAt,cashReceiptsCents:cash,inKindReceiptsCents:kind};
  const spent=integer(d.totalDisbursementsCents),spentCash=integer(d.cashDisbursementsCents),unpaid=integer(d.unpaidBillsDisbursementsCents),spentKind=integer(d.inKindDisbursementsCents);
  if(diagnostics.observedElectronicLayout===true&&diagnostics.spendingArithmeticVerified===true&&spent!==undefined&&spentCash!==undefined&&unpaid!==undefined&&spentKind!==undefined&&add([spentCash,unpaid,spentKind])===spent){
    result.disbursementsCents=spent;result.cashDisbursementsCents=spentCash;result.unpaidBillsCents=unpaid;result.inKindDisbursementsCents=spentKind;
    const opening=integer(d.beginningCashBalanceCents),ending=integer(d.endingCashBalanceCents);
    if(diagnostics.cashArithmeticVerified===true&&opening!==undefined&&ending!==undefined&&add([opening,cash,-spentCash])===ending){
      result.beginningCashCents=opening;result.endingCashCents=ending;
    }
  }
  // The archived V2 validator checked rows 21A + 21B = 21C. The
  // individual loan components are not stored in its metadata, so this
  // field relies on the retained validation's explicit proof flag.
  const loans=integer(d.reportedOutstandingLoanBalanceCents);
  if(diagnostics.observedElectronicLayout===true&&diagnostics.loanArithmeticVerified===true&&loans!==undefined)result.reportedLoansCents=loans;
  return result;
}
export function reviewPreviewArchive(member:ProjectedMember,rows:ArchiveRow[]) {
  if(rows.length>500)throw Error('Preseason archive display limit exceeded');
  const policies:PolicyItem[]=[], finances:FinanceItem[]=[];
  let held=0;
  const seen=new Set<string>();
  for(const row of rows){
    if(row.media_type===TYPES.financeDetail)continue;
    const v=obj(row.value);
    if(!v||!projected(v,member)||!sha(row.sha256)||seen.has(row.sha256)||!row.original_present||v.rawBodyRetained!==true){held++;continue;}
    seen.add(row.sha256);
    if(row.media_type===TYPES.finance){
      const summary=obj(v.summary),reference=obj(v.reference),source=obj(v.sourceReceipt),registration=str(v.registrationNumber,8);
      const reportUrl=web(summary?.reportUrl),observedAt=date(source?.observedAt),bodySha=source?.bodySha256;
      if(v.schemaVersion!=='2027-preseason-finance-report-review-v1'||!summary||!reference||!source||!registration||!/^\d{3,8}$/.test(registration)||
         reference.registrationNumber!==registration||reference.filingYear!==2026||summary.registrationNumber!==registration||
         v.cohort!==(isIncoming(member)?'incoming':'returning')||!reportUrl||!observedAt||!sha(bodySha)||
         summary.aggregateScope!=='printed_report_summary_not_transaction_reconciliation'){held++;continue;}
      // Reproduce only the existing arithmetic-verified receipt total. Do not
      // promote tentative disbursement/cash/loan fields from the early parser.
      const cents=integer(summary.totalReceiptsCents),cells=summary.receiptCellsCents;
      const valid=Array.isArray(cells)&&cells.length===3&&cells.every(x=>integer(x)!==undefined)&&cells[0]+cells[1]===cells[2]&&cells[2]===cents;
      // Display the archived filing version only when the report name and
      // amendment index agree. Missing legacy metadata stays unknown.
      const amendment=integer(reference.amendment);
      const reportName=amendment===undefined||amendment<0?undefined:
        amendment===0?'2026 Pre-General Report':'2026 Pre-General Report - Amendment #'+amendment;
      const filingVersion=reportName&&reference.reportName===reportName?reportName:undefined;
      finances.push({key:row.sha256,registration,reportUrl,filingVersion,periodStart:date(summary.coverageStartOn),periodEnd:date(summary.coverageEndOn),
        received:date(summary.boardReceivedOn),observedAt,receiptsCents:valid?cents:undefined,bodySha});
      continue;
    }
    const receipt=obj(row.receipt_value),source=web(v.sourceUrl),observedAt=date(v.observedAt),reviewedOn=date(v.reviewedOn),bodySha=v.sourceBodySha256;
    const gambling=v.batch===GAMBLING_POLICY_BATCH;
    const gamblingPin=GAMBLING_POLICY_PINS.find(p=>p.lrlId===member.lrlId);
    if(gambling){
      const p=gamblingPin,prior=obj(row.prior_value);
      const validation=rows.filter(r=>r.media_type===TYPES.validation&&r.sha256===p?.priorValidationSha256);
      const originalReview=obj(validation[0]?.value);
      if(row.media_type!==TYPES.supplement||!p||!isIncoming(member)||p.seat!==member.seat||p.memberName!==member.name||v.sourceUrl!==p.sourceUrl||v.sourceKind!==p.sourceKind||
         v.publisher!==p.publisher||v.sourceRunId!==p.sourceRunId||v.sourceReceiptSha256!==p.sourceReceiptSha256||v.sourceBodySha256!==p.sourceBodySha256||
         v.sourceBodyBytes!==p.sourceBodyBytes||v.observedAt!==p.observedAt||v.reviewedOn!==GAMBLING_POLICY_REVIEWED_ON||v.sourceClaimedDate!==p.sourceClaimedDate||
         v.reviewMethod!==GAMBLING_POLICY_METHOD||v.priorReviewSha256!==p.priorReviewSha256||v.priorValidationSha256!==p.priorValidationSha256||
         !isDeepStrictEqual(v.priorObservationReviewSha256s,p.priorReviewSha256s)||!isDeepStrictEqual(v.statements,[gamblingPolicyStatement(p)])||
         receipt?.publisher!==p.publisher||receipt?.runId!==p.sourceRunId||receipt?.claimedPublicationAt!==p.claimedPublicationAt||receipt?.identityNameMentioned!==true||
         !prior||!projected(prior,member)||prior.sourceUrl!==p.sourceUrl||prior.sourceKind!==p.sourceKind||!Array.isArray(prior.statements)||prior.statements.some(x=>obj(x)?.topic===p.statement.topic)||
         validation.length!==1||!validation[0].original_present||!originalReview||!projected(originalReview,member)||
         originalReview.priorReviewSha256!==p.priorReviewSha256||originalReview.sourceReceiptSha256!==p.sourceReceiptSha256||
         originalReview.sourceBodySha256!==p.sourceBodySha256||originalReview.exactRawBodyMatchingReviewProved!==true){held++;continue;}
    }
    const educationScope=EDUCATION_CLOSEOUT_SCOPE[member.lrlId];
    const education=row.media_type===TYPES.supplement&&v.batch===EDUCATION_CLOSEOUT_BATCH&&v.sourceKind==='published_education_questionnaire_pdf'&&v.reviewMethod===EDUCATION_REVIEW_METHOD&&v.sourceScreeningYear===2026&&v.sourceClaimedDate===null&&!!educationScope&&v.sourceUrl===educationScope.url&&v.sourceRunId===educationScope.run&&receipt?.runId===educationScope.run&&receipt?.sourceKind==='published_education_questionnaire_pdf'&&receipt?.publisher==='Education Minnesota'&&receipt?.identityNameMentioned===true&&v.publisher==='Education Minnesota';
    const kind=education?'published_candidate_questionnaire':sourceKind(receipt?.sourceKind);
    const exact=row.media_type===TYPES.validation&&v.schemaVersion==='2027-preseason-exact-policy-validation-v1';
    const supplement=row.media_type===TYPES.supplement&&v.schemaVersion==='2027-preseason-archived-policy-review-v1';
    if(!isIncoming(member)||v.memberName!==member.name||v.exactRawBodyMatchingReviewProved!==true||!source||!observedAt||!reviewedOn||reviewedOn.slice(0,10)<chicagoDay(observedAt)||!sha(bodySha)||
       (!exact&&!supplement)||!kind||!sha(v.sourceReceiptSha256)||!integer(v.sourceBodyBytes)||!receipt||!bound(receipt,member)||receipt.schemaVersion!=='2027-preseason-source-review-v1'||receipt.rawBodyRetained!==true||
       receipt.sourceUrl!==v.sourceUrl||receipt.bodySha256!==bodySha||receipt.bodyBytes!==v.sourceBodyBytes||receipt.observedAt!==v.observedAt||
       (!education&&v.sourceKind!==undefined&&v.sourceKind!==kind)){held++;continue;}
    const attribution=archivedAttribution(member,row,v,receipt,kind,exact);
    const early=earlyCampaignReview(member,row,v,receipt);
    if(!attribution.ok && early!=='filing'){held++;continue;}
    const prior=obj(row.prior_value);
    const housing=prior?.schemaVersion==='2027-preseason-housing-questionnaire-review-v1';
    if(exact&&(!sha(v.priorReviewSha256)||!prior||!projected(prior,member)||
        (!housing&&prior.schemaVersion!=='2027-preseason-browser-policy-review-v1')||
        (housing&&(kind!=='published_candidate_questionnaire'||v.batch!=='2026-11-27-housing-original-validation-v1'))||
        prior.memberName!==member.name||prior.sourceKind!==kind||!samePolicyUrl(prior.sourceUrl,source)||!Array.isArray(prior.statements))){held++;continue;}
    const statements=exact?v.validations:v.statements;
    if(!Array.isArray(statements)||statements.length<1||statements.length>30||(exact&&(prior!.statements as unknown[]).length!==statements.length)){held++;continue;}
    const accepted:PolicyItem[]=[];
    for(let i=0;i<statements.length;i++){
      const item=obj(statements[i]);
      if(!item)break;
      const original=exact?obj((prior!.statements as unknown[])[i]):item;
      const topic=str(item.topic,150),direction=str(item.direction,150),locator=str(item.sourceLocator,350);
      const status=exact?String(item.status):'exact_source_reviewed';
      if(education&&(!str(item.exactQuote,300)||item.pageNumber!==educationScope.page||item.questionNumber!==educationScope.question||locator!=='Page '+educationScope.page+', Q'+educationScope.question+' candidate-written answer'))break;
      const nonDirectional=NON_DIRECTIONAL_STATUSES.has(status)||original?.directionalCandidate===false;
      const representation=early==='legacy'?'reviewer_paraphrase_of_candidate_campaign_position':housing?'reviewer_paraphrase_of_candidate_response':'reviewer_paraphrase_of_candidate_position';
      if(!original||!topic||!direction||!locator||original.topic!==topic||original.direction!==direction||
         original.billId!==null||original.voteChoice!==null||original.representation!==representation||
         (housing&&(!Number.isInteger(original.questionNumber)||Number(original.questionNumber)<1||Number(original.questionNumber)>6))||
         (exact&&(item.statementIndex!==i||!['supported','supported_with_clarification'].includes(status)&&!NON_DIRECTIONAL_STATUSES.has(status)||
           (status==='supported_with_clarification'&&!str(item.clarification,500)))))break;
      accepted.push({key:row.sha256+':'+i,topic,direction,paraphrase:str(original.paraphrase,600),exactQuote:education||gambling?str(original.exactQuote,300):undefined,locator,clarification:str(item.clarification,500),source,observedAt,reviewedOn,bodySha,reviewSha:row.sha256,sourceKind:kind,nonDirectional,reviewStatus:status,homepageSource:attribution.home,...(early==='filing'?{filingProof:lobergFiling}:{})});
    }
    if(accepted.length!==statements.length){held++;continue;}
    policies.push(...accepted);
  }
  // An exact prior review can have only one accepted validation. Do not
  // count duplicate validation records as separate policy observations.
  const validatedPrior=new Map<string,string[]>();
  for(const row of rows.filter(r=>r.media_type===TYPES.validation)){
    const prior=obj(row.value)?.priorReviewSha256;
    if(sha(prior)&&policies.some(p=>p.reviewSha===row.sha256))validatedPrior.set(prior,[...(validatedPrior.get(prior)??[]),row.sha256]);
  }
  const duplicateReviews=new Set([...validatedPrior.values()].filter(v=>v.length>1).flat());
  if(duplicateReviews.size){
    held+=duplicateReviews.size;
    for(let i=policies.length-1;i>=0;i--)if(duplicateReviews.has(policies[i].reviewSha))policies.splice(i,1);
  }
  // A retained gambling topic is admitted only once, and only when its
  // pinned earlier exact review also survives the normal profile checks.
  const gamblingReviews=rows.filter(r=>obj(r.value)?.batch===GAMBLING_POLICY_BATCH&&policies.some(p=>p.reviewSha===r.sha256));
  const badGambling=gamblingReviews.length>1||gamblingReviews.some(r=>!policies.some(p=>p.reviewSha===obj(r.value)?.priorValidationSha256));
  if(badGambling){
    held+=gamblingReviews.length;
    const duplicates=new Set(gamblingReviews.map(r=>r.sha256));
    for(let i=policies.length-1;i>=0;i--)if(duplicates.has(policies[i].reviewSha))policies.splice(i,1);
  }
  const educationReviews=rows.filter(r=>obj(r.value)?.batch===EDUCATION_CLOSEOUT_BATCH&&policies.some(p=>p.reviewSha===r.sha256));
  if(educationReviews.length>1){
    held+=educationReviews.length;
    const duplicates=new Set(educationReviews.map(r=>r.sha256));
    for(let i=policies.length-1;i>=0;i--)if(duplicates.has(policies[i].reviewSha))policies.splice(i,1);
  }
  // Attach V2 detail only to an already accepted report. Never sum report
  // versions or select the newest conflicting detail by retrieval time.
  const details=rows.filter(r=>r.media_type===TYPES.financeDetail);
  const candidates=new Map<string,FinanceDetail[]>();
  for(const detail of details){
    const key=obj(detail.value)?.priorReviewSha256;
    const item=finances.find(f=>f.key===key);
    const report=rows.find(r=>r.media_type===TYPES.finance&&r.sha256===key);
    const valid=item&&report?exactFinanceDetail(member,detail,report,item):undefined;
    if(!valid||!item){held++;continue;}
    candidates.set(item.key,[...(candidates.get(item.key)??[]),valid]);
  }
  for(const item of finances){
    const accepted=candidates.get(item.key)??[];
    if(accepted.length===1)item.detail=accepted[0];
    else if(accepted.length>1)held+=accepted.length;
  }
  return {policies,finances,held};
}

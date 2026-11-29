import roster from '../../docs/evaluation/source-proof/2027-preseason-roster-20261126.json';
import district from '../../docs/evaluation/source-proof/2027-preseason-district-context-20261127.json';
import incoming from '../../docs/evaluation/source-proof/2027-incoming-evidence-pilot-20261126-part1.json';

export const ROSTER_SHA = '3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
export type ProjectedMember = (typeof roster.members)[number];
export type DistrictRow = (typeof district.rows)[number];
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
export const TYPES={
  validation:PREFIX+'exact-policy-validation+json',
  supplement:PREFIX+'archived-policy-review+json',
  prior:PREFIX+'browser-policy-review+json',
  receipt:PREFIX+'source-review+json',
  finance:PREFIX+'finance-report-review+json',
} as const;
export type ArchiveRow={sha256:string;media_type:string;value:unknown;original_present:boolean;receipt_value:unknown;prior_value:unknown};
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
           AND (CASE WHEN s.media_type=$5 THEN original.media_type='application/pdf'
                ELSE (original.media_type='application/octet-stream' OR original.media_type LIKE 'text/html%') END),false) AS original_present,
         CASE WHEN receipt.media_type=$3 AND octet_length(receipt.body)<=131072
           THEN convert_from(receipt.body,'UTF8')::jsonb END AS receipt_value,
         CASE WHEN prior.media_type=$4 AND octet_length(prior.body)<=131072
           THEN convert_from(prior.body,'UTF8')::jsonb END AS prior_value
    FROM selected s
    LEFT JOIN evidence_content_blobs original ON original.sha256=COALESCE(s.value->>'sourceBodySha256',s.value#>>'{sourceReceipt,bodySha256}')
    LEFT JOIN evidence_content_blobs receipt ON receipt.sha256=s.value->>'sourceReceiptSha256'
    LEFT JOIN evidence_content_blobs prior ON prior.sha256=s.value->>'priorReviewSha256'
   ORDER BY s.sha256
`;
export function archiveParams(id:string) {
  return [id,[TYPES.validation,TYPES.supplement,TYPES.finance],TYPES.receipt,TYPES.prior,TYPES.finance];
}

type Obj=Record<string,unknown>;
function obj(v:unknown):Obj|undefined {return v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Obj:undefined;}
function str(v:unknown,max=800):string|undefined {return typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f]/.test(v)?v:undefined;}
function sha(v:unknown):v is string {return typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);}
function integer(v:unknown):number|undefined {return typeof v==='number'&&Number.isSafeInteger(v)?v:undefined;}
function date(v:unknown):string|undefined {const s=str(v,40);return s&&/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(s)&&Number.isFinite(Date.parse(s))?s:undefined;}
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
export type PolicyItem={key:string;topic:string;direction:string;paraphrase?:string;locator:string;clarification?:string;source:string;observedAt:string;reviewedOn:string;bodySha:string};
export type FinanceItem={key:string;registration:string;reportUrl:string;periodStart?:string;periodEnd?:string;received?:string;observedAt:string;receiptsCents?:number;bodySha:string};
export function reviewPreviewArchive(member:ProjectedMember,rows:ArchiveRow[]) {
  if(rows.length>500)throw Error('Preseason archive display limit exceeded');
  const policies:PolicyItem[]=[], finances:FinanceItem[]=[];
  let held=0;
  const seen=new Set<string>();
  for(const row of rows){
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
      finances.push({key:row.sha256,registration,reportUrl,periodStart:date(summary.coverageStartOn),periodEnd:date(summary.coverageEndOn),
        received:date(summary.boardReceivedOn),observedAt,receiptsCents:valid?cents:undefined,bodySha});
      continue;
    }
    const receipt=obj(row.receipt_value),source=web(v.sourceUrl),observedAt=date(v.observedAt),reviewedOn=date(v.reviewedOn),bodySha=v.sourceBodySha256;
    if(!isIncoming(member)||v.memberName!==member.name||v.exactRawBodyMatchingReviewProved!==true||!source||!observedAt||!reviewedOn||!sha(bodySha)||
       !sha(v.sourceReceiptSha256)||!integer(v.sourceBodyBytes)||!receipt||!bound(receipt,member)||receipt.schemaVersion!=='2027-preseason-source-review-v1'||receipt.rawBodyRetained!==true||
       receipt.identityNameMentioned!==true||receipt.sourceKind!=='candidate_campaign_page'||receipt.sourceUrl!==v.sourceUrl||
       receipt.bodySha256!==bodySha||receipt.bodyBytes!==v.sourceBodyBytes||receipt.observedAt!==v.observedAt){held++;continue;}
    const exact=row.media_type===TYPES.validation&&v.schemaVersion==='2027-preseason-exact-policy-validation-v1';
    const supplement=row.media_type===TYPES.supplement&&v.schemaVersion==='2027-preseason-archived-policy-review-v1';
    const prior=obj(row.prior_value);
    if(exact&&(!prior||!projected(prior,member)||prior.schemaVersion!=='2027-preseason-browser-policy-review-v1'||prior.memberName!==member.name||
        !str(prior.sourceUrl,2000)||String(prior.sourceUrl).replace(/\/+$/,'')!==source.replace(/\/+$/,'')||!Array.isArray(prior.statements))){held++;continue;}
    const statements=exact?v.validations:supplement?v.statements:undefined;
    if(!Array.isArray(statements)||statements.length<1||statements.length>30){held++;continue;}
    const accepted:PolicyItem[]=[];
    for(let i=0;i<statements.length;i++){
      const item=obj(statements[i]);
      if(!item)break;
      const original=exact?obj((prior!.statements as unknown[])[i]):item;
      const topic=str(item.topic,150),direction=str(item.direction,150),locator=str(item.sourceLocator,350);
      if(!original||!topic||!direction||!locator||original.topic!==topic||original.direction!==direction||
         original.billId!==null||original.voteChoice!==null||original.representation!=='reviewer_paraphrase_of_candidate_position'||
         (exact&&(item.statementIndex!==i||!['supported','supported_with_clarification'].includes(String(item.status))||
           (item.status==='supported_with_clarification'&&!str(item.clarification,500)))))break;
      accepted.push({key:row.sha256+':'+i,topic,direction,paraphrase:str(original.paraphrase,600),locator,clarification:str(item.clarification,500),source,observedAt,reviewedOn,bodySha});
    }
    if(accepted.length!==statements.length){held++;continue;}
    policies.push(...accepted);
  }
  return {policies,finances,held};
}

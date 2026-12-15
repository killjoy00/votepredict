import {createHash} from 'node:crypto';
import {parseCfbCurrentReportGrid,cfbReportViewerUrl} from './cfb-current-report-acquisition';
import type {CfbReportViewerReference} from './cfb-report-pdf-proof';
import returningReview from '../../docs/evaluation/source-proof/2027-cfb-returning-registration-review-20261202.json';
export const FINANCE_LIMITS=Object.freeze({incoming:12,returning:12,requests:80,maxGridBytes:2*1024*1024,maxPdfBytes:4*1024*1024,maxBytes:48*1024*1024,runMs:240000});
// Keep the original pilot limits immutable; only the explicitly versioned,
 // returning-only expansion after incoming coverage is complete uses the new policy.
export const FINANCE_RETURNING_POLICY='2026-12-04-returning-24x3-v1';
export const FINANCE_RETURNING_POLICY_START='2026-12-04';
export const FINANCE_RETURNING_LIMITS=Object.freeze({incoming:0,returning:24,batchesPerDay:3});
export function financeBatchLimits(policy:unknown,eventDay:string){
  if(policy===undefined)return {...FINANCE_LIMITS,batchesPerDay:1};
  if(policy!==FINANCE_RETURNING_POLICY||eventDay<FINANCE_RETURNING_POLICY_START)throw Error('finance_history_limit_policy');
  return FINANCE_RETURNING_LIMITS;
}
export function financeSourceMustStop(reason:string){
  return /^finance_http_\d+$/.test(reason)||['finance_source_transport','finance_source_timeout','finance_budget_exhausted','finance_source_size_limit','finance_source_url_mismatch','finance_redirect_scope_hold','finance_redirect_missing_location'].includes(reason);
}
export const FINANCE_ROSTER_SHA='3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd';
export const FINANCE_RECEIPT_TYPE='application/vnd.votepredict.2027-preseason-finance-report-review+json';
export const FINANCE_EVENT_TYPE='application/vnd.votepredict.2027-preseason-finance-collection+json';
export const FINANCE_MARKER='VOTEPREDICT_2027_CURRENT_CFB_FINANCE_PILOT_20261126';
export const FINANCE_EXPANSION_MARKER='VOTEPREDICT_2027_CURRENT_CFB_FINANCE_EXPANSION_20261128';
type Member={lrlId:string;seat:string;name:string;electionName:string};
export type FinanceMember=Member&{cohort:'incoming'|'returning'};
export type FinanceRegistration={registrationNumber:string;seat:string;nameKey:string;registeredOn:string;terminatedOn:string|null};
export function financeRoster(raw:string,pilot:{summary:{rosterSha256:string};targets:Member[]}):FinanceMember[]{
  if(createHash('sha256').update(raw).digest('hex')!==FINANCE_ROSTER_SHA||pilot.summary.rosterSha256!==FINANCE_ROSTER_SHA)throw Error('Finance roster digest mismatch');
  const r=JSON.parse(raw) as {session:string;complete:boolean;members:Member[]};
  if(r.session!=='2027-2028'||!r.complete||r.members.length!==201||new Set(r.members.map(m=>m.lrlId)).size!==201||new Set(r.members.map(m=>m.seat)).size!==201||pilot.targets.length!==51||new Set(pilot.targets.map(m=>m.lrlId)).size!==51)throw Error('Unexpected finance roster scope');
  for(const t of pilot.targets)if(!r.members.some(m=>m.lrlId===t.lrlId&&m.seat===t.seat&&m.name===t.name))throw Error('Incoming identity mismatch');
  const ids=new Set(pilot.targets.map(m=>m.lrlId));
  return r.members.map(m=>({...m,cohort:ids.has(m.lrlId)?'incoming':'returning'}));
}
function cleanName(s:string){
  const v=s.replace(/<[^>]+>/g,' ').replace(/&amp;/gi,'&').replace(/&nbsp;/gi,' ').replace(/&#39;|&apos;/gi,"'").replace(/&#(\d+);/g,(_,n:string)=>{const k=Number(n);return k>=32&&k<=0x10ffff?String.fromCodePoint(k):' ';}).trim();
  const comma=v.split(',');const natural=comma.length===2?comma[1]+' '+comma[0]:v;
  return natural.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’.-]/g,'').replace(/[^a-z0-9 ]+/g,' ').trim().replace(/\s+/g,' ');
}
function day(s:unknown){
  if(typeof s!=='string')return null;const m=/^(\d{4}-\d{2}-\d{2})(?:[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z?)?$/.exec(s.trim());
  if(!m)return null;const d=new Date(m[1]+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===m[1]?m[1]:null;
}
function seat(office:unknown,district:unknown){
  const d=String(district??'').trim().toUpperCase();
  const m=/^0*([1-9]\d?)([AB]?)$/.exec(d);
  if(!m||Number(m[1])>67)return null;
  return office==='House'&&m[2]?'house:'+Number(m[1])+m[2]:office==='Senate'&&!m[2]?'senate:'+Number(m[1]):null;
}
function grid(payload:unknown){
  if(!payload||typeof payload!=='object'||Array.isArray(payload))throw Error('CFB grid object invalid');
  const r=payload as {cols:unknown;data:unknown};
  if(!Array.isArray(r.cols)||r.cols.some(x=>typeof x!=='string')||new Set(r.cols).size!==r.cols.length||!r.data||typeof r.data!=='object'||Array.isArray(r.data))throw Error('CFB grid schema invalid');
  const cols=r.cols as string[];const rows=Object.values(r.data as Record<string,unknown>).flatMap(v=>{if(!Array.isArray(v)||v.some(x=>!Array.isArray(x)||x.length<cols.length))throw Error('CFB grid row invalid');return v as unknown[][];});
  if(!rows.length||rows.length>2000)throw Error('CFB grid row bound');return {cols,rows};
}
export function parseFinanceRegistry(raw:unknown){
  const {cols,rows}=grid(raw);const keys=['RegisteredEntityID','CandidateFullName','OfficeSoughtFullName','District','RegistrationDate','TerminationDate'];
  const indexes=keys.map(k=>cols.indexOf(k));if(indexes.some(i=>i<0))throw Error('CFB official candidate identity fields absent');
  const result:FinanceRegistration[]=[];let malformed=0;const seen=new Map<string,string>();
  for(const r of rows){
    const [reg,n,office,d,registered,terminated]=indexes.map(i=>r[i]);
    if(office!=='House'&&office!=='Senate')continue;
    const id=String(reg??'').trim(),s=seat(office,d),nameKey=typeof n==='string'?cleanName(n):'',registeredOn=day(registered),terminatedOn=day(terminated);
    if(!/^\d{3,8}$/.test(id)||!s||!nameKey||nameKey.length>110||!registeredOn||(terminated!==null&&terminated!==undefined&&terminated!==''&&!terminatedOn)||(terminatedOn&&terminatedOn<registeredOn)){malformed++;continue;}
    const row={registrationNumber:id,seat:s,nameKey,registeredOn,terminatedOn};const value=JSON.stringify(row);
    if(seen.has(id)&&seen.get(id)!==value)throw Error('Conflicting official CFB registration rows');
    if(!seen.has(id)){seen.set(id,value);result.push(row);}
  }
  return {rows:result,rawRows:rows.length,malformedLegislativeRows:malformed,columns:cols};
}
function rosterSeat(v:string){const m=/^(house|senate):0*([1-9]\d?)([AB]?)$/.exec(v);return m?m[1]+':'+Number(m[2])+m[3]:v;}
export function matchFinanceRoster(members:readonly FinanceMember[],registrations:readonly FinanceRegistration[]){
  const matches:Array<{member:FinanceMember;registration:FinanceRegistration}>=[];
  const gaps:Array<{lrlId:string;seat:string;cohort:FinanceMember['cohort'];reason:string}>=[];
  for(const m of members){
    const names=new Set([cleanName(m.name),cleanName(m.electionName)]);
    const found=registrations.filter(r=>r.seat===rosterSeat(m.seat)&&names.has(r.nameKey));
    const active=found.filter(r=>!r.terminatedOn);const eligible=active.length?active:found;
    if(eligible.length!==1){gaps.push({lrlId:m.lrlId,seat:m.seat,cohort:m.cohort,reason:eligible.length?'ambiguous_committee':'no_exact_name_and_district'});continue;}
    matches.push({member:m,registration:eligible[0]});
  }
  if(new Set(matches.map(m=>m.registration.registrationNumber)).size!==matches.length)throw Error('Registration mapped to multiple people');
  return {matches,gaps};
}
/** Reviewed registration-number leads only. Never used as identity matches or acquisition targets. */
const FINANCE_REGISTRATION_REVIEW_LEADS = Object.freeze([
  {lrlId:'15656',seat:'house:3B',registrationNumber:'19421'},
  {lrlId:'15687',seat:'senate:13',registrationNumber:'19538'},
  {lrlId:'15664',seat:'house:15A',registrationNumber:'19455'},
  {lrlId:'15688',seat:'senate:15',registrationNumber:'19367'},
  {lrlId:'15689',seat:'senate:21',registrationNumber:'19370'},
  {lrlId:'15695',seat:'senate:49',registrationNumber:'19368'},
] as const);

/** Explain registry gaps using the already fetched, parsed registry only.
 *  This is review metadata, not an alternate matcher. No additional fetches,
 *  selection, alias acceptance, or private registry fields. */
export function financeIdentityGapDiagnostics(members:readonly FinanceMember[],registrations:readonly FinanceRegistration[]){
  const byMember=new Map(members.map(m=>[m.lrlId,m]));
  const holds=matchFinanceRoster(members,registrations).gaps.map(g=>{
    const m=byMember.get(g.lrlId)!;
    const expectedSeat=rosterSeat(m.seat);
    const names=new Set([cleanName(m.name),cleanName(m.electionName)]);
    const inSeat=registrations.filter(r=>r.seat===expectedSeat);
    const sameName=inSeat.filter(r=>names.has(r.nameKey));
    const lead=FINANCE_REGISTRATION_REVIEW_LEADS.find(l=>l.lrlId===m.lrlId&&l.seat===expectedSeat&&m.cohort==='incoming');
    const leadRows=lead?registrations.filter(r=>r.registrationNumber===lead.registrationNumber):[];
    const row=leadRows.length===1?leadRows[0]:undefined;
    const sameSeat=row?.seat===expectedSeat;
    const status=leadRows.length===0?'not_in_parsed_registry':leadRows.length>1?'multiple_registry_rows':!sameSeat?'different_seat':names.has(row!.nameKey)?'exact_name_same_seat_still_held':'different_name_same_seat';
    return {...g,seatRegistrationCount:inSeat.length,activeSeatRegistrationCount:inSeat.filter(r=>!r.terminatedOn).length,
      exactNameSeatCount:sameName.length,exactNameOtherSeatCount:registrations.filter(r=>r.seat!==expectedSeat&&names.has(r.nameKey)).length,
      registrationLead:lead?{registrationNumber:lead.registrationNumber,status,registryNameKey:sameSeat?row!.nameKey:null,active:sameSeat?!row!.terminatedOn:null}:null};
  }).sort((a,b)=>Number(a.lrlId)-Number(b.lrlId));
  return {schemaVersion:'2027-preseason-finance-gap-diagnostics-v1',diagnosticOnly:true,holds};
}

/** Explicit individually reviewed candidate-name variants; not generic fuzzy
 *  normalization. The prior protected diagnostic is a required provenance
 *  binding and fresh exact registry + original PDF header are both required. */
export const FINANCE_ALIAS_EVENT_SHA='2f40073931b4ec1f8e92eb6963cf0a010ac7740d8db05ddd084dec2e8830013a';
const FINANCE_ALIAS_REGISTRY_SHA='e4082df4c181ea9defa735a8082ef8cd1cef6d9a267d4109cb9a8818d16006a5';
export type FinanceAliasProof={kind:'reviewed_exact_registry_alias';sourceEventSha256:string;sourceRunId:string;registryNameKey:string;registrationNumber:string;rosterName:string;electionName:string;boardName:string;sourceLocator:string;boardSourceUrl:string;identitySourceUrl:string;sourceReviewLimit:'browser_text_only_board_original_not_retained'};
const REVIEWED_FINANCE_ALIASES=Object.freeze([
  {
    "lrlId": "15656",
    "seat": "house:3B",
    "rosterName": "Aaron Schweiger",
    "electionName": "Aaron Schweiger",
    "registrationNumber": "19421",
    "registryNameKey": "aaron e schweiger",
    "boardName": "Aaron Schweiger",
    "boardSourceUrl": "https://cfbreport.state.mn.us/pdf/bdinfo/agendas/2026_05_11_materials.pdf",
    "sourceLocator": "Enforcement report item 5: candidate committee name and registration; district from official registry and SOS",
    "identitySourceUrl": "https://www.lrl.mn.gov/legdb/fulldetail?ID=15656"
  },
  {
    "lrlId": "15664",
    "seat": "house:15A",
    "rosterName": "Bradley Hennen",
    "electionName": "Bradley L Hennen",
    "registrationNumber": "19455",
    "registryNameKey": "brad hennen",
    "boardName": "Brad Hennen",
    "boardSourceUrl": "https://cfbreport.state.mn.us/pdf/bdinfo/agendas/2026_11_04_materials.pdf",
    "sourceLocator": "Audit report Attachment A, printed page 6; LRL House index explicitly links Bradley and Brad",
    "identitySourceUrl": "https://www.lrl.mn.gov/legdb/fulldetail?ID=15664"
  },
  {
    "lrlId": "15687",
    "seat": "senate:13",
    "rosterName": "Jared J. Gapinski",
    "electionName": "Jared J. Gapinski",
    "registrationNumber": "19538",
    "registryNameKey": "jared gapinski",
    "boardName": "Jared Gapinski",
    "boardSourceUrl": "https://cfbreport.state.mn.us/pdf/bdinfo/agendas/2026_11_04_materials.pdf",
    "sourceLocator": "Audit report Attachment A, printed page 5",
    "identitySourceUrl": "https://www.lrl.mn.gov/legdb/fulldetail?ID=15687"
  },
  {
    "lrlId": "15688",
    "seat": "senate:15",
    "rosterName": "Braxton Seifert",
    "electionName": "Braxton John Seifert",
    "registrationNumber": "19367",
    "registryNameKey": "braxton j seifert",
    "boardName": "Braxton Seifert",
    "boardSourceUrl": "https://cfbreport.state.mn.us/pdf/bdinfo/agendas/2026_11_04_materials.pdf",
    "sourceLocator": "Audit report Attachment A, printed page 10; SOS full middle name",
    "identitySourceUrl": "https://www.lrl.mn.gov/legdb/fulldetail?ID=15688"
  },
  {
    "lrlId": "15689",
    "seat": "senate:21",
    "rosterName": "Christopher R. Knoll",
    "electionName": "Chris Knoll",
    "registrationNumber": "19370",
    "registryNameKey": "christopher robin knoll",
    "boardName": "Christopher Robin Knoll",
    "boardSourceUrl": "https://cfbreport.state.mn.us/pdf/bdinfo/agendas/2026_11_04_materials.pdf",
    "sourceLocator": "Audit report Attachment A, printed page 7; LRL explicitly links Christopher R. and Chris",
    "identitySourceUrl": "https://www.lrl.mn.gov/legdb/fulldetail?ID=15689"
  },
  {
    "lrlId": "15695",
    "seat": "senate:49",
    "rosterName": "Krishnan Subrahmanian",
    "electionName": "Krish Subrahmanian",
    "registrationNumber": "19368",
    "registryNameKey": "dr krishnan subrahmanian",
    "boardName": "Dr. Krishnan Subrahmanian",
    "boardSourceUrl": "https://cfbreport.state.mn.us/pdf/bdinfo/agendas/2026_11_04_materials.pdf",
    "sourceLocator": "Audit report Attachment A, printed page 10; LRL explicitly links Krishnan and Krish",
    "identitySourceUrl": "https://www.lrl.mn.gov/legdb/fulldetail?ID=15695"
  }
] as const);
type AliasRecord=(typeof REVIEWED_FINANCE_ALIASES)[number];
const aliasRun='46458817884:1';
export function financeAliasDiagnosticVerified(events:readonly {sha:string;value:unknown}[]):boolean{
  const rows=events.filter(e=>e.sha===FINANCE_ALIAS_EVENT_SHA);
  if(rows.length!==1)return false;
  const v=rows[0].value as any,d=v?.inventory?.identityGapDiagnostics;
  return v?.schemaVersion==='2027-preseason-finance-collection-v1'&&v?.session==='2027-2028'&&v?.state==='committed'&&v?.day==='2026-11-30'&&v?.runId===aliasRun&&
    v?.servingEligible===false&&v?.canonicalWriteAllowed===false&&v?.modelWeight===0&&
    v?.inventory?.rosterSha256===FINANCE_ROSTER_SHA&&v?.inventory?.registry?.bodySha256===FINANCE_ALIAS_REGISTRY_SHA&&
    v?.summary?.verifiedReports===21&&v?.summary?.failures===0&&
    d?.schemaVersion==='2027-preseason-finance-gap-diagnostics-v1'&&d?.diagnosticOnly===true&&Array.isArray(d.holds)&&d.holds.length===44&&
    REVIEWED_FINANCE_ALIASES.every(a=>{
      const found=d.holds.filter((h:any)=>h?.lrlId===a.lrlId);
      const h=found[0],r=h?.registrationLead;
      return found.length===1&&h.seat===a.seat&&h.cohort==='incoming'&&h.reason==='no_exact_name_and_district'&&h.exactNameSeatCount===0&&h.exactNameOtherSeatCount===0&&
        r?.status==='different_name_same_seat'&&r.active===true&&r.registryNameKey===a.registryNameKey&&r.registrationNumber===a.registrationNumber;
    });
}
export function matchFinanceRosterWithReviewedAliases(members:readonly FinanceMember[],registrations:readonly FinanceRegistration[],priorDiagnosticVerified:boolean){
  const base=matchFinanceRoster(members,registrations);
  const matches:Array<{member:FinanceMember;registration:FinanceRegistration;identityReview?:FinanceAliasProof}>=base.matches.map(m=>({...m}));
  if(!priorDiagnosticVerified)return {matches,gaps:base.gaps};
  const resolved=new Set<string>();
  for(const a of REVIEWED_FINANCE_ALIASES){
    const m=members.find(x=>x.lrlId===a.lrlId&&x.seat===a.seat&&x.name===a.rosterName&&x.electionName===a.electionName&&x.cohort==='incoming');
    if(!m||!base.gaps.some(g=>g.lrlId===a.lrlId&&g.reason==='no_exact_name_and_district'))continue;
    const rosterNames=new Set([cleanName(m.name),cleanName(m.electionName)]);
    // A new exact-name row anywhere, changed alias name/seat/registration,
    // termination, duplicate registration, or competing alias row holds.
    if(registrations.some(r=>rosterNames.has(r.nameKey)))continue;
    const sameAlias=registrations.filter(r=>r.nameKey===a.registryNameKey);
    const sameReg=registrations.filter(r=>r.registrationNumber===a.registrationNumber);
    if(sameAlias.length!==1||sameReg.length!==1||sameAlias[0]!==sameReg[0]||sameReg[0].seat!==a.seat||sameReg[0].terminatedOn!==null||
      matches.some(x=>x.registration.registrationNumber===a.registrationNumber)||
      members.some(x=>x.lrlId!==a.lrlId&&[cleanName(x.name),cleanName(x.electionName)].includes(a.registryNameKey)))continue;
    matches.push({member:m,registration:sameReg[0],identityReview:{kind:'reviewed_exact_registry_alias',sourceEventSha256:FINANCE_ALIAS_EVENT_SHA,
      sourceRunId:aliasRun,registryNameKey:a.registryNameKey,registrationNumber:a.registrationNumber,rosterName:a.rosterName,electionName:a.electionName,
      boardName:a.boardName,sourceLocator:a.sourceLocator,boardSourceUrl:a.boardSourceUrl,identitySourceUrl:a.identitySourceUrl,sourceReviewLimit:'browser_text_only_board_original_not_retained'}});
    resolved.add(a.lrlId);
  }
  return {matches,gaps:base.gaps.filter(g=>!resolved.has(g.lrlId))};
}
/** Only used for the six explicit aliases. First-page header must independently
 *  agree with the exact printed district, registration, and known name variant.
 *  No report schedule, incidental contact, or raw header enters the result. */
export function verifyReviewedAliasReportHeader(firstPage:string,member:FinanceMember,proof:FinanceAliasProof){
  const a=REVIEWED_FINANCE_ALIASES.find(x=>x.lrlId===member.lrlId&&x.seat===member.seat&&x.rosterName===member.name&&x.electionName===member.electionName&&
    x.registrationNumber===proof.registrationNumber&&x.registryNameKey===proof.registryNameKey);
  if(!a||proof.kind!=='reviewed_exact_registry_alias'||proof.sourceEventSha256!==FINANCE_ALIAS_EVENT_SHA||proof.sourceRunId!==aliasRun)return false;
  const header=firstPage.replace(/\u0000/g,'').split(/Committee\s+Transaction\s+Summary/i)[0].slice(0,12000);
  if(!/Report\s+of\s+Receipts\s+and\s+Expenditures\s+for\s+Principal\s+Campaign\s+Committee/i.test(header))return false;
  const regs=[...header.matchAll(/Registration\s+Number\s*:?\s*(\d{3,8})\b/gi)].map(x=>x[1]);
  const seats=[...header.matchAll(/\b(?:State\s+)?(House(?:\s+of\s+Representatives)?|Senate|Representative|Senator)\s+District\s*:?\s*0*([1-9]\d?)([AB]?)\b/gi)]
    .map(x=>(/house|representative/i.test(x[1])?'house:':'senate:')+Number(x[2])+x[3].toUpperCase());
  if(!regs.length||regs.some(v=>v!==a.registrationNumber)||!seats.length||seats.some(v=>v!==a.seat))return false;
  const normal=(s:string)=>' '+s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’.-]/g,'').replace(/[^a-z0-9]+/g,' ').trim()+' ';
  const names=[a.registryNameKey,a.rosterName,a.electionName,a.boardName];
  const headerKey=normal(header);
  return names.some(n=>{const parts=normal(n).trim().split(' ');return headerKey.includes(' '+parts.join(' ')+' ')||
    (parts.length>=2&&headerKey.includes(' '+[parts.at(-1),...parts.slice(0,-1)].join(' ')+' '));});
}

// Returning variants are an immutable, individually reviewed source manifest,
// not an alternative fuzzy/district-only matcher. The original filing header
// remains the actual retained official identity evidence.
export const FINANCE_RETURNING_REVIEW_SHA='2a724ea43f5f8f32349dfef5153be9329c32b06bb19a8049f52a16a5f4e341b1';
export const FINANCE_RETURNING_GAP_EVENT_SHA='598345a1fe84159096ab58d61e176c80f5220d977aa07ff946dd74061e7e9f0a';
export const FINANCE_RETURNING_GAP_RUN='46790871515:1';
const RETURNING_REVIEW_RUN='46911275773:1';
type ReturningReviewRecord=(typeof returningReview.records)[number];
export type ReturningFinanceAliasProof={
  kind:'reviewed_returning_registry_alias';
  sourceEventSha256:string;sourceRunId:string;manifestSha256:string;diagnosticRunId:string;
  registryNameKey:string;registrationNumber:string;rosterName:string;electionName:string;
  referenceReceiptSha256:string;
  sourceReviewLimit:'metadata_corroboration_original_identity_document_pending';
};
export type FinanceIdentityReview=FinanceAliasProof|ReturningFinanceAliasProof;
const returningReviewRecords:readonly ReturningReviewRecord[]=returningReview.records;
function returningManifestVerified(){
  return createHash('sha256').update(JSON.stringify(returningReview)).digest('hex')===FINANCE_RETURNING_REVIEW_SHA&&
    returningReview.roster.sha256===FINANCE_ROSTER_SHA&&returningReview.roster.priorGapEvent.eventSha256===FINANCE_RETURNING_GAP_EVENT_SHA&&
    returningReview.roster.priorGapEvent.runId+':'+returningReview.roster.priorGapEvent.attempt===FINANCE_RETURNING_GAP_RUN&&
    returningReview.diagnostic.runId+':1'===RETURNING_REVIEW_RUN&&returningReview.status.reviewOnly===true&&returningReview.status.admitted===false&&
    returningReviewRecords.length===38&&new Set(returningReviewRecords.map(a=>a.lrlId)).size===38&&
    new Set(returningReviewRecords.map(a=>a.registrationNumber)).size===38;
}
export function financeReturningDiagnosticVerified(events:readonly {sha:string;value:unknown}[]):boolean{
  if(!returningManifestVerified())return false;
  const rows=events.filter(e=>e.sha===FINANCE_RETURNING_GAP_EVENT_SHA);
  if(rows.length!==1)return false;
  const v=rows[0].value as any,g=v?.inventory?.gaps,c=v?.inventory?.crosswalk;
  return v?.schemaVersion==='2027-preseason-finance-collection-v1'&&v?.session==='2027-2028'&&v?.state==='committed'&&
    v?.day==='2026-12-01'&&v?.runId===FINANCE_RETURNING_GAP_RUN&&v?.servingEligible===false&&v?.canonicalWriteAllowed===false&&v?.modelWeight===0&&
    v?.summary?.verifiedReports===16&&v?.summary?.failures===2&&v?.summary?.mode==='--archive'&&
    v?.inventory?.rosterSha256===FINANCE_ROSTER_SHA&&v?.inventory?.registry?.bodySha256==='5931a541d19f6f6fa8fe93a472543f03d59d884509bd10b1fce17340cfe03c77'&&
    v?.inventory?.matched?.incoming===51&&v?.inventory?.matched?.returning===112&&Array.isArray(g)&&g.length===38&&Array.isArray(c)&&c.length===163&&
    returningReviewRecords.every(a=>{
      const h=g.filter((x:any)=>x?.lrlId===a.lrlId);
      return h.length===1&&h[0].seat===a.seat&&h[0].cohort==='returning'&&h[0].reason==='no_exact_name_and_district'&&
        !c.some((x:any)=>x?.lrlId===a.lrlId||x?.registrationNumber===a.registrationNumber);
    });
}
function returningNames(a:ReturningReviewRecord){
  // All literal name forms are tied to this one LRL identity and exact
  // registration. Parenthetical nicknames in the documented source can be
  // omitted in the printed legal-name field. No initials/suffix guesses.
  const names=[a.rosterName,a.electionName,a.registryNameKey,a.independentEvidence.octoberBulk.candidateName,
    a.independentEvidence.boardAudit?.name??''];
  return new Set(names.flatMap(n=>[cleanName(n),cleanName(n.replace(/\([^)]*\)/g,' '))]).filter(Boolean));
}
function reviewedReturningMember(a:ReturningReviewRecord,m:FinanceMember){
  return m.cohort==='returning'&&m.lrlId===a.lrlId&&m.seat===a.seat&&m.name===a.rosterName&&m.electionName===a.electionName;
}
function returningProof(a:ReturningReviewRecord):ReturningFinanceAliasProof{
  return {kind:'reviewed_returning_registry_alias',sourceEventSha256:FINANCE_RETURNING_GAP_EVENT_SHA,sourceRunId:FINANCE_RETURNING_GAP_RUN,
    manifestSha256:FINANCE_RETURNING_REVIEW_SHA,diagnosticRunId:RETURNING_REVIEW_RUN,registryNameKey:a.registryNameKey,
    registrationNumber:a.registrationNumber,rosterName:a.rosterName,electionName:a.electionName,
    referenceReceiptSha256:a.referenceReceipt.bodySha256,sourceReviewLimit:'metadata_corroboration_original_identity_document_pending'};
}
function returningProofRecord(member:FinanceMember,proof:ReturningFinanceAliasProof){
  if(!returningManifestVerified())return undefined;
  const a=returningReviewRecords.find(a=>reviewedReturningMember(a,member));
  if(!a)return undefined;
  const expected=returningProof(a);
  return (Object.keys(expected) as (keyof ReturningFinanceAliasProof)[]).every(k=>proof[k]===expected[k])?a:undefined;
}
export function matchFinanceRosterWithReturningReview(members:readonly FinanceMember[],registrations:readonly FinanceRegistration[],incomingDiagnosticVerified:boolean,returningDiagnosticVerified:boolean){
  const base=matchFinanceRosterWithReviewedAliases(members,registrations,incomingDiagnosticVerified);
  const matches:Array<{member:FinanceMember;registration:FinanceRegistration;identityReview?:FinanceIdentityReview}>=base.matches.map(x=>({...x}));
  if(!returningDiagnosticVerified||!returningManifestVerified())return {matches,gaps:base.gaps};
  const ids=new Set(returningReviewRecords.map(a=>a.lrlId));
  // A reviewed target must not silently become an ordinary exact-name match
  // if a live registration changes after its reviewed source snapshot.
  const accepted=matches.filter(x=>!ids.has(x.member.lrlId));
  const gaps=base.gaps.filter(g=>!ids.has(g.lrlId));
  for(const a of returningReviewRecords){
    const m=members.find(m=>m.lrlId===a.lrlId);
    if(!m)continue;
    const names=returningNames(a),exactReg=registrations.filter(r=>r.registrationNumber===a.registrationNumber);
    const prior=a.independentEvidence.excludedFormerRegistration;
    const competing=registrations.filter(r=>r.registrationNumber!==a.registrationNumber&&names.has(r.nameKey)&&
      !(prior&&r.registrationNumber===prior.registrationNumber&&r.seat===prior.seat&&
        r.nameKey===cleanName(a.independentEvidence.octoberBulk.candidateName)));
    // Former House committees can be excluded ONLY by the two documented
    // exact IDs, office and former name; every other competing row holds.
    if(!reviewedReturningMember(a,m)||exactReg.length!==1||exactReg[0].seat!==a.seat||
      exactReg[0].nameKey!==a.registryNameKey||exactReg[0].registeredOn!==a.registeredOn||exactReg[0].terminatedOn!==null||
      competing.length||accepted.some(x=>x.registration.registrationNumber===a.registrationNumber)||
      members.some(other=>other.lrlId!==a.lrlId&&[cleanName(other.name),cleanName(other.electionName)].some(n=>names.has(n)))||
      registrations.some(r=>prior&&r.registrationNumber===prior.registrationNumber&&
        (r.seat!==prior.seat||r.nameKey!==cleanName(a.independentEvidence.octoberBulk.candidateName)))){
      gaps.push({lrlId:m.lrlId,seat:m.seat,cohort:m.cohort,reason:'reviewed_returning_registry_changed'});continue;
    }
    accepted.push({member:m,registration:exactReg[0],identityReview:returningProof(a)});
  }
  return {matches:accepted,gaps};
}
export function verifyReviewedReturningReference(member:FinanceMember,proof:ReturningFinanceAliasProof,reference:CfbReportViewerReference){
  const a=returningProofRecord(member,proof);
  if(!a)return false;
  const expected=a.reference;
  return reference.filingYear===expected.filingYear&&reference.reportName===expected.reportName&&reference.year===expected.year&&
    reference.type===expected.type&&reference.period===expected.period&&reference.se===expected.se&&
    reference.registrationNumber===expected.registrationNumber&&reference.amendment===expected.amendment;
}
export function verifyReviewedReturningReportHeader(firstPage:string,member:FinanceMember,proof:ReturningFinanceAliasProof){
  const a=returningProofRecord(member,proof);
  if(!a)return false;
  const h=firstPage.replace(/\u0000/g,'').split(/\f|Committee\s+Transaction\s+Summary/i)[0].slice(0,12000);
  if(!/Report\s+of\s+Receipts\s+and\s+Expenditures\s+for\s+Principal\s+Campaign\s+Committee/i.test(h))return false;
  // Require the labeled candidate and office fields, not incidental names
  // or committee-address strings elsewhere on the page.
  const names=[...h.matchAll(/^[ \t]*Candidate[ \t]+Name[ \t]*:[ \t]*([^\r\n]+)$/gim)];
  const offices=[...h.matchAll(/^[ \t]*Office[ \t]+and[ \t]+District[ \t]*:[ \t]*([^\r\n]+)$/gim)];
  const regs=[...h.matchAll(/\bRegistration\s+Number\s*:\s*(\d{3,8})\b/gi)];
  if(names.length!==1||offices.length!==1||!regs.length||regs.some(x=>x[1]!==a.registrationNumber)||
    !returningNames(a).has(cleanName(names[0][1])))return false;
  const o=/^(?:State\s+)?(House(?:\s+of\s+Representatives)?|Senate|Representative|Senator)\s+District\s*:?\s*0*([1-9]\d?)([AB]?)$/i.exec(offices[0][1].trim());
  if(!o)return false;
  const s=(/house|representative/i.test(o[1])?'house:':'senate:')+Number(o[2])+o[3].toUpperCase();
  return s===a.seat;
}
function exactReviewedReturningReceipt(v:any){
  const a=returningReviewRecords.find(a=>a.lrlId===v?.lrlId);
  if(!a)return false;
  const m:FinanceMember={lrlId:v.lrlId,seat:v.seat,cohort:v.cohort,name:a.rosterName,electionName:a.electionName};
  const p=v.identityReview as ReturningFinanceAliasProof&{originalReportHeaderIdentityVerified?:boolean};
  return !!p&&p.kind==='reviewed_returning_registry_alias'&&p.originalReportHeaderIdentityVerified===true&&
    v.registrationNumber===a.registrationNumber&&verifyReviewedReturningReference(m,p,v.reference);
}

export function currentFinanceReference(raw:unknown,registration:string){
  return selectCurrentFinanceReference(parseCfbCurrentReportGrid(raw).references,registration);
}
export function selectCurrentFinanceReference(references:readonly CfbReportViewerReference[],registration:string){
  const refs=references.filter(r=>r.registrationNumber===registration&&r.filingYear===2026&&['26','2026'].includes(r.year)&&r.type==='pcc');
  // The Board currently advertises its 2026 pre-general list. Do not assume
  // every report on it is the latest version, or silently skip a later report.
  const pre=refs.filter(r=>/pre[\s-]*general/i.test(r.reportName));
  if(!pre.length)return {reference:null,reason:'no_2026_pre_general_reference'};
  if(refs.some(r=>/post[\s-]*general|year[\s-]*end|final|termination/i.test(r.reportName)))return {reference:null,reason:'later_or_final_report_requires_review'};
  if(new Set(pre.map(r=>[r.year,r.type,r.period,r.se].join('|'))).size!==1)return {reference:null,reason:'ambiguous_pre_general_period'};
  const selected=[...pre].sort((a,b)=>b.amendment-a.amendment);
  if(!Number.isInteger(selected[0].amendment)||selected[0].amendment<0||selected[0].amendment>100||!/^[-a-zA-Z0-9]{1,12}$/.test(selected[0].period)||!/^[-a-zA-Z0-9]{1,12}$/.test(selected[0].se))return {reference:null,reason:'invalid_reference'};
  return {reference:selected[0],reason:null};
}
export function selectFinancePilot<T extends {member:FinanceMember;identityReview?:FinanceIdentityReview}>(rows:readonly T[],prior:ReadonlySet<string>=new Set(),limits:{incoming:number;returning:number}=FINANCE_LIMITS){
  // Drain the existing exact-match returning queue first. Keep the prior
  // deterministic numeric ordering inside each class and all cohort caps.
  const fresh=rows.filter(r=>!prior.has(r.member.lrlId)).sort((a,b)=>Number(a.identityReview?.kind==='reviewed_returning_registry_alias')-Number(b.identityReview?.kind==='reviewed_returning_registry_alias')||Number(a.member.lrlId)-Number(b.member.lrlId));
  return [...fresh.filter(r=>r.member.cohort==='incoming').slice(0,limits.incoming),...fresh.filter(r=>r.member.cohort==='returning').slice(0,limits.returning)];
}
function reportDate(s:string){
  let m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());if(m)return day(m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'));
  const d=new Date(s.trim()+' 00:00:00 UTC');return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):null;
}
export function reviewFinanceSummary(text:string,reference:CfbReportViewerReference,observedAt:string){
  const t=text.replace(/\u0000/g,'');const flat=t.slice(0,14000).replace(/\s+/g,' ');
  if(!/Report\s+of\s+Receipts\s+and\s+Expenditures\s+for\s+Principal\s+Campaign\s+Committee/i.test(flat))throw Error('Official candidate report heading absent');
  const reg=flat.match(/Registration\s+Number\s*:?\s*(\d{3,8})\b/i)?.[1];
  const period=flat.match(/Period\s+Covered\s*:?\s*(\d{1,2}\/\d{1,2}\/\d{4})\s+through\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
  const received=flat.match(/Received\s+by\s+the\s+Board\s*:?\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{4})/i);
  const start=period?reportDate(period[1]):null,end=period?reportDate(period[2]):null,filed=received?reportDate(received[1]):null;
  if(reg!==reference.registrationNumber||!start||end!=='2026-10-19'||!filed||start>end||filed<end||filed>observedAt.slice(0,10))throw Error('Candidate report identity/coverage/receipt date unverified');
  const pos=t.search(/Committee\s+Transaction\s+Summary/i);if(pos<0)throw Error('Official summary not found');
  const block=t.slice(pos,pos+11500).split(/\r?\n/);
  function cells(re:RegExp){
    const lines=block.filter(l=>re.test(l));if(lines.length!==1)return null;
    const amounts=[...lines[0].matchAll(/(?<![\w.])(-?\$?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?!\d)/g)].map(m=>Number(m[1].replace(/[$,\s]/g,''))*100).map(Math.round);
    return amounts.length&&amounts.length<=3&&amounts.every(Number.isSafeInteger)?amounts:null;
  }
  const receiptCells=cells(/\btotal\s+receipts\b/i),disbursementCells=cells(/\btotal\s+expenditures\s+and\s+disbursements\b/i),balanceCells=cells(/\bending\s+cash\s+balance\b/i),loanCells=cells(/\btotal\s+outstanding\s+balance\s+of\s+all\s+loans\b/i);
  const total=(a:number[]|null)=>a?.length===3&&a[0]+a[1]===a[2]?a[2]:null;
  return {registrationNumber:reg,reportUrl:cfbReportViewerUrl(reference),coverageStartOn:start,coverageEndOn:end,boardReceivedOn:filed,receiptCellsCents:receiptCells,disbursementCellsCents:disbursementCells,endingCashCellsCents:balanceCells,outstandingLoanCellsCents:loanCells,totalReceiptsCents:total(receiptCells),totalDisbursementsCents:total(disbursementCells),endingCashBalanceCents:balanceCells?.length===1?balanceCells[0]:null,outstandingLoanBalanceCents:loanCells?.length===1?loanCells[0]:null,aggregateScope:'printed_report_summary_not_transaction_reconciliation',exactHistoricalPublicBy:null};
}


/** #1693: two exact rejected report versions, independently retrieved in
 *  keyless run 46909010717. No general repeat-attempt authorization. */
export const FINANCE_HEADER_RETRY_EVENT_SHA='598345a1fe84159096ab58d61e176c80f5220d977aa07ff946dd74061e7e9f0a';
export const FINANCE_HEADER_RETRY_RUN='46790871515:1';
export const FINANCE_HEADER_RETRY_MARKER='VOTEPREDICT_2027_CFB_REVIEWED_HEADER_RETRY_20261202';
const HEADER_RETRY_TARGETS=Object.freeze([
  {lrlId:'15656',seat:'house:3B',registrationNumber:'19421',amendment:1,reportName:'2026 Pre-General Report - Amendment #1',registryNameKey:'aaron e schweiger',candidateName:'Schweiger, Aaron E',bodySha256:'856b8d368284cfe143c7cbaed739f30c3d61a6b63d36052833e51a4ba80588ac',bodyBytes:55464,boardReceivedOn:'2026-10-30'},
  {lrlId:'15664',seat:'house:15A',registrationNumber:'19455',amendment:0,reportName:'2026 Pre-General Report',registryNameKey:'brad hennen',candidateName:'Hennen, Brad',bodySha256:'dc40286f6bc30fe7993ef5e1f6866619ead14081d966d35de2d195d3ff63ff73',bodyBytes:25495,boardReceivedOn:'2026-10-23'},
] as const);
export const FINANCE_HEADER_RETRY_IDS=Object.freeze(HEADER_RETRY_TARGETS.map(t=>t.lrlId));
export function financeHeaderRetryTarget(id:string){return HEADER_RETRY_TARGETS.find(t=>t.lrlId===id);}
// Exact returning-only reconciliation, bound to the two December 4 holds and
// the official originals retrieved by the keyless diagnostic 47475191433:1.
export const FINANCE_RETURNING_HEADER_RETRY_EVENT_SHA='993a28e33cf7e7ec0a2b0ea8056b6fac694373ee7c1c7401b4a20419766e6bf2';
export const FINANCE_RETURNING_HEADER_RETRY_RUN='47425177163:1';
export const FINANCE_RETURNING_HEADER_RETRY_MARKER='VOTEPREDICT_2027_CFB_REVIEWED_RETURNING_HEADER_RETRY_20261204';
const RETURNING_HEADER_RETRY_TARGETS=Object.freeze([
  {lrlId:'15366',seat:'house:24A',registrationNumber:'17093',amendment:0,reportName:'2026 Pre-General Report',registryNameKey:'quam duane r jr',candidateName:'Quam,Duane R',bodySha256:'6bd3b5f6aeea8cd97821b568471f2225df264660a435ae7e241e6dd09e67e845',bodyBytes:22487,boardReceivedOn:'2026-10-21'},
  {lrlId:'15428',seat:'house:9A',registrationNumber:'17735',amendment:0,reportName:'2026 Pre-General Report',registryNameKey:'backer jeff w jr',candidateName:'Backer,Jeff W',bodySha256:'b9899cc1d8c67c43f02b7b9f02162b072d025356bd6fd57e925974e2fb5ca44f',bodyBytes:31186,boardReceivedOn:'2026-10-26'},
] as const);
export const FINANCE_RETURNING_HEADER_RETRY_IDS=Object.freeze(RETURNING_HEADER_RETRY_TARGETS.map(t=>t.lrlId));
export function financeReturningHeaderRetryTarget(id:string){return RETURNING_HEADER_RETRY_TARGETS.find(t=>t.lrlId===id);}
export function financeAnyHeaderRetryTarget(id:string){return financeHeaderRetryTarget(id)??financeReturningHeaderRetryTarget(id);}
export function financeHeaderRetryGroup(ids:unknown){
  const same=(expected:readonly string[])=>Array.isArray(ids)&&ids.length===expected.length&&new Set(ids).size===expected.length&&expected.every(id=>ids.includes(id));
  if(same(FINANCE_HEADER_RETRY_IDS))return {cohort:'incoming' as const,priorEventSha256:FINANCE_HEADER_RETRY_EVENT_SHA,priorRunId:FINANCE_HEADER_RETRY_RUN,diagnosticRunId:'46909010717:1',priorDay:'2026-12-01'};
  if(same(FINANCE_RETURNING_HEADER_RETRY_IDS))return {cohort:'returning' as const,priorEventSha256:FINANCE_RETURNING_HEADER_RETRY_EVENT_SHA,priorRunId:FINANCE_RETURNING_HEADER_RETRY_RUN,diagnosticRunId:'47475191433:1',priorDay:'2026-12-04'};
  return undefined;
}
function headerRetryGroupForId(id:string){
  return financeHeaderRetryTarget(id)?financeHeaderRetryGroup(FINANCE_HEADER_RETRY_IDS):financeReturningHeaderRetryTarget(id)?financeHeaderRetryGroup(FINANCE_RETURNING_HEADER_RETRY_IDS):undefined;
}
export function financeHeaderRetryReference(id:string,ref:unknown){
  const t=financeAnyHeaderRetryTarget(id),r=ref as CfbReportViewerReference|undefined;
  return !!t&&!!r&&r.filingYear===2026&&r.year==='26'&&r.type==='pcc'&&r.period==='E'&&r.se==='0'&&r.registrationNumber===t.registrationNumber&&r.amendment===t.amendment&&r.reportName===t.reportName;
}
export function financeHeaderRetryOriginal(id:string,header:string,receipt:{bodySha256:string;bodyBytes:number},boardReceivedOn:string){
  const t=financeAnyHeaderRetryTarget(id);
  if(!t||receipt.bodySha256!==t.bodySha256||receipt.bodyBytes!==t.bodyBytes||boardReceivedOn!==t.boardReceivedOn)return false;
  if(financeReturningHeaderRetryTarget(id)){
    const h=header.replace(/\u0000/g,'').split(/\f|Committee\s+Transaction\s+Summary/i)[0].slice(0,12000);
    const names=[...h.matchAll(/^[ \t]*Candidate[ \t]+Name[ \t]*:[ \t]*([^\r\n]+)$/gim)];
    const offices=[...h.matchAll(/^[ \t]*Office[ \t]+and[ \t]+District[ \t]*:[ \t]*([^\r\n]+)$/gim)];
    const regs=[...h.matchAll(/\bRegistration\s+Number\s*:\s*(\d{3,8})\b/gi)];
    return /Report\s+of\s+Receipts\s+and\s+Expenditures\s+for\s+Principal\s+Campaign\s+Committee/i.test(h)&&
      names.length===1&&cleanName(names[0][1])===cleanName(t.candidateName)&&offices.length===1&&
      offices[0][1].trim().replace(/\s+/g,' ')==='House of Representatives District '+t.seat.split(':')[1]&&
      regs.length>0&&regs.every(x=>x[1]===t.registrationNumber);
  }
  // Require the exact labeled candidate and office rows, rather than a name
  // incidentally printed elsewhere; source bytes must also match the review.
  const h=header.replace(/\u0000/g,'').split(/Committee\s+Transaction\s+Summary/i)[0].slice(0,12000);
  const names=[...h.matchAll(/^\s*Candidate\s+Name\s*:\s*([^\r\n]+)$/gim)];
  const seats=[...h.matchAll(/^\s*Office\s+and\s+District\s*:\s*([^\r\n]+)$/gim)];
  return names.length===1&&cleanName(names[0][1])===cleanName(t.candidateName)&&seats.length===1&&seats[0][1].trim().replace(/\s+/g,' ')==='House of Representatives District '+t.seat.split(':')[1];
}
export function financeHeaderRetryReceipt(id:string){
  const t=financeAnyHeaderRetryTarget(id),g=headerRetryGroupForId(id);if(!t||!g)throw Error('finance_header_retry_target');
  return {priorEventSha256:g.priorEventSha256,priorRunId:g.priorRunId,diagnosticRunId:g.diagnosticRunId,bodySha256:t.bodySha256,bodyBytes:t.bodyBytes};
}
function exactHeaderHold(event:{sha:string;value:unknown},id:string){
  const v=event.value as any,t=financeAnyHeaderRetryTarget(id),g=headerRetryGroupForId(id);
  if(!t||!g||event.sha!==g.priorEventSha256||v.runId!==g.priorRunId||v.day!==g.priorDay)return false;
  const matches=v.failures.filter((x:any)=>x.lrlId===id);
  return matches.length===1&&matches[0].reason==='finance_reviewed_alias_report_header_hold'&&matches[0].cohort===g.cohort&&matches[0].seat===t.seat&&matches[0].registrationNumber===t.registrationNumber&&financeHeaderRetryReference(id,matches[0].reference);
}
function exactHeaderRetryReport(v:any){
  const t=financeAnyHeaderRetryTarget(v.lrlId),p=v.headerRetry,g=headerRetryGroupForId(v.lrlId);
  return !!t&&!!g&&v.cohort===g.cohort&&v.seat===t.seat&&v.registrationNumber===t.registrationNumber&&financeHeaderRetryReference(v.lrlId,v.reference)&&
    p?.priorEventSha256===g.priorEventSha256&&p?.priorRunId===g.priorRunId&&p?.diagnosticRunId===g.diagnosticRunId&&p?.bodySha256===t.bodySha256&&p?.bodyBytes===t.bodyBytes&&
    v.sourceReceipt?.bodySha256===t.bodySha256&&v.sourceReceipt?.bodyBytes===t.bodyBytes&&v.summary?.boardReceivedOn===t.boardReceivedOn&&v.summary?.coverageEndOn==='2026-10-19'&&Number.isSafeInteger(v.summary?.totalReceiptsCents)&&
    (g.cohort==='returning'?exactReviewedReturningReceipt(v)&&v.identityReview?.registryNameKey===t.registryNameKey:
    v.identityReview?.kind==='reviewed_exact_registry_alias'&&v.identityReview?.sourceEventSha256===FINANCE_ALIAS_EVENT_SHA&&v.identityReview?.sourceRunId===aliasRun&&v.identityReview?.registryNameKey===t.registryNameKey&&v.identityReview?.registrationNumber===t.registrationNumber&&v.identityReview?.originalReportHeaderIdentityVerified===true);
}

type PriorReport={sha:string;value:unknown;sourceVerified:boolean};
type PriorEvent={sha:string;value:unknown};
type FinanceHistoryMember={lrlId:string;seat:string;cohort:'incoming'|'returning'};
/** Validate append-only collection ledger before using it as an exclusion list.
 *  A failed attempt is a review hold, not evidence of a missing report. */
export function financeCollectionHistory(members:readonly FinanceHistoryMember[],reports:readonly PriorReport[],events:readonly PriorEvent[],today:string){
  if(!day(today)||reports.length>201||events.length>201)throw Error('finance_history_scope');
  const roster=new Map(members.map(m=>[m.lrlId,m]));
  const attempted=new Set<string>(),archived=new Set<string>(),days=new Set<string>(),runIds=new Set<string>();
  const verifiedHashes:string[]=[];
  const dayCounts=new Map<string,number>();
  const member=(v:any)=>{
    const m=roster.get(v?.lrlId);
    if(!m||m.seat!==v.seat||m.cohort!==v.cohort||!/^\d{3,8}$/.test(v.registrationNumber??''))throw Error('finance_history_identity');
    return m.lrlId;
  };
  const common=(r:{sha:string;value:unknown})=>{
    const v=r.value as any;
    if(!/^[a-f0-9]{64}$/.test(r.sha)||!v||v.session!=='2027-2028'||v.servingEligible!==false||v.canonicalWriteAllowed!==false||v.modelWeight!==0)throw Error('finance_history_provenance');
    verifiedHashes.push(r.sha);return v;
  };
  const byRun=new Map<string,string[]>(),reportById=new Map<string,any>();
  const reviewedHeaderHolds=new Set<string>();
  for(const r of reports){
    const v=common(r),id=member(v);
    if(!r.sourceVerified||v.schemaVersion!=='2027-preseason-finance-report-review-v1'||v.rosterSha256!==FINANCE_ROSTER_SHA||
      v.rosterStatus!=='projected_not_activation_verified'||v.rawBodyRetained!==true||v.reviewRequired!==true||
      !/^\d{1,20}:1$/.test(v.runId)||archived.has(id)||v.reference?.registrationNumber!==v.registrationNumber||
      v.summary?.registrationNumber!==v.registrationNumber||v.reference?.filingYear!==2026||
      !/^[a-f0-9]{64}$/.test(v.sourceReceipt?.bodySha256??'')||!Number.isSafeInteger(v.sourceReceipt?.bodyBytes)||
      v.sourceReceipt.bodyBytes<300||v.sourceReceipt.bodyBytes>FINANCE_LIMITS.maxPdfBytes)throw Error('finance_history_report');
    if(v.headerRetry!==undefined&&!exactHeaderRetryReport(v))throw Error('finance_history_header_retry_report');
    if(returningReviewRecords.some(a=>a.lrlId===id)||v.identityReview?.kind==='reviewed_returning_registry_alias'){
      if(!exactReviewedReturningReceipt(v))throw Error('finance_history_returning_review_report');
    }
    reportById.set(id,v);
    archived.add(id);byRun.set(v.runId,[...(byRun.get(v.runId)??[]),id]);
  }
  const add=(id:string)=>{if(attempted.has(id))throw Error('finance_history_duplicate_attempt');attempted.add(id);};
  for(const r of [...events].sort((a,b)=>String((a.value as any)?.day??'').localeCompare(String((b.value as any)?.day??''))||String((a.value as any)?.runId??'').split(':')[0].padStart(20,'0').localeCompare(String((b.value as any)?.runId??'').split(':')[0].padStart(20,'0')))){
    const v=common(r),d=day(v.day);
    if(v.schemaVersion!=='2027-preseason-finance-collection-v1'||v.state!=='committed'||!d||d>today||
      !/^\d{1,20}:1$/.test(v.runId)||runIds.has(v.runId)||
      v.inventory?.rosterSha256!==FINANCE_ROSTER_SHA||v.summary?.mode!=='--archive'||
      v.summary?.canonicalWrites!==0||v.summary?.modelChanges!==0||
      !Array.isArray(v.failures)||!Array.isArray(v.inventory?.referenceGaps))throw Error('finance_history_event');
    const limits=financeBatchLimits(v.inventory.limitPolicy,d);
    const count=dayCounts.get(d)??0;
    if(count>=limits.batchesPerDay)throw Error('finance_history_event');
    dayCounts.set(d,count+1);
    days.add(d);runIds.add(v.runId);
    const collected=byRun.get(v.runId)??[];
    const counts=v.summary.selected;
    if(v.summary.verifiedReports!==collected.length||v.summary.failures!==v.failures.length||
      !Number.isInteger(counts?.incoming)||!Number.isInteger(counts?.returning)||
      counts.incoming<0||counts.incoming>limits.incoming||counts.returning<0||counts.returning>limits.returning||
      counts.incoming+counts.returning!==collected.length+v.failures.length)throw Error('finance_history_event_counts');
    const selectedIds=[...collected,...v.failures.map(member)];
    if(selectedIds.filter(id=>roster.get(id)?.cohort==='incoming').length!==counts.incoming)throw Error('finance_history_cohort');
    const holds=v.inventory.referenceGaps.map(member) as string[];
    if(v.failures.some((x:any)=>typeof x.reason!=='string'||!x.reason)||v.inventory.referenceGaps.some((x:any)=>typeof x.reason!=='string'||!x.reason)||
      [...selectedIds,...holds].filter(id=>roster.get(id)?.cohort==='incoming').length>limits.incoming||
      [...selectedIds,...holds].filter(id=>roster.get(id)?.cohort==='returning').length>limits.returning)throw Error('finance_history_holds');
    const retryIds:unknown=v.inventory.reviewedHeaderRetryIds??[];
    const retryGroup=financeHeaderRetryGroup(retryIds);
    if(!Array.isArray(retryIds)||new Set(retryIds).size!==retryIds.length||
      (retryIds.length!==0&&!retryGroup)||
      (retryGroup?.cohort==='returning'&&v.inventory.limitPolicy!==FINANCE_RETURNING_POLICY)||
      retryIds.some(id=>typeof id!=='string'||!reviewedHeaderHolds.has(id)||!attempted.has(id)||!collected.includes(id)||!exactHeaderRetryReport(reportById.get(id))))throw Error('finance_history_header_retry_event');
    for(const id of collected)if((reportById.get(id).headerRetry!==undefined)!==retryIds.includes(id))throw Error('finance_history_header_retry_binding');
    for(const id of [...selectedIds,...holds]){
      if(retryIds.includes(id)){reviewedHeaderHolds.delete(id);continue;}
      add(id);
      if(exactHeaderHold(r,id))reviewedHeaderHolds.add(id);
    }
  }
  if([...byRun.keys()].some(id=>!runIds.has(id))||new Set(verifiedHashes).size!==verifiedHashes.length)throw Error('finance_history_unbound');
  return {attempted,archived,days,dayCounts,headerRetryEligible:new Set([...reviewedHeaderHolds].filter(id=>!archived.has(id))),committedBatches:events.length,aliasDiagnosticVerified:financeAliasDiagnosticVerified(events),returningDiagnosticVerified:financeReturningDiagnosticVerified(events),fingerprint:createHash('sha256').update(verifiedHashes.sort().join('\n')).digest('hex')};
}

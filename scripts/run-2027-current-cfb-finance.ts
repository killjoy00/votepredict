import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {Pool,type PoolClient} from 'pg';
import {financeRoster,parseFinanceRegistry,currentFinanceReference,selectFinancePilot,reviewFinanceSummary,FINANCE_LIMITS,FINANCE_ROSTER_SHA,FINANCE_RECEIPT_TYPE,FINANCE_EVENT_TYPE,FINANCE_MARKER,FINANCE_EXPANSION_MARKER,FINANCE_HEADER_RETRY_MARKER,FINANCE_HEADER_RETRY_IDS,FINANCE_RETURNING_HEADER_RETRY_IDS,FINANCE_RETURNING_HEADER_RETRY_MARKER,financeAnyHeaderRetryTarget,financeHeaderRetryReference,financeHeaderRetryOriginal,financeHeaderRetryReceipt,financeCollectionHistory,financeBatchLimits,FINANCE_RETURNING_POLICY,FINANCE_RETURNING_POLICY_START,financeSourceMustStop} from '../src/evidence/2027-current-cfb-finance.js';
import {cfbReportViewerUrl} from '../src/evidence/cfb-current-report-acquisition.js';
import {cfbCandidateReportsTabForm,parseCfbCandidateReportsTabResponse} from '../src/evidence/cfb-candidate-report-history.js';
import {selectCurrentFinanceReference,financeIdentityGapDiagnostics,matchFinanceRosterWithReturningReview,verifyReviewedAliasReportHeader,verifyReviewedReturningReportHeader,verifyReviewedReturningReference,type FinanceIdentityReview,type FinanceMember,type FinanceRegistration} from '../src/evidence/2027-current-cfb-finance.js';
import type {CfbReportViewerReference} from '../src/evidence/cfb-report-pdf-proof.js';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {assertArchiveConnection,withRestrictedArchiveTransaction,ARCHIVE_OWNER,ARCHIVE_ROLE,ARCHIVE_PROJECT} from '../src/operations/2027-preseason-existing-neon-archive.js';
import {storeBlob} from '../src/operations/2027-daily-collection.js';
import {FINANCE_DETAIL_V2_TYPE,FINANCE_DETAIL_TYPE} from '../src/evidence/2027-cfb-exact-original-summary.js';
import {isDeepStrictEqual} from 'node:util';
const read=(n:string)=>readFileSync('docs/evaluation/source-proof/'+n,'utf8');
const members=financeRoster(read('2027-preseason-roster-20261126.json'),JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json')));
const API='https://register.cfb.mn.gov/reports/api/',APP='https://register.cfb.mn.gov/reports/current-lists/';
const hash=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const started=Date.now();let requests=0,bytes=0;let stage='initialization';
async function bounded(url:string,limit:number,init:RequestInit={}){
  if(requests>=FINANCE_LIMITS.requests||bytes>=FINANCE_LIMITS.maxBytes||Date.now()-started>=FINANCE_LIMITS.runMs)throw Error('finance_budget_exhausted');
  const target=new URL(url);if(target.protocol!=='https:'||!['register.cfb.mn.gov','cfb.mn.gov','www.cfb.mn.gov'].includes(target.hostname)||target.username||target.password||target.port)throw Error('finance_source_url_rejected');
  const send=async (u:string)=>{
    if(requests>=FINANCE_LIMITS.requests||Date.now()-started>=FINANCE_LIMITS.runMs)throw Error('finance_budget_exhausted');
    requests++;
    try{return await fetch(u,{...init,redirect:'manual',signal:AbortSignal.timeout(Math.min(20000,Math.max(1,FINANCE_LIMITS.runMs-(Date.now()-started)))),headers:{'user-agent':'VotePredict/2.0 bounded current candidate finance archive',...(init.headers as Record<string,string>|undefined)}});}
    catch(e){throw Error(/abort|timeout/i.test(e instanceof Error?e.message:'')?'finance_source_timeout':'finance_source_transport');}
  };
  let final=url,r=await send(url);
  if([301,302,303,307,308].includes(r.status)){
    const location=r.headers.get('location');await r.body?.cancel().catch(()=>{});
    if(!location)throw Error('finance_redirect_missing_location');
    const next=new URL(location,url);
    // The public legacy app has an official same-origin canonical route.
    // Permit only that specific observed app redirect, not arbitrary API or PDF redirects.
    if(url!==APP||init.method==='POST'||next.origin!=='https://register.cfb.mn.gov'||
      next.pathname.replace(/\/+$/,'')!=='/reports-and-data/searches-and-lists/other-reports-and-lists/current-lists'||
      next.searchParams.get('_uri')!=='reports/current-lists/'||[...next.searchParams.keys()].some(k=>k!=='_uri')||next.hash||next.username||next.password)
      throw Error('finance_redirect_scope_hold');
    final=next.toString();r=await send(final);
  }
  if(r.status!==200){await r.body?.cancel().catch(()=>{});throw Error('finance_http_'+r.status);}
  if(r.url!==final){await r.body?.cancel().catch(()=>{});throw Error('finance_source_url_mismatch');}
  const max=Math.min(limit,FINANCE_LIMITS.maxBytes-bytes);
  if(!r.body||Number(r.headers.get('content-length')??0)>max){await r.body?.cancel().catch(()=>{});throw Error('finance_source_size_limit');}
  const chunks:Uint8Array[]=[];let size=0;const reader=r.body.getReader();
  try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.byteLength;bytes+=p.value.byteLength;if(size>max){await reader.cancel().catch(()=>{});throw Error('finance_source_size_limit');}chunks.push(p.value);}}
  catch(e){if(e instanceof Error&&e.message==='finance_source_size_limit')throw e;throw Error(/abort|timeout/i.test(e instanceof Error?e.message:'')?'finance_source_timeout':'finance_source_transport');}
  finally{reader.releaseLock();}
  const raw=Buffer.concat(chunks);const observedAt=new Date().toISOString();
  return {raw,receipt:{url,finalUrl:final,observedAt,bodySha256:hash(raw),bodyBytes:raw.length},headers:r.headers};
}
const chicagoDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function financeArchiveDb(env:NodeJS.ProcessEnv){
  const target=await discoverExistingVotePredictNeonConnection({apiKey:env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
  assertArchiveConnection(target);
  return new Pool({host:target.host,port:target.port,database:target.database,user:target.role,password:target.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
}
async function readHistory(client:PoolClient,today:string){
  const reviews=(await client.query<{sha:string;body:Buffer;source_verified:boolean}>(
    "WITH r AS (SELECT sha256,body,convert_from(body,'UTF8')::jsonb j FROM evidence_content_blobs WHERE media_type=$1 LIMIT 202) SELECT r.sha256 AS sha,r.body,COALESCE(p.media_type='application/pdf' AND octet_length(p.body)=(r.j->'sourceReceipt'->>'bodyBytes')::int AND encode(sha256(p.body),'hex')=p.sha256,false) AS source_verified FROM r LEFT JOIN evidence_content_blobs p ON p.sha256=r.j->'sourceReceipt'->>'bodySha256'",
    [FINANCE_RECEIPT_TYPE])).rows;
  const events=(await client.query<{sha:string;body:Buffer}>("SELECT sha256 AS sha,body FROM evidence_content_blobs WHERE media_type=$1 LIMIT 202",[FINANCE_EVENT_TYPE])).rows;
  const decode=(r:{sha:string;body:Buffer})=>{if(hash(r.body)!==r.sha)throw Error('finance_history_hash');return {sha:r.sha,value:JSON.parse(r.body.toString('utf8')) as unknown};};
  return financeCollectionHistory(members,reviews.map(r=>({...decode(r),sourceVerified:r.source_verified})),events.map(decode),today);
}
// A later acquisition must never overtake an incomplete prior V2 recovery.
// Hashes and PDF identity have already been checked by readHistory; require
// the exact V2 review and lineage and all financial summary proof flags here.
async function assertPriorFinanceRecoveries(client:PoolClient,expected:number){
  const rows=(await client.query<{review_sha:string;review:any;validation_sha:string|null;validation:any;validation_verified:boolean;lineage_type:string|null;lineage:any;lineage_verified:boolean}>(`
    WITH r AS (SELECT sha256,convert_from(body,'UTF8')::jsonb j FROM evidence_content_blobs WHERE media_type=$1 LIMIT 202),
         v AS (SELECT sha256,body,convert_from(body,'UTF8')::jsonb j FROM evidence_content_blobs WHERE media_type=$2 LIMIT 202)
    SELECT r.sha256 review_sha,r.j review,v.sha256 validation_sha,v.j validation,
      COALESCE(encode(sha256(v.body),'hex')=v.sha256,false) validation_verified,
      l.media_type lineage_type,convert_from(l.body,'UTF8')::jsonb lineage,
      COALESCE(encode(sha256(l.body),'hex')=l.sha256,false) lineage_verified
    FROM r FULL JOIN v ON r.j->>'lrlId'=v.j->>'lrlId'
    LEFT JOIN evidence_content_blobs l ON l.sha256=COALESCE(v.j->>'previousValidationSha256',v.j->>'sourceCollectionEventSha256') AND l.media_type IN ($3,$4)
    LIMIT 202`,[FINANCE_RECEIPT_TYPE,FINANCE_DETAIL_V2_TYPE,FINANCE_DETAIL_TYPE,FINANCE_EVENT_TYPE])).rows;
  const unique=new Set<string>();
  const safe=(...values:unknown[])=>values.every(Number.isSafeInteger);
  const flags=(x:any)=>x?.servingEligible===false&&x?.canonicalWriteAllowed===false&&x?.modelWeight===0;
  if(rows.length!==expected)throw Error('finance_prior_recovery_inventory');
  for(const row of rows){
    const r=row.review,v=row.validation,l=row.lineage,d=v?.detail,p=d?.diagnostics;
    if(!r||!v||!l||!row.validation_verified||!row.lineage_verified||!row.validation_sha||
      unique.has(r.lrlId)||v.schemaVersion!=='2027-preseason-finance-summary-validation-v2'||!flags(v)||!flags(l)||
      v.session!==r.session||v.rosterSha256!==r.rosterSha256||v.rosterStatus!==r.rosterStatus||
      v.seat!==r.seat||v.cohort!==r.cohort||v.registrationNumber!==r.registrationNumber||
      v.reviewRequired!==true||v.rawBodyRetained!==true||v.priorReviewSha256!==row.review_sha||v.sourceRunId!==r.runId||
      v.sourceBodySha256!==r.sourceReceipt.bodySha256||v.sourceBodyBytes!==r.sourceReceipt.bodyBytes||v.observedAt!==r.sourceReceipt.observedAt||
      !isDeepStrictEqual(v.reference,r.reference)||d?.aggregateScope!=='printed_report_summary_not_transaction_reconciliation'||
      !p||p.receiptsAgree!==true||p.observedElectronicLayout!==true||p.spendingArithmeticVerified!==true||p.cashArithmeticVerified!==true||p.loanArithmeticVerified!==true||
      !safe(d.totalReceiptsCents,d.cashReceiptsCents,d.inKindReceiptsCents,d.totalDisbursementsCents,d.cashDisbursementsCents,d.unpaidBillsDisbursementsCents,d.inKindDisbursementsCents,d.beginningCashBalanceCents,d.endingCashBalanceCents,d.reportedOutstandingLoanBalanceCents)||
      d.totalReceiptsCents!==r.summary.totalReceiptsCents||d.cashReceiptsCents+d.inKindReceiptsCents!==d.totalReceiptsCents||
      d.cashDisbursementsCents+d.unpaidBillsDisbursementsCents+d.inKindDisbursementsCents!==d.totalDisbursementsCents||
      d.beginningCashBalanceCents+d.cashReceiptsCents-d.cashDisbursementsCents!==d.endingCashBalanceCents)
      throw Error('finance_prior_recovery_unverified');
    if(v.previousValidationSha256===null){
      if(row.lineage_type!==FINANCE_EVENT_TYPE||v.validationLineage!=='direct_from_archived_report_review'||l.state!=='committed'||l.runId!==r.runId||
        l.inventory?.rosterSha256!==FINANCE_ROSTER_SHA||l.summary?.mode!=='--archive'||l.summary?.canonicalWrites!==0||l.summary?.modelChanges!==0)
        throw Error('finance_prior_recovery_lineage');
    }else if(row.lineage_type!==FINANCE_DETAIL_TYPE||l.schemaVersion!=='2027-preseason-finance-summary-validation-v1'||l.lrlId!==r.lrlId||
      l.priorReviewSha256!==row.review_sha||l.sourceRunId!==r.runId||l.sourceBodySha256!==r.sourceReceipt.bodySha256||
      l.sourceBodyBytes!==r.sourceReceipt.bodyBytes||l.detail?.totalReceiptsCents!==d.totalReceiptsCents)
      throw Error('finance_prior_recovery_lineage');
    unique.add(r.lrlId);
  }
}
function reason(e:unknown){const s=e instanceof Error?e.message:'';return /^finance_[a-z0-9_]+$/.test(s)?s:/abort|timeout/i.test(s)?'finance_source_timeout':/coverage|identity|heading/i.test(s)?'finance_report_identity_or_date_hold':/summary/i.test(s)?'finance_summary_unverified':'finance_source_or_parser_hold';}
async function main(){
  const mode=process.argv[2];if(process.argv.length!==3||!['--probe','--archive'].includes(mode))throw Error('Unsupported mode');
  const env=process.env,event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!,'utf8')) as {repository?:{full_name?:string;default_branch?:string};head_commit?:{id?:string;message?:string};after?:string;forced?:boolean;deleted?:boolean;pull_request?:{head?:{repo?:{full_name?:string}}}};
  if(env.VERCEL||env.GITHUB_REPOSITORY!=='killjoy00/votepredict'||event.repository?.full_name!==env.GITHUB_REPOSITORY||event.repository.default_branch!=='main'||env.GITHUB_RUN_ATTEMPT!=='1'||!/^\d{1,20}$/.test(env.GITHUB_RUN_ID??''))throw Error('Finance runner scope rejected');
  const markedPilot=!!event.head_commit?.message?.includes(FINANCE_MARKER),markedExpansion=!!event.head_commit?.message?.includes(FINANCE_EXPANSION_MARKER);
  const markedHeaderRetry=!!event.head_commit?.message?.includes(FINANCE_HEADER_RETRY_MARKER);
  const markedReturningHeaderRetry=!!event.head_commit?.message?.includes(FINANCE_RETURNING_HEADER_RETRY_MARKER);
  if((markedHeaderRetry||markedReturningHeaderRetry)&&(!markedExpansion||mode!=='--archive'||markedHeaderRetry&&markedReturningHeaderRetry))throw Error('finance_header_retry_approval_gate');
  const day=chicagoDay();
  if(mode==='--probe'){
    if(env.GITHUB_EVENT_NAME!=='pull_request'||env.GITHUB_HEAD_REF!=='feat/2027-current-cfb-finance-pilot'||event.pull_request?.head?.repo?.full_name!==env.GITHUB_REPOSITORY)throw Error('Finance PR scope rejected');
  }else{
    if(env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_WORKFLOW_REF!=='killjoy00/votepredict/.github/workflows/2027-current-cfb-finance.yml@refs/heads/main'||env.FINANCE_CI_VERIFIED!=='true'||event.after!==env.GITHUB_SHA||event.head_commit?.id!==env.GITHUB_SHA||Number(markedPilot)+Number(markedExpansion)!==1||event.forced===true||event.deleted===true||env.VOTEPREDICT_NEON_PROJECT_ID!==ARCHIVE_PROJECT)throw Error('Finance archive approval gate rejected');
    const main=await fetch('https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main',{headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
    if(!main.ok||(await main.json()).object?.sha!==env.GITHUB_SHA)throw Error('Finance reviewed main changed');
  }
  let history:ReturnType<typeof financeCollectionHistory>|undefined;
  let limitPolicy:string|undefined;
  let limits=financeBatchLimits(undefined,day);
  if(mode==='--archive'){
    // Check the shared daily cap and exact existing receipts BEFORE public requests.
    stage='archive_preflight';
    const db=await financeArchiveDb(env);
    try{
      history=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{
        const h=await readHistory(client,day);
        if(markedExpansion&&!markedHeaderRetry&&day>=FINANCE_RETURNING_POLICY_START&&members.filter(m=>m.cohort==='incoming').every(m=>h.archived.has(m.lrlId))){
          limitPolicy=FINANCE_RETURNING_POLICY;
          limits=financeBatchLimits(limitPolicy,day);
          await assertPriorFinanceRecoveries(client,h.archived.size);
        }
        return h;
      });
    }finally{await db.end();}
    if((history.dayCounts.get(day)??0)>=limits.batchesPerDay)throw Error('finance_daily_cap_reached');
    if(markedExpansion&&!history.returningDiagnosticVerified)throw Error('finance_returning_review_prior_event_hold');
    if(markedExpansion?history.committedBatches<1||history.archived.size<24:history.committedBatches!==0)throw Error('finance_batch_precondition');
    console.log('CFB_FINANCE_ARCHIVE_PREFLIGHT '+JSON.stringify({day,committedBatches:history.committedBatches,archived:history.archived.size,held:history.attempted.size-history.archived.size,fingerprint:history.fingerprint}));
  }
  const retryIds=new Set<string>();
  if(markedHeaderRetry||markedReturningHeaderRetry){
    const ids=markedReturningHeaderRetry?FINANCE_RETURNING_HEADER_RETRY_IDS:FINANCE_HEADER_RETRY_IDS;
    if(!history||!(markedReturningHeaderRetry?history.returningDiagnosticVerified&&limitPolicy===FINANCE_RETURNING_POLICY:history.aliasDiagnosticVerified)||
      ids.some(id=>!history!.headerRetryEligible.has(id)))throw Error('finance_header_retry_precondition');
    for(const id of ids)retryIds.add(id);
  }
  const prior=new Set(history?.attempted??[]);
  for(const id of retryIds)prior.delete(id);
  stage='official_app';
  const app=await bounded(APP,FINANCE_LIMITS.maxGridBytes);
  const headers=app.headers as Headers&{getSetCookie?:()=>string[]};
  const cookie=(headers.getSetCookie?.()??[headers.get('set-cookie')??'']).map(s=>s.split(';')[0]).filter(Boolean).join('; ');
  async function load(action:'all-registered-candidates'|'candidate-reports'){
    const body=new URLSearchParams({action:'grid_data','data[action]':action,'data[type]':'current-lists','data[params][0]':'all'}).toString();
    const d=await bounded(API,FINANCE_LIMITS.maxGridBytes,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded; charset=UTF-8','x-requested-with':'XMLHttpRequest',referer:APP,origin:'https://register.cfb.mn.gov',accept:'application/json',...(cookie?{cookie}:{})},body});
    return {json:JSON.parse(d.raw.toString('utf8')) as unknown,receipt:{...d.receipt,action,method:'POST',requestBodySha256:hash(body)}};
  }
  stage='registry_grid';const registry=await load('all-registered-candidates');
  stage='report_grid';const reports=await load('candidate-reports');
  stage='registry_identity_join';const parsed=parseFinanceRegistry(registry.json),crosswalk=matchFinanceRosterWithReturningReview(members,parsed.rows,mode==='--archive'&&markedExpansion&&history?.aliasDiagnosticVerified===true,mode==='--archive'&&markedExpansion&&history?.returningDiagnosticVerified===true);
  const identityGapDiagnostics=financeIdentityGapDiagnostics(members,parsed.rows);
  const safeGrid=(v:unknown)=>{const o=v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};return {hasCols:Array.isArray(o.cols),columnCount:Array.isArray(o.cols)?o.cols.length:0,hasData:!!o.data&&typeof o.data==='object',hasTabcontent:typeof o.tabcontent==='string',hasError:Object.hasOwn(o,'error'),hasMessage:Object.hasOwn(o,'message')};};
  console.log('CFB_FINANCE_GRID_SHAPE '+JSON.stringify({registryRows:parsed.rawRows,registryMalformed:parsed.malformedLegislativeRows,matched:crosswalk.matches.length,reportGrid:safeGrid(reports.json)}));
  stage='report_reference_selection';
  type Target={member:FinanceMember;registration:FinanceRegistration;identityReview?:FinanceIdentityReview;reference:CfbReportViewerReference;reportReferenceReceipt:Record<string,unknown>};
  const referenceGaps:Array<{lrlId:string;seat:string;cohort:FinanceMember['cohort'];registrationNumber:string;reason:string}>=[];
  let gridUsable=false;let usedCandidateTabs=false;
  const candidates:Target[]=[];
  for(const id of retryIds){
    const target=financeAnyHeaderRetryTarget(id)!;
    const match=crosswalk.matches.find(x=>x.member.lrlId===id);
    if(!match||match.member.cohort!==(markedReturningHeaderRetry?'returning':'incoming')||match.member.seat!==target.seat||match.registration.registrationNumber!==target.registrationNumber||match.identityReview?.registryNameKey!==target.registryNameKey||
      match.identityReview?.kind!==(markedReturningHeaderRetry?'reviewed_returning_registry_alias':'reviewed_exact_registry_alias'))throw Error('finance_header_retry_registry_hold');
  }
  const unattempted=crosswalk.matches.filter(x=>!prior.has(x.member.lrlId));
  if(!unattempted.length)throw Error('finance_no_unattempted_exact_matches');
  try{
    for(const x of unattempted){
      const r=currentFinanceReference(reports.json,x.registration.registrationNumber);
      if(r.reference)candidates.push({...x,reference:r.reference,reportReferenceReceipt:reports.receipt});
    }
    gridUsable=true;
  }catch{candidates.length=0;}
  let selected:Target[];
  if(gridUsable&&candidates.length){
    selected=selectFinancePilot(candidates,prior,limits);
  }else{
    usedCandidateTabs=true;
    // The current-list API no longer returns the established report grid for
    // the all-period selector. Reuse the already audited per-candidate report
    // viewer tab contract; never construct guessed report references.
    const tranche=selectFinancePilot(unattempted,prior,limits);
    const api='https://register.cfb.mn.gov/reports-and-data/viewers/campaign-finance/candidates/api';
    stage='candidate_report_tabs';
    for(const x of tranche){
      try{
        const referer='https://register.cfb.mn.gov/reports-and-data/viewers/campaign-finance/candidates/'+x.registration.registrationNumber+'/2026/';
        // The existing public app session cookie is same-origin; the viewer
        // POST uses the repository's previously verified form contract.
        const form=cfbCandidateReportsTabForm(x.registration.registrationNumber,2026).toString();
        const response=await bounded(api,FINANCE_LIMITS.maxGridBytes,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded; charset=UTF-8','x-requested-with':'XMLHttpRequest',referer,origin:'https://register.cfb.mn.gov',accept:'application/json',...(cookie?{cookie}:{})},body:form});
        const refs=parseCfbCandidateReportsTabResponse(response.raw.toString('utf8'),x.registration.registrationNumber,2026);
        const r=selectCurrentFinanceReference(refs,x.registration.registrationNumber);
        if(!r.reference){referenceGaps.push({lrlId:x.member.lrlId,seat:x.member.seat,cohort:x.member.cohort,registrationNumber:x.registration.registrationNumber,reason:r.reason??'no_reference'});continue;}
        candidates.push({...x,reference:r.reference,reportReferenceReceipt:{...response.receipt,sourceUrl:referer,method:'POST',requestBodySha256:hash(form),referenceCount:refs.length}});
      }catch(e){if(limitPolicy&&financeSourceMustStop(reason(e)))throw e;referenceGaps.push({lrlId:x.member.lrlId,seat:x.member.seat,cohort:x.member.cohort,registrationNumber:x.registration.registrationNumber,reason:reason(e)});}
    }
    selected=candidates;
  }
  selected=selected.filter(x=>{
    if(x.identityReview?.kind!=='reviewed_returning_registry_alias'||verifyReviewedReturningReference(x.member,x.identityReview,x.reference))return true;
    referenceGaps.push({lrlId:x.member.lrlId,seat:x.member.seat,cohort:x.member.cohort,registrationNumber:x.registration.registrationNumber,reason:'finance_reviewed_returning_reference_changed'});return false;
  });
  const counts=(arr:readonly {cohort:string}[])=>({incoming:arr.filter(x=>x.cohort==='incoming').length,returning:arr.filter(x=>x.cohort==='returning').length});
  if([...retryIds].some(id=>!selected.some(x=>x.member.lrlId===id&&!!x.identityReview&&financeHeaderRetryReference(id,x.reference))))throw Error('finance_header_retry_reference_hold');
  const inventory={...(limitPolicy?{limitPolicy}:{}),...(retryIds.size?{reviewedHeaderRetryIds:[...retryIds]}:{}),rosterSha256:FINANCE_ROSTER_SHA,priorHistoryFingerprint:history?.fingerprint??null,previouslyArchived:history?.archived.size??0,previouslyHeld:history?history.attempted.size-history.archived.size:0,registry:registry.receipt,currentReportList:reports.receipt,referenceDiscovery:usedCandidateTabs?'candidate_report_tabs':'current_grid',registryColumns:parsed.columns,rawRegistryRows:parsed.rawRows,malformedLegislativeRows:parsed.malformedLegislativeRows,matched:counts(crosswalk.matches.map(x=>x.member)),currentPreGeneral:counts(candidates.map(x=>x.member)),selected:counts(selected.map(x=>x.member)),crosswalk:crosswalk.matches.map(x=>({lrlId:x.member.lrlId,seat:x.member.seat,cohort:x.member.cohort,registrationNumber:x.registration.registrationNumber,registeredOn:x.registration.registeredOn,terminatedOn:x.registration.terminatedOn,currentReportReference:candidates.find(c=>c.member.lrlId===x.member.lrlId)?.reference??null,...(x.identityReview?{identityReview:x.identityReview}:{})})),reviewedAliasMatches:crosswalk.matches.filter(x=>!!x.identityReview).length,gaps:crosswalk.gaps,referenceGaps,identityGapDiagnostics};
  console.log('CFB_FINANCE_REGISTRY '+JSON.stringify({rosterSha256:inventory.rosterSha256,registry:inventory.registry,rawRegistryRows:inventory.rawRegistryRows,malformedLegislativeRows:inventory.malformedLegislativeRows,matched:inventory.matched,crosswalk:inventory.crosswalk,gaps:inventory.gaps,identityGapDiagnostics:inventory.identityGapDiagnostics}));
  console.log('CFB_FINANCE_REFERENCE_SELECTION '+JSON.stringify({method:inventory.referenceDiscovery,selected:inventory.selected,referenceGaps}));
  if(!selected.length&&!(mode==='--archive'&&markedExpansion&&referenceGaps.length))throw Error('finance_no_verified_candidates');
  if(selected.some(x=>prior.has(x.member.lrlId))||referenceGaps.some(x=>prior.has(x.lrlId)))throw Error('finance_duplicate_selection');
  stage='report_pdf_collection';
  const successes:Array<{record:Record<string,unknown>;raw:Buffer}>=[];const failures:Array<Record<string,unknown>>=[];
  for(const {member,registration,reference,reportReferenceReceipt,identityReview} of selected){
    const common={lrlId:member.lrlId,seat:member.seat,cohort:member.cohort,registrationNumber:registration.registrationNumber,reference};
    let dir:string|undefined;
    try{
      const url=cfbReportViewerUrl(reference);
      const d=await bounded(url,FINANCE_LIMITS.maxPdfBytes,{headers:{accept:'application/pdf',referer:'https://register.cfb.mn.gov/reports-and-data/viewers/campaign-finance/candidates/'+registration.registrationNumber+'/2026/'}});
      if(d.raw.length<300||d.raw.subarray(0,5).toString('ascii')!=='%PDF-')throw Error('finance_not_pdf');
      dir=mkdtempSync(join(tmpdir(),'votepredict-cfb-current-'));const file=join(dir,'report.pdf');writeFileSync(file,d.raw,{mode:0o600});
      const text=execFileSync('pdftotext',['-f','1','-l','6','-layout','-nopgbrk',file,'-'],{encoding:'utf8',timeout:12000,maxBuffer:1500000,stdio:['ignore','pipe','ignore']});
      const summary=reviewFinanceSummary(text,reference,d.receipt.observedAt);
      if(identityReview){
        const header=execFileSync('pdftotext',['-f','1','-l','1','-layout',file,'-'],{encoding:'utf8',timeout:5000,maxBuffer:200000,stdio:['ignore','pipe','ignore']});
        const verified=identityReview.kind==='reviewed_returning_registry_alias'?
          (markedReturningHeaderRetry&&retryIds.has(member.lrlId)?verifyReviewedReturningReference(member,identityReview,reference)&&financeHeaderRetryOriginal(member.lrlId,header,d.receipt,summary.boardReceivedOn):verifyReviewedReturningReportHeader(header,member,identityReview)):
          verifyReviewedAliasReportHeader(header,member,identityReview);
        if(!verified)throw Error('finance_reviewed_alias_report_header_hold');
        if(retryIds.has(member.lrlId)&&(!financeHeaderRetryOriginal(member.lrlId,header,d.receipt,summary.boardReceivedOn)||summary.totalReceiptsCents===null))throw Error('finance_header_retry_original_changed');
      }
      successes.push({raw:d.raw,record:{schemaVersion:'2027-preseason-finance-report-review-v1',session:'2027-2028',rosterSha256:FINANCE_ROSTER_SHA,rosterStatus:'projected_not_activation_verified',runId:env.GITHUB_RUN_ID+':1',...common,...(retryIds.has(member.lrlId)?{headerRetry:financeHeaderRetryReceipt(member.lrlId)}:{}),...(identityReview?{identityReview:{...identityReview,originalReportHeaderIdentityVerified:true}}:{}),sourceReceipt:d.receipt,summary,registryReceipt:registry.receipt,reportListReceipt:reportReferenceReceipt,availableBeforeObservationProved:false,rawBodyRetained:false,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,reviewRequired:true}});
    }catch(e){if(limitPolicy&&financeSourceMustStop(reason(e)))throw e;failures.push({...common,reason:reason(e)});}finally{if(dir)rmSync(dir,{recursive:true,force:true});}
  }
  // A changed or unavailable reviewed original leaves the old holds intact
  // and aborts the entire transaction; no duplicate failed attempt is logged.
  if([...retryIds].some(id=>!successes.some(x=>x.record.lrlId===id)))throw Error('finance_header_retry_held');
  const summary={mode,requests,bytes,selected:inventory.selected,verifiedReports:successes.length,verifiedReceiptTotals:successes.filter(x=>(x.record.summary as {totalReceiptsCents:number|null}).totalReceiptsCents!==null).length,verifiedDisbursementTotals:successes.filter(x=>(x.record.summary as {totalDisbursementsCents:number|null}).totalDisbursementsCents!==null).length,failures:failures.length,completeCoverageVerified:false,canonicalWrites:0,modelChanges:0};
  if(mode==='--archive'){
    if(!successes.length&&!(markedExpansion&&(failures.length||referenceGaps.length)))throw Error('finance_no_verified_official_reports');
    if(!history||chicagoDay()!==day)throw Error('finance_preflight_day_changed');
    stage='protected_archive';const db=await financeArchiveDb(env);
    try{
      await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{
        const current=await readHistory(client,day);
        if((current.dayCounts.get(day)??0)>=limits.batchesPerDay||chicagoDay()!==day||current.fingerprint!==history!.fingerprint)throw Error('finance_archive_history_changed');
        if(limitPolicy)await assertPriorFinanceRecoveries(client,current.archived.size);
        const ids=[...successes.map(x=>String(x.record.lrlId)),...failures.map(x=>String(x.lrlId)),...referenceGaps.map(x=>x.lrlId)];
        if(new Set(ids).size!==ids.length||ids.some(id=>current.attempted.has(id)&&!(retryIds.has(id)&&current.headerRetryEligible.has(id)&&successes.some(x=>x.record.lrlId===id))))throw Error('finance_duplicate_attempt');
        for(const x of successes){
          const receipt=x.record.sourceReceipt as {bodySha256:string;bodyBytes:number;observedAt:string};
          if(hash(x.raw)!==receipt.bodySha256||x.raw.length!==receipt.bodyBytes||Date.now()-Date.parse(receipt.observedAt)>300000)throw Error('Finance original acceptance window or hash mismatch');
          await storeBlob(client,x.raw,'application/pdf');
          await storeBlob(client,Buffer.from(JSON.stringify({...x.record,rawBodyRetained:true})),FINANCE_RECEIPT_TYPE,true);
        }
        await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-finance-collection-v1',session:'2027-2028',day,runId:env.GITHUB_RUN_ID+':1',state:'committed',inventory,summary,failures,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0})),FINANCE_EVENT_TYPE,true);
        if(limitPolicy||retryIds.size){const validated=await readHistory(client,day);if(validated.dayCounts.get(day)!==(current.dayCounts.get(day)??0)+1||[...retryIds].some(id=>!validated.archived.has(id)||validated.headerRetryEligible.has(id)))throw Error('finance_archive_commit_validation');}
      });
    }finally{await db.end();}
  }
  console.log('CFB_CURRENT_FINANCE_INVENTORY '+JSON.stringify(inventory));
  for(const x of successes)console.log('CFB_CURRENT_FINANCE_REPORT '+JSON.stringify({...x.record,rawBodyRetained:mode==='--archive'}));
  for(const x of failures)console.log('CFB_CURRENT_FINANCE_GAP '+JSON.stringify(x));
  console.log('CFB_CURRENT_FINANCE_SUMMARY '+JSON.stringify(summary));
  if(!successes.length&&!(mode==='--archive'&&markedExpansion&&(failures.length||referenceGaps.length)))process.exitCode=1;
}
main().catch(e=>{console.error('CFB_FINANCE_FATAL '+JSON.stringify({stage,reason:reason(e),requests,bytes}));process.exitCode=1;});

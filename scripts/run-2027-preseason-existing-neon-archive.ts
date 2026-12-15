import {readFileSync} from 'node:fs';
import {archiveBlaineBatch,blainePlan,loadBlaineStage,selectBlaineBatch,BLAINE_BATCH} from '../src/operations/2027-preseason-blaine-original-archive.js';
import {archiveGamblingBatch,loadGamblingBatch,parseGamblingCapture,selectGamblingBatch,GAMBLING_CAPTURE_FILE,type GamblingBatch} from '../src/operations/2027-preseason-gambling-original-archive.js';
import {Pool} from 'pg';
import {buildPreseasonTargets,fetchPreseasonTarget,retainPreseasonSourceInTransaction,PRESEASON_LIMITS,PRESEASON_EVENT_TYPE,PRESEASON_RECEIPT_TYPE,governmentArchiveTerminalEvent,assertArchiveDailySlot,HISTORICAL_DAILY_BATCH_LIMIT} from '../src/operations/2027-preseason-evidence-archive.js';
import {assertExistingArchiveRun,assertArchiveConnection,withRestrictedArchiveTransaction,addRonnenbergTarget,ARCHIVE_OWNER,ARCHIVE_ROLE,ARCHIVE_PROJECT} from '../src/operations/2027-preseason-existing-neon-archive.js';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {storeBlob} from '../src/operations/2027-daily-collection.js';
import {buildFullPreseasonInventory,buildPolicyCloseoutTargets,assertPolicyCloseoutUnretained,selectApprovedArchiveBatch,ARCHIVE_BATCHES} from '../src/operations/2027-preseason-original-inventory.js';
import {buildEducationTargets,fetchEducationPdf,EDUCATION_KIND} from '../src/operations/2027-preseason-education-questionnaires.js';
import {parseHouseRecoveryManifest,selectGovernmentHouseBatch,fetchHouseOriginal,archiveGovernmentHouseBatch,GOVERNMENT_HOUSE_BATCHES,parseHouse2RetryProof,HOUSE2_RETRY_MARKER,type HouseRetryPin,type HouseRecoveryDocument} from '../src/operations/2027-preseason-house-original-recovery.js';
import {buildGovernmentPdfTargets,selectGovernmentPdfTargets,assertGovernmentPdfCapture,fetchGovernmentPdf,GOVERNMENT_PDF_KIND,GOVERNMENT_PDF_BATCH} from '../src/operations/2027-preseason-government-pdfs.js';
import {buildStateDiscoveryShards} from '../src/operations/2027-preseason-state-vote-discovery.js';
import {parseStateOriginalPlan,buildOlsonGamblingCloseoutBatch,OLSON_GAMBLING_CLOSEOUT_BATCH,selectStateOriginalBatch,captureStateOriginal,archiveStateOriginalBatch,type StateOriginalPin} from '../src/operations/2027-preseason-state-original-archive.js';
import {buildHouse3RetryPins,HOUSE3_RETRY_MARKER} from '../src/operations/2027-preseason-house3-exact-retry.js';
import {buildHouse6RetryPins,HOUSE6_RETRY_MARKER} from '../src/operations/2027-preseason-house6-exact-retry.js';
import {parseSupplementalOriginalPlan,selectSupplementalOriginalBatch,captureSupplementalOriginal,archiveSupplementalOriginalBatch,type SupplementalPin} from '../src/operations/2027-preseason-supplemental-original-archive.js';
import {parseAdditionalMnOriginalPlan,selectAdditionalMnOriginalBatch,captureAdditionalMnOriginal,archiveAdditionalMnOriginalBatch,type AdditionalMnPin} from '../src/operations/2027-preseason-additional-mn-original-archive.js';
import {parseMnDetailPlan,selectMnDetailBatch,captureMnDetailOriginal,archiveMnDetailBatch} from '../src/operations/2027-preseason-mn-detail-original-archive.js';
import {archiveMnOversizeBatch,captureMnOversizeOriginal,MN_OVERSIZE_PLAN_FILE,parseMnOversizePlan,selectMnOversizeBatch} from '../src/operations/2027-preseason-mn-oversize-original-archive.js';
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
const roster=read('2027-preseason-roster-20261126.json'),pilot=JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json'));
const initial=addRonnenbergTarget(buildPreseasonTargets(roster,JSON.parse(read('2027-incoming-evidence-manual-leads-20261126.json')),JSON.parse(read('2027-incoming-evidence-depth-review-20261126.json')),pilot),roster,pilot);
const governmentPdfTargets=buildGovernmentPdfTargets(roster,pilot,JSON.parse(read('2027-incoming-government-pdf-leads-20261202.json')));
const approvedGovernmentPdfs=selectGovernmentPdfTargets(governmentPdfTargets,JSON.parse(read('2027-incoming-government-pdf-probe-20261202.json')));
const inventory={...buildFullPreseasonInventory(roster,initial,pilot,JSON.parse(read('2027-incoming-evidence-pilot-20261126-part2.json'))),...buildEducationTargets(roster,pilot,JSON.parse(read('2027-education-questionnaire-leads-20261127.json'))),'policy-closeout-1':buildPolicyCloseoutTargets(roster,pilot),[GOVERNMENT_PDF_BATCH]:approvedGovernmentPdfs};
if(new Set(Object.values(inventory).flat().map(t=>t.url)).size!==167)throw Error('Expanded source inventory mismatch');
const governmentInventory=parseHouseRecoveryManifest(read('2027-incoming-house-original-recovery-baseline-20261202.json'));
const stateOriginalInventory=parseStateOriginalPlan(read('2027-state-original-acquisition-plan-20261205.json'),buildStateDiscoveryShards(read('2027-incoming-michigan-house-journal-index-20261202.json'),read('2027-incoming-house-session-inventory-20261203.json')).flatMap(s=>s.targets),['2027-olson-remaining-journal-discovery-20261205.json',...['01-07','08-14','15-21','22-29'].map(n=>'2027-minnesota-state-discovery-'+n+'-20261205.json'),'2027-state-vote-exception-discovery-20261205.json'].map(read));
const supplementalInventory=parseSupplementalOriginalPlan(read('2027-preseason-supplemental-original-review-20261208.json'),[...Object.values(governmentInventory).flat().map(p=>({url:p.url,sha:p.oldBodySha})),...stateOriginalInventory.flatMap(b=>b.sources.map(p=>({url:p.target.sourceUrl,sha:p.bodySha256})))]);
const additionalMnInventory=parseAdditionalMnOriginalPlan(read('2027-additional-minnesota-original-review-20261211.json'),[...Object.values(governmentInventory).flat().map(p=>({url:p.url,sha:p.oldBodySha})),...stateOriginalInventory.flatMap(b=>b.sources.map(p=>({url:p.target.sourceUrl,sha:p.bodySha256}))),...supplementalInventory.flatMap(b=>b.sources.map(p=>({url:p.sourceUrl,sha:p.bodySha256})))],Object.values(governmentInventory).flat().map(p=>({url:p.url,sha:p.oldBodySha})));
const mnDetailInventory=parseMnDetailPlan(read('2027-minnesota-frozen-detail-priority-packets-20261213.json'),stateOriginalInventory);
const mnOversizePlan=parseMnOversizePlan(read(MN_OVERSIZE_PLAN_FILE));
const gamblingPlan=parseGamblingCapture(read(GAMBLING_CAPTURE_FILE));
const municipalBlainePlan=blainePlan();
async function runBlaineOriginalArchive(day:string,runId:string,assertExactMain:()=>Promise<void>){
 if(!process.env.RUNNER_TEMP||day<'2026-12-15'||day>='2027-01-12')throw Error('BLAINE_ARCHIVE_SCOPE');
 archiveStage='BLAINE_ARTIFACT_VERIFICATION';
 const captured=loadBlaineStage(municipalBlainePlan,process.env.RUNNER_TEMP+'/'+BLAINE_BATCH);
 archiveStage='BLAINE_CONNECTION';
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  archiveStage='BLAINE_RESTRICTED_TRANSACTION';
  const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{await assertExactMain();return archiveBlaineBatch(client,municipalBlainePlan,day,runId,captured);});
  archiveStage='BLAINE_COMMITTED';
  console.log('PRESEASON_BLAINE_ORIGINAL_SUMMARY '+JSON.stringify(result.summary));
  for(const row of result.rows)console.log('PRESEASON_BLAINE_ORIGINAL_RECEIPT '+JSON.stringify(row));
 }finally{await db.end();}
}

async function runGamblingOriginalArchive(id:GamblingBatch,day:string,runId:string,assertExactMain:()=>Promise<void>){
 if(!process.env.RUNNER_TEMP||day<'2026-12-14'||day>='2027-01-12')throw Error('GAMBLING_ARCHIVE_SCOPE');
 archiveStage='GAMBLING_ARTIFACT_VERIFICATION';
 const captured=loadGamblingBatch(gamblingPlan,id,process.env.RUNNER_TEMP+'/'+id);
 archiveStage='GAMBLING_CONNECTION';
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  archiveStage='GAMBLING_RESTRICTED_TRANSACTION';
  const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{
   await assertExactMain();
   return archiveGamblingBatch(client,gamblingPlan,id,day,runId,captured);
  });
  archiveStage='GAMBLING_COMMITTED';
  console.log('PRESEASON_GAMBLING_ORIGINAL_SUMMARY '+JSON.stringify(result.summary));
  for(const row of result.rows)console.log('PRESEASON_GAMBLING_ORIGINAL_RECEIPT '+JSON.stringify(row));
 }finally{await db.end();}
}

async function runMnOversizeOriginalArchive(id:string,day:string,runId:string,assertExactMain:()=>Promise<void>){
 const group=mnOversizePlan.groups.find(g=>g.id===id);
 if(!group||day<'2026-12-15'||day>='2027-01-12')throw Error('MN_OVERSIZE_SCOPE');
 archiveStage='MN_OVERSIZE_CAPTURE';
 const budget={started:Date.now(),bytes:0,requests:0};
 const captured:Array<Awaited<ReturnType<typeof captureMnOversizeOriginal>>>=[];
 // No partial commits: a changed original stops the tranche before DB access.
 for(const i of group.indices)captured.push(await captureMnOversizeOriginal(mnOversizePlan,id,mnOversizePlan.pins[i].url,budget));
 archiveStage='MN_OVERSIZE_CONNECTION';
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  archiveStage='MN_OVERSIZE_TRANSACTION';
  const summary=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{
   await assertExactMain();
   return archiveMnOversizeBatch(client,mnOversizePlan,id,day,runId,captured,budget);
  });
  archiveStage='MN_OVERSIZE_COMMITTED';
  console.log('PRESEASON_MN_OVERSIZE_ORIGINAL_SUMMARY '+JSON.stringify(summary));
 }finally{await db.end();}
}
async function runMnDetailOriginalArchive(id:string,day:string,runId:string,assertExactMain:()=>Promise<void>){
 const batch=mnDetailInventory.find(b=>b.id===id);
 if(!batch)throw Error('MN_DETAIL_SCOPE');
 // Production absence, shared ledger and lock preflight is required before the
 // marked activation; capture public bytes before obtaining owner credentials,
 // as in the existing archive lanes. Recheck absence under the restricted lock.
 await assertExactMain();
 archiveStage='MN_DETAIL_CAPTURE';
 const budget={started:Date.now(),bytes:0,requests:0};
 const captured:Array<{entry:typeof batch.entries[number];data:Awaited<ReturnType<typeof captureMnDetailOriginal>>}>=[],failures:Array<{sourceUrl:string;state:string}>=[];
 for(const entry of batch.entries){
  try{captured.push({entry,data:await captureMnDetailOriginal(entry,batch,budget)});}
  catch(e){const m=e instanceof Error?e.message:'';failures.push({sourceUrl:entry.source.target.sourceUrl,state:/^(?:MN_DETAIL|STATE_ORIGINAL)_[A-Z0-9_]+$/.test(m)?m:/timeout|aborted/i.test(m)?'TIMEOUT':'SOURCE_UNAVAILABLE_OR_UNVERIFIED'});}
 }
 if(!captured.length)throw Error('MN_DETAIL_NO_CAPTURE');
 archiveStage='MN_DETAIL_CONNECTION';
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  archiveStage='MN_DETAIL_TRANSACTION';
  const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{await assertExactMain();return archiveMnDetailBatch(client,batch,mnDetailInventory,day,runId,captured,failures,budget);});
  archiveStage='MN_DETAIL_COMMITTED';
  console.log('PRESEASON_MN_DETAIL_SUMMARY '+JSON.stringify(result.summary));
  for(const row of result.rows)console.log('PRESEASON_MN_DETAIL_RECEIPT '+JSON.stringify(row));
  if(result.summary.failed)process.exitCode=1;
 }finally{await db.end();}
}
async function runAdditionalMnOriginalArchive(id:string,day:string,runId:string,assertExactMain:()=>Promise<void>){
 archiveStage='ADDITIONAL_MN_CAPTURE';
 const batch=additionalMnInventory.find(b=>b.id===id);
 if(!batch)throw Error('ADDITIONAL_MN_BATCH_SCOPE');
 const budget={started:Date.now()-(PRESEASON_LIMITS.runMs-180000),bytes:0,requests:0};
 const captured:Array<{pin:AdditionalMnPin;data:Awaited<ReturnType<typeof captureAdditionalMnOriginal>>}>=[],failures:Array<{sourceUrl:string;state:string}>=[];
 for(const pin of batch.sources){
  try{captured.push({pin,data:await captureAdditionalMnOriginal(pin,batch,budget)});}
  catch(e){const m=e instanceof Error?e.message:'';failures.push({sourceUrl:pin.sourceUrl,state:/^ADDITIONAL_MN_[A-Z0-9_]+$/.test(m)?m:/timeout|aborted/i.test(m)?'TIMEOUT':'SOURCE_UNAVAILABLE_OR_UNVERIFIED'});}
 }
 if(!captured.length)throw Error('No fingerprint-matched additional Minnesota originals captured');
 archiveStage='ADDITIONAL_MN_CONNECTION';
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  archiveStage='ADDITIONAL_MN_TRANSACTION';
  const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{await assertExactMain();return archiveAdditionalMnOriginalBatch(client,batch,additionalMnInventory,day,runId,captured,failures,budget);});
  archiveStage='ADDITIONAL_MN_COMMITTED';
  console.log('PRESEASON_ADDITIONAL_MN_ORIGINAL_SUMMARY '+JSON.stringify(result.summary));
  for(const row of result.rows)console.log('PRESEASON_ADDITIONAL_MN_ORIGINAL_RECEIPT '+JSON.stringify(row));
  if(result.summary.failed)process.exitCode=1;
 }finally{await db.end();}
}
async function runSupplementalOriginalArchive(id:string,day:string,runId:string,assertExactMain:()=>Promise<void>){
 archiveStage='SUPPLEMENTAL_CAPTURE';
 const batch=supplementalInventory.find(b=>b.id===id);
 if(!batch)throw Error('SUPPLEMENTAL_BATCH_SCOPE');
 const budget={started:Date.now()-(PRESEASON_LIMITS.runMs-180000),bytes:0,requests:0};
 const captured:Array<{pin:SupplementalPin;data:Awaited<ReturnType<typeof captureSupplementalOriginal>>}>=[],failures:Array<{sourceUrl:string;state:string}>=[];
 for(const pin of batch.sources){
  try{captured.push({pin,data:await captureSupplementalOriginal(pin,batch,budget)});}
  catch(e){const m=e instanceof Error?e.message:'';failures.push({sourceUrl:pin.sourceUrl,state:/^SUPPLEMENTAL_[A-Z0-9_]+$/.test(m)?m:/timeout|aborted/i.test(m)?'TIMEOUT':'SOURCE_UNAVAILABLE_OR_UNVERIFIED'});}
 }
 if(!captured.length)throw Error('No fingerprint-matched supplemental originals captured');
 archiveStage='SUPPLEMENTAL_CONNECTION';
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  archiveStage='SUPPLEMENTAL_TRANSACTION';
  const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{await assertExactMain();return archiveSupplementalOriginalBatch(client,batch,supplementalInventory,day,runId,captured,failures,budget);});
  archiveStage='SUPPLEMENTAL_COMMITTED';
  console.log('PRESEASON_SUPPLEMENTAL_ORIGINAL_SUMMARY '+JSON.stringify(result.summary));
  for(const row of result.rows)console.log('PRESEASON_SUPPLEMENTAL_ORIGINAL_RECEIPT '+JSON.stringify(row));
  if(result.summary.failed)process.exitCode=1;
 }finally{await db.end();}
}
async function runStateOriginalArchive(id:string,day:string,runId:string,assertExactMain:()=>Promise<void>){
 const batch=id===OLSON_GAMBLING_CLOSEOUT_BATCH?buildOlsonGamblingCloseoutBatch(stateOriginalInventory):stateOriginalInventory.find(b=>b.id===id);
 if(!batch)throw Error('STATE_ORIGINAL_BATCH_SCOPE');
 // The target-specific batch must validate all three captures before any DB access.
 const budget={started:Date.now()-(PRESEASON_LIMITS.runMs-180000),bytes:0,requests:0};
 const captured:Array<{pin:StateOriginalPin;data:Awaited<ReturnType<typeof captureStateOriginal>>}>=[],failures:Array<{sourceUrl:string;state:string}>=[];
 for(const pin of batch.sources){
  try{captured.push({pin,data:await captureStateOriginal(pin,batch,budget)});}
  catch(e){const m=e instanceof Error?e.message:'';failures.push({sourceUrl:pin.target.sourceUrl,state:/^(?:STATE_ORIGINAL|DISCOVERY)_[A-Z0-9_]+$/.test(m)?m:/timeout|aborted/i.test(m)?'TIMEOUT':'SOURCE_UNAVAILABLE_OR_UNVERIFIED'});}
 }
 if(!captured.length)throw Error('No fingerprint-matched state originals captured');
 if(id===OLSON_GAMBLING_CLOSEOUT_BATCH&&(captured.length!==3||failures.length||budget.requests!==3||budget.bytes!==844381))throw Error('STATE_ORIGINAL_OLSON_GAMBLING_INCOMPLETE');
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{await assertExactMain();return archiveStateOriginalBatch(client,batch,day,runId,captured,failures,budget);});
  console.log('PRESEASON_STATE_ORIGINAL_SUMMARY '+JSON.stringify(result.summary));
  for(const row of result.rows)console.log('PRESEASON_STATE_ORIGINAL_RECEIPT '+JSON.stringify(row));
  if(result.summary.failed)process.exitCode=1;
 }finally{await db.end();}
}
async function assertCanonicalRecoveryBaseline(db:Pool,targets:HouseRecoveryDocument[]){
 const documents=targets.filter(d=>!d.receiptSha);
 if(!documents.length)return;
 const expected=documents.flatMap(d=>d.votes);
 const client=await db.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const rows=(await client.query<{eventKey:string;date:string;journalPage:string;motion:string;voteKind:string;sourceName:string;choice:string;yeas:number;nays:number;url:string;oldBodySha:string}>(`SELECT ve.external_key AS "eventKey",ve.occurred_on::text AS date,ve.journal_page AS "journalPage",ve.motion_text AS motion,ve.vote_kind AS "voteKind",mv.source_member_name AS "sourceName",mv.choice,ve.yea_count AS yeas,ve.nay_count AS nays,sd.source_url AS url,sd.content_sha256 AS "oldBodySha" FROM member_votes mv JOIN memberships m ON m.id=mv.membership_id JOIN legislators l ON l.id=m.legislator_id JOIN chambers c ON c.id=m.chamber_id JOIN vote_events ve ON ve.id=mv.vote_event_id JOIN source_documents sd ON sd.id=ve.source_document_id WHERE l.external_key='lrl:15496' AND m.party='R' AND m.district='23B' AND c.slug='house' AND sd.source_url=ANY($1::text[]) LIMIT 534`,[documents.map(d=>d.url)])).rows;
  const actual=new Map(rows.map(v=>[v.eventKey,v]));
  if(rows.length!==expected.length||actual.size!==expected.length||expected.some(v=>{const r=actual.get(v.eventKey);return !r||r.date!==v.date||r.journalPage!==v.journalPage||r.motion!==v.motion||r.voteKind!==v.voteKind||r.sourceName!==v.sourceName||r.choice!==v.choice||r.yeas!==v.yeas||r.nays!==v.nays||r.url!==v.url||r.oldBodySha!==v.oldBodySha;}))throw Error('Canonical historical baseline drift');
  await client.query('ROLLBACK');
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
async function runGovernmentHouseArchive(batch:typeof GOVERNMENT_HOUSE_BATCHES[number],day:string,runId:string,assertExactMain:()=>Promise<void>,retryPins?:ReadonlyMap<string,HouseRetryPin>){
 archiveStage='HOUSE_CAPTURE';
 const targets=governmentInventory[batch];
 const budget={started:Date.now()-(PRESEASON_LIMITS.runMs-180000),bytes:0,requests:0};
 const captured:Array<{target:HouseRecoveryDocument;data:Awaited<ReturnType<typeof fetchHouseOriginal>>}>=[];
 const failures:Array<{sourceUrl:string;state:string}>=[];
 for(const target of targets){
  if(retryPins&&!retryPins.has(target.url)){failures.push({sourceUrl:target.url,state:'previously_archived'});continue;}
  try{captured.push({target,data:await fetchHouseOriginal(target,budget,fetch,retryPins?.get(target.url))});}
  catch(e){const m=e instanceof Error?e.message:'';failures.push({sourceUrl:target.url,state:/^HOUSE_ORIGINAL_[A-Z0-9_]+$/.test(m)?m:/timeout|aborted/i.test(m)?'TIMEOUT':'SOURCE_UNAVAILABLE_OR_UNVERIFIED'});}
 }
 const reasons:Record<string,number>={};
 for(const f of failures)reasons[f.state]=(reasons[f.state]??0)+1;
 console.log('PRESEASON_HOUSE_CAPTURE_SUMMARY '+JSON.stringify({batch,targets:targets.length,captured:captured.length,failed:failures.length,attempted:budget.requests,bytes:budget.bytes,reasons}));
 if(!captured.length)throw Error('No verified House source bodies captured');
 archiveStage='HOUSE_CONNECTION';
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  // Owner read-only verification of already-canonical choices. All writes
  // remain in the pre-existing restricted archive transaction.
  archiveStage='HOUSE_BASELINE';
  await assertCanonicalRecoveryBaseline(db,targets);
  archiveStage='HOUSE_RESTRICTED_TRANSACTION';
  const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{archiveStage='HOUSE_EXACT_MAIN';await assertExactMain();archiveStage='HOUSE_TRANSACTION';return archiveGovernmentHouseBatch(client,batch,targets,day,runId,captured,failures,budget,retryPins);});
  archiveStage='HOUSE_COMMITTED';
  console.log('PRESEASON_HOUSE_ORIGINAL_SUMMARY '+JSON.stringify(result.summary));
  for(const row of result.rows)console.log('PRESEASON_HOUSE_ORIGINAL_RECEIPT '+JSON.stringify(row));
  if(result.summary.failed)process.exitCode=1;
 }finally{await db.end();}
}
let archiveStage='INIT';
async function main(){
  if(process.argv.length!==3||!['--plan','--archive'].includes(process.argv[2]))throw Error('Invalid archive mode');
  if(process.argv[2]==='--plan'){console.log(JSON.stringify({totalTargets:Object.values(inventory).flat().length,batches:ARCHIVE_BATCHES.map(batch=>({batch,targets:inventory[batch].length,members:new Set(inventory[batch].map(t=>t.lrlId)).size})),governmentHouseOriginalRecovery:GOVERNMENT_HOUSE_BATCHES.map(batch=>({batch,targets:governmentInventory[batch].length,existingChoices:governmentInventory[batch].reduce((n,d)=>n+d.namedCount,0)})),stateOriginalRecovery:stateOriginalInventory.map(b=>({batch:b.id,targets:b.sources.length,candidates:b.candidates,held:b.held,expectedBytes:b.bodyBytes})),supplementalOriginalRecovery:supplementalInventory.map(b=>({batch:b.id,targets:b.sources.length,referencedChoiceCount:b.referencedChoiceCount,expectedBytes:b.bodyBytes})),additionalMnOriginalRecovery:additionalMnInventory.map(b=>({batch:b.id,targets:b.sources.length,referencedChoiceCount:b.referencedChoiceCount,expectedBytes:b.bodyBytes})),mnDetailOriginalRecovery:mnDetailInventory.map(b=>({batch:b.id,targets:b.entries.length,expectedBytes:b.bodyBytes,manifestKeys:b.manifestKeys,sharedKeys:b.sharedKeys})),mnOversizeOriginalRecovery:mnOversizePlan.groups.map(g=>({batch:g.id,targets:g.indices.length,expectedBytes:g.bytes})),gamblingOriginalRecovery:gamblingPlan.groups.map(g=>({batch:g.id,targets:g.pins.length,expectedBytes:g.bytes,artifactId:g.artifactId})),olsonGamblingCloseout:{batch:OLSON_GAMBLING_CLOSEOUT_BATCH,targets:buildOlsonGamblingCloseoutBatch(stateOriginalInventory).sources.length,expectedBytes:844381},maxBytes:PRESEASON_LIMITS.maxBytes,historicalDailyBatchLimit:HISTORICAL_DAILY_BATCH_LIMIT,otherDailyBatchLimit:1,archiveRole:ARCHIVE_ROLE,scheduleEnabled:false}));return;}
  const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!,'utf8')) as Record<string,unknown>;
  archiveStage='APPROVAL';
  const {day,runId}=assertExistingArchiveRun(process.env,event,new Date());
  const blaineBatch=selectBlaineBatch(process.env.GITHUB_EVENT_NAME,event);
  const gamblingBatch=selectGamblingBatch(process.env.GITHUB_EVENT_NAME,event);
  const assertExactMain=async()=>{
    const current=await fetch('https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main',{headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!current.ok||(await current.json()).object?.sha!==process.env.GITHUB_SHA)throw Error('Reviewed archive revision is not current main');
  };
  archiveStage='EXACT_MAIN';
  await assertExactMain();
  if(process.env.VOTEPREDICT_NEON_PROJECT_ID!==ARCHIVE_PROJECT)throw Error('Configured VotePredict project mismatch');
  if(blaineBatch){await runBlaineOriginalArchive(day,runId,assertExactMain);return;}
  if(gamblingBatch){await runGamblingOriginalArchive(gamblingBatch,day,runId,assertExactMain);return;}
  const mnOversizeBatch=selectMnOversizeBatch(process.env.GITHUB_EVENT_NAME,event);
  const mnDetailBatch=selectMnDetailBatch(process.env.GITHUB_EVENT_NAME,event);
  const additionalMnBatch=selectAdditionalMnOriginalBatch(process.env.GITHUB_EVENT_NAME,event);
  const supplementalBatch=selectSupplementalOriginalBatch(process.env.GITHUB_EVENT_NAME,event);
  const stateOriginalBatch=selectStateOriginalBatch(process.env.GITHUB_EVENT_NAME,event);
  const governmentBatch=selectGovernmentHouseBatch(process.env.GITHUB_EVENT_NAME,event);
  if(mnOversizeBatch){await runMnOversizeOriginalArchive(mnOversizeBatch,day,runId,assertExactMain);return;}
  if(mnDetailBatch){await runMnDetailOriginalArchive(mnDetailBatch,day,runId,assertExactMain);return;}
  if(additionalMnBatch){await runAdditionalMnOriginalArchive(additionalMnBatch,day,runId,assertExactMain);return;}
  if(supplementalBatch){await runSupplementalOriginalArchive(supplementalBatch,day,runId,assertExactMain);return;}
  if(stateOriginalBatch){await runStateOriginalArchive(stateOriginalBatch,day,runId,assertExactMain);return;}
  if(governmentBatch){
    const message=(event.head_commit as {message?:unknown}|undefined)?.message;
    const lines=typeof message==='string'?message.split(/\r?\n/):[];
    const retry2=lines.filter(line=>line===HOUSE2_RETRY_MARKER).length;
    const retry3=lines.filter(line=>line===HOUSE3_RETRY_MARKER).length;
    const retry6=lines.filter(line=>line===HOUSE6_RETRY_MARKER).length;
    if(retry2+retry3+retry6>1||(governmentBatch==='government-house-2')!==(retry2===1)||(retry3===1&&governmentBatch!=='government-house-3')||(retry6===1&&governmentBatch!=='government-house-6'))throw Error('HOUSE_RETRY_APPROVAL');
    const pins=retry2?parseHouse2RetryProof(read('2027-minnesota-failed-tranche2-exact-replay-20261206.json'),governmentInventory['government-house-2']):retry3?buildHouse3RetryPins(governmentInventory['government-house-3']):retry6?buildHouse6RetryPins(governmentInventory['government-house-6']):undefined;
    await runGovernmentHouseArchive(governmentBatch,day,runId,assertExactMain,pins);return;
   }
  const batch=selectApprovedArchiveBatch(process.env.GITHUB_EVENT_NAME,event),targets=inventory[batch];
  if(batch==='policy-closeout-1'&&day<'2026-12-03')throw Error('Policy closeout next-day gate');
  if(batch===GOVERNMENT_PDF_BATCH&&day<'2026-12-06')throw Error('Government PDF next-day gate');
  // Capture untrusted public sources before obtaining owner DB credentials. No
  // body or response text enters public logs. Three-minute acquisition window
  // leaves time to commit inside the five-minute receipt acceptance guard.
  const budget={started:Date.now()-(PRESEASON_LIMITS.runMs-180000),bytes:0,requests:0};
  const captured:Array<{target:(typeof targets)[number];data:Awaited<ReturnType<typeof fetchPreseasonTarget>>}>=[];
  const failures:Array<{lrlId:string;seat:string;sourceUrl:string;state:string}>=[];
  for(const target of targets){
    try{const data=await (target.kind===EDUCATION_KIND?fetchEducationPdf(target,budget,runId):target.kind===GOVERNMENT_PDF_KIND?fetchGovernmentPdf(approvedGovernmentPdfs.find(p=>p.url===target.url)!,budget,runId,approvedGovernmentPdfs):fetchPreseasonTarget(target,budget,runId));if(target.kind===GOVERNMENT_PDF_KIND)assertGovernmentPdfCapture(approvedGovernmentPdfs.find(p=>p.url===target.url)!,data.receipt);if(batch==='policy-closeout-1'&&!data.receipt.identityNameMentioned)throw Error('SOURCE_IDENTITY_UNVERIFIED');captured.push({target,data});}
    catch(e){const m=e instanceof Error?e.message:'';failures.push({lrlId:target.lrlId,seat:target.seat,sourceUrl:target.url,state:/^(?:SOURCE|GOVERNMENT_PDF)_[A-Z0-9_]+$/.test(m)?m:/timeout|aborted/i.test(m)?'TIMEOUT':'SOURCE_UNAVAILABLE_OR_UNVERIFIED'});}
  }
  if(!captured.length)throw Error('No verified source bodies captured');
  const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
  assertArchiveConnection(neon);
  const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
  try{
    const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{
      await assertArchiveDailySlot(client,batch,day);
      const inventory=(await client.query<{url:string}>("SELECT DISTINCT convert_from(body,'UTF8')::jsonb->>'sourceUrl' AS url FROM evidence_content_blobs WHERE media_type=$1 LIMIT 1001",[PRESEASON_RECEIPT_TYPE])).rows;
      if(inventory.length>1000)throw Error('Archive receipt inventory exceeds bound');
      const prior=new Set(inventory.map(r=>r.url));
      // The single-source closeout may need recovery from an absent push event.
      // Recheck exact main and reject an already-retained original under the
      // existing transaction lock; the shared daily limit above remains intact.
      if(batch==='policy-closeout-1'){
        assertPolicyCloseoutUnretained(targets,prior);
        await assertExactMain();
      }
      if(batch===GOVERNMENT_PDF_BATCH)await assertExactMain();
      await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch,state:'started',auth:'existing-protected-neon-role-switch'})),PRESEASON_EVENT_TYPE,true);
      const rows:Array<{lrlId:string;seat:string;sourceUrl:string;state:string;bodySha256?:string;bodyBytes?:number;observedAt?:string;identityNameMentioned?:boolean;claimedPublicationAt?:string|null;receiptSha256?:string}>=[];
      for(const {target,data:{receipt,raw}} of captured){
        const common={lrlId:target.lrlId,seat:target.seat,sourceUrl:target.url};
        if(prior.has(target.url)){rows.push({...common,state:'previously_archived'});continue;}
        const digest=await retainPreseasonSourceInTransaction(client,target,receipt,raw);
        rows.push({...common,state:'archived_review_required',bodySha256:receipt.bodySha256,bodyBytes:receipt.bodyBytes,observedAt:receipt.observedAt,identityNameMentioned:receipt.identityNameMentioned,claimedPublicationAt:receipt.claimedPublicationAt,receiptSha256:digest});
      }
      for(const failure of failures)rows.push(prior.has(failure.sourceUrl)?{...failure,state:'previously_archived'}:failure);
      const good=rows.filter(r=>r.state==='archived_review_required'),existing=rows.filter(r=>r.state==='previously_archived');
      const summary={batch,targets:targets.length,attempted:budget.requests,bytes:budget.bytes,rawBodiesRetained:good.length,membersObserved:new Set(good.map(r=>r.lrlId)).size,previouslyArchived:existing.length,failed:rows.length-good.length-existing.length,servingEvidenceCreated:0};
      await storeBlob(client,Buffer.from(JSON.stringify(batch===GOVERNMENT_PDF_BATCH?governmentArchiveTerminalEvent(runId,day,summary):{schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch,state:summary.failed?'partial_failure':'completed',summary})),PRESEASON_EVENT_TYPE,true);
      return {rows,summary};
    });
    // Only after commit; no credentials, raw text, or incidental contacts.
    console.log('PRESEASON_SOURCE_SUMMARY '+JSON.stringify(result.summary));
    for(const row of result.rows)console.log('PRESEASON_SOURCE_RECEIPT '+JSON.stringify(row));
    if(result.summary.failed)process.exitCode=1;
  }finally{await db.end();}
}
main().catch((e:unknown)=>{
 const msg=e instanceof Error?e.message:'';
 // Never print arbitrary exception messages/stacks (they may contain DB connection
 // details, SQL, credentials or source bodies). Fixed internal codes only.
 const allow:Record<string,string>={
  'Existing Neon archive approval gate failed':'APPROVAL_GATE',
  'Reviewed archive revision is not current main':'MAIN_CHANGED',
  'Configured VotePredict project mismatch':'PROJECT_MISMATCH',
  'No verified House source bodies captured':'HOUSE_NO_CAPTURE',
  'Canonical historical baseline drift':'HOUSE_BASELINE_DRIFT',
  'Preseason archive daily slot unavailable':'DAILY_SLOT',
  'Production archive target mismatch':'TARGET_MISMATCH',
  'Archive owner endpoint fingerprint mismatch':'ENDPOINT_MISMATCH',
  'Archive transaction locked':'TRANSACTION_LOCK',
  'Invalid government archive terminal summary':'INVALID_TERMINAL_SUMMARY'
 };
 const code=allow[msg]??(/^(?:HOUSE_ORIGINAL|STATE_ORIGINAL|DISCOVERY|SUPPLEMENTAL|ADDITIONAL_MN|MN_DETAIL|MN_OVERSIZE|BLAINE)_[A-Z0-9_]{1,80}$/.test(msg)?msg:'UNCLASSIFIED');
 const sqlstate=typeof (e as {code?:unknown})?.code==='string'&&/^[0-9A-Z]{5}$/.test(String((e as {code?:unknown}).code))?String((e as {code?:unknown}).code):null;
 console.error('PRESEASON_ARCHIVE_FAILURE '+JSON.stringify({stage:archiveStage,code,sqlstate}));
 console.error('Existing Neon preseason archive failed closed; no successful commit claimed.');
 process.exitCode=1;
});

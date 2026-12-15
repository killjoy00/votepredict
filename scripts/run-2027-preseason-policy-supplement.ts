import {readFileSync} from 'node:fs';
import {freedomPolicySelected,freedomPolicyPlan,bindFreedomPolicy,assertFreedomUnadmitted,FREEDOM_CLOSEOUT,FREEDOM_POLICY_BATCH} from '../src/operations/2027-preseason-freedom-questionnaire-review.js';
import {gamblingPolicySelected,GAMBLING_POLICY_BATCH} from '../src/evidence/2027-gambling-policy-pins.js';
import {gamblingPolicyPlan,bindRetainedGamblingPolicy,assertGamblingBatchUnadmitted} from '../src/operations/2027-preseason-gambling-policy-review.js';
import {POLICY_VALIDATION_TYPE} from '../src/operations/2027-preseason-exact-policy-review.js';
import {Pool} from 'pg';
import {educationPolicyManifest,bindEducationPolicy,educationCloseoutSelected,EDUCATION_CLOSEOUT_FILE} from '../src/operations/2027-preseason-education-policy-review.js';
import type {BlobRow} from '../src/legislators/preseason-education-original.js';
import {supplementManifest,bindSupplement,PRIOR_TYPES,SUPPLEMENT_TYPE,SUPPLEMENT_BATCH_C,selectedSupplementFile,supplementFiles,validateHomepageDispositions} from '../src/operations/2027-preseason-policy-supplement.js';
import {PRESEASON_RECEIPT_TYPE,PRESEASON_EVENT_TYPE} from '../src/operations/2027-preseason-evidence-archive.js';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {ARCHIVE_PROJECT,ARCHIVE_OWNER,ARCHIVE_ROLE,assertArchiveConnection,withRestrictedArchiveTransaction} from '../src/operations/2027-preseason-existing-neon-archive.js';
import {storeBlob} from '../src/operations/2027-daily-collection.js';
const read=(n:string)=>readFileSync('docs/evaluation/source-proof/'+n,'utf8');
const rosterRaw=read('2027-preseason-roster-20261126.json'),pilot=JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json'));
const plan=(file:{filename:string;batch:string})=>{const result=supplementManifest(read(file.filename),rosterRaw,pilot);if(result.m.batch!==file.batch)throw Error('supplement_file_binding');return result;};
let stage='approval';
async function main(){
 if(process.argv.length!==3)throw Error('supplement_mode');
 if(process.argv[2]==='--plan'){const freedom=freedomPolicyPlan();console.log(JSON.stringify({batch:FREEDOM_POLICY_BATCH,records:1,observations:Object.keys(freedom.questionDigests).length,newSourceDownloads:0}));const gambling=gamblingPolicyPlan();console.log(JSON.stringify({batch:'2026-12-02-gambling-retained-policy',records:gambling.length,observations:gambling.length,newSourceDownloads:0}));const education=educationPolicyManifest(read(EDUCATION_CLOSEOUT_FILE));console.log(JSON.stringify({filename:EDUCATION_CLOSEOUT_FILE,records:education.records.length,observations:education.records.reduce((n,r)=>n+r.statements.length,0),newSourceDownloads:0}));for(const file of supplementFiles()){const {m,observations}=plan(file);console.log(JSON.stringify({filename:file.filename,records:m.records.length,observations,newSourceDownloads:0}));}for(const filename of ['2027-pilot-2-homepage-dispositions-20261128.json','2027-pilot-3-homepage-dispositions-20261129.json']){const dispositions=validateHomepageDispositions(read(filename),rosterRaw,pilot);console.log(JSON.stringify({filename,repositoryOnlyDispositions:dispositions.records.length}));}return;}
 if(process.argv[2]!=='--archive')throw Error('supplement_mode');
 const e=process.env,event=JSON.parse(readFileSync(e.GITHUB_EVENT_PATH!,'utf8'));
 if(e.VERCEL||e.GITHUB_REPOSITORY!=='killjoy00/votepredict'||event.repository?.full_name!==e.GITHUB_REPOSITORY||event.repository?.default_branch!=='main'||
 e.GITHUB_REF!=='refs/heads/main'||e.GITHUB_EVENT_NAME!=='push'||e.GITHUB_RUN_ATTEMPT!=='1'||!(/^\d{1,20}$/.test(e.GITHUB_RUN_ID??''))||
 e.GITHUB_WORKFLOW_REF!=='killjoy00/votepredict/.github/workflows/2027-preseason-policy-supplement.yml@refs/heads/main'||
 e.POLICY_SUPPLEMENT_CI_VERIFIED!=='true'||e.VOTEPREDICT_NEON_PROJECT_ID!==ARCHIVE_PROJECT||event.after!==e.GITHUB_SHA||event.head_commit?.id!==e.GITHUB_SHA||
 event.forced===true||event.deleted===true)throw Error('supplement_approval');
 const education=educationCloseoutSelected(event.head_commit?.message??'')?educationPolicyManifest(read(EDUCATION_CLOSEOUT_FILE)):null;
 const gambling=gamblingPolicySelected(event.head_commit?.message??'')?gamblingPolicyPlan():null;
 const freedom=freedomPolicySelected(event.head_commit?.message??'')?freedomPolicyPlan():null;
 const legacy=education||gambling||freedom?null:plan(selectedSupplementFile(event.head_commit?.message??''));
 stage='exact_main';
 const assertExactMain=async()=>{
  const current=await fetch('https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main',{headers:{Authorization:'Bearer '+e.GITHUB_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!current.ok||(await current.json()).object?.sha!==e.GITHUB_SHA)throw Error('supplement_main');
 };
 await assertExactMain();
 stage='connection';
 const target=await discoverExistingVotePredictNeonConnection({apiKey:e.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});assertArchiveConnection(target);
 const db=new Pool({host:target.host,port:target.port,database:target.database,user:target.role,password:target.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{
   if(freedom){
    stage='freedom_locked_main_and_replay_guard';
    await assertExactMain();
    const f=FREEDOM_CLOSEOUT,p=freedom;
    // Any existing exact validation or supplement for this one member requires
    // independent review instead of creating a duplicate or overwriting history.
    const existing=await client.query<{n:number}>("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE media_type=ANY($1::text[]) AND convert_from(body,'UTF8')::jsonb->>'lrlId'=$2",[[SUPPLEMENT_TYPE,POLICY_VALIDATION_TYPE],f.lrlId]);
    assertFreedomUnadmitted(existing.rows);
    const receipts=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'sourceUrl'=$2 ORDER BY sha256 LIMIT 2",[PRESEASON_RECEIPT_TYPE,f.sourceUrl])).rows;
    const originals=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=$1 AND media_type='application/octet-stream' AND octet_length(body)=$2 LIMIT 2",[p.sourceBodySha256,p.sourceBodyBytes])).rows;
    const events=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'runId'=$2 ORDER BY sha256 LIMIT 3",[PRESEASON_EVENT_TYPE,p.sourceRunId])).rows;
    const prior=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=ANY($1::text[]) AND convert_from(body,'UTF8')::jsonb->>'lrlId'=$2 ORDER BY sha256 LIMIT 41",[PRIOR_TYPES,f.lrlId])).rows;
    if(receipts.length!==1||originals.length!==1)throw Error('freedom_source_inventory');
    stage='freedom_exact_source_binding';
    const record=bindFreedomPolicy(p,receipts[0],originals[0],events,prior);
    if(record.batch!==FREEDOM_POLICY_BATCH||record.statements.length!==16)throw Error('freedom_review_count');
    stage='freedom_locked_preappend_main';await assertExactMain();
    stage='freedom_append';await storeBlob(client,Buffer.from(JSON.stringify(record)),SUPPLEMENT_TYPE,true);
    stage='commit';return {written:1,newExactObservations:16,newSourceDownloads:0,canonicalWrites:0,modelChanges:0};
   }
   if(education){
    let written=0,added=0;
    for(const r of education.records){
      stage='education_exact_source_binding';
      const receipts=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'lrlId'=$2 AND convert_from(body,'UTF8')::jsonb->>'sourceKind'='published_education_questionnaire_pdf' ORDER BY sha256 LIMIT 2",[PRESEASON_RECEIPT_TYPE,r.lrlId])).rows;
      const events=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'runId'=$2 ORDER BY sha256 LIMIT 3",[PRESEASON_EVENT_TYPE,r.sourceRunId])).rows;
      const originals=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=$1 AND media_type='application/pdf' AND octet_length(body)=$2 LIMIT 2",[r.sourceBodySha256,r.sourceBodyBytes])).rows;
      const prior=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=ANY($1::text[]) AND convert_from(body,'UTF8')::jsonb->>'lrlId'=$2 ORDER BY sha256 LIMIT 41",[PRIOR_TYPES,r.lrlId])).rows;
      const record=await bindEducationPolicy(education,r,receipts,originals,events,prior);
      stage='education_append';await storeBlob(client,Buffer.from(JSON.stringify(record)),SUPPLEMENT_TYPE,true);written++;added+=record.statements.length;
    }
    if(written!==2||added!==6)throw Error('education_review_count');
    stage='commit';return {written,newExactObservations:added,newSourceDownloads:0,canonicalWrites:0,modelChanges:0};
   }
   if(gambling){
    // Recovery of a missing push event must still pass the original exact-main,
    // marker, environment, CI and transaction-lock gates. Recheck under the
    // existing lock, and fail closed if any prior batch record already exists.
    stage='gambling_locked_main_and_replay_guard';
    await assertExactMain();
    const existing=await client.query<{n:number}>("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'batch'=$2",[SUPPLEMENT_TYPE,GAMBLING_POLICY_BATCH]);
    assertGamblingBatchUnadmitted(existing.rows);
    const loadExact=async(sha:string,type:string)=>{
      const rows=(await client.query<BlobRow>('SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=$1 AND media_type=$2 LIMIT 2',[sha,type])).rows;
      if(rows.length!==1)throw Error('gambling_missing_blob');
      return rows[0];
    };
    const records=[];
    for(const p of gambling){
      stage='gambling_exact_source_binding';
      const prior=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=ANY($1::text[]) AND convert_from(body,'UTF8')::jsonb->>'lrlId'=$2 ORDER BY sha256 LIMIT 41",[PRIOR_TYPES,p.lrlId])).rows;
      const events=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'runId'=$2 ORDER BY sha256 LIMIT 3",[PRESEASON_EVENT_TYPE,p.sourceRunId])).rows;
      const validationRows=(await client.query<BlobRow>("SELECT sha256,media_type,body FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'priorReviewSha256'=$2 ORDER BY sha256 LIMIT 2",[POLICY_VALIDATION_TYPE,p.priorReviewSha256])).rows;
      if(validationRows.length!==1)throw Error('gambling_validation_inventory');
      records.push(bindRetainedGamblingPolicy(p,await loadExact(p.sourceReceiptSha256,PRESEASON_RECEIPT_TYPE),await loadExact(p.sourceBodySha256,'application/octet-stream'),prior,validationRows[0],events));
    }
    if(records.length!==3||records.some(r=>r.statements.length!==1))throw Error('gambling_batch_count');
    stage='gambling_locked_preappend_main';
    await assertExactMain();
    stage='gambling_append';
    for(const record of records)await storeBlob(client,Buffer.from(JSON.stringify(record)),SUPPLEMENT_TYPE,true);
    stage='commit';return {written:records.length,newExactObservations:records.length,newSourceDownloads:0,canonicalWrites:0,modelChanges:0};
   }
   if(!legacy)throw Error('supplement_selection');
   const {m,observations}=legacy;
   stage='ledger';
   const isC=m.batch===SUPPLEMENT_BATCH_C;
   const events=(await client.query<{valid:boolean;summary:any;batch:string}>("SELECT encode(sha256(body),'hex')=sha256 AS valid,convert_from(body,'UTF8')::jsonb->'summary' AS summary,convert_from(body,'UTF8')::jsonb->>'batch' AS batch FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'runId'=$2 AND convert_from(body,'UTF8')::jsonb->>'state'=$3 LIMIT 2",[PRESEASON_EVENT_TYPE,m.sourceRunId,isC?'partial_failure':'completed'])).rows;
   if(events.length!==1||!events[0].valid||events[0].summary?.rawBodiesRetained<m.records.length||events[0].summary?.servingEvidenceCreated!==0)throw Error('supplement_ledger');
   if(isC){
    const ev=events[0];
    const start=(await client.query<{n:number;valid:number}>("SELECT count(*)::int AS n,count(*) FILTER(WHERE encode(sha256(body),'hex')=sha256)::int AS valid FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'runId'=$2 AND convert_from(body,'UTF8')::jsonb->>'state'='started'",[PRESEASON_EVENT_TYPE,m.sourceRunId])).rows[0];
    if(start?.n!==1||start?.valid!==1||ev.batch!=='pilot-3'||ev.summary?.targets!==29||ev.summary?.attempted!==29||ev.summary?.rawBodiesRetained!==28||ev.summary?.failed!==1)throw Error('supplement_c_ledger');
   }
   const load=async(sha:string,type:string)=>{
    const a=(await client.query<{body:Buffer}>('SELECT body FROM evidence_content_blobs WHERE sha256=$1 AND media_type=$2',[sha,type])).rows;
    if(a.length!==1)throw Error('supplement_missing');
    return a[0].body;
   };
   let written=0,added=0;
   for(const r of m.records){
    stage='prior_inventory_and_source_binding';
    const prior=(await client.query<{sha256:string;body:Buffer;media_type:string}>("SELECT sha256,body,media_type FROM evidence_content_blobs WHERE media_type=ANY($1::text[]) AND convert_from(body,'UTF8')::jsonb->>'lrlId'=$2 ORDER BY sha256 LIMIT 41",[PRIOR_TYPES,r.lrlId])).rows;
    const record=bindSupplement(m,r,await load(r.sourceReceiptSha256,PRESEASON_RECEIPT_TYPE),await load(r.sourceBodySha256,'application/octet-stream'),prior);
    stage='append';await storeBlob(client,Buffer.from(JSON.stringify(record)),SUPPLEMENT_TYPE,true);
    written++;added+=record.statements.length;
   }
   if(written!==m.records.length||added!==observations)throw Error('supplement_count');
   stage='commit';return {written,newExactObservations:added,newSourceDownloads:0,canonicalWrites:0,modelChanges:0};
  });
  console.log('POLICY_SUPPLEMENT_SUMMARY '+JSON.stringify(result));
 }finally{await db.end();}
}
main().catch(()=>{console.error('POLICY_SUPPLEMENT_FAILED '+JSON.stringify({stage}));process.exitCode=1;});

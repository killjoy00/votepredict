import {readFileSync} from 'node:fs';
import {Pool} from 'pg';
import {policyReviewManifest,bindPolicyReview,bindHomepageAttributedPolicyReview,POLICY_BATCH_C,POLICY_PILOT2_RUN,POLICY_PILOT3_RUN,selectedPolicyReviewFile,policyReviewFiles,POLICY_PRIOR_TYPE,POLICY_VALIDATION_TYPE} from '../src/operations/2027-preseason-exact-policy-review.js';
import {PRESEASON_RECEIPT_TYPE,PRESEASON_EVENT_TYPE} from '../src/operations/2027-preseason-evidence-archive.js';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {ARCHIVE_PROJECT,ARCHIVE_OWNER,ARCHIVE_ROLE,assertArchiveConnection,withRestrictedArchiveTransaction} from '../src/operations/2027-preseason-existing-neon-archive.js';
import {storeBlob} from '../src/operations/2027-daily-collection.js';
const read=(n:string)=>readFileSync('docs/evaluation/source-proof/'+n,'utf8');
const plan=(filename:string)=>policyReviewManifest(read(filename),read('2027-preseason-roster-20261126.json'),JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json')));
let stage='approval';
async function main(){
 if(process.argv[2]==='--plan'&&process.argv.length===3){for(const filename of policyReviewFiles()){const {m,observations}=plan(filename);console.log(JSON.stringify({filename,records:m.records.length,observations,newSourceDownloads:0,newObservations:0}));}return;}
 if(process.argv[2]!=='--archive'||process.argv.length!==3)throw Error('policy_mode');
 const e=process.env,event=JSON.parse(readFileSync(e.GITHUB_EVENT_PATH!,'utf8'));
 if(e.VERCEL||e.GITHUB_REPOSITORY!=='killjoy00/votepredict'||event.repository?.full_name!==e.GITHUB_REPOSITORY||event.repository?.default_branch!=='main'||
 e.GITHUB_REF!=='refs/heads/main'||e.GITHUB_EVENT_NAME!=='push'||e.GITHUB_RUN_ATTEMPT!=='1'||!(/^\d{1,20}$/.test(e.GITHUB_RUN_ID??''))||
 e.GITHUB_WORKFLOW_REF!=='killjoy00/votepredict/.github/workflows/2027-preseason-exact-policy-review.yml@refs/heads/main'||
 e.POLICY_REVIEW_CI_VERIFIED!=='true'||e.VOTEPREDICT_NEON_PROJECT_ID!==ARCHIVE_PROJECT||event.after!==e.GITHUB_SHA||event.head_commit?.id!==e.GITHUB_SHA||
 event.forced===true||event.deleted===true)throw Error('policy_approval');
 const {m,observations}=plan(selectedPolicyReviewFile(event.head_commit?.message??''));
 stage='exact_main';
 const current=await fetch('https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main',{headers:{Authorization:'Bearer '+e.GITHUB_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!current.ok||(await current.json()).object?.sha!==e.GITHUB_SHA)throw Error('policy_main');
 stage='connection';
 const target=await discoverExistingVotePredictNeonConnection({apiKey:e.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});assertArchiveConnection(target);
 const db=new Pool({host:target.host,port:target.port,database:target.database,user:target.role,password:target.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
   const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{
     stage='ledger';
     const isC=m.batch===POLICY_BATCH_C;
     const runs=isC?[POLICY_PILOT2_RUN,POLICY_PILOT3_RUN]:[m.sourceRunId];
     for(const run of runs){
       const partial=isC&&run===POLICY_PILOT3_RUN;
       const events=(await client.query<{valid:boolean;summary:any;batch:string}>("SELECT encode(sha256(body),'hex')=sha256 AS valid,convert_from(body,'UTF8')::jsonb->'summary' AS summary,convert_from(body,'UTF8')::jsonb->>'batch' AS batch FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'runId'=$2 AND convert_from(body,'UTF8')::jsonb->>'state'=$3 LIMIT 2",[PRESEASON_EVENT_TYPE,run,partial?'partial_failure':'completed'])).rows;
       if(events.length!==1||!events[0].valid||events[0].summary?.rawBodiesRetained<m.records.length||events[0].summary?.servingEvidenceCreated!==0)throw Error('policy_ledger');
       if(isC){
         const expected=partial?28:29,ev=events[0];
         const start=(await client.query<{n:number;valid:number}>("SELECT count(*)::int AS n,count(*) FILTER(WHERE encode(sha256(body),'hex')=sha256)::int AS valid FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'runId'=$2 AND convert_from(body,'UTF8')::jsonb->>'state'='started'",[PRESEASON_EVENT_TYPE,run])).rows[0];
         if(start?.n!==1||start?.valid!==1||ev.batch!==(partial?'pilot-3':'pilot-2')||ev.summary?.targets!==29||ev.summary?.attempted!==29||ev.summary?.rawBodiesRetained!==expected||ev.summary?.failed!==(partial?1:0))throw Error('policy_c_ledger');
       }
     }
     const ids=m.records.map((r:any)=>r.priorReviewSha256);
     const dup=(await client.query<{n:number}>("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE media_type=$1 AND convert_from(body,'UTF8')::jsonb->>'priorReviewSha256'=ANY($2::text[])",[POLICY_VALIDATION_TYPE,ids])).rows[0]?.n;
     if(dup!==0)throw Error('policy_already_reviewed');
     const load=async(sha:string,type:string)=>{
       const a=(await client.query<{body:Buffer}>('SELECT body FROM evidence_content_blobs WHERE sha256=$1 AND media_type=$2',[sha,type])).rows;
       if(a.length!==1)throw Error('policy_blob_missing');
       return a[0].body;
     };
     let written=0,validated=0;
     for(const r of m.records){
       stage='exact_source_binding';
       const receipt=await load(r.sourceReceiptSha256,PRESEASON_RECEIPT_TYPE),prior=await load(r.priorReviewSha256,POLICY_PRIOR_TYPE),source=await load(r.sourceBodySha256,'application/octet-stream');
       const h=r.homepageAttribution;
       const record=h?bindHomepageAttributedPolicyReview(m,r,receipt,prior,source,await load(h.sourceReceiptSha256,PRESEASON_RECEIPT_TYPE),await load(h.sourceBodySha256,'application/octet-stream')):bindPolicyReview(m,r,receipt,prior,source);
       stage='append';
       await storeBlob(client,Buffer.from(JSON.stringify(record)),POLICY_VALIDATION_TYPE,true);
       written++;validated+=record.validations.length;
     }
     if(written!==m.records.length||validated!==observations)throw Error('policy_count');
     stage='commit';
     return {written,validated,newSourceDownloads:0,newObservations:0,canonicalWrites:0,modelChanges:0};
   });
   console.log('EXACT_POLICY_REVIEW_SUMMARY '+JSON.stringify(result));
 }finally{await db.end();}
}
main().catch(()=>{console.error('EXACT_POLICY_REVIEW_FAILED '+JSON.stringify({stage}));process.exitCode=1;});

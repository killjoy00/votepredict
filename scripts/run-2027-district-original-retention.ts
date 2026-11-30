import {readFileSync} from 'node:fs';
import {Pool,type PoolClient} from 'pg';
import {fetchOpeningElectionDistrictOriginal} from '../src/operations/2027-opening-election-source.js';
import {districtOriginalPlan,districtOriginalRun,verifyDistrictExport,verifyDistrictReviewParity,chicagoDay,sha256,DISTRICT_ORIGINALS,DISTRICT_ORIGINAL_BATCH,DISTRICT_ORIGINAL_TYPE,DISTRICT_ORIGINAL_ROSTER_SHA} from '../src/operations/2027-district-original-retention.js';
import {ARCHIVE_PROJECT,ARCHIVE_OWNER,ARCHIVE_ROLE,assertArchiveConnection,withRestrictedArchiveTransaction} from '../src/operations/2027-preseason-existing-neon-archive.js';
import {PRESEASON_EVENT_TYPE} from '../src/operations/2027-preseason-evidence-archive.js';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {storeBlob} from '../src/operations/2027-daily-collection.js';
const read=(name:string)=>readFileSync('docs/evaluation/source-proof/'+name,'utf8');
const plan=districtOriginalPlan(read('2027-preseason-roster-20261126.json'),read('2027-preseason-district-context-20261127.json'));
async function preflight(client:PoolClient,day:string){
  const rows=(await client.query<{sha256:string;body:Buffer;accepted_day:string}>("SELECT sha256,body,to_char(accepted_at AT TIME ZONE 'America/Chicago','YYYY-MM-DD') AS accepted_day FROM evidence_content_blobs WHERE media_type=$1 ORDER BY sha256 LIMIT 101",[PRESEASON_EVENT_TYPE])).rows;
  if(rows.length>=101||rows.some(r=>r.body.length>131072||sha256(r.body)!==r.sha256))throw Error('district_original_ledger_integrity');
  const events=rows.map(r=>({j:JSON.parse(r.body.toString('utf8')),acceptedDay:r.accepted_day}));
  if(events.some(e=>e.j.schemaVersion!=='2027-preseason-archive-event-v1'||e.j.day!==e.acceptedDay)||
    events.some(e=>e.j.day===day||e.j.batch===DISTRICT_ORIGINAL_BATCH))throw Error('district_original_daily_or_prior_attempt');
  const starts=events.filter(e=>e.j.batch==='education-2'&&e.j.state==='started');
  if(starts.length!==1||starts[0].j.day>=day||events.filter(e=>e.j.batch==='education-2'&&e.j.day===starts[0].j.day&&e.j.runId===starts[0].j.runId&&['completed','partial_failure'].includes(e.j.state)).length!==1)throw Error('district_original_education_precondition');
  const existing=(await client.query<{n:number}>('SELECT count(*)::int AS n FROM evidence_content_blobs WHERE media_type=$1',[DISTRICT_ORIGINAL_TYPE])).rows[0]?.n;
  if(existing!==0)throw Error('district_original_existing');
  return sha256(rows.map(r=>r.sha256).join('\n'));
}
async function currentMain(){
  const res=await fetch('https://api.github.com/repos/killjoy00/votepredict/git/ref/heads/main',{redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json'}});
  if(!res.ok||(await res.json()).object?.sha!==process.env.GITHUB_SHA)throw Error('district_original_main_changed');
}
async function main(){
  if(process.argv.length!==3)throw Error('district_original_mode');
  if(process.argv[2]==='--plan'){console.log('DISTRICT_ORIGINAL_PLAN '+JSON.stringify({sources:DISTRICT_ORIGINALS,checkpointSha256:plan.checkpointSha256,reportedTallies:198,held:3,earliestDay:'2026-12-02',sourceRequests:0,productionWrites:0}));return;}
  if(process.argv[2]!=='--archive'||process.env.VOTEPREDICT_NEON_PROJECT_ID!==ARCHIVE_PROJECT)throw Error('district_original_mode');
  const {day,runId}=districtOriginalRun(process.env,JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!,'utf8')),new Date());
  await currentMain();
  const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY??'',projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
  assertArchiveConnection(neon);
  const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
  try{
    const fingerprint=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,c=>preflight(c,day));
    // Exactly two bounded public source calls. No redirects or fallback URLs.
    const fetched=await Promise.allSettled([fetchOpeningElectionDistrictOriginal('house'),fetchOpeningElectionDistrictOriginal('senate')]);
    const h=fetched[0],s=fetched[1];
    let verified:undefined|{house:ReturnType<typeof verifyDistrictExport>;senate:ReturnType<typeof verifyDistrictExport>;rows:ReturnType<typeof verifyDistrictReviewParity>};
    if(h.status==='fulfilled'&&s.status==='fulfilled'){
      try{const house=verifyDistrictExport('house',h.value,new Date()),senate=verifyDistrictExport('senate',s.value,new Date());verified={house,senate,rows:verifyDistrictReviewParity(plan,house,senate)};}catch{/* changed or unverified export: hold the entire batch */}
    }
    await currentMain();
    if(chicagoDay(new Date())!==day)throw Error('district_original_day_changed');
    const result=await withRestrictedArchiveTransaction(db,ARCHIVE_OWNER,ARCHIVE_ROLE,async client=>{
      if(await preflight(client,day)!==fingerprint||chicagoDay(new Date())!==day)throw Error('district_original_ledger_changed');
      const common={schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch:DISTRICT_ORIGINAL_BATCH};
      await storeBlob(client,Buffer.from(JSON.stringify({...common,state:'started',auth:'existing-protected-neon-role-switch'})),PRESEASON_EVENT_TYPE,true);
      let reviewSha256:string|null=null;
      if(verified&&h.status==='fulfilled'&&s.status==='fulfilled'){
        // Recheck source age and raw bytes inside the guarded transaction.
        verifyDistrictExport('house',h.value,new Date());verifyDistrictExport('senate',s.value,new Date());
        await storeBlob(client,h.value.raw,'application/octet-stream');
        await storeBlob(client,s.value.raw,'application/octet-stream');
        reviewSha256=await storeBlob(client,Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-district-original-review-v1',session:'2027-2028',runId,day,rosterSha256:DISTRICT_ORIGINAL_ROSTER_SHA,checkpointSha256:plan.checkpointSha256,priorProbe:plan.checkpoint.sourceRun,sources:[verified.house.receipt,verified.senate.receipt],rows:verified.rows,reportedTallies:198,held:3,rawBodiesRetained:true,certifiedTallyProved:false,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0})),DISTRICT_ORIGINAL_TYPE,true);
      }
      const summary={batch:DISTRICT_ORIGINAL_BATCH,targets:2,attempted:2,rawBodiesRetained:verified?2:0,membersObserved:0,previouslyArchived:0,failed:verified?0:2,districtTalliesReviewed:verified?198:0,recountSeatsHeld:3,reviewSha256,servingEvidenceCreated:0};
      await storeBlob(client,Buffer.from(JSON.stringify({...common,state:verified?'completed':'partial_failure',summary})),PRESEASON_EVENT_TYPE,true);
      return summary;
    });
    console.log('DISTRICT_ORIGINAL_RETENTION '+JSON.stringify(result));
    if(result.failed)process.exitCode=1;
  }finally{await db.end();}
}
main().catch(()=>{console.error('District original retention failed closed; independently check ledger before retry.');process.exitCode=1;});

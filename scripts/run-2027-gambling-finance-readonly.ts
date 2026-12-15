import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {Pool} from 'pg';
import {assertGamblingFinanceReadOnlyApproval,assertFinanceLayoutReplayMode} from '../src/evidence/2027-gambling-finance-execution-plan.js';
import {reviewFinanceContributionBlocks} from '../src/evidence/2027-gambling-finance-transaction-candidates.js';
import {buildGamblingFinanceScanPlan,locateFinanceScheduleLeads,verifyFinanceScanOriginal,type BlobRow} from '../src/evidence/2027-gambling-finance-schedule-review.js';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {ARCHIVE_PROJECT,assertArchiveConnection} from '../src/operations/2027-preseason-existing-neon-archive.js';

async function main(){
 const read=(name:string)=>readFileSync('docs/evaluation/source-proof/'+name,'utf8');
 const shards=buildGamblingFinanceScanPlan(read('2027-preseason-roster-20261126.json'),read('2027-gambling-coverage-baseline-20261202.json'));
 if(process.argv.length===3&&process.argv[2]==='--plan'){
  console.log(JSON.stringify({reports:shards.flat().length,shards:shards.map((s,i)=>({shard:i+1,reports:s.length,bytes:s.reduce((n,t)=>n+t.bytes,0)})),source:'existing shared originals only',readOnly:true,automaticExecution:false,verifiedTransactions:0}));return;
 }
 // Explicit owner-approved execution context (protected workflow proposal)
 // only; never run on a PR or acquire another report from a publisher.
 if(process.argv.length!==4||process.argv[2]!=='--scan'||!/^(?:[1-9]|10|11)$/.test(process.argv[3])||
 process.env.VOTEPREDICT_NEON_PROJECT_ID!==ARCHIVE_PROJECT||!process.env.NEON_API_KEY)throw Error('FINANCE_SCAN_APPROVAL');
 const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH??'','utf8'));
 assertGamblingFinanceReadOnlyApproval(process.env,event);
 assertFinanceLayoutReplayMode(event,false);
 const targets=shards[Number(process.argv[3])-1];
 if(!targets?.length||targets.length>20||targets.reduce((n,t)=>n+t.bytes,0)>16*1024*1024)throw Error('FINANCE_SCAN_SHARD');
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY,projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  const client=await db.connect();
  try{
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   await client.query("SET LOCAL statement_timeout='15s'");
   const check=(await client.query<{read_only:string;isolation:string;recovery:boolean}>("SELECT current_setting('transaction_read_only') AS read_only, current_setting('transaction_isolation') AS isolation, pg_is_in_recovery() AS recovery")).rows[0];
   if(check?.read_only!=='on'||check.isolation!=='repeatable read'||check.recovery!==false)throw Error('FINANCE_SCAN_READ_ONLY');
   const results=[];
   for(const t of targets){
    const rows=(await client.query<BlobRow>('SELECT sha256,media_type,body FROM evidence_content_blobs WHERE sha256=ANY($1::text[])',[ [t.reviewSha256,t.validationSha256,t.originalSha256] ])).rows;
    const raw=verifyFinanceScanOriginal(t,rows);
    const text=execFileSync('pdftotext',['-layout','-','-'],{input:raw,encoding:'utf8',timeout:6000,maxBuffer:2_000_000,stdio:['pipe','pipe','ignore']});
    results.push({lrlId:t.lrlId,registration:t.registration,originalSha256:t.originalSha256,...locateFinanceScheduleLeads(text),reportUrl:t.reportUrl,contributionBlockReview:reviewFinanceContributionBlocks(text)});
   }
   await client.query('ROLLBACK');
   console.log(JSON.stringify({shard:Number(process.argv[3]),reports:results.length,readOnly:true,verifiedTransactions:0,results}));
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }finally{await db.end();}
}
main().catch(()=>{console.error('Gambling finance diagnostic failed closed; no verified transactions claimed.');process.exitCode=1;});

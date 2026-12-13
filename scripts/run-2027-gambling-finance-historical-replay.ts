// Exact retained-original page replay. No raw text/bytes leave this process.
// This is a machine diagnostic, never a substitute for visual column review.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {Pool} from 'pg';
import {validateExecutionQueue,QUEUE_PATH,assertGamblingFinanceReadOnlyApproval,assertFinanceLayoutReplayMode,exactHistoricalLayoutShards,exactFinanceBridgeShards,FINANCE_BRIDGE_QUEUE} from '../src/evidence/2027-gambling-finance-execution-plan.js';
import {reviewFinanceContributionBlocks} from '../src/evidence/2027-gambling-finance-transaction-candidates.js';
import {reviewExactHistoricalFinanceLocator,reviewBridgedHistoricalFinanceLocator} from '../src/evidence/2027-gambling-finance-exact-layout.js';
import {discoverExistingVotePredictNeonConnection} from '../src/operations/senate-media-neon-api-readonly.js';
import {ARCHIVE_PROJECT,assertArchiveConnection} from '../src/operations/2027-preseason-existing-neon-archive.js';
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const read=(p:string)=>readFileSync(p,'utf8');
const limit=2*1024*1024;
async function main(){
 const plan=validateExecutionQueue(read(QUEUE_PATH),read('docs/evaluation/source-proof/2027-preseason-roster-20261126.json'),read('docs/evaluation/source-proof/2027-gambling-coverage-baseline-20261202.json'));
 if(process.argv.length===3&&process.argv[2]==='--plan'){
  console.log(JSON.stringify({...plan.summary,historicalShardSizes:plan.historical.map(s=>({originals:s.length,pages:s.reduce((n,g)=>n+g.pages.length,0)})),layoutShardSizes:exactHistoricalLayoutShards(plan).map(s=>({originals:s.length,pages:s.reduce((n,g)=>n+g.pages.length,0),targets:s.reduce((n,g)=>n+g.pages.reduce((m,p)=>m+p.targets.length,0),0)})),bridgeShardSizes:exactFinanceBridgeShards(plan,read(FINANCE_BRIDGE_QUEUE)).map(s=>({originals:s.length,pages:s.reduce((n,g)=>n+g.pages.length,0),locators:s.reduce((n,g)=>n+g.pages.reduce((m,p)=>m+p.targets.reduce((k,t)=>k+t.locators.length,0),0),0)}))}));return;
 }
 const layoutOnly=process.argv[2]==='--layout-replay',bridgeOnly=process.argv[2]==='--layout-bridge';
 if(process.argv.length!==4||(!layoutOnly&&!bridgeOnly&&process.argv[2]!=='--replay')||!/^[1-3]$/.test(process.argv[3])||
 process.env.VOTEPREDICT_NEON_PROJECT_ID!==ARCHIVE_PROJECT||!process.env.NEON_API_KEY)throw Error('FINANCE_REPLAY_APPROVAL');
 const event=JSON.parse(read(process.env.GITHUB_EVENT_PATH??''));
 assertGamblingFinanceReadOnlyApproval(process.env,event);
 assertFinanceLayoutReplayMode(event,layoutOnly,bridgeOnly);
 const groups=(bridgeOnly?exactFinanceBridgeShards(plan,read(FINANCE_BRIDGE_QUEUE)):layoutOnly?exactHistoricalLayoutShards(plan):plan.historical)[Number(process.argv[3])-1];
 const neon=await discoverExistingVotePredictNeonConnection({apiKey:process.env.NEON_API_KEY,projectId:ARCHIVE_PROJECT,preferredDatabase:'votepredict',requirePrimary:true});
 assertArchiveConnection(neon);
 const db=new Pool({host:neon.host,port:neon.port,database:neon.database,user:neon.role,password:neon.password,ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:10000});
 try{
  const client=await db.connect();let opened=false;
  try{
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');opened=true;
   await client.query("SET LOCAL statement_timeout='15s'");
   const check=(await client.query("SELECT current_setting('transaction_read_only') AS ro,current_setting('transaction_isolation') AS iso,pg_is_in_recovery() AS recovery")).rows[0];
   if(check?.ro!=='on'||check?.iso!=='repeatable read'||check?.recovery!==false)throw Error('FINANCE_REPLAY_READONLY');
   const results=[];let totalBytes=0;
   for(const g of groups){
    const reportIds=[...new Set(g.pages.flatMap(p=>p.reportVersionIds))];
    const meta=(await client.query('SELECT report_version_id, full_original_pdf_sha256 AS sha, full_original_pdf_bytes AS bytes FROM cfb_official_senate_pdf_versions WHERE report_version_id=ANY($1::text[])',[reportIds])).rows;
    if(meta.length!==reportIds.length||new Set(meta.map(x=>x.report_version_id)).size!==reportIds.length||
      meta.some(x=>!reportIds.includes(x.report_version_id)||x.sha!==g.sha||!Number.isSafeInteger(Number(x.bytes)))||
      new Set(meta.map(x=>Number(x.bytes))).size!==1){
     results.push({originalSha256:g.sha,status:'registry_pin_hold',pages:g.pages.map(p=>({page:p.page,keys:p.targets.map(t=>t.legacyRowKey)}))});continue;
    }
    const size=Number(meta[0].bytes);
    if(size<300||size>limit||totalBytes+size>16*1024*1024){
     results.push({originalSha256:g.sha,status:'byte_limit_hold',pages:g.pages.map(p=>({page:p.page,keys:p.targets.map(t=>t.legacyRowKey)}))});continue;
    }
    const bodies=(await client.query('SELECT byte_length,original_pdf FROM cfb_finance_pdf_body_captures WHERE pdf_sha256=$1 AND byte_length BETWEEN 300 AND $2',[g.sha,limit])).rows;
    if(bodies.length!==1||!Buffer.isBuffer(bodies[0].original_pdf)||Number(bodies[0].byte_length)!==size||
      bodies[0].original_pdf.length!==size||bodies[0].original_pdf.subarray(0,5).toString('ascii')!=='%PDF-'||sha(bodies[0].original_pdf)!==g.sha){
     results.push({originalSha256:g.sha,status:'original_integrity_hold',pages:g.pages.map(p=>({page:p.page,keys:p.targets.map(t=>t.legacyRowKey)}))});continue;
    }
    const body:Buffer=bodies[0].original_pdf;totalBytes+=size;
    const pages=[];
    for(const p of g.pages){
     const cache=(await client.query('SELECT raw_page_text FROM cfb_finance_report_schedule_pages WHERE pdf_sha256=$1 AND page_number=$2',[g.sha,p.page])).rows;
     const text=cache.length===1&&typeof cache[0].raw_page_text==='string'&&cache[0].raw_page_text.length<=2_000_000?cache[0].raw_page_text:null;
     const lines=text?.split(/\r?\n/)??[];
     let machine:ReturnType<typeof reviewFinanceContributionBlocks>|null=null;
     let extraction='extraction_hold';let freshText:string|null=null;
     try{
      const fresh=execFileSync('pdftotext',['-layout','-f',String(p.page),'-l',String(p.page),'-','-'],{input:body,encoding:'utf8',timeout:6000,maxBuffer:2_000_000,stdio:['pipe','pipe','ignore']});
      machine=reviewFinanceContributionBlocks(fresh);freshText=fresh;extraction='layout_text_replayed';
     }catch{/* no source content or exception text in output */}
     pages.push({page:p.page,extraction,cachePresent:text!==null,targets:p.targets.map(t=>{
      const locatorDigestMatches=t.locators.filter(l=>typeof lines[l.transactionLine-1]==='string'&&sha(lines[l.transactionLine-1])===l.transactionLineSha256).length;
      const candidates=machine?.candidates.filter(c=>c.registration===t.counterpartyRegistration&&c.date===t.date&&c.totalCents===t.amountCents)??[];
      // Only exact retained-original locators; preserve geometry holds and export no amounts/raw text.
      const layoutReviews=t.locators.map(l=>({reportVersionId:l.reportVersionId,transactionLine:l.transactionLine,review:freshText!==null&&typeof lines[l.transactionLine-1]==='string'&&sha(lines[l.transactionLine-1])===l.transactionLineSha256?(bridgeOnly&&text!==null?reviewBridgedHistoricalFinanceLocator(text,freshText,{originalSha256:g.sha,page:p.page,reportVersionId:l.reportVersionId},t,l):reviewExactHistoricalFinanceLocator(freshText,{originalSha256:g.sha,page:p.page,reportVersionId:l.reportVersionId},t,l)):{disposition:'locator_hold',visualReviewRequired:true,verifiedTransactions:0,visualCertifications:0}}));
      return {legacyRowKey:t.legacyRowKey,requiredReview:t.requiredReview,locatorDigestMatches,candidateMatches:candidates.length,layoutReviews,
        candidateLineSha256:candidates.length===1?candidates[0].transactionLineSha256:null,visualReviewRequired:true};
     })});
    }
    results.push({originalSha256:g.sha,status:'original_hash_rechecked',bytes:size,pages});
   }
   await client.query('ROLLBACK');opened=false;
   console.log(JSON.stringify({shard:Number(process.argv[3]),layoutOnly,bridgeOnly,originals:groups.length,readOnly:true,verifiedTransactions:0,visualCertifications:0,results}));
  }finally{if(opened)await client.query('ROLLBACK');client.release();}
 }finally{await db.end();}
}
main().catch(()=>{console.error('Finance original replay failed closed; no source content or certifications exported.');process.exitCode=1;});

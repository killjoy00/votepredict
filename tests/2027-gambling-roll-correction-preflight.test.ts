import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {Pool} from 'pg';
test('correction preflight pins four exact rolls and all 251 source choices; drift and dependencies fail closed',()=>{
 const output=execFileSync(process.execPath,['--input-type=module','-e',`import assert from 'node:assert/strict';import {buildCorrectionPlan,reconcileCorrectionReadback,preflightGamblingCorrections} from './scripts/plan-2027-gambling-roll-correction.mjs';const plan=buildCorrectionPlan();assert.equal(plan.reduce((n,r)=>n+r.choices.length,0),251);const rows=plan.map(p=>({ref:p.ref,event_key:p.eventKey,event_id:'synthetic',stored_bill:p.storedBill,occurred_on:p.date,yea_count:p.yeas,nay_count:p.nays,choices:p.choices,source_url:p.source.sourceUrl,stored_document_sha256:p.source.sha256,target_bill_id:'synthetic-target',forecast_resolution_count:0,paper_link_count:0}));const report=reconcileCorrectionReadback(plan,rows);assert.equal(report.matchedNamedChoices,251);assert.equal(report.writeReady,false);assert.ok(report.rows.every(r=>!r.issues.length));const changed=structuredClone(rows);changed[2].choices[0].choice=changed[2].choices[0].choice==='yea'?'nay':'yea';changed[2].target_bill_id=null;changed[2].paper_link_count=1;assert.deepEqual(reconcileCorrectionReadback(plan,changed).rows[2].issues,['named_choice_drift','target_bill_missing','fingerprinted_paper_link_dependency']);const calls=[];await assert.rejects(preflightGamblingCorrections({query:async(sql)=>{calls.push(sql);if(sql.trimStart().startsWith('WITH'))throw Error('fixture');}}),/fixture/);assert.equal(calls[0],'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal(calls.at(-1),'ROLLBACK');console.log('pass');`],{encoding:'utf8',timeout:30000});assert.equal(output.trim(),'pass');
});
const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('canonical correction preflight SQL executes read-only against migrated disposable PostgreSQL',{skip:!url},async()=>{
 const p=new Pool({connectionString:url});
 const c=await p.connect();
 try{
  // The new script has no connection setup and cannot write.
  const sqlSource=execFileSync(process.execPath,['--input-type=module','-e',`import {CANONICAL_CORRECTION_PREFLIGHT_SQL,buildCorrectionPlan} from './scripts/plan-2027-gambling-roll-correction.mjs';console.log(JSON.stringify({sql:CANONICAL_CORRECTION_PREFLIGHT_SQL,params:buildCorrectionPlan().map(({ref,eventKey,sessionSlug,targetBill})=>({ref,eventKey,sessionSlug,targetBill}))}));`],{encoding:'utf8',timeout:30000});
  const {sql,params}=JSON.parse(sqlSource);
  await c.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{const result=await c.query(sql,[JSON.stringify(params)]);assert.equal(result.rows.length,4);}finally{await c.query('ROLLBACK');}
 }finally{c.release();await p.end();}
});

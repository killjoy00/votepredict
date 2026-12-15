import test from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {BILL_DETAILS_SQL,STAGES_SQL,ROLLS_SQL,EVIDENCE_SQL,AUTHORS_SQL,VERSIONS_SQL,FORECASTS_SQL,MEMBER_VOTES_SQL,ROLES_SQL,FINANCE_SQL,EXACT_FINANCE_SQL,SHARED_GAMBLING_SQL} from '../src/gambling/workspace.js';
import {GAMBLING_NAMED_CHOICE_HOLDS_JSON,benchmarkQuestionEligible} from '../src/gambling/evidence-display.js';
import {BENCHMARK_VOTES_SQL,MEMBER_PROFILE_VOTES_SQL} from '../src/gambling/intelligence.js';
const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('all research SQL runs against migrated disposable PostgreSQL and preserves source and membership identity',{skip:!url},async()=>{
 if(!['localhost','127.0.0.1'].includes(new URL(url!).hostname))throw Error('Requires disposable local PostgreSQL');
 const pool=new Pool({connectionString:url,max:1}),c=await pool.connect();
 try{
  await c.query('BEGIN');
  async function id(sql:string,args:unknown[]){return (await c.query<{id:string}>(sql,args)).rows[0].id;}
  const key='gambling-'+process.pid+'-'+Date.now();
  const j=await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES($1,'Synthetic','US') RETURNING id",[key]);
  const s=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,'test','Synthetic term') RETURNING id",[j]);
  const s2=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,'test2','Other term') RETURNING id",[j]);
  const chamber=await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'house','House','lower') RETURNING id",[j]);
  async function member(name:string,session=s){
   const l=await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,$2,$2) RETURNING id",[j,name]);
   return id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1','Test','Member') RETURNING id",[session,chamber,l]);
  }
  const a=await member('A'),b=await member('B'),wrong=await member('Wrong',s2);
  const bill=await id("INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,'HF1','Sports wagering') RETURNING id",[s,chamber]);
  await c.query("INSERT INTO bill_versions(bill_id,version_key,raw_text,text_url) VALUES($1,'intro','Tribal gaming licenses. Electronic pull-tabs. A tax of 10 percent. Racetrack revenue.','https://example.org/version')",[bill]);
  const sd=await id("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256) VALUES($1,$2,$3,'synthetic',$4,$5) RETURNING id",[j,s,chamber,'https://example.org/'+key,key]);
  const vote=await id("INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count) VALUES($1,$2,$3,$4,'one','procedural','Advance the proposal','2025-03-04',4,2) RETURNING id",[s,chamber,bill,sd]);
  for(const [m,name,choice] of [[a,'A','yea'],[a,'A alias','yea'],[b,'B','yea'],[b,'B alias','nay'],[wrong,'Wrong','nay']]){
   await c.query("INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice) VALUES($1,$2,$3,$3,$4)",[vote,m,name,choice]);
  }
  const details=(await c.query(BILL_DETAILS_SQL,[[bill]])).rows;
  assert.equal(details.length,1);assert.equal(details[0].version_count,1);assert.match(details[0].tribal_phrase,/tribal gaming/i);assert.match(details[0].pulltab_phrase,/electronic pull-tabs/i);
  const versions=(await c.query(VERSIONS_SQL,[[bill]])).rows;
  assert.equal(versions.length,1);assert.equal(versions[0].has_text,true);assert.match(versions[0].extracts['Tax / rates'],/tax of 10 percent/i);
  const rolls=(await c.query(ROLLS_SQL,[[bill]])).rows;assert.equal(rolls[0].source_url,'https://example.org/'+key);assert.equal(rolls[0].motion,'Advance the proposal');
  const counts=(await c.query(MEMBER_VOTES_SQL,[[bill],GAMBLING_NAMED_CHOICE_HOLDS_JSON])).rows;assert.equal(counts.length,2);assert.equal(counts.find(r=>r.membership_id===a).votes,1);assert.equal(counts.find(r=>r.membership_id===a).yeas,1);assert.equal(counts.find(r=>r.membership_id===b).conflicts,1);
  const shared=(await c.query(SHARED_GAMBLING_SQL,[[bill],a,b])).rows;assert.equal(shared.length,1);assert.equal(shared[0].left_choice,'yea');assert.equal(shared[0].right_choice,null);
  assert.equal((await c.query(SHARED_GAMBLING_SQL,[[bill],a,wrong])).rows.length,0);
  const old=await id("INSERT INTO evidence_items(source_document_id,bill_id,membership_id,evidence_kind,stance,claim,source_quality,relevance,freshness,extraction_method) VALUES($1,$2,$3,'related_statement','supports','Old claim','official','high','unknown','synthetic') RETURNING id",[sd,bill,a]);
  const fresh=await id("INSERT INTO evidence_items(source_document_id,bill_id,membership_id,evidence_kind,stance,claim,source_quality,relevance,freshness,extraction_method) VALUES($1,$2,$3,'related_statement','opposes','New claim','official','high','unknown','synthetic') RETURNING id",[sd,bill,a]);
  await c.query("INSERT INTO evidence_relationships(from_evidence_id,to_evidence_id,relation_kind) VALUES($1,$2,'supersedes')",[fresh,old]);
  const evidence=(await c.query(EVIDENCE_SQL,[[bill],[],key])).rows;assert.deepEqual(evidence.map(r=>r.id),[fresh]);
  assert.equal((await c.query(EVIDENCE_SQL,[[bill],[],key+'-other'])).rows.length,0);
  // Same identifier and calendar day in the held session must remain counted
  // as a stored record, but cannot leak a member's choice via aggregates.
  await c.query("UPDATE legislative_sessions SET slug='2023-2024' WHERE id=$1",[s]);
  await c.query("UPDATE bills SET identifier='SF2219' WHERE id=$1",[bill]);
  await c.query("UPDATE vote_events SET occurred_on='2024-05-19' WHERE id=$1",[vote]);
  const held=(await c.query(MEMBER_VOTES_SQL,[[bill],GAMBLING_NAMED_CHOICE_HOLDS_JSON])).rows;
  assert.equal(held.length,2);for(const h of held)assert.deepEqual([h.votes,h.yeas,h.nays,h.conflicts,h.held],[1,0,0,0,1]);
  const memberships=(await c.query<{id:string;legislator_id:string}>('SELECT id,legislator_id FROM memberships WHERE id=ANY($1::uuid[])',[[a,b,wrong]])).rows;
  const memberIds=memberships.map(r=>r.legislator_id);
  const profile=async(m:string)=>(await c.query(MEMBER_PROFILE_VOTES_SQL,[memberships.find(r=>r.id===m)!.legislator_id,[bill]])).rows;
  assert.equal((await profile(a)).length,1);assert.equal((await profile(a))[0].choice,'yea');
  assert.equal((await profile(b)).length,1);assert.equal((await profile(b))[0].choice,null);
  assert.equal((await profile(wrong)).length,0);
  const benchmarkRows=async()=>(await c.query(BENCHMARK_VOTES_SQL,[key])).rows.filter(r=>memberIds.includes(r.legislator_id));
  assert.equal((await benchmarkRows()).length,0,'procedural roll cannot enter a directional benchmark');
  await c.query('UPDATE vote_events SET is_passage=true WHERE id=$1',[vote]);
  const heldBenchmark=await benchmarkRows();
  assert.equal((await c.query(BENCHMARK_VOTES_SQL,[key+'-other'])).rows.length,0,'other jurisdiction never enters benchmark');
  assert.equal(heldBenchmark.length,2,'wrong term excluded; aliases collapsed');
  assert.equal(heldBenchmark.filter(r=>r.choice===null).length,1,'conflicting named choices remain unknown');
  const eligible=(row:any)=>benchmarkQuestionEligible(row.identifier,row.session_slug,row.occurred_on,row.yea_count,row.nay_count,row.source_url,row.is_passage,row.choice);
  assert.equal(heldBenchmark.filter(eligible).length,0,'held passage cannot contribute a directional signal');
  await c.query("UPDATE vote_events SET occurred_on='2024-05-20' WHERE id=$1",[vote]);
  assert.deepEqual((await benchmarkRows()).filter(eligible).map(r=>r.choice),['yea'],'unheld, unambiguous passage remains eligible');
  const adjacent=(await c.query(MEMBER_VOTES_SQL,[[bill],GAMBLING_NAMED_CHOICE_HOLDS_JSON])).rows;
  assert.deepEqual([adjacent.find(r=>r.membership_id===a).yeas,adjacent.find(r=>r.membership_id===a).held,adjacent.find(r=>r.membership_id===b).conflicts],[1,0,1]);
  await c.query(STAGES_SQL,[[bill]]);await c.query(AUTHORS_SQL,[[bill]]);await c.query(ROLES_SQL);
  await c.query(FINANCE_SQL);await c.query(EXACT_FINANCE_SQL);
  assert.equal((await c.query(FORECASTS_SQL,[key])).rows.length,0);
 }finally{try{await c.query('ROLLBACK');}finally{c.release();await pool.end();}}
});

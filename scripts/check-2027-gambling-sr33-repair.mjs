// Actual frozen originals + disposable migrated Postgres only. All rows rolled back.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Pool} from 'pg';
import {archiveGamblingBatch,loadGamblingBatch,parseGamblingCapture,GAMBLING_CAPTURE_FILE} from '../src/operations/2027-preseason-gambling-original-archive.js';
import {ballotSignature} from '../src/operations/senate-vote-paper-parser.js';
import {buildCorrectionPlan} from './plan-2027-gambling-roll-correction.mjs';
import {readCorrectionDependencies} from './verify-2027-gambling-correction-dependencies.mjs';
import {loadProductionRepairPin,applySr33Repair,verifyCompletedRepair} from './repair-2027-gambling-sr33.mjs';
const local='postgresql://postgres:postgres@127.0.0.1:5432/votepredict';
if(process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL!==local||!process.env.RUNNER_TEMP)throw Error('DISPOSABLE_TEST_ONLY');
const hash=s=>createHash('sha256').update(s).digest('hex');
const base=loadProductionRepairPin();
const plan=buildCorrectionPlan();
const delta=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-gambling-coverage-review-delta-20261214.json','utf8'));
const proof=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-gambling-roll-original-question-reconciliation-20261214.json','utf8'));
const archive=parseGamblingCapture(readFileSync('docs/evaluation/source-proof/'+GAMBLING_CAPTURE_FILE,'utf8'));
const db=new Pool({connectionString:local,max:1}),c=await db.connect();
const id=async(q,args=[]) => (await c.query(q,args)).rows[0].id;
try{
 await c.query('BEGIN');await c.query("SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout='30s'");
 const j=await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Fixture Minnesota','US') RETURNING id");
 const ch=await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'senate','Senate','upper') RETURNING id",[j]);
 const sessions={},bills={},docs={},legislators=new Map(),members=new Map();
 for(const [slug,bill] of [['2023-2024','SF2219'],['2025-2026','SF3414']]){
  sessions[slug]=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,$2,$2) RETURNING id",[j,slug]);
  bills[bill]=await id("INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,$3,$3) RETURNING id",[sessions[slug],ch,bill]);
 }
 for(const p of plan){
  const s=sessions[p.sessionSlug],b=bills[p.storedBill],q=proof.reports.find(x=>x.ref===p.ref),record=delta.rolls.find(x=>x.ref===p.ref);
  const source=p.sessionSlug==='2023-2024'?'https://www.senate.mn/journals/2023-2024/20240519119.pdf':'https://www.senate.mn/journals/2025-2026/20250423023.pdf';
  if(!docs[source]){
   const text='Fixture original verified source question payload '+p.sessionSlug,meta={rawPrepassageVotes:{sourceType:'mn_senate_journal',text,sourceDate:p.date}};
   docs[source]=await id("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256,metadata) VALUES($1,$2,$3,'senate_journal_pdf',$4,$5,$6::jsonb) RETURNING id",[j,s,ch,source,p.source.sha256,JSON.stringify(meta)]);
   await c.query("INSERT INTO senate_paper_source_verifications(source_document_id,source_url,extracted_text_sha256,original_body_sha256,original_byte_length) VALUES($1,$2,$3,$4,$5)",[docs[source],source,hash(text),p.source.sha256,p.source.bytes]);
  }
  const kind=p.ref==='V11'?'passage':p.ref==='V13'?'other':'motion',passed=p.ref==='V11'||p.ref==='V13';
  const v=await id("INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,passed,is_passage) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id",[s,ch,b,docs[source],p.eventKey,kind,q.question,p.date,p.yeas,p.nays,passed,kind==='passage']);
  for(const vote of record.allHistoricalVotes){
   if(!legislators.has(vote.lrlId))legislators.set(vote.lrlId,await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,$3,$3) RETURNING id",[j,'lrl:'+vote.lrlId,vote.name]));
   const key=s+':'+vote.lrlId;if(!members.has(key))members.set(key,await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,$4,'Fixture','Senator') RETURNING id",[s,ch,legislators.get(vote.lrlId),vote.lrlId]));
   await c.query("INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice) VALUES($1,$2,$3,$3,$4)",[v,members.get(key),vote.printedName,vote.choice]);
  }
  const ballot=ballotSignature(record.allHistoricalVotes.map(x=>({name:x.printedName,choice:x.choice})),p.yeas,p.nays);assert.ok(ballot);
  const a=await id(`INSERT INTO senate_vote_paper_actions(source_document_id,source_payload_sha256,parser_version,action_key,sequence,source_start,source_end,bill_id,occurred_on,kind,motion_text,question_text,outcome,prior_adopted_action_keys,yea_count,nay_count,ballot_sha256)
 SELECT d.id,encode(sha256(convert_to((d.metadata->'rawPrepassageVotes')::text,'UTF8')),'hex'),'senate-journal-paper-v1',$1,$2,1,2,$3,$4,$5,$6,$6,'unknown','[]'::jsonb,$7,$8,$9 FROM source_documents d WHERE d.id=$10 RETURNING id`,[hash(p.ref),Number(p.ref.slice(1)),b,p.date,kind==='passage'?'passage':'procedural',q.question,p.yeas,p.nays,ballot,docs[source]]);
  await c.query("INSERT INTO senate_vote_paper_event_links(action_id,vote_event_id,vote_identity_sha256,method) VALUES($1,$2,senate_vote_paper_event_fingerprint($2),'unique_question_full_ballot')",[a,v]);
  if(p.ref!=='V13')await c.query("INSERT INTO senate_vote_paper_raw_links(action_id,record_ordinal,method) VALUES($1,1,'unique_question_full_ballot')",[a]);
 }
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const retained=await archiveGamblingBatch(c,archive,'gambling-original-1',day,'9000000000001:1',loadGamblingBatch(archive,'gambling-original-1',process.env.RUNNER_TEMP+'/gambling-original-1'));
 const actual=await readCorrectionDependencies(c);
 const fixture={...base,sessionId:sessions['2025-2026'],chamberId:ch,oldBillId:bills.SF3414,originalReceipts:retained.rows.map(x=>x.receiptSha256),pins:actual.reports.map(({ref,event:e,links:[a]})=>({ref,eventId:e.event_id,actionId:a.action_id,eventHash:e.event_row_sha256,actionHash:a.action_row_sha256,memberHash:e.full_member_rows_sha256,fingerprint:e.current_event_fingerprint,ballotHash:a.ballot_sha256}))};
 const bad=structuredClone(fixture);bad.pins[0].memberHash='f'.repeat(64);
 await assert.rejects(applySr33Repair(c,bad),/PINNED_ROW_DRIFT/);
 assert.equal((await c.query("SELECT count(*)::int n FROM bills WHERE identifier='SR33'")).rows[0].n,0);
 const result=await applySr33Repair(c,fixture);assert.equal(result.status,'corrected');assert.equal(result.namedChoicesPreserved,251);assert.equal(result.otherEventsUnchanged,3);
 const replay=await applySr33Repair(c,fixture);assert.equal(replay.status,'already_applied');assert.equal(replay.receiptSha256,result.receiptSha256);
 assert.equal((await verifyCompletedRepair(c,fixture)).status,'verified');
 assert.equal((await c.query("SELECT count(*)::int n FROM bills WHERE identifier='SR33'")).rows[0].n,1);
 console.log('SR33_DISPOSABLE_ACTUAL_ORIGINALS_PASS one bill, one event, one paper, one edge, 251 immutable choices, idempotent receipt; rollback');
}finally{await c.query('ROLLBACK');c.release();await db.end();}

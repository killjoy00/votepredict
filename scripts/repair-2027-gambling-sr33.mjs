// Exact #1696 source-certified association correction, never a general importer.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {readCorrectionDependencies,SR33_OFFICIAL_IDENTITY} from './verify-2027-gambling-correction-dependencies.mjs';
import {readGamblingCorrectionSnapshot} from './plan-2027-gambling-roll-correction.mjs';
import {readCorrectionOriginals} from './verify-2027-gambling-correction-originals.mjs';
import {storeBlob} from '../src/operations/2027-daily-collection.js';
export const CORRECTION_ID='mn-senate-2025-04-23-sr33-sf3414-association-v1';
export const RECEIPT_TYPE='application/vnd.votepredict.2027-gambling-sr33-correction+json';
const digest=b=>createHash('sha256').update(b).digest('hex');
const hex=/^[a-f0-9]{64}$/;
const ensure=(ok,code)=>{if(!ok)throw Error(code);};
const refs=['V11','V12','V13','V14'];
const roles={V11:['SF2219','passage',true,true,'passage'],V12:['SF2219','motion',false,false,'procedural'],V13:['SF3414','other',false,true,'procedural'],V14:['SF3414','motion',false,false,'procedural']};
const question='The question was taken on the adoption of the resolution.';
export function loadProductionRepairPin(){
 const p=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-gambling-sr33-repair-pin-20261214.json','utf8'));
 const source=readFileSync('docs/evaluation/source-proof/2027-gambling-roll-original-question-reconciliation-20261214.json');
 ensure(p.schema==='2027-gambling-sr33-association-repair-pin-v1'&&p.issue===1696&&p.sourceSnapshot.artifact===16843180392&&p.questionProofBlob==='e5ed39bace7cad77550f0f2e4f7aa2a61aa128f5'&&createHash('sha1').update('blob '+source.length+'\0').update(source).digest('hex')===p.questionProofBlob,'PIN_SOURCE');
 const proof=JSON.parse(source);
 ensure(proof.researchSemanticVerified===true&&proof.totalNamedChoices===251&&proof.reports.length===4&&proof.reports.every(r=>r.allPrintedChoicesMatchPinnedResearch===true)&&proof.reports.some(r=>r.ref==='V13'&&r.bill==='SR33'&&r.question===question&&r.yea===52&&r.nay===13),'PIN_ORIGINAL_QUESTION');
 ensure(p.pins.length===4&&refs.every((r,i)=>p.pins[i].ref===r)&&p.pins.every(x=>[x.eventHash,x.actionHash,x.memberHash,x.fingerprint,x.ballotHash].every(h=>hex.test(h)))&&p.originalReceipts.length===2&&p.originalReceipts.every(h=>hex.test(h)),'PIN_SCOPE');
 return p;
}
const sorted=x=>[...x].sort();
export async function readRepairState(c,p,corrected){
 const originals=await readCorrectionOriginals(c);
 ensure(originals.originalRetentionVerified===true&&isDeepStrictEqual(sorted(originals.reports.map(x=>x.receiptSha256)),sorted(p.originalReceipts)),'ORIGINAL_RETENTION_DRIFT');
 const canonical=await readGamblingCorrectionSnapshot(c);
 const d=await readCorrectionDependencies(c);
 ensure(canonical.matchedNamedChoices===251&&d.matchedMemberRows===251&&d.paperLinks===4&&d.unexpectedForeignKeys.length===0&&d.resolution.session_id===p.sessionId&&d.resolution.chamber_id===p.chamberId,'DEPENDENCY_DRIFT');
 ensure(corrected?!!d.resolution.bill_id:!d.resolution.bill_id,'RESOLUTION_PRESTATE');
 if(corrected)ensure(d.resolution.identifier==='SR33'&&d.resolution.title===SR33_OFFICIAL_IDENTITY.title&&d.resolution.status==='adopted'&&d.resolution.source_url===SR33_OFFICIAL_IDENTITY.sourceUrl&&d.resolution.originating_chamber_id===p.chamberId,'RESOLUTION_IDENTITY_DRIFT');
 for(const pin of p.pins){
  const row=d.reports.find(x=>x.ref===pin.ref),e=row?.event,a=row?.links?.[0],cRow=canonical.rows.find(x=>x.ref===pin.ref),[bill,kind,isPassage,passed,paperKind]=roles[pin.ref];
  const changing=corrected&&pin.ref==='V13',expectedBill=changing?'SR33':bill;
  ensure(e&&a&&cRow&&row.links.length===1&&e.event_id===pin.eventId&&a.action_id===pin.actionId&&e.full_member_rows_sha256===pin.memberHash&&a.ballot_sha256===pin.ballotHash&&e.bill===expectedBill&&a.action_bill===expectedBill&&e.bill_id===a.action_bill_id&&e.vote_kind===kind&&e.is_passage===isPassage&&e.passed===passed&&a.kind===paperKind&&e.forecast_count===0&&e.other_count===0&&a.other_event_count===0&&a.currentFingerprintMatches&&a.currentPayloadMatches&&a.exactSourceRelation&&a.source_verified&&cRow.storedBill===expectedBill&&cRow.observedVoteKind===kind&&cRow.observedIsPassage===isPassage&&cRow.issues.every(i=>i==='fingerprinted_paper_link_dependency'||(!corrected&&pin.ref==='V13'&&i==='target_bill_missing')),'PINNED_ROW_DRIFT_'+pin.ref);
  if(!changing)ensure(e.event_row_sha256===pin.eventHash&&a.action_row_sha256===pin.actionHash&&e.current_event_fingerprint===pin.fingerprint,'PINNED_HASH_DRIFT_'+pin.ref);
  if(pin.ref==='V13')ensure(e.motion_text===question&&a.question_text===question&&a.motion_text===question&&e.yea_count===52&&e.nay_count===13&&a.raw_link_count===0&&a.component_count===0&&e.bill_id===(changing?d.resolution.bill_id:p.oldBillId),'SR33_LINK_SCOPE');
 }
 return d;
}
async function readRows(c,p){
 const t=p.pins.find(x=>x.ref==='V13');
 const {rows}=await c.query(`SELECT to_jsonb(v)::text AS event,to_jsonb(a)::text AS action,to_jsonb(l)::text AS link FROM vote_events v JOIN senate_vote_paper_event_links l ON l.vote_event_id=v.id JOIN senate_vote_paper_actions a ON a.id=l.action_id WHERE v.id=$1 AND a.id=$2`,[t.eventId,t.actionId]);
 ensure(rows.length===1,'SR33_EXACT_ROWS');return rows[0];
}
async function receipt(c){
 const {rows}=await c.query(`SELECT sha256,body FROM evidence_content_blobs WHERE media_type=$1 AND octet_length(body)<=131072 AND convert_from(body,'UTF8')::jsonb->>'correctionId'=$2 LIMIT 3`,[RECEIPT_TYPE,CORRECTION_ID]);
 ensure(rows.length<=1,'CORRECTION_RECEIPT_DUPLICATE');
 if(!rows.length)return null;
 ensure(digest(rows[0].body)===rows[0].sha256,'CORRECTION_RECEIPT_HASH');
 return {sha256:rows[0].sha256,value:JSON.parse(rows[0].body.toString('utf8'))};
}
function checkTransition(p,before,after,newBillId){
 const t=p.pins.find(x=>x.ref==='V13');
 ensure(digest(before.event)===t.eventHash&&digest(before.action)===t.actionHash,'BEFORE_IMAGE_DRIFT');
 const e=JSON.parse(before.event),a=JSON.parse(before.action),l=JSON.parse(before.link),ae=JSON.parse(after.event),aa=JSON.parse(after.action),al=JSON.parse(after.link);
 ensure(e.id===t.eventId&&a.id===t.actionId&&l.vote_event_id===t.eventId&&l.action_id===t.actionId&&l.method==='unique_question_full_ballot'&&l.vote_identity_sha256===t.fingerprint&&e.bill_id===p.oldBillId&&a.bill_id===p.oldBillId,'BEFORE_IDENTITY');
 ensure(isDeepStrictEqual({...e,bill_id:newBillId},ae)&&isDeepStrictEqual({...a,bill_id:newBillId},aa)&&hex.test(al.vote_identity_sha256)&&al.vote_identity_sha256!==t.fingerprint&&isDeepStrictEqual({...l,vote_identity_sha256:al.vote_identity_sha256},al),'UNEXPECTED_MUTATION');
}
export async function verifyCompletedRepair(c,p){
 const stored=await receipt(c);
 ensure(stored,'CORRECTION_RECEIPT_MISSING');
 const r=stored.value,d=await readRepairState(c,p,true),t=p.pins.find(x=>x.ref==='V13'),current=await readRows(c,p);
 ensure(r.schema==='2027-gambling-sr33-association-correction-v1'&&r.correctionId===CORRECTION_ID&&r.issue===1696&&r.sourceSnapshotArtifact===p.sourceSnapshot.artifact&&r.questionProofBlob===p.questionProofBlob&&isDeepStrictEqual(r.originalReceipts,p.originalReceipts)&&r.namedChoicesPreserved===251&&r.forecastRowsChanged===0&&r.newBillId===d.resolution.bill_id&&isDeepStrictEqual(r.after,current),'CORRECTION_RECEIPT_SCOPE');
 checkTransition(p,r.before,r.after,r.newBillId);
 const {rows}=await c.query('SELECT id::text,bill_id::text,original_source_verified FROM senate_vote_paper_exact_event_v WHERE vote_event_id=$1',[t.eventId]);
 ensure(rows.length===1&&rows[0].id===t.actionId&&rows[0].bill_id===r.newBillId&&rows[0].original_source_verified===true,'EXACT_PAPER_READBACK');
 return {status:'verified',receiptSha256:stored.sha256,newBillId:r.newBillId,eventsCorrected:1,paperAssociationsCorrected:1,linksRefingerprinted:1,namedChoicesPreserved:251,otherEventsUnchanged:3,forecastRowsChanged:0};
}
// Caller owns serializable transaction and shared locks; no commit here.
export async function applySr33Repair(c,p){
 const eventIds=p.pins.map(x=>x.eventId),actionIds=p.pins.map(x=>x.actionId);
 const locks=await c.query('SELECT id FROM vote_events WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[eventIds]);
 const actions=await c.query('SELECT id FROM senate_vote_paper_actions WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[actionIds]);
 const members=await c.query('SELECT id FROM member_votes WHERE vote_event_id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[eventIds]);
 const edges=await c.query('SELECT action_id FROM senate_vote_paper_event_links WHERE vote_event_id=ANY($1::uuid[]) ORDER BY action_id FOR UPDATE',[eventIds]);
 ensure(locks.rowCount===4&&actions.rowCount===4&&members.rowCount===251&&edges.rowCount===4,'LOCKED_INVENTORY');
 if(await receipt(c))return {...await verifyCompletedRepair(c,p),status:'already_applied'};
 await readRepairState(c,p,false);
 const before=await readRows(c,p),t=p.pins.find(x=>x.ref==='V13');
 ensure(digest(before.event)===t.eventHash&&digest(before.action)===t.actionHash,'LOCKED_BEFORE_IMAGE');
 const identity=SR33_OFFICIAL_IDENTITY;
 const bill=await c.query(`INSERT INTO bills(session_id,originating_chamber_id,identifier,title,status,source_url,metadata)
 VALUES($1,$2,'SR33',$3,'adopted',$4,$5::jsonb) ON CONFLICT(session_id,identifier) DO NOTHING RETURNING id::text`,[p.sessionId,p.chamberId,identity.title,identity.sourceUrl,JSON.stringify({sourceCertifiedResolution:{issue:1696,sourceUrl:identity.sourceUrl,introducedOn:identity.introducedOn,adoptedOn:identity.adoptedOn,datePrecision:'day',originalBodySha256:identity.sourceOriginalSha256,journalPage:identity.journalPage,question:'resolution adoption, not statutory bill passage'}})]);
 ensure(bill.rowCount===1,'SR33_INSERT_CONFLICT');
 const id=bill.rows[0].id;
 const v=await c.query(`UPDATE vote_events v SET bill_id=$1 WHERE v.id=$2 AND v.bill_id=$3 AND encode(sha256(convert_to(to_jsonb(v)::text,'UTF8')),'hex')=$4 RETURNING id`,[id,t.eventId,p.oldBillId,t.eventHash]);
 const a=await c.query(`UPDATE senate_vote_paper_actions a SET bill_id=$1 WHERE a.id=$2 AND a.bill_id=$3 AND encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex')=$4 RETURNING id`,[id,t.actionId,p.oldBillId,t.actionHash]);
 ensure(v.rowCount===1&&a.rowCount===1,'SR33_ASSOCIATION_CAS');
 const l=await c.query(`UPDATE senate_vote_paper_event_links SET vote_identity_sha256=senate_vote_paper_event_fingerprint(vote_event_id) WHERE action_id=$1 AND vote_event_id=$2 AND vote_identity_sha256=$3 AND method='unique_question_full_ballot' RETURNING action_id`,[t.actionId,t.eventId,t.fingerprint]);
 ensure(l.rowCount===1,'SR33_LINK_CAS');
 const after=await readRows(c,p);checkTransition(p,before,after,id);
 const value={schema:'2027-gambling-sr33-association-correction-v1',correctionId:CORRECTION_ID,issue:1696,sourceSnapshotArtifact:p.sourceSnapshot.artifact,questionProofBlob:p.questionProofBlob,originalReceipts:p.originalReceipts,newBillId:id,before,after,namedChoicesPreserved:251,forecastRowsChanged:0,reason:'Correct one source-proven resolution association; keep historical IDs, question, choices, source and all other fields.'};
 await storeBlob(c,Buffer.from(JSON.stringify(value)),RECEIPT_TYPE,true);
 return {...await verifyCompletedRepair(c,p),status:'corrected'};
}

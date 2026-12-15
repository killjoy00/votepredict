// Source-specific diagnostic, not a writer. Recheck all four exact event IDs,
 // preserve historical row identities and never refresh a paper fingerprint blindly.
import {buildCorrectionPlan} from './plan-2027-gambling-roll-correction.mjs';
export const SR33_OFFICIAL_IDENTITY=Object.freeze({
 identifier:'SR33',sessionSlug:'2025-2026',chamber:'senate',
 title:'A Senate resolution relating to appointment of a committee to escort the Governor to the House Chamber for a Joint Convention',
 status:'adopted',introducedOn:'2025-04-23',adoptedOn:'2025-04-23',
 sourceUrl:'https://www.revisor.mn.gov/bills/94/2025/0/SR/33/',
 textUrl:'https://www.mnsenate.gov/resolutions/display_resolution.html?bill_number=0033&bill_type=SR&ls=94&ss_number=0&ss_year=2025',
 journalPage:3738,yeas:52,nays:13,
 sourceOriginalSha256:'6e0688282b51fbf43d7110d521e33e0f64eebe7d0fe4888a7bf3922d572495ce'
});
const HEX=/^[0-9a-f]{64}$/;
const check=(ok,m)=>{if(!ok)throw Error(m);};
export const CORRECTION_DEPENDENCIES_SQL=`
WITH expected AS (
 SELECT * FROM jsonb_to_recordset($1::jsonb) AS e(ref text,"eventKey" text,"sessionSlug" text)
)
SELECT e.ref,v.id::text AS event_id,v.external_key,v.session_id::text,v.chamber_id::text,
 v.bill_id::text,b.identifier AS bill,v.source_document_id::text,d.source_url,
 v.occurred_on::text AS day,v.vote_kind,v.is_passage,v.passed,v.motion_text,v.amendment_ref,v.journal_page,
 v.yea_count,v.nay_count,v.other_count,
 encode(sha256(convert_to(to_jsonb(v)::text,'UTF8')),'hex') AS event_row_sha256,
 encode(sha256(convert_to(coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM member_votes m WHERE m.vote_event_id=v.id),'[]'::jsonb)::text,'UTF8')),'hex') AS full_member_rows_sha256,
 senate_vote_paper_event_fingerprint(v.id) AS current_event_fingerprint,
 (SELECT count(*)::int FROM member_votes m WHERE m.vote_event_id=v.id) AS member_count,
 (SELECT count(*)::int FROM forecast_resolutions f WHERE f.vote_event_id=v.id) AS forecast_count,
 (SELECT count(*)::int FROM senate_vote_paper_event_links l WHERE l.vote_event_id=v.id) AS paper_count,
 coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.action_id) FROM (
 SELECT a.id::text AS action_id,a.bill_id::text AS action_bill_id,ab.identifier AS action_bill,
 a.source_document_id::text AS action_source_id,ad.source_url AS action_source_url,
 a.kind,a.outcome,a.motion_text,a.question_text,a.source_start,a.source_end,a.sequence,
 a.yea_count,a.nay_count,a.ballot_sha256::text,a.action_key::text,a.parser_version,
 a.source_payload_sha256::text,
 encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex') AS action_row_sha256,
 encode(sha256(convert_to((ad.metadata->'rawPrepassageVotes')::text,'UTF8')),'hex') AS current_payload_sha256,
 l.vote_identity_sha256 AS stored_event_fingerprint,l.method,
 (SELECT count(*)::int FROM senate_vote_paper_raw_links x WHERE x.action_id=a.id) AS raw_link_count,
 (SELECT count(*)::int FROM senate_vote_paper_components x WHERE x.action_id=a.id) AS component_count,
 (SELECT count(*)::int FROM senate_vote_paper_event_links x WHERE x.action_id=a.id AND x.vote_event_id<>v.id) AS other_event_count,
 EXISTS(SELECT 1 FROM senate_paper_source_verifications x WHERE x.source_document_id=a.source_document_id
  AND x.source_url=ad.source_url AND x.extracted_text_sha256=encode(sha256(convert_to(ad.metadata#>>'{rawPrepassageVotes,text}','UTF8')),'hex')) AS source_verified
 FROM senate_vote_paper_event_links l JOIN senate_vote_paper_actions a ON a.id=l.action_id
 JOIN source_documents ad ON ad.id=a.source_document_id JOIN bills ab ON ab.id=a.bill_id
 WHERE l.vote_event_id=v.id ORDER BY a.id LIMIT 9
 ) p),'[]'::jsonb) AS papers
FROM expected e
JOIN jurisdictions j ON j.slug='us-mn'
JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=e."sessionSlug"
JOIN chambers ch ON ch.jurisdiction_id=j.id AND ch.slug='senate'
JOIN vote_events v ON v.session_id=s.id AND v.chamber_id=ch.id AND v.external_key=e."eventKey"
JOIN source_documents d ON d.id=v.source_document_id AND d.jurisdiction_id=j.id
LEFT JOIN bills b ON b.id=v.bill_id AND b.session_id=s.id
ORDER BY e.ref
`;
export const SR33_SQL=`
SELECT s.id::text AS session_id,ch.id::text AS chamber_id,b.id::text AS bill_id,
 b.identifier,b.title,b.status,b.source_url,b.originating_chamber_id::text,
 b.introduced_at::text,b.latest_action_at::text
FROM jurisdictions j JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug='2025-2026'
JOIN chambers ch ON ch.jurisdiction_id=j.id AND ch.slug='senate'
LEFT JOIN bills b ON b.session_id=s.id AND b.identifier='SR33'
WHERE j.slug='us-mn'
`;
export const DEPENDENCY_SCHEMA_SQL=`
SELECT conrelid::regclass::text AS referencing_table,confrelid::regclass::text AS referenced_table,
 conname AS constraint_name
FROM pg_constraint
WHERE contype='f' AND confrelid IN ('vote_events'::regclass,'senate_vote_paper_actions'::regclass)
ORDER BY 1,2,3
`;
export function classifyCorrectionDependencies(plan,rows,resolution,foreignKeys){
 check(rows.length===4&&new Set(rows.map(r=>r.ref)).size===4&&new Set(rows.map(r=>r.event_id)).size===4,'correction event inventory');
 check(resolution&&resolution.session_id&&resolution.chamber_id,'missing target jurisdiction');
 check(foreignKeys.length<=20,'unexpected dependency schema size');
 const supported={vote_events:new Set(['member_votes','forecast_resolutions','senate_vote_paper_event_links']),senate_vote_paper_actions:new Set(['senate_vote_paper_event_links','senate_vote_paper_raw_links','senate_vote_paper_components'])};
 const unexpectedForeignKeys=foreignKeys.filter(f=>!supported[f.referenced_table]?.has(f.referencing_table));
 const reports=plan.map(p=>{
  const r=rows.find(x=>x.ref===p.ref);
  check(r&&r.external_key===p.eventKey&&r.day===p.date&&r.yea_count===p.yeas&&r.nay_count===p.nays&&r.member_count===p.choices.length&&HEX.test(r.event_row_sha256)&&HEX.test(r.full_member_rows_sha256)&&HEX.test(r.current_event_fingerprint),'drift in exact event dependency inventory '+p.ref);
  check(Array.isArray(r.papers)&&r.paper_count===r.papers.length&&r.papers.length<=8&&new Set(r.papers.map(a=>a.action_id)).size===r.papers.length,'paper link inventory '+p.ref);
  check(r.motion_text?.length<=20000&&r.papers.every(a=>a.motion_text?.length<=20000&&a.question_text?.length<=20000&&HEX.test(a.action_row_sha256)),'bounded public question payload');
  const links=r.papers.map(a=>({...a,currentFingerprintMatches:a.stored_event_fingerprint===r.current_event_fingerprint,currentPayloadMatches:a.source_payload_sha256===a.current_payload_sha256,billMatchesEvent:a.action_bill_id===r.bill_id,exactSourceRelation:a.action_source_url===r.source_url&&(a.action_source_id===r.source_document_id||a.source_verified===true),requiresSourceReconciliation:a.action_bill!==p.targetBill||a.action_bill_id!==r.bill_id||a.stored_event_fingerprint!==r.current_event_fingerprint||a.source_payload_sha256!==a.current_payload_sha256||a.other_event_count!==0}));
  const issues=[];
  if(r.bill!==p.storedBill&&r.bill!==p.targetBill)issues.push('unexpected_bill_association');
  if(r.forecast_count!==0)issues.push('forecast_dependency');
  if(p.ref==='V13'&&!resolution.bill_id)issues.push('missing_SR33_canonical_resolution');
  if(p.ref==='V13'&&r.bill!==p.targetBill)issues.push('misattributed_bill_requires_correction');
  if(links.some(a=>a.requiresSourceReconciliation))issues.push('paper_semantic_or_fingerprint_reconciliation');
  // Even a structurally current link cannot establish the original question text.
  if(links.length)issues.push('review_exact_original_question_and_link_before_change');
  return {ref:p.ref,expectedQuestion:p.question,expectedPages:p.pages,expectedBill:p.targetBill,expectedOriginal:p.source,expectedDisposition:p.disposition,event:{...r,papers:undefined},links,issues};
 });
 return {officialResolution:SR33_OFFICIAL_IDENTITY,resolution,unexpectedForeignKeys,reports,matchedMemberRows:reports.reduce((n,r)=>n+r.event.member_count,0),paperLinks:reports.reduce((n,r)=>n+r.links.length,0),readOnly:true,writeReady:false,originalQuestionRebindAuthorized:false};
}
export async function readCorrectionDependencies(client){
 const plan=buildCorrectionPlan();
 const {rows}=await client.query(CORRECTION_DEPENDENCIES_SQL,[JSON.stringify(plan.map(({ref,eventKey,sessionSlug})=>({ref,eventKey,sessionSlug})))]);
 const {rows:resolutions}=await client.query(SR33_SQL);
 check(resolutions.length===1,'SR33 target session/chamber inventory');
 const {rows:foreignKeys}=await client.query(DEPENDENCY_SCHEMA_SQL);
 return classifyCorrectionDependencies(plan,rows,resolutions[0],foreignKeys);
}

// #1696: read-only canonical reconciliation preflight. No writer or activation.
import {readResearchInputs} from './replay-2027-gambling-research.mjs';

const pins=[
 {ref:'V11',eventKey:'300:SF2219:2024-05-19:senate:1',sessionSlug:'2023-2024',storedBill:'SF2219',targetBill:'SF2219',date:'2024-05-19',yeas:36,nays:25,projected:37,disposition:'substantive_repassage'},
 {ref:'V12',eventKey:'300:SF2219:2024-05-19:senate:roll:b016ef4ed00d:1',sessionSlug:'2023-2024',storedBill:'SF2219',targetBill:'SF2219',date:'2024-05-19',yeas:24,nays:36,projected:37,disposition:'procedural_tabling'},
 {ref:'V13',eventKey:'302:SF3414:2025-04-23:senate:roll:75c0d819f016:2',sessionSlug:'2025-2026',storedBill:'SF3414',targetBill:'SR33',date:'2025-04-23',yeas:52,nays:13,projected:41,disposition:'unrelated_resolution_preserve_votes'},
 {ref:'V14',eventKey:'302:SF3414:2025-04-23:senate:roll:75c0d819f016:1',sessionSlug:'2025-2026',storedBill:'SF3414',targetBill:'SF3414',date:'2025-04-23',yeas:15,nays:50,projected:41,disposition:'procedural_rereferral'}
];
function check(ok,message){if(!ok)throw Error(message);}
function normalizedChoices(choices){return choices.map(c=>c.lrlId+':'+c.choice).sort();}
export function buildCorrectionPlan(){
 const {inputs}=readResearchInputs();
 const delta=inputs[3],correction=inputs[5].correction;
 check(delta.rolls.length===4,'unexpected roll inventory');
 return pins.map(pin=>{
  const rolls=delta.rolls.filter(r=>r.ref===pin.ref);
  check(rolls.length===1,'duplicate or missing roll '+pin.ref);
  const r=rolls[0];
  check(r.key===pin.eventKey&&r.date===pin.date&&r.yea===pin.yeas&&r.nay===pin.nays&&r.projected.length===pin.projected,'roll pin mismatch '+pin.ref);
  const choices=r.allHistoricalVotes.map(c=>({lrlId:c.lrlId,choice:c.choice}));
  check(choices.every(c=>/^\d+$/.test(c.lrlId)&&['yea','nay'].includes(c.choice))&&new Set(choices.map(c=>c.lrlId)).size===choices.length&&choices.filter(c=>c.choice==='yea').length===pin.yeas&&choices.filter(c=>c.choice==='nay').length===pin.nays,'named choice mismatch '+pin.ref);
  const exact=new Set(normalizedChoices(choices));
  check(r.projected.every(c=>exact.has(c.lrlId+':'+c.choice))&&new Set(r.projected.map(c=>c.lrlId)).size===pin.projected,'projected crosswalk mismatch '+pin.ref);
  if(pin.ref==='V13'||pin.ref==='V14'){
   const ops=correction[pin.ref.toLowerCase()].operations;
   check(ops.length===pin.projected&&new Set(ops.map(c=>c.lrlId)).size===pin.projected&&ops.every(c=>exact.has(c.lrlId+':'+c.choice)),'correction overlay mismatch '+pin.ref);
  }
  check(/^[0-9a-f]{64}$/.test(r.source.sha256)&&r.source.bytes>0&&r.source.sourceUrl.startsWith('https://'),'original pin mismatch');
  return {...pin,choices,source:r.source,question:r.question,pages:r.pages};
 });
}

// The input is the four exact external keys, not a broad date/title or tally search.
// Read source metadata and dependent references; never equate a stored text hash
// with the original PDF byte fingerprint. Original receipt verification remains separate.
export const CANONICAL_CORRECTION_PREFLIGHT_SQL=`
WITH expected AS (
 SELECT * FROM jsonb_to_recordset($1::jsonb) AS e(
  ref text,"eventKey" text,"sessionSlug" text,"targetBill" text)
)
SELECT e.ref,e."eventKey" AS event_key,v.id::text AS event_id,
 b.identifier AS stored_bill,v.occurred_on::text AS occurred_on,
 v.yea_count,v.nay_count,v.other_count,v.vote_kind,v.is_passage,
 v.motion_text,v.journal_page,d.source_url,d.content_sha256 AS stored_document_sha256,
 target.id::text AS target_bill_id,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('lrlId',
 CASE WHEN l.external_key LIKE 'lrl:%' THEN substr(l.external_key,5) END,
 'choice',mv.choice) ORDER BY mv.id)
 FROM member_votes mv
 LEFT JOIN memberships m ON m.id=mv.membership_id AND m.session_id=v.session_id AND m.chamber_id=v.chamber_id
 LEFT JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id
 WHERE mv.vote_event_id=v.id),'[]'::jsonb) AS choices,
 (SELECT count(*)::int FROM forecast_resolutions f WHERE f.vote_event_id=v.id) AS forecast_resolution_count,
 (SELECT count(*)::int FROM senate_vote_paper_event_links p WHERE p.vote_event_id=v.id) AS paper_link_count
FROM expected e
LEFT JOIN jurisdictions j ON j.slug='us-mn'
LEFT JOIN legislative_sessions s ON s.jurisdiction_id=j.id AND s.slug=e."sessionSlug"
LEFT JOIN chambers c ON c.jurisdiction_id=j.id AND c.slug='senate'
LEFT JOIN vote_events v ON v.session_id=s.id AND v.chamber_id=c.id AND v.external_key=e."eventKey"
LEFT JOIN bills b ON b.id=v.bill_id AND b.session_id=s.id
LEFT JOIN source_documents d ON d.id=v.source_document_id AND d.jurisdiction_id=j.id
LEFT JOIN bills target ON target.session_id=s.id AND target.identifier=e."targetBill"
ORDER BY e.ref
`;

export function reconcileCorrectionReadback(plan,rows){
 check(rows.length===plan.length&&new Set(rows.map(r=>r.ref)).size===plan.length,'unexpected preflight rows');
 const result=plan.map(pin=>{
  const r=rows.find(row=>row.ref===pin.ref);
  const issues=[];
  if(!r?.event_id)issues.push('exact_event_missing');
  else {
   if(r.event_key!==pin.eventKey||r.occurred_on!==pin.date||r.yea_count!==pin.yeas||r.nay_count!==pin.nays)issues.push('event_identity_or_tally_drift');
   if(r.stored_bill!==pin.storedBill&&r.stored_bill!==pin.targetBill)issues.push('unexpected_bill_association');
   if(!Array.isArray(r.choices)||JSON.stringify(normalizedChoices(r.choices))!==JSON.stringify(normalizedChoices(pin.choices)))issues.push('named_choice_drift');
   if(!r.source_url||!r.stored_document_sha256)issues.push('source_document_missing');
   if(!r.target_bill_id)issues.push('target_bill_missing');
   if(r.forecast_resolution_count!==0)issues.push('forecast_resolution_dependency');
   if(r.paper_link_count!==0)issues.push('fingerprinted_paper_link_dependency');
  }
  return {ref:pin.ref,eventKey:pin.eventKey,proposedDisposition:pin.disposition,expectedNamedChoices:pin.choices.length,
   actualNamedChoices:r?.choices?.length??0,storedBill:r?.stored_bill??null,targetBill:pin.targetBill,
   sourceUrl:r?.source_url??null,storedDocumentSha256:r?.stored_document_sha256??null,expectedOriginal:pin.source,
   observedVoteKind:r?.vote_kind??null,observedIsPassage:r?.is_passage??null,issues};
 });
 return {rows:result,matchedNamedChoices:result.filter(r=>!r.issues.includes('named_choice_drift')&&!r.issues.includes('exact_event_missing')).reduce((n,r)=>n+r.actualNamedChoices,0),writeReady:false,originalRetentionVerified:false};
}

// The protected runner calls this within the same primary read-only snapshot
// as the exact-original retention check; the wrapper remains independently usable.
export async function readGamblingCorrectionSnapshot(client){
 const plan=buildCorrectionPlan();
 const {rows}=await client.query(CANONICAL_CORRECTION_PREFLIGHT_SQL,[JSON.stringify(plan.map(({ref,eventKey,sessionSlug,targetBill})=>({ref,eventKey,sessionSlug,targetBill})))]);
 return reconcileCorrectionReadback(plan,rows);
}
export async function preflightGamblingCorrections(client){
 await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try{
  await client.query("SET LOCAL statement_timeout = '10s'");
  return await readGamblingCorrectionSnapshot(client);
 }finally{await client.query('ROLLBACK');}
}

import {createHash} from 'node:crypto';
import {previewRoster,isIncoming,ROSTER_SHA} from '../legislators/preseason-preview.js';

// Browser pre-review only. These expectations do NOT establish retained
// originals, publication dates, exact question text, or permission to admit.
// The caller must extract visible cells from the separately hash-verified
// original, pin each reviewed question digest, and apply the protected
// archive/receipt/ledger and semantic deduplication gates before admission.
const EXPECTED=[
 ['Life','1','fetal_heartbeat_life_protection','support','Supports protecting the right to life of an unborn child with a beating heart.'],
 ['Life','2','abortion_provider_public_funding','oppose','Opposes taxpayer funding of organizations providing abortions.'],
 ['Life','3','physician_assisted_suicide','oppose','Opposes voluntary physician-assisted suicide for terminally ill patients.'],
 ['First Amendment','4','professional_licensing_belief_protection','support','Supports prohibiting belief-based denial of professional licenses and certifications.'],
 ['First Amendment','5','faith_based_regulatory_exemptions','support','Supports exemptions for faith-based organizations from regulations that conflict with sincere religious beliefs.'],
 ['First Amendment','6','belief_based_financial_service_termination','support','Supports barring financial institutions from terminating accounts or insurance because of religious or political beliefs.'],
 ['Family','7','child_social_media_parental_safeguards','support','Supports parental permission, parental control and protections against addictive design and data exploitation for underage social media users.'],
 ['Family','8(a)','parental_counseling_biological_sex','support','Supports parental access to professional counseling intended to help children accept their biological sex.'],
 ['Family','8(b)','parental_custody_biological_sex','support','Supports protection against loss of custody solely for treating children in accordance with their biological sex.'],
 ['Education','9','school_choice_religious_school_inclusion','support','Supports school-choice tax credits, vouchers or education savings accounts, including for private religious schools.'],
 ['Education','10','school_pronoun_compulsion','support','Supports protecting students and teachers from compelled use of pronouns that do not correspond to sex.'],
 ['Education','11','school_health_parental_disclosure','support','Supports requiring schools to disclose children’s health information and treatment to parents.'],
 ['Education','12','school_curriculum_access_and_opt_out','support','Supports parental curriculum access and the ability to opt children out of specified lessons or activities.'],
 ['Health and Welfare','13','medical_worker_conscience_protection','support','Supports employment protection for health workers declining procedures or treatments on conscience grounds.'],
 ['Health and Welfare','14','female_sex_separated_facilities','support','Supports excluding males who identify as female from female-designated sex-separated spaces.'],
 ['Health and Welfare','15','pregnancy_center_government_protection','support','Supports protecting pregnancy centers against government targeting or penalties.'],
] as const;

export type ExtractedResponseTable={
 section:string;
 columns:readonly string[];
 rows:readonly {questionId:string;questionText:string;responseCells:readonly string[]}[];
};
export const normalizedQuestionDigest=(text:string)=>createHash('sha256').update(text.normalize('NFC').replace(/\s+/gu,' ').trim()).digest('hex');

// Fail closed on changes to the browser-reviewed matrix. This function is a pure
// structural/semantic check; production binding is separate.
// A later manifest must pin the digests from actual retained HTML, not a
// browser transcription or fixture. No fabricated archive pins are supplied.
export function verifyFreedomResponseMatrix(tables:readonly ExtractedResponseTable[],reviewedQuestionDigests:Readonly<Record<string,string>>){
 const sections=[...new Set(EXPECTED.map(r=>r[0]))];
 if(tables.length!==sections.length||Object.keys(reviewedQuestionDigests).length!==EXPECTED.length)throw Error('freedom_matrix_scope');
 const expectedIds=new Set<string>(EXPECTED.map(r=>r[1]));
 if(Object.keys(reviewedQuestionDigests).some(k=>!expectedIds.has(k)))throw Error('freedom_matrix_pin_scope');
 const result=[];
 for(const [i,section] of sections.entries()){
  const table=tables[i],expected=EXPECTED.filter(r=>r[0]===section);
  if(table.section!==section||table.columns.length!==3||table.columns.join('|')!=='S|O|NR'||table.rows.length!==expected.length)throw Error('freedom_matrix_columns_or_scope');
  for(const [j,pin] of expected.entries()){
   const row=table.rows[j],id=pin[1],direction=pin[3],questionDigest=reviewedQuestionDigests[id];
   if(row.questionId!==id||typeof row.questionText!=='string'||!row.questionText.trim()||row.questionText.length>4000||
      !/^[0-9a-f]{64}$/.test(questionDigest??'')||normalizedQuestionDigest(row.questionText)!==questionDigest)throw Error('freedom_matrix_question');
   if(row.responseCells.length!==3||row.responseCells.some(x=>x!==''&&x!=='X')||row.responseCells.filter(x=>x==='X').length!==1)throw Error('freedom_matrix_mark');
   const column=row.responseCells.indexOf('X');
   if(column!== (direction==='support'?0:1))throw Error('freedom_matrix_direction');
   const responseColumn=direction==='support'?'S':'O';
   result.push({questionId:id,topic:pin[2],direction,paraphrase:pin[4],questionDigest,responseColumn,responseMark:'X',
    sourceLocator:section+', Q'+id+', marked '+responseColumn+' column',
    representation:'reviewer_paraphrase_of_candidate_position' as const,billId:null,voteChoice:null});
  }
 }
 if(result.length!==16||new Set(result.map(x=>x.topic)).size!==16)throw Error('freedom_matrix_count');
 return result;
}

export const FREEDOM_CLOSEOUT={
 lrlId:'15667',seat:'house:20B',memberName:'Sara Bertschinger',
 sourceUrl:'https://freedomvoterguide.com/candidates/sara-bertschinger/',
 sourceKind:'published_candidate_questionnaire',publisher:'Freedom Voter Guide (Alliance Defending Freedom)',
 rosterSha256:'3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd',
 receiptType:'application/vnd.votepredict.2027-preseason-source-review+json',
 eventType:'application/vnd.votepredict.2027-preseason-archive-event+json',
 priorType:'application/vnd.votepredict.2027-preseason-browser-policy-review+json',
 priorSha:'65eb824c4aed11f4f52af7da2ba5b33c0e6ceaf7d8931517710c5c0e420a526f'
} as const;
type ArchivedBlob={sha256:string;media_type:string;body:Buffer};
type ReviewPins={sourceReceiptSha256:string;sourceBodySha256:string;sourceBodyBytes:number;sourceRunId:string;observedAt:string;reviewedOn:string;startSha256:string;completionSha256:string;priorObservationReviewSha256s:readonly string[];questionDigests:Readonly<Record<string,string>>};
const digest=(body:Buffer)=>createHash('sha256').update(body).digest('hex');
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const safeDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const flags=(v:any)=>v.session==='2027-2028'&&v.rosterSha256===FREEDOM_CLOSEOUT.rosterSha256&&v.reviewRequired===true&&v.servingEligible===false&&v.canonicalWriteAllowed===false&&v.modelWeight===0;
const identity=(v:any)=>v.lrlId===FREEDOM_CLOSEOUT.lrlId&&v.seat===FREEDOM_CLOSEOUT.seat;
function checkedJson(row:ArchivedBlob,expectedType:string,expectedSha:string){
 if(!sha(expectedSha)||row.sha256!==expectedSha||row.media_type!==expectedType||!Buffer.isBuffer(row.body)||row.body.length<2||row.body.length>2*1024*1024||digest(row.body)!==expectedSha)throw Error('freedom_archive_metadata_digest');
 const v=JSON.parse(row.body.toString('utf8'));
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('freedom_archive_metadata_shape');
 return v;
}
function visibleMarkup(html:string){
 return html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|svg|noscript|template|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
}
function cellText(html:string){
 return html.replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|amp|quot|apos|lt|gt);|&#(?:x[0-9a-f]+|\d+);/gi,match=>{
  const named:Record<string,string>={'&nbsp;':' ','&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>'};
  if(Object.hasOwn(named,match.toLowerCase()))return named[match.toLowerCase()];
  const n=match[2].toLowerCase()==='x'?parseInt(match.slice(3,-1),16):parseInt(match.slice(2,-1),10);
  if(!Number.isInteger(n)||n<=0||n>0x10ffff||n>=0xd800&&n<=0xdfff)throw Error('freedom_html_entity');
  return String.fromCodePoint(n);
 }).normalize('NFC').replace(/\s+/gu,' ').trim();
}
function assertSimpleTableMarkup(html:string){
 // Never infer a response from a spanning/hidden cell or a scripted control.
 // This limited extractor must be checked against the retained publisher DOM;
 // nonstandard layout is an explicit hold, not a reason to guess columns.
 if(/\b(?:rowspan|colspan|hidden|aria-hidden|style)\s*=|\s(?:hidden|inert)(?=[\s>])|<(?:input|select|button|table)\b/i.test(html))throw Error('freedom_html_ambiguous_table');
}
export function extractFreedomTables(original:Buffer):ExtractedResponseTable[]{
 if(!Buffer.isBuffer(original)||original.length<1||original.length>2*1024*1024)throw Error('freedom_html_size');
 const html=visibleMarkup(new TextDecoder('utf-8',{fatal:true}).decode(original));
 const sectionNames=new Set<string>(EXPECTED.map(r=>r[0]));
 const tables:ExtractedResponseTable[]=[];
 for(const m of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi)){
  const inner=m[1],rows=[...inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)];
  if(!rows.length)continue;
  const cells=(row:string)=>[...row.matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map(c=>cellText(c[2]));
  const headers=cells(rows[0][1]);
  if(!sectionNames.has(headers[0]))continue;
  assertSimpleTableMarkup(inner);
  if(headers.length!==4)throw Error('freedom_html_header');
  const responseRows=rows.slice(1).map(row=>{
   const c=cells(row[1]),q=c[0]?.match(/^(\d+(?:\([ab]\))?)\.\s*(.+)$/u);
   if(c.length!==4||!q)throw Error('freedom_html_row');
   return {questionId:q[1],questionText:q[2],responseCells:c.slice(1)};
  });
  tables.push({section:headers[0],columns:headers.slice(1),rows:responseRows});
 }
 // Identity independently verified from the archived source, not just a URL.
 const names=[...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map(m=>cellText(m[1]));
 const prefix=html.split(/<table\b/i)[0];
 const district=[...prefix.matchAll(/<h6>\s*<b>District:&nbsp;?<\/b>\s*<\/h6>\s*<h6>\s*([^<]+?)\s*<\/h6>/gi)];
 const office=[...prefix.matchAll(/<h6>\s*<b>Office:&nbsp;?<\/b>\s*<\/h6>\s*<h6>\s*([^<]+?)\s*<\/h6>/gi)];
 const campaign=[...prefix.matchAll(/<h6>\s*https:\/\/bertschingerforhouse\.com\/\s*<\/h6>/gi)];
 if(names.length!==1||names[0]!==FREEDOM_CLOSEOUT.memberName||district.length!==1||cellText(district[0][1])!=='20B'||office.length!==1||cellText(office[0][1])!=='State House or Assembly'||campaign.length!==1)throw Error('freedom_html_identity');
 if(tables.length!==5)throw Error('freedom_html_table_count');
 return tables;
}
// No network, DB writes, marker or permission changes. Only a fully bound
// manifest from actual retained HTML can produce a candidate admission record.
// Admission still requires the existing protected transaction/CI workflow.
export function bindFreedomPolicy(p:ReviewPins,receipt:ArchivedBlob,original:ArchivedBlob,events:readonly ArchivedBlob[],prior:readonly ArchivedBlob[]){
 const f=FREEDOM_CLOSEOUT;
 if(!sha(p.sourceBodySha256)||!Number.isSafeInteger(p.sourceBodyBytes)||p.sourceBodyBytes<1||p.sourceBodyBytes>2*1024*1024||!safeDate(p.observedAt)||!/^\d{4}-\d{2}-\d{2}$/.test(p.reviewedOn)||!safeDate(p.reviewedOn)||!/^\d{1,20}:1$/.test(p.sourceRunId))throw Error('freedom_archive_pins');
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(p.observedAt));
 if(day<'2026-12-03'||day>='2027-01-12'||p.reviewedOn<day)throw Error('freedom_archive_dates');
 const s=checkedJson(receipt,f.receiptType,p.sourceReceiptSha256);
 if(!flags(s)||!identity(s)||s.schemaVersion!=='2027-preseason-source-review-v1'||s.sourceUrl!==f.sourceUrl||s.sourceKind!==f.sourceKind||s.publisher!==f.publisher||s.runId!==p.sourceRunId||s.observedAt!==p.observedAt||s.bodySha256!==p.sourceBodySha256||s.bodyBytes!==p.sourceBodyBytes||s.identityNameMentioned!==true||s.rawBodyRetained!==true||s.claimedPublicationAt!==null)throw Error('freedom_archive_receipt');
 if(original.media_type!=='application/octet-stream'||original.sha256!==p.sourceBodySha256||!Buffer.isBuffer(original.body)||original.body.length!==p.sourceBodyBytes||digest(original.body)!==p.sourceBodySha256)throw Error('freedom_archive_original');
 if(events.length!==2||p.startSha256===p.completionSha256)throw Error('freedom_archive_event_inventory');
 const startRow=events.find(x=>x.sha256===p.startSha256),endRow=events.find(x=>x.sha256===p.completionSha256);
 if(!startRow||!endRow)throw Error('freedom_archive_event_inventory');
 const start=checkedJson(startRow,f.eventType,p.startSha256),end=checkedJson(endRow,f.eventType,p.completionSha256);
 const q=end.summary;
 if(![start,end].every(e=>e.schemaVersion==='2027-preseason-archive-event-v1'&&e.runId===p.sourceRunId&&e.batch==='policy-closeout-1'&&e.day===day)||start.state!=='started'||start.auth!=='existing-protected-neon-role-switch'||end.state!=='completed'||!q||q.batch!=='policy-closeout-1'||q.targets!==1||q.attempted!==1||q.bytes!==p.sourceBodyBytes||q.rawBodiesRetained!==1||q.membersObserved!==1||q.previouslyArchived!==0||q.failed!==0||q.servingEvidenceCreated!==0)throw Error('freedom_archive_event_binding');
 // No new source can replace or silently duplicate previously reviewed topics.
 // Current pinned prior inventory is one browser review; changes require review.
 if(prior.length!==1||p.priorObservationReviewSha256s.length!==1||p.priorObservationReviewSha256s[0]!==f.priorSha)throw Error('freedom_archive_prior_inventory');
 const old=checkedJson(prior[0],f.priorType,f.priorSha);
 if(!flags(old)||!identity(old)||old.schemaVersion!=='2027-preseason-browser-policy-review-v1'||old.memberName!==f.memberName||old.rosterStatus!=='projected_not_activation_verified'||old.sourceUrl===f.sourceUrl||!Array.isArray(old.statements)||old.statements.length!==2||old.statements.map((x:any)=>x.topic).sort().join('|')!=='government_oversight|taxation_regulation')throw Error('freedom_archive_prior_binding');
 const statements=verifyFreedomResponseMatrix(extractFreedomTables(original.body),p.questionDigests);
 if(statements.some(s=>old.statements.some((x:any)=>x.topic===s.topic)))throw Error('freedom_archive_duplicate_topic');
 return {schemaVersion:'2027-preseason-archived-policy-review-v1',session:'2027-2028',batch:p.reviewedOn+'-incoming-freedom-questionnaire-closeout',rosterSha256:f.rosterSha256,rosterStatus:'projected_not_activation_verified',lrlId:f.lrlId,seat:f.seat,memberName:f.memberName,sourceUrl:f.sourceUrl,sourceKind:f.sourceKind,publisher:f.publisher,observedAt:p.observedAt,reviewedOn:p.reviewedOn,sourceReceiptSha256:p.sourceReceiptSha256,sourceBodySha256:p.sourceBodySha256,sourceBodyBytes:p.sourceBodyBytes,sourceRunId:p.sourceRunId,sourceClaimedDate:null,priorObservationReviewSha256s:[...p.priorObservationReviewSha256s],sourceStartSha256:p.startSha256,sourceCompletionSha256:p.completionSha256,reviewOutcome:'candidate_attributed_positions_reviewed',observedThrough:'manual_semantic_review_and_exact_html_response_matrix_verification',statements:statements.map(s=>({...s,independentEvidenceProved:false})),exactRawBodyMatchingReviewProved:true,rawBodyRetained:true,availableBeforeObservationProved:false,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
}

export const FREEDOM_POLICY_MARKER='VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT_FREEDOM_20261205';
export const FREEDOM_POLICY_BATCH='2026-12-05-incoming-freedom-questionnaire-closeout';
// Exact primary retained original, receipt, ledger and normalized question text
// reviewed on Dec 5; raw HTML and incidental contact data stay in the archive.
const REVIEWED_PIN:ReviewPins={
 sourceReceiptSha256:'49c063b8558b4448c34bfa7b1f43bb8fabb0f6fcaf0865729fbdd83deced0d20',
 sourceBodySha256:'26e81969294439f722713ca99a3baf701870c3e1629683d13c0d471e9e95307b',
 sourceBodyBytes:66318,sourceRunId:'47533308896:1',observedAt:'2026-12-05T14:59:04.988Z',reviewedOn:'2026-12-05',
 startSha256:'98cedfa6a7dea052e6d5fbbcdccb1996168bbd14daaabfffddd1a1edafa9d671',
 completionSha256:'0c2cb2f4ff38b069d31f682e6cd754248698396aa067bf5d8255724ba7f544a0',
 priorObservationReviewSha256s:[FREEDOM_CLOSEOUT.priorSha],
 questionDigests:{
 '1':'761ff003ba3f57ed8917308dbc492965d006c20029643a44f7a1b13d62621a26',
 '2':'d68ce4c8493b30973e9c28252793d92cce45b8d4aa5dc3cdebc20e89bf0de2bd',
 '3':'805400d354ac25146bb69364a3d8c19a2baac2276d7790bfa063a5d2fc0c1353',
 '4':'f685bdba1681fc1e83011864364cd2ec4a10474556d2c8376412f3fdafabf672',
 '5':'4325be817513da055da8dc305a9896a9313308c8e59aeffd1164485788787bec',
 '6':'10c91f0a60fea7fc5a6590dcfb6376b9d1f09127a6da059c14cec35f4279540b',
 '7':'8cbda87a0bd8f3da12be6a7b3a18b39e4c2b64377c771bc201fefe35bd6e9a40',
 '8(a)':'37547467335599bb53f844b3517d4ac98177010ed56708b8ca6ae1723aac81c9',
 '8(b)':'8690dbdea50b4b4dc4cc94c57dd1b4ddb0af6c8977713f5556fcc18a844d6368',
 '9':'f6952c0c4af1cde54f4d58e1fc59e7dfa32c276434651c96a1b4b869c28eaa6e',
 '10':'590dc8d3f6384d2441a0d69f8aa5126b1484bfd04168836bae8cc5fe161ce013',
 '11':'5c61d155d3a73479619e1e876ac78c479d0a4e356efb12889c2e2c768ca285ff',
 '12':'6da8298c40a3517e15540e5ebcaf99e4b302433d594f8d85936258ea5b362817',
 '13':'2964555c6a090e06e1a758400c0386392f2255e70c5de4d8c2967dbad8a8a660',
 '14':'44eb47b50e1c28f0826de960a04cac3be4afd08b23534524d000fb3e04af71ea',
 '15':'5539f125a190084815e37633a7d8a4493fbdd2b3297e701fd06af7b1da922349'
 }};
export function freedomPolicySelected(message:string){
 const markers=message.split(/\r?\n/).filter(x=>x.includes('VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT'));
 return markers.length===1&&markers[0]===FREEDOM_POLICY_MARKER;
}
export function freedomPolicyPlan(){
 const p=REVIEWED_PIN,f=FREEDOM_CLOSEOUT;
 const members=previewRoster().filter(m=>isIncoming(m)&&m.lrlId===f.lrlId&&m.seat===f.seat&&m.name===f.memberName);
 if(ROSTER_SHA!==f.rosterSha256||members.length!==1||Object.keys(p.questionDigests).length!==16||EXPECTED.some(r=>!sha(p.questionDigests[r[1]]))||new Set(Object.values(p.questionDigests)).size!==16)throw Error('freedom_review_plan_scope');
 return p;
}
export function assertFreedomUnadmitted(rows:readonly {n:unknown}[]){
 if(rows.length!==1||rows[0].n!==0)throw Error('freedom_prior_validation_or_supplement_present');
}

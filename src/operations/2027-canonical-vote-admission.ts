import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { canonicalJson } from '@/evidence/canonical-json';
import { textLines } from '@/sources/minnesota/lrl-members';
import { minnesotaLocalDate, MINNESOTA_2027_CONVENES_ON, getMinnesotaHouseSession } from '@/sources/minnesota/sessions';
import { buildHouseVoteDetailUrl, buildHouseVoteSummaryUrl, discoverHouseRegularSessionKey, normalizeMemberName, parseHouseVoteDetailHtml, validate2027HouseVotePage } from '@/sources/minnesota/house-votes';
import { buildSenateJournalIndexUrl } from '@/sources/minnesota/senate-journals';
import { classify2027CollectionUrl, collectionResponseByteLimit, type CollectionSourceReceipt } from '@/sources/minnesota/2027-collection-source';
import type { MembershipCandidate } from '@/sources/minnesota/member-reconciliation';
import { DAILY_COLLECTION_SOURCE_RECEIPT_TYPE, storeBlob } from './2027-daily-collection';
import { reconcile2027VoteCandidate, VOTE_CANDIDATE_TYPE } from './2027-vote-intake';

export const CANONICAL_VOTE_REVIEW_TYPE='application/vnd.votepredict.2027-canonical-passage-review+json';
type Chamber='house'|'senate';
type Candidate=ReturnType<typeof reconcile2027VoteCandidate>;
type VoteDocument={schemaVersion:string;session:string;chamber:Chamber;sourceUrl:string;observedAt:string;sourceReceiptSha256:string;sourceBodySha256:string;discoveryReceiptSha256s:string[];parserVersion:string;candidates:Candidate[];canonicalWriteAllowed:false;automaticOutcomeEligible:false};
type ReviewedChoice={membershipId:string;legislatorId:string;sourceName:string;normalizedName:string;sourceOrdinal:number;choice:'yea'|'nay'|'other'};
export type CanonicalPassageReview={
  schemaVersion:'2027-canonical-passage-review-v1';session:'2027-2028';chamber:Chamber;reviewedAt:string;
  candidateSha256:string;candidateEventSha256:string;externalKey:string;billIdentifier:string;billId:string;
  billVersionId:string;versionKey:string;versionObservationId:string;versionTextSha256:string;
  occurredOn:string;question:string;passed:boolean;resultText:string;
  resultSourceUrl:string;resultSourceSha256:string;questionLocator:string;resultLocator:string;choiceLocator:string;
  choices:ReviewedChoice[];
};
export type CanonicalPassageApproval={body:Buffer;expectedSha256:string;reviewReference:string};
const sha=(body:string|Buffer)=>createHash('sha256').update(body).digest('hex');
const isSha=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const isUuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const bounded=(value:unknown,max:number):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const isoClock=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const isoDate=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const time=(value:Date|string)=>value instanceof Date?value.getTime():Date.parse(value);
const normalizedText=(value:string)=>value.replace(/\s+/g,' ').trim();
const compareChoices=(choices:ReviewedChoice[])=>canonicalJson([...choices].sort((a,b)=>a.sourceOrdinal-b.sourceOrdinal));

export function readCanonicalPassageReview(approval:CanonicalPassageApproval,checkedAt:Date):CanonicalPassageReview{
  const today=minnesotaLocalDate(checkedAt);
  if(today<MINNESOTA_2027_CONVENES_ON||today>'2028-12-31')throw Error('Canonical 2027 admission outside official session');
  if(!approval||!Buffer.isBuffer(approval.body)||!approval.body.length||approval.body.length>256*1024||
    !isSha(approval.expectedSha256)||sha(approval.body)!==approval.expectedSha256||
    !/^https:\/\/github\.com\/killjoy00\/votepredict\/issues\/1698#issuecomment-[1-9]\d{0,19}$/.test(approval.reviewReference))
    throw Error('Exact independently reviewed passage approval required');
  const review=JSON.parse(approval.body.toString('utf8')) as CanonicalPassageReview;
  if(!review||review.schemaVersion!=='2027-canonical-passage-review-v1'||review.session!=='2027-2028'||
    !['house','senate'].includes(review.chamber)||!isoClock(review.reviewedAt)||time(review.reviewedAt)>checkedAt.getTime()||
    !isoDate(review.occurredOn)||review.occurredOn<MINNESOTA_2027_CONVENES_ON||review.occurredOn>minnesotaLocalDate(new Date(review.reviewedAt))||
    ![review.candidateSha256,review.candidateEventSha256,review.versionTextSha256,review.resultSourceSha256].every(isSha)||
    ![review.billId,review.billVersionId,review.versionObservationId].every(isUuid)||
    !/^(HF|SF)[1-9]\d*$/.test(review.billIdentifier)||!bounded(review.externalKey,250)||!bounded(review.versionKey,100)||
    !bounded(review.question,4000)||!/\b(?:passage|repassage)\b/i.test(review.question)||
    /\b(?:reconsider|table|re-refer|recall|motion to amend)\b/i.test(review.question)||
    typeof review.passed!=='boolean'||!bounded(review.resultText,4000)||!bounded(review.resultSourceUrl,2000)||
    ![review.questionLocator,review.resultLocator,review.choiceLocator].every(v=>bounded(v,500))||
    !Array.isArray(review.choices)||review.choices.length<1||review.choices.length>(review.chamber==='house'?134:67))
    throw Error('Reviewed passage scope, question, outcome or source lineage invalid');
  const ids=new Set<string>(),ordinals=new Set<number>(),names=new Set<string>();
  for(const c of review.choices){
    if(!c||!isUuid(c.membershipId)||!isUuid(c.legislatorId)||!bounded(c.sourceName,300)||!bounded(c.normalizedName,300)||
      normalizeMemberName(c.sourceName)!==c.normalizedName||!['yea','nay','other'].includes(c.choice)||
      !Number.isInteger(c.sourceOrdinal)||c.sourceOrdinal<0||ids.has(c.membershipId)||ordinals.has(c.sourceOrdinal)||names.has(c.normalizedName))
      throw Error('Reviewed choices have unresolved or duplicate identity');
    ids.add(c.membershipId);ordinals.add(c.sourceOrdinal);names.add(c.normalizedName);
  }
  return review;
}
type BlobRow={body:Buffer;media_type:string;accepted_at:Date};
async function exactBlob(db:PoolClient,digest:string,max:number,type?:string){
  if(!isSha(digest))throw Error('Invalid original digest');
  const rows=(await db.query<BlobRow>('SELECT body,media_type,accepted_at FROM evidence_content_blobs WHERE sha256=$1 AND octet_length(body) BETWEEN 1 AND $2',[digest,max])).rows;
  if(rows.length!==1||!Buffer.isBuffer(rows[0].body)||sha(rows[0].body)!==digest||
    (type&&rows[0].media_type!==type)||!Number.isFinite(time(rows[0].accepted_at)))throw Error('Missing or mismatched immutable original');
  return rows[0];
}
async function readSource(db:PoolClient,digest:string,reviewedAt:string){
  const stored=await exactBlob(db,digest,131072,DAILY_COLLECTION_SOURCE_RECEIPT_TYPE);
  const receipt=JSON.parse(stored.body.toString('utf8')) as CollectionSourceReceipt;
  if(!receipt||receipt.schemaVersion!=='2027-source-observation-v1'||receipt.session!=='2027-2028'||receipt.httpStatus!==200||
    !/^[0-9]{1,20}:[0-9]{1,6}$/.test(receipt.runId)||!isoClock(receipt.observedAt)||receipt.observedAt>reviewedAt||
    time(stored.accepted_at)>time(reviewedAt)||Math.abs(time(stored.accepted_at)-time(receipt.observedAt))>300000||
    classify2027CollectionUrl(receipt.sourceUrl)!==receipt.sourceKind||
    !Number.isInteger(receipt.responseBodyBytes)||receipt.responseBodyBytes<1||
    receipt.responseBodyBytes>collectionResponseByteLimit(receipt.sourceUrl))throw Error('Archived official source receipt invalid');
  const raw=await exactBlob(db,receipt.responseBodySha256,collectionResponseByteLimit(receipt.sourceUrl));
  if(raw.body.length!==receipt.responseBodyBytes||time(raw.accepted_at)>time(stored.accepted_at))throw Error('Archived official source bytes mismatch');
  return {receipt,raw:raw.body};
}
function choicesFromCandidate(candidate:Candidate):ReviewedChoice[]{
  return candidate.members.map(c=>{
    if(c.resolution.status!=='matched')throw Error('Candidate contains unresolved member');
    return {membershipId:c.resolution.membershipId,legislatorId:c.resolution.legislatorId,sourceName:c.sourceName,normalizedName:c.normalizedName,sourceOrdinal:c.sourceOrdinal,choice:c.choice};
  });
}
async function readCandidate(db:PoolClient,review:CanonicalPassageReview){
  const stored=await exactBlob(db,review.candidateSha256,8*1024*1024,VOTE_CANDIDATE_TYPE);
  const doc=JSON.parse(stored.body.toString('utf8')) as VoteDocument;
  if(!doc||doc.schemaVersion!=='2027-vote-candidate-document-v1'||doc.session!==review.session||doc.chamber!==review.chamber||
    !isoClock(doc.observedAt)||doc.observedAt>review.reviewedAt||time(stored.accepted_at)<time(doc.observedAt)-300000||time(stored.accepted_at)>time(review.reviewedAt)||
    doc.canonicalWriteAllowed!==false||doc.automaticOutcomeEligible!==false||!bounded(doc.parserVersion,150)||
    !Array.isArray(doc.candidates)||doc.candidates.length<1||doc.candidates.length>500||
    !Array.isArray(doc.discoveryReceiptSha256s)||doc.discoveryReceiptSha256s.length!==(review.chamber==='house'?3:1)||
    new Set([doc.sourceReceiptSha256,...doc.discoveryReceiptSha256s]).size!==1+doc.discoveryReceiptSha256s.length)
    throw Error('Candidate document scope invalid');
  const matches=doc.candidates.filter(c=>c.event?.externalKey===review.externalKey);
  if(matches.length!==1||sha(canonicalJson(matches[0]))!==review.candidateEventSha256)throw Error('Exact reviewed candidate event missing');
  const candidate=matches[0],e=candidate.event;
  const allowed=new Set(['OFFICIAL_RESULT_UNPROVED',review.chamber==='house'?'HOUSE_JOURNAL_RESULT_REVIEW_REQUIRED':'JOURNAL_QUESTION_AND_VERSION_REVIEW_REQUIRED']);
  if(candidate.billId!==review.billId||candidate.rollReconciled!==true||candidate.canonicalWriteAllowed!==false||candidate.automaticOutcomeEligible!==false||
    !Array.isArray(candidate.reasons)||candidate.reasons.some(x=>!allowed.has(x))||
    e.billIdentifier!==review.billIdentifier||e.occurredOn!==review.occurredOn||e.sourceUrl!==doc.sourceUrl||
    !e.isPassage||e.voteKind!=='passage'||(typeof e.passed==='boolean'&&e.passed!==review.passed)||
    (review.chamber==='senate'&&typeof e.passed!=='boolean')||
    compareChoices(choicesFromCandidate(candidate))!==compareChoices(review.choices))throw Error('Reviewed candidate roll/question/result differs');
  const source=await readSource(db,doc.sourceReceiptSha256,review.reviewedAt);
  const discovery:Awaited<ReturnType<typeof readSource>>[]=[];
  for(const digest of doc.discoveryReceiptSha256s)discovery.push(await readSource(db,digest,review.reviewedAt));
  const kind=review.chamber==='house'?'house_vote':'senate_vote';
  if(source.receipt.sourceKind!==kind||source.receipt.sourceUrl!==doc.sourceUrl||
    source.receipt.responseBodySha256!==doc.sourceBodySha256||source.receipt.observedAt!==doc.observedAt||
    discovery.some(p=>p.receipt.sourceKind!==kind||p.receipt.runId!==source.receipt.runId||p.receipt.observedAt>doc.observedAt)||
    review.occurredOn>minnesotaLocalDate(new Date(doc.observedAt)))throw Error('Candidate source/discovery binding invalid');
  if(review.chamber==='house'){
    const key=discoverHouseRegularSessionKey(discovery[0].raw.toString('utf8'),'2027-2028');
    if(!key||discovery[0].receipt.sourceUrl!=='https://www.house.mn.gov/Votes'||discovery[1].receipt.sourceUrl!==buildHouseVoteSummaryUrl(key)||
      discovery[2].receipt.sourceUrl!=='https://www.house.mn.gov/Votes/GetVoteSummary'||discovery[2].receipt.requestMethod!=='POST'||
      discovery[2].receipt.requestBodySha256!==sha(JSON.stringify({SessionKey:Number(key),sortOption:'BillNumber'}))||
      doc.sourceUrl!==buildHouseVoteDetailUrl(key,review.billIdentifier)||!e.externalKey.startsWith(key+':'+review.billIdentifier+':'))
      throw Error('House native session/discovery proof differs');
    const parsed=parseHouseVoteDetailHtml({html:source.raw.toString('utf8'),sessionKey:key,sourceUrl:doc.sourceUrl});
    validate2027HouseVotePage({...getMinnesotaHouseSession('2027-2028'),sessionKey:key},review.billIdentifier,parsed,new Date(doc.observedAt));
    const rawMatches=parsed.filter(event=>event.externalKey===review.externalKey);
    if(rawMatches.length!==1)throw Error('Exact raw House detail roll missing or ambiguous');
    const {memberVotes,...rawEvent}=rawMatches[0];
    const rawChoices=memberVotes.map(({sourceName,normalizedName,sourceOrdinal,choice})=>({sourceName,normalizedName,sourceOrdinal,choice}));
    const candidateChoices=candidate.members.map(({sourceName,normalizedName,sourceOrdinal,choice})=>({sourceName,normalizedName,sourceOrdinal,choice}));
    if(canonicalJson(rawEvent)!==canonicalJson(e)||canonicalJson(rawChoices)!==canonicalJson(candidateChoices))
      throw Error('Raw House detail event or named choices differ from reviewed candidate');
  }else{
    if(!new URL(doc.sourceUrl).pathname.startsWith('/journals/2027-2028/'+review.occurredOn.replaceAll('-',''))||
      discovery[0].receipt.sourceUrl!==buildSenateJournalIndexUrl('2027-2028')||
      review.resultSourceUrl!==doc.sourceUrl||review.resultSourceSha256!==doc.sourceBodySha256)
      throw Error('Senate exact journal/result proof differs');
  }
  return {doc,candidate,source:source.receipt};
}
type Context={jurisdictionId:string;sessionId:string;chamberId:string};
async function readContext(db:PoolClient,review:CanonicalPassageReview):Promise<Context>{
  const j=(await db.query<{id:string}>("SELECT id::text FROM jurisdictions WHERE slug='us-mn' FOR UPDATE")).rows;
  if(j.length!==1)throw Error('Minnesota jurisdiction unresolved');
  const rows=(await db.query<{session_id:string;chamber_id:string}>(`SELECT s.id::text AS session_id,c.id::text AS chamber_id FROM legislative_sessions s
    JOIN chambers c ON c.jurisdiction_id=s.jurisdiction_id AND c.slug=$2
    WHERE s.jurisdiction_id=$1 AND s.slug='2027-2028' AND s.is_current FOR SHARE OF s,c`,[j[0].id,review.chamber])).rows;
  if(rows.length!==1)throw Error('Official active session/chamber unresolved');
  const ctx={jurisdictionId:j[0].id,sessionId:rows[0].session_id,chamberId:rows[0].chamber_id};
  const version=(await db.query<{text_sha256:string}>(`SELECT o.text_sha256 FROM bills b
    JOIN bill_versions v ON v.bill_id=b.id AND v.id=$4 AND v.version_key=$5
    JOIN forecast_bill_text_observations o ON o.bill_id=b.id AND o.bill_version_id=v.id AND o.version_key=v.version_key AND o.id=$6
    WHERE b.id=$1 AND b.session_id=$2 AND b.identifier=$3 AND o.text_sha256=$7
      AND (o.claimed_published_at AT TIME ZONE 'America/Chicago')::date <= $8::date
      AND o.observed_at <= $9::timestamptz AND o.accepted_at <= $9::timestamptz FOR SHARE OF b,v`,
    [review.billId,ctx.sessionId,review.billIdentifier,review.billVersionId,review.versionKey,review.versionObservationId,
     review.versionTextSha256,review.occurredOn,review.reviewedAt])).rows;
  if(version.length!==1)throw Error('Exact official passage version observation unresolved');
  await exactBlob(db,review.versionTextSha256,8*1024*1024);
  return ctx;
}
async function verifyChoices(db:PoolClient,ctx:Context,review:CanonicalPassageReview,candidate:Candidate,observedAt:string){
  const rows=(await db.query<{membership_id:string;legislator_id:string;name:string;normalized_name:string;starts_on:string;ends_on:string;aliases:string[]}>(`
    SELECT m.id::text AS membership_id,l.id::text AS legislator_id,l.name,l.normalized_name,m.starts_on::text,m.ends_on::text,
    ARRAY(SELECT DISTINCT a.source_name FROM membership_source_aliases a WHERE a.membership_id=m.id ORDER BY a.source_name) AS aliases
    FROM memberships m JOIN legislators l ON l.id=m.legislator_id
    WHERE m.session_id=$1 AND m.chamber_id=$2 AND m.starts_on <= $3::date AND m.ends_on >= $3::date LIMIT 202`,
    [ctx.sessionId,ctx.chamberId,review.occurredOn])).rows;
  if(!rows.length||rows.length>(review.chamber==='house'?134:67))throw Error('Dated canonical roster ambiguous');
  const roster:MembershipCandidate[]=rows.map(row=>({membershipId:row.membership_id,legislatorId:row.legislator_id,name:row.name,normalizedName:row.normalized_name,startsOn:row.starts_on,endsOn:row.ends_on,aliases:row.aliases}));
  const rebuilt=reconcile2027VoteCandidate({...candidate.event,memberVotes:candidate.members.map(({resolution,...m})=>m)},
    {chamber:review.chamber,roster,knownBills:new Map([[review.billIdentifier,review.billId]]),observedAt});
  if(!rebuilt.rollReconciled||compareChoices(choicesFromCandidate(rebuilt))!==compareChoices(review.choices))
    throw Error('Reviewed named roll no longer matches exact dated canonical roster/tally');
}

// Prospective-only conservative matcher. Page-header form is the existing
// official House HTML journal convention. Require date AND page AND unique
// bill/question/tally/named list/result in one contiguous block. Unknown
// layouts or publisher page offsets remain held for source-specific review.
/** Exact, prospective-only publisher result predicate. Unknown language holds.
 * Passage and repassage are distinct; adoption is only a resolution result.
 * No threshold inference, word-prefix or arbitrary trailing-clause matching. */
export function classifyExactHousePassageResult(
  value:string,kind:'passage'|'repassage',measure:'bill'|'resolution',
):boolean|undefined{
  const text=normalizedText(value);
  const subject=measure==='bill'?'The bill':'The resolution';
  const verb=measure==='resolution'?'adopted':kind==='repassage'?'repassed':'passed';
  const base=measure==='resolution'?'adopt':kind==='repassage'?'repass':'pass';
  if(measure==='resolution'&&kind==='repassage')return undefined;
  const affirmative=new Set([subject+' was '+verb+'.']);
  const negative=new Set([subject+' was not '+verb+'.',subject+' did not '+base+'.']);
  // Official bill outcomes may also state agreement to title or identify
  // the amended bill. Enumerate complete forms instead of accepting prose.
  if(measure==='bill'){
    affirmative.add(subject+' was '+verb+' and its title agreed to.');
    for(const amendment of ['as amended','as amended by the Senate','as amended by Conference']){
      affirmative.add(subject+' was '+verb+', '+amendment+', and its title agreed to.');
      affirmative.add(subject+', '+amendment+', was '+verb+'.');
      affirmative.add(subject+', '+amendment+', was '+verb+' and its title agreed to.');
      negative.add(subject+', '+amendment+', was not '+verb+'.');
    }
  }else{
    affirmative.add(subject+' was adopted, as amended.');
    affirmative.add(subject+', as amended, was adopted.');
    negative.add(subject+', as amended, was not adopted.');
  }
  if(affirmative.has(text))return true;
  if(negative.has(text))return false;
  return undefined;
}

function verifyHouseJournalRoll(html:string,review:CanonicalPassageReview,candidate:Candidate):void{
  const dateLabel=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(review.occurredOn+'T00:00:00Z'));
  const u=new URL(review.resultSourceUrl);
  const filename=/\/J(\d{4})(\d{3})\.htm$/i.exec(u.pathname);
  if(!filename||filename[1]!==review.occurredOn.slice(5).replace('-',''))throw Error('House journal sitting date mismatch');
  const page=Number(candidate.event.journalPage);
  if(!Number.isSafeInteger(page)||page<1||page>100000)throw Error('House passage requires exact printed journal page');
  const blocks:{text:string;page:number}[]=[];
  let currentPage=0,day=0;
  const clean=html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(head|script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  for(const line of textLines(clean)){
    if(line.startsWith('Journal of the House')&&line.includes('Top of Page')){
      const match=/^Journal of the House - (\d{1,3})(?:st|nd|rd|th) Day - (.+) - Top of Page (\d{1,6})$/.exec(line);
      if(!match||match[2]!==dateLabel||Number(match[1])!==Number(filename[2]))throw Error('House journal sitting date mismatch');
      const next=Number(match[3]);
      if(!Number.isSafeInteger(next)||next<1||next>100000||(currentPage&&next!==currentPage&&next!==currentPage+1)||(day&&day!==Number(match[1])))
        throw Error('House journal page identity or sequence mismatch');
      day=Number(match[1]);currentPage=next;continue;
    }
    if(currentPage)blocks.push({text:line,page:currentPage});
  }
  if(!currentPage)throw Error('House journal sitting date and page header absent');
  const question=/^(The question was taken on the (?:re)?passage of the bill(?:, as amended)? and the roll was called\.)\s*(?:There were (\d{1,3}) yeas? and (\d{1,3}) nays?(?: as follows:|\.)?)?$/i;
  const tally=/^There were (\d{1,3}) yeas? and (\d{1,3}) nays?(?: as follows:|\.)?$/i;
  const title=/^([HS])\.\s*F\.\s*No\.\s*(\d{1,5}),\s*A (bill for an act|(?:memorial )?resolution)\b/i;
  const reading=/^The (bill|resolution) was (?:read for the third time(?:, as amended(?: by (?:the Senate|Conference))?,)? and )?placed upon its (final passage|repassage)\.$/i;
  const reviewedByChoice=(choice:'yea'|'nay')=>review.choices.filter(c=>c.choice===choice).map(c=>c.normalizedName).sort();
  const matches:Array<{question:string;result:string;passed:boolean;page:number}>=[];
  for(let i=1;i<blocks.length;i++){
    const q=question.exec(blocks[i].text);
    if(!q||blocks[i].page!==page)continue;
    const read=reading.exec(blocks[i-1].text);
    const headingIndex=read?i-2:i-1;
    if(headingIndex<0)continue;
    const h=title.exec(blocks[headingIndex].text);
    if(!h||h[1].toUpperCase()+'F'+Number(h[2])!==review.billIdentifier)continue;
    const kind=/\brepassage\b/i.test(q[1])?'repassage':'passage';
    const measure=h[3].toLowerCase().includes('resolution')?'resolution':'bill';
    if(read&&(read[1].toLowerCase()!==measure||
      (read[2].toLowerCase()==='repassage'?'repassage':'passage')!==kind))continue;
    const motion=candidate.event.motionText??'';
    if(/\brepassage\b/i.test(motion)&&kind!=='repassage')continue;
    if(/\b(?:final passage|passage)\b/i.test(motion)&&!/\brepassage\b/i.test(motion)&&kind!=='passage')continue;
    let cursor=i+1;
    const totals=q[2]!==undefined?[q[2],q[3]]:(()=>{const m=tally.exec(blocks[cursor]?.text??'');if(!m)return null;cursor++;return [m[1],m[2]];})();
    if(!totals)continue;
    const yeas=Number(totals[0]),nays=Number(totals[1]);
    if(yeas!==candidate.event.yeaCount||nays!==candidate.event.nayCount||yeas+nays>134||candidate.event.otherCount!==0)continue;
    if(!/^Those who voted in the affirmative were:$/i.test(blocks[cursor]?.text??''))continue;
    cursor++;
    const yes=blocks.slice(cursor,cursor+yeas).map(b=>normalizeMemberName(b.text)).sort();cursor+=yeas;
    if(nays||/^Those who voted in the negative were:$/i.test(blocks[cursor]?.text??'')){
      if(!/^Those who voted in the negative were:$/i.test(blocks[cursor]?.text??''))continue;
      cursor++;
    }
    const no=blocks.slice(cursor,cursor+nays).map(b=>normalizeMemberName(b.text)).sort();cursor+=nays;
    if(canonicalJson(yes)!==canonicalJson(reviewedByChoice('yea'))||canonicalJson(no)!==canonicalJson(reviewedByChoice('nay')))continue;
    const outcome=blocks[cursor]?.text??'';
    const passed=classifyExactHousePassageResult(outcome,kind,measure);
    if(passed===undefined)continue;
    matches.push({question:q[1],result:outcome,passed,page:blocks[i].page});
  }
  if(matches.length!==1||matches[0].passed!==review.passed||
    normalizedText(matches[0].question)!==normalizedText(review.question)||normalizedText(matches[0].result)!==normalizedText(review.resultText))
    throw Error('Exact House dated page, question, named roll and explicit result mismatch or ambiguity');
}

async function resultSource(db:PoolClient,ctx:Context,review:CanonicalPassageReview,candidate:Candidate){
  if(review.chamber==='senate')return undefined;
  const u=new URL(review.resultSourceUrl);
  if(u.origin!=='https://www.house.mn.gov'||u.search||u.hash||!/^\/cco\/journals\/2027-28\/J\d+\.htm$/i.test(u.pathname))
    throw Error('Exact official House journal outcome required');
  const original=await exactBlob(db,review.resultSourceSha256,8*1024*1024);
  if(time(original.accepted_at)>time(review.reviewedAt))throw Error('House result original not retained before review');
  let html:string;
  try{html=new TextDecoder('utf-8',{fatal:true}).decode(original.body);}catch{html=new TextDecoder('windows-1252').decode(original.body);}
  verifyHouseJournalRoll(html,review,candidate);
  const rows=(await db.query<{id:string}>(`SELECT id::text FROM source_documents WHERE jurisdiction_id=$1 AND session_id=$2 AND chamber_id=$3
    AND source_kind='house_journal' AND source_url=$4 AND content_sha256=$5 AND http_status=200
    AND fetched_at <= $6::timestamptz AND (fetched_at AT TIME ZONE 'America/Chicago')::date >= $7::date`,
    [ctx.jurisdictionId,ctx.sessionId,ctx.chamberId,review.resultSourceUrl,review.resultSourceSha256,review.reviewedAt,review.occurredOn])).rows;
  if(rows.length!==1)throw Error('Exact independently retained House result document binding required');
  return rows[0].id;
}

/** One independently reviewed final-passage roll only. No network, correction,
 * source acquisition, scheduler, automatic resolution or historical rewrite.
 * No production CLI: a separately reviewed, protected invocation must bind
 * this exact approval and revision after actual sources become available. */
export async function admitReviewed2027Passage(pool:Pick<Pool,'connect'>,approval:CanonicalPassageApproval,checkedAt=new Date()){
  const review=readCanonicalPassageReview(approval,checkedAt);
  if(review.chamber==='senate')throw Error('Senate canonical admission held for separately reviewed exact journal-roll proof');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout='10s'");
    await client.query("SET LOCAL lock_timeout='5s'");
    const ctx=await readContext(client,review);
    const {doc,candidate,source}=await readCandidate(client,review);
    await verifyChoices(client,ctx,review,candidate,doc.observedAt);
    const officialDocumentId=await resultSource(client,ctx,review,candidate);
    const sourceKind=review.chamber==='house'?'house_vote_detail':'senate_journal';
    await client.query(`INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,fetched_at,content_sha256,http_status,metadata)
      VALUES($1,$2,$3,$4,$5,$6,$7,200,$8::jsonb) ON CONFLICT(source_url,content_sha256) DO NOTHING`,
      [ctx.jurisdictionId,ctx.sessionId,ctx.chamberId,sourceKind,doc.sourceUrl,source.observedAt,doc.sourceBodySha256,
       JSON.stringify({sourceReceiptSha256:doc.sourceReceiptSha256})]);
    const sourceRows=(await client.query<{id:string}>(`SELECT id::text FROM source_documents
      WHERE jurisdiction_id=$1 AND session_id=$2 AND chamber_id=$3 AND source_kind=$4 AND source_url=$5
        AND fetched_at=$6::timestamptz AND content_sha256=$7 AND http_status=200`,
      [ctx.jurisdictionId,ctx.sessionId,ctx.chamberId,sourceKind,doc.sourceUrl,source.observedAt,doc.sourceBodySha256])).rows;
    if(sourceRows.length!==1)throw Error('Existing canonical source document conflicts with reviewed observation');
    const sourceId=sourceRows[0].id,e=candidate.event;
    const competing=(await client.query(`SELECT id FROM vote_events WHERE session_id=$1 AND chamber_id=$2 AND bill_id=$3
      AND occurred_on=$4 AND is_passage=true AND external_key<>$5 LIMIT 1`,
      [ctx.sessionId,ctx.chamberId,review.billId,review.occurredOn,review.externalKey])).rows;
    if(competing.length)throw Error('Competing same-day passage requires independent reconciliation');
    const metadata={canonicalAdmission:{schemaVersion:review.schemaVersion,reviewSha256:approval.expectedSha256,reviewReference:approval.reviewReference,
      candidateSha256:review.candidateSha256,candidateEventSha256:review.candidateEventSha256,
      billVersionId:review.billVersionId,versionObservationId:review.versionObservationId,versionTextSha256:review.versionTextSha256},
      officialOutcome:{sourceDocumentId:officialDocumentId??sourceId,sourceUrl:review.resultSourceUrl,contentSha256:review.resultSourceSha256,
        questionLocator:review.questionLocator,resultLocator:review.resultLocator,choiceLocator:review.choiceLocator,resultText:review.resultText}};
    const reviewSha=await storeBlob(client,approval.body,CANONICAL_VOTE_REVIEW_TYPE,true);
    if(reviewSha!==approval.expectedSha256)throw Error('Passage review archive readback mismatch');
    const inserted=(await client.query<{id:string}>(`INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,
      occurred_on,journal_page,yea_count,nay_count,other_count,passed,is_passage,metadata)
      VALUES($1,$2,$3,$4,$5,'passage',$6,$7,$8,$9,$10,$11,$12,true,$13::jsonb)
      ON CONFLICT(session_id,chamber_id,external_key) DO NOTHING RETURNING id::text`,
      [ctx.sessionId,ctx.chamberId,review.billId,sourceId,review.externalKey,review.question,review.occurredOn,e.journalPage??null,
       e.yeaCount,e.nayCount,e.otherCount,review.passed,JSON.stringify(metadata)])).rows;
    const existing=(await client.query<{id:string}>(`SELECT id::text FROM vote_events WHERE session_id=$1 AND chamber_id=$2
      AND bill_id=$3 AND source_document_id=$4 AND external_key=$5 AND vote_kind='passage' AND motion_text=$6
      AND occurred_on=$7::date AND journal_page IS NOT DISTINCT FROM $8::text AND yea_count=$9 AND nay_count=$10 AND other_count=$11
      AND passed=$12 AND is_passage=true AND amendment_ref IS NULL AND metadata=$13::jsonb FOR UPDATE`,
      [ctx.sessionId,ctx.chamberId,review.billId,sourceId,review.externalKey,review.question,review.occurredOn,e.journalPage??null,
       e.yeaCount,e.nayCount,e.otherCount,review.passed,JSON.stringify(metadata)])).rows;
    if(existing.length!==1)throw Error('Conflicting canonical vote already exists; corrections require independent review');
    const voteEventId=existing[0].id;
    if(inserted.length)for(const member of review.choices)await client.query(`INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice,source_ordinal,metadata)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [voteEventId,member.membershipId,member.sourceName,member.normalizedName,member.choice,member.sourceOrdinal,
       JSON.stringify({reviewSha256:reviewSha})]);
    const rows=(await client.query<ReviewedChoice>(`
      SELECT mv.membership_id::text AS "membershipId",m.legislator_id::text AS "legislatorId",mv.source_member_name AS "sourceName",
      mv.normalized_member_name AS "normalizedName",mv.source_ordinal AS "sourceOrdinal",mv.choice
      FROM member_votes mv LEFT JOIN memberships m ON m.id=mv.membership_id WHERE mv.vote_event_id=$1`,
      [voteEventId])).rows;
    if(compareChoices(rows)!==compareChoices(review.choices))throw Error('Canonical member readback conflict; no overwrite allowed');
    await client.query('COMMIT');
    return {voteEventId,reviewSha256:reviewSha,created:inserted.length===1,memberChoices:rows.length,forecastsResolved:0 as const};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

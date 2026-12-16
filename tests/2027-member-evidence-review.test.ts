import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import { persistDurableEvidence } from '../src/evidence/durable-ingestion.js';
import { decodeRetainedPublicPage } from '../src/evidence/public-http.js';
import { loadDirectionalEvidence } from '../src/forecasting/quick-evidence-shadow.js';
import { DAILY_COLLECTION_SOURCE_RECEIPT_TYPE } from '../src/operations/2027-daily-collection.js';
import { MEMBER_EVIDENCE_CANDIDATE_TYPE, stageMemberStatementDrafts } from '../src/operations/2027-member-evidence-intake.js';
import { previewReviewed2027MemberEvidence,type MemberEvidenceReview } from '../src/operations/2027-member-evidence-review.js';

const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture() {
  const member={membership_id:id(1),legislator_id:id(2),external_key:'lrl:99999',name:'Alice Example',
    district:'1A',chamber_slug:'house' as const,party:'Fixture',newSincePrior:false};
  const bill={id:id(3),identifier:'HF1'};
  const publishedAt='2027-01-12T12:00:00.000Z', observedAt='2027-01-13T12:00:00.000Z';
  const acceptedAt='2027-01-13T12:00:01.000Z';
  const article='https://www.house.mn.gov/members/profile/news/99999/123';
  const index='https://www.house.mn.gov/members/profile/news/99999';
  const bytes=Buffer.from('<html><title>Alice Example</title><p>Alice Example explains her agenda.</p><p>I support increased funding for public education.</p><p>I support expanding access to health care.</p><p>'+'The full announcement was made available on the official page. '.repeat(5)+'</p><p>I support HF 1 and will vote for HF 1.</p></html>');
  const blobs=new Map<string,{body:Buffer;mediaType:string;acceptedAt:string}>();
  function add(body:Buffer,mediaType:string){
    const hash=digest(body);blobs.set(hash,{body,mediaType,acceptedAt});return hash;
  }
  function receipt(url:string,body:Buffer){
    const responseBodySha256=add(body,'application/octet-stream');
    return add(Buffer.from(JSON.stringify({schemaVersion:'2027-source-observation-v1',session:'2027-2028',
      runId:'601:1',sourceKind:'member_evidence',sourceUrl:url,httpStatus:200,mediaType:'text/html',
      observedAt,responseBodySha256,responseBodyBytes:body.length,requestMethod:'GET'})),DAILY_COLLECTION_SOURCE_RECEIPT_TYPE);
  }
  const sourceReceiptSha256=receipt(article,bytes);
  const indexReceiptSha256=receipt(index,Buffer.from('<html>Official member news and announcements archive. <ul><li><a href="'+article+'">Member article</a> January 12, 2027</li></ul></html>'));
  const page=decodeRetainedPublicPage({requestedUrl:article,finalUrl:article,bytes,httpStatus:200,contentTypeHeader:'text/html',fetchedAt:observedAt});
  const drafts=stageMemberStatementDrafts(member,{...page,publishedAt},[bill]);
  assert.equal(drafts.length,3);
  const candidateSha256=add(Buffer.from(JSON.stringify({schemaVersion:'2027-member-evidence-candidate-v1',session:'2027-2028',membershipId:member.membership_id,
    legislatorId:member.legislator_id,externalKey:member.external_key,memberName:member.name,chamber:member.chamber_slug,district:member.district,
    sourceUrl:article,sourceBodySha256:digest(bytes),sourceReceiptSha256,discoveryReceiptSha256s:[indexReceiptSha256],
    observedAt,claimedPublicationAt:publishedAt,availableBeforeObservationProved:false,servingEligible:false,canonicalWriteAllowed:false,drafts})),MEMBER_EVIDENCE_CANDIDATE_TYPE);
  let issueKept=false;
  const review:MemberEvidenceReview={candidateSha256,reviewedAt:'2027-01-13T13:00:00.000Z', decisions:drafts.map((d,index)=>{
    if(d.candidateKind==='bill_statement_candidate')return {index,decision:'exact_bill_shadow',reason:'Named first-person passage statement about HF1.',
      attributedExcerpt:'I support HF 1 and will vote for HF 1.'};
    if(!issueKept&&d.excerpt?.includes('I support increased funding for public education.')){
      issueKept=true;return {index,decision:'issue_context',reason:'Dated education statement, not a bill stance.',
        attributedExcerpt:'I support increased funding for public education.'};
    }
    return {index,decision:'hold',reason:'No further independent proposition established.'};
  })};
  return {member,bill,blobs,review,bytes,article,sourceReceiptSha256,observedAt,publishedAt};
}
function reader(f:ReturnType<typeof fixture>){
  return {query:async(sql:string,params:unknown[])=>{
    assert.match(sql.trimStart(),/^SELECT/i);
    if(sql.includes('FROM evidence_content_blobs'))return {rows:[f.blobs.get(String(params[0]))].filter(Boolean)};
    if(sql.includes('FROM memberships'))return {rows:[f.member]};
    if(sql.includes('FROM bills'))return {rows:[f.bill].filter(b=>(params[0] as string[]).includes(b.id))};
    throw new Error('Unexpected preview query');
  }} as unknown as Pick<Pool,'query'>;
}
test('retained 2027 candidate resolves to exact-bill shadow and separate nondirectional context plans, never writes',async()=>{
  const f=fixture();
  const out=await previewReviewed2027MemberEvidence(reader(f),f.review);
  assert.equal(out.authorizedWrite,false);
  assert.equal(out.durableSource.fetchedAt,f.observedAt);
  assert.equal(out.held.length,1);
  const [issue,bill]=out.drafts;
  assert.equal(issue.target?.billId,undefined);
  assert.equal(issue.stance,'neutral');
  assert.equal(issue.metadata?.quickEvidenceCandidate,false);
  assert.equal(bill.target?.billId,f.bill.id);
  assert.equal(bill.publishedAt,f.publishedAt);
  assert.equal(bill.metadata?.quickEvidenceCandidate,true);
  assert.equal(bill.metadata?.mechanicallyActionable,false);
  assert.equal(bill.metadata?.servingEligible,false);
});
test('altered originals, late retention, wrong attribution and widening a context draft all fail closed',async()=>{
  const f=fixture(), db=reader(f);
  await assert.rejects(previewReviewed2027MemberEvidence(db,{...f.review, reviewedAt:'2027-01-13T11:59:59.000Z'}),/clocks/);
  const exact=f.review.decisions.find(d=>d.decision==='exact_bill_shadow')!;
  await assert.rejects(previewReviewed2027MemberEvidence(db,{...f.review,decisions:f.review.decisions.map(d=>d.index===exact.index?{...d,attributedExcerpt:'I oppose this particular bill.'}:d)}),/attribution/);
  await assert.rejects(previewReviewed2027MemberEvidence(db,{...f.review,decisions:f.review.decisions.map(d=>d.decision==='issue_context'?{...d,decision:'exact_bill_shadow'}:d)}),/broaden/);
  const blob=f.blobs.get(digest(f.bytes))!;
  blob.body=Buffer.from('Changed source');
  await assert.rejects(previewReviewed2027MemberEvidence(db,f.review),/mismatched retained evidence bytes/);
});

const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('disposable PostgreSQL canonical ingestion and frozen shadow readback preserve cutoff and context separation',{skip:!url},async()=>{
  if(!['localhost','127.0.0.1'].includes(new URL(url!).hostname))throw Error('Requires local disposable PostgreSQL');
  const schema='mn_evidence_review_'+process.pid;
  const admin=new Pool({connectionString:url,max:1});
  const db=new Pool({connectionString:url,max:1,options:'-c search_path='+schema});
  try {
    await admin.query('CREATE SCHEMA '+schema);
    await db.query(`
      CREATE TABLE jurisdictions(id uuid PRIMARY KEY,slug text);
      CREATE TABLE legislative_sessions(id uuid PRIMARY KEY,slug text,jurisdiction_id uuid);
      CREATE TABLE chambers(id uuid PRIMARY KEY,slug text,jurisdiction_id uuid);
      CREATE TABLE legislators(id uuid PRIMARY KEY,external_key text,name text,jurisdiction_id uuid);
      CREATE TABLE memberships(id uuid PRIMARY KEY,legislator_id uuid,session_id uuid,chamber_id uuid,district text,
        party text,starts_on date,ends_on date);
      CREATE TABLE bills(id uuid PRIMARY KEY,identifier text,session_id uuid,metadata jsonb);
      CREATE TABLE evidence_content_blobs(sha256 text PRIMARY KEY,body bytea,accepted_at timestamptz,media_type text);
      CREATE TABLE source_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),jurisdiction_id uuid,session_id uuid,
        chamber_id uuid,source_kind text,source_url text,fetched_at timestamptz,content_sha256 text,http_status int,metadata jsonb,
        UNIQUE(source_url,content_sha256));
      CREATE TABLE evidence_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),source_document_id uuid,bill_id uuid,
        membership_id uuid,evidence_kind text,stance text,claim text,excerpt text,published_at timestamptz,source_quality text,
        relevance text,freshness text,extraction_method text,extraction_version text,confidence double precision,metadata jsonb,
        created_at timestamptz DEFAULT '2027-01-13 14:00:00+00');
      CREATE TABLE evidence_relationships(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),from_evidence_id uuid,to_evidence_id uuid,
        relation_kind text,reason text);
    `);
    const f=fixture();
    await db.query("INSERT INTO jurisdictions VALUES ($1,'us-mn')",[id(4)]);
    await db.query("INSERT INTO legislative_sessions VALUES ($1,'2027-2028',$2)",[id(5),id(4)]);
    await db.query("INSERT INTO chambers VALUES ($1,'house',$2)",[id(6),id(4)]);
    await db.query("INSERT INTO legislators VALUES ($1,$2,$3,$4)",[f.member.legislator_id,f.member.external_key,f.member.name,id(4)]);
    await db.query("INSERT INTO memberships VALUES ($1,$2,$3,$4,'1A','Fixture','2027-01-04','2029-01-07')",[f.member.membership_id,f.member.legislator_id,id(5),id(6)]);
    await db.query("INSERT INTO bills VALUES ($1,$2,$3,'{\"revisorUniverse\":{\"liveSync\":true}}')",[f.bill.id,f.bill.identifier,id(5)]);
    for(const [key,value] of f.blobs)await db.query('INSERT INTO evidence_content_blobs VALUES($1,$2,$3,$4)',[key,value.body,value.acceptedAt,value.mediaType]);
    const out=await previewReviewed2027MemberEvidence(db,f.review);
    const result=await persistDurableEvidence(out.durableSource,out.drafts,db);
    assert.equal(result.inserted,2);
    const replay=await persistDurableEvidence(out.durableSource,out.drafts,db);
    assert.deepEqual(replay.evidenceItemIds,result.evidenceItemIds);
    assert.equal(replay.reused,2);
    const before=await loadDirectionalEvidence(db,[f.member.membership_id],f.bill.id,'2027-01-13T13:59:59.000Z');
    assert.equal(before.size,0);
    const after=await loadDirectionalEvidence(db,[f.member.membership_id],f.bill.id,'2027-01-13T14:01:00.000Z');
    const rows=after.get(f.member.membership_id)!;
    assert.equal(rows.length,1);
    assert.equal(rows[0].stance,'supports');
    assert.equal(rows[0].metadata?.quickEvidenceCandidate,true);
    assert.equal(rows[0].metadata?.mechanicallyActionable,false);
    assert.equal((await loadDirectionalEvidence(db,[f.member.membership_id],id(7),'2027-01-13T14:01:00.000Z')).size,0);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM evidence_items WHERE bill_id IS NULL AND stance='neutral'")).rows[0].n,1);
  }finally{
    await db.end();
    await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
    await admin.end();
  }
});

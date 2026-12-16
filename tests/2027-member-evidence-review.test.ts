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
import { recordReviewed2027MemberEvidenceFixture, reviewed2027MemberEvidenceDigest, verifyRecorderFixtureEndpoint } from '../src/operations/2027-member-evidence-recorder.js';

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

test('fixture recorder distinguishes the loopback TCP peer from the GitHub database container address',()=>{
  const local={configuredHost:'localhost',configuredPort:5432,configuredDatabase:'votepredict',configuredUser:'postgres',
    remoteAddress:'127.0.0.1',remotePort:5432,databaseServerAddress:'127.0.0.1',
    integrationUrl:'postgresql://postgres:postgres@localhost:5432/votepredict',gitHubIntegration:false};
  assert.ok(verifyRecorderFixtureEndpoint(local));
  assert.equal(verifyRecorderFixtureEndpoint({...local,databaseServerAddress:'172.19.0.2'}),false);
  const ci={...local,gitHubIntegration:true,databaseServerAddress:'172.19.0.2'};
  assert.ok(verifyRecorderFixtureEndpoint(ci));
  assert.equal(verifyRecorderFixtureEndpoint({...ci,remoteAddress:'172.19.0.2'}),false);
  assert.equal(verifyRecorderFixtureEndpoint({...ci,remotePort:5433}),false);
  assert.equal(verifyRecorderFixtureEndpoint({...ci,configuredDatabase:'otherdb'}),false);
  assert.equal(verifyRecorderFixtureEndpoint({...ci,databaseServerAddress:'203.0.113.9'}),false);
  assert.equal(verifyRecorderFixtureEndpoint({...ci,integrationUrl:'postgresql://postgres@203.0.113.9/votepredict'}),false);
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
      CREATE TABLE evidence_content_blobs(sha256 text PRIMARY KEY,body bytea,accepted_at timestamptz DEFAULT now(),media_type text);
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

    // Reset only this temporary schema's synthetic evidence to exercise the real
    // recorder on actual database clocks, independent of future source fixtures.
    await db.query("TRUNCATE evidence_items,source_documents; ALTER TABLE evidence_items ALTER COLUMN created_at SET DEFAULT now()");
    const scope={mode:'disposable_fixture' as const,schema,exactReviewSha256:reviewed2027MemberEvidenceDigest(f.review),
      fixtureSourceClock:'2027-01-13T14:01:00.000Z'};
    await assert.rejects(recordReviewed2027MemberEvidenceFixture(admin,f.review,scope),/non-disposable/);
    await assert.rejects(recordReviewed2027MemberEvidenceFixture(db,f.review,{...scope,exactReviewSha256:'f'.repeat(64)}),/exact-review/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM source_documents')).rows[0].n,0);

    // Cause a failure after canonical insertion and review-blob storage, but
    // before commit. Both the evidence and receipt must roll back together.
    await db.query(`CREATE FUNCTION deny_review_anchor() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS(SELECT FROM jsonb_object_keys(NEW.metadata) key WHERE key LIKE 'mn-2027-member-review:%') THEN
          RAISE EXCEPTION 'simulated review-anchor failure';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER deny_review_anchor BEFORE UPDATE ON source_documents FOR EACH ROW EXECUTE FUNCTION deny_review_anchor();
    `);
    await assert.rejects(recordReviewed2027MemberEvidenceFixture(db,f.review,scope),/simulated review-anchor failure/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM evidence_items')).rows[0].n,0);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM evidence_content_blobs WHERE media_type LIKE '%reviewed-record%'")).rows[0].n,0);
    await db.query('DROP TRIGGER deny_review_anchor ON source_documents');

    const recorded=await recordReviewed2027MemberEvidenceFixture(db,f.review,scope);
    assert.equal(recorded.inserted,2);
    assert.equal(recorded.productionWriteAllowed,false);
    assert.match(recorded.reviewReceiptSha256,/^[a-f0-9]{64}$/);
    const {rows:[dbProof]}=await db.query("SELECT accepted_at AS at,body FROM evidence_content_blobs WHERE sha256=$1",[recorded.reviewReceiptSha256]);
    assert.equal(recorded.acceptedAt,dbProof.at.toISOString());
    assert.notEqual(recorded.acceptedAt,scope.fixtureSourceClock);
    assert.equal(JSON.parse(dbProof.body.toString()).reviewSha256,scope.exactReviewSha256);
    assert.deepEqual(JSON.parse(dbProof.body.toString()).evidenceItemIds,recorded.evidenceItemIds);
    const storedAt=await db.query('SELECT created_at AS at FROM evidence_items');
    assert.ok(storedAt.rows.every(row=>row.at.toISOString()===recorded.acceptedAt));
    await db.query(`CREATE FUNCTION reject_any_replay_source_update() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'exact retry attempted a source write'; END $$;
      CREATE TRIGGER reject_any_replay_source_update BEFORE UPDATE ON source_documents
        FOR EACH ROW EXECUTE FUNCTION reject_any_replay_source_update();`);
    const exactRetry=await recordReviewed2027MemberEvidenceFixture(db,{...f.review,decisions:[...f.review.decisions].reverse()},scope);
    assert.equal(exactRetry.reused,2);
    assert.equal(exactRetry.reviewReceiptSha256,recorded.reviewReceiptSha256);
    assert.equal(exactRetry.acceptedAt,recorded.acceptedAt);
    const changedReview={...f.review,decisions:f.review.decisions.map(d=>({...d,reason:d.reason+' Changed.'}))};
    await assert.rejects(recordReviewed2027MemberEvidenceFixture(db,changedReview,
      {...scope,exactReviewSha256:reviewed2027MemberEvidenceDigest(changedReview)}),/different review/);
    const recorderRows=await loadDirectionalEvidence(db,[f.member.membership_id],f.bill.id,'2029-01-01T00:00:00.000Z');
    assert.equal(recorderRows.get(f.member.membership_id)?.length,1);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM evidence_items')).rows[0].n,2);

  }finally{
    await db.end();
    await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
    await admin.end();
  }
});

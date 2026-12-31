import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import type publications from '../data/texas/verified-publications-20261229.json';
import { loadTexasMemberRecords, loadTexasUnifiedMemberEvidence } from '../src/sources/texas/unified-evidence';
import { queryForecastRuntimeUnifiedEvidencePage } from '../src/forecasting/unified-evidence-runtime';

const method = 'texas_verified_publication_20261229';
const read = (filename:string) => readFileSync('data/texas/'+filename+'.json','utf8');
const holds = JSON.parse(read('original-holds-20261227')).holds;
const people = JSON.parse(read('identity-crosswalk-20261225')).members;
const seats = JSON.parse(read('90r-elected-roster-20261225')).seats;
const raw = read('verified-publications-20261229');
const entries: typeof publications = JSON.parse(raw);
type Publication = typeof entries[number];

function validate() {
  assert.equal(createHash('sha256').update(raw).digest('hex'),'7ef4f8d99c84f3312fa3f51c723d93bb6333a9c4a4f9d0b30d1e19fd34be7a4b');
  for (const k of ['ordinal','url','sha256'] as const) assert.equal(new Set(entries.map(e=>e[k])).size,57);
  assert.equal(entries.length,57);
  assert.equal(entries.filter(e=>e.publishedOn).length,41);
  return entries.map(e=>{
    const review=holds[e.ordinal-1];
    assert.equal(review.owner,e.owner);
    assert.equal(review.url,e.url);
    assert.equal(review.discoverySha256,e.discoverySha256);
    assert.notEqual(e.sha256,e.discoverySha256);
    assert(e.bytes>0 && /^[0-9a-f]{64}$/.test(e.sha256));
    const host=e.chamber+'.texas.gov';
    for (const path of [e.url,review.discoveryUrl]) {
      const url=new URL(path);
      assert.equal(url.protocol,'https:');
      assert.equal(url.hostname.replace(/^www\./,''),host);
    }
    const person=people.find((p:{lrlMemberId:number})=>p.lrlMemberId===e.lrlId);
    assert.equal(person.fullName,e.person);
    assert.deepEqual(person.sessionSeats[e.session],{chamber:e.chamber,district:e.district});
    if (e.proof==='senate_release') {
      assert(e.publishedOn && e.url.startsWith('https://senate.texas.gov/press.php?id='+e.district+'-'+e.publishedOn.replaceAll('-','')));
      assert.equal(review.reason,'unsupported_original_format_or_host');
    } else {
      assert(e.url.endsWith('.pdf'));
      assert(['document_owner_unconfirmed','publication_year_uncertain'].includes(review.reason));
    }
    if (e.publishedOn) {
      assert.equal(e.period,e.publishedOn);
      assert.equal(Date.parse(e.usableAfter),Date.parse(e.publishedOn+'T00:00:00Z')+31*3600000);
    } else assert.equal(e.usableAfter,e.fetchedAt);
    assert(Date.parse(e.usableAfter)<=Date.parse(e.fetchedAt));
    const metadata={texasEvidenceKey:'tx:verified-publication:'+e.lrlId+':'+e.sha256,
      ownerLrlId:e.lrlId,session:e.session,district:e.district,sourceKind:'texas_member_media',
      publishedOn:e.publishedOn,issuePeriod:e.period,proof:e.proof,holdSnapshot:'20261228',
      holdOrdinal:e.ordinal,originalReason:review.reason,discoveryUrl:review.discoveryUrl,discoverySha256:e.discoverySha256};
    return {...e,review,metadata,claim:e.person+' · '+e.title};
  });
}

// The immutable queue records the original decision. Only the separately
// verified publication can become visible, through its historical owner.
const matched = `WITH checked AS (
  SELECT p, m.id mid, j.id jid, s.id sid, c.id cid
    FROM jsonb_array_elements($1::jsonb) p
    JOIN evidence_review_queue q ON q.jurisdiction='us-tx' AND q.snapshot='20261228'
     AND q.category='holds' AND q.ordinal=(p->>'ordinal')::int AND NOT q.serving_eligible AND q.review=p->'review'
    JOIN jurisdictions j ON j.slug=q.jurisdiction
    JOIN legislators l ON l.jurisdiction_id=j.id AND l.external_key='tx-lrl:'||(p->>'lrlId')
    JOIN memberships m ON m.legislator_id=l.id AND m.district=p->>'district'
    JOIN chambers c ON c.id=m.chamber_id AND c.jurisdiction_id=j.id AND c.slug=p->>'chamber'
    JOIN legislative_sessions s ON s.id=m.session_id AND s.jurisdiction_id=j.id AND s.slug=lower(p->>'session')
   WHERE m.starts_on IS NOT NULL AND m.ends_on IS NOT NULL
     AND (p->>'period') BETWEEN left(to_char(m.starts_on,'YYYY-MM-DD'),length(p->>'period'))
                            AND left(to_char(m.ends_on,'YYYY-MM-DD'),length(p->>'period'))
)`;
const documentMatch = `d.jurisdiction_id=jid AND d.session_id=sid AND d.chamber_id=cid AND
  d.content_sha256=p->>'sha256' AND d.source_url=p->>'url' AND d.source_kind='texas_member_media'
  AND d.fetched_at=(p->>'fetchedAt')::timestamptz AND d.metadata->>'sourceBytes'=p->>'bytes'`;

async function write(db:PoolClient, rows:string) {
  const docs=await db.query(matched+`
    INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,fetched_at,content_sha256,metadata)
    SELECT jid,sid,cid,'texas_member_media',p->>'url',(p->>'fetchedAt')::timestamptz,p->>'sha256',
      jsonb_build_object('sourceBytes',p->'bytes','proof',p->'proof','session',p->'session')
    FROM checked ON CONFLICT (source_url,content_sha256) DO NOTHING`,[rows]);
  const items=await db.query(matched+`
    INSERT INTO evidence_items(source_document_id,membership_id,evidence_kind,claim,published_at,source_quality,
      relevance,freshness,extraction_method,extraction_version,metadata)
    SELECT d.id,mid,'context',p->>'claim',(p->>'usableAfter')::timestamptz,'official','medium','recent',$2,'1',p->'metadata'
      FROM checked JOIN source_documents d ON ${documentMatch}
     WHERE NOT EXISTS (SELECT FROM evidence_items e WHERE e.source_document_id=d.id
         OR e.metadata->>'texasEvidenceKey'=p->'metadata'->>'texasEvidenceKey')`,[rows,method]);
  return [docs.rowCount,items.rowCount];
}

async function verify(db:PoolClient, rows:string) {
  const records=await db.query(matched+`
    SELECT (p->>'ordinal')::int n FROM checked JOIN source_documents d ON ${documentMatch}
      JOIN evidence_items e ON e.membership_id=mid AND e.source_document_id=d.id
     WHERE e.metadata=p->'metadata' AND e.claim=p->>'claim' AND e.extraction_method=$2
       AND e.evidence_kind='context' AND e.stance IS NULL AND e.bill_id IS NULL
       AND e.published_at=(p->>'usableAfter')::timestamptz ORDER BY 1`,[rows,method]);
  assert.deepEqual(records.rows.map(r=>r.n),entries.map(e=>e.ordinal));
  assert.equal((await db.query('SELECT FROM evidence_items WHERE extraction_method=$1',[method])).rowCount,57);
}

async function readers(db:PoolClient) {
  const asOf='2026-12-29T00:00:00Z';
  const ids = new Set(entries.map(e=>e.lrlId));
  let projected=0;
  for (const id of ids) {
    const own=entries.filter(e=>e.lrlId===id);
    const check=(records:ReadonlyArray<{sourceSha256?:string|null}>)=>{
      const hits=records.filter(r=>entries.some(e=>r.sourceSha256===e.sha256));
      assert.deepEqual(hits.map(r=>r.sourceSha256).sort(),own.map(e=>e.sha256).sort());
    };
    const { records:canonical }=await loadTexasMemberRecords(db,id,asOf,null);
    check(canonical.filter(r=>r.family==='statement' && r.stance===null));
    const seat=seats.find((s:{lrlMemberId:number})=>s.lrlMemberId===id);
    if (!seat) continue;
    const profile=await loadTexasUnifiedMemberEvidence(db,{identifier:seat.seatId,asOf});
    check(profile!.records);
    const page=await queryForecastRuntimeUnifiedEvidencePage(db,{
      projectedKey:seat.seatId,asOf,jurisdiction:'us-tx',family:'statement',limit:500
    });
    assert(page.jurisdiction==='us-tx' && !page.hasMore && !page.servesProbabilityWeights);
    check(page.items);
    projected+=own.length;
  }
  assert.equal(projected,56);
  // Directly check one exact boundary for each proof method.
  const proofs=new Set<string>();
  for (const e of entries) {
    if (proofs.has(e.proof)) continue;
    proofs.add(e.proof);
    const found=async (p:Publication,t:string)=>(await loadTexasMemberRecords(db,p.lrlId,t,null)).records
      .some(r=>r.sourceSha256===p.sha256);
    assert(!await found(e,e.usableAfter));
    assert(await found(e,new Date(Date.parse(e.usableAfter)+1).toISOString()));
  }
}

export async function recover(db:PoolClient,rehearsal:boolean,requireHead:()=>Promise<void>,
  ledger:()=>Promise<void>,baseline:()=>Promise<unknown>,milestone:(label:string)=>void) {
  const rows=JSON.stringify(validate());
  await db.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='45s'; SET LOCAL TIME ZONE 'UTC'");
  await db.query("SELECT pg_advisory_xact_lock(hashtext('texas-stage1-full-corpus-admission-v1'))");
  await ledger();
  assert.equal((await db.query('SELECT current_database() db')).rows[0].db,'votepredict');
  if (rehearsal) {
    await db.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US') ON CONFLICT DO NOTHING");
    const {admitTexasStage1Corpus}=await import('../src/sources/texas/corpus-admission');
    await admitTexasStage1Corpus(db,{families:['profiles','evidence']});
    await db.query(`INSERT INTO evidence_review_queue(jurisdiction,snapshot,category,ordinal,review)
      SELECT 'us-tx','20261228','holds',i,body FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY x(body,i)`,
      [JSON.stringify(holds)]);
  }
  const before=await baseline();
  milestone('verify_queue_and_sources');
  const counts=await write(db,rows);
  assert(counts.every(c=>c===57)||counts.every(c=>c===0));
  assert.deepEqual(await write(db,rows),[0,0]);
  await verify(db,rows);
  milestone('check_profile_forecast_and_strict_cutoff');
  await readers(db);
  assert.deepEqual(await baseline(),before);
  if (rehearsal) {
    await db.query('ROLLBACK');
    assert.equal((await db.query('SELECT FROM evidence_items WHERE extraction_method=$1',[method])).rowCount,0);
    milestone('rollback_verified');
    return;
  }
  await requireHead();
  await db.query('COMMIT');
  milestone('committed');
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='45s'");
  await ledger();
  await verify(db,rows);
  await readers(db);
  assert.deepEqual(await baseline(),before);
  await db.query('ROLLBACK');
  milestone('verified_57_publications_56_projected_1_historical');
}

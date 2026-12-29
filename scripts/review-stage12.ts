import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import { CANONICAL_MN_VOTES_SQL, MN_JOURNAL_PROOFS } from '../src/evidence/minnesota-unified-evidence';
import { loadTexasProjectionRecords, PUBLICATION_PREFIX, readVerifiedTexasMemberEvidence, TEXAS_REVIEWED_AT } from '../src/sources/texas/unified-evidence';
import tx from '../data/texas/source-review-20261229.json';
import mn from '../data/evidence/mn-roll-publication-20261229.json';
import roster from '../data/texas/90r-elected-roster-20261225.json';

const vintage='20261229-publications';
const holds=JSON.parse(readFileSync('data/texas/original-holds-20261227.json','utf8')).holds;
const old=new Set<number>(JSON.parse(readFileSync('data/texas/verified-publications-20261229.json','utf8')).map((r:{ordinal:number})=>r.ordinal));
const asOf='2026-12-29T19:50:00Z';
const april='2025-04-01T00:00:00Z';
const hash=(b:string)=>createHash('sha256').update(b).digest('hex');
type Roll=typeof mn[number];

function validate() {
  assert.equal(hash(readFileSync('data/texas/source-review-20261229.json','utf8')),'dc5ae1e6389eacf40ea6dc00c4697f99d3250f536adc354aa50f965f45440931');
  assert.equal(hash(readFileSync('data/evidence/mn-roll-publication-20261229.json','utf8')),'ec35f4ec2dd2da43a56dcebcf466400cbfc6b82c122dee94d514cd2b29a24514');
  assert.equal(new Set(mn.map(r=>r.key)).size,240);
  assert.equal(mn.reduce((a,b)=>a+b.ballots,0),11121);
  assert.equal(mn.filter(x=>x.proof.publicBy<april).reduce((n,r)=>n+r.ballots,0),10039);
  for (const r of mn) {
    assert(r.day<r.proof.publicBy.slice(0,10) && r.proof.publicBy<asOf);
    assert(/^[a-f0-9]{64}$/.test(r.proof.sha));
    if (r.proof.type==='archived_minutes') assert.equal(r.proof.sha,r.sha);
    if (r.proof.type!=='house_journal') {
      const capture=r.proof.publicBy.replace(/\D/g,'');
      assert.equal(r.proof.url.replace('/journals//','/journals/'),
        'https://web.archive.org/web/'+capture+'id_/'+(r.proof.originalUrl??r.url));
    }
  }
  const publications=new Map(tx.publications.map(p=>[p.ordinal,p]));
  assert.equal(publications.size,106);
  assert.equal(tx.decisions.length,634);
  assert.equal(new Set([...old,...tx.decisions.map(x=>x.ordinal)]).size,691);
  const reviews=tx.decisions.map(d=>{
    assert(!old.has(d.ordinal));
    const original=holds[d.ordinal-1];
    const p=publications.get(d.ordinal);
    assert.equal(!!p,d.decision==='verified_context');
    if(p){
      const seat=roster.seats.find(s=>s.seatId===p.seatId);
      assert(seat && !seat.vacant && p.owner===seat.electedMemberName);
      assert(p.bytes>0 && p.observed<asOf && /^[a-f0-9]{64}$/.test(p.sourceSha256));
      const initial=new URL(original.url),final=new URL(p.sourceUrl);
      assert.equal(final.protocol,'https:');
      assert.equal(final.hostname,initial.hostname==='news.yahoo.com'?'www.yahoo.com':initial.hostname);
      if(![258,267,299,337,338].includes(d.ordinal)) assert.equal(original.url,p.sourceUrl);
    }
    return {ordinal:d.ordinal,original,review:{...d,originalSnapshot:'20261228',publication:p??null}};
  });
  return JSON.stringify(reviews);
}

function publicationRows() {
  const rows=[];
  for(const key of new Set(tx.publications.map(p=>p.seatId))){
    const frozen=readVerifiedTexasMemberEvidence(key,{asOf})!;
    const packets=frozen.records.filter(r=>r.key.startsWith(PUBLICATION_PREFIX));
    for(const receipt of packets){
      const p=tx.publications.find(v=>receipt.key===PUBLICATION_PREFIX+v.ordinal)!;
      assert.equal(receipt.sourceSha256,p.sourceSha256);
      assert.equal(receipt.seatId,p.seatId);
      assert(!receipt.stance && !receipt.choice && receipt.sourceUrl===p.sourceUrl);
      rows.push({key,owner:p.owner,receipt});
    }
  }
  assert.equal(rows.length,106);
  return JSON.stringify(rows);
}

async function writeTexas(db:PoolClient,reviews:string,rows:string) {
  const q=await db.query(`INSERT INTO evidence_review_queue(jurisdiction,snapshot,category,ordinal,review)
    SELECT 'us-tx',$1,'source_decision',a.ordinal,a.review
      FROM jsonb_to_recordset($2) a(ordinal int,original jsonb,review jsonb)
      JOIN evidence_review_queue h ON h.ordinal=a.ordinal AND h.snapshot='20261228'
        AND h.category='holds' AND h.jurisdiction='us-tx' AND NOT h.serving_eligible AND h.review=a.original
      ON CONFLICT DO NOTHING`,[vintage,reviews]);
  const seats=await db.query(`INSERT INTO projected_seats
    SELECT DISTINCT s.jurisdiction,$1,s.projected_key,s.seat,s.member_name,s.status,$3::timestamptz,s.roster_record
    FROM projected_seats s JOIN jsonb_to_recordset($2) r(key text,owner text)
    ON s.projected_key=r.key AND s.member_name=r.owner
    WHERE s.jurisdiction='us-tx' AND s.snapshot='20261228' AND s.status<>'vacant' AND s.observed_by<$3
    ON CONFLICT DO NOTHING`,[vintage,rows,TEXAS_REVIEWED_AT]);
  const receipts=await db.query(`INSERT INTO projected_receipts(jurisdiction,snapshot,projected_key,receipt,usable_after)
    SELECT 'us-tx',$1,key,receipt,(receipt->>'usableAfter')::timestamptz
    FROM jsonb_to_recordset($2) r(key text,receipt jsonb) ON CONFLICT DO NOTHING`,[vintage,rows]);
  return [q.rowCount,seats.rowCount,receipts.rowCount];
}

async function verifyTexas(db:PoolClient,reviews:string,rows:string){
  const result=await db.query(`SELECT
    (SELECT count(*)::int FROM evidence_review_queue q JOIN jsonb_to_recordset($2) r(ordinal int,review jsonb)
     ON r.ordinal=q.ordinal AND r.review=q.review WHERE q.snapshot=$1 AND q.category='source_decision'
       AND q.jurisdiction='us-tx' AND NOT q.serving_eligible) decisions,
    (SELECT count(*)::int FROM projected_seats WHERE snapshot=$1 AND jurisdiction='us-tx') seats,
    (SELECT count(*)::int FROM projected_receipts WHERE snapshot=$1 AND jurisdiction='us-tx') receipts,
    (SELECT count(*)::int FROM projected_receipts p JOIN jsonb_to_recordset($3) r(key text,receipt jsonb)
     ON r.key=p.projected_key AND r.receipt=p.receipt WHERE p.snapshot=$1 AND p.jurisdiction='us-tx') matched,
    EXISTS(SELECT FROM projected_seats s CROSS JOIN LATERAL
      projected_evidence_asof(s.jurisdiction,s.snapshot,s.projected_key,s.observed_by) r WHERE s.snapshot=$1) early`,[vintage,reviews,rows]);
  assert.deepEqual(result.rows[0],{decisions:634,seats:69,receipts:106,matched:106,early:false});
  const seen=new Set<object>();
  const reader={query:async(sql:string,params:unknown[])=>{
    const q=await db.query(sql,params);
    for(const row of q.rows) if(row.receipt)seen.add(row.receipt);
    return q;
  }} as unknown as PoolClient;
  // Exercise the exact projection loader, including its fail-closed manifest comparison.
  for (const key of ['TX-H-001','TX-H-036','TX-S-21']){
    const dossier=readVerifiedTexasMemberEvidence(key,{asOf})!;
    const records=await loadTexasProjectionRecords(reader,dossier,Date.parse(asOf));
    const found=records.filter(r=>r.key.startsWith(PUBLICATION_PREFIX));
    assert(found.length && found.every(r=>seen.has(r)));
  }
}

const scope=`WITH pinned AS (SELECT value p FROM jsonb_array_elements($1::jsonb)),
  scoped AS (
  SELECT v.id, p FROM pinned
  JOIN vote_events v ON v.external_key=p->>'key' AND v.occurred_on=(p->>'day')::date
  JOIN legislative_sessions s ON s.id=v.session_id AND s.slug=p->>'session'
  JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
  JOIN chambers c ON c.id=v.chamber_id AND c.jurisdiction_id=j.id AND c.slug=p->>'chamber'
  JOIN source_documents d ON d.id=v.source_document_id AND d.session_id=s.id AND d.chamber_id=c.id
      AND d.jurisdiction_id=j.id AND d.source_kind=p->>'source' AND d.source_url=p->>'url'
      AND d.content_sha256=p->>'sha'
  LEFT JOIN bills b ON b.id=v.bill_id
  WHERE v.yea_count=(p->>'y')::int AND v.nay_count=(p->>'n')::int
    AND v.journal_page IS NOT DISTINCT FROM (p->>'page')
    AND v.is_passage=(p->>'passage')::boolean AND v.vote_kind=p->>'kind'
    AND (b.id IS NULL OR b.session_id=s.id) AND b.identifier IS NOT DISTINCT FROM (p->>'bill')
    AND encode(sha256(convert_to(v.motion_text,'UTF8')),'hex')=p->>'motion'
    AND (v.metadata->>'sourceSystem') IS NOT DISTINCT FROM (p->>'system')
    AND (d.metadata->>'sourceSystem') IS NOT DISTINCT FROM (p->>'docsystem')
  )`;

async function verifyRoster(db:PoolClient,rows:Roll[]) {
  const checked=await db.query(scope+`
    SELECT x.id FROM scoped x
    JOIN vote_events v ON v.id=x.id JOIN member_votes mv ON mv.vote_event_id=v.id
    JOIN memberships m ON m.id=mv.membership_id AND m.session_id=v.session_id AND m.chamber_id=v.chamber_id
    JOIN legislators l ON l.id=m.legislator_id
    JOIN jurisdictions j ON j.id=l.jurisdiction_id AND j.slug='us-mn'
    GROUP BY x.id,x.p
    HAVING count(*)=(x.p->>'ballots')::int AND count(*)=count(DISTINCT m.id)
      AND encode(sha256(convert_to(string_agg(jsonb_build_array(mv.source_member_name,mv.choice,mv.source_ordinal,
        l.external_key)::text,chr(10) ORDER BY mv.source_member_name COLLATE "C"),'UTF8')),'hex')=x.p->>'roster'`,
    [JSON.stringify(rows)]);
  assert.equal(checked.rowCount,rows.length);
  return checked.rows.map(r=>r.id);
}

async function writeMinnesota(db:PoolClient,rows:Roll[]){
  return (await db.query(scope+`
    UPDATE vote_events v SET metadata=v.metadata || jsonb_build_object('mnPublicationV1',
      jsonb_build_object('proof',p->'proof','roster',p->'roster'))
    FROM scoped x WHERE x.id=v.id AND NOT (v.metadata ? 'mnPublicationV1')`,[JSON.stringify(rows)])).rowCount;
}

export async function verifyMinnesota(db:PoolClient,rows:Roll[]){
  const ids=await verifyRoster(db,rows);
  const query=CANONICAL_MN_VOTES_SQL.replace('m.legislator_id = $1::uuid','ve.id = ANY($1::uuid[])');
  assert.notEqual(query,CANONICAL_MN_VOTES_SQL);
  const results=await db.query(query,[ids,asOf,null,MN_JOURNAL_PROOFS,JSON.stringify(rows)]);
  const expected=new Map<string,number>();
  for (const r of rows) {
    const k=[r.proof.url,r.proof.sha,Date.parse(r.proof.publicBy)].join('|');
    expected.set(k,(expected.get(k)??0)+r.ballots);
  }
  for(const r of results.rows) {
    const k=[r.source_url,r.source_sha256,Date.parse(r.usable_after)].join('|');
    assert(expected.has(k));
    expected.set(k,expected.get(k)!-1);
  }
  assert([...expected.values()].every(n=>n===0));
  const early=await db.query(query,[ids,april,null,MN_JOURNAL_PROOFS,JSON.stringify(rows)]);
  assert.equal(early.rowCount,rows.filter(x=>x.proof.publicBy<april).reduce((n,r)=>n+r.ballots,0));
}

// Disposable PostgreSQL only. Use the actual keys, sources, dates and chamber
// scopes, with one synthetic ballot per event and a new roster checksum.
async function fixture(db:PoolClient) {
  await db.query(`INSERT INTO jurisdictions(slug,name,country_code) VALUES ('us-mn','Minnesota','US'),('us-tx','Texas','US') ON CONFLICT DO NOTHING`);
  await db.query(`INSERT INTO evidence_review_queue(jurisdiction,snapshot,category,ordinal,review)
    SELECT 'us-tx','20261228','holds',i,r FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY x(r,i)`,[JSON.stringify(holds)]);
  await db.query(`INSERT INTO projected_seats SELECT 'us-tx','20261228',r->>'seatId',r->>'seatId',r->>'electedMemberName',
    CASE WHEN r->>'electedMemberName' IS NULL THEN 'vacant' ELSE 'pending' END,'2026-12-27',r
    FROM jsonb_array_elements($1::jsonb) r`,[JSON.stringify(roster.seats)]);
  const id=async(sql:string,params:unknown[])=>String((await db.query(sql+' RETURNING id',params)).rows[0].id);
  const j=(await db.query("SELECT id FROM jurisdictions WHERE slug='us-mn'")).rows[0].id;
  const l=await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,'test','Test','test')",[j]);
  const chambers=new Map<string,string>(),sessions=new Map<string,string>(),terms=new Map<string,string>();
  const bills=new Map<string,string>(),docs=new Map<string,string>();
  const rows=structuredClone(mn);
  for (const r of rows){
    if (!chambers.has(r.chamber)) chambers.set(r.chamber,await id(`INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,$2,$2,$3)`,[j,r.chamber,r.chamber==='house'?'lower':'upper']));
    if (!sessions.has(r.session)) sessions.set(r.session,await id(`INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on) VALUES($1,$2,$2,'2021-01-01','2026-12-31')`,[j,r.session]));
    const c=chambers.get(r.chamber),s=sessions.get(r.session);
    const term=r.session+r.chamber;
    if (!terms.has(term)) terms.set(term,await id(`INSERT INTO memberships(legislator_id,session_id,chamber_id,district,party,title,starts_on,ends_on)
        VALUES($1,$2,$3,'1','R','Member','2021-01-01','2026-12-31')`,[l,s,c]));
    const billKey=r.session+r.bill;
    if (r.bill && !bills.has(billKey)) bills.set(billKey,await id("INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,$3,'Test')",[s,c,r.bill]));
    const docKey=r.url+r.sha;
    if (!docs.has(docKey)) {
      const add=(sha:string)=>id(`INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256,fetched_at,metadata)
        VALUES($1,$2,$3,$4,$5,$6,'2026-12-20',$7)`,[j,s,c,r.source,r.url,sha,{sourceSystem:r.docsystem,byteLength:'0'}]);
      docs.set(docKey,await add(r.sha));
      if(r.source==='senate_journal_pdf' && r.proof.currentSha && r.proof.currentSha!==r.sha) await add(r.proof.currentSha);
    }
    const event=await id(`INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,
      occurred_on,journal_page,yea_count,nay_count,is_passage,metadata) VALUES($1,$2,$3,$4,$5,$6,'Test',$7,$8,$9,$10,$11,$12)`,
      [s,c,bills.get(billKey)??null,docs.get(docKey),r.key,r.kind,r.day,r.page,r.y,r.n,r.passage,{sourceSystem:r.system}]);
    await db.query(`INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice,source_ordinal)
      VALUES($1,$2,'Test','test','yea',1)`,[event,terms.get(term)]);
    r.motion=hash('Test');r.roster=hash('["Test", "yea", 1, "test"]');r.ballots=1;
  }
  return rows;
}

export async function reviewStage12(db:PoolClient,rehearsal:boolean,requireHead:()=>Promise<void>,
  ledger:()=>Promise<void>,baseline:()=>Promise<unknown>,milestone:(label:string)=>void){
  const reviews=validate();
  const receipts=publicationRows();
  await db.query("BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='120s'; SET LOCAL TIME ZONE 'UTC'");
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('stage12-20261229-review',0))");
  assert.equal((await db.query('SELECT current_database() db')).rows[0].db,'votepredict');
  await ledger();
  const rows=rehearsal?await fixture(db):mn;
  const before=await baseline();
  milestone('checking_exact_rosters');
  const ids=await verifyRoster(db,rows);
  assert.equal(new Set(ids).size,240);
  const prior=(await db.query("SELECT id FROM vote_events WHERE id=ANY($1::uuid[]) AND metadata ? 'mnPublicationV1'",[ids])).rowCount;
  assert(prior===0||prior===rows.length);
  milestone('attaching_minnesota_proofs');
  assert.equal(await writeMinnesota(db,rows),rows.length-prior);
  assert.equal(await writeMinnesota(db,rows),0);
  milestone('matching_texas_decisions');
  const counts=await writeTexas(db,reviews,receipts);
  assert.deepEqual(counts,prior?[0,0,0]:[634,69,106]);
  assert.deepEqual(await writeTexas(db,reviews,receipts),[0,0,0]);
  const verify=async()=>{
    await ledger();
    await verifyTexas(db,reviews,receipts);
    await verifyMinnesota(db,rows);
    assert.deepEqual(await baseline(),before);
  };
  milestone('verify_both_readers');
  await verify();
  if (rehearsal){
    const test=rows.find(r=>r.source==='house_vote_detail'&&r.proof.type==='house_journal')!;
    const at=Date.parse(test.proof.publicBy);
    const scoped=CANONICAL_MN_VOTES_SQL.replace('m.legislator_id = $1::uuid','ve.external_key=$1');
    const count=async(cutoff:number,pins:Roll[])=> (await db.query(scoped,
      [test.key,new Date(cutoff).toISOString(),null,MN_JOURNAL_PROOFS,JSON.stringify(pins)])).rowCount;
    assert.equal(await count(at,rows),0);
    assert.equal(await count(at+1,rows),1);
    assert.equal(await count(at+1,[{...test,sha:'0'.repeat(64)}]),0);
    assert.equal(await count(at+1,[{...test,roster:'0'.repeat(64)}]),0);
    await db.query('ROLLBACK');
    assert.equal((await db.query('SELECT FROM projected_receipts WHERE snapshot=$1',[vintage])).rowCount,0);
    milestone('replay_and_rollback_verified');
    return;
  }
  await requireHead();
  await db.query('COMMIT');
  milestone('committed');
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout='120s'; SET LOCAL TIME ZONE 'UTC'");
  await verify();
  await db.query('ROLLBACK');
  milestone('verified_11121_ballots_10039_early_106_publications_634_decisions');
}

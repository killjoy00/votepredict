import { texasBillRoles } from '../src/sources/texas/bill-roles';
import { MN_JOURNAL_PROOFS } from '../src/evidence/minnesota-unified-evidence';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { PoolClient } from 'pg';
import { isIncoming, previewRoster, PREVIEW_DATE } from '../src/legislators/preseason-preview';
import { projectedMinnesotaReceipts } from '../src/evidence/minnesota-unified-evidence';
import { readVerifiedTexasMemberEvidence } from '../src/sources/texas/unified-evidence';
import roster from '../data/texas/90r-elected-roster-20261225.json';

const vintage = '20261228';
const asOf = '2026-12-29T00:00:00Z';

export async function writeProjections(db: PoolClient) {
  const seats = [];
  const receipts = [];
  for (const m of previewRoster()) {
    const key = 'lrl:' + m.lrlId;
    const summary = projectedMinnesotaReceipts(key, asOf)!.summary;
    assert.equal(summary.total, summary.recentRecords.length);
    seats.push({ state:'us-mn', key, seat:m.seat, name:m.name, status:isIncoming(m)?'incoming':'returning',
      observed:new Date(Date.parse(PREVIEW_DATE+'T00:00:00-06:00')+86400000), record:m });
    for (const receipt of summary.recentRecords) {
      assert.equal(String(receipt.lrlId), m.lrlId);
      receipts.push({ state:'us-mn', key, receipt });
    }
  }
  for (const m of roster.seats) {
    const key = m.seatId;
    seats.push({ state:'us-tx', key, seat:key, name:m.vacant?null:m.electedMemberName,
      status:m.vacant?'vacant':m.lrlMemberId?'linked':'pending', observed:roster.collectedAtUtc, record:m });
    if (m.vacant) continue;
    const rows = readVerifiedTexasMemberEvidence(key, {asOf})!.records;
    for (const receipt of rows) {
      assert.equal(receipt.seatId, key);
      receipts.push({ state:'us-tx', key, receipt });
    }
  }
  await db.query(`INSERT INTO projected_seats(jurisdiction,snapshot,projected_key,seat,member_name,status,observed_by,roster_record)
    SELECT state,$1,key,seat,name,status,observed,record FROM jsonb_to_recordset($2)
    r(state text,key text,seat text,name text,status text,observed timestamptz,record jsonb)`,[vintage,JSON.stringify(seats)]);
  for (let i=0; i<receipts.length; i+=1000) {
    await db.query(`INSERT INTO projected_receipts(jurisdiction,snapshot,projected_key,receipt,usable_after)
      SELECT state,$1,key,receipt,(receipt->>'usableAfter')::timestamptz
      FROM jsonb_to_recordset($2) r(state text,key text,receipt jsonb)`,
    [vintage,JSON.stringify(receipts.slice(i,i+1000))]);
  }
  const review = JSON.parse(readFileSync('data/texas/original-holds-20261227.json','utf8'));
  for (const category of ['holds','researchReview']) {
    assert.equal(review[category].length,category==='holds'?691:152);
    await db.query(`INSERT INTO evidence_review_queue(jurisdiction,snapshot,category,ordinal,review)
      SELECT 'us-tx',$1,$2,i,body FROM jsonb_array_elements($3) WITH ORDINALITY x(body,i)`,
    [vintage,category,JSON.stringify(review[category])]);
  }
  await db.query('ANALYZE projected_receipts');
  await writeHistory(db);
}

export async function verifyProjections(db: PoolClient) {
  await verifyHistory(db);
  const rows = (await db.query(`SELECT jurisdiction,
    count(*)::int seats,count(*) FILTER(WHERE status='vacant')::int vacant,
    count(*) FILTER(WHERE status IN ('incoming','pending'))::int provisional,
    sum(n)::int receipts,count(*) FILTER(WHERE n>0)::int covered,
    count(*) FILTER(WHERE n>0 AND status='vacant')::int leaked
    FROM projected_seats s CROSS JOIN LATERAL (
      SELECT count(*) n FROM projected_evidence_asof(s.jurisdiction,s.snapshot,s.projected_key,$2)
    ) a WHERE snapshot=$1 GROUP BY jurisdiction ORDER BY jurisdiction`,[vintage,asOf])).rows;
  assert.deepEqual(rows,[
    {jurisdiction:'us-mn',seats:201,vacant:0,provisional:51,receipts:5907,covered:201,leaked:0},
    {jurisdiction:'us-tx',seats:181,vacant:3,provisional:28,receipts:88110,covered:178,leaked:0}
  ]);
  const checks = (await db.query(`SELECT
    (SELECT count(*)::int FROM projected_receipts WHERE snapshot=$1) total,
    (SELECT count(*)::int FROM evidence_review_queue WHERE snapshot=$1 AND NOT serving_eligible) reviews,
    EXISTS(SELECT FROM projected_seats s CROSS JOIN LATERAL
      projected_evidence_asof(s.jurisdiction,s.snapshot,s.projected_key,s.observed_by) p
      WHERE s.snapshot=$1) early,
    EXISTS(SELECT FROM projected_seats s CROSS JOIN LATERAL
      projected_evidence_asof(s.jurisdiction,s.snapshot,s.projected_key,$2) p
      WHERE s.snapshot=$1 AND p.usable_after >= $2) late`, [vintage,asOf])).rows[0];
  assert.deepEqual(checks,{total:94017,reviews:843,early:false,late:false});
}

async function writeHistory(db:PoolClient) {
  await db.query(`INSERT INTO minnesota_journal_proofs(source_url,public_by,proof)
    SELECT doc->>'url',(doc->>'publicBy')::timestamptz,doc FROM jsonb_array_elements($1) doc`,[MN_JOURNAL_PROOFS]);
  const bills=(await db.query<{id:string;identifier:string;slug:string}>(`
    SELECT b.id,b.identifier,s.slug FROM bills b JOIN legislative_sessions s ON s.id=b.session_id
    JOIN jurisdictions j ON j.id=s.jurisdiction_id WHERE j.slug='us-tx'`)).rows;
  for (let i=0;i<bills.length;i+=500) {
    const batch=bills.slice(i,i+500).flatMap(b=>texasBillRoles(b.identifier,b.slug).map(proof=>({id:b.id,proof})));
    await db.query(`INSERT INTO texas_bill_roles(bill_id,actor_key,role,usable_after,proof)
      SELECT id,coalesce('tx-lrl:'||(proof->>'lrlId'),proof->>'seatId'),proof->>'role',
        (proof->>'usableAfter')::timestamptz,proof FROM jsonb_to_recordset($1) r(id uuid,proof jsonb)`,
    [JSON.stringify(batch)]);
  }
}

async function verifyHistory(db:PoolClient) {
  const counts=(await db.query(`SELECT
    (SELECT count(*)::int FROM minnesota_journal_proofs) journals,
    count(*) FILTER(WHERE actor_key LIKE 'tx-lrl:%')::int historical,
    count(*) FILTER(WHERE actor_key LIKE 'TX-%')::int prefile,
    count(*) FILTER(WHERE j.slug<>'us-tx' OR upper(s.slug)<>proof->>'session'
      OR replace(b.identifier,' ','')<>proof->>'billIdentifier')::int mismatched,
    count(*) FILTER(WHERE s.slug='88r' AND b.identifier='HB 1942' AND actor_key='tx-lrl:5722'
      AND role='author')::int leach
    FROM texas_bill_roles r JOIN bills b ON b.id=r.bill_id JOIN legislative_sessions s ON s.id=b.session_id
    JOIN jurisdictions j ON j.id=s.jurisdiction_id`)).rows[0];
  assert.deepEqual(counts,{journals:393,historical:127659,prefile:2346,mismatched:0,leach:1});
}

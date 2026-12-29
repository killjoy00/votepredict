import { previewRoster } from '../src/legislators/preseason-preview';
import { loadQuickRuntimeUnifiedEvidencePage } from '../src/forecasting/runtime';
import { loadQuickShadowUnifiedEvidencePage } from '../src/forecasting/quick-evidence-shadow';
import { loadDeepRuntimeUnifiedEvidencePage } from '../src/forecasting/deep-runtime';
import { reconciledHouseRolls } from '../src/evidence/minnesota-house-reconciliation';
import pilot from '../data/evidence/mn-house-committee-amendment-context-v1.json';
import archive from '../data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json';
import journals from '../data/evidence/mn-daily-journal-availability.json';
import snapshot from '../data/cfb-2025-2026-snapshot.json';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import {
  filterUnifiedMinnesotaEvidence, readVerifiedMinnesotaReceiptBridge, readVerifiedMinnesotaBillReceipts,
  loadMinnesotaUnifiedMemberEvidence, loadMinnesotaUnifiedEvidenceCoverageForMemberships, queryMinnesotaUnifiedForecastEvidence,
} from '../src/evidence/minnesota-unified-evidence';

const url = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('Minnesota admission checks requesting identity, every related jurisdiction and UTC clocks', {
  skip: !url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname),
}, async () => {
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = await pool.connect();
  const id = async (statement: string, params: string[]) => (await db.query<{id: string}>(statement+' RETURNING id', params)).rows[0].id;
  try {
    await db.query('BEGIN');
    const tag = randomUUID();
    const state = async (slug: string) => {
      const j = await id(`INSERT INTO jurisdictions(slug,name,country_code) VALUES ($1,$1,'US') ON CONFLICT(slug) DO UPDATE SET slug=EXCLUDED.slug`, [slug]);
      const c = await id(`INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES ($1,'house','House','lower') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET slug=EXCLUDED.slug`,[j]);
      const s = await id(`INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on)
        VALUES ($1,$2,'Fixture','2025-01-01','2026-12-31')`, [j,tag]);
      const b = await id(`INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES ($1,$2,'HF1','Fixture')`,[s,c]);
      const l = await id(`INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name)
        VALUES ($1,$2,'Paul Anderson','paul anderson')`,[j,slug==='us-mn'?'lrl:15301':'tx-lrl:15301']);
      return { j,c,s,b,l };
    };
    const mn=await state('us-mn'), tx=await state('us-tx');
    const member = (l:string,s:string,c:string) => id(`INSERT INTO memberships(legislator_id,session_id,chamber_id,district,party,title,starts_on,ends_on)
      VALUES ($1,$2,$3,'1','R','Representative','2025-01-01','2026-12-31')`, [l,s,c]);
    const good = await member(mn.l,mn.s,mn.c);
    const bad = await member(mn.l,tx.s,tx.c);
    const april = '2025-04-01';
    const vote = async (key:string, fetch:string, created:string, bill=mn.b, docSession=mn.s, docChamber=mn.c) => {
      const doc = await id(`INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256,fetched_at)
        VALUES($1,$2,$3,'house_vote_detail',$4,$5,$6)`,[mn.j,docSession,docChamber,'https://example.org/'+tag+key,'b'.repeat(64),fetch]);
      const ev = await id(`INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,other_count,passed,is_passage,created_at)
        VALUES($1,$2,$3,$4,$5,'passage',$5,'2025-03-01',1,0,0,true,true,$6)`, [mn.s,mn.c,bill,doc,key,created]);
      return id(`INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice,source_ordinal,created_at)
        VALUES ($1,$2,'Paul Anderson','paul anderson','yea',1,'2025-03-02T00:00:00Z')`, [ev,good]);
    };
    const early = '2025-03-02T00:00:00Z', late = '2025-04-01T02:00:00Z';
    await vote('late-doc',late,early);
    const counts = async (zone:string, membershipId:string,asOf:string) => {
      await db.query("SELECT set_config('TimeZone',$1,true)",[zone]);
      const input = {asOf,membershipId,limit:500};
      const page = await queryMinnesotaUnifiedForecastEvidence(db,input);
      const batch = (await loadMinnesotaUnifiedEvidenceCoverageForMemberships(db,[membershipId],asOf,{maxItems:500})).get(membershipId);
      const profile = await loadMinnesotaUnifiedMemberEvidence(db,{legislatorId:mn.l,lrlId:'15301',memberName:'Paul Anderson',asOf,maxRecent:500});
      return {page,batch,profile};
    };
    await vote('event-created-late',early,late);
    await vote('foreign-bill',early,early,tx.b);
    await vote('foreign-session',early,early,mn.b,tx.s);
    await vote('foreign-chamber',early,early,mn.b,mn.s,tx.c);
    for (const zone of ['UTC','America/Chicago']) {
      for (const asOf of [april,late,'2025-04-01T02:00:00.001Z','2027-01-01']) {
        const {page,batch,profile}=await counts(zone,good,asOf);
        const expected = Date.parse(asOf) > Date.parse(late) ? 2 : 0;
        assert.equal(batch?.canonicalDbCount,expected);
        assert.equal(profile.canonicalDbCount,expected);
        assert.equal(page.items.filter(r=>r.origin==='canonical_db').length,expected);
        assert.deepEqual(page.items,profile.recentRecords);
        assert.deepEqual(batch?.items.map(r=>r.key),page.items.map(r=>r.key));
        assert.ok(page.items.every(r=>r.usableAfter && Date.parse(r.usableAfter)<Date.parse(asOf)));
        const api = filterUnifiedMinnesotaEvidence(profile.recentRecords,{pageSize:100});
        for (const read of [loadQuickRuntimeUnifiedEvidencePage,loadQuickShadowUnifiedEvidencePage,loadDeepRuntimeUnifiedEvidencePage]) {
          const runtime=await read({jurisdiction:'us-mn',membershipId:good,asOf,limit:100},db);
          assert.equal(runtime.servesProbabilityWeights,false);
          assert.deepEqual(runtime.items,api.rows);
        }
      }
      const mixed=await counts(zone,bad,'2027-01-01');
      assert.equal(mixed.page.total,0);
      assert.equal(mixed.batch,undefined);
    }
    const narrow=await loadMinnesotaUnifiedMemberEvidence(db,{legislatorId:mn.l,lrlId:'15301',asOf:'2025-04-02',limit:1});
    assert.equal(narrow.canonicalDbCount,2);
    assert.equal(narrow.truncated,true);
    const wrongPerson=await loadMinnesotaUnifiedMemberEvidence(db,{legislatorId:tx.l,lrlId:'15301',asOf:'2027-01-01'});
    assert.equal(wrongPerson.total,0);

    // A real day, chamber and tally are required. Changing only tally or host
    // must revoke the historical override and restore the observation clocks.
    const proof=journals.documents.find(d=>d.chamber==='house' && d.day==='2021-01-28')!;
    const session=await id(`INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on)
      VALUES ($1,'2021-2022','Fixture','2021-01-01','2022-12-31')
      ON CONFLICT (jurisdiction_id,slug) DO UPDATE SET slug=EXCLUDED.slug`,[mn.j]);
    const previous=await member(mn.l,session,mn.c);
    const officialBill=await id(`INSERT INTO bills(session_id,originating_chamber_id,identifier,title)
      VALUES ($1,$2,'SF26','Fixture') ON CONFLICT (session_id,identifier) DO UPDATE SET title=EXCLUDED.title`,[session,mn.c]);
    const doc=await id(`INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256,fetched_at,metadata)
        VALUES($1,$2,$3,'house_vote_detail','https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=SF0026',$4,'2026-12-01','{"sourceSystem":"mn_house_chamber_voting"}')`,[mn.j,session,mn.c,tag.replaceAll('-','').repeat(2)]);
    const event=await id(`INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,journal_page,yea_count,nay_count,other_count,passed,is_passage,metadata)
        VALUES($1,$2,$5,$3,$4,'passage','Passage','2021-01-28','249',127,3,0,true,true,'{"sourceSystem":"mn_house_chamber_voting"}')`,[session,mn.c,doc,tag,officialBill]);
    await id(`INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice,source_ordinal)
        VALUES ($1,$2,'Paul Anderson','paul anderson','yea',1)`, [event,previous]);
    assert.equal((await counts('America/Chicago',good,proof.publicBy)).profile.canonicalDbCount,0);
    const restored=await counts('UTC',good,april);
    const row=restored.page.items.find(r=>r.origin==='canonical_db')!;
    assert.equal(restored.batch?.canonicalDbCount,1);
    assert.equal(row.sourceUrl,proof.url);
    assert.equal(row.sourceSha256,proof.sha);
    assert.equal(Date.parse(row.usableAfter!),Date.parse(proof.publicBy));
    await db.query('UPDATE vote_events SET yea_count=126 WHERE id=$1',[event]);
    assert.equal((await counts('UTC',good,april)).profile.canonicalDbCount,0);
    await db.query('UPDATE vote_events SET yea_count=127 WHERE id=$1',[event]);
    await db.query("UPDATE source_documents SET source_url='https://example.org/invalid' WHERE id=$1",[doc]);
    assert.equal((await counts('UTC',good,april)).profile.canonicalDbCount,0);
    // An older bill must stay searchable beyond both profile preview limits.
    await db.query("UPDATE source_documents SET source_url='https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=SF0026' WHERE id=$1",[doc]);
    await db.query(`WITH more AS (
      INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,
        occurred_on,yea_count,nay_count,other_count,passed,is_passage,created_at)
      SELECT session_id,chamber_id,bill_id,source_document_id,'bulk-'||n,vote_kind,'Bulk '||n,
        occurred_on,yea_count,nay_count,other_count,passed,is_passage,created_at
      FROM vote_events CROSS JOIN generate_series(1,1050) n
      WHERE session_id=$1 AND external_key='event-created-late' RETURNING id
    ) INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice,source_ordinal,created_at)
      SELECT id,$2,'Paul Anderson','paul anderson','yea',1,'2025-03-02T00:00:00Z' FROM more`, [mn.s,good]);
    const complete=await loadMinnesotaUnifiedMemberEvidence(db,{
      legislatorId:mn.l,lrlId:'15301',asOf:'2025-04-02',completeLedger:true,
    });
    assert.equal(complete.canonicalDbCount,1053);
    assert.equal(complete.truncated,false);
    const old=filterUnifiedMinnesotaEvidence(complete.recentRecords,{query:'SF 26',origin:'canonical_db'});
    assert.equal(old.total,1);
    assert.deepEqual(old.rows,[row]);
    const runtime=await queryMinnesotaUnifiedForecastEvidence(db,{
      membershipId:good,asOf:'2025-04-02',family:'floor_vote',billIdentifier:'SF 26',
    });
    assert.deepEqual(runtime.items,old.rows);
  } finally {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  }
});

test('All nine amendment sheets and 2,791 collector ballots reconcile per page and LRL identity',()=>{
  assert.equal(archive.verifiedRolls.reduce((n,r)=>n+r.ballots.length,0),2791);
  assert.equal(reconciledHouseRolls.length,177);
  const ballots = new Map<string,Map<string,string|null>>();
  for (const roll of reconciledHouseRolls) {
    const bill=readVerifiedMinnesotaBillReceipts(roll.billIdentifiers[0] ?? "",{sessionSlug:roll.session});
    if (roll.billIdentifiers.length) assert.ok(bill.houseCommitteeRolls.some(r=>r.rollKey===roll.rollKey));
    for (const b of roll.ballots) {
      if (!ballots.has(b.lrlId)) {
        const rows=readVerifiedMinnesotaReceiptBridge(b.lrlId).filter(r=>r.key.startsWith('receipt:mn-house-cmte-rollcall:'));
        assert.ok(rows.every(r=>r.usableAfter));
        const links=new Map(rows.map(r=>[r.sourceUrl,r.choice]));
        assert.equal(links.size,rows.length);
        ballots.set(b.lrlId,links);
      }
      assert.equal(ballots.get(b.lrlId)!.get(roll.sourceUrl+'#page='+roll.pdfPage),['yea','nay'].includes(b.choice)?b.choice:'other');
    }
  }
  assert.equal([...ballots.values()].reduce((n,m)=>n+m.size,0),2822);
  for (const q of pilot.questions) {
    const sheet=pilot.sources[q.sourceLocators.originalRollSheet as keyof typeof pilot.sources];
    const url=sheet.url+'#page='+q.sourceLocators.originalRollSheetPdfPage;
    for (const b of q.ballot) {
      assert.equal(ballots.get(b.lrlId)?.get(url),b.choice==='yea'||b.choice==='nay'?b.choice:undefined);
    }
    if (q.bill==='HF4449') {
      assert.ok(ballots.get('15610')?.has(url));
      assert.ok(!ballots.get('15301')?.has(url));
    }
  }
});

test('Every projected committee has exact per-dataset receipts and point-in-time finance',()=>{
  const seats=previewRoster();
  assert.equal(seats.length,201);
  const registrations=new Set<string>();
  const finance=[0,0,0];
  for (const seat of seats) {
    const rows=readVerifiedMinnesotaReceiptBridge(seat.lrlId,{memberName:seat.name});
    const current=rows.filter(r=>r.key.startsWith('receipt:cfb-2025-26:'));
    assert.ok(current.length>=2);
    registrations.add(current[0].key.split(':')[2]);
    for (const row of current) {
      const key=row.key.split(':').at(-1) as 'contributions'|'expenditures'|'independentExpenditures';
      assert.equal(row.sourceUrl,snapshot.provenance[key].url);
      assert.equal(row.sourceSha256,snapshot.provenance[key].contentSha256);
    }
    for (const [i,asOf] of ['2023-04-01','2024-04-01','2025-04-01'].entries()) {
      const old=readVerifiedMinnesotaReceiptBridge(seat.lrlId,{memberName:seat.name,asOf});
      assert.ok(old.every(r=>r.usableAfter && Date.parse(r.usableAfter)<Date.parse(asOf)));
      const reports=old.filter(r=>r.family==='campaign_finance');
      assert.ok(reports.every(r=>r.sourceUrl.startsWith('https://web.archive.org/web/')));
      finance[i]+=reports.length;
    }
  }
  assert.equal(registrations.size,201);
  assert.deepEqual(finance,[79,295,758]);
});

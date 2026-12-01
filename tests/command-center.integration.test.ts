import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { ACTIVITY_SQL, COMPOSITION_SQL, CURRENT_SESSION_SQL, FRESHNESS_SQL } from '../src/dashboard/command-center-sql.js';
import { chamberComposition, storedSessionState, type ChamberPartyCount, type StoredSession } from '../src/dashboard/command-center-model.js';

const url = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('command center SQL separates current records from future/historical data on disposable PostgreSQL', {skip: !url}, async () => {
  if (!['localhost','127.0.0.1'].includes(new URL(url!).hostname)) throw new Error('Requires disposable local PostgreSQL');
  const pool = new Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const suffix = process.pid + '-' + Date.now();
    async function id(statement: string, values: unknown[]) {
      return (await client.query<{id: string}>(statement, values)).rows[0].id;
    }
    const jurisdiction = await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US') ON CONFLICT(slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id", []);
    // The local test transaction never activates or edits production records.
    await client.query('UPDATE legislative_sessions SET is_current=false WHERE jurisdiction_id=$1', [jurisdiction]);
    const chamber = await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'house','House','lower') ON CONFLICT(jurisdiction_id,slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id",[jurisdiction]);
    async function session(tag: string, starts: number, ends: number, current: boolean) {
      return id('INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on,is_current) VALUES($1,$2,$2,current_date+$3::int,current_date+$4::int,$5) RETURNING id',[jurisdiction,tag+'-'+suffix,starts,ends,current]);
    }
    const current = await session('command-center-current',-30,30,true);
    const future = await session('command-center-future',100,200,false);
    const past = await session('command-center-past',-200,-100,false);
    const currentRows = (await client.query<StoredSession>(CURRENT_SESSION_SQL)).rows;
    assert.equal(currentRows.length,1);
    assert.equal(currentRows[0].id,current);
    assert.equal(storedSessionState(currentRows[0]),'current-range');

    async function member(tag:string, sessionId:string, starts:number, ends:number) {
      const person = await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,$2,$2) RETURNING id",[jurisdiction,tag+'-'+suffix]);
      await client.query("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title,starts_on,ends_on) VALUES($1,$2,$3,'1A','DFL','Member',current_date+$4::int,current_date+$5::int)",[sessionId,chamber,person,starts,ends]);
    }
    await member('active',current,-10,10);
    await member('future-within-current',current,5,20);
    await member('expired-within-current',current,-20,-1);
    await member('future-session',future,110,190);
    await member('past-session',past,-190,-110);
    const counts = (await client.query<ChamberPartyCount>(COMPOSITION_SQL,[current])).rows;
    assert.equal(chamberComposition(counts)[0].total,1);
    assert.equal(chamberComposition(counts)[1].total,0);
    assert.deepEqual((await client.query(COMPOSITION_SQL,[future])).rows,[]);

    const sourceUrl = 'https://example.invalid/command-center/'+suffix;
    const source = await id("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256) VALUES($1,$2,$3,'test',$4,repeat('a',64)) RETURNING id",[jurisdiction,current,chamber,sourceUrl]);
    async function bill(tag:string, sessionId:string, days:number) {
      return id("INSERT INTO bills(session_id,originating_chamber_id,identifier,title,status,source_url,latest_action_at) VALUES($1,$2,$3,$3,'recorded',$4,now()+($5::int*interval '1 day')) RETURNING id",[sessionId,chamber,tag+'-'+suffix,sourceUrl,days]);
    }
    const recordedBill = await bill('recorded-bill',current,-1);
    await bill('future-action',current,5);
    await bill('historic-bill',past,-150);
    async function vote(tag:string, days:number) {
      return id("INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,passed) VALUES($1,$2,$3,$4,$5,'passage',$5,current_date+$6::int,5,3,true) RETURNING id",[current,chamber,recordedBill,source,tag+'-'+suffix,days]);
    }
    const recordedVote = await vote('recorded-vote',-2);
    await vote('future-vote',5);
    const events = (await client.query<{id:string;kind:string;bill_id:string;source_url:string;bill_status:string}>(ACTIVITY_SQL,[current])).rows;
    assert.deepEqual(events.map(row=>row.kind),['bill-action','vote']);
    assert.deepEqual(events.map(row=>row.id),[recordedBill,recordedVote]);
    assert.ok(events.every(row=>row.bill_id===recordedBill && row.source_url===sourceUrl && row.bill_status==='recorded'));
    const freshness = (await client.query<{latest_source_at: string|null}>(FRESHNESS_SQL,[current])).rows[0];
    assert.ok(freshness.latest_source_at);
    assert.equal((await client.query<{latest_source_at:string|null}>(FRESHNESS_SQL,[future])).rows[0].latest_source_at,null);
    await client.query('UPDATE legislative_sessions SET is_current=true WHERE id=$1',[future]);
    assert.equal((await client.query(CURRENT_SESSION_SQL)).rows.length,2);
    assert.deepEqual((await client.query(COMPOSITION_SQL,[future])).rows,[]);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { VOTING_RECORD_SQL, VOTING_TERMS_SQL, partyComparison, type VotingRecordRow, type VotingTerm } from '../src/legislators/voting-record.js';

const integrationUrl = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('vote record SQL isolates membership/chamber, deduplicates aliases and excludes conflicting peers', { skip: !integrationUrl }, async () => {
  if (!['localhost', '127.0.0.1'].includes(new URL(integrationUrl!).hostname)) throw new Error('Requires disposable local PostgreSQL');
  const pool = new Pool({ connectionString: integrationUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    async function id(sql: string, args: unknown[]) {
      return (await client.query<{ id: string }>(sql, args)).rows[0].id;
    }
    const jurisdiction = await id("INSERT INTO jurisdictions (slug,name,country_code) VALUES ($1,'Synthetic','US') RETURNING id", ['profile-record-' + process.pid + '-' + Date.now()]);
    const session = await id("INSERT INTO legislative_sessions (jurisdiction_id,slug,name) VALUES ($1,'one','Synthetic term') RETURNING id", [jurisdiction]);
    const next = await id("INSERT INTO legislative_sessions (jurisdiction_id,slug,name) VALUES ($1,'two','Empty term') RETURNING id", [jurisdiction]);
    const house = await id("INSERT INTO chambers (jurisdiction_id,slug,name,kind) VALUES ($1,'house','House','lower') RETURNING id", [jurisdiction]);
    const senate = await id("INSERT INTO chambers (jurisdiction_id,slug,name,kind) VALUES ($1,'senate','Senate','upper') RETURNING id", [jurisdiction]);
    async function member(n: string, party: string, chamber = house) {
      const legislator = await id("INSERT INTO legislators (jurisdiction_id,external_key,name,normalized_name) VALUES ($1,$2,$2,$2) RETURNING id", [jurisdiction,n]);
      const membership = await id("INSERT INTO memberships (session_id,chamber_id,legislator_id,district,party,title) VALUES ($1,$2,$3,$4,$5,'Member') RETURNING id", [session,chamber,legislator,n,party]);
      return { legislator, membership };
    }
    const subject = await member('subject','DFL');
    await id("INSERT INTO memberships (session_id,chamber_id,legislator_id,district,party,title) VALUES ($1,$2,$3,'1','DFL','Member') RETURNING id", [next,house,subject.legislator]);
    const p1 = await member('p1','DFL');
    const p2 = await member('p2','DFL');
    const p3 = await member('p3','DFL');
    const p4 = await member('p4','DFL');
    const cross = await member('cross','Republican');
    const wrongChamber = await member('wrong','DFL',senate);
    const source = await id("INSERT INTO source_documents (jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256) VALUES ($1,$2,$3,'synthetic',$4,$5) RETURNING id", [jurisdiction,session,house,'https://example.org/' + jurisdiction,'synthetic']);
    async function event(n: string, passage: boolean) {
      return id("INSERT INTO vote_events (session_id,chamber_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,is_passage) VALUES ($1,$2,$3,$4,$5,'Synthetic question','2025-05-03',4,4,$6) RETURNING id", [session,house,source,n,passage?'passage':'amendment',passage]);
    }
    const one = await event('one',true);
    const two = await event('two',false);
    async function ballot(eventId: string, membership: string | null, name: string, choice: string) {
      await client.query("INSERT INTO member_votes (vote_event_id,membership_id,source_member_name,normalized_member_name,choice) VALUES ($1,$2,$3,$3,$4)", [eventId,membership,name,choice]);
    }
    await ballot(one,subject.membership,'subject','yea');
    await ballot(one,subject.membership,'subject alias','yea');
    await ballot(one,p1.membership,'p1','nay');
    await ballot(one,p1.membership,'p1 alias','nay');
    await ballot(one,p2.membership,'p2','nay');
    await ballot(one,p3.membership,'p3','nay');
    await ballot(one,p4.membership,'p4','yea');
    await ballot(one,p4.membership,'p4 alias','nay');
    await ballot(one,cross.membership,'cross','yea');
    await ballot(one,wrongChamber.membership,'wrong','yea');
    await ballot(one,null,'unlinked','yea');
    await ballot(two,subject.membership,'subject','yea');
    await ballot(two,subject.membership,'subject alias','nay');
    const terms = (await client.query<VotingTerm>(VOTING_TERMS_SQL,[subject.legislator])).rows;
    const records = (await client.query<VotingRecordRow>(VOTING_RECORD_SQL,[subject.legislator])).rows;
    assert.equal(terms.length,2);
    assert.equal(records.length,2);
    const a = records.find((r) => r.vote_event_id === one)!;
    const b = records.find((r) => r.vote_event_id === two)!;
    assert.equal(a.choice,'yea');
    assert.deepEqual([a.party_yea,a.party_nay,a.peer_yea,a.peer_nay],[0,3,1,3]);
    assert.equal(partyComparison(a),'departure');
    assert.equal(a.identifier,null);
    assert.equal(a.source_url,'https://example.org/' + jurisdiction);
    assert.equal(b.choice,null);
    assert.equal(partyComparison(b),'unavailable');
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {ACCEPTED_COMMITTEE_SQL,RAW_COMMITTEE_SQL,type CommitteeRecord} from '../src/legislators/committee-record.js';
const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('committee ledger binds exact member, chamber, session and source and keeps raw votes separate',{skip:!url},async()=>{
  if(!['localhost','127.0.0.1'].includes(new URL(url!).hostname))throw Error('Requires disposable local PostgreSQL');
  const pool=new Pool({connectionString:url,max:1}),client=await pool.connect();
  try{
    await client.query('BEGIN');
    async function id(sql:string,args:unknown[]){return (await client.query<{id:string}>(sql,args)).rows[0].id;}
    const j=await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES($1,'Synthetic','US') RETURNING id",['committee-'+process.pid+'-'+Date.now()]);
    const s=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,'one','Synthetic term') RETURNING id",[j]);
    const otherSession=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,'other','Other term') RETURNING id",[j]);
    const c=await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'senate','Senate','upper') RETURNING id",[j]);
    const l=await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,'subject','Subject','subject') RETURNING id",[j]);
    const m=await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1','DFL','Member') RETURNING id",[s,c,l]);
    const m2=await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'2','DFL','Member') RETURNING id",[otherSession,c,l]);
    async function source(kind:string,suffix:string,metadata:unknown){
      return id("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING id",[j,s,c,kind,'https://example.org/'+j+'/'+suffix,'synthetic-'+suffix,JSON.stringify(metadata)]);
    }
    const accepted=await source('senate_committee_minutes','accepted',{committeeName:'Education'});
    const floor=await source('synthetic','floor',{});
    async function event(src:string,key:string,session=s){
      return id("INSERT INTO vote_events(session_id,chamber_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,is_passage) VALUES($1,$2,$3,$4,'amendment','Question','2025-03-04',4,2,false) RETURNING id",[session,c,src,key]);
    }
    const e=await event(accepted,'one'),f=await event(floor,'floor'),bad=await event(accepted,'wrong-session',otherSession);
    for(const [eventId,membership,name,choice] of [[e,m,'Subject','yea'],[e,m,'Alias','yea'],[f,m,'Subject','nay'],[bad,m2,'Subject','nay']]){
      await client.query("INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice) VALUES($1,$2,$3,$3,$4)",[eventId,membership,name,choice]);
    }
    const raw=await source('senate_committee_minutes_html','raw',{rawPrepassageVotes:{sourceType:'mn_senate_committee_minutes_html',sessionSlug:'one',sourceDate:'2025-03-04',hearing:{committeeName:'Education'},records:[{ordinal:1,venue:'committee',billIdentifier:'SF 23',voteKind:'amendment',method:'roll_call',yeaCount:4,nayCount:2,namesMatchTally:false,motionText:'Question',memberVotes:[{name:'Subject',choice:'yea'},{name:'Subject alias',choice:'nay'}]},{ordinal:2,venue:'floor',method:'roll_call',memberVotes:[{name:'Subject',choice:'yea'}]}]}});
    // The current raw view joins on exact printed_name as well as ordinal.
    // First demonstrate that a stale crosswalk cannot manufacture a conflict.
    for(const [ordinal,index,member] of [[1,0,m],[1,1,m],[2,0,m]]){
      await client.query("INSERT INTO senate_raw_vote_member_mentions(source_document_id,record_ordinal,name_ordinal,role,printed_name,membership_id,match_method) VALUES($1,$2,$3,'voter','Subject',$4,'exact')",[raw,ordinal,index,member]);
    }
    const stale=(await client.query<CommitteeRecord>(RAW_COMMITTEE_SQL,[l])).rows;
    assert.equal(stale.length,1);
    assert.equal(stale[0].choice,'yea');
    // Correct the synthetic alias crosswalk, then confirm the conflicting
    // explicitly linked source choices are withheld instead of guessed.
    await client.query("UPDATE senate_raw_vote_member_mentions SET printed_name='Subject alias' WHERE source_document_id=$1 AND record_ordinal=1 AND name_ordinal=1 AND role='voter'",[raw]);
    const rows=(await client.query<CommitteeRecord>(ACCEPTED_COMMITTEE_SQL,[l])).rows;
    assert.equal(rows.length,1);assert.equal(rows[0].record_key,e);assert.equal(rows[0].committee,'Education');assert.equal(rows[0].choice,'yea');
    const observations=(await client.query<CommitteeRecord>(RAW_COMMITTEE_SQL,[l])).rows;
    assert.equal(observations.length,1);assert.equal(observations[0].choice,null);assert.equal(observations[0].names_match_tally,false);assert.equal(observations[0].bill_identifier,'SF 23');
  }finally{await client.query('ROLLBACK');client.release();await pool.end();}
});

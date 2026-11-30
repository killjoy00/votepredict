import test from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {SHARED_VOTES_SQL,type SharedVote} from '../src/legislators/comparison.js';
const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('comparison SQL uses exact vote events and excludes wrong session/chamber and conflicting choices',{skip:!url},async()=>{
  if(!['localhost','127.0.0.1'].includes(new URL(url!).hostname))throw Error('Requires disposable local PostgreSQL');
  const pool=new Pool({connectionString:url,max:1}),client=await pool.connect();
  try{
    await client.query('BEGIN');
    async function id(sql:string,args:unknown[]){return (await client.query<{id:string}>(sql,args)).rows[0].id;}
    // Reuse the migrated Minnesota jurisdiction when it exists; the
    // fixture uses unique term, identity and source keys and rolls back.
    const found=(await client.query<{id:string}>("SELECT id FROM jurisdictions WHERE slug='us-mn'")).rows[0];
    const j=found?.id??await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Synthetic Minnesota','US') RETURNING id",[]);
    const stamp=process.pid+'-'+Date.now();
    const s=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,$2,'Synthetic comparison term') RETURNING id",[j,'compare-'+stamp]);
    const s2=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,$2,'Other term') RETURNING id",[j,'other-'+stamp]);
    const c=await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,$2,'Synthetic comparison chamber','upper') RETURNING id",[j,'compare-'+stamp]);
    async function member(key:string,session:string){
      const l=await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,$2,$2) RETURNING id",[j,key+stamp]);
      const m=await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1','DFL','Member') RETURNING id",[session,c,l]);
      return {l,m};
    }
    const a=await member('first-',s),b=await member('second-',s);
    const other=await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1','DFL','Member') RETURNING id",[s2,c,b.l]);
    const sd=await id("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256) VALUES($1,$2,$3,'synthetic',$4,$5) RETURNING id",[j,s,c,'https://example.org/'+stamp,'compare-'+stamp]);
    async function event(key:string){
      return id("INSERT INTO vote_events(session_id,chamber_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,is_passage) VALUES($1,$2,$3,$4,'amendment','Synthetic question','2025-03-04',4,2,false) RETURNING id",[s,c,sd,key]);
    }
    const one=await event('one'),two=await event('two'),three=await event('three');
    for(const [v,m,name,choice] of [[one,a.m,'First','yea'],[one,a.m,'First alias','yea'],[one,b.m,'Second','nay'],[two,a.m,'First','yea'],[two,other,'Second wrong term','nay'],[three,a.m,'First','yea'],[three,b.m,'Second','yea'],[three,b.m,'Second alias','nay']]){
      await client.query("INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice) VALUES($1,$2,$3,$3,$4)",[v,m,name,choice]);
    }
    const rows=(await client.query<SharedVote>(SHARED_VOTES_SQL,[a.l,b.l])).rows;
    assert.equal(rows.length,2);
    assert.equal(rows.find(r=>r.event_id===one)?.left_choice,'yea');
    assert.equal(rows.find(r=>r.event_id===one)?.right_choice,'nay');
    assert.equal(rows.find(r=>r.event_id===three)?.right_choice,null);
    assert.equal((await client.query(SHARED_VOTES_SQL,[a.l,a.l])).rows.length,0);
  }finally{await client.query('ROLLBACK');client.release();await pool.end();}
});

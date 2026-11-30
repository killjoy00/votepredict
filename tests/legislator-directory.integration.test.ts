import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { DIRECTORY_SQL,type DirectoryMembership } from '../src/legislators/directory.js';
const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('directory SQL separates active, historical, future and uncertain records without activating any roster',{skip:!url},async()=>{
  if(!['localhost','127.0.0.1'].includes(new URL(url!).hostname))throw new Error('Requires disposable local PostgreSQL');
  const pool=new Pool({connectionString:url,max:1});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    async function id(sql:string,args:unknown[]){return (await client.query<{id:string}>(sql,args)).rows[0].id;}
    // Use the actual Minnesota jurisdiction if a previous rehearsal inserted it.
    const j=(await client.query<{id:string}>("INSERT INTO jurisdictions(slug,name,country_code) VALUES('us-mn','Minnesota','US') ON CONFLICT(slug) DO UPDATE SET slug=EXCLUDED.slug RETURNING id")).rows[0].id;
    const suffix=process.pid+'-'+Date.now();
    const chamber=await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,$2,'Synthetic House','lower') RETURNING id",[j,'directory-test-'+suffix]);
    const legislator=await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,'Synthetic Directory','synthetic directory') RETURNING id",[j,'directory-'+suffix]);
    async function session(tag:string,starts:string,ends:string,current:boolean){
      return id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on,is_current) VALUES($1,$2,$2,current_date+$3::int,current_date+$4::int,$5) RETURNING id",[j,tag+'-'+suffix,starts,ends,current]);
    }
    const current=await session('current','-20','20',true);
    const past=await session('past','-200','-100',false);
    const future=await session('future','100','200',false);
    const uncertain=await session('uncertain','-10','10',false);
    const ids:string[]=[];
    for(const s of [current,past,future,uncertain])ids.push(await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1A','DFL','Member') RETURNING id",[s,chamber,legislator]));
    const result=(await client.query<DirectoryMembership>(DIRECTORY_SQL)).rows.filter(r=>r.legislator_id===legislator);
    assert.equal(result.length,4);
    assert.deepEqual(ids.map(i=>result.find(r=>r.membership_id===i)?.status),['current','historical','future','non-current']);
    const roster=(await client.query<{is_current:boolean}>('SELECT is_current FROM legislative_sessions WHERE id=$1',[future])).rows[0];
    assert.equal(roster.is_current,false);
  }finally{
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});

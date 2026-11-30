import test from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {MEMBER_ACCURACY_SQL,accuracySummary,type AccuracyRow} from '../src/legislators/forecast-accuracy.js';
const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('member accuracy selects one latest owner-scoped revision before vote date, ignores later writes and wrong target',{skip:!url},async()=>{
  if(!['localhost','127.0.0.1'].includes(new URL(url!).hostname))throw Error('Requires disposable local PostgreSQL');
  const pool=new Pool({connectionString:url,max:1}),client=await pool.connect();
  try{
    await client.query('BEGIN');
    async function id(sql:string,args:unknown[]){return (await client.query<{id:string}>(sql,args)).rows[0].id;}
    const stamp=process.pid+'-'+Date.now(),owner='accuracy-'+stamp;
    const j=await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES($1,'Synthetic','US') RETURNING id",['accuracy-'+stamp]);
    const s=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,'one','Synthetic term') RETURNING id",[j]);
    const c=await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'house','House','lower') RETURNING id",[j]);
    const l=await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,'subject','Subject','subject') RETURNING id",[j]);
    const m=await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1','DFL','Member') RETURNING id",[s,c,l]);
    const source='https://example.org/'+stamp;
    const bill=await id("INSERT INTO bills(session_id,originating_chamber_id,identifier,title,source_url) VALUES($1,$2,'HF 1','Synthetic',$3) RETURNING id",[s,c,source]);
    const sd=await id("INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,content_sha256) VALUES($1,$2,$3,'synthetic',$4,'synthetic') RETURNING id",[j,s,c,source]);
    const vote=await id("INSERT INTO vote_events(session_id,chamber_id,source_document_id,bill_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,is_passage) VALUES($1,$2,$3,$4,'one','passage','Question','2025-03-04',4,2,true) RETURNING id",[s,c,sd,bill]);
    await client.query("INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice) VALUES($1,$2,'Subject','subject','yea'),($1,$2,'Alias','alias','yea')",[vote,m]);
    async function forecast(who:string,kind='house_floor_passage'){
      const f=await id("INSERT INTO forecasts(owner_user_id,target_type,bill_id,target_chamber_id,session_id,target_kind,created_at) VALUES($1,'bill',$2,$3,$4,$5,'2025-02-01T00:00:00Z') RETURNING id",[who,bill,c,s,kind]);
      await client.query("INSERT INTO forecast_resolutions(forecast_id,vote_event_id) VALUES($1,$2)",[f,vote]);return f;
    }
    async function revision(f:string,n:number,mode:string,generated:string,created:string,probability:number,predictionCreated:string){
      const r=await id("INSERT INTO forecast_revisions(forecast_id,revision_number,research_mode,generated_at,created_at,model_version) VALUES($1,$2,$3,$4,$5,'synthetic') RETURNING id",[f,n,mode,generated,created]);
      await client.query("INSERT INTO forecast_member_predictions(revision_id,membership_id,yes_probability,probability_low,probability_high,evidence_quality,created_at) VALUES($1,$2,$3,$3,$3,'medium',$4)",[r,m,probability,predictionCreated]);return r;
    }
    const f=await forecast(owner);
    await revision(f,1,'quick','2025-03-01T01:00:00Z','2025-03-01T01:00:00Z',0.1,'2025-03-01T01:00:00Z');
    const selected=await revision(f,2,'quick','2025-03-03T01:00:00Z','2025-03-03T01:00:00Z',0.8,'2025-03-03T01:00:00Z');
    await revision(f,3,'quick','2025-03-04T01:00:00Z','2025-03-04T01:00:00Z',0.2,'2025-03-04T01:00:00Z');
    await revision(f,4,'quick','2025-03-03T02:00:00Z','2025-03-05T01:00:00Z',0.3,'2025-03-05T01:00:00Z');
    await revision(f,5,'deep','2025-03-03T02:00:00Z','2025-03-03T02:00:00Z',0.9,'2025-03-04T01:00:00Z');
    const wrong=await forecast(owner,'committee_passage');
    await revision(wrong,1,'quick','2025-03-03T03:00:00Z','2025-03-03T03:00:00Z',0.4,'2025-03-03T03:00:00Z');
    const unrelated=await forecast(owner+'-other');
    await revision(unrelated,1,'quick','2025-03-03T04:00:00Z','2025-03-03T04:00:00Z',0.5,'2025-03-03T04:00:00Z');
    const rows=(await client.query<AccuracyRow>(MEMBER_ACCURACY_SQL,[l,owner])).rows;
    assert.equal(rows.length,2);
    const quick=rows.find(r=>r.research_mode==='quick')!,deep=rows.find(r=>r.research_mode==='deep')!;
    assert.equal(quick.revision_id,selected);assert.equal(quick.yes_probability,0.8);assert.equal(quick.actual_choice,'yea');
    assert.equal(deep.prediction_present,false);assert.equal(deep.yes_probability,null);
    assert.equal(accuracySummary([quick]).accuracy,1);
    assert.equal(accuracySummary([deep]).n,0);
  }finally{await client.query('ROLLBACK');client.release();await pool.end();}
});

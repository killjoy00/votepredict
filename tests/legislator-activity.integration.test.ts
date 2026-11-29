import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { ACTIVITY_TERMS_SQL, AUTHOR_RECEIPTS_SQL, ROLE_OBSERVATIONS_SQL, groupAuthorship, summarizeActivity, type ActivityTerm, type AuthorReceipt, type RoleObservation } from '../src/legislators/activity.js';

const integrationUrl=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
test('activity reads exact linked receipts, not guessed people, companion passage or inferred role tenure',{skip:!integrationUrl},async()=>{
  if(!['localhost','127.0.0.1'].includes(new URL(integrationUrl!).hostname)) throw new Error('Requires disposable local PostgreSQL');
  const pool=new Pool({connectionString:integrationUrl,max:1});
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    async function id(sql:string,args:unknown[]) {return (await client.query<{id:string}>(sql,args)).rows[0].id;}
    const j=await id("INSERT INTO jurisdictions(slug,name,country_code) VALUES($1,'Synthetic','US') RETURNING id",['activity-'+process.pid+'-'+Date.now()]);
    const s=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,'one','Synthetic term') RETURNING id",[j]);
    const old=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name) VALUES($1,'old','Other term') RETURNING id",[j]);
    const senate=await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'senate','Senate','upper') RETURNING id",[j]);
    const house=await id("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'house','House','lower') RETURNING id",[j]);
    async function member(name:string,chamber=senate,session=s) {
      const legislator=await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,$2,$2) RETURNING id",[j,name]);
      const membership=await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1','DFL','Member') RETURNING id",[session,chamber,legislator]);
      return {legislator,membership};
    }
    const subject=await member('subject');
    const other=await member('other');
    const lower=await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1A','DFL','Member') RETURNING id",[old,house,subject.legislator]);
    const source='https://example.org/'+j;
    const author={status:'resolved',membershipId:subject.membership,legislatorId:subject.legislator,rawName:'subject',method:'exact'};
    const unlinked={...author,status:'ambiguous'};
    const mismatched={...author,legislatorId:other.legislator};
    const metadata={revisorAuthorship:{parserVersion:'revisor-authorship-v3',chamber:'senate',sourceUrl:source,currentAuthors:[author,unlinked,mismatched],actions:[{operation:'strike',occurredOn:'2025-02-01',chiefAuthor:true,description:'Recorded change',authors:[author]}]}};
    async function bill(identifier:string,session:string,chamber:string,meta:unknown) {
      return id("INSERT INTO bills(session_id,originating_chamber_id,identifier,title,source_url,metadata) VALUES($1,$2,$3,'Education',$4,$5::jsonb) RETURNING id",[session,chamber,identifier,source,JSON.stringify(meta)]);
    }
    const b=await bill('SF 123',s,senate,metadata);
    const bOld=await bill('SF 123',old,senate,metadata);
    const bHouse=await bill('HF 1',old,house,{revisorAuthorship:{...metadata.revisorAuthorship,chamber:'house',currentAuthors:[{...author,membershipId:lower}],actions:[]}});
    await client.query("INSERT INTO senate_bill_authors(bill_id,session_id,chamber,name_raw,author_key,membership_id,match_method,role,source,source_url) VALUES($1,$2,'senate','subject','subject',$3,'exact','chief','journal',$4)",[b,s,subject.membership,source]);
    await client.query("INSERT INTO senate_bill_authors(bill_id,session_id,chamber,name_raw,author_key,membership_id,match_method,role,source,source_url) VALUES($1,$2,'senate','other','other',$3,'exact','chief','journal',$4)",[bOld,old,subject.membership,source]);
    const doc=await id("INSERT INTO source_documents(jurisdiction_id,source_kind,source_url,content_sha256) VALUES($1,'synthetic',$2,'synthetic') RETURNING id",[j,source]);
    await client.query("INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,is_passage,passed) VALUES($1,$2,$3,$4,'one','passage','Passage','2025-05-01',9,1,true,true)",[s,house,b,doc]);
    await client.query("INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,is_passage,passed) VALUES($1,$2,$3,$4,'two','passage','Passage','2025-05-01',9,1,true,true)",[old,house,bHouse,doc]);
    const snapshot=await id("INSERT INTO senate_role_source_snapshots(session_id,source_url,fetched_at,source_session,content_type,raw_content,content_sha256) VALUES($1,$2,'2025-05-01T00:00:00Z','one','text/html','source','hash') RETURNING id",[s,source]);
    await client.query("INSERT INTO senate_role_observations(session_id,source_snapshot_id,source_ordinal,membership_id,senator_name,role,committee,source_url,fetched_at,source_session,raw_content) VALUES($1,$2,1,$3,'subject','chair','Education',$4,'2025-05-01T00:00:00Z','one','source'),($1,$2,2,$3,'subject','chair','Education',$4,'2025-05-02T00:00:00Z','one','source'),($1,$2,3,$5,'other','member','Health',$4,'2025-05-01T00:00:00Z','one','source')",[s,snapshot,subject.membership,source,other.membership]);
    const terms=(await client.query<ActivityTerm>(ACTIVITY_TERMS_SQL,[subject.legislator])).rows;
    const receipts=(await client.query<AuthorReceipt>(AUTHOR_RECEIPTS_SQL,[subject.legislator])).rows;
    const roles=(await client.query<RoleObservation>(ROLE_OBSERVATIONS_SQL,[subject.legislator])).rows;
    assert.equal(terms.length,2);
    assert.equal(receipts.length,4);
    assert.equal(roles.length,1);
    assert.equal(roles[0].receipt_count,2);
    assert.equal(roles[0].starts_on,null);
    assert.equal(roles[0].ends_on,null);
    const bills=groupAuthorship(receipts);
    assert.equal(bills.length,2);
    assert.equal(bills.find(x=>x.billId===b)?.receipts.length,3);
    assert.equal(bills.find(x=>x.billId===b)?.recordedSourcePassage,false);
    assert.equal(bills.find(x=>x.billId===bHouse)?.recordedSourcePassage,true);
    const senateSummary=summarizeActivity(terms,bills,roles).find(x=>x.term.chamber==='senate')!;
    assert.deepEqual([senateSummary.bills,senateSummary.chiefLabels,senateSummary.recordedPassage,senateSummary.committees],[1,1,0,1]);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});

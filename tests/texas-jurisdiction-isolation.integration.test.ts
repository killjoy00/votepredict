import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {Pool} from 'pg';
import {pool as appPool} from '../src/lib/db';
import {assertMinnesotaRuntimeScope,type ForecastRuntimeRequest} from '../src/forecasting/runtime';
import {listOwnedForecasts} from '../src/forecasting/forecast-list';
import {getForecastDetail} from '../src/forecasting/workflows';
import {persistDurableEvidence,type DurableEvidenceDraft} from '../src/evidence/durable-ingestion';
import {loadComparisonWorkspace} from '../src/bills/compare-data';
import {loadLegislatorProfile} from '../src/legislators/profile';

const url=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
const local=!!url&&['localhost','127.0.0.1'].includes(new URL(url).hostname);

test('Texas and Minnesota collisions: exact state-bound forecast targets, read paths, and evidence writes',{skip:!local,timeout:45000},async t=>{
  const db=new Pool({connectionString:url,max:1});
  const c=await db.connect();
  const key='jurisdiction-test-'+randomUUID();
  const draft:DurableEvidenceDraft={kind:'fact',claim:'Synthetic fixture '+key,sourceQuality:'official',relevance:'direct',freshness:'unknown',extractionMethod:'fixture'};
  try{
    await c.query('BEGIN');
    async function id(sql:string,args:unknown[]){
      const row=(await c.query<{id:string}>(sql,args)).rows[0];
      assert.ok(row?.id);return row.id;
    }
    async function createScope(slug:string){
      await c.query("INSERT INTO jurisdictions(slug,name,country_code) VALUES($1,$1,'US') ON CONFLICT(slug) DO NOTHING",[slug]);
      const jurisdiction=await id('SELECT id FROM jurisdictions WHERE slug=$1',[slug]);
      const session=await id("INSERT INTO legislative_sessions(jurisdiction_id,slug,name,starts_on,ends_on,is_current) VALUES($1,$2,$2,'2025-01-01','2026-12-31',false) RETURNING id",[jurisdiction,key]);
      await c.query("INSERT INTO chambers(jurisdiction_id,slug,name,kind) VALUES($1,'house','House','lower') ON CONFLICT(jurisdiction_id,slug) DO NOTHING",[jurisdiction]);
      const chamber=await id("SELECT id FROM chambers WHERE jurisdiction_id=$1 AND slug='house'",[jurisdiction]);
      const legislator=await id("INSERT INTO legislators(jurisdiction_id,external_key,name,normalized_name) VALUES($1,$2,$2,$2) RETURNING id",[jurisdiction,key]);
      const membership=await id("INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title) VALUES($1,$2,$3,'1','Test','Member') RETURNING id",[session,chamber,legislator]);
      const bill=await id("INSERT INTO bills(session_id,originating_chamber_id,identifier,title) VALUES($1,$2,'HB1',$3) RETURNING id",[session,chamber,key]);
      const forecast=await id("INSERT INTO forecasts(owner_user_id,target_type,target_kind,bill_id,target_chamber_id,session_id) VALUES($1,'bill','house_floor_passage',$2,$3,$4) RETURNING id",[key,bill,chamber,session]);
      return {jurisdiction,session,chamber,legislator,membership,bill,forecast};
    }
    const mn=await createScope('us-mn'),tx=await createScope('us-tx');
    t.mock.method(appPool,'query',c.query.bind(c));
    // Preserve the outer fixture transaction while exercising the actual
    // durable-ingestion transaction/rollback logic with real PostgreSQL.
    const transactionalQuery=async(sql:string,args?:unknown[])=>{
      if(sql==='BEGIN')return c.query('SAVEPOINT evidence_fixture');
      if(sql==='COMMIT')return c.query('RELEASE SAVEPOINT evidence_fixture');
      if(sql==='ROLLBACK'){
        await c.query('ROLLBACK TO SAVEPOINT evidence_fixture');
        return c.query('RELEASE SAVEPOINT evidence_fixture');
      }
      return c.query(sql,args);
    };
    t.mock.method(appPool,'connect',async()=>({query:transactionalQuery,release(){}}));
    const request=(scope:typeof mn):ForecastRuntimeRequest=>({forecastId:scope.forecast,chamberId:scope.chamber,chamberSlug:'house',chamberName:'House',researchMode:'quick',subject:{kind:'bill',billId:scope.bill,identifier:'HB1',title:key,sessionId:scope.session,sessionSlug:key}});
    await assertMinnesotaRuntimeScope(request(mn));
    await assert.rejects(assertMinnesotaRuntimeScope(request(tx)),/jurisdiction or target/);
    await assert.rejects(assertMinnesotaRuntimeScope({...request(mn),subject:request(tx).subject}),/jurisdiction or target/);
    await assert.rejects(assertMinnesotaRuntimeScope({...request(mn),chamberId:tx.chamber}),/jurisdiction or target/);
    await assert.rejects(getForecastDetail(tx.forecast,key),/Forecast not found/);
    assert.deepEqual((await listOwnedForecasts(key)).map(f=>f.id),[mn.forecast]);
    assert.equal(await loadLegislatorProfile(tx.legislator),undefined);

    // Comparison opens its own read-only transaction; use the actual SQL
    // against the outer fixture through a transaction-preserving adapter.
    const readOnlyAdapter={connect:async()=>({query:async(sql:string,args?:unknown[])=>{
      if(sql.startsWith('BEGIN TRANSACTION')||sql==='ROLLBACK'||sql.startsWith('SET LOCAL'))return {rows:[]};
      return c.query(sql,args);
    },release(){}})} as unknown as Pick<Pool,'connect'>;
    const found=await loadComparisonWorkspace({q:key,session:key},readOnlyAdapter);
    assert.deepEqual(found.matches.map(x=>x.id),[mn.bill]);
    assert.equal((await loadComparisonWorkspace({bill:tx.bill},readOnlyAdapter)).bill,undefined);
    assert.deepEqual((await loadComparisonWorkspace({q:key,session:key},readOnlyAdapter,'us-tx')).matches.map(x=>x.id),[tx.bill]);

    const source={sourceKind:'fixture',sourceUrl:'https://example.org/'+key,contentSha256:createHash('sha256').update(key).digest('hex'),jurisdictionSlug:'us-mn',sessionSlug:key,chamberSlug:'house'};
    const result=await persistDurableEvidence(source,[{...draft,target:{memberName:key,legislatorExternalKey:key,billIdentifier:'HB1',sessionSlug:key,chamberSlug:'house'}}]);
    assert.equal(result.inserted,1);
    const evidence=await c.query('SELECT membership_id,bill_id FROM evidence_items WHERE id=$1',[result.evidenceItemIds[0]]);
    assert.deepEqual(evidence.rows,[{membership_id:mn.membership,bill_id:mn.bill}]);
    const repeat=await persistDurableEvidence(source,[{...draft,target:{memberName:key,legislatorExternalKey:key,billIdentifier:'HB1',sessionSlug:key,chamberSlug:'house'}}]);
    assert.equal(repeat.reused,1);
    await assert.rejects(persistDurableEvidence(source,[{...draft,target:{membershipId:tx.membership}}]),/could not be resolved uniquely/);
    await assert.rejects(persistDurableEvidence(source,[{...draft,target:{billId:tx.bill}}]),/could not be resolved uniquely/);
    await assert.rejects(persistDurableEvidence({...source,jurisdictionSlug:'us-tx'},[]),/another jurisdiction/);
    assert.equal((await c.query("SELECT count(*)::int AS n FROM evidence_items WHERE membership_id=$1 OR bill_id=$2",[tx.membership,tx.bill])).rows[0].n,0);
  }finally{
    await c.query('ROLLBACK');c.release();await db.end();
  }
});

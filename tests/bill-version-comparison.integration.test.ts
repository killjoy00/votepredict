import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { compareBillText, canonicalText } from '../src/bills/compare';
import { withComparisonOwner } from '../src/bills/compare-selection';

test('exact stored HF778 tax provision excerpts: renumbering, blank to written tax rate and exemption wording',()=>{
  const data=JSON.parse(readFileSync(new URL('./fixtures/hf778-tax-version-excerpts.json',import.meta.url),'utf8')) as {versions:{key:string;text:string}[]};
  const a=data.versions.find(v=>v.key.startsWith('1st'))!,b=data.versions.find(v=>v.key.startsWith('6th'))!;
  assert.match(a.text,/\.\.\.\.\. percent/);
  assert.match(b.text,/ten percent/);
  const d=compareBillText(a.text,b.text);
  assert.equal(d.blocks.length,1);
  assert.equal(d.blocks[0].kind,'modified');
  assert.match(d.blocks[0].label,/Section 6 → Section 2/);
  assert.ok(d.blocks[0].cues.includes('Percentages'));
  assert.equal(d.blocks[0].runs.filter(r=>r.kind!=='add').map(r=>r.text).join(''),canonicalText(a.text));
  assert.equal(d.blocks[0].runs.filter(r=>r.kind!=='remove').map(r=>r.text).join(''),canonicalText(b.text));
});
test('owner authentication failure propagates before any data read; authorized user can read',async()=>{
  let reads=0;
  const read=async()=>++reads;
  await assert.rejects(withComparisonOwner(async()=>{throw Error('redirect unauthenticated');},Promise.resolve({}),read),/unauthenticated/);
  await assert.rejects(withComparisonOwner(async()=>{throw Error('redirect non-owner');},Promise.resolve({}),read),/non-owner/);
  assert.equal(reads,0);
  assert.equal(await withComparisonOwner(async()=>({id:'owner'}),Promise.resolve({}),read),1);
});

const connection=process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
const local=!!connection && ['localhost','127.0.0.1'].includes(new URL(connection).hostname);
test('disposable PostgreSQL: cross-session discovery, exact version membership, blank text, immutable originals',{skip:!local,timeout:30000},async()=>{
  const pool=new Pool({connectionString:connection!,max:2});
  const {loadComparisonWorkspace}=await import('../src/bills/compare-data');
  const jurisdiction=randomUUID(),session=randomUUID(),otherSession=randomUUID(),bill=randomUUID(),otherBill=randomUUID(),v1=randomUUID(),v2=randomUUID(),missing=randomUUID(),foreign=randomUUID();
  const slug='compare-test-'+jurisdiction;
  const outsideJurisdiction=randomUUID(),outsideSession=randomUUID(),outsideBill=randomUUID();
  const old='Section 1. Fee is 10 percent.',current='Section 1. Fee is 20 percent.';
  try{
    await pool.query("INSERT INTO jurisdictions(id,slug,name,country_code) VALUES($1,$2,'Test comparison jurisdiction','US')",[jurisdiction,slug]);
    await pool.query("INSERT INTO legislative_sessions(id,jurisdiction_id,slug,name,starts_on,is_current) VALUES($1,$3,$4,'Older fixture','2021-01-01',false),($2,$3,$5,'Newer fixture','2025-01-01',false)",[session,otherSession,jurisdiction,slug+'-old',slug+'-new']);
    await pool.query("INSERT INTO bills(id,session_id,identifier,title) VALUES($1,$3,'HF778','Compare '||$5),($2,$4,'HF778','Compare '||$5)",[bill,otherBill,session,otherSession,slug]);
    await pool.query("INSERT INTO bill_versions(id,bill_id,version_key,published_at,raw_text,text_url) VALUES($1,$5,'intro','2021-01-01',$7,'https://example.org/intro'),($2,$5,'engrossment','2021-02-01',$8,'https://example.org/engrossment'),($3,$5,'missing',NULL,E' \n\t ',NULL),($4,$6,'foreign','2025-01-01','Different bill',NULL)",[v1,v2,missing,foreign,bill,otherBill,old,current]);
    await pool.query("INSERT INTO jurisdictions(id,slug,name,country_code) VALUES($1,$2,'Other comparison jurisdiction','US')",[outsideJurisdiction,slug+'-outside']);
    await pool.query("INSERT INTO legislative_sessions(id,jurisdiction_id,slug,name,starts_on,is_current) VALUES($1,$2,$3,'Same session slug in other jurisdiction','2021-01-01',false)",[outsideSession,outsideJurisdiction,slug+'-old']);
    await pool.query("INSERT INTO bills(id,session_id,identifier,title) VALUES($1,$2,'HF778','Compare '||$3)",[outsideBill,outsideSession,slug]);
    const found=await loadComparisonWorkspace({q:slug},pool,slug);
    assert.equal(found.sessions.length,2);
    assert.ok(!found.sessions.some(s=>s.id===outsideSession));
    const rejected=await loadComparisonWorkspace({bill:outsideBill},pool,slug);
    assert.equal(rejected.bill,undefined);assert.ok(rejected.error);
    assert.equal((await loadComparisonWorkspace({q:slug},pool,slug+'-outside')).matches.length,1);
    assert.equal(found.matches.length,2);
    const scoped=await loadComparisonWorkspace({q:'HF 778',session:slug+'-old'},pool,slug);
    assert.equal(scoped.matches.length,1);assert.equal(scoped.matches[0].text_count,2);
    const d=await loadComparisonWorkspace({bill,from:v1,to:v2},pool,slug);
    assert.equal(d.comparison?.blocks[0].kind,'modified');
    assert.deepEqual(d.originals,{before:old,after:current});
    assert.equal(d.versions.find(v=>v.id===missing)?.has_text,false);
    assert.ok((await loadComparisonWorkspace({bill,from:v1,to:foreign},pool,slug)).error);
    assert.ok((await loadComparisonWorkspace({bill,from:v1,to:missing},pool,slug)).error);
    assert.ok((await loadComparisonWorkspace({bill,from:[v1,v2],to:v2},pool,slug)).error);
    const after=(await pool.query<{raw_text:string}>('SELECT raw_text FROM bill_versions WHERE id=$1',[v1])).rows[0].raw_text;
    assert.equal(after,old);
  } finally {
    await pool.query('DELETE FROM bill_versions WHERE bill_id=ANY($1::uuid[])',[[bill,otherBill]]);
    await pool.query('DELETE FROM bills WHERE id=ANY($1::uuid[])',[[bill,otherBill,outsideBill]]);
    await pool.query('DELETE FROM legislative_sessions WHERE id=ANY($1::uuid[])',[[session,otherSession,outsideSession]]);
    await pool.query('DELETE FROM jurisdictions WHERE id=ANY($1::uuid[])',[[jurisdiction,outsideJurisdiction]]);
    await pool.end();
  }
});

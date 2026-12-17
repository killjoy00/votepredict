import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import {readMinnesotaHearingStatementOriginalInput} from '../src/forecasting/minnesota-hearing-statement-original-input';

const match={billId:'historical-sf757',identityKnownAt:'2026-09-06T18:35:51Z'};
const seen='2026-12-17T00:53:26.000Z';
const request={membershipId:'current-member',billId:'different-target-bill',cutoff:'2026-12-17T00:54:00Z'};
function mock(load:Array<typeof match>=[match],lrlId='15473'){
  let calls=0;
  return {query:async(sql:string,args?:unknown[])=>{
    if(sql.includes('SELECT l.id::text AS "legislatorId"')) return {rows:[{legislatorId:'L',lrlId,identifier:'new bill',sessionId:'S',sessionSlug:'2027-2028'}]};
    if(sql.includes('m.created_at::text AS "identityKnownAt"') && sql.includes("l.external_key='lrl:'||\$5")) {
      calls++;
      assert.deepEqual(args,['2025-2026','SF757','2025-02-13','L','15473']);
      assert.match(sql,/c\.slug='senate'/);
      assert.match(sql,/b\.session_id=s\.id/);
      assert.match(sql,/m\.session_id=s\.id/);
      return {rows:load};
    }
    return {rows:[]};
  },calls:()=>calls};
}

test('actual retained-input boundary preserves exact historical bill and statement semantics',async()=>{
  const db=mock();
  const result=await previewRetainedMinnesotaInput(db as never,request);
  assert.equal(db.calls(),1);
  assert.equal(result.modelInput.observations.length,1);
  const [row]=result.modelInput.observations;
  assert.equal(row.family,'attributed_statement');
  assert.equal(row.lrlId,'15473');
  assert.equal(row.proposalKey,'historical-sf757');
  assert.equal(row.choice,null);
  assert.match(row.excerpt!,/algorithms to manipulate our behavior/);
  assert.match(row.scope!,/Not categorical opposition/);
  assert.equal(row.source.supportingOriginals?.length,3);
  assert.equal(row.usableAfter,seen);
});

test('same-instant and pre-verification cutoffs, missing and ambiguous binding never leak to model',async()=>{
  for(const [db,cutoff] of [
    [mock(),seen],[mock(),'2025-02-14T00:00:00Z'],
    [mock([]),request.cutoff],[mock([match,{...match,billId:'other'}]),request.cutoff],
  ] as const){
    const r=await previewRetainedMinnesotaInput(db as never,{...request,cutoff});
    assert.equal(r.audit.filter(x=>x.key.startsWith("statement:mn:senate:2025-2026:SF757:")).length,1);
    assert.equal(r.modelInput.observations.length,0);
    assert.doesNotMatch(r.modelJson,/Maye Quade|predatory|SF757|44809323/);
  }
});

test('unrelated stable member does not query or receive the statement',async()=>{
  const db=mock();
  assert.deepEqual(await readMinnesotaHearingStatementOriginalInput(db as never,{lrlId:'15474',legislatorId:'other'}),[]);
  assert.equal(db.calls(),0);
});

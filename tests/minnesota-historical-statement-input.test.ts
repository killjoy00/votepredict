import assert from 'node:assert/strict';
import test from 'node:test';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const clock='2026-11-01T09:30:00.000Z',after='2026-11-01T09:30:00.001Z';
const prior={id:'statement-1',proposalKey:'old-hf12',identifier:'HF12',sessionSlug:'2023-2024',question:'Attributable historical statement',
  excerpt:'I supported HF 12.',url:'https://example.com/hf12',sha:'a'.repeat(64),sourceKind:'house_member_primary_historical_article',
  statedBill:'HF 12',attribution:'member_or_first_person',verified:true,historicalTermAgrees:true,knownAt:clock};
async function run(rows:Partial<typeof prior>[],cutoff=after,limit=2000){
  const query=async(sql:string,args?:unknown[])=>{
    if(sql.includes('SELECT l.id::text AS "legislatorId"'))
      return {rows:[{legislatorId:'L',lrlId:'15507',identifier:'HF998',sessionId:'s',sessionSlug:'2027-2028'}]};
    if(sql.includes('AS "historicalTermAgrees"')){
      assert.deepEqual(args,['L','15507','new-bill',limit+1]);
      return {rows:rows.map(r=>({...prior,...r}))};
    }
    return {rows:[]};
  };
  return previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'new-bill',cutoff},limit);
}
test('an attributed statement reaches a later target without moving from the original bill or turning into a vote',async()=>{
  const got=await run([{}]);
  const [s]=got.modelInput.observations;
  assert.equal(got.modelInput.observations.length,1);
  assert.equal(s.family,'attributed_statement');
  assert.equal(s.proposalKey,'old-hf12');
  assert.equal(s.choice,null);
  assert.equal(s.source.sha256,prior.sha);
  assert.equal(s.excerpt,prior.excerpt);
  assert.match(s.scope??'',/not about the current forecast target/);
});
test('unknown attribution, wrong bill, unproved term, invalid source, same cutoff and duplicate target fail closed',async()=>{
  for(const v of [{statedBill:'HF19'},{historicalTermAgrees:false},{attribution:'unattributed'},{sha:'c'},
    {verified:false},{knownAt:'unknown'},{proposalKey:'new-bill'}]){
    const r=await run([v]);
    assert.deepEqual(r.modelInput.observations,[]);
    assert.doesNotMatch(r.modelJson,/I supported/);
  }
  assert.deepEqual((await run([{}],clock)).modelInput.observations,[]);
  await assert.rejects(run([{},{}],after,1),/exceeded its bounded limit/);
});

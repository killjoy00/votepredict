import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-hf778-referral-20261217.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const cutoffAfter=new Date(Date.parse(proof.verifiedBy)+1).toISOString();
const keyPrefix='mn:house:2022-03-24:hf778:judiciary-referral-to-taxes:lrl:';
const binding={billId:'historical-hf778',identityKnownAt:'2024-01-01T00:00:00Z',possibleCommitteeReferralDuplicate:false};
async function run(lrlId:string,cutoff=cutoffAfter,bindings=[binding]){
 const query=async(sql:string,args?:unknown[])=>{
  if(sql.includes('SELECT l.id::text AS "legislatorId"'))
   return {rows:[{legislatorId:'L',lrlId,identifier:'HF999',sessionId:'s',sessionSlug:'2027-2028'}]};
  if(sql.includes('AS "possibleCommitteeReferralDuplicate"')){
   assert.deepEqual(args?.slice(0,5),['HF778','2021-2022','2022-03-24','L',lrlId]);
   return {rows:bindings};
  }
  return {rows:[]};
 };
 const v=await previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'new',cutoff});
 return v.modelInput.observations.filter(r=>r.key.startsWith(keyPrefix));
}
test('9–6 named re-referral and two abstentions reach preview without implying bill passage',async()=>{
  assert.equal(proof.choices.length,17);
  const results=await Promise.all(proof.choices.map(r=>run(r.lrlId)));
  for(const [i,[r]] of results.entries()){
    const expected=proof.choices[i];
    assert.equal(results[i].length,1);
    assert.equal(r.key,keyPrefix+expected.lrlId);
    assert.equal(r.family,'committee_original');
    assert.equal(r.proposalKey,binding.billId);
    assert.equal(r.choice,expected.recordedChoice==='abstain'?null:expected.recordedChoice);
    assert.match(r.attribution??'',new RegExp(expected.recordedChoice));
    assert.match(r.scope??'',/Not the separate DE4 adoption, final passage/);
    assert.equal(r.source.sha256,proof.sources.minutes.sha256);
    assert.equal(r.source.supportingOriginals?.length,2);
  }
});
test('not a committee member, same-instant cutoff, or duplicate candidate cannot add an observation',async()=>{
 for(const result of [await run('99999'),await run('15511',proof.verifiedBy),await run('15511',cutoffAfter,[]),
   await run('15511',cutoffAfter,[binding,binding]),await run('15511',cutoffAfter,[{...binding,possibleCommitteeReferralDuplicate:true}])])
    assert.deepEqual(result,[]);
});

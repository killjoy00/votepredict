import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readMinnesotaSenateOriginalInput as read} from '../src/forecasting/minnesota-senate-original-input';
import {prepareMinnesotaForecastInput as prepare} from '../src/forecasting/minnesota-input-preview';
import proof from '../data/evaluation/mn-senate-official-input-attachment-20261216.json';

const target={billId:'sf4401',identifier:'SF4401',legislatorId:'L',lrlId:'15680'};
const input={membershipId:'M',billId:target.billId,cutoff:'2026-12-18T00:00:00Z'};
test('pinned replay covers 731 named choices using six independent originals',()=>{
  const bytes=readFileSync('data/evaluation/senate-2026-null-bill-official-candidates-20261216.json');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),proof.sourceManifestSha256);
  assert.equal(proof.records.reduce((n,r)=>n+r.namedChoices,0),731);
  assert.equal(new Set(proof.records.map(x=>x.originalSha256)).size,6);
  assert.equal(proof.historicalPublicBy,null);
});
test('current preview receives stable person choices and official page provenance; earlier bundle does not change',async()=>{
  const args:unknown[][]=[];
  const db={query:async(sql:string,p:unknown[])=>{
    assert.match(sql,/x\.hash=\$7/);
    assert.match(sql,/vote_kind='amendment'/);
    args.push(p);
    const named=Number(p[3])+Number(p[4]);
    return {rows:[{id:'event',billId:'historic-sf4401',named,bound:named,targetCount:1,choice:'yea',choiceKnownAt:'2026-05-13T00:00:00Z'}]};
  }};
  const rows=await read(db as never,target);
  assert.equal(args.length,2);
  assert.notEqual(args[0][5],args[1][5]);
  assert.notEqual(args[0][6],args[1][6]);
  const early={...input,cutoff:'2026-12-15T00:00:00Z'};
  const held=await prepare(early,async()=>rows);
  assert.equal(held.modelJson,(await prepare(early,async()=>[])).modelJson);
  assert.equal(held.audit.length,2);
  const current=await prepare(input,async()=>rows);
  assert.equal(current.modelInput.observations.length,2);
  assert.ok(current.modelInput.observations.every(x=>x.family==='other_legislative_vote'&&x.choice==='yea'
    &&x.proposalKey==='historic-sf4401'&&x.source.url.includes('.pdf#page=')&&x.usableAfter===proof.verifiedBy));
});
test('missing, duplicate, or incompletely bound rolls are never promoted',async()=>{
  for(const candidates of [[],[{named:67,bound:66,targetCount:1,choice:'yea'}],
    [{named:67,bound:67,targetCount:1,choice:'yea'},{named:67,bound:67,targetCount:1,choice:'yea'}]]){
    const result=await prepare(input,()=>read({query:async()=>({rows:candidates})} as never,target));
    assert.equal(result.modelInput.observations.length,0);
    assert.equal(result.audit.length,2);
  }
});


test('all eleven prior-session questions are discoverable for a later forecast target',async()=>{
  const calls:unknown[][]=[];
  const fake={query:async(_q:string,p:unknown[])=>{
    calls.push(p);const named=Number(p[3])+Number(p[4]);
    return {rows:[{id:'event',billId:'historic-'+p[1],named,bound:named,targetCount:1,choice:'yea',choiceKnownAt:'2026-12-01T00:00:00Z'}]};
  }};
  const result=await prepare({...input,billId:'later-session-target'},()=>read(fake as never,{legislatorId:'L',lrlId:'15680'}));
  assert.equal(result.modelInput.observations.length,11);
  assert.ok(calls.every(p=>p[0]===null));
  assert.ok(result.modelInput.observations.every(x=>x.proposalKey?.startsWith('historic-')));
});

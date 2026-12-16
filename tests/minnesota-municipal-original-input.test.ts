import assert from 'node:assert/strict';
import test from 'node:test';
import {previewProjectedMinnesotaMunicipalInput as preview,readMinnesotaMunicipalOriginalInput as read} from '../src/forecasting/minnesota-municipal-original-input';
import receipt from '../data/evidence/mn-municipal-input-originals-20261216.json';

const subjectKey='example-new-bill';
const cutoff='2026-12-18T00:00:00Z';
test('all four Ford decisions reach a later projected subject but permit votes are not general policy',async()=>{
  const out=await preview({lrlId:'15691',subjectKey,cutoff});
  assert.equal(out.modelInput.membershipId,'mn-projected:lrl:15691');
  const choices=out.modelInput.observations;
  assert.equal(choices.length,4);
  assert.equal(choices.filter(x=>x.family==='municipal_decision').length,2);
  assert.equal(choices.filter(x=>x.family==='municipal_permit_context').length,2);
  assert.ok(choices.every(x=>x.proposalKey?.startsWith('municipal:blainemn:')&&x.source.sha256?.length===64&&x.usableAfter===receipt.verifiedBy));
  assert.ok(choices.some(x=>x.source.supportingOriginals?.length===1));
});
test('Hastings Option A yields one input with approved minutes and exact packet, no unsupported tax alternative',async()=>{
  const out=await preview({lrlId:'15680',subjectKey,cutoff});
  assert.equal(out.modelInput.observations.length,1);
  const [vote]=out.modelInput.observations;
  assert.equal(vote.proposalKey,'local:MN:Hastings:2024-02-05:2024-03:option-A');
  assert.equal(vote.choice,'yea');
  assert.match(vote.attribution??'',/fully accounted unanimous/);
  assert.match(vote.source.url,/1021347.*#page=5$/);
  assert.match(vote.source.supportingOriginals?.[0].url??'',/1019745/);
});
test('the new evidence does not appear before verified time or become another person’s input',async()=>{
  const prior=await preview({lrlId:'15680',subjectKey,cutoff:'2026-12-15T00:00:00Z'});
  assert.equal(prior.modelInput.observations.length,0);
  assert.equal(prior.audit[0].reason,'not_available_at_cutoff');
  assert.doesNotMatch(prior.modelJson,/Hastings|Laserfiche|1021347/);
  assert.deepEqual(read('15688'),[]);
  assert.throws(()=>preview({lrlId:'999999999',subjectKey,cutoff}),/pinned projected/);
});

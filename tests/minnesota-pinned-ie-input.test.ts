import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import type {PoolClient} from 'pg';
import roster from '../docs/evaluation/source-proof/2027-opening-roster-20261126.json';
import {parseCfbIndependentExpenditureCsv} from '../src/evidence/cfb-independent-expenditure-history';
import {authenticateMinnesotaIndependentArchive,matchMinnesotaIndependentClaims,
  minnesotaIndependentObservations,mnIndependentArchive,readMinnesotaPinnedIndependentInput} from '../src/forecasting/minnesota-pinned-ie-input';
import {prepareMinnesotaForecastInput} from '../src/forecasting/minnesota-input-preview';

const people=roster.detailDigests.slice(0,8).map(x=>x.lrlId);
const request={billId:'fixture',membershipId:'fixture',cutoff:'2026-12-18T22:01:00Z'};
function fixture(){
  const csv=['Year,Date,Spender,Spender Reg Num,Affected Comte Name,Affected Cmte Reg Num,For /Against,Amount,Unpaid Amount'];
  for(let i=0;i<248;i++) csv.push(`2022,2022-06-01,Committee 1,1234,Candidate ${i%8} Senate Committee,2345,against,${i+1}.75,0`);
  const rows=parseCfbIndependentExpenditureCsv(csv.join('\n'));
  const byKey=new Map(rows.map(r=>[r.rowKey,r]));
  const claims=rows.flatMap((r,i)=>Array.from({length:5},()=>({
    lrlId:people[i%8],term:String(i%8),starts:'2021-01-01',ends:'2023-01-01',publishedDay:'2023-06-12',
    metadata:{...r,asOfEligible:true,contextOnly:true,mechanicallyActionable:false,
      archiveCapturedAt:String(mnIndependentArchive.capturedAt),availabilitySourceUrl:mnIndependentArchive.url},
  })));
  return {claims,byKey};
}

test('independent finance: exact corpus yields 248 neutral observations in shared input across eight members',async()=>{
  const {claims,byKey}=fixture(), verified=matchMinnesotaIndependentClaims(claims,byKey);
  const all=people.flatMap(x=>minnesotaIndependentObservations(verified,x));
  assert.equal(all.length,248);
  const observations=minnesotaIndependentObservations(verified,people[0]);
  const result=await prepareMinnesotaForecastInput(request,async()=>observations);
  assert.equal(result.modelInput.observations.length,31);
  assert.ok(result.modelInput.observations.every(o=>o.choice===null&&o.proposalKey===null&&o.independentExpenditure?.direction==='against'));
  assert.ok(!result.modelJson.includes('Committee 1')&&!result.modelJson.includes(claims[0].metadata.rowKey));
  assert.equal((await prepareMinnesotaForecastInput({...request,cutoff:'2026-12-18T21:45:00Z'},async()=>observations)).modelInput.observations.length,0);
});

test('independent finance: altered amount, identity, clock, term, and multiple source copies fail closed',()=>{
  for(const mutate of [
    (c:ReturnType<typeof fixture>['claims'])=>{c[2].metadata.amount=42;},
    (c:ReturnType<typeof fixture>['claims'])=>{c[1].lrlId=people[7];},
    (c:ReturnType<typeof fixture>['claims'])=>{c[0].metadata.archiveCapturedAt='2023-06-12T04:32:07.000Z';},
    (c:ReturnType<typeof fixture>['claims'])=>{c[0].starts='2023-01-01';},
    (c:ReturnType<typeof fixture>['claims'])=>{c.pop();},
  ]){
    const {claims,byKey}=fixture();mutate(claims);
    assert.throws(()=>matchMinnesotaIndependentClaims(claims,byKey),/Pinned Minnesota CFB/);
  }
  assert.throws(()=>authenticateMinnesotaIndependentArchive(new Uint8Array(mnIndependentArchive.bytes)),/authenticated archive/);
});

test('independent finance: no archive access for unrelated or pre-cutoff targets; writes are rejected',async()=>{
  const load=async()=>{throw new Error('unexpected archive access');};
  const client={query:async()=>{throw new Error('unexpected query');}} as unknown as PoolClient;
  assert.deepEqual(await readMinnesotaPinnedIndependentInput(client,'0',request.cutoff,load),[]);
  assert.deepEqual(await readMinnesotaPinnedIndependentInput(client,people[0],'2023-06-12T23:59:59Z',load),[]);
  const writable={query:async()=>({rows:[{mode:'off'}]})} as unknown as PoolClient;
  await assert.rejects(()=>readMinnesotaPinnedIndependentInput(writable,people[0],request.cutoff,load),/read-only/);
  let queries=0;
  const empty={query:async()=>({rows:++queries===1?[{mode:'on'}]:[]})} as unknown as PoolClient;
  assert.deepEqual(await readMinnesotaPinnedIndependentInput(empty,people[0],request.cutoff,load),[]);
});

test('independent finance: original CSV matches the SHA and canonical parser census', {skip:!process.env.TEST_MN_PINNED_IE_ORIGINAL},async()=>{
  assert.equal(authenticateMinnesotaIndependentArchive(await readFile(process.env.TEST_MN_PINNED_IE_ORIGINAL!)).size,7306);
});

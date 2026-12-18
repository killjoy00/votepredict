import test from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import proof from '../src/forecasting/data/minnesota-senate-source-only-committee-receipts.json';
import {readMinnesotaSenateSourceOnlyCommitteeInput} from '../src/forecasting/minnesota-senate-source-only-committee-input';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';
import {prepareMinnesotaForecastInput} from '../src/forecasting/minnesota-input-preview';

function client(mode:'ok'|'dup'|'noRoster'|'stubChanged'='ok'){
 let calls=0;
 const c={query:async(sql:string,args:unknown[])=>{
  calls++;
  if(sql.includes('FROM memberships')){
   const members=args[5] as string[];
   return {rows:[{billId:'bill-'+args[1],billKnownAt:'2026-12-01T00:00:00Z',
    membershipKnownAt:'2026-12-01T00:00:00Z',members:mode==='noRoster'?members.slice(1):members,target:1}]};
  }
  const p=proof.find(v=>v.day===args[1])!;
  const census=p.distinctStoredMotions.map(x=>({receipt:x}));
  if(mode==='stubChanged')census[0]={receipt:census[0].receipt.replace(/:\d+$/,':9')+' changed'};
  if(mode==='dup')census.push({receipt:'unexpected shared same-day roll'});
  return {rows:census};
 }} as unknown as Pick<PoolClient,'query'>;
 return {c,calls:()=>calls};
}
test('admits 33 named source-only committee choices across three distinct questions',async()=>{
 assert.deepEqual(proof.map(p=>[p.bill,p.ref,p.yea.length,p.nay.length]),[
  ['SF4113','A42',4,5],['SF3045','A12',5,7],['SF3045','A13',5,7],
 ]);
 const {c,calls}=client();
 const rows=await readMinnesotaSenateSourceOnlyCommitteeInput(c,{lrlId:'15335',legislatorId:'miller'});
 assert.equal(calls(),2);
 assert.equal(rows.length,2);
 assert.deepEqual(rows.map(r=>r.choice),['yea','yea']);
 assert.equal(new Set(rows.map(r=>r.key)).size,2);
 const base={billId:'x',membershipId:'t',cutoff:'2026-12-18T02:35:00Z'};
 assert.equal((await prepareMinnesotaForecastInput(base,async()=>rows)).modelInput.observations.length,0);
 assert.equal((await prepareMinnesotaForecastInput({...base,cutoff:'2026-12-18T02:35:00.001Z'},async()=>rows)).modelInput.observations.length,2);
 const kent=await readMinnesotaSenateSourceOnlyCommitteeInput(c,{lrlId:'15384',legislatorId:'kent'});
 assert.deepEqual(kent.map(r=>[r.proposalKey,r.choice,r.source.pages]),[['bill-SF4113','yea',[1,2]]]);
});
test('holds if historical membership is incomplete or the stored overlap census changes',async()=>{
 for(const [mode,lrlId] of [['dup','15335'],['noRoster','15335'],['stubChanged','15384']] as const){
  const result=await readMinnesotaSenateSourceOnlyCommitteeInput(client(mode).c,{lrlId,legislatorId:'m'});
  assert(result.length>0);
  assert(result.every(v=>v.hold==='source_conflict'&&v.choice===null&&v.proposalKey===null));
 }
 const active=client();
 assert.deepEqual(await readMinnesotaSenateSourceOnlyCommitteeInput(active.c,{lrlId:'1234',legislatorId:'none'}),[]);
 assert.equal(active.calls(),0);
});

test('original named records are available through the shared preview entry point',async()=>{
 const {c}=client();
 const db={query:async(sql:string,args:unknown[])=>{
  if(sql.includes('substring(l.external_key'))return {rows:[
    {legislatorId:'miller',lrlId:'15335',identifier:'SF1',sessionId:'session',sessionSlug:'2025-2026'},
  ]};
  if(sql.includes(' AS "membershipKnownAt"')||sql.includes(' AS receipt')&&sql.includes('sha256(convert_to(v.motion_text'))return c.query(sql,args);
  return {rows:[]};
 }} as unknown as Pick<PoolClient,'query'>;
 const result=await previewRetainedMinnesotaInput(db,{membershipId:'current',billId:'new-bill',cutoff:'2026-12-18T02:36:00Z'});
 const sourced=result.modelInput.observations.filter(x=>x.key.startsWith('mn-senate-official-committee:'));
 assert.deepEqual(sourced.map(x=>[x.proposalKey,x.choice]),[['bill-SF3045','yea'],['bill-SF3045','yea']]);
});

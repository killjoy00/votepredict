import assert from 'node:assert/strict';
import test from 'node:test';
import type {PoolClient} from 'pg';
import {readMinnesotaSenateAuthorshipReceipts} from '../src/forecasting/minnesota-senate-authorship-receipts';
import manifest from '../src/forecasting/data/minnesota-senate-authorship-receipts.json';
import {prepareMinnesotaForecastInput} from '../src/forecasting/minnesota-input-preview';

const makeClient=(fn:(sql:string,items:Record<string,unknown>[])=>Record<string,unknown>[])=>({
 query:async(sql:string,args:unknown[])=>({rows:fn(sql,JSON.parse(args[2] as string))})
} as unknown as Pick<PoolClient,'query'>);

test('grouped public manifest contains twelve distinct exact originals and 32 named edges',()=>{
 assert.equal(manifest.length,12);
 assert.equal(new Set(manifest.map(s=>s.session+':'+s.identifier)).size,12);
 assert.equal(manifest.flatMap(s=>s.authors).length,32);
 assert.equal(new Set(manifest.flatMap(s=>s.authors.map(a=>a.lrlId))).size,23);
 for(const row of manifest)assert.match(row.sha,/^[0-9a-f]{64}$/);
});

test('thin preview binds the original proposal and exact role, not raw XML or an early cutoff',async()=>{
 const client=makeClient((sql,items)=>{
  assert.doesNotMatch(sql,/raw_xml/);
  return sql.includes('p.day')?[]:items.map((r,i)=>({...r,id:'id'+i,sourceId:'source'+i,billId:r.identifier,
   identityKnown:'2026-12-17T22:10:00Z'}));
 });
 const rows=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:'15473',legislatorId:'test'});
 assert.ok(rows.length);
 assert.ok(rows.every(r=>r.proposalKey!== 'forecast-target'&&r.choice===null));
 const request={billId:'forecast-target',membershipId:'projected-member',cutoff:'2026-12-17T22:10:00Z'};
 assert.equal((await prepareMinnesotaForecastInput(request,async()=>rows)).modelInput.observations.length,0);
 assert.equal((await prepareMinnesotaForecastInput({...request,cutoff:'2026-12-18T01:00:00Z'},async()=>rows)).modelInput.observations.length,rows.length);
});

test('missing or changed receipt metadata cannot create an observation',async()=>{
 const f=makeClient((sql,items)=>sql.includes('p.day')?[]:items.map(r=>({...r,sha:'0'.repeat(64),
  id:'id',sourceId:'source',billId:'some',identityKnown:'2026-12-17T20:00:00Z'})));
 assert.deepEqual(await readMinnesotaSenateAuthorshipReceipts(f,{lrlId:'15473',legislatorId:'test'}),[]);
});

test('SF757 transfer stays separate from a later XML listing and is not a sign-on',async()=>{
 const client=makeClient((sql,items)=>items.map((r,i)=>({...r,id:'id'+i,sourceId:'source'+i,
  billId:'proposal-'+r.identifier,identityKnown:'2026-12-17T20:00:00Z'})));
 const rows=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:'15481',legislatorId:'test'});
 const transfer=rows.find(x=>x.key.includes(':SF757:2025-03-27:'));
 assert.ok(transfer);
 assert.equal(transfer.proposalKey,'proposal-SF757');
 assert.match(transfer.question??'',/coauthor to chief/);
 assert.match(transfer.scope??'',/not a new sign-on/);
 assert.equal(transfer.choice,null);
 assert.ok(rows.some(x=>x.family==='bill_authorship'&&x.proposalKey===transfer.proposalKey&&x.key.startsWith('author:')));
});

test('each formerly undated SF1 coauthor has a separate Jan 4 journal record',async()=>{
 for(const lrlId of ['15503','15375']){
  const client=makeClient((sql,items)=>sql.includes('p.day')?items.map(r=>({...r,billId:'sf1-2023',identityKnown:'2026-12-17T20:00:00Z'})):[]);
  const rows=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId,legislatorId:'test'});
  const introductions=rows.filter(r=>r.key.includes('2023-2024:SF1:2023-01-04'));
  assert.equal(introductions.length,1);
  assert.match(introductions[0].source.recordRef,/p\. 70/);
 }
});

test('issue-focused originals preserve their later verification clock and are distinct from baseline originals',async()=>{
 const client=makeClient((_sql,items)=>items.map((r,i)=>({...r,id:'id'+i,sourceId:'source'+i,billId:r.session+':'+r.identifier,identityKnown:'2026-12-17T21:00:00Z'})));
 const rows=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:'15486',legislatorId:'test'});
 const late=rows.find(r=>r.proposalKey==='2023-2024:SF5354');
 assert.ok(late);
 assert.equal(late.usableAfter,'2026-12-17T22:47:22.000Z');
 assert.ok(rows.some(r=>r.key.startsWith('author:')&&r.usableAfter==='2026-12-17T21:57:39.000Z'));
});

test('SF410 Cohasset introduction uses the exact 2025 session and an independent journal cutoff',async()=>{
 const client=makeClient((sql,items)=>sql.includes('p.day')?items.map(r=>({...r,billId:'sf410-cohasset-2025',identityKnown:'2026-12-17T20:00:00Z'})):[]);
 const rows=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:'15480',legislatorId:'test'});
 const row=rows.find(r=>r.proposalKey==='sf410-cohasset-2025');
 assert.ok(row);
 assert.equal(row.key,'author-journal:2025-2026:SF410:2025-01-21:15480');
 assert.match(row.question??'',/sole listed author/);
 assert.equal(row.source.recordRef,'Printed p. 130 (PDF p. 24), introduction');
 assert.equal(row.usableAfter,'2026-12-17T23:22:15.000Z');
 assert.equal(row.choice,null);
});

test('caption-selected receipts verify 92 edges without reclocking or duplicating older exact sources',async()=>{
 const {default: added}=await import('../src/forecasting/data/minnesota-senate-gambling-authorship-receipts-c.json');
 const {default: first}=await import('../src/forecasting/data/minnesota-senate-gambling-authorship-receipts.json');
 const {default: second}=await import('../src/forecasting/data/minnesota-senate-gambling-authorship-receipts-b.json');
 const prior=new Set([...manifest,...first,...second].map(r=>r.session+':'+r.identifier));
 assert.equal(added.length,40);
 assert.equal(added.flatMap(r=>r.authors).length,92);
 for(const r of added)assert.equal(prior.has(r.session+':'+r.identifier),false);
 const target=added[0].authors[0].lrlId;
 const client=makeClient((_sql,items)=>items.map((r,i)=>({...r,id:'edge'+i,sourceId:'snapshot'+i,
  billId:r.session+':'+r.identifier,identityKnown:'2026-12-17T20:00:00Z'})));
 const rows=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:target,legislatorId:'test'});
 const qualified=rows.find(r=>r.proposalKey===added[0].session+':'+added[0].identifier);
 assert.equal(qualified?.usableAfter,'2026-12-17T23:45:29.000Z');
});

test('three term-limited snapshot holds are instead retained as original, dated journal events',async()=>{
 for(const [lrlId,bills] of [['15503',['SF1','SF187']],['10013',['SF3323','SF623']]] as const){
  const client=makeClient((sql,items)=>sql.includes('p.day')?items.map(r=>({...r,billId:r.identifier,
   identityKnown:'2026-12-17T20:00:00Z'})):[]);
  const rows=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId,legislatorId:'test'});
  assert.deepEqual(rows.map(r=>r.proposalKey).sort(),[...bills].sort());
  assert.ok(rows.every(r=>r.key.startsWith('author-journal:')&&r.choice===null));
 }
});

test('successful coauthor motions use exact bills and dates but do not invent votes or duplicate snapshot keys',async()=>{
 const expected=[['15487',['2021-2022:SF2862:2022-03-10']],['15558',['2023-2024:SF3803:2024-04-02']],
  ['15386',['2025-2026:SF1124:2025-02-13','2025-2026:SF3152:2025-05-05']]] as const;
 for(const [lrlId,keys] of expected){
  const client=makeClient((_sql,items)=>items.map((r,i)=>({...r,id:'id'+i,sourceId:'source'+i,billId:r.session+':'+r.identifier,
   identityKnown:'2026-12-17T20:00:00Z'})));
  const rows=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId,legislatorId:'test'});
  const motions=rows.filter(r=>r.scope?.includes('addition by recorded motion')&&!r.key.includes(':2025-02-03:'));
  assert.deepEqual(motions.map(r=>r.key.replace(/^author-journal:/,'').replace(/:[0-9]+$/,'')).sort(),[...keys].sort());
  for(const motion of motions){
   assert.equal(motion.choice,null);
   assert.match(motion.source.recordRef,/motion prevailed/);
   assert.equal(motion.usableAfter,'2026-12-17T23:47:40.000Z');
   assert.ok(rows.some(r=>r.key.startsWith('author:')&&r.proposalKey===motion.proposalKey));
  }
 }
});

test('Feb 3 journal motions emit only exact historical bill bindings after verification',async()=>{
 const {default: packet}=await import('../src/forecasting/data/minnesota-senate-journal-20250203-coauthors.json');
 assert.equal(packet.actions.length,17);
 assert.equal(new Set(packet.actions.map(row=>row.lrlId)).size,11);
 const client=makeClient((sql,items)=>{
  if(!sql.includes('p.day'))return [];
  assert.match(sql,/m\.starts_on<=p\.day::date AND m\.ends_on>=p\.day::date/);
  return items.map(r=>({...r,billId:'exact-'+r.identifier,identityKnown:'2026-12-10T00:00:00Z'}));
 });
 const pha=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:'15583',legislatorId:'test'});
 assert.deepEqual(pha.map(r=>r.proposalKey),['exact-SF246','exact-SF463','exact-SF568']);
 const veterans=pha[2];
 assert.equal(veterans.key,'author-journal:2025-2026:SF568:2025-02-03:15583');
 assert.match(veterans.source.recordRef,/p\. 269 .*PDF p\. 33.*Hawj.*prevailed/);
 assert.equal(veterans.source.sha256,packet.sha);
 assert.ok(pha.every(r=>r.choice===null&&r.family==='bill_authorship'));
 const request={billId:'another-bill',membershipId:'projected-member',cutoff:packet.verifiedAt};
 assert.equal((await prepareMinnesotaForecastInput(request,async()=>pha)).modelInput.observations.length,0);
 assert.equal((await prepareMinnesotaForecastInput({...request,cutoff:'2026-12-19T01:29:00.000Z'},async()=>pha)).modelInput.observations.length,3);
 const ambiguous=makeClient((sql,items)=>sql.includes('p.day')?items.flatMap(r=>r.identifier==='SF568'?
  [{...r,billId:'a',identityKnown:packet.verifiedAt},{...r,billId:'b',identityKnown:packet.verifiedAt}]:[]):[]);
 assert.deepEqual(await readMinnesotaSenateAuthorshipReceipts(ambiguous,{lrlId:'15583',legislatorId:'test'}),[]);
});

test('original sports betting authorship chronologies preserve distinct bills and changing roles',async()=>{
 const {default: manifest}=await import('../src/forecasting/data/minnesota-senate-sports-betting-journal-authorships.json');
 assert.equal(manifest.actions.flatMap(e=>e.people).length,20);
 const client=makeClient((sql,items)=>sql.includes('p.day')?items.map(r=>({...r,billId:r.session+':'+r.identifier,identityKnown:'2026-12-17T20:00:00Z'})):[]);
 const frentz=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:'15481',legislatorId:'test'});
 assert.ok(frentz.some(r=>r.key.includes('SF1949:2024-03-25')&&r.source.recordRef.includes('p. 12891')));
 const f=frentz.filter(r=>r.proposalKey==='2025-2026:SF757');
 assert.equal(f.length,2);
 assert.ok(f.some(r=>r.key.includes('2025-01-30')&&r.question?.includes('introducer 4 of 5')&&r.source.recordRef.includes('p. 216')));
 assert.ok(f.some(r=>r.key.includes('2025-03-27')&&r.question?.includes('coauthor to chief author')));
 const quade=await readMinnesotaSenateAuthorshipReceipts(client,{lrlId:'15473',legislatorId:'test'});
 const q=quade.find(r=>r.key.includes('SF978:2025-02-06'));
 assert.ok(q);
 assert.match(q.source.recordRef,/p[.] 316 .*Marty/);
 assert.equal(q.usableAfter,manifest.verifiedAt);
 assert.ok([...frentz,...quade].every(r=>r.choice===null));
});

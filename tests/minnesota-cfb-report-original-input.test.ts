import assert from 'node:assert/strict';
import test from 'node:test';
import {previewProjectedMinnesotaCfbReportInput as prep} from '../src/forecasting/minnesota-cfb-report-original-input';
import houseDec17Batch from '../data/evidence/mn-cfb-report-input-house-dec17.json';
import dec17Batch from '../data/evidence/mn-cfb-report-input-senate-dec17.json';
import newBatch from '../data/evidence/mn-cfb-report-input-senate-batch-20261216.json';
import historicalBatch from '../data/evidence/mn-cfb-report-input-senate-2023-24.json';
import olderSenateBatch from "../data/evidence/mn-cfb-report-input-senate-2021-22.json";
import candidateSenateBatch from "../data/evidence/mn-cfb-report-input-senate-candidates-2021-22.json";
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const cutoff='2026-12-17T00:00:00Z';
const args={lrlId:'15649',subjectKey:'new-bill',cutoff};
test('three original CFB reports enter as separate principal and version-specific non-directional records',async()=>{
  for(const [id,reg,receipt,cash] of [['15649','19196',1513860,1973158],['15653','19229',105200,1639308],['15620','19233',665643,2104669]] as const){
    const {observations}=JSON.parse((await prep({...args,lrlId:id})).modelJson);
    assert.equal(observations.length,1);
    const [r]=observations;
    assert.equal(r.lrlId,id);
    assert.equal(r.financeReport.filerRegistrationNumber,reg);
    assert.equal(r.financeReport.reportVersion,'original_as_filed');
    assert.equal(r.financeReport.receiptsCents,receipt);
    assert.equal(r.financeReport.endingCashCents,cash);
    assert.equal(r.choice,null);
    assert.equal(r.proposalKey,null);
    assert.deepEqual(r.source.pages,[1,2]);
  }
});
test('a fresh original CFB report does not leak before verification and reaches the retained loader',async()=>{
  const before=await prep({...args,cutoff:'2026-02-04T00:00:00Z'});
  assert.deepEqual(before.modelInput.observations,[]);
  assert.doesNotMatch(before.modelJson,/19196|Doron|endingCash/);
  const t={legislatorId:'L',lrlId:args.lrlId,identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
  const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[t]:[]})};
  const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff});
  assert.deepEqual(retained.modelInput.observations.filter(x=>x.family==="finance"),(await prep(args)).modelInput.observations);
});

test('nine further verified principal originals reach forecast input without changing prior proof timing',async()=>{
  assert.equal(newBatch.records.length,9);
  assert.equal(new Set(newBatch.records.map(r=>r.lrlId)).size,9);
  const after='2026-12-17T02:10:00Z';
  for(const record of newBatch.records){
    const forMember={...args,lrlId:record.lrlId};
    const early=await prep({...forMember,cutoff:newBatch.verifiedBy});
    assert.deepEqual(early.modelInput.observations,[]);
    assert.doesNotMatch(early.modelJson,new RegExp(record.filerRegistrationNumber));
    const projected=await prep({...forMember,cutoff:after});
    const [r]=projected.modelInput.observations;
    assert.equal(projected.modelInput.observations.length,1);
    assert.equal(r.financeReport?.endingCashCents,record.totals.endingCashCents);
    assert.equal(r.financeReport?.loansOutstandingCents,record.totals.loansOutstandingCents);
    assert.equal(r.financeReport?.versionKey,record.versionKey);
    assert.equal(r.source.sha256,record.source.sha256);
    assert.equal(r.choice,null);
    assert.equal(r.proposalKey,null);
    const member={legislatorId:'L',lrlId:record.lrlId,identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
    const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[member]:[]})};
    const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff:after});
    assert.deepEqual(retained.modelInput.observations.filter(x=>x.financeReport),[r]);
  }
  assert.equal((await prep({...args,cutoff:newBatch.verifiedBy})).modelInput.observations.length,1);
});

test('27 further verified principal originals reach forecast input without changing prior proof timing',async()=>{
  assert.equal(dec17Batch.records.length,27);
  assert.equal(new Set(dec17Batch.records.map(r=>r.lrlId)).size,27);
  const after=new Date(Date.parse(dec17Batch.verifiedBy)+1000).toISOString();
  for(const record of dec17Batch.records){
    const forMember={...args,lrlId:record.lrlId};
    const early=await prep({...forMember,cutoff:dec17Batch.verifiedBy});
    assert.deepEqual(early.modelInput.observations,[]);
    assert.doesNotMatch(early.modelJson,new RegExp(record.filerRegistrationNumber));
    const projected=await prep({...forMember,cutoff:after});
    const [r]=projected.modelInput.observations;
    assert.equal(projected.modelInput.observations.length,1);
    assert.equal(r.financeReport?.endingCashCents,record.totals.endingCashCents);
    assert.equal(r.financeReport?.loansOutstandingCents,record.totals.loansOutstandingCents);
    assert.equal(r.financeReport?.versionKey,record.versionKey);
    assert.equal(r.source.sha256,record.source.sha256);
    assert.equal(r.choice,null);
    assert.equal(r.proposalKey,null);
    const member={legislatorId:'L',lrlId:record.lrlId,identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
    const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[member]:[]})};
    const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff:after});
    assert.deepEqual(retained.modelInput.observations.filter(x=>x.financeReport),[r]);
  }
  assert.equal((await prep({...args,cutoff:dec17Batch.verifiedBy})).modelInput.observations.length,1);
});

test('31 verified House originals appear in both input paths only after verification',async()=>{
  const all=[...houseDec17Batch.records,...dec17Batch.records,...newBatch.records];
  assert.equal(houseDec17Batch.records.length,31);
  assert.equal(new Set(all.map(r=>r.versionKey)).size,all.length);
  const after=new Date(Date.parse(houseDec17Batch.verifiedBy)+1).toISOString();
  for(const record of houseDec17Batch.records){
    const forMember={...args,lrlId:record.lrlId};
    const early=await prep({...forMember,cutoff:houseDec17Batch.verifiedBy});
    assert.deepEqual(early.modelInput.observations,[]);
    const projected=await prep({...forMember,cutoff:after});
    const [r]=projected.modelInput.observations;
    assert.equal(projected.modelInput.observations.length,1);
    assert.equal(r.financeReport?.versionKey,record.versionKey);
    assert.equal(r.financeReport?.receivedOn,record.receivedOn);
    assert.equal(r.source.sha256,record.source.sha256);
    assert.deepEqual(r.source.pages,[1,2]);
    for(const key of Object.keys(record.totals) as Array<keyof typeof record.totals>){
      assert.equal(r.financeReport?.[key],record.totals[key]);
    }
    assert.equal(r.choice,null);
    assert.equal(r.proposalKey,null);
    const member={legislatorId:'L',lrlId:record.lrlId,identifier:'HF999',sessionId:'S',sessionSlug:'2027-2028'};
    const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[member]:[]})};
    const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff:after});
    const retainedEarly=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff:houseDec17Batch.verifiedBy});
    assert.deepEqual(retained.modelInput.observations.filter(x=>x.financeReport),[r]);
    assert.deepEqual(retainedEarly.modelInput.observations.filter(x=>x.financeReport),[]);
  }
  assert.equal((await prep({...args,cutoff:houseDec17Batch.verifiedBy})).modelInput.observations.length,1);
});

test('verified 2023–24 CFB originals reach both input paths without backdating or filling blank debt fields',async()=>{
  assert.equal(historicalBatch.records.length,26);
  assert.equal(new Set(historicalBatch.records.map(r=>r.lrlId)).size,13);
  const after=new Date(Date.parse(historicalBatch.verifiedBy)+1).toISOString();
  const projectedById=new Map<string,Set<string>>();
  for(const rec of historicalBatch.records){
    const request={...args,lrlId:rec.lrlId};
    const key='cfb-report:'+rec.versionKey;
    const prop=await prep({...request,cutoff:after});
    const before=await prep({...request,cutoff:historicalBatch.verifiedBy});
    assert(!before.modelInput.observations.some(r=>r.key===key));
    assert.equal(before.modelInput.observations.filter(r=>r.financeReport?.versionKey.includes(':25:pcc:')).length,1);
    const rows=prop.modelInput.observations.filter(r=>r.key===key);
    assert.equal(rows.length,1);
    const [r]=rows;
    assert.equal(r.choice,null);
    assert.equal(r.proposalKey,null);
    assert.equal(r.source.sha256,rec.source.sha256);
    assert.equal(r.source.supportingOriginals?.[0].sha256,rec.identity.sha256);
    assert.equal(r.financeReport?.receivedOn,rec.receivedOn);
    assert.match(r.scope??'',/Historical Senate district/);
    for(const k of ['receiptsCents','expendituresAndDisbursementsCents','endingCashCents','loansOutstandingCents','unpaidObligationsCents'] as const){
      assert.equal(r.financeReport?.[k],rec.totals[k]);
    }
    const t={legislatorId:'L',lrlId:rec.lrlId,identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
    const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[t]:[]})};
    const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff:after});
    assert.deepEqual(retained.modelInput.observations.filter(x=>x.key===key),rows);
    const keys=projectedById.get(rec.lrlId)??new Set<string>();
    assert(!keys.has(key));
    keys.add(key);projectedById.set(rec.lrlId,keys);
  }
  assert.equal(historicalBatch.records.filter(x=>x.totals.loansOutstandingCents===null&&x.totals.unpaidObligationsCents===null).length,2);
  assert.deepEqual(historicalBatch.holds.map(x=>x.versionKey),['17994:23:pcc:YE:0:0']);
  const lang=await prep({...args,cutoff:after,lrlId:'15489'});
  assert(!lang.modelInput.observations.some(r=>r.financeReport?.versionKey==='17994:23:pcc:YE:0:0'));
});

test('2021–22 CFB originals reach both inputs and preserve redistricting context',async()=>{
  assert.equal(olderSenateBatch.records.length,8);
  assert.equal(new Set(olderSenateBatch.records.map(r=>r.lrlId)).size,4);
  const after=new Date(Date.parse(olderSenateBatch.verifiedBy)+1).toISOString();
  const changed: number[][]=[];
  for(const rec of olderSenateBatch.records){
    const key='cfb-report:'+rec.versionKey;
    const request={...args,lrlId:rec.lrlId};
    const early=await prep({...request,cutoff:olderSenateBatch.verifiedBy});
    assert(!early.modelInput.observations.some(x=>x.key===key));
    const rows=(await prep({...request,cutoff:after})).modelInput.observations.filter(x=>x.key===key);
    assert.equal(rows.length,1);
    const [r]=rows;
    assert.equal(r.choice,null);
    assert.equal(r.proposalKey,null);
    assert.equal(r.source.sha256,rec.source.sha256);
    assert.equal(r.source.supportingOriginals?.[0].sha256,rec.identity.sha256);
    for(const [k,value] of Object.entries(rec.totals)){
      assert.equal(r.financeReport?.[k as keyof NonNullable<typeof r.financeReport>],value);
    }
    assert(r.scope?.includes(`Historical Senate district ${rec.historicalSenateDistrict}.`));
    const t={legislatorId:'L',lrlId:rec.lrlId,identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
    const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[t]:[]})};
    const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff:after});
    assert.deepEqual(retained.modelInput.observations.filter(x=>x.key===key),rows);
    if(rec.historicalSenateDistrict!==rec.reportedSenateDistrict){
      changed.push([rec.historicalSenateDistrict,rec.reportedSenateDistrict]);
      assert(r.scope?.includes(`next-session Senate district ${rec.reportedSenateDistrict}.`));
    }
  }
  assert.deepEqual(changed,[[47,48],[7,8]]);
});

test('original early candidate reports reach both inputs without inferring Senate service',async()=>{
  assert.equal(candidateSenateBatch.records.length,13);
  assert.equal(new Set(candidateSenateBatch.records.map(r=>r.lrlId)).size,10);
  const after=new Date(Date.parse(candidateSenateBatch.verifiedBy)+1).toISOString();
  const different=[];
  for(const rec of candidateSenateBatch.records){
    const key='cfb-report:'+rec.versionKey;
    const request={...args,lrlId:rec.lrlId};
    const early=await prep({...request,cutoff:candidateSenateBatch.verifiedBy});
    assert(!early.modelInput.observations.some(r=>r.key===key));
    const rows=(await prep({...request,cutoff:after})).modelInput.observations.filter(r=>r.key===key);
    assert.equal(rows.length,1);
    const [r]=rows;
    assert.equal(r.choice,null);
    assert.equal(r.proposalKey,null);
    assert.equal(r.source.sha256,rec.source.sha256);
    assert.equal(r.source.supportingOriginals?.[0].sha256,rec.identity.sha256);
    assert(r.scope?.includes(`district on the filing: ${rec.senateCampaignDistrict}.`));
    assert(r.scope?.includes(`Subsequent Senate district: ${rec.subsequentSenateDistrict}.`));
    assert.match(r.scope??'',/Not evidence of Senate incumbency/);
    for(const [k,val] of Object.entries(rec.totals)){
      assert.equal(r.financeReport?.[k as keyof NonNullable<typeof r.financeReport>],val);
    }
    const id={legislatorId:'L',lrlId:rec.lrlId,identifier:'SF999',sessionId:'S',sessionSlug:'2027-2028'};
    const db={query:async(q:string)=>({rows:q.includes('SELECT l.id::text AS "legislatorId"')?[id]:[]})};
    const retained=await previewRetainedMinnesotaInput(db as never,{membershipId:'m',billId:'b',cutoff:after});
    assert.deepEqual(retained.modelInput.observations.filter(x=>x.key===key),rows);
    if(rec.senateCampaignDistrict!==rec.subsequentSenateDistrict)different.push([rec.senateCampaignDistrict,rec.subsequentSenateDistrict]);
  }
  assert.deepEqual(different,[[40,38],[57,56]]);
});

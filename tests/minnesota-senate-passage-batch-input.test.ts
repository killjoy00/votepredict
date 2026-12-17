import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-senate-journal-passage-batch-20261217.json';
import nextProof from '../data/evidence/mn-senate-journal-passage-batch-20261217-b.json';
import proxyProof from '../data/evidence/mn-senate-journal-passage-batch-20261217-c.json';
import fourthProof from '../data/evidence/mn-senate-journal-passage-batch-20261217-d.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const after=new Date(Date.parse(proof.verifiedBy)+1).toISOString(),lrlId='15545';
const all=[...proof.records,...nextProof.records,...proxyProof.records,...fourthProof.records];
const base=all.map(r=>({id:r.eventId,kind:'final_passage',subtype:null,proposalKey:'old-'+r.eventId,question:r.question,
  excerpt:null,choice:'yea',url:r.legacyUrl,sha:proof.legacySha256,fetched:'2026-07-01T00:00:00Z',
  admitted:'2026-07-01T00:00:00Z',published:null,event_day:r.day}));
const first=proof.records[0];
const match=(r:typeof first)=>({eventId:r.eventId,billId:'old-'+r.eventId,named:r.yeaCount+r.nayCount,distinctLrl:r.yeaCount+r.nayCount,
  bound:r.yeaCount+r.nayCount,hash:r.stableBallotSha256,targetCount:1,targetLrl:'lrl:'+lrlId,choice:'yea',
  voteId:r.eventId,choiceKnownAt:'2026-07-01T00:00:00Z'});
async function run(cutoff=after,change?:Partial<ReturnType<typeof match>>){
 const client={query:async(sql:string,args?:unknown[])=>{
   if(sql.includes('SELECT l.id::text AS "legislatorId"'))
    return {rows:[{legislatorId:'L',lrlId,identifier:'HF999',sessionId:'s',sessionSlug:'2027-2028'}]};
   if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:base};
   if(sql.includes('AS "distinctLrl"')&&args?.[8]==='senate'){
     const r=all.find(q=>q.billIdentifier===args?.[0]&&q.day===args?.[3]&&q.question===args?.[4]);
     return {rows:r?[{...match(r),...change}]:[]};
   }
   return {rows:[]};
 }};
 return (await previewRetainedMinnesotaInput(client as never,{membershipId:'m',billId:'new',cutoff}))
   .modelInput.observations.filter(r=>r.proposalKey?.startsWith('old-'));
}
test('the scoped Senate batch reaches the later preview without new vote keys',async()=>{
 assert.equal(proof.records.length,19);
 assert.equal(proof.holds.length,44);
 assert.equal(proof.records.reduce((sum,r)=>sum+r.yeaCount+r.nayCount,0),1264);
 const out=await run();
 assert.equal(out.length,19);
 assert.deepEqual(new Set(out.map(r=>r.key)),new Set(proof.records.map(r=>'vote:'+r.eventId)));
 for(const row of out){
   const r=proof.records.find(r=>'vote:'+r.eventId===row.key)!;
   assert.equal(row.source.sha256,r.source.sha256);
   assert.deepEqual(row.source.pages,r.pdfPages);
 }
});
test('same cutoff, wrong exact roll or changed member choice is not promoted',async()=>{
 for(const x of [await run(proof.verifiedBy),await run(after,{hash:'unknown'}),await run(after,{choice:'nay'}),
   await run(after,{targetLrl:'lrl:9999'}),await run(after,{bound:0})])assert.deepEqual(x,[]);
});

test('second source batch has its own cutoff and preserves every first-batch observation',async()=>{
  assert.equal(nextProof.records.length,16);
  assert.equal(nextProof.holds.length,76);
  assert.equal(nextProof.records.reduce((sum,r)=>sum+r.yeaCount+r.nayCount,0),1054);
  const before=await run(nextProof.verifiedBy);
  const later=await run(new Date(Date.parse(nextProof.verifiedBy)+1).toISOString());
  const prior=new Set(before.map(r=>r.key));
  assert.equal(before.length,19);
  assert.equal(later.length,35);
  assert.deepEqual(later.filter(r=>prior.has(r.key)),before);
  for(const r of nextProof.records){
    const result=later.find(row=>row.key==='vote:'+r.eventId);
    assert.equal(result?.source.sha256,r.source.sha256);
    assert.equal(result?.usableAfter,nextProof.verifiedBy);
  }
});

test('proxy and new journal receipts add only distinct existing vote keys at their own time',async()=>{
  assert.equal(proxyProof.records.length,29);
  assert.equal(proxyProof.holds.length,129);
  assert.equal(proxyProof.records.reduce((sum,r)=>sum+r.yeaCount+r.nayCount,0),1880);
  const prior=await run(proxyProof.verifiedBy);
  const next=await run(new Date(Date.parse(proxyProof.verifiedBy)+1).toISOString());
  assert.equal(prior.length,35);
  assert.equal(next.length,64);
  const promoted=new Map(next.map(r=>[r.key,r]));
  for(const row of prior)assert.deepEqual(promoted.get(row.key),row);
  for(const r of proxyProof.records){
    const row=promoted.get('vote:'+r.eventId);
    assert.equal(row?.source.sha256,r.source.sha256);
    assert.equal(row?.usableAfter,proxyProof.verifiedBy);
  }
});

test('fourth journal batch adds exact source-bound ballots under a separate knowledge cutoff',async()=>{
  assert.equal(fourthProof.records.length,34);
  assert.equal(fourthProof.holds.length,63);
  assert.equal(fourthProof.records.reduce((sum,r)=>sum+r.yeaCount+r.nayCount,0),2235);
  const before=await run(fourthProof.verifiedBy);
  const eligible=new Date(Date.parse(fourthProof.verifiedBy)+1).toISOString();
  const after=await run(eligible);
  assert.equal(before.length,64);
  assert.equal(after.length,98);
  const matched=new Map(after.map(r=>[r.key,r]));
  for(const prior of before)assert.deepEqual(matched.get(prior.key),prior);
  for(const r of fourthProof.records){
    const row=matched.get('vote:'+r.eventId);
    assert.equal(row?.usableAfter,fourthProof.verifiedBy);
    assert.equal(row?.source.sha256,r.source.sha256);
    assert.deepEqual(row?.source.pages,r.pdfPages);
  }
  assert.deepEqual(await run(eligible,{targetLrl:'lrl:9999'}),[]);
});

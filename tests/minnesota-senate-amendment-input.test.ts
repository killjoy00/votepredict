import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-senate-journal-amendment-batch-20261217.json';
import moreProof from '../data/evidence/mn-senate-journal-amendment-batch-20261217-b.json';
import {enrichMinnesotaSenatePassageBatchInput} from '../src/forecasting/minnesota-senate-passage-batch-input';
import type {MinnesotaInputObservation} from '../src/forecasting/minnesota-input-preview';

const r=proof.records[0], total=r.yeaCount+r.nayCount, now=proof.verifiedBy;
const after=new Date(Date.parse(now)+1).toISOString();
const target={lrlId:'15545',legislatorId:'L',cutoff:after};
const vote:MinnesotaInputObservation={key:'vote:v',family:'other_legislative_vote',lrlId:target.lrlId,
  proposalKey:'old-bill',question:r.question,excerpt:null,choice:'nay',usableAfter:'2026-08-01T00:00:00Z',
  source:{url:r.legacyUrl,sha256:proof.legacySha256,recordRef:'legacy-amendment'}};
const match={eventId:r.eventId,billId:'old-bill',named:total,bound:total,distinctLrl:total,hash:r.stableBallotSha256,
  targetCount:1,targetLrl:'lrl:'+target.lrlId,choice:'nay',voteId:'v',choiceKnownAt:'2026-08-01T00:00:00Z'};
function reader(rows:Partial<typeof match>[], onQuery?:(sql:string,args:unknown[])=>void){
  return {query:async(sql:string,args:unknown[])=>{
    onQuery?.(sql,args);
    return {rows};
  }} as never;
}
test('original amendment enters as the same non-passage observation with exact recorded outcome', async()=>{
  const out=await enrichMinnesotaSenatePassageBatchInput(reader([match],(sql,args)=>{
    assert.match(sql,/NOT ve.is_passage AND ve.vote_kind='amendment' AND ve.passed=\$11::boolean/);
    assert.equal(args[10],r.amendmentPassed);
    assert.equal(args[0],r.billIdentifier);
  }),target,[vote]);
  assert.equal(out.length,1);
  assert.equal(out[0].key,vote.key);
  assert.equal(out[0].family,'other_legislative_vote');
  assert.equal(out[0].source.sha256,r.source.sha256);
  assert.equal(out[0].usableAfter,now);
  assert.match(out[0].scope??'',/not passage/);
  assert.equal(proof.records.reduce((s,r)=>s+r.yeaCount+r.nayCount,0),929);
});
test('amendment receipt cannot overwrite a sourced copy, change identity, duplicate, or leak at cutoff',async()=>{
  for(const rows of [[{...match,eventId:'other'}],[{...match,billId:'companion'}],[match,match],
    [{...match,choice:'yea'}],[{...match,targetLrl:'lrl:9999'}],[{...match,hash:'incorrect'}]])
      assert.deepEqual(await enrichMinnesotaSenatePassageBatchInput(reader(rows),target,[vote]),[vote]);
  assert.deepEqual(await enrichMinnesotaSenatePassageBatchInput(reader([match],()=>assert.fail('cutoff query')),
    {...target,cutoff:now},[vote]),[vote]);
  const verified={...vote,source:{...vote.source,sha256:r.source.sha256}};
  assert.deepEqual(await enrichMinnesotaSenatePassageBatchInput(reader([match],()=>assert.fail('overwrite')),
    target,[verified]),[verified]);
});

test('second amendment batch keeps its own verification time and cannot relabel the first batch',async()=>{
  const added=moreProof.records[0];
  const n=added.yeaCount+added.nayCount;
  const laterVote={...vote,question:added.question,source:{...vote.source,url:added.legacyUrl}};
  const binding={...match,eventId:added.eventId,named:n,distinctLrl:n,bound:n,hash:added.stableBallotSha256};
  const laterCutoff=new Date(Date.parse(moreProof.verifiedBy)+1).toISOString();
  const read=reader([binding],(sql,args)=>{
    assert.match(sql,/vote_kind='amendment'/);
    assert.equal(args[10],added.amendmentPassed);
  });
  const out=await enrichMinnesotaSenatePassageBatchInput(read,{...target,cutoff:laterCutoff},[laterVote]);
  assert.equal(out[0].usableAfter,moreProof.verifiedBy);
  assert.equal(out[0].source.sha256,added.source.sha256);
  assert.equal(out[0].key,laterVote.key);
  assert.deepEqual(await enrichMinnesotaSenatePassageBatchInput(reader([binding],()=>assert.fail('future receipt')),
    {...target,cutoff:moreProof.verifiedBy},[laterVote]),[laterVote]);
  assert.equal(moreProof.records.length,37);
  assert.equal(moreProof.records.reduce((s,r)=>s+r.yeaCount+r.nayCount,0),2450);
});

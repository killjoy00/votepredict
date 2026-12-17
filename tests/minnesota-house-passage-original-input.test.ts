import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-hf100-house-journal-originals-20261216.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const after='2026-12-17T01:43:00Z';
const historical='historical-hf100';
const base={id:'named-row',kind:'final_passage',subtype:null,proposalKey:historical,question:proof.events[0].oldQuestion,
  excerpt:null,choice:'yea',url:proof.url,sha:proof.contentSha256,fetched:'2025-01-01T00:00:00Z',
  admitted:'2025-01-01T00:00:00Z',published:null,event_day:'2023-04-25'};
const [first,second]=proof.events;
const data=[base,{...base,id:'separate-repassage',question:second.oldQuestion,event_day:second.day}];
const hit=(day:string)=>{
  const e=day===first.day?first:second;
  return {eventId:day,billId:historical,named:130,distinctLrl:130,bound:130,hash:e.stableBallotSha256,
    targetCount:1,targetLrl:'lrl:15560',choice:'yea',voteId:day===first.day?base.id:data[1].id,choiceKnownAt:base.admitted};
};
async function preview(cutoff=after,alter:Partial<ReturnType<typeof hit>>={}){
  const query=async(sql:string,args?:unknown[])=>{
    if(sql.includes('SELECT l.id::text AS "legislatorId"')) return {rows:[{legislatorId:'L',lrlId:'15560',identifier:'new',sessionId:'S',sessionSlug:'2027-2028'}]};
    if(sql.includes('AS "distinctLrl"')&&args?.[8]==='house') return {rows:[{...hit(String(args[3])),...alter}]};
    if(sql.includes('FROM member_votes mv JOIN memberships old')) return {rows:data};
    return {rows:[]};
  };
  return (await previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'b',cutoff})).modelInput.observations;
}
test('two existing canonical ballots receive separate original journals without duplication',async()=>{
  const result=await preview();
  assert.equal(result.length,2);
  for(const [i,row] of result.entries()){
    assert.equal(row.key,'vote:'+data[i].id);
    assert.equal(row.proposalKey,historical);
    assert.equal(row.choice,'yea');
    assert.equal(row.question,proof.events[i].question);
    assert.equal(row.source.sha256,proof.events[i].sha256);
    assert.deepEqual(row.source.supportingOriginals,[{url:proof.url,sha256:proof.contentSha256,pages:[]}]);
  }
});
test('future, partial, conflicting or wrong vote binding preserves the original existing rows',async()=>{
  for(const result of [await preview(proof.verifiedBy),await preview(after,{hash:'changed'}),
    await preview(after,{bound:129}),await preview(after,{targetLrl:'lrl:99999'}),await preview(after,{voteId:'another-vote'}),
    await preview(after,{choiceKnownAt:'2026-12-18T00:00:00Z'})]){
    assert.equal(result.length,2);
    assert.deepEqual(result.map(r=>r.question),data.map(r=>r.question));
    assert.ok(result.every(r=>r.source.sha256===proof.contentSha256));
  }
});

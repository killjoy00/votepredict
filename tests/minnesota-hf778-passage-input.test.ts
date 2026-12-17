import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-hf778-house-journal-original-20261217.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const [event]=proof.events;
const old={id:'munson-hf778-passage',kind:'final_passage',subtype:null,proposalKey:'historical-hf778',question:event.oldQuestion,
  excerpt:null,choice:'nay',url:proof.url,sha:proof.contentSha256,fetched:'2025-12-01T00:00:00Z',admitted:'2025-12-01T00:00:00Z',
  published:null,event_day:event.day};
const match={eventId:event.eventId,billId:old.proposalKey,named:127,distinctLrl:127,bound:127,hash:event.stableBallotSha256,
  targetCount:1,targetLrl:'lrl:15496',choice:'nay',voteId:old.id,choiceKnownAt:old.admitted};
const after=new Date(Date.parse(proof.verifiedBy)+1).toISOString();
async function run(cutoff=after,change:Partial<typeof match>={}){
  const query=async(sql:string,args?:unknown[])=>{
    if(sql.includes('SELECT l.id::text AS "legislatorId"'))
      return {rows:[{legislatorId:'L',lrlId:'15496',identifier:'HF999',sessionId:'new-session',sessionSlug:'2027-2028'}]};
    if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:[old]};
    if(sql.includes('AS "distinctLrl"')&&args?.[0]==='HF778'){
      assert.deepEqual(args?.slice(0,5),['HF778','2021-2022',proof.url,event.day,event.oldQuestion]);
      return {rows:[{...match,...change}]};
    }
    return {rows:[]};
  };
  return (await previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'new',cutoff}))
    .modelInput.observations.filter(r=>r.proposalKey===old.proposalKey);
}
test('HF778 package nay includes official journal and exact sixth engrossment, using the original vote key',async()=>{
  const result=await run();
  assert.equal(result.length,1);
  const [row]=result;
  assert.equal(row.key,'vote:'+old.id);
  assert.equal(row.choice,'nay');
  assert.equal(row.source.sha256,event.sha256);
  assert.deepEqual(row.source.pages,[16]);
  assert.ok(row.source.supportingOriginals?.some(s=>s.url===event.version.url&&s.sha256===event.version.sha256));
  assert.match(row.scope??'',/not an individual stance on mobile betting/);
});
test('same cutoff, wrong receipt or unstable ballot cannot attach new source proof',async()=>{
  for(const rows of [await run(proof.verifiedBy),await run(after,{eventId:'wrong'}),await run(after,{hash:'wrong'}),
    await run(after,{targetLrl:'lrl:19999'}),await run(after,{bound:126})]){
    assert.equal(rows.length,1);
    assert.equal(rows[0].source.sha256,old.sha);
    assert.equal(rows[0].source.supportingOriginals,undefined);
  }
});

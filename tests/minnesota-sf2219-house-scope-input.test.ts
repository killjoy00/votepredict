import assert from 'node:assert/strict';
import test from 'node:test';
import proof from '../data/evidence/mn-sf2219-house-scope-conflict-20261217.json';
import {previewRetainedMinnesotaInput} from '../src/forecasting/minnesota-input-corpus';

const [event]=proof.events;
const old={id:'hf-sf2219-existing',kind:'final_passage',subtype:null,proposalKey:'sf2219-historical',question:event.oldQuestion,
  excerpt:null,choice:'yea',url:proof.url,sha:proof.contentSha256,fetched:'2025-12-01T00:00:00Z',admitted:'2025-12-01T00:00:00Z',
  published:null,event_day:event.day};
const match={eventId:event.eventId,billId:old.proposalKey,named:129,distinctLrl:129,bound:129,hash:event.stableBallotSha256,
  targetCount:1,targetLrl:'lrl:15507',choice:old.choice,voteId:old.id,choiceKnownAt:old.admitted};
const after=new Date(Date.parse(proof.verifiedBy)+1).toISOString();
async function run(cutoff=after,change:Partial<typeof match>={}){
  const query=async(sql:string,args?:unknown[])=>{
    if(sql.includes('SELECT l.id::text AS "legislatorId"'))
      return {rows:[{legislatorId:'L',lrlId:'15507',identifier:'HF999',sessionId:'new-session',sessionSlug:'2027-2028'}]};
    if(sql.includes('FROM member_votes mv JOIN memberships old'))return {rows:[old]};
    if(sql.includes('AS "distinctLrl"')&&args?.[0]==='SF2219'&&args?.[8]==='house'){
      assert.deepEqual(args.slice(0,5),['SF2219','2023-2024',proof.url,event.day,event.oldQuestion]);
      return {rows:[{...match,...change}]};
    }
    return {rows:[]};
  };
  const v=await previewRetainedMinnesotaInput({query} as never,{membershipId:'m',billId:'new',cutoff});
  return {rows:v.modelInput.observations.filter(r=>r.proposalKey===old.proposalKey),audit:v.audit};
}
test('SF2219 House roll is retained as scope-disputed context, not issue-level passage evidence',async()=>{
  const {rows}=await run();
  assert.equal(rows.length,1);
  const [r]=rows;
  assert.equal(r.family,'bill_or_member_context');
  assert.equal(r.key,'vote:'+old.id);
  assert.equal(r.choice,old.choice);
  assert.equal(r.source.sha256,event.sha256);
  assert.deepEqual(r.source.pages,[583,584]);
  assert.equal(r.source.supportingOriginals?.length,5);
  assert.match(r.scope??'',/exact voted policy text is not/);
});
test('historical bytes stay unchanged; an unproved post-cutoff replacement cannot leak the legacy category',async()=>{
  const early=await run(proof.verifiedBy);
  assert.equal(early.rows.length,1);
  assert.equal(early.rows[0].family,'final_passage');
  assert.equal(early.rows[0].source.sha256,old.sha);
  const changed=await run(after,{hash:'changed'});
  assert.deepEqual(changed.rows,[]);
  assert.ok(changed.audit.some(x=>x.key==='vote:'+old.id&&x.reason==='source_conflict'));
});

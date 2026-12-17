import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareMinnesotaForecastInput as prepare, type MinnesotaInputObservation as Observation } from '../src/forecasting/minnesota-input-preview';
import { previewRetainedMinnesotaInput } from '../src/forecasting/minnesota-input-corpus';

const request={membershipId:'m',billId:'b',cutoff:'2026-12-12T00:00:00Z'};
const original:Observation={key:'same-question',family:'final_passage',lrlId:'15691',proposalKey:'b',
  source:{url:'https://house.mn.gov/original',sha256:'a'.repeat(64),recordRef:'official-1'},
  question:'Original question',excerpt:null,choice:'yea',usableAfter:'2026-12-10T00:00:00Z'};
const future:Observation={...original,family:'other_legislative_vote',key:'later-amendment',question:'Future policy outcome',
  source:{url:'https://house.mn.gov/future-roll',sha256:'b'.repeat(64),recordRef:'late'},usableAfter:'2026-12-13T00:00:00Z'};
test('the final historical payload is byte-identical after a future correction or held row arrives',async()=>{
  const earlier=await prepare(request,async()=>[original]);
  const correction={...original,choice:'nay' as const,usableAfter:future.usableAfter};
  const timingUnknown={...future,key:'unknown',usableAfter:null,hold:'public_timing_unproved' as const};
  const supplemented=await prepare(request,async()=>[future,correction,original,timingUnknown]);
  assert.equal(supplemented.modelJson,earlier.modelJson);
  assert.equal(supplemented.audit.length,3);
  assert.doesNotMatch(supplemented.modelJson,/future-roll|later-amendment|unknown.*audit|not_available_at_cutoff/);
  const later=await prepare({...request,cutoff:'2026-12-14T00:00:00Z'},async()=>[future,original,timingUnknown]);
  const added=later.modelInput.observations.find(x=>x.key==='later-amendment');
  assert.equal(added?.source.recordRef,'late');
  assert.equal(added?.family,'other_legislative_vote');
  assert.ok(later.audit.some(r=>r.key==='unknown'));
});
test('input accepts an exact replay once and fails closed on same-key conflicting choices',async()=>{
  const replay=await prepare(request,async()=>[original,original]);
  assert.equal(replay.modelInput.observations.length,1);
  assert.equal(replay.audit[0].reason,'duplicate_record');
  const conflict=await prepare(request,async()=>[original,{...original,choice:'nay'}]);
  assert.deepEqual(conflict.modelInput.observations,[]);
  assert.equal(conflict.audit[0].reason,'conflicting_visible_revisions');
});
test('the repo/DB preview boundary preserves source families and holds',async()=>{
  const scoped={legislatorId:'L',lrlId:'15691',identifier:'SF999',sessionId:'S',sessionSlug:'2025-2026'};
  const retained={id:'123',kind:'fact',subtype:'finance_filing_context',proposalKey:null,question:'Filing',excerpt:null,choice:'yea',
    url:'https://cfb.mn.gov/record',sha:'c'.repeat(64),fetched:'2026-12-10T00:00:00Z',admitted:'2026-12-11T00:00:00Z',published:null,event_day:null};
  const version={...retained,id:'v1',question:'version-1',proposalKey:'b',published:'2026-12-09T12:00:00Z'};
  const db={query:async(q:string)=>({rows:q.includes('ei.evidence_kind AS kind')?[retained]:q.includes('FROM bill_versions')?[version]:(q.includes('FROM member_votes')||q.includes('FROM senate_bill_authors')||q.includes('CROSS JOIN LATERAL'))?[]:[scoped]})};
  const preview=await previewRetainedMinnesotaInput(db as never,request);
  assert.equal(preview.modelInput.observations.length,2);
  const row=preview.modelInput.observations.find(x=>x.family==='finance');
  assert.equal(row?.choice,null);
  assert.equal(row?.source.recordRef,'123');
  assert.ok(preview.audit.some(r=>r.family==='municipal_decision'&&r.reason==='not_available_at_cutoff'));
  assert.doesNotMatch(preview.modelJson,/blainemn|municipal:/);
  const tooMany={query:async(q:string)=>({rows:q.includes('ei.evidence_kind AS kind')?[retained,retained]:[scoped]})};
  await assert.rejects(previewRetainedMinnesotaInput(tooMany as never,request,1),/no partial payload/);
});

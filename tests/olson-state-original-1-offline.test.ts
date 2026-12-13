import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {matchesStateLedger,matchesStatePair,reviewOfflineOlsonStateBatch} from '../scripts/review-olson-state-original-1-offline';
import type mapping from '../docs/evaluation/source-proof/2027-olson-state-original-1-review-20261212.json';

const proof = readFileSync('docs/evaluation/source-proof/2027-olson-state-original-1-review-20261212.json');
const m:typeof mapping = JSON.parse(proof.toString());
const hash = (b:Buffer) => createHash('sha256').update(b).digest('hex');
const runId='49050494583:1', day='2026-12-12', batch='state-original-1';
const events = ['started','completed'].map(state => ({
  mediaType:'application/vnd.votepredict.2027-preseason-archive-event+json',
  bytes:Buffer.from(JSON.stringify({
    schemaVersion:'2027-preseason-archive-event-v1',runId,day,batch,state,
    auth:'existing-protected-neon-role-switch',
    summary:state==='started' ? undefined : {batch,targets:29,attempted:29,bytes:5906302,
      rawBodiesRetained:29,previouslyArchived:0,failed:0,newVotesInserted:0,servingEvidenceCreated:0}
  }))
}));

// Synthetic bytes can exercise the inner checker only. They can never satisfy
// the reviewed receipt digests or substitute for real retained originals.
function fixture(pin=m.additionalPins[0], overrides:Record<string,unknown>={}, magic='%PDF-') {
  const bytes = Buffer.alloc(pin.bodyBytes);
  bytes.write(magic);
  const original = {mediaType:'application/pdf', bytes};
  const bodySha256 = hash(bytes);
  const receipt = {
    mediaType:'application/vnd.votepredict.2027-preseason-state-original-review+json',
    bytes:Buffer.from(JSON.stringify({
      schemaVersion:'2027-state-original-review-v1',ownerIssue:1697,
      rosterSha256:'3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd',
      sourceUrl:pin.target.sourceUrl,sourceKind:'michigan_house_journal_pdf',target:pin.target,
      batch,runId,observedAt:'2026-12-13T01:00:00.000Z',bodySha256,bodyBytes:bytes.length,
      discoveryRunId:'47573315938',locatedNamedChoiceCandidates:pin.floor.length,
      unresolvedChoicesOrRolls:0,rawBodyRetained:true,reviewRequired:true,
      servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,...overrides
    }))
  };
  return {pin:{...pin,bodySha256,receipt:hash(receipt.bytes)},pair:{receipt,original}};
}

test('Olson state mapping binds the separate ledger, keys and report-only committee dates',()=>{
  assert.equal(createHash('sha1').update('blob '+proof.length+'\0').update(proof).digest('hex'),
    '6cdfc9036fbc146fad01f5c99b26be4038c19b36');
  assert.deepEqual(events.map(i=>hash(i.bytes)),[m.startSha,m.terminalSha]);
  assert.equal(matchesStateLedger(events),true);
  assert.equal(matchesStateLedger([events[1],events[0]]),false);
  assert.equal(matchesStateLedger([events[0],events[0]]),false);
  assert.equal(matchesStateLedger([events[0],{...events[1],mediaType:'application/json'}]),false);
  assert.equal(matchesStateLedger([events[0],{...events[1],bytes:Buffer.from(
    events[1].bytes.toString().replace('completed','partial_failure'))}]),false);
  assert.equal(new Set(m.additionalPins.map(p=>p.receipt)).size,14);
  assert.equal(new Set(m.additionalPins.map(p=>p.target.sourceUrl)).size,14);
  assert.equal(new Set(m.additionalPins.flatMap(p=>p.floor)).size,463);
  assert.equal(new Set(m.additionalPins.flatMap(p=>p.committee)).size,11);
  assert.equal(m.additionalPins.reduce((sum,p)=>sum+p.bodyBytes,0),2297542);
  assert.equal(m.summary.readerApprovedNamedBeforeReview,249);
  assert.equal(m.summary.withheldFromCurrentReader,1507);
  assert.equal(m.summary.excludedNonchoices,28);
});

test('Olson state pair rejects altered bytes, wrong media and rehashed receipt field drift',()=>{
  for (const pin of m.additionalPins) {
    const f=fixture(pin);
    assert.equal(matchesStatePair(f.pin,f.pair),true);
    assert.equal(matchesStatePair(pin,f.pair),false);
    f.pair.original.bytes[7] ^= 1;
    assert.equal(matchesStatePair(f.pin,f.pair),false);
  }
  for(const change of [{lrlId:'15701'},{runId:'47663053740:1'},{batch:'government-document-1'},
    {servingEligible:true},{reviewRequired:false},{modelWeight:1},{canonicalWriteAllowed:true},
    {target:{}},{observedAt:'2026-12-14T00:00:00.000Z'},{sourceUrl:'wrong'},
    {locatedNamedChoiceCandidates:0},{sourceKind:'historical_government_document_pdf'}]){
    const f=fixture(undefined,change);
    assert.equal(matchesStatePair(f.pin,f.pair),false);
  }
  const f=fixture(undefined,{},'other');
  assert.equal(matchesStatePair(f.pin,f.pair),false);
  for (const field of ['original','receipt'] as const) {
    const x=fixture();
    x.pair[field].mediaType='application/octet-stream';
    assert.equal(matchesStatePair(x.pin,x.pair),false);
  }
});

test('Olson offline batch cannot authorize its own fixtures or reuse a duplicate or missing ledger',()=>{
  const fixtures=m.additionalPins.map(pin=>fixture(pin));
  const pairs=fixtures.map(i=>i.pair);
  const drift=Buffer.from(JSON.stringify({...m,additionalPins:fixtures.map(f=>f.pin)},null,2)+'\n');
  const held={state:'held',floor:0,committeeReportOnly:0,displayApproved:false};
  assert.deepEqual(reviewOfflineOlsonStateBatch(drift,events,pairs),held);
  for(const ledger of [events,[],events.slice(1),[...events].reverse(),[events[0],events[0]]]){
    assert.deepEqual(reviewOfflineOlsonStateBatch(proof,ledger,pairs),held);
  }
  assert.deepEqual(reviewOfflineOlsonStateBatch(proof,events,pairs.slice(1)),held);
  assert.deepEqual(reviewOfflineOlsonStateBatch(proof,events,Array(14).fill(pairs[0])),held);
})

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseHouseRecoveryManifest,verifyHouseOriginal,assertPinnedHouseRetryMotion} from '../src/operations/2027-preseason-house-original-recovery.js';
import {buildHouse6RetryPins,assertHouse6RetryPin,HOUSE6_REPLAY_BLOB} from '../src/operations/2027-preseason-house6-exact-retry.js';

const manifest=readFileSync('docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json','utf8');
const targets=()=>parseHouseRecoveryManifest(manifest)['government-house-6'];

test('House-6 selects the single frozen alias, not 28 already retained sources',()=>{
 const raw=readFileSync('docs/evaluation/source-proof/2027-minnesota-house6-exact-source-replay-20261210.json');
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),HOUSE6_REPLAY_BLOB);
 const packet=JSON.parse(raw.toString('utf8')),docs=targets(),pins=buildHouse6RetryPins(docs);
 assert.equal(pins.size,1);
 const [url,p]=[...pins.entries()][0],d=docs.find(d=>d.url===url)!;
 assert.equal(docs.filter(d=>!pins.has(d.url)).length,28);
 assert.equal(p.bodySha256,packet.source.bodySha256);assert.equal(p.bodyBytes,packet.source.bodyBytes);assert.equal(p.legacyParsedEvents,3);
 const v=d.votes[0],c=packet.source.legacyComparisons[0],pin=p.comparisons.get(v.eventKey)!;
 assert.deepEqual([pin.eventKey,pin.panelEventKey,pin.priorMotionSha256,pin.currentMotionSha256,pin.fields],[c.eventKey,c.panelEventKey,c.priorMotionSha256,c.currentMotionSha256,[]]);
 assert.equal(assertPinnedHouseRetryMotion(p,v,{motionText:c.reparsedMotion,voteKind:c.reparsedVoteKind}),false);
 assertHouse6RetryPin(d,p);
 assert.throws(()=>verifyHouseOriginal(d,Buffer.from('different bytes'),p),/BODY_PIN/);
 for(const wrong of [c.eventKey,...packet.excludedOtherPanels.map((p:{panelEventKey:string})=>p.panelEventKey)]){
  assert.throws(()=>assertHouse6RetryPin(d,{...p,comparisons:new Map([[v.eventKey,{...pin,panelEventKey:wrong}]])}),/HOUSE6_RETRY_PIN/);
 }
 assert.throws(()=>assertHouse6RetryPin(d,{...p,house3:true}),/HOUSE6_RETRY_PIN/);
 assert.throws(()=>assertHouse6RetryPin(d,{...p,comparisons:new Map([[v.eventKey,{...pin,fields:['motionText']}]])}),/HOUSE6_RETRY_PIN/);
});

test('House-6 rejects changed canonical identity, choice, tally, page, date, motion and scope',()=>{
 for(const mutate of [
  (d:ReturnType<typeof targets>[number])=>{d.lrlId='15393'},
  (d:ReturnType<typeof targets>[number])=>{d.oldBodySha='0'.repeat(64)},
  (d:ReturnType<typeof targets>[number])=>{d.votes[0].eventKey+=':drift'},
  (d:ReturnType<typeof targets>[number])=>{d.votes[0].choice='nay'},
  (d:ReturnType<typeof targets>[number])=>{d.votes[0].yeas++},
  (d:ReturnType<typeof targets>[number])=>{d.votes[0].date='2021-01-29'},
  (d:ReturnType<typeof targets>[number])=>{d.votes[0].journalPage='250'},
  (d:ReturnType<typeof targets>[number])=>{d.votes[0].motion+=' drift'},
  (d:ReturnType<typeof targets>[number])=>{d.votes[0].voteKind='other'},
 ]){
  const docs=targets(),pins=buildHouse6RetryPins(docs),d=docs.find(d=>pins.has(d.url))!;
  mutate(d);assert.throws(()=>buildHouse6RetryPins(docs),/HOUSE6_RETRY_/);
 }
 assert.throws(()=>buildHouse6RetryPins(parseHouseRecoveryManifest(manifest)['government-house-3']),/HOUSE6_RETRY_/);
});

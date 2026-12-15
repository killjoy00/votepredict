import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseHouseRecoveryManifest,verifyHouseOriginal,assertPinnedHouseRetryMotion} from '../src/operations/2027-preseason-house-original-recovery.js';
import {validateHouse3RetryTargets,buildHouse3RetryPins,assertHouse3RetryPin,HOUSE3_REPLAY_BLOB,HOUSE3_REPLAY_RUN} from '../src/operations/2027-preseason-house3-exact-retry.js';

const manifest=readFileSync('docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json','utf8');
const batch=()=>parseHouseRecoveryManifest(manifest)['government-house-3'];
test('exact retry selects only three frozen sources and nine canonical choices',()=>{
 const targets=batch(), selected=validateHouse3RetryTargets(targets);
 assert.equal(HOUSE3_REPLAY_BLOB,'1c10da49249a7bfa7255226fd60382a394de70ef');
 assert.equal(HOUSE3_REPLAY_RUN,'48390349545');
 assert.deepEqual(selected.map(t=>t.url.split('=').at(-1)).sort(),['HF0445','HF1077','HF3035']);
 assert.equal(selected.reduce((n,t)=>n+t.votes.length,0),9);
 assert.equal(targets.length-selected.length,26);
 const pins=buildHouse3RetryPins(targets);
 assert.equal([...pins.values()].reduce((n,p)=>n+[...p.comparisons.values()].filter(c=>c.eventKey!==c.panelEventKey).length,0),6);
 assert.equal([...pins.values()].reduce((n,p)=>n+[...p.comparisons.values()].filter(c=>c.fields.includes('motionText')).length,0),1);
 const first=selected[0],pin=pins.get(first.url)!;
 assert.throws(()=>verifyHouseOriginal(first,Buffer.from('changed source bytes'),pin),/BODY_PIN/);
 const unapproved=targets.find(t=>!selected.includes(t))!;
 assert.throws(()=>assertHouse3RetryPin(unapproved,pin),/HOUSE3_RETRY_/);
 for(const d of selected){
  const p=pins.get(d.url)!;
  assertHouse3RetryPin(d,p);
  const [k,v]=[...p.comparisons.entries()][0];
  for(const c of [{...v,panelEventKey:v.panelEventKey+':drift'},{...v,currentMotionSha256:'0'.repeat(64)},{...v,fields:['voteKind']} ]){
   const comparisons=new Map(p.comparisons);comparisons.set(k,c);
   assert.throws(()=>assertHouse3RetryPin(d,{...p,comparisons}),/HOUSE3_RETRY_PIN/);
  }
 }
});
test('reject exact identity, source, canonical key, choice, tally, date, page, motion and fingerprint drift',()=>{
 const mutations=[
  (d:ReturnType<typeof batch>[number])=>{d.lrlId='15393'},
  (d:ReturnType<typeof batch>[number])=>{d.oldBodySha='0'.repeat(64)},
  (d:ReturnType<typeof batch>[number])=>{d.votes[0].eventKey+=':extra'},
  (d:ReturnType<typeof batch>[number])=>{d.votes[0].sourceName='Other'},
  (d:ReturnType<typeof batch>[number])=>{d.votes[0].choice=d.votes[0].choice==='yea'?'nay':'yea'},
  (d:ReturnType<typeof batch>[number])=>{d.votes[0].yeas++},
  (d:ReturnType<typeof batch>[number])=>{d.votes[0].date='2021-01-01'},
  (d:ReturnType<typeof batch>[number])=>{d.votes[0].journalPage='999'},
  (d:ReturnType<typeof batch>[number])=>{d.votes[0].motion+=' drift'},
  (d:ReturnType<typeof batch>[number])=>{d.votes[0].url='https://example.com/'}
 ];
 for(const mutate of mutations){
  const targets=batch(), [d]=validateHouse3RetryTargets(targets);
  mutate(d);assert.throws(()=>validateHouse3RetryTargets(targets),/HOUSE3_RETRY_/);
 }
 assert.throws(()=>validateHouse3RetryTargets(parseHouseRecoveryManifest(manifest)['government-house-2']),/HOUSE3_RETRY_/);
});

test('all compiled pins agree with immutable source-owner packet and actual reparsed motion text',()=>{
 const raw=readFileSync('docs/evaluation/source-proof/2027-minnesota-house3-exact-source-replay-20261209.json');
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),HOUSE3_REPLAY_BLOB);
 const packet=JSON.parse(raw.toString('utf8'));
 const targets=batch(),pins=buildHouse3RetryPins(targets);
 assert.equal(packet.sources.length,pins.size);
 let count=0,exceptions=0;
 for(const src of packet.sources){
  const p=pins.get(src.sourceUrl)!,d=targets.find(t=>t.url===src.sourceUrl)!;
  assert.equal(p.bodySha256,src.bodySha256);assert.equal(p.bodyBytes,src.bodyBytes);assert.equal(p.legacyParsedEvents,src.legacyParsedEvents);
  for(const cmp of src.legacyComparisons){
   const v=d.votes.find(v=>v.eventKey===cmp.eventKey)!,c=p.comparisons.get(cmp.eventKey)!;
   assert.deepEqual([c.panelEventKey,c.priorMotionSha256,c.currentMotionSha256,c.priorMotionLength,c.currentMotionLength,c.fields],[cmp.panelEventKey,cmp.priorMotionSha256,cmp.currentMotionSha256,cmp.priorMotionLength,cmp.currentMotionLength,cmp.fields]);
   exceptions+=Number(assertPinnedHouseRetryMotion(p,v,{motionText:cmp.reparsedMotion,voteKind:cmp.reparsedVoteKind}));count++;
  }
 }
 assert.equal(count,9);assert.equal(exceptions,1);
});

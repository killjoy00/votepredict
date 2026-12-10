import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseHouseRecoveryManifest} from '../src/operations/2027-preseason-house-original-recovery.js';
import {validateHouse3RetryTargets,verifyHouse3RetryOriginal,HOUSE3_REPLAY_BLOB,HOUSE3_REPLAY_RUN} from '../src/operations/2027-preseason-house3-exact-retry.js';

const manifest=readFileSync('docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json','utf8');
const batch=()=>parseHouseRecoveryManifest(manifest)['government-house-3'];
test('exact retry selects only three frozen sources and nine canonical choices',()=>{
 const targets=batch(), selected=validateHouse3RetryTargets(targets);
 assert.equal(HOUSE3_REPLAY_BLOB,'1c10da49249a7bfa7255226fd60382a394de70ef');
 assert.equal(HOUSE3_REPLAY_RUN,'48390349545');
 assert.deepEqual(selected.map(t=>t.url.split('=').at(-1)).sort(),['HF0445','HF1077','HF3035']);
 assert.equal(selected.reduce((n,t)=>n+t.votes.length,0),9);
 assert.equal(targets.length-selected.length,26);
 assert.throws(()=>verifyHouse3RetryOriginal(selected[0],Buffer.from('changed source bytes'),targets),/BODY_PIN/);
 const unapproved=targets.find(t=>!selected.includes(t))!;
 assert.throws(()=>verifyHouse3RetryOriginal(unapproved,Buffer.from('unapproved'),targets),/BODY_PIN/);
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

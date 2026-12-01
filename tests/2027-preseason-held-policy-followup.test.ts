import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildPreseasonTargets} from '../src/operations/2027-preseason-evidence-archive.js';
import {addRonnenbergTarget,ARCHIVE_MARKER} from '../src/operations/2027-preseason-existing-neon-archive.js';
import {buildFullPreseasonInventory,selectApprovedArchiveBatch} from '../src/operations/2027-preseason-original-inventory.js';
import {buildEducationTargets} from '../src/operations/2027-preseason-education-questionnaires.js';
import {buildHeldPolicyTargets,assertHeldPolicyRun,heldPolicyLedgerFingerprint,heldPolicyHomeLinksPlatform,HELD_POLICY_BATCH} from '../src/operations/2027-preseason-held-policy-followup.js';
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
const roster=read('2027-preseason-roster-20261126.json'),pilot=JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json'));
const initial=addRonnenbergTarget(buildPreseasonTargets(roster,JSON.parse(read('2027-incoming-evidence-manual-leads-20261126.json')),JSON.parse(read('2027-incoming-evidence-depth-review-20261126.json')),pilot),roster,pilot);
const base=Object.values({...buildFullPreseasonInventory(roster,initial,pilot,JSON.parse(read('2027-incoming-evidence-pilot-20261126-part2.json'))),...buildEducationTargets(roster,pilot,JSON.parse(read('2027-education-questionnaire-leads-20261127.json')))}).flat();
const m=JSON.parse(read('2027-held-policy-followup-20261130.json'));
test('exact follow-up plan preserves 148-source denominator, one old URL and two new URLs',()=>{
  const targets=buildHeldPolicyTargets(roster,pilot,base,m);
  assert.equal(targets.length,3);assert.equal(new Set([...base,...targets].map(x=>x.url)).size,150);
  const bad=structuredClone(m);bad.targets[0].url+='?small=true';
  assert.throws(()=>buildHeldPolicyTargets(roster,pilot,base,bad),/target/);
  const changed=structuredClone(m);changed.targets[1].lrlId='15667';assert.throws(()=>buildHeldPolicyTargets(roster,pilot,base,changed),/target/);
});
const event={head_commit:{message:ARCHIVE_MARKER+'\nVOTEPREDICT_PRESEASON_BATCH='+HELD_POLICY_BATCH}};
test('followup is explicitly marked main push only and no earlier than December 3',()=>{
  assert.equal(selectApprovedArchiveBatch('push',event),HELD_POLICY_BATCH);
  assert.doesNotThrow(()=>assertHeldPolicyRun('push',event,'2026-12-03'));
  assert.throws(()=>assertHeldPolicyRun('push',event,'2026-12-02'));
  assert.throws(()=>assertHeldPolicyRun('workflow_dispatch',event,'2026-12-03'));
  assert.throws(()=>assertHeldPolicyRun('push',{head_commit:{message:ARCHIVE_MARKER}},'2026-12-03'));
});
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const ledger=(batch:string,day:string,runId:string,state:string)=>{const body=Buffer.from(JSON.stringify({schemaVersion:'2027-preseason-archive-event-v1',batch,day,runId,state}));return {sha256:hash(body),body,accepted_day:day};};
const prior=[ledger('education-2','2026-12-01','11:1','started'),ledger('education-2','2026-12-01','11:1','completed'),ledger('district-context-originals','2026-12-02','12:1','started'),ledger('district-context-originals','2026-12-02','12:1','partial_failure')];
test('shared daily ledger requires prior terminal batches and rejects a consumed day or repeated follow-up',()=>{
  assert.equal(heldPolicyLedgerFingerprint(prior,'2026-12-03').length,64);
  assert.throws(()=>heldPolicyLedgerFingerprint(prior.slice(0,3),'2026-12-03'));
  assert.throws(()=>heldPolicyLedgerFingerprint([...prior,ledger('initial','2026-12-03','13:1','started')],'2026-12-03'));
  assert.throws(()=>heldPolicyLedgerFingerprint([...prior,ledger(HELD_POLICY_BATCH,'2026-12-03','13:1','started')],'2026-12-04'));
  assert.throws(()=>heldPolicyLedgerFingerprint([{...prior[0],sha256:'f'.repeat(64)},...prior.slice(1)],'2026-12-03'));
});
test('alternate platform requires exact original named homepage and real href',()=>{
  const raw=Buffer.from('<main><h1>Simon Trautmann Cordova</h1><a href="/platform">Platform</a></main>');
  const receipt={lrlId:'15697',seat:'senate:51',sourceUrl:'https://www.simonfor51.com/',identityNameMentioned:true,bodySha256:hash(raw),bodyBytes:raw.length} as any;
  assert.equal(heldPolicyHomeLinksPlatform({receipt,raw}),true);
  assert.equal(heldPolicyHomeLinksPlatform({receipt:{...receipt,identityNameMentioned:false},raw}),false);
  assert.equal(heldPolicyHomeLinksPlatform({receipt,raw:Buffer.from('changed')}),false);
  const script=Buffer.from('<script>const x=\'<a href="/platform">x</a>\';</script>');
  assert.equal(heldPolicyHomeLinksPlatform({receipt:{...receipt,bodySha256:hash(script),bodyBytes:script.length},raw:script}),false);
});

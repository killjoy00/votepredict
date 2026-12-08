import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {parseHouseRecoveryManifest,selectGovernmentHouseBatch,verifyHouseOriginal,fetchHouseOriginal,GOVERNMENT_HOUSE_BATCHES,parseHouse2RetryProof,assertPinnedHouseRetryMotion, type HouseRetryPin,type HouseRecoveryDocument} from '../src/operations/2027-preseason-house-original-recovery.js';

const manifest=readFileSync('docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json','utf8');
const sha=(raw:Buffer)=>createHash('sha256').update(raw).digest('hex');

test('partition the 179 known originals and 533 existing choices without duplication',()=>{
 const batches=parseHouseRecoveryManifest(manifest),all=Object.values(batches).flat();
 assert.deepEqual(GOVERNMENT_HOUSE_BATCHES.map(k=>batches[k].length),[29,29,29,29,29,29,5]);
 assert.equal(new Set(all.map(d=>d.url)).size,179);
 assert.equal(all.flatMap(d=>d.votes).length,533);
 assert.equal(new Set(all.flatMap(d=>d.votes.map(v=>(v.lrlId??d.lrlId)+':'+v.eventKey))).size,533);
 assert.ok(batches['government-house-1'].slice(0,2).every(d=>/SessionKey=257&BillNumber=(HF3545|HF0778)$/.test(d.url)));
 const tampered=JSON.parse(manifest);tampered.receiptDocuments[0].votes[0].lrlId='15701';
 assert.throws(()=>parseHouseRecoveryManifest(JSON.stringify(tampered)),/VOTE_SCOPE/);
 const duplicate=JSON.parse(manifest);duplicate.canonicalDocuments[1]=duplicate.canonicalDocuments[0];
 assert.throws(()=>parseHouseRecoveryManifest(JSON.stringify(duplicate)));
});

test('batch selection is explicit and rejects unknown or multiple selectors',()=>{
 assert.equal(selectGovernmentHouseBatch('workflow_dispatch',{inputs:{archive_batch:'government-house-1'}}),'government-house-1');
 assert.equal(selectGovernmentHouseBatch('workflow_dispatch',{inputs:{archive_batch:'education-1'}}),null);
 assert.throws(()=>selectGovernmentHouseBatch('workflow_dispatch',{inputs:{archive_batch:'government-house-8'}}));
 assert.equal(selectGovernmentHouseBatch('pull_request',{}),null);
 assert.equal(selectGovernmentHouseBatch('push',{head_commit:{message:'no selector'}}),null);
 assert.throws(()=>selectGovernmentHouseBatch('push',{head_commit:{message:'VOTEPREDICT_PRESEASON_BATCH=government-house-1\nVOTEPREDICT_PRESEASON_BATCH=government-house-2'}}));
});
const html=Buffer.from(['H.F. 1304','CALENDAR FOR THE DAY Passage, as amended','1 YEA and 1 Nay','Date: 04/23/2013','Journal Page 3859','Those who voted in the affirmative were:','Dorholt','Those who voted in the negative were:','Other'].map(s=>'<div>'+s+'</div>').join(''));
const url='https://www.house.mn.gov/Votes/Details?SessionKey=239&BillNumber=HF1304',batch='2026-11-26-incoming-historical-votes-v1';
const fixture:HouseRecoveryDocument={url,session:'2013-2014',oldBodySha:sha(html),oldBodyBytes:html.length,receiptSha:'a'.repeat(64),receiptHashVerified:true,batch,parsedEvents:1,namedCount:1,exactOriginalPresent:false,votes:[{url,lrlId:'15393',district:'14B',session:'2013-2014',reviewSha:'b'.repeat(64),reviewHashVerified:true,batch,eventKey:'239:HF1304:2013-04-23:3859:1',date:'2013-04-23',journalPage:'3859',motion:'CALENDAR FOR THE DAY Passage, as amended',voteKind:'passage',sourceName:'Dorholt',choice:'yea',yeas:1,nays:1}]};
test('verify exact original or refreshed named-choice parity, not inferred attendance',()=>{
 assert.equal(verifyHouseOriginal(fixture,html).exactByteMatch,true);
 assert.equal(verifyHouseOriginal(fixture,Buffer.concat([html,Buffer.from('<!-- refreshed -->')])).exactByteMatch,false);
 assert.throws(()=>verifyHouseOriginal(fixture,Buffer.from(html.toString().replace('Dorholt','Someone'))),/CHOICE_MISMATCH/);
 assert.throws(()=>verifyHouseOriginal(fixture,Buffer.from(html.toString().replace('1 YEA and 1 Nay','2 YEA and 1 Nay'))));
 assert.throws(()=>verifyHouseOriginal(fixture,Buffer.from(html.toString().replace('Passage, as amended','Passage'))),/MOTION_MISMATCH/);
 const wrong=structuredClone(fixture);wrong.votes[0].date='2025-01-01';
 assert.throws(()=>verifyHouseOriginal(wrong,html),/VOTE_SCOPE/);
});
test('bounded fetch rejects nonmatching URL, media, or status before admitting bytes',async()=>{
 const budget={started:Date.now(),bytes:0,requests:0};
 const wrongUrl=async()=>new Response(html.toString(),{headers:{'content-type':'text/html'}});
 await assert.rejects(fetchHouseOriginal(fixture,budget,wrongUrl as typeof fetch),/HTTP_OR_MIME/);
 assert.equal(budget.requests,1);
});

test('pin the exact 14 prior failures and 183 named choices; preserve 15 successful sources',()=>{
 const raw=readFileSync('docs/evaluation/source-proof/2027-minnesota-failed-tranche2-exact-replay-20261206.json','utf8');
 const targets=parseHouseRecoveryManifest(manifest)['government-house-2'];
 const pins=parseHouse2RetryProof(raw,targets);
 assert.equal(pins.size,14);assert.equal(targets.filter(t=>!pins.has(t.url)).length,15);
 assert.equal([...pins.values()].reduce((n,p)=>n+p.comparisons.size,0),183);
 assert.equal([...pins.values()].flatMap(p=>[...p.comparisons.values()]).filter(c=>c.fields.includes('motionText')).length,48);
 assert.throws(()=>parseHouse2RetryProof(raw+' ',targets),/PROOF_PIN/);
 assert.throws(()=>parseHouse2RetryProof(raw,parseHouseRecoveryManifest(manifest)['government-house-3']),/SOURCE_PIN/);
});
test('exact pinned motion mismatch allows only original named/tally parity, rejects unpinned field or byte drift',()=>{
 const prior=structuredClone(fixture);
 prior.votes[0].motion='legacy contaminated text';
 const v=prior.votes[0],current=fixture.votes[0].motion;
 const cmp={eventKey:v.eventKey,fields:['motionText'],priorMotionSha256:sha(Buffer.from(v.motion)),currentMotionSha256:sha(Buffer.from(current)),priorMotionLength:v.motion.length,currentMotionLength:current.length};
 const pin:HouseRetryPin={sourceUrl:prior.url,bodySha256:prior.oldBodySha,bodyBytes:html.length,legacyParsedEvents:1,comparisons:new Map([[v.eventKey,cmp]])};
 assert.equal(assertPinnedHouseRetryMotion(pin,v,{motionText:current,voteKind:v.voteKind}),true);
 assert.throws(()=>verifyHouseOriginal(prior,html),/MOTION_MISMATCH/);
 const proof=verifyHouseOriginal(prior,html,pin);
 assert.equal(proof.motionParityExceptions,1);assert.equal(proof.exactByteMatch,true);assert.equal(proof.verifiedChoices,1);
 assert.throws(()=>verifyHouseOriginal(prior,Buffer.concat([html,Buffer.from('<!-- drift -->')]),pin),/SIZE_MISMATCH|BODY_PIN/);
 assert.throws(()=>assertPinnedHouseRetryMotion(pin,v,{motionText:current+' extra',voteKind:v.voteKind}),/MOTION_PIN/);
 assert.throws(()=>assertPinnedHouseRetryMotion(pin,v,{motionText:current,voteKind:'other'}),/MOTION_PIN/);
});

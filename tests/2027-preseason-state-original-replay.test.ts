import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reviewMinnesotaDetail,type StateDiscoveryTarget} from '../src/operations/2027-preseason-state-vote-discovery';
import {classifyMinnesotaPublishedQuestion,replayMinnesotaStateOriginal} from '../src/operations/2027-preseason-state-original-replay';
import type {StateOriginalPin} from '../src/operations/2027-preseason-state-original-archive';
const target:Extract<StateDiscoveryTarget,{kind:'mn'}>={kind:'mn',key:'239',label:'2013 - 2014 Regular Session',members:['15393'],bill:'HF0005',normalizedBill:'HF5',sourceUrl:'https://www.house.mn.gov/Votes/Details?SessionKey=239&BillNumber=HF0005'};
const row=(motion:string,date:string,page:string,yeas:string[],nays:string[])=>'<h2>HF5</h2><div>'+motion+'</div><div>'+yeas.length+' YEA and '+nays.length+' Nay</div><div>Date: '+date+'</div><div>Journal Page '+page+'</div><div>Those who voted in the affirmative were:</div>'+yeas.map(n=>'<div>'+n+'</div>').join('')+'<div>Those who voted in the negative were:</div>'+nays.map(n=>'<div>'+n+'</div>').join('');
const raw=Buffer.from(row('CALENDAR FOR THE DAY Passage','03/12/2013','123',['Dorholt','Other'],['Opposed'])+row('CALENDAR FOR THE DAY','03/13/2013','124',['Other','Another'],['Dorholt'])+row('Passage','03/14/2013','-', ['Dorholt','Other'],['Opposed']));
const proof=reviewMinnesotaDetail(target,raw);
const pin:StateOriginalPin={target,bodySha256:createHash('sha256').update(raw).digest('hex'),bodyBytes:raw.length,candidates:proof.namedChoiceCandidates,held:proof.locatorHolds.length,priority:'named',sourceRunId:'123'};
const prior={target,bodySha256:pin.bodySha256,bodyBytes:pin.bodyBytes,...proof};
test('exact original replay preserves every located named choice and the unlocated hold without claiming an outcome',()=>{
 const r=replayMinnesotaStateOriginal(pin,raw,prior);
 assert.equal(r.locatedChoiceCount,2);assert.equal(r.locatorHolds.length,1);assert.equal(r.explicitPassageLabels,1);
 assert.deepEqual(r.locatedChoices.map(c=>[c.choice,c.publisherMotionLabel,c.questionStatus]),[['yea','CALENDAR FOR THE DAY Passage','explicit_passage_label'],['nay','CALENDAR FOR THE DAY','question_review_required']]);
 assert.ok(r.locatedChoices.every(c=>c.outcomeStatus==='not_established_from_vote_detail'&&c.questionAndOutcomeReviewRequired&&c.servingEligible===false));
 assert.equal(r.newVotesInserted,0);assert.equal(r.canonicalWriteAllowed,false);assert.equal(r.modelWeight,0);
});
test('mismatch in original bytes, previous ballot, tally, label hash or held locator cannot silently become proof',()=>{
 assert.throws(()=>replayMinnesotaStateOriginal(pin,Buffer.concat([raw,Buffer.from('x')]),prior),/FINGERPRINT/);
 for(const patch of [{choice:'nay'},{yeas:3},{motionSha256:'a'.repeat(64)},{journalPage:'999'}]){
  const bad={...prior,records:prior.records.map((r,i)=>i===0?{...r,...patch}:r)};
  assert.throws(()=>replayMinnesotaStateOriginal(pin,raw,bad),/DISCOVERY_DRIFT/);
 }
 assert.throws(()=>replayMinnesotaStateOriginal(pin,raw,{...prior,locatorHolds:[]}),/DISCOVERY_DRIFT/);
 assert.throws(()=>replayMinnesotaStateOriginal({...pin,candidates:3},raw,prior),/PIN_SCOPE/);
});
test('only narrow explicit passage labels qualify; no agenda heading, ambiguous amendment or generic vote',()=>{
 for(const label of ['Passage','CALENDAR FOR THE DAY Passage, as amended','MESSAGES FROM THE SENATE Repassage, as amended by the Senate','CONFERENCE COMMITTEE REPORT Repassage, as amended by Conference'])
  assert.equal(classifyMinnesotaPublishedQuestion(label),'explicit_passage_label');
 for(const label of ['CALENDAR FOR THE DAY','Recorded floor vote','Amendment','motion - Passage','Amendment to Amendment','Passage discussion'])
  assert.equal(classifyMinnesotaPublishedQuestion(label),'question_review_required');
});

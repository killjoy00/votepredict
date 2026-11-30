import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supplementManifest,bindSupplement,PRIOR_TYPES,selectedSupplementFile,SUPPLEMENT_MARKER,SUPPLEMENT_MARKER_B,SUPPLEMENT_MARKER_C,validateHomepageDispositions} from '../src/operations/2027-preseason-policy-supplement.js';
import {digest} from '../src/operations/2027-preseason-exact-policy-review.js';
const root='docs/evaluation/source-proof/';
const roster=readFileSync(root+'2027-preseason-roster-20261126.json','utf8'),pilot=JSON.parse(readFileSync(root+'2027-incoming-evidence-pilot-20261126-part1.json','utf8'));
const raw=readFileSync(root+'2027-pilot-2-new-policy-supplement-a-20261128.json','utf8');
test('supplement manifest is bounded to 3 projected members and 26 new reviewed statements',()=>{
 const {m,observations}=supplementManifest(raw,roster,pilot);
 assert.equal(m.records.length,3);assert.equal(observations,26);
 const duplicate=JSON.parse(raw);duplicate.records[0].statements.push(duplicate.records[0].statements[0]);assert.throws(()=>supplementManifest(JSON.stringify(duplicate),roster,pilot));
 const wrong=JSON.parse(raw);wrong.records[0].seat='house:1A';assert.throws(()=>supplementManifest(JSON.stringify(wrong),roster,pilot));
});
test('exact-source binding requires complete unchanged prior inventory and unique topics',()=>{
 const {m}=supplementManifest(raw,roster,pilot),r=structuredClone(m.records[0]),source=Buffer.from('synthetic source');
 const flags={session:m.session,rosterSha256:m.rosterSha256,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,reviewRequired:true};
 const s={...flags,schemaVersion:'2027-preseason-source-review-v1',runId:m.sourceRunId,lrlId:r.lrlId,seat:r.seat,sourceUrl:r.sourceUrl,sourceKind:'candidate_campaign_page',publisher:'Candidate campaign',identityNameMentioned:true,rawBodyRetained:true,bodySha256:digest(source),bodyBytes:source.length,observedAt:r.observedAt};
 const p={...flags,rosterStatus:'projected_not_activation_verified',lrlId:r.lrlId,seat:r.seat,memberName:r.memberName,sourceUrl:'https://example.com/prior',statements:[{topic:'prior_topic'}]};
 const receipt=Buffer.from(JSON.stringify(s)),prior=Buffer.from(JSON.stringify(p));
 const row={sha256:digest(prior),body:prior,media_type:PRIOR_TYPES[0]};
 Object.assign(r,{sourceReceiptSha256:digest(receipt),sourceBodySha256:digest(source),sourceBodyBytes:source.length,priorReviewSha256s:[row.sha256]});
 const v=bindSupplement(m,r,receipt,source,[row]);assert.equal(v.statements.length,2);assert.equal(v.statements[0].voteChoice,null);assert.equal(v.modelWeight,0);assert.equal(v.availableBeforeObservationProved,false);
 assert.throws(()=>bindSupplement(m,r,receipt,Buffer.from('wrong'),[row]));
 assert.throws(()=>bindSupplement(m,r,receipt,source,[]));
 const bad=Buffer.from(JSON.stringify({...s,identityNameMentioned:false}));assert.throws(()=>bindSupplement(m,{...r,sourceReceiptSha256:digest(bad)},bad,source,[row]));
 const overlap=structuredClone(r);overlap.statements[0].topic='prior_topic';assert.throws(()=>bindSupplement(m,overlap,receipt,source,[row]));
});

test('explicit supplement B selection, six new statements and nine zero-observation repository dispositions',()=>{
 const file=selectedSupplementFile(SUPPLEMENT_MARKER_B),{m,observations}=supplementManifest(readFileSync(root+file.filename,'utf8'),roster,pilot);
 assert.equal(m.batch,file.batch);assert.equal(m.records.length,2);assert.equal(observations,6);
 assert.equal(selectedSupplementFile(SUPPLEMENT_MARKER).batch,'2026-11-28-pilot-2-new-policy-supplement-a');
 assert.throws(()=>selectedSupplementFile('ordinary commit'));
 assert.throws(()=>selectedSupplementFile(SUPPLEMENT_MARKER+'\n'+SUPPLEMENT_MARKER_B));
 assert.throws(()=>selectedSupplementFile(SUPPLEMENT_MARKER_B+'\n'+SUPPLEMENT_MARKER_B));
 assert.throws(()=>selectedSupplementFile(SUPPLEMENT_MARKER_B+' extra'));
 const raw=readFileSync(root+'2027-pilot-2-homepage-dispositions-20261128.json','utf8');
 const d=validateHomepageDispositions(raw,roster,pilot);
 assert.equal(d.records.length,9);
 const used=new Set(m.records.map((r:any)=>r.sourceReceiptSha256));
 assert.ok(d.records.every((r:any)=>!used.has(r.sourceReceiptSha256)));
 d.records[0].newPolicyObservationCount=1;assert.throws(()=>validateHomepageDispositions(JSON.stringify(d),roster,pilot));
});

test('C allows only the reviewed pilot-3 supplement and twenty repository-only dispositions',()=>{
 const file=selectedSupplementFile(SUPPLEMENT_MARKER_C),raw=readFileSync(root+file.filename,'utf8'),{m,observations}=supplementManifest(raw,roster,pilot);
 assert.equal(m.records.length,1);assert.equal(observations,4);assert.equal(m.sourceRunId,'46266927525:1');
 assert.throws(()=>selectedSupplementFile(SUPPLEMENT_MARKER_B+'\n'+SUPPLEMENT_MARKER_C));
 const bad=JSON.parse(raw);bad.sourceRunId='46153502912:1';assert.throws(()=>supplementManifest(JSON.stringify(bad),roster,pilot));
 const d=validateHomepageDispositions(readFileSync(root+'2027-pilot-3-homepage-dispositions-20261129.json','utf8'),roster,pilot);
 assert.equal(d.records.length,20);assert.equal(d.summary.generalOrOverlapping,14);assert.equal(d.summary.noSubstantivePolicyText,6);
 assert.ok(d.records.every((r:any)=>r.sourceReceiptSha256!==m.records[0].sourceReceiptSha256));
 d.records[0].newPolicyObservationCount=1;assert.throws(()=>validateHomepageDispositions(JSON.stringify(d),roster,pilot));
});

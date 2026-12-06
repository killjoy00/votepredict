import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {previewRoster,ROSTER_SHA} from '../src/legislators/preseason-preview.js';
import {governmentOriginalParams,reviewGovernmentOriginals,type GovernmentOriginalRow} from '../src/legislators/preseason-government-originals.js';
import house from '../docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json';
import pdfs from '../docs/evaluation/source-proof/2027-incoming-government-pdf-leads-20261202.json';
import probe from '../docs/evaluation/source-proof/2027-incoming-government-pdf-probe-20261202.json';
import olson from '../docs/evaluation/source-proof/2027-olson-reviewed-floor-rolls-20261205.json';
const member=previewRoster().find(m=>m.lrlId==='15393')!;
const d=house.receiptDocuments.find(d=>d.votes.length===1&&d.votes[0].lrlId===member.lrlId)!;
const row:GovernmentOriginalRow={receipt_sha:'c'.repeat(64),media_type:'application/vnd.votepredict.2027-preseason-house-original-review+json',receipt_hash_ok:true,original_ok:true,archive_completed:true,value:{schemaVersion:'2027-preseason-house-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,session:d.session,sourceUrl:d.url,priorBodySha256:d.oldBodySha,priorDocumentReceiptSha256:d.receiptSha,bodySha256:d.oldBodySha,bodyBytes:d.oldBodyBytes,runId:'123:1',exactByteMatch:true,verifiedChoices:d.votes.map(v=>({lrlId:v.lrlId,eventKey:v.eventKey,choice:v.choice,occurredOn:v.date,journalPage:v.journalPage,yeas:v.yeas,nays:v.nays,storedMotionSha256:createHash('sha256').update(v.motion).digest('hex'),historicalDistrict:v.district,historicalOffice:'Minnesota House',historicalParty:'DFL',priorReviewSha256:v.reviewSha})),rawBodyRetained:true,storedMotionParityOnly:true,exactMotionTextVerified:false,motionReviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,availableBeforeObservationProved:false}};
test('owner preview counts recovered existing named choices only with exact linked receipt, bytes, event and pinned ballot',()=>{
 const result=reviewGovernmentOriginals(member,[row]);assert.equal(result.choices.length,1);assert.equal(result.houseDocuments,1);assert.equal(result.choices[0].key,d.votes[0].eventKey);assert.equal(result.choices[0].party,'DFL');
 for(const bad of [{...row,original_ok:false},{...row,receipt_hash_ok:false},{...row,archive_completed:false},{...row,value:{...(row.value as object),exactMotionTextVerified:true}},{...row,value:{...(row.value as object),verifiedChoices:[]}}])assert.equal(reviewGovernmentOriginals(member,[bad]).choices.length,0);
 assert.equal(reviewGovernmentOriginals(member,[row,row]).choices.length,0);
 assert.ok((governmentOriginalParams(member.lrlId)[0] as string[]).includes(d.url));
});
test('retained local source is not a named vote; exact member and archive required',()=>{
 const source=pdfs.sources.find(s=>s.lrlId==='15668')!;const person=previewRoster().find(m=>m.lrlId===source.lrlId)!;
 const r:GovernmentOriginalRow={...row,media_type:'application/vnd.votepredict.2027-preseason-source-review+json',value:{schemaVersion:'2027-preseason-source-review-v1',session:'2027-2028',rosterSha256:ROSTER_SHA,lrlId:source.lrlId,seat:source.seat,sourceUrl:source.url,sourceKind:'historical_government_document_pdf',publisher:source.publisher,bodySha256:probe.results.find(r=>r.sourceUrl===source.url)?.bodySha256,bodyBytes:probe.results.find(r=>r.sourceUrl===source.url)?.bodyBytes,runId:'123:1',rawBodyRetained:true,reviewRequired:true,identityNameMentioned:true,claimedPublicationAt:null,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}};
 assert.equal(reviewGovernmentOriginals(person,[r]).documents.length,1);assert.equal(reviewGovernmentOriginals(person,[r]).choices.length,0);assert.equal(reviewGovernmentOriginals(member,[r]).documents.length,0);
});

test('reviewed Olson floor choices require exact retained source receipts, identity and terminal proof',()=>{
 const person=previewRoster().find(m=>m.lrlId==='15701')!;
 const sources=[...new Set(olson.reviewed.map(v=>v.sourceUrl))].map(url=>pdfs.sources.find(s=>s.url===url)!);
 const rows:GovernmentOriginalRow[]=sources.map(s=>{const p=probe.results.find(x=>x.sourceUrl===s.url)!;return {...row,media_type:'application/vnd.votepredict.2027-preseason-source-review+json',value:{schemaVersion:'2027-preseason-source-review-v1',session:'2027-2028',rosterSha256:ROSTER_SHA,lrlId:s.lrlId,seat:s.seat,sourceUrl:s.url,sourceKind:'historical_government_document_pdf',publisher:s.publisher,bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,runId:'123:1',rawBodyRetained:true,reviewRequired:true,identityNameMentioned:true,claimedPublicationAt:null,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}};});
 assert.equal(sources.length,5);
 assert.equal(reviewGovernmentOriginals(person,rows).michiganChoices.length,110);
 assert.equal(reviewGovernmentOriginals(person,[]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(member,rows).michiganChoices.length,0);
 for(const bad of rows.map(r=>({...r,original_ok:false})))assert.equal(reviewGovernmentOriginals(person,[bad]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[{...rows[0],archive_completed:false}]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[rows[0],rows[0]]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[{...rows[0],value:{...(rows[0].value as object),bodySha256:'a'.repeat(64)}}]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[rows[0]]).michiganChoices.length,38);
});

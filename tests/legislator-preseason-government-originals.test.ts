import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readGovernmentOriginal,selectGovernmentOriginal,verifiedGovernmentBody} from '../src/legislators/preseason-government-original-access.js';
import {governmentOriginalHref} from '../src/legislators/preseason-original-link.js';
import {previewRoster,ROSTER_SHA} from '../src/legislators/preseason-preview.js';
import {governmentOriginalParams,reviewGovernmentOriginals,reviewPinnedOlsonChoices,olsonQuestionKind,type RetainedGovernmentDocument,type GovernmentOriginalRow} from '../src/legislators/preseason-government-originals.js';
import house from '../docs/evaluation/source-proof/2027-incoming-house-original-recovery-baseline-20261202.json';
import retry from '../docs/evaluation/source-proof/2027-minnesota-failed-tranche2-exact-replay-20261206.json';
import house3 from '../docs/evaluation/source-proof/2027-minnesota-house3-exact-source-replay-20261209.json';
import house6 from '../docs/evaluation/source-proof/2027-minnesota-house6-exact-source-replay-20261210.json';
import type {HouseRecoveryDocument} from '../src/operations/2027-preseason-house-original-recovery';
import pdfs from '../docs/evaluation/source-proof/2027-incoming-government-pdf-leads-20261202.json';
import probe from '../docs/evaluation/source-proof/2027-incoming-government-pdf-probe-20261202.json';
import olson from '../docs/evaluation/source-proof/2027-olson-reviewed-floor-rolls-20261205.json';
import pins from '../docs/evaluation/source-proof/2027-olson-pinned-floor-choice-inventory-20261205.json';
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
 assert.equal(sources.length,new Set(olson.reviewed.map(v=>v.sourceUrl)).size);
 const result=reviewGovernmentOriginals(person,rows);
 assert.equal(result.michiganChoices.length,olson.reviewed.length);
 assert.equal(result.michiganWithheld,0);
 assert.ok(result.michiganChoices.every(v=>Number.isInteger(v.journalNumber)));
 assert.equal(result.michiganReviewUnavailable,false);
 assert.equal(reviewGovernmentOriginals(person,[]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(member,rows).michiganChoices.length,0);
 for(const bad of rows.map(r=>({...r,original_ok:false})))assert.equal(reviewGovernmentOriginals(person,[bad]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[{...rows[0],archive_completed:false}]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[rows[0],rows[0]]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[{...rows[0],value:{...(rows[0].value as object),bodySha256:'a'.repeat(64)}}]).michiganChoices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[rows[0]]).michiganChoices.length,olson.reviewed.filter(v=>v.sourceUrl===sources[0].url).length);
});

test('bounded Olson loader accepts a growing reviewed subset up to all 216 pinned choices and rejects altered proofs',()=>{
 const retained=new Map<string,RetainedGovernmentDocument>(pins.journals.map(j=>[j.sourceUrl,{sourceUrl:j.sourceUrl,publisher:'Fixture',pages:[],purpose:'Fixture',bodySha:j.bodySha256,receiptSha:'d'.repeat(64)}]));
 // Test-only semantic labels: the source owner supplies actual reviewed questions.
 const reviewed=pins.journals.flatMap(j=>j.records.map(v=>({...olson.reviewed[0],...v,
   date:j.journal.date,journalNumber:j.journal.number,sourceUrl:j.sourceUrl,bodySha256:j.bodySha256,bodyBytes:j.bodyBytes,
   bill:v.billHint??'HB1',question:'Fixture question',topic:'Fixture topic',outcome:'Fixture outcome'})));
 assert.equal(reviewed.length,216);
 const manifest={...olson,reviewed};
 const result=reviewPinnedOlsonChoices(manifest,retained);
 assert.equal(result.choices.length,216);
 assert.equal(result.withheld,0);
 assert.equal(result.unavailable,false);
 const first=reviewed[0];
 const alter=(row:typeof first)=>reviewPinnedOlsonChoices({...manifest,reviewed:[row,...reviewed.slice(1)]},retained);
 for(const bad of [{...first,yeas:first.yeas+1},{...first,firstPdfPage:first.firstPdfPage+1},{...first,journalNumber:first.journalNumber+1},{...first,questionContextSha256:'a'.repeat(64)}]){
   assert.equal(alter(bad).choices.length,215);assert.equal(alter(bad).withheld,1);
 }
 assert.equal(reviewPinnedOlsonChoices({...manifest,reviewed:[first,first]},retained).unavailable,true);
 assert.equal(reviewPinnedOlsonChoices({...manifest,servingEligible:true},retained).unavailable,true);
 assert.equal(reviewPinnedOlsonChoices(manifest,new Map()).withheld,216);
 assert.equal(olsonQuestionKind('Third reading and passage'),'Passage');
 assert.equal(olsonQuestionKind('Concur in Senate substitute S-1'),'Concurrence');
 assert.equal(olsonQuestionKind('Adopt conference report'),'Conference report');
 assert.equal(olsonQuestionKind('Shall the judgment of the Chair stand as the judgment of the House?'),'Procedural question');
});

test('only the exact 14 independently verified retry originals unlock named-choice display, never question or outcome',()=>{
 const person=previewRoster().find(m=>m.lrlId==='15496')!;
 const documents=[...house.receiptDocuments,...house.canonicalDocuments] as unknown as HouseRecoveryDocument[];
 const retryRows:GovernmentOriginalRow[]=retry.sources.map((p,i)=>{
   const d=documents.find(t=>t.url===p.sourceUrl)!;
   return {...row,receipt_sha:(i+1).toString(16).padStart(64,'0'),value:{schemaVersion:'2027-preseason-house-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,session:d.session,sourceUrl:d.url,priorBodySha256:d.oldBodySha,priorDocumentReceiptSha256:d.receiptSha??null,bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,runId:'47992950853:1',exactByteMatch:true,verifiedChoices:d.votes.map(v=>({lrlId:v.lrlId??d.lrlId,eventKey:v.eventKey,choice:v.choice,occurredOn:v.date,journalPage:v.journalPage,yeas:v.yeas,nays:v.nays,storedMotionSha256:createHash('sha256').update(v.motion).digest('hex'),historicalDistrict:v.district??d.district,historicalOffice:'Minnesota House',historicalParty:'R',priorReviewSha256:v.reviewSha??null})),rawBodyRetained:true,storedMotionParityOnly:false,motionCompatibility:{schemaVersion:'2027-house2-exact-retention-v1',proofBlob:'97518ce7717b17d558d8810246f26bc69ab6b24c',scope:'exact_original_and_named_choice_tally_only',motionParityExceptions:p.legacyComparisons.filter(c=>c.fields.includes('motionText')).length,questionAndOutcomeReviewRequired:true},exactMotionTextVerified:false,motionReviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,availableBeforeObservationProved:false}};
 });
 const result=reviewGovernmentOriginals(person,retryRows);
 assert.equal(result.houseDocuments,14);
 assert.equal(result.choices.length,183);
 assert.equal(new Set(result.choices.map(c=>c.key)).size,183);
 assert.ok(result.choices.every(c=>!('motion' in c)&&!('motionText' in c)&&!('voteKind' in c)&&!('outcome' in c)));
 assert.equal(reviewGovernmentOriginals(member,retryRows).choices.length,0);
 const first=retryRows[0];
 const value=first.value as Record<string,unknown>;
 const compat=value.motionCompatibility as Record<string,unknown>;
 for(const change of [
   {runId:'123:1'}, {bodyBytes:1}, {bodySha256:'a'.repeat(64)}, {exactByteMatch:false}, {motionCompatibility:undefined},
   {motionCompatibility:{...compat,proofBlob:'a'.repeat(40)}}, {motionCompatibility:{...compat,motionParityExceptions:0}},
   {motionCompatibility:{...compat,questionAndOutcomeReviewRequired:false}}, {exactMotionTextVerified:true},
   {servingEligible:true}, {storedMotionParityOnly:true}, {verifiedChoices:[]}
 ])assert.equal(reviewGovernmentOriginals(person,[{...first,value:{...value,...change}}]).choices.length,0);
 for(const bad of [{...first,original_ok:false},{...first,receipt_hash_ok:false},{...first,archive_completed:false}])assert.equal(reviewGovernmentOriginals(person,[bad]).choices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[first,first]).choices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[...retryRows,first]).choices.length,149);
});

test('historical original download is scoped to reviewed member, source, receipt and exact bytes',async()=>{
 const body=Buffer.from('<html>Disposable changed-response fixture</html>');
 const bodySha=createHash('sha256').update(body).digest('hex');
 const fixture:GovernmentOriginalRow={...row,value:{...(row.value as object),bodySha256:bodySha,bodyBytes:body.length,exactByteMatch:false}};
 const selection=selectGovernmentOriginal(member,d.url,fixture.receipt_sha,[fixture]);assert.ok(selection);
 assert.deepEqual(verifiedGovernmentBody(selection,[{sha256:bodySha,body,media_type:'application/octet-stream'}]),body);
 for(const rows of [[],[fixture,fixture],[{...fixture,archive_completed:false}],[{...fixture,original_ok:false}],[{...fixture,receipt_hash_ok:false}]])
  assert.equal(selectGovernmentOriginal(member,d.url,fixture.receipt_sha,rows),undefined);
 assert.equal(selectGovernmentOriginal(member,d.url,'a'.repeat(64),[fixture]),undefined);
 assert.equal(selectGovernmentOriginal(member,d.url+'?other',fixture.receipt_sha,[fixture]),undefined);
 assert.equal(selectGovernmentOriginal(previewRoster().find(m=>m.lrlId==='15496')!,d.url,fixture.receipt_sha,[fixture]),undefined);
 assert.equal(verifiedGovernmentBody(selection,[{sha256:bodySha,body:Buffer.alloc(body.length),media_type:'application/octet-stream'}]),undefined);
 assert.equal(verifiedGovernmentBody(selection,[{sha256:bodySha,body,media_type:'text/html'}]),undefined);
 const pdf=Buffer.from('%PDF-1.7\n'+'x'.repeat(350)),pdfSha=createHash('sha256').update(pdf).digest('hex');
 assert.deepEqual(verifiedGovernmentBody({...selection,bodySha:pdfSha,bytes:pdf.length,mediaType:'application/pdf'},[{sha256:pdfSha,media_type:'application/pdf',body:pdf}]),pdf);
 assert.equal(verifiedGovernmentBody({...selection,mediaType:'application/pdf'},[{sha256:bodySha,media_type:'application/pdf',body}]),undefined);
 const sql:string[]=[];let released=false;
 const pool={connect:async()=>({query:async(q:string,args?:unknown[])=>{
  sql.push(q);
  if(q.startsWith('BEGIN')||q.startsWith('SET LOCAL')||q==='ROLLBACK')return {rows:[]};
  if(args?.[0]===fixture.receipt_sha)return {rows:[{source_url:d.url}]};
  if(Array.isArray(args?.[0]))return {rows:[fixture]};
  if(args?.[0]===bodySha)return {rows:[{sha256:bodySha,body,media_type:'application/octet-stream'}]};
  throw Error('unexpected query');
 },release:()=>{released=true;}})} as unknown as Parameters<typeof readGovernmentOriginal>[0];
 assert.equal(await readGovernmentOriginal(pool,'../other',fixture.receipt_sha),undefined);
 assert.equal(await readGovernmentOriginal(pool,member.lrlId,'not-a-digest'),undefined);
 assert.equal(sql.length,0);
 assert.deepEqual((await readGovernmentOriginal(pool,member.lrlId,fixture.receipt_sha))?.body,body);
 assert.equal(sql[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal(sql.at(-1),'ROLLBACK');assert.equal(released,true);
 assert.equal(governmentOriginalHref(member.lrlId,fixture.receipt_sha),'/api/legislators/preseason/'+member.lrlId+'/government-original/'+fixture.receipt_sha);
 assert.equal(governmentOriginalHref('../other',fixture.receipt_sha),undefined);
 assert.equal(governmentOriginalHref(member.lrlId,'../original'),undefined);
 const route=readFileSync('src/app/api/legislators/preseason/[lrlId]/government-original/[receiptSha]/route.ts','utf8');
 const response=readFileSync('src/legislators/preseason-government-original-response.ts','utf8');
 assert.ok(route.includes('serveGovernmentOriginal(params,requireOwner,')&&route.includes('readGovernmentOriginal(pool,lrlId,receiptSha)'));
 assert.ok(response.indexOf('await requireOwner()')<response.indexOf('await readGovernmentOriginal'));
 assert.match(response,/private, no-store/);assert.match(response,/attachment; filename/);assert.match(response,/\.html\.txt/);
 assert.doesNotMatch(route+response,/fetch\s*\(/);
});

test('House-3 exact independently cleared retry displays nine historical choices only, with pinned aliases and receipts',()=>{
 const person=previewRoster().find(m=>m.lrlId==='15496')!;
 const docs=[...house.receiptDocuments,...house.canonicalDocuments] as unknown as HouseRecoveryDocument[];
 const receipts:Record<string,string>={
  HF0445:'ba147a6c60a337916af40452178a81b277dbfada025ad5a524c245a2b9ef1086',
  HF1077:'8b0f825c469b5e83841fd58c2d5b6944232ff028c8e5e7f1ca69be9e80306e9d',
  HF3035:'8a7ecef96326cb06d6812aed518a040137cc842a75aec94b90069595922759d0',
 };
 const rows:GovernmentOriginalRow[]=house3.sources.map(p=>{
  const d=docs.find(x=>x.url===p.sourceUrl)!;
  return {...row,receipt_sha:receipts[new URL(d.url).searchParams.get('BillNumber')!],value:{
   schemaVersion:'2027-preseason-house-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,session:d.session,
   sourceUrl:d.url,priorBodySha256:d.oldBodySha,priorDocumentReceiptSha256:d.receiptSha??null,
   bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,runId:'48877122671:1',exactByteMatch:true,
   verifiedChoices:d.votes.map(v=>({lrlId:v.lrlId??d.lrlId,eventKey:v.eventKey,choice:v.choice,occurredOn:v.date,journalPage:v.journalPage,yeas:v.yeas,nays:v.nays,storedMotionSha256:createHash('sha256').update(v.motion).digest('hex'),historicalDistrict:v.district??d.district,historicalOffice:'Minnesota House',historicalParty:'R',priorReviewSha256:v.reviewSha??null})),
   rawBodyRetained:true,storedMotionParityOnly:false,motionCompatibility:{schemaVersion:'2027-house3-exact-retention-v1',
    proofBlob:'1c10da49249a7bfa7255226fd60382a394de70ef',scope:'exact_original_and_named_choice_tally_only',
    motionParityExceptions:p.legacyComparisons.filter(c=>(c.fields as readonly string[]).includes('motionText')).length,questionAndOutcomeReviewRequired:true,
    eventAliases:d.votes.flatMap(v=>{const c=p.legacyComparisons.find(c=>c.eventKey===v.eventKey)!;return c.panelEventKey!==v.eventKey?[{canonicalEventKey:v.eventKey,publisherPanelEventKey:c.panelEventKey}]:[];})},
   exactMotionTextVerified:false,motionReviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,availableBeforeObservationProved:false}};
 });
 const result=reviewGovernmentOriginals(person,rows);
 assert.equal(result.houseDocuments,3);assert.equal(result.choices.length,9);
 assert.equal(new Set(result.choices.map(c=>c.key)).size,9);
 assert.ok(result.choices.every(c=>!('motionText' in c)&&!('outcome' in c)&&!('voteKind' in c)));
 assert.equal(reviewGovernmentOriginals(member,rows).choices.length,0);
 for(const first of rows){
  const value=first.value as Record<string,unknown>,compat=value.motionCompatibility as Record<string,unknown>;
  assert.ok(selectGovernmentOriginal(person,value.sourceUrl as string,first.receipt_sha,[first]));
  for(const change of [{runId:'123:1'},{bodyBytes:1},{bodySha256:'a'.repeat(64)},{storedMotionParityOnly:true,motionCompatibility:undefined},
   {motionCompatibility:{...compat,eventAliases:[{canonicalEventKey:'invalid',publisherPanelEventKey:'invalid'}]}},{motionCompatibility:{...compat,proofBlob:'a'.repeat(40)}},
   {motionCompatibility:{...compat,questionAndOutcomeReviewRequired:false}},{exactMotionTextVerified:true},{canonicalWriteAllowed:true},{servingEligible:true},{verifiedChoices:[]}]){
    assert.equal(reviewGovernmentOriginals(person,[{...first,value:{...value,...change}}]).choices.length,0);
  }
  for(const bad of [{...first,receipt_sha:'a'.repeat(64)},{...first,receipt_hash_ok:false},{...first,original_ok:false},{...first,archive_completed:false}])
   assert.equal(reviewGovernmentOriginals(person,[bad]).choices.length,0);
  assert.equal(reviewGovernmentOriginals(person,[first,first]).choices.length,0);
 }
});

test('SF0026 exact independently cleared alias-only original displays just the existing Munson choice',()=>{
 const person=previewRoster().find(m=>m.lrlId==='15496')!;
 const pin=house6.source,alias=house6.exactAlias;
 const docs=[...house.receiptDocuments,...house.canonicalDocuments] as unknown as HouseRecoveryDocument[];
 const d=docs.find(x=>x.url===pin.sourceUrl)!;
 const value={schemaVersion:'2027-preseason-house-original-review-v1',ownerIssue:1697,rosterSha256:ROSTER_SHA,session:d.session,
  sourceUrl:d.url,priorBodySha256:d.oldBodySha,priorDocumentReceiptSha256:d.receiptSha??null,
  bodySha256:pin.bodySha256,bodyBytes:pin.bodyBytes,runId:'48921114691:1',exactByteMatch:true,
  verifiedChoices:d.votes.map(v=>({lrlId:v.lrlId??d.lrlId,eventKey:v.eventKey,choice:v.choice,occurredOn:v.date,journalPage:v.journalPage,yeas:v.yeas,nays:v.nays,storedMotionSha256:createHash('sha256').update(v.motion).digest('hex'),historicalDistrict:v.district??d.district,historicalOffice:'Minnesota House',historicalParty:'R',priorReviewSha256:v.reviewSha??null})),
  rawBodyRetained:true,storedMotionParityOnly:false,motionCompatibility:{schemaVersion:'2027-house6-exact-retention-v1',
   proofBlob:'1220e58a23291c0bdb49211ae0217627195d0c1c',scope:'exact_original_and_named_choice_tally_only',
   motionParityExceptions:0,questionAndOutcomeReviewRequired:true,eventAliases:[{canonicalEventKey:alias.legacyEventKey,publisherPanelEventKey:alias.panelEventKey}]},
  exactMotionTextVerified:false,motionReviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0,availableBeforeObservationProved:false};
 const fixture:GovernmentOriginalRow={...row,receipt_sha:'7b93a9b9292d775bd450a0fc51dbddc74cf6069db5f4f39098254464ba2e1094',value};
 const result=reviewGovernmentOriginals(person,[fixture]);
 assert.equal(result.houseDocuments,1);assert.equal(result.choices.length,1);
 const vote=result.choices[0];assert.equal(vote.key,alias.legacyEventKey);assert.equal(vote.choice,'yea');assert.equal(vote.yeas,127);assert.equal(vote.nays,3);
 assert.ok(!('motionText' in vote)&&!('outcome' in vote)&&!('voteKind' in vote));
 assert.ok(selectGovernmentOriginal(person,d.url,fixture.receipt_sha,[fixture]));
 assert.equal(reviewGovernmentOriginals(member,[fixture]).choices.length,0);
 for(const change of [{runId:'123:1'},{bodyBytes:1},{bodySha256:'a'.repeat(64)},{storedMotionParityOnly:true,motionCompatibility:undefined},
  {motionCompatibility:{...value.motionCompatibility,eventAliases:[]}},{motionCompatibility:{...value.motionCompatibility,motionParityExceptions:1}},
  {motionCompatibility:{...value.motionCompatibility,proofBlob:'a'.repeat(40)}},{motionCompatibility:{...value.motionCompatibility,questionAndOutcomeReviewRequired:false}},
  {exactMotionTextVerified:true},{canonicalWriteAllowed:true},{servingEligible:true},{verifiedChoices:[{...value.verifiedChoices[0],eventKey:alias.panelEventKey}]}]){
  const bad={...fixture,value:{...value,...change}};
  assert.equal(reviewGovernmentOriginals(person,[bad]).choices.length,0);
  assert.equal(selectGovernmentOriginal(person,d.url,fixture.receipt_sha,[bad]),undefined);
 }
 for(const bad of [{...fixture,receipt_sha:'a'.repeat(64)},{...fixture,receipt_hash_ok:false},{...fixture,original_ok:false},{...fixture,archive_completed:false}])
  assert.equal(reviewGovernmentOriginals(person,[bad]).choices.length,0);
 assert.equal(reviewGovernmentOriginals(person,[fixture,fixture]).choices.length,0);
});

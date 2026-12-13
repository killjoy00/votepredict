import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import gambling from '../docs/evaluation/source-proof/2027-olson-gambling-closeout-review-20261213.json';
import {reviewOlsonGamblingOriginals,matchesOlsonGamblingDecisions,isOlsonGamblingReceipt,type OlsonGamblingOriginalRow} from '../src/legislators/preseason-olson-gambling-retained.js';
import {selectOlsonHistoricalGamblingDecisions} from '../src/legislators/preseason-olson-gambling-evidence.js';
import state from '../docs/evaluation/source-proof/2027-olson-state-original-1-review-20261212.json';
import prior from '../docs/evaluation/source-proof/2027-olson-retained-profile-display-20261212.json';
import pdfs from '../docs/evaluation/source-proof/2027-incoming-government-pdf-leads-20261202.json';
import {previewRoster,ROSTER_SHA} from '../src/legislators/preseason-preview.js';
import {reviewGovernmentOriginals} from '../src/legislators/preseason-government-originals.js';
import {reviewRetainedOlsonProfile,type OlsonOriginalRow} from '../src/legislators/preseason-olson-retained.js';
import {reviewOlsonStateOriginals,matchesOlsonStateDecisions,isOlsonStateReceipt,type OlsonStateOriginalRow} from '../src/legislators/preseason-olson-state-retained.js';
const member=previewRoster().find(m=>m.lrlId==='15701')!;
const other=previewRoster().find(m=>m.lrlId==='15496')!;
const stateType='application/vnd.votepredict.2027-preseason-state-original-review+json';
const priorType='application/vnd.votepredict.2027-preseason-source-review+json';
const rows:OlsonStateOriginalRow[]=state.additionalPins.map(p=>({
 receipt_sha:p.receipt,media_type:stateType,receipt_hash_ok:true,original_ok:true,exact_ledger:true,source_count:1,
 value:{schemaVersion:'2027-state-original-review-v1',ownerIssue:1697,rosterSha256:'3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd',
 sourceUrl:p.target.sourceUrl,sourceKind:'michigan_house_journal_pdf',target:p.target,batch:state.batch,runId:state.runId,
 observedAt:'2026-12-13T01:00:00.000Z',bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,discoveryRunId:p.sourceRunId,
 locatedNamedChoiceCandidates:p.floor.length,unresolvedChoicesOrRolls:0,rawBodyRetained:true,reviewRequired:true,
 servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}
}));
const old:OlsonOriginalRow[]=prior.pins.map(p=>{
 const src=pdfs.sources.find(s=>s.lrlId===member.lrlId&&s.url===p.sourceUrl)!;
 return {receipt_sha:p.receiptSha,media_type:priorType,receipt_hash_ok:true,original_ok:true,archive_completed:true,olson_exact_ledger:true,
 value:{schemaVersion:'2027-preseason-source-review-v1',session:'2027-2028',rosterSha256:ROSTER_SHA,lrlId:member.lrlId,seat:member.seat,
 sourceUrl:p.sourceUrl,sourceKind:'historical_government_document_pdf',publisher:src.publisher,bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,
 runId:prior.ledger.runId,rawBodyRetained:true,reviewRequired:true,identityNameMentioned:true,claimedPublicationAt:null,
 servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}};
});
const reviewed=(input:readonly OlsonStateOriginalRow[])=>reviewRetainedOlsonProfile(member,old,reviewGovernmentOriginals(member,old).documents,input)!;
test('exact immutable state mapping plus prior originals yields 723 unique decisions and preserves 28 excluded nonchoices',()=>{
 const bytes=readFileSync('docs/evaluation/source-proof/2027-olson-state-original-1-review-20261212.json');
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'6cdfc9036fbc146fad01f5c99b26be4038c19b36');
 const proofs=reviewOlsonStateOriginals(member,rows);assert.equal(proofs.length,14);
 assert.ok(proofs.every(p=>isOlsonStateReceipt(member,p.receiptSha)&&!isOlsonStateReceipt(other,p.receiptSha)));
 const result=reviewed(rows);
 assert.equal(result.state,'ready');assert.equal(result.decisions.length,723);assert.equal(result.withheld,1033);
 assert.equal(result.nonchoiceMarkers,28);
 assert.equal(result.decisions.filter(d=>d.kind==='floor').length,679);
 assert.equal(result.decisions.filter(d=>d.kind==='committee').length,44);
 assert.equal(new Set(result.decisions.map(d=>d.key)).size,723);
 assert.ok(matchesOlsonStateDecisions(result.decisions,proofs));
 assert.equal(matchesOlsonStateDecisions(result.decisions.map(d=>d.key===state.additionalPins[0].floor[0]?{...d,key:'invented'}:d),proofs),false);
 assert.deepEqual(reviewOlsonStateOriginals(other,rows),[]);
});
test('missing, duplicated, altered or unverified state proof holds the entire new batch without losing the prior nine',()=>{
 const first=rows[0],rest=rows.slice(1),v=first.value as Record<string,unknown>;
 const invalid:OlsonStateOriginalRow[][]=[[],rest,[...rest,rest[0]],...[
  {...first,receipt_sha:'f'.repeat(64)},{...first,media_type:priorType},{...first,source_count:2},
  {...first,receipt_hash_ok:false},{...first,original_ok:false},{...first,exact_ledger:false},
  ...[{target:{}},{runId:'1:1'},{observedAt:'invalid'},{observedAt:'2026-12-14T00:00:00.000Z'},
   {sourceUrl:'https://example.org/other.pdf'},{servingEligible:true},{canonicalWriteAllowed:true},{modelWeight:1},
   {rawBodyRetained:false},{reviewRequired:false},{bodyBytes:1},{locatedNamedChoiceCandidates:0},{lrlId:'15701'}].map(change=>({...first,value:{...v,...change}}))
 ].map(bad=>[...rest,bad])];
 for(const input of invalid){assert.deepEqual(reviewOlsonStateOriginals(member,input),[]);
  const result=reviewed(input);assert.equal(result.state,'ready');assert.equal(result.decisions.length,249);assert.equal(result.withheld,1507);}
});
test('profile and original download use the same bounded state reader',()=>{
 const page=readFileSync('src/app/dashboard/legislators/preseason/[lrlId]/page.tsx','utf8');
 const access=readFileSync('src/legislators/preseason-government-original-access.ts','utf8');
 assert.match(page,/if\(isOlson\)\{/);
 assert.match(page,/reviewRetainedOlsonProfile\(member,rows,documents,stateRows,gamblingRows\)/);
 assert.match(access,/if\(isOlsonStateReceipt\(member,receiptSha\)\)/);
 assert.match(access,/reviewOlsonStateOriginals\(member,rows\)\.find/);
 assert.match(access,/BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY/);
});

const gamblingRows:OlsonGamblingOriginalRow[]=gambling.additionalPins.map(p=>({
 receipt_sha:p.receipt,media_type:stateType,receipt_hash_ok:true,original_ok:true,exact_ledger:true,source_count:1,
 value:{schemaVersion:'2027-state-original-review-v1',ownerIssue:1697,rosterSha256:'3b062058cbe77d2ff6caad8719a65535ad75849d48e0c627c9b460ef48df17bd',
 sourceUrl:p.target.sourceUrl,sourceKind:'michigan_house_journal_pdf',target:p.target,batch:gambling.batch,runId:gambling.runId,
 observedAt:'2026-12-13T16:30:00.000Z',bodySha256:p.bodySha256,bodyBytes:p.bodyBytes,discoveryRunId:p.sourceRunId,
 locatedNamedChoiceCandidates:p.floor.length,unresolvedChoicesOrRolls:0,rawBodyRetained:true,reviewRequired:true,
 servingEligible:false,canonicalWriteAllowed:false,modelWeight:0}
}));
const reviewedAll=(input:readonly OlsonGamblingOriginalRow[])=>reviewRetainedOlsonProfile(member,old,reviewGovernmentOriginals(member,old).documents,rows,input)!;
test('exact three retained Michigan gambling journals add 33 decisions without changing earlier batches or nonchoices',()=>{
 assert.equal(gambling.status,'retained_verified');
 const proofs=reviewOlsonGamblingOriginals(member,gamblingRows);
 assert.equal(proofs.length,3);assert.ok(proofs.every(p=>isOlsonGamblingReceipt(member,p.receiptSha)&&!isOlsonGamblingReceipt(other,p.receiptSha)));
 assert.deepEqual(reviewOlsonGamblingOriginals(other,gamblingRows),[]);
 const result=reviewedAll(gamblingRows);assert.equal(result.state,'ready');assert.equal(result.decisions.length,756);assert.equal(result.withheld,1000);
 assert.equal(result.nonchoiceMarkers,28);assert.equal(result.decisions.filter(d=>d.kind==='floor').length,705);assert.equal(result.decisions.filter(d=>d.kind==='committee').length,51);
 assert.equal(new Set(result.decisions.map(d=>d.key)).size,756);assert.ok(matchesOlsonGamblingDecisions(result.decisions,proofs));
 const selected=selectOlsonHistoricalGamblingDecisions('15701',result.decisions);
 assert.equal(selected.length,13);assert.ok(selected.every(d=>d.decision.key!=='MI:House:2012-03-28:145'));
 assert.equal(matchesOlsonGamblingDecisions(result.decisions.map(d=>d.key===gambling.additionalPins[0].floor[0]?{...d,key:'invented'}:d),proofs),false);
});
test('new gambling original proof is fail-closed independently of prior 723 decisions',()=>{
 const first=gamblingRows[0],rest=gamblingRows.slice(1),v=first.value as Record<string,unknown>;
 const invalid:OlsonGamblingOriginalRow[][]=[[],rest,[...rest,rest[0]],...[
  {...first,receipt_sha:'f'.repeat(64)},{...first,media_type:priorType},{...first,source_count:2},
  {...first,receipt_hash_ok:false},{...first,original_ok:false},{...first,exact_ledger:false},
  ...[{target:{}},{runId:'1:1'},{observedAt:'invalid'},{observedAt:'2026-12-14T06:00:00.000Z'},
   {sourceUrl:'https://example.org/other.pdf'},{servingEligible:true},{canonicalWriteAllowed:true},{modelWeight:1},
   {rawBodyRetained:false},{reviewRequired:false},{bodyBytes:1},{locatedNamedChoiceCandidates:0}].map(change=>({...first,value:{...v,...change}}))
 ].map(bad=>[...rest,bad])];
 for(const input of invalid){
  assert.deepEqual(reviewOlsonGamblingOriginals(member,input),[]);
  const result=reviewedAll(input);assert.equal(result.state,'ready');assert.equal(result.decisions.length,723);assert.equal(result.withheld,1033);
  assert.equal(selectOlsonHistoricalGamblingDecisions('15701',result.decisions).length,10);
 }
});
test('owner profile, original download and gambling workspace use the same retained-source gate',()=>{
 const page=readFileSync('src/app/dashboard/legislators/preseason/[lrlId]/page.tsx','utf8');
 const access=readFileSync('src/legislators/preseason-government-original-access.ts','utf8');
 const workspace=readFileSync('src/gambling/workspace.ts','utf8');
 const gamblingPage=readFileSync('src/app/dashboard/gambling/page.tsx','utf8');
 assert.match(page,/reviewRetainedOlsonProfile\(member,rows,documents,stateRows,gamblingRows\)/);
 assert.match(access,/if\(isOlsonGamblingReceipt\(member,receiptSha\)\)/);
 assert.match(access,/reviewOlsonGamblingOriginals\(member,rows\)\.find/);
 assert.match(workspace,/selectOlsonHistoricalGamblingDecisions\(olson.lrlId,reviewed.decisions\)/);
 assert.match(workspace,/SAVEPOINT olson_gambling_read/);
 assert.ok(gamblingPage.indexOf('const owner=await requireOwner()')<gamblingPage.indexOf('const data=await loadResearchWorkspace'));
 assert.match(gamblingPage,/m.lrlId==='15701'\?<OlsonHistoricalGambling/);
 assert.match(gamblingPage,/2027 votes and overall position: unknown/);
});

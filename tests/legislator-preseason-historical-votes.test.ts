import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {previewRoster,ROSTER_SHA} from '../src/legislators/preseason-preview.js';
import {historicalVotes,historicalVoteParams,type HistoricalRow} from '../src/legislators/preseason-historical-votes.js';
const member=previewRoster().find(m=>m.lrlId==='15496')!;
const batch='2026-11-26-incoming-historical-votes-v1',manifest='321117dae46cf6b08e5d546eb4e59328c657f6f0b3f7b536ccae9728e7503e29';
const base={batch,pilotCommit:'cbf2c9cd6ac6062d07f50c05706f3d988868a3be',workflowRunId:'45934541467',workflowJobId:'140294611235',session:'2027-2028',rosterSha256:ROSTER_SHA,rosterStatus:'projected_not_activation_verified',rawBodyRetained:false,availableBeforeObservationProved:false,reviewRequired:true,servingEligible:false,canonicalWriteAllowed:false,modelWeight:0};
const receipt=(url:string)=>({url,method:'GET',bodyBytes:100,bodySha256:'a'.repeat(64),observedAt:'2026-11-27T03:30:38.713Z',rawBodyRetained:false,requestBodySha256:null});
const url='https://www.house.mn.gov/Votes/Details?SessionKey=246&BillNumber=HF2908',identityUrl='https://www.lrl.mn.gov/legdb/fulldetail?ID=15496',registryUrl='https://www.lrl.mn.gov/legdb/results?body=Both&gender=&q=&search=session&sess=90';
const identity={target:{lrlId:'15496',surname:'Munson',district:'23B',slug:'2017-2018',from:'2018-02-20',through:'2018-12-31'},registryUrl,registryCount:203,profileReceipt:receipt(identityUrl),registryReceipt:receipt(registryUrl),membershipSourceUrl:identityUrl};
const review={...base,schemaVersion:'2027-preseason-historical-vote-review-v1',lrlId:member.lrlId,priorSession:'2017-2018',priorDistrict:'23B',billIdentifier:'HF2908',externalKey:'246:HF2908:2018-04-26:9615:1',occurredOn:'2018-04-26',journalPage:'9615',voteKind:'passage',motionText:'Passage',choice:'yea',sourceName:'Munson',yeaCount:126,nayCount:0,sourceUrl:url,sourceReceipt:receipt(url),identitySource:identity,linked2027BillId:null,historicalBillOutcomeInferred:false};
const doc={...base,schemaVersion:'2027-preseason-historical-vote-document-v1',priorSession:'2017-2018',billIdentifier:'HF2908',receipt:receipt(url),parsedEvents:1,namedVoteCount:1};
const pilot={...base,schemaVersion:'2027-preseason-historical-vote-pilot-v1',identities:[identity],scopes:[{session:'2017-2018',sessionKey:'246',selected:['HF2908']}],summary:{canonicalWrites:0,modelChanges:0,originalBytesRetained:0,completeCoverageVerified:false}};
const row:HistoricalRow={sha256:'b'.repeat(64),value:review,documents:[{sha256:'c'.repeat(64),value:doc}],pilot_sha:manifest,pilot_value:pilot};
test('historical named receipts require exact pilot, source and identity linkage without claiming original bytes',()=>{
  const result=historicalVotes(member,[row]);
  assert.equal(result.votes.length,1);assert.equal(result.votes[0].choice,'yea');assert.equal(result.votes[0].bodySha,'a'.repeat(64));assert.equal(result.held,0);
  assert.equal(historicalVoteParams(member.lrlId)[0],member.lrlId);
  for(const bad of [{...row,value:{...review,rawBodyRetained:true}},{...row,value:{...review,sourceName:'Other'}},{...row,value:{...review,occurredOn:'2017-01-01'}},{...row,value:{...review,linked2027BillId:'new-bill'}},{...row,documents:[]},{...row,documents:[{sha256:'c'.repeat(64),value:{...doc,receipt:{...doc.receipt,bodyBytes:101}}}]},{...row,pilot_sha:'d'.repeat(64)},{...row,pilot_value:{...pilot,identities:[]}}]){
    assert.equal(historicalVotes(member,[bad]).votes.length,0);
  }
});
test('duplicate exact historical event receipts are held rather than counted twice',()=>{
  assert.equal(historicalVotes(member,[row,{...row,sha256:'d'.repeat(64)}]).votes.length,0);
  assert.equal(historicalVotes(member,[row,{...row,sha256:'d'.repeat(64)}]).held,2);
});

test('preseason sample display withholds legacy motion and action labels until independent review',()=>{
 const page=readFileSync(new URL('../src/app/dashboard/legislators/preseason/[lrlId]/page.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(page,/\{v\.motionText\}|label\(v\.voteKind\)/);
 assert.match(page,/Question, action type and outcome not independently verified/);
 assert.match(page,/cross-roll attribution errors/);
 assert.match(page,/Printed tally \{v\.yeaCount\} Yes \/ \{v\.nayCount\} No/);
});

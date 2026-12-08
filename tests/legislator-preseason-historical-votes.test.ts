import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {previewRoster,ROSTER_SHA} from '../src/legislators/preseason-preview.js';
import {historicalVotes,historicalVoteParams,type HistoricalRow} from '../src/legislators/preseason-historical-votes.js';
import {sampledMinnesotaDisplay,recoveredMinnesotaDisplay,filterMinnesotaDisplay,DEFAULT_MINNESOTA_FILTERS,MINNESOTA_PAGE_SIZE} from '../src/legislators/preseason-minnesota-display.js';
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
 const browser=readFileSync(new URL('../src/app/dashboard/legislators/preseason/minnesota-vote-browser.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(page+browser,/\{v\.motionText\}|label\(v\.voteKind\)/);
 assert.match(browser,/Question, action type and outcome not independently verified/);
 assert.match(page,/cross-roll attribution errors/);
 assert.match(browser,/Printed tally \{v\.yeas\} Yes \/ \{v\.nays\} No/);
 assert.ok(page.includes('records={sampledMinnesotaDisplay(history.votes)} evidenceKind="sampled"'));
 assert.ok(page.includes('records={recoveredMinnesotaDisplay(recovered.choices)} evidenceKind="recovered"'));
 assert.ok(page.indexOf('await requireOwner()')<page.indexOf('<MinnesotaVoteBrowser'));
 const original=historicalVotes(member,[row]).votes[0];
 const projected=sampledMinnesotaDisplay([{...original,motionText:'UNVERIFIED MOTION',voteKind:'UNVERIFIED ACTION'}])[0];
 assert.ok(!('motionText' in projected)&&!('voteKind' in projected));
 assert.equal(filterMinnesotaDisplay([projected],'sampled',{...DEFAULT_MINNESOTA_FILTERS,query:'UNVERIFIED'},1).total,0);
 assert.equal(projected.sourceUrl,original.sourceUrl);
});
test('Minnesota vote browsers keep provenance separate and bound rendering for a large inventory',()=>{
 const original=historicalVotes(member,[row]).votes[0];
 const sampled=sampledMinnesotaDisplay(Array.from({length:3042},(_,i)=>({...original,key:'sample-'+i,billIdentifier:'HF'+(i+1),choice:i===3041?'nay':'yea',priorSession:i===3041?'2019-2020':'2017-2018'})));
 const recovered=recoveredMinnesotaDisplay([{key:'sample-0',bill:'HF1',date:'2018-05-01',choice:'yea',session:'2017-2018',district:'23B',party:'R',page:'100',yeas:100,nays:1,sourceUrl:original.sourceUrl,bodySha:original.bodySha,receiptSha:original.reviewSha,exactByteMatch:false}]);
 const mixed=[...sampled,...recovered];
 const first=filterMinnesotaDisplay(mixed,'sampled',DEFAULT_MINNESOTA_FILTERS,1);
 assert.equal(first.total,3042);
 assert.equal(first.records.length,MINNESOTA_PAGE_SIZE);
 assert.deepEqual(first.sessions,['2017-2018','2019-2020']);
 const last=filterMinnesotaDisplay(mixed,'sampled',DEFAULT_MINNESOTA_FILTERS,9999);
 assert.equal(last.current,122);assert.equal(last.records.length,17);
 const all=Array.from({length:first.pages},(_,i)=>filterMinnesotaDisplay(mixed,'sampled',DEFAULT_MINNESOTA_FILTERS,i+1).records).flat();
 assert.equal(all.length,3042);assert.equal(new Set(all.map(v=>v.key)).size,3042);
 const match=filterMinnesotaDisplay(mixed,'sampled',{query:'HF3042',session:'2019-2020',choice:'nay'},99);
 assert.equal(match.total,1);assert.equal(match.current,1);assert.equal(match.records[0].key,'sample-3041');
 assert.equal(filterMinnesotaDisplay(mixed,'sampled',{...DEFAULT_MINNESOTA_FILTERS,query:'NOT A BILL'},1).total,0);
 const replay=filterMinnesotaDisplay(mixed,'recovered',DEFAULT_MINNESOTA_FILTERS,1);
 assert.equal(replay.total,1);assert.equal(replay.records[0].kind,'recovered');
 assert.deepEqual(replay.records,recovered);
});

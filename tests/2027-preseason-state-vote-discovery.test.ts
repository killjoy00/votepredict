import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildStateDiscoveryShards,reviewMinnesotaDetail,fetchStateDiscoveryBody} from '../src/operations/2027-preseason-state-vote-discovery.js';
const read=(s:string)=>readFileSync('docs/evaluation/source-proof/'+s,'utf8');
const mi=read('2027-incoming-michigan-house-journal-index-20261202.json'),mn=read('2027-incoming-house-session-inventory-20261203.json');
test('remaining state sources are a finite disjoint keyless partition, excluding all pinned/previous recovery sources',()=>{
 const shards=buildStateDiscoveryShards(mi,mn),targets=shards.flatMap(s=>s.targets);
 assert.equal(shards.length,36);assert.equal(shards.filter(s=>s.id.startsWith('mi-')).length,7);assert.equal(shards.filter(s=>s.id.startsWith('mn-')).length,29);
 assert.equal(targets.length,1013);assert.equal(new Set(targets.map(t=>t.sourceUrl)).size,1013);
 assert.equal(targets.filter(t=>t.kind==='mi').length,179);assert.equal(targets.filter(t=>t.kind==='mn').length,834);
 assert.ok(shards.every(s=>s.targets.length>=1&&s.targets.length<=29));
 const pins=JSON.parse(mi).journals.filter((x:{urlStatus:string})=>x.urlStatus==='keyless_pdf_fingerprint_confirmed');
 for(const p of pins)assert.ok(!targets.some(t=>t.kind==='mi'&&t.year===p.year&&t.number===p.number));
 const old=JSON.parse(mn).sessions.flatMap((s:{documents:Array<{status:string;sourceUrl:string}>})=>s.documents.filter(d=>d.status==='existing_choice_original_recovery'));
 assert.equal(old.length,179);for(const p of old)assert.ok(!targets.some(t=>t.sourceUrl===p.sourceUrl));
});
test('manifest rejects a replacement host, session member mismatch or duplicate source',()=>{
 const a=JSON.parse(mi);a.journals[0].candidateUrl='https://example.com/2011.pdf';assert.throws(()=>buildStateDiscoveryShards(JSON.stringify(a),mn),/DISCOVERY_MI_URL/);
 const b=JSON.parse(mn);b.sessions[0].members=['15701'];assert.throws(()=>buildStateDiscoveryShards(mi,JSON.stringify(b)),/DISCOVERY_MN_SESSION/);
 const c=JSON.parse(mn);c.sessions[0].documents.push(c.sessions[0].documents[0]);assert.throws(()=>buildStateDiscoveryShards(mi,JSON.stringify(c)),/DISCOVERY_MN_URL/);
});
test('Minnesota discovery attributes exact names only and never promotes term-external or unlisted decisions',()=>{
 const t=buildStateDiscoveryShards(mi,mn).flatMap(s=>s.targets).find(x=>x.kind==='mn'&&x.key==='239')!;
 if(t.kind!=='mn')throw Error('test scope');
 const fixture=(date:string,names:string[])=>Buffer.from('<h2>'+t.normalizedBill+'</h2><div>Passage</div><div>2 YEA and 1 Nay</div><div>Date: '+date+'</div><div>Journal Page 123</div><div>Those who voted in the affirmative were:</div>'+names.slice(0,2).map(n=>'<div>'+n+'</div>').join('')+'<div>Those who voted in the negative were:</div><div>'+names[2]+'</div>');
 const a=reviewMinnesotaDetail(t,fixture('03/12/2013',['Dorholt','Other','Opposed']));assert.equal(a.namedChoiceCandidates,1);assert.equal(a.records[0].choice,'yea');assert.equal(a.records[0].questionAndOutcomeReviewRequired,true);assert.equal(a.admittedChoices,0);
 const b=reviewMinnesotaDetail(t,fixture('03/12/2013',['Other','Another','Dorholt']));assert.equal(b.records[0].choice,'nay');
 const c=reviewMinnesotaDetail(t,fixture('03/12/2013',['Other','Another','Absent']));assert.equal(c.namedChoiceCandidates,0);assert.equal(c.unlisted,1);
 assert.equal(reviewMinnesotaDetail(t,fixture('03/12/2012',['Dorholt','Other','Opposed'])).outOfTerm,1);
 assert.throws(()=>reviewMinnesotaDetail(t,fixture('03/12/2013',['Dorholt','Dorholt','Opposed'])),/DISCOVERY_MN_EVENT_SCOPE/);
});
test('unapproved target rejected before any network request',async()=>{
 const s=buildStateDiscoveryShards(mi,mn)[0];let called=0;
 const budget={started:Date.now(),bytes:0,requests:0};
 await assert.rejects(fetchStateDiscoveryBody({...s.targets[0],sourceUrl:'https://example.com/file.pdf'},budget,s.targets,async()=>{called++;throw Error('network');}),/DISCOVERY_TARGET_SCOPE/);
 assert.equal(called,0);assert.equal(budget.requests,0);
});

test('missing journal locator holds only the affected ballot, never an otherwise valid located ballot',()=>{
 const t=buildStateDiscoveryShards(mi,mn).flatMap(s=>s.targets).find(x=>x.kind==='mn'&&x.key==='239')!;
 if(t.kind!=='mn')throw Error('test scope');
 const event=(page:string,day:string)=>'<h2>'+t.normalizedBill+'</h2><div>Passage</div><div>2 YEA and 1 Nay</div><div>Date: '+day+'</div><div>Journal Page '+page+'</div><div>Those who voted in the affirmative were:</div><div>Dorholt</div><div>Other</div><div>Those who voted in the negative were:</div><div>Opposed</div>';
 const r=reviewMinnesotaDetail(t,Buffer.from(event('-', '03/12/2013')+event('124','03/13/2013')));
 assert.equal(r.records.length,1);assert.equal(r.records[0].journalPage,'124');
 assert.equal(r.locatorHolds.length,1);assert.equal(r.locatorHolds[0].journalPage,null);assert.equal(r.locatorHolds[0].choice,'yea');
 assert.equal(r.locatorHolds[0].reason,'MISSING_JOURNAL_LOCATOR');assert.equal(r.missingLocatorEvents,1);
 assert.equal(r.admittedChoices,0);
});

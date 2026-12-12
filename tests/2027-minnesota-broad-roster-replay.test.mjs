import test from 'node:test';
import assert from 'node:assert/strict';
import {loadQueue,applyPin,assess} from '../scripts/probe-2027-minnesota-broad-roster-replay.mjs';
test('frozen broad roster queue has 357 distinct keys and bounded shards',()=>{
 const q=loadQueue(),all=q.flat().map(x=>x.t);
 assert.equal(q.length,21);assert.equal(all.length,357);
 assert.equal(new Set(all.map(x=>x.lrlId+':'+x.eventKey)).size,357);
 assert.equal(all.filter(x=>x.status==='NO_STRICT_MATCH').length,209);
 assert.equal(all.filter(x=>x.status==='ADDITIONAL_MACHINE_CANDIDATE').length,148);
 assert.equal(all.filter(x=>x.detailPinRecovered).length,38);
 assert.equal(all.filter(x=>x.detailPinRecovered&&x.historicalDetailBodyBytes===null).length,32);
 for(const b of q)assert.ok(new Set(b.flatMap(({t})=>[t.detailSourceUrl,t.journalSourceUrl])).size<=15);
});
test('recovered pin must bind exact key and publisher tuple',()=>{
 const t={lrlId:'15496',eventKey:'257:HF1:2021-02-01:5:1',status:'NO_STRICT_MATCH',bill:'HF1',choice:'yea',yeas:2,nays:1,detailPage:'5',detailSourceUrl:'d',detailDate:'2021-02-01',journalSourceUrl:'j',journalBodySha256:'b'.repeat(64),journalBodyBytes:100};
 const p={...t,key:t.lrlId+':'+t.eventKey,priorStatus:t.status,detailBodySha256:'a'.repeat(64),historicalDetailBodyBytes:null,pinOrigins:['baseline']};
 assert.equal(applyPin(t,p).historicalDetailBodyBytes,null);
 assert.throws(()=>applyPin(t,{...p,choice:'nay'}),/PIN_TUPLE/);
 assert.throws(()=>applyPin({...t,detailBodySha256:'c'.repeat(64)},p),/PIN_PROVENANCE/);
});
test('exact roster and question must preserve prior evidence and reject known competing keys',()=>{
 const t={lrlId:'15496',eventKey:'257:HF1:2021-02-01:5:1',bill:'HF1',choice:'yea',yeas:2,nays:1,detailPage:'5'};
 const h='a'.repeat(64),r={rollId:'0:1',bill:'HF1',yeas:2,nays:1,choices:{15496:'yea'},firstPrintedPage:5,lastPrintedPage:5,question:'The question was taken on the passage of the bill and the roll was called.',outcome:'The bill was passed.',billAnchor:null,canonicalRosterSha256:h,namedListSha256:'b'.repeat(64),journalContextSha256:'c'.repeat(64)};
 const p={description:'H.F. NO. 1 Passage',amendment:'',canonicalRosterSha256:h};
 assert.equal(assess(t,p,[r],[]).status,'UNIQUE_FULL_ROSTER_AND_QUESTION_KIND');
 assert.equal(assess({...t,evidence:{...r,question:'different'}},p,[r],[]).reason,'PRIOR_EVIDENCE_DIFFERS');
 assert.equal(assess(t,p,[r],[{...t,eventKey:'other',journalPage:'5'}]).reason,'OTHER_KNOWN_TUPLE_COMPETITOR');
 assert.equal(assess(t,{...p,canonicalRosterSha256:'d'.repeat(64)},[r],[]).status,'HOLD');
 assert.equal(assess(t,p,[{...r,bill:null} ],[]).reason,'PAGE_OR_BILL_CONTEXT_UNRESOLVED');
});

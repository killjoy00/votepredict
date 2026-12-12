import test from 'node:test';
import assert from 'node:assert/strict';
import {exactScope,fetchExact,pageScope,conflictEvidence} from '../scripts/probe-2027-minnesota-final-baseline-groups.mjs';
const budget=()=>({bytes:0,requests:0,seen:new Set});
function response(url,bytes,opts={}){const raw=Buffer.alloc(bytes);raw.write('%PDF-');const r=new Response(opts.body??raw,{status:opts.status??200,headers:{'content-type':'application/pdf','content-length':String(bytes),...opts.headers}});Object.defineProperty(r,'url',{value:opts.url??url});Object.defineProperty(r,'redirected',{value:opts.redirected??false});return r}
test('all six individually authorized immutable groups, exact corrected receipt and 44 disjoint keys',()=>{
 const scopes=Array.from({length:6},(_,i)=>exactScope(i));
 assert.deepEqual(scopes.map(s=>[s.count,s.maxRequests,s.maxBytes]),[[13,6,3636518],[11,10,7245659],[6,2,4461109],[6,9,8309906],[2,4,7535058],[6,5,11631446]]);
 const keys=scopes.flatMap(s=>s.batches.flatMap(b=>b.targets.map(t=>t.key)));assert.equal(new Set(keys).size,44);assert.equal(scopes.flatMap(s=>s.batches.flatMap(b=>b.targets.filter(t=>t.conflict))).length,1);
 assert.equal(scopes[1].pins.find(x=>x.url.endsWith('HF1077')).bytes,99206);assert.throws(()=>exactScope(6),/GROUP_SCOPE/);
});
test('reject unapproved routes, cross-group routes, duplicates, invalid budget before network',async()=>{
 const s=exactScope(1),p=s.pins[0],bad=()=>{throw Error('unexpected network')};
 for(const u of [p.url+'?x=1',p.url.replace('.pdf','.htm'),exactScope(0).pins[0].url])await assert.rejects(fetchExact(s,u,budget(),bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,p.url,{...budget(),requests:s.maxRequests},bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,p.url,{...budget(),bytes:s.maxBytes-p.bytes+1},bad),/SOURCE_OR_BUDGET_SCOPE/);
 await assert.rejects(fetchExact(s,p.url,{...budget(),seen:new Set([p.url])},bad),/SOURCE_OR_BUDGET_SCOPE/);
});
test('exact response lengths, identity, hash and PDF magic enforced',async()=>{
 const s=exactScope(1),p=s.pins[0];const b=budget();const got=await fetchExact(s,p.url,b,async(u,o)=>{assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');assert.equal(o.headers['accept-encoding'],'identity');return response(u,p.bytes)});assert.equal(got.bytes,p.bytes);
 for(const opts of [{url:p.url+'?x=1'},{redirected:true},{status:206},{headers:{'content-encoding':'gzip'}},{headers:{'content-type':'text/html'}},{headers:{'content-length':String(p.bytes+1)}},{headers:{'content-length':''}}])await assert.rejects(fetchExact(s,p.url,budget(),async()=>response(p.url,p.bytes,opts)),/HTTP_IDENTITY_LENGTH_DRIFT/);
 await assert.rejects(fetchExact(s,p.url,budget(),async()=>response(p.url,p.bytes,{body:Buffer.alloc(p.bytes-1)})),/BODY_LENGTH_DRIFT/);
 await assert.rejects(fetchExact(s,p.url,budget(),async()=>response(p.url,p.bytes,{body:Buffer.alloc(p.bytes+1)})),/STREAM_CAP/);
 await assert.rejects(fetchExact(s,p.url,budget(),async()=>response(p.url,p.bytes,{body:Buffer.alloc(p.bytes)})),/PDF_MAGIC/);
 const d=exactScope(0),j=d.pins[0];await assert.rejects(fetchExact(d,j.url,budget(),async()=>response(j.url,j.bytes)),/JOURNAL_HASH_DRIFT/);
 const pin=s.pins.find(x=>!x.url.endsWith('.pdf'));await assert.rejects(fetchExact(s,pin.url,budget(),async()=>response(pin.url,pin.bytes,{headers:{'content-type':'text/html'}})),/DETAIL_HASH_DRIFT/);
});
test('identity scope remains strict; out-of-range publisher page held individually, never substituted',()=>{
 const p={segments:[{pages:[100,101,102]}],headers:3,firstPrintedPage:100,duplicatedPages:[],issues:[]},t=[{key:'in',detailPage:'101'},{key:'out',detailPage:'103'}];
 const a=pageScope(p,t);assert.equal(a.allHeadersVerified,true);assert.equal(a.priorWholeBatchGate,false);assert.deepEqual(a.locatorCoverage.map(x=>x.inVerifiedPrintedRange),[true,false]);
 for(const bad of [{duplicatedPages:[101]},{issues:['header']},{headers:4},{segments:[{pages:[100,102,103]}]},{segments:[{pages:[100]},{pages:[101,102]}]}])assert.equal(pageScope({...p,...bad},t).allHeadersVerified,false);
});
test('official conflict never becomes a candidate; literal duplicate and inconsistent counts preserved',()=>{
 const blocks=['There were 67 yeas and 63 nays as follows:','Those who voted in the affirmative were:','Sandstede','Those who voted in the negative were:','Munson','Sandstede',"So it was the judgment of the House that the decision should stand."].map(s=>({page:12416,s}));
 const a=conflictEvidence({segments:[{blocks}]});assert.equal(a.status,'OFFICIAL_CONFLICT_PRESERVED');assert.deepEqual(a.duplicateAcrossLists,['Sandstede']);assert.deepEqual(a.munsonInLists,[false,true]);assert.deepEqual(a.statedTally,[67,63]);assert.equal(conflictEvidence({segments:[{blocks:[]}]}).status,'HOLD_CONFLICT_DIAGNOSTIC_UNAVAILABLE');
});

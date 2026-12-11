import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {metadataScope,contextScope,heads} from '../scripts/probe-2027-minnesota-remaining-context-metadata.mjs';
const read=n=>JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-'+n+'.json','utf8'));
test('remaining 30 baseline keys, nine routes, no previous two routes or body requests',async()=>{
 const p=read('residual-baseline-priority-handoff-20261211'),a=metadataScope(p,'0'),b=metadataScope(p,'1');
 assert.equal(a.length,8);assert.equal(b.length,10);assert.equal(new Set([...a,...b]).size,18);
 const seen=[];const rows=await heads(a,async(url,opt)=>{assert.equal(opt.method,'HEAD');assert.equal(opt.redirect,'manual');assert.equal(opt.credentials,'omit');seen.push(url);return {url,status:200,headers:new Headers({'content-type':url.endsWith('.pdf')?'application/pdf':'text/html','content-length':'1000'}),body:null}});
 assert.deepEqual(seen,a);assert.ok(rows.every(r=>r.status===200&&!r.originalRetained&&!r.activationAllowed));
 const bad=await heads([a[0]],async(url)=>({url,status:302,headers:new Headers(),body:null}));assert.equal(bad[0].status,'HOLD');
 p.routes[2].journalHtmlUrl='https://example.com/';assert.throws(()=>metadataScope(p,'0'));
});
test('16 still-held Dorholt keys, exact five in-cap public pins, no previously triaged key',()=>{
 const c=read('residual-candidate-census-after-alternate-disambiguation-20261211'),p=read('broad-replay-results-20261207-part-01'),t=read('residual-context-triage-20261209');
 const q=contextScope(c,p,t);assert.equal(q.targets.length,16);assert.equal(q.allow.size,5);
 t.targets.push({key:q.targets[0].lrlId+':'+q.targets[0].eventKey});assert.throws(()=>contextScope(c,p,t));
});

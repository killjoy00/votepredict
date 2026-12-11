import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scope,validateHeaders,probe} from '../scripts/probe-2027-minnesota-next-baseline-metadata.mjs';
const packet=()=>JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-residual-baseline-priority-handoff-20261211.json','utf8'));
test('only the two outstanding capped routes and 22 exact baseline keys are allowed',()=>{
  const p=packet();assert.equal(scope(p).length,4);
  for(const change of [x=>x.metadataOnlyProposal.exactUrls.push('https://example.com/'),x=>x.metadataOnlyProposal.exactUrls.reverse(),x=>x.metadataOnlyProposal.bodyFetchAllowed=true,x=>x.metadataOnlyProposal.method='GET',x=>x.activationAllowed=true]){const q=packet();change(q);assert.throws(()=>scope(q));}
});
test('metadata must be identity-only HTTP 200 with expected media and positive length',()=>{
  const url=scope(packet())[1];const response={status:200,url,headers:new Headers({'content-type':'application/pdf','content-length':'3000000'})};
  assert.equal(validateHeaders(url,response).contentLength,3000000);
  for(const q of [{...response,status:302},{...response,url:'https://example.com/'},{...response,headers:new Headers({'content-type':'text/html','content-length':'3000000'})},{...response,headers:new Headers({'content-type':'application/pdf','content-length':'0'})},{...response,headers:new Headers({'content-type':'application/pdf','content-length':'3000000','content-encoding':'gzip'})}])assert.throws(()=>validateHeaders(url,q));
});
test('probe makes exactly four HEAD requests with no credentials or redirects; never reads a body',async()=>{
 const seen=[];const rows=await probe(packet(),async(url,options)=>{seen.push(url);assert.equal(options.method,'HEAD');assert.equal(options.redirect,'manual');assert.equal(options.credentials,'omit');assert.equal(options.headers['accept-encoding'],'identity');return {status:200,url,headers:new Headers({'content-type':url.endsWith('.pdf')?'application/pdf':'text/html','content-length':'3000000'}),body:null};});
 assert.deepEqual(seen,scope(packet()));assert.equal(rows.length,4);assert.ok(rows.every(x=>x.status===200&&!x.originalRetained&&!x.activationAllowed));
});

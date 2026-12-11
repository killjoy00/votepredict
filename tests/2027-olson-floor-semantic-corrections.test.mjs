import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root='docs/evaluation/source-proof/';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const group=rows=>Object.fromEntries(['outcome','actionKind'].map(k=>[k,Object.fromEntries([...new Set(rows.map(x=>x[k]))].sort().map(v=>[v,rows.filter(x=>x[k]===v).length]))]));
const proof=read(root+'2027-olson-floor-semantic-corrections-20261211.json');
test('exact nine corrections only; reverse patches recover original Git blobs',()=>{
 const previous=[],current=[];assert.equal(proof.rows.length,9);assert.equal(new Set(proof.rows.map(x=>x.eventKey)).size,9);
 for(const p of proof.inputs){
  const b=readFileSync(p.path);assert.equal(gitBlob(b),p.correctedBlob);const j=JSON.parse(b);current.push(...j.rows.map(x=>({...x})));
  for(const c of proof.rows.filter(x=>x.path===p.path)){
   const x=j.rows.find(r=>r.eventKey===c.eventKey);assert.ok(x);assert.equal(x[c.field],c.after);
   for(const k of ['sourceUrl','bodySha256','bodyBytes','originalRetained','retentionReceipt','choice','yeas','nays','firstPrintedPage','lastPrintedPage','firstPdfPage','lastPdfPage','questionContextSha256','listProofSha256','sourceQuestionExcerpt','question','questionLocator','proposalAttribution'])assert.deepEqual(x[k],c[k]);
   x[c.field]=c.before;
  }
  assert.equal(gitBlob(Buffer.from(JSON.stringify(j,null,1)+'\n')),p.priorBlob);previous.push(...j.rows);
 }
 assert.equal(previous.length,1504);assert.equal(current.length,1504);assert.deepEqual(group(previous),proof.summary.before);assert.deepEqual(group(current),proof.summary.after);assert.deepEqual(read(root+'2027-olson-profile-integration-index-20261206.json').summary.floorSemanticCounts,proof.summary.after);
 assert.equal(proof.summary.newSourceRequests,0);assert.equal(proof.summary.newOriginalsRetained,0);assert.equal(proof.servingEligible,false);assert.equal(proof.canonicalWriteAllowed,false);assert.equal(proof.modelWeight,0);
});
test('last explicit question/result overrides earlier disposition or intervening reconsideration',()=>{
 for(const c of proof.rows){
  const excerpt=c.sourceQuestionExcerpt;const finalQuestion=excerpt.lastIndexOf('The question being on the ');const final=finalQuestion>=0?excerpt.slice(finalQuestion):excerpt;assert.ok(final.includes(c.explicitResult),c.eventKey);
  if(c.field==='outcome'){const m=/The (?:amendment|substitute \([^)]+\)) was (not )?adopted\b/.exec(final);assert.ok(m,c.eventKey);assert.equal(m[1]?'Not adopted':'Adopted',c.after);}
  else if(c.after==='conference_report'){assert.match(final,/adoption of the conference report.*conference report was then adopted/);}
  else{assert.match(final,/(?:passage of the bill.*bill was then passed|read a third time and passed)/i);}
 }
 assert.equal(proof.rows.filter(x=>x.field==='outcome').length,6);assert.equal(proof.rows.filter(x=>x.field==='actionKind').length,3);
});

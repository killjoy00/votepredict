import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const d='docs/evaluation/source-proof/';
const read=n=>JSON.parse(readFileSync(d+n+'.json','utf8'));
const sha=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
test('v4 exact 18-key review-only overlay and bidirectional pin crosswalk',()=>{
 const old=read('2027-minnesota-independent-review-unified-index-v3-20261211'),i=read('2027-minnesota-independent-review-unified-index-v4-20261211'),c=read('2027-minnesota-residual-candidate-census-v4-20261211');
 for(const x of i.inputs){assert.equal(sha(readFileSync(x.path)),x.blob);}
 assert.equal(i.rows.length,295);assert.equal(i.rows.filter(x=>x.baseline).length,117);assert.equal(c.rows.length,3042);
 assert.equal(c.counts.PRIOR_STRONG,2044);assert.equal(c.rows.filter(x=>x.disposition.includes('REVIEW_CANDIDATE')).length,295);
 const map=new Map(i.rows.map(x=>[x.key,x]));assert.equal(map.size,295);for(const x of old.rows)assert.deepEqual(map.get(x.key),x);
 assert.deepEqual(new Set(c.rows.filter(x=>x.disposition.includes('REVIEW_CANDIDATE')).map(x=>x.key)),new Set(map.keys()));
 const pins=new Map(i.sources.map(p=>[p.kind+'|'+p.url,p]));assert.equal(pins.size,156);
 for(const row of i.rows){assert.equal(row.servingEligible,false);assert.equal(row.canonicalWriteAllowed,false);assert.equal(row.modelWeight,0);assert.equal(row.independentReviewRequired,true);
  for(const [kind,p] of [['detail',row.detail],['journal',row.journal]]){const pin=pins.get(kind+'|'+p.url);assert.ok(pin);assert.equal(pin.sha256,p.sha256);assert.equal(pin.bytes,p.bytes);assert.ok(pin.choiceKeys.includes(row.key));}
 }
 for(const p of i.sources){assert.equal(new Set(p.choiceKeys).size,p.choiceKeys.length);assert.equal(p.conflictingReferences.length,0);assert.equal(p.localConflicts.length,0);for(const key of p.choiceKeys){const row=map.get(key);assert.ok(row);assert.equal(row[p.kind].url,p.url);}}
 assert.equal(i.sources.filter(x=>x.disposition==='NEW_REVIEW_ONLY_PIN').length,10);assert.equal(i.sources.filter(x=>x.disposition==='HOLD_RESEARCH_ONLY_ABOVE_ARCHIVE_CAP').length,3);
 const added=i.rows.filter(x=>!old.rows.some(y=>y.key===x.key));assert.equal(added.length,18);assert.equal(added.filter(x=>x.cohort==='dorholt-context').length,16);
 for(const row of added.filter(x=>x.cohort==='hf1952-zero-yea')){assert.equal(row.rollId,null);assert.equal(row.journalContextSha256,null);assert.ok(row.rawParagraphSha256.length>0);}
});
test('all 30 residual size holds and separate conflict are finite proposals only',()=>{
 const m=read('2027-minnesota-remaining-baseline-metadata-20261211');assert.equal(m.metadataRows.length,18);assert.ok(m.metadataRows.every(x=>x.status===200&&x.contentLength>2097152));
 assert.equal(m.summary.bodyRequests,0);assert.equal(m.summary.bodyBytes,0);assert.equal(m.routes.flatMap(x=>x.keys).length,30);
 assert.equal(m.researchProposals.reduce((n,x)=>n+x.sizeHoldKeys,0),30);assert.equal(m.researchProposals.reduce((n,x)=>n+x.targetKeys,0),31);
 for(const g of m.researchProposals){assert.equal(g.archiveCapBytes,2097152);assert.equal(g.activationAllowed,false);assert.equal(g.bodyRetentionAllowed,false);assert.equal(g.maxRequests,g.journalRequests.length+g.details.length);assert.equal(g.maxBodyBytes,g.journalRequests.reduce((n,x)=>n+x.bytes,0)+g.details.reduce((n,x)=>n+x.bytes,0));}
});

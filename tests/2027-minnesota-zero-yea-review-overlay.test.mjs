import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const root='docs/evaluation/source-proof/';
test('two exact zero-yea candidates overlay 277-key index without source additions or promotion',()=>{
 const a=read(root+'2027-minnesota-hf1952-zero-yea-review-20261211.json'),i=read(a.inputs[0].path),c=read(a.inputs[1].path),p=read(a.inputs[2].path);
 for(const input of a.inputs){const bytes=readFileSync(input.path);assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),input.blob);}
 assert.equal(a.summary.bytes,6928542);assert.equal(a.summary.requests,2);assert.equal(a.summary.pageCount,960);
 assert.equal(a.rows.length,2);assert.equal(new Set(a.rows.map(x=>x.key)).size,2);
 assert.equal(a.summary.reconciledCandidateKeys,i.rows.length+2);assert.equal(a.summary.reconciledBaselineReview,i.rows.filter(x=>x.baseline).length+2);assert.equal(a.summary.reconciledHeld,c.rows.length-c.counts.PRIOR_STRONG-i.rows.length-2);
 for(const r of a.rows){const old=p.rows.find(x=>x.key===r.key);assert.ok(old);assert.equal(r.status,'EXACT_ZERO_YEA_ROSTER_REVIEW_CANDIDATE');assert.equal(r.negativeCount,old.nays);assert.equal(r.rosterSha256,old.panel.canonicalRosterSha256);assert.equal(r.choice,old.choice);assert.deepEqual(r.detail,old.detail);assert.deepEqual(r.journal,old.journal);assert.equal(c.rows.find(x=>x.key===r.key).disposition,'HOLD_LARGE_PDF_ROSTER');assert.ok(!i.rows.some(x=>x.key===r.key));assert.equal(r.servingEligible,false);assert.equal(r.canonicalWriteAllowed,false);assert.equal(r.modelWeight,0);assert.equal(r.newStrongPromotion,false);for(const b of r.rawParagraphs)assert.equal(createHash('sha256').update(b.raw).digest('hex'),b.sha256);}
 assert.equal(a.pinDeltas.length,2);for(const d of a.pinDeltas){const old=i.sources.find(x=>x.kind===d.kind&&x.url===d.url);assert.equal(d.sha256,old.sha256);assert.equal(d.bytes,old.bytes);assert.equal(d.disposition,old.disposition);assert.equal(d.originalChoiceKeyCount,old.choiceKeys.length);assert.deepEqual(d.addedChoiceKeys,a.rows.map(x=>x.key));}
 assert.equal(i.sources.length,155);assert.equal(a.summary.newSourcePins,0);assert.equal(a.activationAllowed,false);
});

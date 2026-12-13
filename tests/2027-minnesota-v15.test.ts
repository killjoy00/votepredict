import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

function readPinned(path:string, blob:string) {
 const raw=readFileSync(path);
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),blob);
 return JSON.parse(raw.toString('utf8'));
}

const ledger=readPinned('docs/evaluation/source-proof/2027-minnesota-independent-review-delta-index-v15-20261212.json','e1c1361fbb6aa69ffa140fc3ff07f60c7d577045');
const input=(name:string)=>readPinned(ledger.inputs[name].path,ledger.inputs[name].blob);
const prior=input('priorIndex'), census=input('priorCensus'), special=input('special');
const key=(r:any)=>r.key;
const pin=(kind:string,r:any)=>JSON.stringify([kind,r.url,r.sha256,r.bytes]);

test('v15 independently staged keys and residuals exactly partition the immutable census',()=>{
 const strong=census.rows.filter((r:any)=>r.disposition==='PRIOR_STRONG').map(key);
 const staged=[...prior.rows,...ledger.rows].map(key);
 const held=Object.values(ledger.holds).flat();
 assert.deepEqual([strong.length, staged.length, held.length],[2044,858,140]);
 assert.deepEqual([...strong,...staged,...held].sort(),census.rows.map(key).sort());
 assert.equal(new Set([...strong,...staged,...held]).size,3042);
 assert.deepEqual(ledger.rows.map(key).sort(),special.partition.existingOfflineProposalKeys.sort());
 for(const [group,keys] of Object.entries(ledger.holds)) assert.deepEqual(keys,special.partition[group]);
 assert.equal(prior.rows.filter((r:any)=>r.baseline).length,169);
 assert.deepEqual(ledger.holds.officialConflictKeys,census.rows.filter((r:any)=>r.disposition==='OFFICIAL_CONFLICT').map(key));
});

test('v15 binds every incremental proof and preserves literal and context qualifications',()=>{
 const priorPins=new Set(prior.sources.map((s:any)=>pin(s.kind,s)));
 const expected:string[]=[];
 const actual:string[]=[];
 for(const r of ledger.rows){
  const rows=input(r.input).rows.filter((x:any)=>x.key===r.key);
  assert.equal(rows.length,1);
  assert.equal(rows[0].baseline,false);
  assert.ok(rows[0].qualification);
  assert.equal(r.disposition,'INDEPENDENT_STAGED_PASS');
  assert.deepEqual([r.originalRetained,r.servingEligible,r.canonicalWriteAllowed,r.activationAllowed,r.newStrongPromotion,r.modelWeight],[false,false,false,false,false,0]);
  for(const kind of ['detail','journal']) expected.push(r.key+pin(kind,rows[0][kind]));
 }
 for(const s of ledger.sourceBindings){
  const id=pin(s.kind,s);
  assert.equal(s.disposition,priorPins.has(id)?'REUSE_V14_PIN':'REVIEW_ONLY_DETAIL_PIN');
  if(!priorPins.has(id)) assert.equal(s.kind,'detail');
  for(const k of s.choiceKeys) actual.push(k+id);
 }
 assert.deepEqual(actual.sort(),expected.sort());
 assert.equal(new Set([...priorPins,...ledger.sourceBindings.map((s:any)=>pin(s.kind,s))]).size,305);
});

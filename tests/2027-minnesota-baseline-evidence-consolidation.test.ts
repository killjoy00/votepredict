import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const root='docs/evaluation/source-proof/2027-minnesota-';
const read=(n:string)=>JSON.parse(readFileSync(root+n,'utf8'));
const strong=(tier:string)=>tier==='DUAL_PARSER'||tier==='FULL_ROSTER_AND_QUESTION';
const safe=(x:any)=>{assert.equal(x.servingEligible,false);assert.equal(x.canonicalWriteAllowed,false);assert.equal(x.modelWeight,0);};
const ledger=read('candidate-evidence-ledger-20261206.json');
const baseline=read('baseline-acceptance-crosswalk-20261207.json');
const receipt=read('baseline-receipt-reconciliation-20261207.json');
const semantic=read('baseline-exception-semantic-supplement-20261207.json');
const motions=read('tranche2-motion-exception-reconciliation-20261208.json');
const replay=read('failed-tranche2-exact-replay-20261206.json');
const packets=['15393','15496','15524'].map(id=>read('strong-evidence-staging-'+id+'-20261207.json'));

test('historical candidate ledger and member packets have one key per strong choice and complete non-serving pins',()=>{
 safe(ledger);
 const known=new Map<string,any>();
 for(const row of ledger.rows){assert.ok(!known.has(row.key));known.set(row.key,row);}
 assert.equal(known.size,ledger.summary.uniqueKnownKeys);
 const keys=new Set<string>();
 for(const p of packets){
  safe(p);assert.equal(p.rows.length,p.summary.rows);
  assert.equal(new Set(p.sources.map((s:any)=>JSON.stringify([s.url,s.sha256,s.bytes]))).size,p.sources.length);
  for(const row of p.rows){
   safe(row);assert.ok(!keys.has(row.key));keys.add(row.key);
   assert.equal(row.tier,known.get(row.key)?.tier);assert.ok(strong(row.tier));
   assert.equal(row.originalsVerifiedForAdmission,false);
   for(const pin of [p.sources[row.detailSource],p.sources[row.journalSource]]){
    assert.match(pin.sha256,/^[a-f0-9]{64}$/);assert.ok(Number.isInteger(pin.bytes)&&pin.bytes>0);
   }
  }
 }
 assert.deepEqual([...keys].sort(),ledger.rows.filter((v:any)=>strong(v.tier)).map((v:any)=>v.key).sort());
 for(const [tier,n] of Object.entries(ledger.summary.totals))assert.equal(ledger.rows.filter((v:any)=>v.tier===tier).length,n);
 assert.equal(baseline.rows.filter((v:any)=>keys.has(v.canonicalKey)).length,baseline.summary.strong);
 assert.equal(baseline.rows.length,533);assert.equal(new Set(baseline.rows.map((v:any)=>v.key)).size,533);
 assert.equal(baseline.sources.length,179);assert.equal(new Set(baseline.sources.map((v:any)=>v.sourceUrl)).size,179);
 for(const x of semantic.strongSupplement){assert.ok(keys.has(x.key));assert.equal(known.get(x.key).tier,x.tier);}
 assert.equal(known.get('15496:257:SF4062:2022-04-28:12416:3').tier,'OFFICIAL_CONFLICT');
 assert.ok(!keys.has('15496:257:SF4062:2022-04-28:12416:3'));
});

test('all 48 legacy motion exceptions join exact retained detail receipts and preserve question/conflict boundaries',()=>{
 safe(motions);safe(receipt);
 const sourceRows=new Map<string,any>(receipt.rows.map((s:any)=>[s.url,s]));
 const staged=new Map<string,any>(packets[1].rows.map((s:any)=>[s.key,s]));
 const old=new Map<string,any>();
 for(const source of replay.sources)for(const c of source.legacyComparisons){
  if(c.fields.length)old.set('15496:'+c.eventKey,{source,c});
 }
 assert.equal(old.size,48);assert.equal(motions.rows.length,48);
 const seen=new Set<string>();
 let verified=0,held=0,conflict=0,kind=0;
 for(const row of motions.rows){
  safe(row);assert.equal(row.originalsVerifiedForAdmission,false);assert.ok(!seen.has(row.key));seen.add(row.key);
  const prior=old.get(row.key),source=sourceRows.get(row.sourceUrl);
  assert.ok(prior);assert.ok(source?.receipt);assert.ok(source.keys.includes(row.key));
  assert.equal(source.receipt.sha256,row.receiptSha256);assert.equal(source.receipt.runId,row.receiptRunId);
  assert.equal(source.bodySha256,row.detailBodySha256);assert.equal(source.bodyBytes,row.detailBodyBytes);
  assert.equal(prior.source.bodySha256,row.detailBodySha256);assert.deepEqual(prior.c,row.legacyComparison);
  assert.equal(row.exactPanel.legacySpill,true);assert.equal(row.exactPanel.disposition,'confirmed_cross_panel_spill');
  if(row.legacyComparison.fields.includes('voteKind')){kind++;assert.equal(row.historicalClassification,'PROCEDURAL_SPEAKER_RULING_APPEAL');}
  if(row.disposition==='STRONG_QUESTION_CORROBORATED_LEGACY_SPILL'){
   verified++;const s=staged.get(row.key);assert.ok(s);assert.equal(s.question,row.verifiedJournal.question);assert.equal(s.outcome,row.verifiedJournal.outcome);
   assert.equal(s.namedListSha256,row.verifiedJournal.namedListSha256);assert.equal(s.journalContextSha256,row.verifiedJournal.journalContextSha256);
   assert.equal(row.historicalClassification,'PROCEDURAL_SPEAKER_RULING_APPEAL');
  }else{
   assert.equal(row.verifiedJournal,null);
   if(row.disposition==='MATERIAL_OFFICIAL_CONFLICT_HOLD'){conflict++;assert.equal(row.key,'15496:257:SF4062:2022-04-28:12416:3');}
   else {held++;assert.equal(row.disposition,'EXACT_DETAIL_PANEL_REPAIRED_JOURNAL_PROOF_PENDING');}
  }
 }
 assert.equal(verified,16);assert.equal(held,31);assert.equal(conflict,1);assert.equal(kind,2);
 assert.equal(receipt.summary.originalsRetained,58);assert.equal(receipt.summary.retainedChoices,364);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const root='docs/evaluation/source-proof/2027-minnesota-';
const read=(n:string)=>JSON.parse(readFileSync(root+n+'-20261210.json','utf8'));
const safe=(x:any)=>{assert.equal(x.servingEligible,false);assert.equal(x.canonicalWriteAllowed,false);assert.equal(x.modelWeight,0);};
const keys=(rows:any[])=>rows.map(r=>r.key).sort();
const uniq=(rows:any[])=>assert.equal(new Set(keys(rows)).size,rows.length);
const initial=read('alternate-nonmatch-reconciliation');
const manual=read('alternate-nonmatch-manual-semantic-review');
const census=read('residual-candidate-census-after-manual-review');
const queue=read('alternate-nonmatch-remaining-recovery-queue');

test('alternate replay is a complete non-admitting partition of 131 frozen keys',()=>{
 for(const p of [initial,manual,census,queue])safe(p);
 uniq(initial.rows);assert.equal(initial.rows.length,131);
 const first=initial.rows.filter((x:any)=>x.disposition==='ADDITIONAL_SEMANTIC_REVIEW_CANDIDATE');
 assert.equal(first.length,16);assert.equal(manual.rows.length,56);assert.equal(queue.rows.length,59);
 const pending=[...first,...manual.rows];const partition=[...pending,...queue.rows];
 uniq(partition);assert.deepEqual(keys(partition),keys(initial.rows));
 assert.equal(pending.filter(x=>x.baseline).length,5);
 assert.equal(queue.rows.filter((x:any)=>x.baseline).length,5);
 for(const row of partition){safe(row);assert.equal(row.activationAllowed,false);}
 uniq(census.rows);assert.equal(census.rows.length,3042);assert.equal(census.counts.PRIOR_STRONG,2044);
 assert.deepEqual(keys(census.rows.filter((x:any)=>x.disposition==='ADDITIONAL_SEMANTIC_REVIEW_CANDIDATE')),keys(pending));
 assert.deepEqual(keys(census.rows.filter((x:any)=>['HOLD_SEMANTIC_REVIEW','HOLD_REPLAY_NONMATCH'].includes(x.disposition))),keys(queue.rows));
 for(const [disposition,n] of Object.entries(census.counts))assert.equal(census.rows.filter((x:any)=>x.disposition===disposition).length,n);
 assert.equal(manual.summary.combinedPendingIndependentReview,150);
 assert.equal(manual.summary.baselineStrongUnchanged,363);
 assert.equal(manual.sources.length,39);
 assert.equal(new Set(manual.sources.map((x:any)=>JSON.stringify([x.url,x.sha256,x.bytes]))).size,39);
 for(const pin of manual.sources){safe(pin);assert.equal(pin.disposition,'REUSE_EXISTING_PIN_NO_DUPLICATE_ACQUISITION');assert.match(pin.sha256,/^[a-f0-9]{64}$/);assert.ok(pin.bytes>0&&pin.bytes<=2*1024*1024);}
});

test('house-6 partial terminal receipts do not advance independent clearance',()=>{
 const a=read('house5-cleared-receipt-crosswalk'),b=read('house6-provisional-receipt-crosswalk');
 safe(a);safe(b);assert.equal(a.sourceOwnerCrosswalk.retainedDetailOriginals,142);
 assert.equal(a.sourceOwnerCrosswalk.retainedBaselineChoices,490);
 assert.equal(b.independentClearance,null);assert.equal(b.sources.length,29);
 const passed=b.sources.filter((x:any)=>x.terminalState==='archived_existing_choices_verified');
 const held=b.sources.filter((x:any)=>x.terminalState==='HOUSE_ORIGINAL_MOTION_MISMATCH');
 assert.equal(passed.length,28);assert.equal(held.length,1);
 assert.equal(new Set(b.sources.map((x:any)=>x.sourceUrl)).size,29);
 assert.equal(held[0].baselineChoiceKeys[0],'15496:257:SF26:2021-01-28:249:1');
 assert.equal(held[0].receiptSha256,null);
 for(const x of passed){safe(x);assert.match(x.receiptSha256,/^[a-f0-9]{64}$/);assert.equal(x.bodySha256,x.expectedBodySha256);assert.equal(x.baselineChoiceKeys.length,1);}
 assert.equal(b.summary.previousClearedOriginals,142);assert.equal(b.summary.previousClearedChoices,490);
 assert.equal(b.summary.provisionalIfIndependentlyCleared.retainedDetailOriginals,170);
 assert.equal(b.summary.provisionalIfIndependentlyCleared.retainedBaselineChoices,518);
 assert.equal(b.summary.loggedStrongBaselineChoices,25);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root='docs/evaluation/source-proof/';
const read=<T>(p:string):T=>JSON.parse(readFileSync(root+p,'utf8')) as T;
const blob=(p:string):string=>{const b=readFileSync(p);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');};
type Safe={servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number;activationAllowed?:boolean;newStrongPromotion?:boolean;independentReviewRequired?:boolean};
type Pin={url:string;sha256:string;bytes:number};
type Candidate=Safe&{key:string;baseline:boolean;detail:Pin;journal:Pin;proof:{path:string;blob:string;underlyingPath?:string;underlyingBlob?:string};question:string;outcome:string;rosterSha256:string;journalContextSha256:string;choice:string;yeas:number;nays:number;journalPages:number[]};
type Source=Pin&Safe&{kind:string;choiceKeys:string[];disposition:string;conflictingReferences:unknown[];localConflicts:unknown[]};
type Review=Safe&{rows:Candidate[];sources:Source[];summary:{candidateKeys:number;baseline:number;uniqueSourcePins:number;uniqueDetailPins:number;uniqueJournalPins:number;newPins:number;conflictingPins:number}};
type Census={rows:{key:string;disposition:string}[];counts:Record<string,number>};
type Receipt={receiptSha256:string;bodyBytes:number};
type Coverage=Safe&{rows:{url:string;keys:string[];strongKeys:string[];state:string;independentlyClearedReceipt:Receipt|null;provisionalReceipt:Receipt|null}[];totals:{clearedOriginals:number;clearedChoices:number;clearedStrongChoices:number;remainingOriginals:number;remainingChoices:number};perMember:{id:string;name:string;clearedRetained:number}[];strongDetailReuseOverlay:{independentlyClearedReceipt:Receipt|null;provisionalReceipt:Receipt|null}[];independentHouse6Clearance:string};
const review=read<Review>('2027-minnesota-independent-review-unified-index-20261211.json');
const census=read<Census>('2027-minnesota-residual-candidate-census-after-context-review-20261211.json');
const coverage=read<Coverage>('2027-historical-four-member-receipt-coverage-house6-cleared-20261211.json');
const id=(p:Pin)=>p.url+'|'+p.sha256+'|'+p.bytes;
const safe=(x:Safe)=>{assert.equal(x.servingEligible,false);assert.equal(x.canonicalWriteAllowed,false);assert.equal(x.modelWeight,0);if(x.activationAllowed!==undefined)assert.equal(x.activationAllowed,false);if(x.newStrongPromotion!==undefined)assert.equal(x.newStrongPromotion,false);};
test('unified historical review covers exactly the pending census and not prior strong keys',()=>{
 assert.equal(census.rows.length,3042);assert.equal(new Set(census.rows.map(r=>r.key)).size,3042);
 assert.equal(census.rows.filter(r=>r.disposition==='PRIOR_STRONG').length,2044);
 const pending=census.rows.filter(r=>r.disposition.includes('REVIEW_CANDIDATE')).map(r=>r.key).sort();
 assert.equal(pending.length,174);assert.deepEqual(review.rows.map(r=>r.key).sort(),pending);
 assert.equal(review.rows.filter(r=>r.baseline).length,26);
 assert.equal(review.summary.candidateKeys,174);assert.equal(review.summary.baseline,26);
 safe(review);
 for(const r of review.rows){safe(r);assert.equal(r.independentReviewRequired,true);assert.match(r.rosterSha256,/^[a-f0-9]{64}$/);assert.match(r.journalContextSha256,/^[a-f0-9]{64}$/);assert.ok(r.question&&r.outcome);assert.ok(['yea','nay'].includes(r.choice));assert.ok(Number.isInteger(r.yeas)&&Number.isInteger(r.nays)&&r.yeas+r.nays<=134);assert.equal(r.journalPages.length,2);assert.ok(r.journalPages.every(Number.isInteger));}
 const proofs=new Map<string,string>();
 for(const r of review.rows){proofs.set(r.proof.path,r.proof.blob);if(r.proof.underlyingPath&&r.proof.underlyingBlob)proofs.set(r.proof.underlyingPath,r.proof.underlyingBlob);}
 for(const [p,h] of proofs)assert.equal(blob(p),h,p);
});
test('all 174 review keys bind to exactly two deduplicated bounded source pins',()=>{
 const expected=new Map<string,Set<string>>();
 for(const r of review.rows)for(const p of [r.detail,r.journal]){assert.match(p.sha256,/^[a-f0-9]{64}$/);assert.ok(Number.isInteger(p.bytes)&&p.bytes>0&&p.bytes<=2097152);if(!expected.has(id(p)))expected.set(id(p),new Set());expected.get(id(p))!.add(r.key);}
 assert.equal(expected.size,141);assert.equal(review.sources.length,141);assert.equal(new Set(review.sources.map(p=>p.url)).size,141);
 assert.equal(review.sources.filter(p=>p.kind==='detail').length,74);assert.equal(review.sources.filter(p=>p.kind==='journal').length,67);
 assert.equal(review.sources.filter(p=>p.disposition==='NEW_REVIEW_ONLY_PIN').length,10);
 for(const p of review.sources){safe(p);assert.equal(p.independentReviewRequired,true);assert.equal(p.conflictingReferences.length,0);assert.equal(p.localConflicts.length,0);assert.deepEqual(p.choiceKeys,[...(expected.get(id(p))??[])].sort());}
 assert.equal(review.summary.conflictingPins,0);assert.equal(review.summary.uniqueSourcePins,141);
});
test('independent House-6 clearance changes original retention only, not semantic admission',()=>{
 safe(coverage);assert.equal(coverage.independentHouse6Clearance,'https://github.com/killjoy00/votepredict/issues/1698#issuecomment-7611083000');
 assert.equal(coverage.rows.length,179);assert.equal(new Set(coverage.rows.map(r=>r.url)).size,179);
 assert.equal(new Set(coverage.rows.flatMap(r=>r.keys)).size,533);
 const cleared=coverage.rows.filter(r=>r.independentlyClearedReceipt);
 assert.equal(cleared.length,170);assert.equal(cleared.flatMap(r=>r.keys).length,518);assert.equal(cleared.flatMap(r=>r.strongKeys).length,355);
 assert.equal(coverage.rows.filter(r=>!r.independentlyClearedReceipt).flatMap(r=>r.keys).length,15);
 assert.ok(coverage.rows.every(r=>r.provisionalReceipt===null));
 assert.equal(coverage.strongDetailReuseOverlay.length,149);assert.ok(coverage.strongDetailReuseOverlay.every(r=>r.independentlyClearedReceipt&&r.provisionalReceipt===null));
 assert.equal(coverage.perMember.find(r=>r.id==='15524')?.name,'Hunter Cantrell');
 assert.equal(coverage.perMember.reduce((n,r)=>n+r.clearedRetained,0),518);
});

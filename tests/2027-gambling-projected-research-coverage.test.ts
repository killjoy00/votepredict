import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {projectedGamblingCoverage,projectedGamblingMember} from '../src/gambling/projected-research-coverage';
import ledger from '../docs/evaluation/source-proof/2027-gambling-research-replay-20261214.json';

test('projected research coverage matches verified replay including Blaine overlay',()=>{
 const actual=projectedGamblingCoverage();
 assert.equal(actual.members,201);assert.equal(actual.denominator,2613);
 assert.equal(actual.covered,164);assert.equal(actual.direct,797);assert.equal(actual.recent,552);
 assert.deepEqual(actual.incoming,{members:51,covered:14,direct:35,recent:actual.incoming.recent});
 assert.equal(actual.incomingDenominator,663);assert.equal(actual.gaps.length,37);
 assert.ok(actual.gaps.every(m=>m.targeted));assert.equal(actual.gaps.filter(m=>m.access==='inaccessible').length,3);
 assert.equal(actual.gaps.filter(m=>m.access==='readable_limited').length,5);
 assert.equal(actual.productionAdmissionVerified,false);assert.equal(actual.presentPosition,'unknown');
 const out=execFileSync(process.execPath,['--input-type=module','-e',"import {loadVerifiedBlaineResearch} from './scripts/plan-2027-gambling-blaine-overlay.mjs';console.log(JSON.stringify(loadVerifiedBlaineResearch().summary));"],{encoding:'utf8',timeout:30000});
 const expected=JSON.parse(out);
 assert.equal(actual.covered,expected.covered);assert.equal(actual.direct,expected.direct);assert.equal(actual.recent,expected.recent);
 assert.equal(actual.incoming.covered,expected.incomingCovered);assert.equal(actual.incoming.direct,expected.incoming);
 assert.equal(actual.topics.reduce((n,t)=>n+t.direct,0),actual.direct);
});
test('member reference display never treats SR33 or procedures as substantive gambling and rejects wrong identity',()=>{
 let v11=0,v12=0,v14=0;
 for(const m of ledger.members){
  const r=projectedGamblingMember(m.id,m.seat,m.party)!;
  assert.ok(r);assert.equal(r.topics.length,13);assert.equal(r.presentPosition,'unknown');assert.equal(r.productionAdmissionVerified,false);
  assert.equal(projectedGamblingMember(m.id,'invalid',m.party),undefined);
  for(const ref of r.references){
   assert.ok(!ref.key.includes('75c0d819f016:2'));assert.notEqual(ref.proposal,'SR33');
   if(ref.key==='300:SF2219:2024-05-19:senate:1'){v11++;assert.equal(ref.category,'direct');}
   if(ref.key.includes('b016ef4ed00d:1')){v12++;assert.equal(ref.category,'procedural');}
   if(ref.key.includes('75c0d819f016:1')){v14++;assert.equal(ref.category,'procedural');}
  }
 }
 assert.deepEqual([v11,v12,v14],[37,37,41]);
 const ford=projectedGamblingMember('15691','senate:32','DFL')!;
 assert.equal(ford.direct,2);assert.equal(ford.references.length,4);
 assert.equal(ford.references.filter(r=>r.category==='direct').length,2);
 assert.ok(ford.references.every(r=>r.originalsRetained&&r.retentionKind==='municipal'&&r.sources.every(s=>/^[a-f0-9]{64}$/.test(s.receiptSha256??''))));
 assert.equal(ford.topics.find(t=>t.topic==='sports')?.code,'U');
});
test('owner guard stays before profile and workspace data loading; no new route',()=>{
 const paths=['src/app/dashboard/gambling/page.tsx','src/app/dashboard/legislators/preseason/[lrlId]/page.tsx'];
 for(const p of paths){const source=readFileSync(p,'utf8');assert.ok(source.includes('await requireOwner()'));assert.ok(source.includes('<ProjectedGamblingResearchMember'));}
});

test('owner-reviewed Seifert remains separate from independent evidence and named votes',()=>{
 const overview=projectedGamblingCoverage();
 assert.deepEqual(overview.ownerReviewedInclusive,{covered:165,direct:798,recent:553,incomingCovered:15,incomingDirect:36,incomingGaps:36,additionalStatements:1});
 assert.deepEqual(overview.blaineRetention,{verified:true,originals:4,observedAt:'2026-12-15T19:24:19.465095Z'});
 const s=projectedGamblingMember('15688','senate:15','R')!;
 assert.equal(s.direct,0);assert.equal(s.references.length,0);assert.equal(s.ownerReviewedStatement?.topic,'charitable');assert.equal(s.ownerReviewedStatement?.direction,'support');assert.equal(s.ownerReviewedStatement?.independentlyVerified,false);assert.equal(s.topics.find(t=>t.topic==='electronic_pulltabs')?.code,'U');assert.equal(s.presentPosition,'unknown');assert.equal(s.productionAdmissionVerified,false);
 assert.equal(projectedGamblingMember('15688','senate:15','DFL'),undefined);assert.equal(projectedGamblingMember('15691','senate:32','DFL')?.ownerReviewedStatement,undefined);
 const view=readFileSync('src/app/dashboard/gambling/research-coverage.tsx','utf8');assert.match(view,/exact spoken words and timestamp not independently verified/);assert.match(view,/public reference links only/);
});

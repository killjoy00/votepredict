import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comparisonHref, selectPair, direction, safeSource, validId, type VersionMeta } from '../src/bills/compare-selection';
const v=(n:number,day:string|null,hash:string|null='h'+n,has_text=true):VersionMeta=>({id:'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),version_key:'v'+n,published_on:day,text_url:null,source_url:null,text_hash:hash,has_text,chars:100});
test('explicit pair must belong to the selected bill and contain text',()=>{
  const a=v(1,'2025-01-01'),b=v(2,'2025-02-01'),c=v(3,'2025-03-01',null,false);
  assert.equal(selectPair([a,b,c],b.id,a.id).left?.id,b.id);
  assert.ok(selectPair([a,b],a.id,v(4,null).id).error);
  assert.ok(selectPair([a,b],a.id,a.id).error);
  assert.ok(selectPair([a,b,c],a.id,c.id).error);
  assert.ok(selectPair([a,b],'not-a-uuid',b.id).error);
});
test('default pair uses unambiguous dates; same-day or undated records are not ordered',()=>{
  const a=v(1,'2025-01-01'),b=v(2,'2025-02-01');
  assert.equal(selectPair([b,a,v(3,null)],'','').left?.id,a.id);
  assert.equal(selectPair([a,v(3,'2025-01-01')],'','').left,undefined);
  assert.equal(selectPair([a,v(3,null)],'','').left,undefined);
  assert.equal(selectPair([a,b,v(4,'2025-02-01',b.text_hash)],'','').right?.id,b.id);
  assert.match(direction(b,a),/reversed/);
  assert.match(direction(a,v(3,'2025-01-01')),/not established/);
});
test('stable share link uses stored UUIDs; source links disallow executable markup',()=>{
  const a=v(1,null),b=v(2,null),bill=v(3,null);
  assert.equal(comparisonHref(bill.id,a.id,b.id),'/dashboard/bills/compare?bill='+bill.id+'&from='+a.id+'&to='+b.id);
  assert.equal(safeSource('javascript:alert(1)'),undefined);
  assert.equal(safeSource('https://www.revisor.mn.gov/bills/'), 'https://www.revisor.mn.gov/bills/');
  assert.equal(validId(a.id),true);
});

test('bill comparison uses shared dashboard header and avoids eager server data prefetch',()=>{
  const page=readFileSync('src/app/dashboard/bills/compare/page.tsx','utf8');
  const layout=readFileSync('src/app/dashboard/layout.tsx','utf8');
  assert.match(layout,/<DashboardNavigation\s*\/>/);
  assert.doesNotMatch(page,/styles\.(?:nav|brand)\b/);
  for(const link of page.match(/<Link\b[^>]*>/g)??[]) assert.match(link,/prefetch=\{false\}/);
  assert.match(page,/tabIndex=\{0\} role="region" aria-label="Bill search results"/);
});

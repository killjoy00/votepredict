import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lookupPreseasonHistoryLink} from '../src/legislators/preseason-history-link.js';

test('optional history link is exact, fails closed on ambiguity and distinguishes outage from missing',async()=>{
  assert.deepEqual(await lookupPreseasonHistoryLink(async()=>[{id:'one'}]),{state:'linked',id:'one'});
  assert.deepEqual(await lookupPreseasonHistoryLink(async()=>[]),{state:'missing'});
  assert.deepEqual(await lookupPreseasonHistoryLink(async()=>[{id:'one'},{id:'two'}]),{state:'ambiguous'});
  assert.deepEqual(await lookupPreseasonHistoryLink(async()=>{throw Error('database unavailable');}),{state:'unavailable'});
});

test('preseason profile keeps archive sections navigable and independent of optional history link',()=>{
  const source=readFileSync('src/app/dashboard/legislators/preseason/[lrlId]/page.tsx','utf8');
  assert.ok(source.indexOf('await requireOwner()')<source.indexOf('await lookupPreseasonHistoryLink'));
  assert.match(source,/lookupPreseasonHistoryLink\(async\(\)=>/);
  assert.match(source,/l\.external_key=\$1 LIMIT 2/);
  assert.match(source,/canonical\.state==='ambiguous'/);
  assert.match(source,/canonical\.state==='unavailable'/);
  assert.match(source,/href="#government-originals"/);
  assert.match(source,/id="government-originals"/);
  assert.match(source,/href="#finance"/);
  assert.match(source,/id="finance"[^>]*><h2>Campaign finance temporarily unavailable/);
  assert.match(source,/Amounts are unknown, not zero/);
  for(const link of source.match(/<Link\b[^>]*>/g)??[])assert.match(link,/prefetch=\{false\}/);
});

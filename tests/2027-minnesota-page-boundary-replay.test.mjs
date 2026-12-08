import test from 'node:test';
import assert from 'node:assert/strict';
import {loadPageBoundaryQueue,assessPageBoundary,frozenKeys} from '../scripts/probe-2027-minnesota-page-boundary-replay.mjs';
test('only four frozen explicit page-boundary candidates, six source URLs',()=>{
 const q=loadPageBoundaryQueue();assert.equal(q.length,4);
 assert.deepEqual(q.map(({t})=>t.lrlId+':'+t.eventKey),frozenKeys);
 assert.equal(new Set(q.flatMap(({t})=>[t.detailSourceUrl,t.journalSourceUrl])).size,6);
});
test('exact page boundary proof rejects roster, context, panel and key collisions',()=>{
 const {t,p}=loadPageBoundaryQueue()[0],panel=p.panel;
 const r={...p.alternate,yeas:t.yeas,nays:t.nays,choices:{[t.lrlId]:t.choice},namedListSha256:'e'.repeat(64)};
 assert.equal(assessPageBoundary(t,p,panel,[r],[]).status,'EXACT_EVENT_SPECIFIC_PAGE_BOUNDARY');
 assert.throws(()=>assessPageBoundary(t,p,panel,[r,{...r,rollId:'other'}],[]),/ROSTER_NOT_UNIQUE/);
 assert.throws(()=>assessPageBoundary(t,p,panel,[{...r,firstPrintedPage:r.firstPrintedPage+1}],[]),/PINNED_CONTEXT_DRIFT/);
 assert.throws(()=>assessPageBoundary(t,p,{...panel,description:'Amendment'},[r],[]),/PANEL_DRIFT/);
 assert.throws(()=>assessPageBoundary(t,p,panel,[r],[{...t,eventKey:'other',journalPage:String(r.firstPrintedPage)}]),/OTHER_KNOWN_TUPLE_COMPETITOR/);
 assert.throws(()=>assessPageBoundary({...t,eventKey:'other'},p,panel,[r],[]),/TARGET_SCOPE/);
});

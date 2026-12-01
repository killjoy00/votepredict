import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inSection,pageOf,positionLabel,sectionOf,workspaceHref,gamingFinanceLead,projectedHistory} from '../src/gambling/workspace-filters.js';
test('workspace destinations keep existing topic classification and literal text leads separate',()=>{
 assert.equal(inSection({topic:'sports_betting',tribal_phrase:null},'tribal'),false);
 assert.equal(inSection({topic:'sports_betting',tribal_phrase:'tribal gaming'},'tribal'),true);
 assert.equal(inSection({topic:'charitable_gambling',pulltab_phrase:null},'pull-tabs'),false);
 assert.equal(inSection({topic:'charitable_gambling',pulltab_phrase:'electronic pull-tabs'},'pull-tabs'),true);
 assert.equal(inSection({topic:'sports_betting',racing_phrase:'racetrack'},'racing'),true);
 assert.equal(inSection({topic:'sports_betting'},'other'),false);
});
test('recorded votes alone never become a support or opposition stance',()=>{
 assert.equal(positionLabel(0,0,0,12),'Insufficient directional evidence');
 assert.equal(positionLabel(0,0,0,0),'Unknown — no linked record');
 assert.equal(positionLabel(1,1,2,0),'Mixed recorded directions');
 assert.equal(positionLabel(1,0,1,0),'Recorded support');
 assert.equal(positionLabel(0,1,1,0),'Recorded opposition');
});
test('filters normalize unsupported destinations, safely encode input, and bound pagination',()=>{
 assert.equal(sectionOf(['sports','finance']),'overview');
 assert.equal(sectionOf('sports'),'sports');
 assert.equal(workspaceHref({view:'sports',session:'all',q:'HF 1&2'}),'/dashboard/gambling?view=sports&q=HF+1%262');
 assert.deepEqual(pageOf([1,2,3],'100',2),{page:2,pages:2,total:3,rows:[3]});
 assert.equal(gamingFinanceLead('Canterbury Park'),true);
 assert.equal(gamingFinanceLead('Not related'),false);
});
test('gambling workspace requires owner before reads and does not run external acquisition on page load',()=>{
 const page=readFileSync('src/app/dashboard/gambling/page.tsx','utf8');
 const workspace=readFileSync('src/gambling/workspace.ts','utf8');
 const profile=readFileSync('src/gambling/intelligence.ts','utf8');
 assert.ok(page.indexOf('const owner=await requireOwner()')<page.indexOf('const data=await loadResearchWorkspace'));
 assert.match(workspace,/BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);
 assert.match(workspace,/ROLLBACK/);
 assert.match(workspace,/f\.owner_user_id=\$1/);
 assert.doesNotMatch(workspace,/\bfetch\s*\(/);
 assert.doesNotMatch(profile,/\bfetch\s*\(/);
 assert.match(page,/\/dashboard\/bills\/compare\?bill=/);
});

test('projection uses only exact unique LRL identifiers and excludes projected/future terms',()=>{
 const base={legislator_id:'a',session_slug:'2025-2026',status:'current',votes:2,yeas:1,nays:1,conflicts:0,records:1,supports:1,opposes:0,committees:['Commerce']};
 const members=[base,{...base,session_slug:'2027-2028',votes:9},{...base,status:'future',votes:8},{...base,legislator_id:'b',votes:10}];
 const ids=[{external_key:'lrl:12',legislator_id:'a'}];
 assert.equal(projectedHistory('12',ids,members).votes,2);
 assert.equal(projectedHistory('12',ids,members).supports,1);
 assert.equal(projectedHistory('1',ids,members).legislatorId,undefined);
 assert.equal(projectedHistory('12',[...ids,{external_key:'lrl:12',legislator_id:'b'}],members).votes,0);
});

test('gambling pages use the shared app header and disable expensive navigation prefetch',()=>{
 const page=readFileSync('src/app/dashboard/gambling/page.tsx','utf8');
 const profile=readFileSync('src/app/dashboard/legislators/[legislatorId]/gambling/page.tsx','utf8');
 const layout=readFileSync('src/app/dashboard/layout.tsx','utf8');
 assert.match(layout,/<DashboardNavigation\s*\/>/);
 for(const source of [page,profile]){
  assert.doesNotMatch(source,/styles\.brand(?:Link|Mark)?\b/);
  for(const link of source.match(/<Link\b[^>]*>/g)??[])assert.match(link,/prefetch=\{false\}/);
 }
 assert.match(page,/tabIndex=\{0\} role="region" aria-label="Scrollable research table"/);
 assert.match(page,/Inspect version/);
 assert.match(readFileSync('src/app/dashboard/gambling/workspace.module.css','utf8'),/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
});

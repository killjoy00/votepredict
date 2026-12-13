import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
// @ts-expect-error -- Standalone ESM public-only diagnostics.
import {scopes,scopeDigest,layoutDiagnostic,validateApproval} from '../scripts/1697-residual-diagnostics.mjs';

const groups=scopes();
const digest='17d1d01c70a8997309a97ac28160965f4e76359be8198265918212640349055a';
test('five disjoint finite diagnostics retain every individual scope and reject pin drift',()=>{
 assert.equal(scopeDigest(groups),digest);
 assert.deepEqual(groups.map((s:any)=>[s.count,s.maxRequests,s.maxBytes]),
  [[14,2,2799416],[20,9,4637594],[16,16,3742708],[3,4,5184469],[10,1,804460]]);
 assert.equal(new Set(groups.flatMap((s:any)=>s.targets.map((t:any)=>t.key))).size,63);
 const last=groups.at(-1);
 assert.equal(last.journalOnly,true);
 assert.deepEqual(last.pins,[last.journal]);
 assert.ok(last.targets.every((t:any)=>t.detailDate==='2019-05-25'&&t.journalSittingDate==='2019-05-24'));
 for(const g of groups){
  assert.ok(g.targets.every((t:any)=>t.priorPanel?.canonicalRosterSha256&&t.priorPanel?.namedListSha256));
  const changed=structuredClone(groups);
  changed.find((x:any)=>x.id===g.id).pins[0].bytes++;
  assert.notEqual(scopeDigest(changed),digest);
 }
});

test('approval binds exact runner, parent, template, index and diagnostics; scope-only decision fails closed',()=>{
 const template=readFileSync('scripts/1697-residual-public-research.yml.in');
 const templateBlob=createHash('sha1').update('blob '+template.length+'\0').update(template).digest('hex');
 assert.equal(templateBlob,'bb4095388336c14f3e7319b67fdf45cc4856f3f2');
 assert.match(template.toString(),/fetch-depth: 3/);
 assert.doesNotMatch(template.toString(),/secrets\.|pull_request|workflow_dispatch/);
 const record={decision:'APPROVED_ONE_PUSH_ONLY',issue:1698,
  disposition:'https://github.com/killjoy00/votepredict/issues/1698#issuecomment-1',
  reviewedHead:'a'.repeat(40),runnerBlob:'b'.repeat(40),templateBlob,
  indexBlob:'e1c1361fbb6aa69ffa140fc3ff07f60c7d577045',scopeSha256:digest};
 const verify=(r:unknown)=>validateApproval(r,record.reviewedHead,record.runnerBlob,digest);
 verify(record);
 for(const key of Object.keys(record))assert.throws(()=>verify({...record,[key]:'bad'}),/AUTHORIZATION/);
 assert.throws(()=>verify({...record,disposition:record.disposition.slice(0,-1)+'7666106156'}),/AUTHORIZATION/);
 assert.ok(!existsSync('.github/workflows/1697-residual-public-research.yml')||
  existsSync('docs/evaluation/source-proof/2027-minnesota-residual-diagnostic-authorization.json'));
});

test('unrecognized printed header emits bounded diagnostic and never infers a page',()=>{
 const result=layoutDiagnostic('bad header\ncontent\f','2013-05-18',60,1);
 assert.equal(result.error,'PDF_PRINTED_HEADER');
 assert.equal(result.parsed,undefined);
 assert.equal(result.headers[0].header,'bad header');
 assert.throws(()=>layoutDiagnostic('bad header\ncontent\f','2013-05-18',60,2),/LAYOUT_CAP/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildGovernmentPdfTargets,selectGovernmentPdfTargets,assertGovernmentPdfCapture,validateGovernmentPdfText,GOVERNMENT_PDF_KIND} from '../src/operations/2027-preseason-government-pdfs.js';
const read=(name:string)=>readFileSync('docs/evaluation/source-proof/'+name,'utf8');
const roster=read('2027-preseason-roster-20261126.json'),pilot=JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json')),manifest=JSON.parse(read('2027-incoming-government-pdf-leads-20261202.json'));
test('pinned government PDF inventory is exactly 26 official distinct documents for 12 incoming identities, not a vote admission',()=>{
 const targets=buildGovernmentPdfTargets(roster,pilot,manifest);
 assert.equal(targets.length,26);assert.equal(new Set(targets.map(t=>t.lrlId)).size,12);assert.equal(new Set(targets.map(t=>t.url)).size,26);assert.ok(targets.every(t=>t.kind===GOVERNMENT_PDF_KIND));
 assert.equal(targets.filter(t=>t.lead.purpose==='named_vote_leads').length,21);
 const bad=structuredClone(manifest);bad.sources[0].lrlId='15701';assert.throws(()=>buildGovernmentPdfTargets(roster,pilot,bad),/IDENTITY_SCOPE/);
 const url=structuredClone(manifest);url.sources[0].url='https://example.com/x.pdf';assert.throws(()=>buildGovernmentPdfTargets(roster,pilot,url),/SOURCE_SCOPE/);
});
test('name locator requires exact printed tokens and context, does not infer a vote from presence',()=>{
 const source=buildGovernmentPdfTargets(roster,pilot,manifest).find(t=>t.lrlId==='15668')!;
 assert.doesNotThrow(()=>validateGovernmentPdfText('Marble Township Krist Wollum Supervisor',source.lead));
 assert.throws(()=>validateGovernmentPdfText('Marble Township Krist Wollumson Supervisor',source.lead),/PRINTED_NAME/);
 assert.throws(()=>validateGovernmentPdfText('Krist Wollum was present',source.lead),/CONTEXT/);
});

test('successful keyless probe pins 18 exact originals and holds eight failed publishers without retrying',()=>{
 const targets=buildGovernmentPdfTargets(roster,pilot,manifest);
 const probe=JSON.parse(read('2027-incoming-government-pdf-probe-20261202.json'));
 const approved=selectGovernmentPdfTargets(targets,probe);
 assert.equal(approved.length,18);
 assert.ok(approved.every(t=>probe.results.some((r:{sourceUrl:string;bodySha256?:string})=>r.sourceUrl===t.url&&r.bodySha256===t.expectedBodySha256)));
 assert.equal(approved.some(t=>t.lrlId==='15675'),false);
 const bad=structuredClone(probe);bad.results[0].lrlId='15701';assert.throws(()=>selectGovernmentPdfTargets(targets,bad),/PROBE_IDENTITY/);
 const t=approved[0];
 const receipt={sourceUrl:t.url,lrlId:t.lrlId,bodySha256:t.expectedBodySha256,bodyBytes:t.expectedBodyBytes} as Parameters<typeof assertGovernmentPdfCapture>[1];
 assert.doesNotThrow(()=>assertGovernmentPdfCapture(t,receipt));
 assert.throws(()=>assertGovernmentPdfCapture(t,{...receipt,bodySha256:'a'.repeat(64)}),/BODY_CHANGED/);
});

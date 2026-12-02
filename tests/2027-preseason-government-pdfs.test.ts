import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildGovernmentPdfTargets,validateGovernmentPdfText,GOVERNMENT_PDF_KIND} from '../src/operations/2027-preseason-government-pdfs.js';
const read=(name:string)=>readFileSync('docs/evaluation/source-proof/'+name,'utf8');
const roster=read('2027-preseason-roster-20261126.json'),pilot=JSON.parse(read('2027-incoming-evidence-pilot-20261126-part1.json')),manifest=JSON.parse(read('2027-incoming-government-pdf-leads-20261202.json'));
test('pinned government PDF inventory is exactly 20 official distinct documents for 11 incoming identities, not a vote admission',()=>{
 const targets=buildGovernmentPdfTargets(roster,pilot,manifest);
 assert.equal(targets.length,20);assert.equal(new Set(targets.map(t=>t.lrlId)).size,11);assert.equal(new Set(targets.map(t=>t.url)).size,20);assert.ok(targets.every(t=>t.kind===GOVERNMENT_PDF_KIND));
 assert.equal(targets.filter(t=>t.lead.purpose==='named_vote_leads').length,15);
 const bad=structuredClone(manifest);bad.sources[0].lrlId='15701';assert.throws(()=>buildGovernmentPdfTargets(roster,pilot,bad),/IDENTITY_SCOPE/);
 const url=structuredClone(manifest);url.sources[0].url='https://example.com/x.pdf';assert.throws(()=>buildGovernmentPdfTargets(roster,pilot,url),/SOURCE_SCOPE/);
});
test('name locator requires exact printed tokens and context, does not infer a vote from presence',()=>{
 const source=buildGovernmentPdfTargets(roster,pilot,manifest).find(t=>t.lrlId==='15668')!;
 assert.doesNotThrow(()=>validateGovernmentPdfText('Marble Township Krist Wollum Supervisor',source.lead));
 assert.throws(()=>validateGovernmentPdfText('Marble Township Krist Wollumson Supervisor',source.lead),/PRINTED_NAME/);
 assert.throws(()=>validateGovernmentPdfText('Krist Wollum was present',source.lead),/CONTEXT/);
});

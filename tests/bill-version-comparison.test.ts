import test from 'node:test';
import assert from 'node:assert/strict';
import { compareBillText, canonicalText, normalizeLayout, MAX_DOCUMENT_CHARS } from '../src/bills/compare';
const doc=(s:string)=>'ARTICLE 1\nSection 1.\n[240A.01] DEFINITIONS.\nSubdivision 1. Terms. '+s;
const changed=(a:string,b:string)=>compareBillText(a,b).blocks.filter(x=>x.kind!=='unchanged');
function reconstruct(a:string,b:string) {
  const diff=compareBillText(a,b);
  assert.equal(diff.blocks.map(x=>x.runs.filter(r=>r.kind!=='add').map(r=>r.text).join('')).filter(Boolean).join(' '),canonicalText(normalizeLayout(a)));
  assert.equal(diff.blocks.map(x=>x.runs.filter(r=>r.kind!=='remove').map(r=>r.text).join('')).filter(Boolean).join(' '),canonicalText(normalizeLayout(b)));
  return diff;
}
test('identical and layout-only editions',()=>{
  assert.equal(changed(doc('The fee is $10.'),doc('The fee is $10.')).length,0);
  assert.equal(compareBillText(doc('The fee is $10.'),doc('The   fee is\n$10.')).formattingOnly,true);
});
test('words, numeric amounts, percentages, negation and punctuation are retained',()=>{
  const a=doc('The fee is $10. The rate is 10 percent. A licensee may operate.');
  const b=doc('The fee is $25. The rate is 20 percent. A licensee may not operate!');
  const diff=reconstruct(a,b);
  const block=diff.blocks.find(x=>x.kind==='modified')!;
  assert.ok(block.runs.some(r=>r.kind==='add'&&r.text.includes('25')));
  assert.ok(block.runs.some(r=>r.kind==='add'&&r.text.includes('not')));
  assert.ok(block.runs.some(r=>r.kind==='add'&&r.text.includes('!')));
  assert.ok(block.cues.includes('Money'));
  assert.ok(block.cues.includes('Percentages'));
  assert.equal(block.subdivisionsModified,1);
});
test('inserted, removed and renumbered statutory sections',()=>{
  const a='Section 1. [240A.01] One.\nSec. 2. [240A.02] Two.';
  const b='Section 1. [240A.01] One.\nSec. 2. [240A.03] Three.\nSec. 3. [240A.02] Two.';
  const d=reconstruct(a,b);
  assert.equal(d.blocks.filter(x=>x.kind==='added').length,1);
  assert.ok(d.blocks.some(x=>x.kind==='modified'&&x.label.includes('→')));
  assert.equal(reconstruct(b,a).blocks.filter(x=>x.kind==='removed').length,1);
});
test('reordering never loses or invents text',()=>{
  reconstruct('Sec. 1. Alpha.\nSec. 2. Beta.\nSec. 3. Gamma.','Sec. 2. Beta.\nSec. 1. Alpha.\nSec. 3. Gamma.');
});
test('unstructured and mixed layouts use full-document fallback',()=>{
  const d=reconstruct('A bill. A person shall pay.','Section 1. A person shall not pay.');
  assert.equal(d.structured,false);
  assert.equal(d.blocks.length,1);
});
test('explicit editorial markup and statute citations are preserved',()=>{
  assert.ok(changed('new text begin A. new text end','A.').length);
  assert.equal(normalizeLayout('240.01 Definitions\n240.02 Licenses'),'240.01 Definitions\n240.02 Licenses');
  const numbered=Array.from({length:12},(_,i)=>'1.'+(i+1)+' Text '+i).join('\n');
  assert.equal(normalizeLayout(numbered),Array.from({length:12},(_,i)=>'Text '+i).join('\n'));
});
test('missing and oversize inputs fail explicitly',()=>{
  assert.throws(()=>compareBillText(' ','Valid'),/stored text/);
  assert.throws(()=>compareBillText('a'.repeat(MAX_DOCUMENT_CHARS+1),'Valid'),/size limit/);
});
test('large repeated documents are deterministic and bounded, preserving both sides',()=>{
  const a='The license fee shall be ten dollars. '.repeat(5000);
  const b='The applicant may pay twenty dollars. '.repeat(5000);
  const d=reconstruct(a,b);
  assert.deepEqual(compareBillText(a,b),d);
});
test('stored text treated literally, not executable markup',()=>{
  reconstruct('A <script> old','A <script>alert(1)</script>');
});

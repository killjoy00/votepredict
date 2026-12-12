import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
// @ts-expect-error -- native standalone ESM proof verifier.
import {preflight} from '../scripts/1697-residual-offline-preflight.mjs';
// @ts-expect-error -- exact existing canonical roster digest function.
import {canonicalRoster} from '../scripts/probe-2027-minnesota-journal-recovery.mjs';
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const path='docs/evaluation/source-proof/2027-minnesota-residual-offline-literal-delta-20261212.json';
const packet=JSON.parse(readFileSync(path,'utf8'));
function inline(s:string){
 const words=s.trim().split(/\s+/).filter(Boolean),out:string[]=[];
 for(let i=0;i<words.length;i++){
  let n=words[i];
  if(n==='Spk.')n+=' '+words[++i];
  if(n.endsWith(',')){assert.match(words[i+1]??'',/^(?:[A-Z]\.){1,3}$/);n+=' '+words[++i]}
  out.push(n);
 }
 return out;
}
test('three offline literal proposals have exact complete selected blocks and roster, no source replay',()=>{
 const {plan,index,queue,delta}=preflight();
 assert.equal(packet.rows.length,3);
 assert.equal(new Set(packet.rows.map((x:any)=>x.key)).size,3);
 for(const x of packet.rows){
  assert.ok(plan.rows.some((r:any)=>r.key===x.key));
  assert.equal(delta.rows.some((r:any)=>r.key===x.key),false);
  assert.equal(plan.proposals.some((p:any)=>p.keys.includes(x.key)),false);
  const raw=readFileSync(x.proof.path);
  assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),x.proof.blob);
  const p=JSON.parse(raw.toString('utf8')),r=p.rows.find((r:any)=>r.key===x.key),w=r.layoutEvidence.windows[0],l=x.layout;
  assert.equal(r.sourceIdentityClean,true);assert.equal(p.source.pageScope.allHeadersVerified,true);
  assert.equal(r.layoutEvidence.total,1);assert.equal(r.layoutEvidence.truncated,false);assert.deepEqual(r.competingKeys,[]);
  assert.equal(l.windowSequenceSha256,w.sequenceSha256);
  const blocks=w.blocks.slice(l.anchorIndex,l.outcomeIndex+1).map((b:any,i:number)=>{
   const j=l.anchorIndex+i,h=w.headings.find((h:any)=>h.j===j),text=h?.s??b.text;
   assert.equal(sha(text),b.sha256);return {j,page:b.page,text,sha256:b.sha256};
  });
  assert.equal(sha(blocks.map((b:any)=>b.page+':'+b.text).join('\n')),l.selectedBlockSha256);
  assert.deepEqual(blocks.filter((b:any)=>b.text!==w.blocks[b.j].text).map((b:any)=>b.j),l.restoredHeadingIndices);
  const list=(i:number,end:number,kind:string)=>{
   const h=w.headings.find((h:any)=>h.j===i);assert.ok(h.s.includes(kind+' were:'));
   const tail=h.s.split(kind+' were:').at(-1);
   return [...(tail.trim()?inline(tail):[]),...w.blocks.slice(i+1,end).filter((b:any)=>b.text!=='* * *').map((b:any)=>b.text)];
  };
  const yes=list(l.affirmativeIndex,l.negativeIndex,'affirmative'),no=list(l.negativeIndex,l.outcomeIndex,'negative');
  assert.deepEqual(yes,l.yes);assert.deepEqual(no,l.no);assert.equal(yes.length,r.yeas);assert.equal(no.length,r.nays);
  assert.equal(canonicalRoster(yes,no),r.panel.canonicalRosterSha256);assert.equal(x.rosterSha256,r.panel.canonicalRosterSha256);
  assert.ok((r.choice==='yea'?yes:no).includes('Dorholt'));assert.equal(x.choice,r.choice);
  const a=blocks[0],q=blocks.find((b:any)=>b.j===l.questionIndex),o=blocks.at(-1);
  assert.deepEqual(x.journalAnchor,{page:a.page,text:a.text,textSha256:a.sha256});
  assert.equal(x.question,q.text.match(/The (?:question|vote) (?:was taken|recurred) on .+? and the roll was called\./)?.[0]);
  assert.equal(x.outcome,o.text);assert.deepEqual(x.journalPages,[q.page,o.page]);
  assert.equal(x.publisherPage,r.publisherPage);assert.equal(x.publisherDate,r.date);assert.deepEqual(x.detail,r.detail);assert.deepEqual(x.journal,r.journal);
  assert.equal(index.rows.some((y:any)=>y.key===x.key||y.member===x.member&&y.journal.url===x.journal.url&&y.rosterSha256===x.rosterSha256&&y.journalPages[0]<=o.page&&y.journalPages[1]>=q.page),false);
  const route=queue.find((q:any)=>q.htmlUrl===r.journal.url.replace(/\.pdf$/,'.htm'));
  assert.ok(route);
  assert.deepEqual(route.targets.filter((t:any)=>t.lrlId===x.member&&t.lrlId+':'+t.eventKey!==x.key&&t.bill===r.bill&&t.yeas===x.yeas&&t.nays===x.nays&&t.choice===x.choice&&(!t.journalPage||+t.journalPage>=q.page&&+t.journalPage<=o.page)),[]);
  assert.equal(x.independentReviewRequired,true);assert.equal(x.canonicalWriteAllowed,false);
 }
});

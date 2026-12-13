import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
// @ts-expect-error -- existing standalone ESM offline preflight.
import {preflight} from '../scripts/1697-residual-offline-preflight.mjs';
const packet=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-residual-special-session-251-diagnostic-proposal-20261212.json','utf8'));
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
test('residual sitting proposal preserves exact held partition and five distinct pinned events without activation',()=>{
 const {plan,index,census,delta}=preflight();
 for(const pin of packet.inputs){
  const raw=readFileSync(pin.path);
  assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),pin.blob);
 }
 const literal=read('docs/evaluation/source-proof/2027-minnesota-residual-offline-literal-delta-20261212.json');
 const replay=read('docs/evaluation/source-proof/2027-minnesota-alternate-nonmatch-replay-20261210-shard-3.json');
 const disambiguation=read('docs/evaluation/source-proof/2027-minnesota-alternate-semantic-disambiguation-20261211.json');
 const g=packet.proposal, p=packet.partition;
 assert.deepEqual(p.existingFiniteProposalKeys,plan.proposals.flatMap((x:any)=>x.keys));
 assert.deepEqual(p.existingOfflineProposalKeys,[...delta.rows,...literal.rows].map((x:any)=>x.key));
 assert.deepEqual(p.officialConflictKeys,plan.rows.filter((x:any)=>x.category==='PRESERVE_OFFICIAL_CONFLICT').map((x:any)=>x.key));
 const all=[...p.existingFiniteProposalKeys,...p.existingOfflineProposalKeys,...p.newSittingDiagnosticKeys,...p.officialConflictKeys,...p.otherResidualKeys];
 assert.equal(all.length,147);assert.equal(new Set(all).size,147);
 assert.deepEqual([...all].sort(),plan.rows.map((x:any)=>x.key).sort());
 assert.equal(p.otherResidualKeys.length,76);assert.equal(p.existingFiniteProposalKeys.length,53);assert.equal(p.existingOfflineProposalKeys.length,7);assert.equal(p.officialConflictKeys.length,1);
 assert.equal(g.authorization,'PROPOSAL_ONLY_REQUIRES_SEPARATE_INDEPENDENT_APPROVAL');
 assert.equal(g.maxRequests,1);assert.equal(g.maxBytes,804460);
 assert.deepEqual(g.journal,{url:'https://www.house.mn.gov/cco/journals/2019-20/J0524001.pdf',sha256:'3462d5377b7896ec8edd652d4d13fecf1dc08cb3bc0c9d2af9cf2e77ec084489',bytes:804460,date:'2019-05-24',day:1,session:'251'});
 assert.equal(packet.rows.length,10);assert.equal(new Set(packet.rows.map((r:any)=>r.selectedRollId)).size,5);
 assert.deepEqual(g.keys,p.newSittingDiagnosticKeys);assert.deepEqual(g.keys,packet.rows.map((r:any)=>r.key));assert.equal(new Set(g.keys).size,10);
 assert.deepEqual(g.detailPinsReadOnly,[...new Map(packet.rows.map((r:any)=>[r.detail.url,r.detail])).values()]);assert.equal(g.detailPinsReadOnly.length,4);
 for(const x of packet.rows){
  const r=replay.rows.find((y:any)=>y.key===x.key),d=disambiguation.rows.find((y:any)=>y.key===x.key);
  assert.ok(r&&d);assert.equal(d.disposition,'HOLD_SEMANTIC_REVIEW');
  assert.deepEqual(x.priorReasons,d.priorReasons);assert.equal(r.detailDate,'2019-05-25');assert.equal(r.journal.date,'2019-05-24');
  assert.equal(x.publisherDate,r.detailDate);assert.equal(x.publisherPage,r.detailPage);assert.equal(x.journalSittingDate,r.journal.date);
  assert.deepEqual(x.detail,{url:r.detailSourceUrl,sha256:r.detailBodySha256,bytes:r.detailBodyBytes});assert.deepEqual(x.panel,r.panel);
  assert.equal(r.journal.url,g.journal.url);assert.equal(r.journal.sha256,g.journal.sha256);assert.equal(r.journal.bytes,g.journal.bytes);
  const matches=r.exactRosterMatches.filter((m:any)=>m.semantic.match);
  assert.equal(matches.length,1);const m=matches[0];
  assert.equal(m.rollId,x.selectedRollId);assert.equal(m.canonicalRosterSha256,r.panel.canonicalRosterSha256);
  assert.equal(x.rosterSha256,m.canonicalRosterSha256);assert.equal(x.journalContextSha256,m.journalContextSha256);
  assert.deepEqual(x.selectedJournalPages,[m.firstPrintedPage,m.lastPrintedPage]);assert.equal(x.question,m.question);assert.equal(x.outcome,m.outcome);
  assert.equal(x.choice,r.choice);assert.equal(x.choice,m.choices[x.member]);assert.equal(x.yeas,m.yeas);assert.equal(x.nays,m.nays);assert.equal(x.yeas,r.yeas);assert.equal(x.nays,r.nays);
  assert.equal(x.parsedBill,m.bill);assert.deepEqual(x.billAnchor,m.billAnchor);assert.deepEqual(x.contextTail,m.contextTail.slice(-2));
  if(x.bill==='HF13'){assert.equal(m.bill,null);assert.ok(m.contextTail.some((t:any)=>t.page===87&&t.text.startsWith('H. F. No. 13, A bill for an act')));}
  else assert.equal(m.bill,x.bill);
  assert.deepEqual(x.rejectedRosterIdenticalRolls,r.exactRosterMatches.filter((y:any)=>y.rollId!==m.rollId).map((y:any)=>({rollId:y.rollId,bill:y.bill,question:y.question,semanticMatch:y.semantic.match})));
  assert.ok(x.rejectedRosterIdenticalRolls.every((y:any)=>!y.semanticMatch));assert.deepEqual(r.knownCompetitors,[]);
  assert.equal(index.rows.some((y:any)=>y.key===x.key||y.member===x.member&&y.journal.url===r.journal.url&&(y.rollId===m.rollId||y.journalContextSha256===m.journalContextSha256)),false);
  assert.equal(census.rows.some((y:any)=>y.disposition==='PRIOR_STRONG'&&y.key.startsWith(x.member+':251:'+x.bill+':2019-05-25:')&&[String(m.firstPrintedPage),String(m.lastPrintedPage),r.detailPage].includes(y.key.split(':')[4])),false);
  assert.equal(x.disposition,'HOLD_PENDING_EXACT_SITTING_DATE_AND_LOCATOR_DIAGNOSTIC');
  for(const k of ['originalRetained','servingEligible','canonicalWriteAllowed','activationAllowed','newStrongPromotion'])assert.equal(x[k],false);
  assert.equal(x.modelWeight,0);assert.equal(x.independentReviewRequired,true);
 }
 assert.equal(packet.rows.filter((r:any)=>r.rejectedRosterIdenticalRolls.length===9).length,2);
 assert.equal(packet.summary.independentlyClearedStaged,851);assert.equal(packet.summary.priorStrong,2044);
});

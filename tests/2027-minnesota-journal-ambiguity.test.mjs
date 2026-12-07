import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canonicalRoster,extractRolls,htmlSegments} from '../scripts/probe-2027-minnesota-journal-recovery.mjs';
import {actionKind,compatible,selectParity,ambiguityQueue,parseFrozenPanel,applyRecoveredDetailPins,alternateRosterCandidates} from '../scripts/probe-2027-minnesota-journal-ambiguity.mjs';
const target={eventKey:'257:HF5:2021-04-22:15:1',lrlId:'15496',bill:'HF5',detailPage:'15',detailDate:'2021-04-22',choice:'yea',yeas:2,nays:1};
const digest=canonicalRoster(['Munson','Spk. Hortman'],['Cantrell']);
test('speaker title and ordering normalization only, retain cross-side uniqueness',()=>{
 assert.equal(digest,canonicalRoster(['Hortman','Munson'],['Cantrell']));
 assert.equal(canonicalRoster(['Hortman'],['Spk. Hortman']),null);
 assert.notEqual(digest,canonicalRoster(['Munson','Cantrell'],['Hortman']));
});
test('strict detail panel checks key, ordinal, exact description and full roster',()=>{
 const html='<div class="collapsible-panel"><tbody><tr><td>HF5</td><td>H.F. No. 5<br>Passage</td><td></td><td>2</td><td>1</td><td>15</td><td>04/22/2021</td></tr></tbody><div class="panel-content"><h3>H.F. No. 5</h3>Passage<h3>2 YEA and 1 Nay</h3>Date: 04/22/2021 Journal Page 15 - <table>Those who voted in the affirmative were:<td>Hortman</td><td>Munson</td></table><table>Those who voted in the negative were:<td>Cantrell</td></table></div>';
 const p=parseFrozenPanel(html,target);assert.equal(p.canonicalRosterSha256,digest);assert.equal(p.description,'H.F. No. 5 Passage');
 assert.throws(()=>parseFrozenPanel(html,{...target,detailPage:'16'}),/DETAIL_IDENTITY_TUPLE/);
 assert.throws(()=>parseFrozenPanel(html,{...target,choice:'nay'}),/NAMED_CHOICE/);
});
test('publisher kind and full roster separate two same-tally questions',()=>{
 const base={rollId:'a',bill:'HF5',yeas:2,nays:1,choices:{'15496':'yea'},firstPrintedPage:15,lastPrintedPage:16,canonicalRosterSha256:digest,question:'The question was taken on the passage of the bill and the roll was called.',outcome:'The bill was passed.'};
 const second={...base,rollId:'b',question:'The question was taken on the Winkler motion and the roll was called.',billAnchor:{text:'Winkler moved that the rules of the House be so far suspended so that H. F. No. 5 be placed upon its final passage.'}};
 const p={description:'H.F. No. 5 Passage',amendment:'',canonicalRosterSha256:digest};
 assert.equal(selectParity(target,p,[base,second]).match.rollId,'a');
 assert.equal(selectParity(target,p,[base,{...base,rollId:'c'}]).match,null);
 assert.equal(selectParity(target,{...p,canonicalRosterSha256:'different'},[base]).match,null);
 assert.equal(actionKind(second.billAnchor.text),'suspend');
 assert.equal(compatible({description:'Daudt motion - Suspension of Rules',amendment:''},second).match,false);
});
test('frozen 22 unresolved keys across 12 journals',()=>{const q=ambiguityQueue();assert.equal(q.length,12);assert.equal(q.reduce((s,j)=>s+j.targets.length,0),22)});

test('all nine missing pins resolve from the frozen provenance crosswalk without changing the vote identities',()=>{
 const frozen=ambiguityQueue().flatMap(j=>j.targets),filled=ambiguityQueue(true).flatMap(j=>j.targets);
 assert.equal(frozen.length,22);assert.equal(filled.length,22);
 assert.equal(filled.filter(t=>t.pinProvenance).length,9);
 for(const t of filled){const original=frozen.find(x=>x.eventKey===t.eventKey&&x.lrlId===t.lrlId);assert.ok(original);for(const field of ['eventKey','lrlId','bill','detailPage','detailDate','choice','yeas','nays','detailSourceUrl','journalSourceUrl'])assert.equal(t[field],original[field]);assert.match(t.detailBodySha256,/^[a-f0-9]{64}$/);if(t.pinProvenance)assert.ok(t.detailBodyBytes>0);else assert.equal(t.detailBodySha256,original.detailBodySha256)}
 const crosswalk=JSON.parse(readFileSync('docs/evaluation/source-proof/2027-minnesota-detail-pin-provenance-crosswalk-20261207.json','utf8'));
 const corrupted=structuredClone(crosswalk);corrupted.ambiguityHoldRows[0].choice=corrupted.ambiguityHoldRows[0].choice==='yea'?'nay':'yea';
 assert.throws(()=>applyRecoveredDetailPins(frozen,corrupted),/RECOVERED_PIN_TUPLE/);
});

test('plain and nested amendments with identical full rosters remain distinct',()=>{
 const nested={rollId:'nested',bill:'HF5',yeas:2,nays:1,choices:{'15496':'yea'},firstPrintedPage:15,lastPrintedPage:15,canonicalRosterSha256:digest,question:'The question was taken on the Hortman amendment to the Grossell amendment and the roll was called.',outcome:'The motion prevailed and the amendment to the amendment was adopted.'};
 const plain={...nested,rollId:'plain',question:'The question was taken on the Grossell amendment and the roll was called.',outcome:'The motion prevailed and the amendment was adopted.'};
 const panel={description:'H.F. NO. 5 Amendment to Amendment',amendment:'',canonicalRosterSha256:digest};
 assert.equal(selectParity(target,panel,[nested,plain]).match.rollId,'nested');
 assert.equal(selectParity(target,{...panel,description:'H.F. NO. 5 Amendment'},[nested,plain]).match.rollId,'plain');
 assert.equal(selectParity(target,{...panel,description:'H.F. NO. 5 Amendment'},[nested]).match,null);
 const unanchored={...plain,bill:null};assert.equal(selectParity(target,{...panel,description:'Amendment'},[unanchored]).match,null);
 assert.equal(alternateRosterCandidates(target,{...panel,description:'Amendment'},[unanchored]).total,1);
});

test('initial punctuation does not erase actor identity or the explicit bill anchor',()=>{
 const date='2020-08-12',day=1,head='<p>Journal of the House - 1st Day - Wednesday, August 12, 2020 - Top of Page 15</p>';
 const lines=['Hansen, R. moved to amend the Scott amendment to H. F. No. 5, as follows:','The question was taken on the Hansen, R., amendment to the Scott amendment, and the roll was called. There were 2 yeas and 1 nays as follows:','Those who voted in the affirmative were:','Hortman','Munson','Those who voted in the negative were:','Cantrell','The motion prevailed and the amendment to the amendment was adopted.'];
 const r=extractRolls(htmlSegments(head+lines.map(x=>'<p>'+x+'</p>').join(''),date,day)).rolls;
 assert.equal(r.length,1);assert.equal(r[0].bill,'HF5');assert.match(r[0].billAnchor.text,/Hansen, R\./);
 const panel={description:'H.F. NO. 5 Amendment to Scott Amendment',amendment:'Hansen, R',canonicalRosterSha256:digest};
 assert.equal(selectParity(target,panel,r).match.rollId,r[0].rollId);
 assert.equal(selectParity(target,{...panel,amendment:'Hansen, S.'},r).match,null);
 assert.equal(selectParity(target,{...panel,amendment:'Hansen'},r).match,null);
 assert.equal(extractRolls(htmlSegments(head+lines.slice(1).map(x=>'<p>'+x+'</p>').join(''),date,day)).rolls[0].bill,null);
});

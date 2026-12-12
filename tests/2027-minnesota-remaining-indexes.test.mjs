import test from 'node:test';
import assert from 'node:assert/strict';
import {parseJournalIndex,parseResolutionPanels} from '../scripts/probe-2027-minnesota-remaining-indexes.mjs';
const index='<div>Monday, April 26, 2021</div><p>46th Legislative Day</p><a href="/cco/journals/2021-22/J0426046.htm">HTML</a> or <a href="/cco/journals/2021-22/J0426046.pdf">PDF</a><div>Subsequent Proceedings 2021</div><a href="/cco/journals/2021-22/subseq.htm">HTML</a>';
test('official index binds exact date, day and paired native links; dispositions for subsequent proceedings',()=>{const r=parseJournalIndex(index,'257');assert.deepEqual(r.entries,[{session:'257',date:'2021-04-26',day:46,htmlUrl:'https://www.house.mn.gov/cco/journals/2021-22/J0426046.htm',pdfUrl:'https://www.house.mn.gov/cco/journals/2021-22/J0426046.pdf'}]);assert.equal(r.exceptions[0].reason,'SUBSEQUENT_PROCEEDINGS')});
test('journal index rejects weekday mismatches and duplicate official date entries',()=>{assert.throws(()=>parseJournalIndex(index.replace('Monday','Tuesday'),'257'),/DATE_WEEKDAY/);assert.throws(()=>parseJournalIndex(index+index,'257'),/INDEX_DUPLICATE/)});
const people={'15496':{name:'Jeremy Munson',surname:'Munson',district:'23B',party:'R',from:'2018-02-20',to:'2022-12-31'},'15524':{name:'Hunter Cantrell',surname:'Cantrell',district:'56A',party:'DFL',from:'2019-01-08',to:'2020-12-31'}};
const panel='<div class="collapsible-panel"><tbody><tr><td>HC0001</td><td>H.C. NO. 1<br>Adoption</td><td></td><td>1</td><td>1</td><td>123</td><td>06/15/2020</td></tr></tbody><div class="panel-content"><h3>H.C. NO. 1</h3><div>Adoption</div><h3>1 YEA and 1 Nay</h3><div>Date: 06/15/2020</div><div>Journal Page 123 - * See Journal</div><div>Those who voted in the affirmative were:<table><td>Cantrell</td></table></div><div>Those who voted in the negative were:<table><td>Munson</td></table></div>';
test('resolution named choices are separate from journal semantic review',()=>{const r=parseResolutionPanels(panel,'252','HC0001',people,['15496','15524']);assert.equal(r.panels[0].eventKey,'252:HC1:2020-06-15:123:1');assert.deepEqual(r.panels[0].dispositions.map(x=>x.choice),['nay','yea']);assert.equal(r.panels[0].semanticReviewRequired,true)});
test('wrong identity, duplicate names, incorrect tally fail closed; missing name is not a vote',()=>{for(const x of [panel.replace('HC0001','HC0002'),panel.replace('<td>Munson</td>','<td>Cantrell</td>'),panel.replace('1 YEA','2 YEA')])assert.equal(parseResolutionPanels(x,'252','HC0001',people,['15496','15524']).holds.length,1);assert.equal(parseResolutionPanels(panel.replace('<td>Munson</td>','<td>Other</td>'),'252','HC0001',people,['15496','15524']).panels[0].dispositions[0].choice,null)});

test('publisher unquoted uppercase anchors and mixed quoting are parsed without accepting foreign hosts',()=>{
 const native='<div>Subsequent Proceedings 2022</div><A href=https://www.house.mn.gov/cco/journals/2021-22/JSup2022.htm>HTML</A><A href=https://www.house.mn.gov/cco/journals/2021-22/JSup2022.pdf>PDF</A><div>Monday, May 23, 2022</div><div>116th Legislative Day</div><A href=https://www.house.mn.gov/cco/journals/2021-22/J0523116.htm>HTML</A><A href=\'https://www.house.mn.gov/cco/journals/2021-22/J0523116.pdf\'>PDF</A>';
 const x=parseJournalIndex(native,'257');assert.equal(x.links,4);assert.deepEqual(x.entries,[{session:'257',date:'2022-05-23',day:116,htmlUrl:'https://www.house.mn.gov/cco/journals/2021-22/J0523116.htm',pdfUrl:'https://www.house.mn.gov/cco/journals/2021-22/J0523116.pdf'}]);assert.equal(x.exceptions[0].reason,'SUBSEQUENT_PROCEEDINGS');
 assert.throws(()=>parseJournalIndex(native.replaceAll('www.house.mn.gov','example.org'),'257'),/INDEX_NO_LINKS/);
 assert.throws(()=>parseJournalIndex(native.replaceAll('href=','data-href='),'257'),/INDEX_NO_LINKS/);
});

test('isolation mode keeps unique dates, deduplicates identical entries, and quarantines conflicting dates/day/URLs',()=>{
 const unique='<div>Monday, April 19, 2021</div><p>42nd Legislative Day</p><A href=/cco/journals/2021-22/J0419042.htm>HTML</A>';
 const base='<div>Monday, April 26, 2021</div><p>46th Legislative Day</p><A href=/cco/journals/2021-22/J0426046.htm>HTML</A>';
 const repeated=parseJournalIndex(unique+base+base,'257',{isolateConflicts:true});
 assert.equal(repeated.entries.length,2);assert.equal(repeated.exceptions.filter(e=>e.reason==='DUPLICATE_IDENTICAL_ENTRY').length,1);
 const conflict=base.replace('J0426046.htm','J0426046part2.htm');
 const r=parseJournalIndex(unique+base+conflict,'257',{isolateConflicts:true});
 assert.equal(r.entries.length,1);assert.equal(r.entries[0].date,'2021-04-19');assert.equal(r.exceptions.filter(e=>e.reason==='CONFLICTING_INDEX_ENTRY').length,2);
 const dayConflict=base.replace('46th','42nd');
 assert.equal(parseJournalIndex(unique+dayConflict,'257',{isolateConflicts:true}).entries.length,0);
});

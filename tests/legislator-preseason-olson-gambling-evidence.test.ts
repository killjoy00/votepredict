import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {selectOlsonHistoricalGamblingDecisions,OLSON_SUBSTANTIVE_GAMBLING_TOTAL} from '../src/legislators/preseason-olson-gambling-evidence.js';
import type {OlsonDecision} from '../src/legislators/preseason-olson-decisions.js';
const raw=readFileSync('docs/evaluation/source-proof/2027-gambling-standalone-handoff-20261206.json');
const handoff=JSON.parse(raw.toString('utf8')).crossAgentReuse.historical.twelfthPass.records as Array<{
 eventKey:string;bill:string;date:string;roll:number;choice:'yea'|'nay';exactQuestion:string;actionKind:string;topic:string;
 tally:{yea:number;nay:number};sourceUrl:string;bodySha256:string;locator:{firstPdfPage:number;firstPrintedPage:number;lastPrintedPage:number}
}>;
const fixture:OlsonDecision[]=handoff.map(p=>({key:p.eventKey,kind:'floor',bill:p.bill,date:p.date,roll:p.roll,choice:p.choice,
 action:p.actionKind==='passage'?'Passage':p.actionKind==='concurrence'?'Concurrence':'Procedural question',
 question:p.exactQuestion,yeas:p.tally.yea,nays:p.tally.nay,sourceUrl:p.sourceUrl,bodySha256:p.bodySha256,
 firstPdfPage:p.locator.firstPdfPage,firstPrintedPage:p.locator.firstPrintedPage,lastPrintedPage:p.locator.lastPrintedPage,
 journalNumber:0,receiptSha:'a'.repeat(64),outcome:'Fixture only',method:'Synthetic test, not actual retained evidence'}));
test('historical gambling projection matches only the exact substantive crosswalk of the already reviewed decisions',()=>{
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),'0f78bb90160c04f5134e20fe44a98454e9cd98c5');
 assert.equal(handoff.length,14);assert.equal(OLSON_SUBSTANTIVE_GAMBLING_TOTAL,13);
 const selected=selectOlsonHistoricalGamblingDecisions('15701',fixture);
 assert.equal(selected.length,13);
 assert.deepEqual(selected.map(r=>[r.decision.key,r.gamblingTopic]),handoff.filter(p=>p.actionKind!=='procedure').map(p=>[p.eventKey,p.topic]));
 assert.ok(selected.every(r=>r.decision.key!=='MI:House:2012-03-28:145'));
 assert.equal(selectOlsonHistoricalGamblingDecisions('15701',[]).length,0);
 assert.equal(selectOlsonHistoricalGamblingDecisions('wrong',fixture).length,0);
});
test('missing, ambiguous or changed historical records cannot supply gambling display evidence',()=>{
 const row=fixture[0],remaining=fixture.slice(1);
 for(const patch of [{kind:'committee' as const},{date:'2012-01-01'},{roll:1},{choice:'nay' as const},{question:'other'},{action:'Procedural question'},
  {yeas:1},{nays:1},{sourceUrl:'https://example.org/'},{bodySha256:'b'.repeat(64)},{receiptSha:'invalid'},{firstPdfPage:1},{firstPrintedPage:1},{lastPrintedPage:1}]){
  assert.equal(selectOlsonHistoricalGamblingDecisions('15701',[...remaining,{...row,...patch}]).length,12);
 }
 assert.equal(selectOlsonHistoricalGamblingDecisions('15701',remaining).length,12);
 assert.equal(selectOlsonHistoricalGamblingDecisions('15701',[...fixture,row]).length,12);
});

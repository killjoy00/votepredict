import test from 'node:test';
import assert from 'node:assert/strict';
import {journalTargets,crossmatchJournalPassages,decodeJournalHtml,type LocatorHold} from '../src/operations/2027-preseason-mn-journal-locators';
const t=journalTargets.find(t=>t.date==='2018-05-19')!;
const header=(p:number)=>'<p>Journal of the House - 101st Day - Saturday, May 19, 2018 - Top of Page '+p+'</p>';
const h:LocatorHold={eventKey:'246:HF3202:2018-05-19:no-journal:2',bill:'HF3202',date:t.date,choice:'yea',yeas:2,nays:1,lrlId:'15496',motionSha256:'a'.repeat(64),voteKindHint:'passage'};
const vote='<p>H.&nbsp;F.&nbsp;No.&nbsp;3202, A bill for an act relating to health.</p><p>The bill was read for the third time, as amended by the Senate, and placed upon its repassage.</p><p>The question was taken on the repassage of the bill and the roll was called. There were 2 yeas and 1 nays as follows:</p><p>Those who voted in the affirmative were:</p><table><tr><td><p>Munson</p></td><td><p>Other</p></td></tr></table>'+header(10827)+'<p>Those who voted in the negative were:</p><p>Opposed</p><p>The bill was repassed, as amended by the Senate, and its title agreed to.</p>';
test('independent exact vote/tally/choice, explicit question, outcome and cross-page locator',()=>{
 const r=crossmatchJournalPassages(header(10826)+vote,t,[h]);
 assert.equal(r.matches.length,1);assert.equal(r.matches[0].firstPrintedPage,10826);assert.equal(r.matches[0].lastPrintedPage,10827);assert.equal(r.matches[0].outcome,'Repassed');assert.equal(r.matches[0].reviewRequired,true);assert.equal(r.newVotesInserted,0);
});
test('holds conflicting vote, tally, outcome, duplicate names, or stale bill heading',()=>{
 for(const x of [vote.replace('Munson','Someone'),vote.replace('Other','Munson'),vote.replace('1 nays','0 nays'),vote.replace('The bill was repassed, as amended by the Senate, and its title agreed to.','The motion prevailed.'),vote.replace('3202','3203')])assert.equal(crossmatchJournalPassages(header(10826)+x,t,[h]).matches.length,0);
 assert.equal(crossmatchJournalPassages(header(10826)+vote,t,[{...h,choice:'nay'}]).matches.length,0);
 assert.equal(crossmatchJournalPassages(header(10826)+vote,t,[{...h,voteKindHint:'amendment'}]).matches.length,0);
});
test('identity, page sequence, and ambiguity fail closed',()=>{
 assert.throws(()=>crossmatchJournalPassages(header(10826).replace('May 19','May 20')+vote,t,[h]),/JOURNAL_PAGE_IDENTITY/);
 assert.throws(()=>crossmatchJournalPassages(header(10825)+vote,t,[h]),/JOURNAL_PAGE_SEQUENCE/);
 assert.equal(crossmatchJournalPassages(header(10826)+vote+vote.replace(header(10827),header(10828)),t,[h]).matches.length,0);
 assert.equal(crossmatchJournalPassages(header(10826)+vote,t,[h,{...h,eventKey:h.eventKey+'-other'}]).matches.length,0);
});

test('legacy unclosed paragraphs and explicit Windows charset preserve vote boundaries',()=>{
 const old=(header(10826)+vote).replace(/<\/p>/g,'').replace(/&nbsp;/g,'\xa0');
 const bytes=Buffer.from('<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1252"></head><body>'+old+'</body></html>','latin1');
 const r=crossmatchJournalPassages(decodeJournalHtml(bytes,'text/html'),t,[h]);
 assert.equal(r.matches.length,1);assert.equal(r.stages.outcome,1);
});
test('explicit as-amended disposition and placed-upon-passage wording',()=>{
 const v=vote.replace('The bill was read for the third time, as amended by the Senate, and placed upon its repassage.','The bill was placed upon its final passage.')
 .replace('on the repassage of the bill','on the passage of the bill').replace('The bill was repassed, as amended by the Senate, and its title agreed to.','The bill was passed, as amended, and its title agreed to.');
 assert.equal(crossmatchJournalPassages(header(10826)+v,t,[h]).matches[0].outcome,'Passed');
});

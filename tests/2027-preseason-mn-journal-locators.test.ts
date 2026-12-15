import test from 'node:test';
import assert from 'node:assert/strict';
import {journalTargets,crossmatchJournalPassages,crossmatchJournalPdfPassages,decodeJournalHtml,type LocatorHold} from '../src/operations/2027-preseason-mn-journal-locators';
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

test('exact alternate PDF requires every printed page, date, full list and disposition',()=>{
 const target=journalTargets.find(x=>x.date==='2018-05-15')!;
 const hold={...h,date:target.date,eventKey:'246:HF3202:2018-05-15:no-journal:2'};
 const pages=Array.from({length:198},(_,i)=>(i%2===0?'97TH DAY] TUESDAY, MAY 15, 2018 '+(10517+i):(10517+i)+' JOURNAL OF THE HOUSE [97TH DAY')+'\n\n');
 pages[0]+='H. F. No. 3202, A bill for an act relating to health.\n\nThe bill was read for the third time, as amended, and placed upon its final passage.\n\nThe question was taken on the passage of the bill and the roll was called.\nThere were 2 yeas and 1 nays as follows:\n\nThose who voted in the affirmative were:\n\nMunson       Other\n';
 pages[1]+='Those who voted in the negative were:\n\nOpposed\n\nThe bill was passed, as amended, and its title agreed to.\n';
 const raw=pages.join('\f')+'\f';
 const result=crossmatchJournalPdfPassages(raw,target,[hold]);
 assert.equal(result.matches.length,1);assert.equal(result.matches[0].firstPrintedPage,10517);assert.equal(result.matches[0].lastPrintedPage,10518);assert.ok(result.matches[0].journalUrl.endsWith('.pdf'));
 assert.throws(()=>crossmatchJournalPdfPassages(pages.slice(1).join('\f'),target,[hold]),/JOURNAL_PDF_PAGE_COUNT/);
 assert.throws(()=>crossmatchJournalPdfPassages(raw.replace('TUESDAY, MAY 15','TUESDAY, MAY 16'),target,[hold]),/JOURNAL_PDF_PAGE_IDENTITY/);
 assert.equal(crossmatchJournalPdfPassages(raw.replace('Munson       Other','Munson       Munson'),target,[hold]).matches.length,0);
});

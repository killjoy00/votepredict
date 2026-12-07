import test from 'node:test';
import assert from 'node:assert/strict';
import {htmlSegments,pdfSegments,extractRolls,matchRecovery,recoveryQueue} from '../scripts/probe-2027-minnesota-journal-recovery.mjs';
const date='2020-08-12',day=1,header=p=>'<p>Journal of the House - 1st Day - Wednesday, August 12, 2020 - Top of Page '+p+'</p>';
const body=['Neu moved that the rules be so far suspended so that House Concurrent Resolution No. 1 be now considered and be placed upon its adoption.','The question was taken on the Neu motion and the roll was called. There were 2 yeas and 1 nays as follows:','Those who voted in the affirmative were:','Munson','Ward, J.A.','Those who voted in the negative were:','Cantrell','The motion did not prevail.'];
const target={lrlId:'15496',eventKey:'254:HC1:2020-08-12:15:1',bill:'HC1',date,journalPage:'15',choice:'yea',yeas:2,nays:1};
const html=(ss)=>ss.map(s=>'<p>'+s+'</p>').join('');
test('tally-first parsing requires explicit resolution context, exact tally and named choices',()=>{
 const p=htmlSegments(header(15)+html(body),date,day),r=extractRolls(p);
 assert.equal(r.rolls.length,1);assert.equal(r.rolls[0].bill,'HC1');assert.equal(r.rolls[0].choices['15524'],'nay');
 assert.equal(matchRecovery(r.rolls,[target])[0].status,'RECOVERY_MACHINE_MATCH');
 for(const t of [{...target,bill:'HR1'},{...target,choice:'nay'},{...target,journalPage:'16'},{...target,yeas:3}])assert.equal(matchRecovery(r.rolls,[t])[0].status,'NO_STRICT_MATCH');
});
test('isolated invalid header and nonconsecutive page cannot bridge named lists',()=>{
 const p=htmlSegments(header(15)+html(body.slice(0,4))+header(17)+html(body.slice(4)),date,day);
 assert.equal(p.issues[0].state,'HEADER_SEQUENCE');assert.equal(extractRolls(p).rolls.length,0);
 const good=htmlSegments(header(13)+'<p>Unrelated text</p>'+header(15)+html(body),date,day);
 assert.equal(extractRolls(good).rolls.length,1);
 const duplicate=htmlSegments(header(15)+html(body)+header(19)+header(15)+'<p>Repeated page</p>',date,day);
 assert.deepEqual(duplicate.duplicatedPages,[15]);assert.equal(extractRolls(duplicate).rolls.length,0);
});
test('PDF text requires alternating printed-page identity and at least one exact date',()=>{
 const p='1ST DAY] Wednesday, August 12, 2020 15\n\n'+body.join('\n\n')+'\f16 SPECIAL SESSION [1ST DAY\n\nAdministrative text\f';
 const a=pdfSegments(p,date,day,2);assert.equal(a.firstPrintedPage,15);assert.equal(extractRolls(a).rolls.length,1);
 assert.throws(()=>pdfSegments(p.replace('August 12','August 13'),date,day,2),/PDF_PRINTED_HEADER/);
 assert.throws(()=>pdfSegments(p.replace('16 SPECIAL','18 SPECIAL'),date,day,2),/PDF_PRINTED_SEQUENCE/);
 assert.throws(()=>pdfSegments('16 SPECIAL SESSION [1ST DAY\n\ntext\f',date,day,1),/PDF_DATE_UNVERIFIED/);
});
test('exact complete disjoint rosters, local bill evidence and uniqueness',()=>{
 const p=htmlSegments(header(15)+html(body),date,day),r=extractRolls(p).rolls;
 assert.equal(matchRecovery(r,[target,{...target,eventKey:'duplicate'}])[0].status,'AMBIGUOUS');
 assert.equal(matchRecovery([...r,{...r[0],rollId:'other'}],[target])[0].status,'AMBIGUOUS');
 assert.equal(matchRecovery(r,[target,{...target,lrlId:'15524',choice:'nay'}]).filter(x=>x.status==='RECOVERY_MACHINE_MATCH').length,2);
 assert.equal(extractRolls(htmlSegments(header(15)+html(body.map(x=>x==='Ward, J.A.'?'Munson':x)),date,day)).rolls.length,0);
 const noContext=extractRolls(htmlSegments(header(15)+html(body.slice(1)),date,day));assert.equal(noContext.rolls[0].bill,null);
 assert.equal(matchRecovery(noContext.rolls,[target])[0].status,'NO_STRICT_MATCH');
});
test('all held keys and resolution keys accounted for from frozen evidence',()=>{
 const {held,resRoutes}=recoveryQueue();assert.equal(held.length,63);assert.equal(held.reduce((s,j)=>s+j.targets.length,0),1263);
 assert.equal(resRoutes.length,6);assert.equal(resRoutes.reduce((s,j)=>s+j.targets.length,0),12);
});

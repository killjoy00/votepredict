import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMichiganFloorRolls} from '../src/operations/2027-preseason-michigan-floor-rolls.js';
const scope={year:2012,number:17,date:'2012-02-21',printedFirstPage:219};
const others=Array.from({length:105},(_,i)=>'Member'+String.fromCharCode(65+Math.floor(i/26),65+i%26));
const roster=['Olson',...others];
const columns=(xs:string[])=>Array.from({length:Math.ceil(xs.length/4)},(_,i)=>xs.slice(i*4,i*4+4).join('     ')).join('\n');
const cover='No. 17\nREGULAR SESSION OF 2012\nHouse Chamber, Lansing, Tuesday, February 21, 2012.\n'+columns(roster.map(n=>n+'—present'));
const page2='220 JOURNAL OF THE HOUSE [February 21, 2012] [No. 17\n';
const page3='No. 17] [February 21, 2012] JOURNAL OF THE HOUSE 221\n';
function fixture(yes:string[],no:string[],y=yes.length,n=no.length){
 return [cover,page2+'House Bill No. 5032, entitled\nWas read a third time and passed.\nRoll Call No. 66      Yeas—'+y+'\n'+columns(yes.slice(0,24)),
  page3+columns(yes.slice(24))+'\nNays—'+n+'\n'+columns(no)+'\nIn The Chair: Walsh'].join('\f')+'\f';
}
test('cross-page Olson vote requires full named lists, exact tallies and real header',()=>{
 const r=parseMichiganFloorRolls(fixture(roster.slice(0,75),roster.slice(75)),scope);
 assert.equal(r.rollMarkers,1);assert.equal(r.namedChoiceCandidates,1);assert.equal(r.holds.length,0);
 assert.deepEqual([r.records[0].roll,r.records[0].choice,r.records[0].yeas,r.records[0].nays,r.records[0].firstPrintedPage,r.records[0].lastPrintedPage,r.records[0].billHint],[66,'yea',75,31,220,221,'HB5032']);
 assert.equal(r.records[0].questionReviewRequired,true);assert.equal(r.admittedChoices,0);assert.equal(r.rawBodyRetained,false);
});
test('explicit nay and unlisted name are distinct; attendance never becomes a vote',()=>{
 const a=parseMichiganFloorRolls(fixture(others.slice(0,70),['Olson',...others.slice(70)]),scope);
 assert.equal(a.records[0].choice,'nay');
 const b=parseMichiganFloorRolls(fixture(others.slice(0,70),others.slice(70)),scope);
 assert.equal(b.namedChoiceCandidates,0);assert.equal(b.records[0].choice,'no_named_choice');
});
test('reject duplicate, unknown, cross-list membership, wrong tally and missing chair',()=>{
 for(const raw of [
  fixture(['Olson','Olson',...others.slice(0,68)],others.slice(68)),
  fixture(['Olsonson',...others.slice(0,69)],others.slice(69)),
  fixture(['Olson',...others.slice(0,69)],['Olson',...others.slice(69)]),
  fixture(roster.slice(0,75),roster.slice(75),76,31),
  fixture(roster.slice(0,75),roster.slice(75)).replace('In The Chair: Walsh','')]){
  const p=parseMichiganFloorRolls(raw,scope);assert.equal(p.records.length,0);assert.equal(p.holds.length,1);
 }
});
test('reject mismatched journal identity or page numbering; absence of roll markers is not a choice',()=>{
 const raw=fixture(roster.slice(0,75),roster.slice(75));
 assert.throws(()=>parseMichiganFloorRolls(raw,{...scope,date:'2012-02-22'}),/JOURNAL_IDENTITY/);
 const bad=raw.replace('JOURNAL OF THE HOUSE 221','JOURNAL OF THE HOUSE 222');
 assert.equal(parseMichiganFloorRolls(bad,scope).holds[0].reason,'ROLL_PAGE_HEADER');
 const empty=parseMichiganFloorRolls(cover+'\f'+page2+'Motion prevailed.',scope);
 assert.equal(empty.rollMarkers,0);assert.equal(empty.namedChoiceCandidates,0);
});

import test from 'node:test';
import {parsePanels,compare} from '../scripts/diagnose-2027-minnesota-house-recovery.mjs';
function check(x,c){if(!x)throw Error(c)}
const url="https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF2128";
const first="<div class=\"collapsible-panel\"><tbody><tr><td>HF2128</td><td>H.F. NO. 2128<br>CALENDAR FOR THE DAY<br>Amendment</td><td>Quam</td><td>1</td><td>1</td><td>6777</td><td>04/26/2021</td></tr></tbody><div class=\"panel-content\"><h3>H.F. NO. 2128</h3><div><b>CALENDAR FOR THE DAY Amendment</b></div><h3>1 YEA and 1 Nay</h3><div>Date: 04/26/2021</div><div>Journal Page 6777 - * Please see Journal</div><div>Those who voted in the affirmative were:<table><td>Munson<td></table></div><div>Those who voted in the negative were:<table><td>Other<td></table></div></div>";
const second="<div class=\"collapsible-panel\"><tbody><tr><td>HF2128</td><td>Appeal Ruling<br>Shall the decision of the Speaker stand</td><td><br></td><td>1</td><td>1</td><td>6778</td><td>04/26/2021</td></tr></tbody><div class=\"panel-content\"><h3>Appeal Ruling</h3><div><b>Shall the decision of the Speaker stand</b></div><h3>1 YEA and 1 Nay</h3><div>Date: 04/26/2021</div><div>Journal Page 6778 - * Please see Journal</div><div>Those who voted in the affirmative were:<table><td>Other<td></table></div><div>Those who voted in the negative were:<table><td>Munson<td></table></div></div>";
const blank="<div class=\"collapsible-panel\"><tbody><tr><td>HF2128</td><td><br>H.F. NO. 2128<br>Passage</td><td></td><td>1</td><td>1</td><td>6779</td><td>04/26/2021</td></tr></tbody><div class=\"panel-content\"><h3></h3><div><b>H.F. NO. 2128 Passage</b></div><h3>1 YEA and 1 Nay</h3><div>Date: 04/26/2021</div><div>Journal Page 6779 - * Please see Journal</div><div>Those who voted in the affirmative were:<table><td>Munson<td></table></div><div>Those who voted in the negative were:<table><td>Other<td></table></div></div>";
const doc={
  "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF2128",
  "lrlId": "15496",
  "votes": [
    {
      "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF2128",
      "sourceName": "Munson",
      "eventKey": "257:HF2128:2021-04-26:6777:1",
      "date": "2021-04-26",
      "journalPage": "6777",
      "yeas": 1,
      "nays": 1,
      "choice": "yea",
      "motion": "CALENDAR FOR THE DAY"
    },
    {
      "url": "https://www.house.mn.gov/Votes/Details?SessionKey=257&BillNumber=HF2128",
      "sourceName": "Munson",
      "eventKey": "257:HF2128:2021-04-26:6778:2",
      "date": "2021-04-26",
      "journalPage": "6778",
      "yeas": 1,
      "nays": 1,
      "choice": "nay",
      "motion": "CALENDAR FOR THE DAY 1 YEA and 1 Nay Date: 04/26/2021 Journal Page 6777 Munson Other Appeal Ruling Shall the decision of the Speaker stand"
    }
  ]
};
test("adjacent procedural panel isolated; legacy spill detected",()=>{const d=compare(doc,parsePanels(first+second,url));check(d.matched===2&&d.records[0].motionDisposition==="legacy_filtered_label"&&d.records[1].motionDisposition==="confirmed_cross_panel_spill"&&!d.records[1].questionAndOutcomeVerified,"FAIL")});
test("blank-heading variant matches publisher description",()=>check(parsePanels(first+second+blank,url).panels[2].hasBillHeading,"FAIL"));
test("tally conflict does not match",()=>{const x=JSON.parse(JSON.stringify(doc));x.votes[1].yeas=2;check(compare(x,parsePanels(first+second,url)).matched===1,"FAIL")});
test("duplicate member and changed tally fail closed",()=>{check(parsePanels(first+second.replace("<td>Other<td>","<td>Munson<td>"),url).holds[0].reason==="DUPLICATE_NAME","FAIL");check(parsePanels(first+second.replace("1 YEA and 1 Nay","2 YEA and 1 Nay"),url).holds[0].reason==="HEADING_TALLY_MISMATCH","FAIL")});
test("header disagreement and missing locator fail closed",()=>{check(parsePanels(first+second.replace("<h3>Appeal Ruling","<h3>Unrelated"),url).holds[0].reason==="HEADER_DESCRIPTION_MISMATCH","FAIL");check(parsePanels(first+second.replace("<td>6778</td>","<td>-</td>"),url).holds[0].reason==="LOCATOR_MISSING","FAIL")});
test("missing panel does not infer vote",()=>check(compare(doc,parsePanels(first,url)).records[1].status==="event_key_unmatched","FAIL"));

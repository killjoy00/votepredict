import type {OlsonDecision} from './preseason-olson-decisions';

// Exact substantive subset of 14 historical crosswalk keys, source blob
// 0f78bb90160c04f5134e20fe44a98454e9cd98c5, rejoined to the frozen Olson
// seven-part handoff. HB5009 2012-03-28 roll 145 is a procedural appeal,
// not substantive passage. This module never certifies retention itself.
// Only call with decisions returned by the exact retained-profile adapter.
const PINS = [
 {
  "key": "MI:House:2011-09-07:322",
  "bill": "HB4722",
  "date": "2011-09-07",
  "roll": 322,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Prohibit cash assistance access through casino ATMs",
  "yeas": 108,
  "nays": 0,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2011-HJ-09-07-066.pdf",
  "bodySha256": "1e71ec3632850d1606b10e694629903b4d9cbfea55137433cc39e63daeeb6541",
  "firstPdfPage": 7,
  "firstPrintedPage": 2127,
  "lastPrintedPage": 2127
 },
 {
  "key": "MI:House:2011-12-08:537",
  "bill": "HB5147",
  "date": "2011-12-08",
  "roll": 537,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Lottery prize payout percentage sunset",
  "yeas": 107,
  "nays": 1,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2011-HJ-12-08-099.pdf",
  "bodySha256": "558eb248cc08442c409897b530dca3bfdae5a0f23a6a3217dc0476b244fad79a",
  "firstPdfPage": 8,
  "firstPrintedPage": 2784,
  "lastPrintedPage": 2785
 },
 {
  "key": "MI:House:2012-02-21:66",
  "bill": "HB5032",
  "date": "2012-02-21",
  "roll": 66,
  "choice": "yea",
  "question": "Third reading and passage as amended February 16",
  "actionKind": "passage",
  "topic": "Lottery winner information sharing with state agencies",
  "yeas": 105,
  "nays": 1,
  "sourceUrl": "https://legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-02-21-017.pdf",
  "bodySha256": "396717381e77474062d37468ee33f53d35cf1b24c847cb87bd8c97414daaeae8",
  "firstPdfPage": 8,
  "firstPrintedPage": 226,
  "lastPrintedPage": 227
 },
 {
  "key": "MI:House:2012-02-21:67",
  "bill": "HB5033",
  "date": "2012-02-21",
  "roll": 67,
  "choice": "yea",
  "question": "Third reading and passage, H-4",
  "actionKind": "passage",
  "topic": "Public assistance eligibility of certain lottery winners",
  "yeas": 67,
  "nays": 39,
  "sourceUrl": "https://legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-02-21-017.pdf",
  "bodySha256": "396717381e77474062d37468ee33f53d35cf1b24c847cb87bd8c97414daaeae8",
  "firstPdfPage": 9,
  "firstPrintedPage": 227,
  "lastPrintedPage": 227
 },
 {
  "key": "MI:House:2012-03-29:152",
  "bill": "HB5009",
  "date": "2012-03-29",
  "roll": 152,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Expand exemption for card playing at specified senior facilities",
  "yeas": 106,
  "nays": 4,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-03-29-034.pdf",
  "bodySha256": "adee6e7b28ef5f61f80b77a998a2a8416da35e0499b42e788acfeec4029b5a10",
  "firstPdfPage": 12,
  "firstPrintedPage": 528,
  "lastPrintedPage": 528
 },
 {
  "key": "MI:House:2012-03-29:162",
  "bill": "SB711",
  "date": "2012-03-29",
  "roll": 162,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Lottery bureau sharing winner names with Department of Human Services",
  "yeas": 109,
  "nays": 1,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-03-29-034.pdf",
  "bodySha256": "adee6e7b28ef5f61f80b77a998a2a8416da35e0499b42e788acfeec4029b5a10",
  "firstPdfPage": 24,
  "firstPrintedPage": 540,
  "lastPrintedPage": 541
 },
 {
  "key": "MI:House:2012-03-29:163",
  "bill": "SB712",
  "date": "2012-03-29",
  "roll": 163,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Lottery and gambling winnings in family independence eligibility",
  "yeas": 109,
  "nays": 1,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-03-29-034.pdf",
  "bodySha256": "adee6e7b28ef5f61f80b77a998a2a8416da35e0499b42e788acfeec4029b5a10",
  "firstPdfPage": 25,
  "firstPrintedPage": 541,
  "lastPrintedPage": 542
 },
 {
  "key": "MI:House:2012-03-29:166",
  "bill": "HB5033",
  "date": "2012-03-29",
  "roll": 166,
  "choice": "yea",
  "question": "Concur in Senate substitute S-1",
  "actionKind": "concurrence",
  "topic": "Lottery-related public assistance eligibility and asset test",
  "yeas": 71,
  "nays": 39,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-03-29-034.pdf",
  "bodySha256": "adee6e7b28ef5f61f80b77a998a2a8416da35e0499b42e788acfeec4029b5a10",
  "firstPdfPage": 29,
  "firstPrintedPage": 545,
  "lastPrintedPage": 545
 },
 {
  "key": "MI:House:2012-05-30:331",
  "bill": "SB1077",
  "date": "2012-05-30",
  "roll": 331,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Raffle-license eligibility for a fraternal organization not affiliated with a national organization",
  "yeas": 109,
  "nays": 1,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-05-30-054.pdf",
  "bodySha256": "75e9b3d3f1e3a649af92a094b54211d8c37ef804473e9e71295e058bc3aaa28f",
  "firstPdfPage": 23,
  "firstPrintedPage": 1029,
  "lastPrintedPage": 1030
 },
 {
  "key": "MI:House:2012-06-13:429",
  "bill": "SB109",
  "date": "2012-06-13",
  "roll": 429,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Prohibit access to cash benefits at ATMs in casinos or casino enterprises (1939 PA 280, section 57v; enacted as 2012 PA 197)",
  "yeas": 110,
  "nays": 0,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-06-13-061.pdf",
  "bodySha256": "82abfe23c8ea3544ae1a5557d52849a577463b723848d0e8eda9b159ccf367ff",
  "firstPdfPage": 9,
  "firstPrintedPage": 1817,
  "lastPrintedPage": 1817
 },
 {
  "key": "MI:House:2012-06-14:464",
  "bill": "HB5437",
  "date": "2012-06-14",
  "roll": 464,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Lottery act §32; lottery-prize deduction for unemployment compensation debts",
  "yeas": 110,
  "nays": 0,
  "sourceUrl": "https://legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-06-14-062.pdf",
  "bodySha256": "876a5c385906c7dd72d77362c4b7f646cd1e7e9cd37272d94af66d1b7467f2b1",
  "firstPdfPage": 27,
  "firstPrintedPage": 1877,
  "lastPrintedPage": 1877
 },
 {
  "key": "MI:House:2012-07-18:501",
  "bill": "SB601",
  "date": "2012-07-18",
  "roll": 501,
  "choice": "yea",
  "question": "Third reading and passage, H-1",
  "actionKind": "passage",
  "topic": "Club Keno advertising and allocation of lottery revenue",
  "yeas": 79,
  "nays": 31,
  "sourceUrl": "https://legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-07-18-063.pdf",
  "bodySha256": "d0efb3d3d98355c3306488f16378ec068e8c1711b5790435e649db353e5511ef",
  "firstPdfPage": 47,
  "firstPrintedPage": 1977,
  "lastPrintedPage": 1978
 },
 {
  "key": "MI:House:2012-11-08:592",
  "bill": "HB5546",
  "date": "2012-11-08",
  "roll": 592,
  "choice": "yea",
  "question": "Third reading and passage",
  "actionKind": "passage",
  "topic": "Amend horse racing law of 1995",
  "yeas": 91,
  "nays": 16,
  "sourceUrl": "https://www.legislature.mi.gov/documents/2011-2012/Journal/House/pdf/2012-HJ-11-08-073.pdf",
  "bodySha256": "b4bf946046da2ce3361dbf46bb4e44d18b541bb98562d994253dded1df0c3796",
  "firstPdfPage": 4,
  "firstPrintedPage": 2250,
  "lastPrintedPage": 2251
 }
] as const;
export const OLSON_SUBSTANTIVE_GAMBLING_TOTAL=13;
export type OlsonHistoricalGamblingDecision={decision:OlsonDecision;gamblingTopic:string};
export function selectOlsonHistoricalGamblingDecisions(memberId:string,decisions:readonly OlsonDecision[]):OlsonHistoricalGamblingDecision[]{
 if(memberId!=='15701'||decisions.length>1756)return [];
 const counts=new Map<string,number>();
 for(const d of decisions)counts.set(d.key,(counts.get(d.key)??0)+1);
 const out:OlsonHistoricalGamblingDecision[]=[];
 for(const p of PINS){
  if(counts.get(p.key)!==1)continue;
  const d=decisions.find(x=>x.key===p.key);
  if(!d||d.kind!=='floor'||d.bill!==p.bill||d.date!==p.date||d.roll!==p.roll||
   d.choice!==p.choice||d.question!==p.question||d.action!==(p.actionKind==='passage'?'Passage':'Concurrence')||
   d.yeas!==p.yeas||d.nays!==p.nays||d.sourceUrl!==p.sourceUrl||d.bodySha256!==p.bodySha256||
   d.firstPdfPage!==p.firstPdfPage||d.firstPrintedPage!==p.firstPrintedPage||d.lastPrintedPage!==p.lastPrintedPage||
   !/^[a-f0-9]{64}$/.test(d.receiptSha))continue;
  out.push({decision:d,gamblingTopic:p.topic});
 }
 return out;
}

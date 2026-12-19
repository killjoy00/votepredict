# Minnesota House prediction-market amendment in the non-serving preview

The existing [`#1696` research roll](source-proof/2027-gambling-2026-amendment-and-incoming-screen-20261214.json) had the named House vote on Greenman’s **S4760A12** to SF4760. The ordinary House adapter parses this event as generic `CALENDAR FOR THE DAY`, without its amendment reference or substantive scope. The preview now attaches that missing context and the verified official originals to the exact roll, not to the preceding Duran amendments or the succeeding final passage. The amendment restricts covered prediction-market activity, advertisements and specified supporting services, with exceptions. It was adopted 72–59 on April 30, 2026, and is not evidence of an overall position on gambling, the entire bill, or any other proposal.

## Original-source readback

| Original | Bytes | SHA-256 | Check |
| --- | ---: | --- | --- |
| [House Journal](https://www.house.mn.gov/cco/journals/2025-26/J0430067.htm) | 1,727,671 | `e3ccca792a6b2902b92853aeb6822be5f718be994218767f5e4fce5083ece9bc` | Printed pp. 6294–6296: amendment text and exact named roll; journal prints Speaker Demuth as “Spk. Demuth” |
| [House Voting System](https://www.house.mn.gov/Votes/Details?BillNumber=SF4760&SessionKey=302) | 111,100 | `6fd412cf33d3956b8b1072a14ce416018564cf51159a2bba229e6ae86461588a` | S4760A12 named roll, identical 131 normalized names and choices; page 6295, exact stored selector `302:SF4760:2026-04-30:6295:3` |
| [Legislative Reference Library](https://www.lrl.mn.gov/legdb/results?body=Both&gender=&q=&search=session&sess=94) | 316,001 | `882d9db8d1f04a3a3b454cfa938d321e00676f1f7cf41d230cafc81d7a6cd49d` | Rechecked 103 projected members’ stable IDs against prior House service. The 28 remaining printed names are part of the roll fingerprint, not new projected links. |

All 103 eligible sourced names (61 yea, 42 nay) traversed the actual shared preview entry point in fixtures. The existing choice key is reused if bound; a source-only choice requires the member's stable historical House term, exact original Senate-filed bill, no ambiguous event, and no existing bound choice. Old cutoffs stay unchanged. No production access, insert, scoring, serving or deployment.

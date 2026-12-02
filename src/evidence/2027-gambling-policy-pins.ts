// Exact retained source scope for #1696. Not a serving input or a second evidence store.
export const GAMBLING_POLICY_BATCH='2026-12-02-gambling-retained-policy';
export const GAMBLING_POLICY_MARKER='VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT_GAMBLING_20261202';
export const GAMBLING_POLICY_METHOD='manual_exact_retained_html_candidate_attribution_distinct_topic';
export const GAMBLING_POLICY_REVIEWED_ON='2026-12-02';
export type GamblingPolicyPin={
 lrlId:string; seat:string; memberName:string; sourceUrl:string; publisher:string;
 sourceKind:'published_candidate_questionnaire'|'candidate_campaign_page';
 sourceRunId:string; observedAt:string; sourceBodySha256:string; sourceBodyBytes:number;
 sourceReceiptSha256:string; priorReviewSha256:string; priorReviewSha256s:readonly string[];
 priorValidationSha256:string; sourceClaimedDate:string|null; claimedPublicationAt:string|null;
 statement:{topic:string;direction:string;paraphrase:string;exactQuote:string;sourceLocator:string;directionalCandidate:boolean};
};
export const GAMBLING_POLICY_PINS:readonly GamblingPolicyPin[]=[
  {
    "lrlId": "15658",
    "seat": "house:5B",
    "memberName": "Jonathan Claussen",
    "sourceUrl": "https://ivoterguide.com/candidate/94149",
    "publisher": "iVoterGuide",
    "sourceKind": "published_candidate_questionnaire",
    "sourceRunId": "45941461152:1",
    "observedAt": "2026-11-27T04:44:34.825Z",
    "sourceBodySha256": "ba6735366070e877c4c73143f97fe32015bd9bac1ac7c4d9cd636dfe1eb63ee8",
    "sourceBodyBytes": 154889,
    "sourceReceiptSha256": "9a3ad00e923a4f707f320316e0930029ffc062651a4703792c44688847a112dc",
    "priorReviewSha256": "7a7e529955c1a4115770697ba4cac536be29dcd89fb929148b52354cf518237d",
    "priorReviewSha256s": [
      "7a7e529955c1a4115770697ba4cac536be29dcd89fb929148b52354cf518237d"
    ],
    "priorValidationSha256": "8952f92bdbd8e0af6472e509cc19ead4dee009033ab6ca640d95a4b7b340f014",
    "sourceClaimedDate": null,
    "claimedPublicationAt": null,
    "statement": {
      "topic": "gambling_general_expansion",
      "direction": "oppose",
      "paraphrase": "Strongly disagrees with expanding gambling in Minnesota. Does not distinguish sports betting, casinos, tribal gaming or other products.",
      "exactQuote": "Strongly Disagree",
      "sourceLocator": "iVoterGuide candidate response to I support the expansion of gambling in my state.",
      "directionalCandidate": true
    }
  },
  {
    "lrlId": "15693",
    "seat": "senate:37",
    "memberName": "Kristy A. Janigo",
    "sourceUrl": "https://kristyjanigoformn.com/priorities/",
    "publisher": "Candidate campaign",
    "sourceKind": "candidate_campaign_page",
    "sourceRunId": "46153502912:1",
    "observedAt": "2026-11-28T14:15:34.631Z",
    "sourceBodySha256": "e6c7b80ffb4a69f9a9749793ec6a4dbc5c94d4ad1c1789fbef86203e46da1bfb",
    "sourceBodyBytes": 228270,
    "sourceReceiptSha256": "531698ba8668ca03d9601c179bdde7ef7c05bc29508e2284e442d96001e03ba7",
    "priorReviewSha256": "855b4a807193ae3018e9c0f5727023cf134e3063212ab83ee1840deda607b651",
    "priorReviewSha256s": [
      "28efb8c3a67b8401242ea5dd5e37074354da674e11a23dad650f462a466c5037",
      "855b4a807193ae3018e9c0f5727023cf134e3063212ab83ee1840deda607b651"
    ],
    "priorValidationSha256": "5df076a83db33b62df789e3c74bd46676570b8ecec889fa08f231f507527d33b",
    "sourceClaimedDate": null,
    "claimedPublicationAt": "2025-08-28T02:49:56.000Z",
    "statement": {
      "topic": "gambling_charitable_tax_reduction",
      "direction": "support_reduction",
      "paraphrase": "Advocates meaningful charitable gambling tax cuts for local charities and veterans organizations, citing the stadium payoff. No position on legalization or licensing is inferred.",
      "exactQuote": "small, local charities deserve meaningful tax cuts",
      "sourceLocator": "Campaign priorities, paragraph on charitable gambling tax cuts for veterans service organizations.",
      "directionalCandidate": true
    }
  },
  {
    "lrlId": "15698",
    "seat": "senate:53",
    "memberName": "Paul Cumings",
    "sourceUrl": "https://weststpaulreader.com/2026/09/18/2026-election-minnesota-senate-district-53/",
    "publisher": "West St. Paul Reader",
    "sourceKind": "published_candidate_questionnaire",
    "sourceRunId": "45941461152:1",
    "observedAt": "2026-11-27T04:44:46.529Z",
    "sourceBodySha256": "c76824e44fd34ca4a3d4f66836c57aad7ec401154c19318497b8cfa666c8c27c",
    "sourceBodyBytes": 162631,
    "sourceReceiptSha256": "ddc5927a36521d871e2fbae503c7bad1f41643629d234261cd8cf5cfaaafb588",
    "priorReviewSha256": "79ec03ca00db1078130a6287856501b089cf6c00b89fa7129b9aa3a4da085dbe",
    "priorReviewSha256s": [
      "79ec03ca00db1078130a6287856501b089cf6c00b89fa7129b9aa3a4da085dbe"
    ],
    "priorValidationSha256": "65347f5d291606a31cb57485c4720d906f682a2124b129ab51f8245b203265a7",
    "sourceClaimedDate": "2026-09-18",
    "claimedPublicationAt": "2026-09-18T13:28:05.000Z",
    "statement": {
      "topic": "gambling_sports_consumer_health_protections",
      "direction": "conditional_requires_protections",
      "paraphrase": "Expresses reservations about sports betting, citing risky gambling and deceptive marketing, and requires consumer and health protections in any approach. No unconditional support or opposition, mobile or retail stance, or specific regulatory design inferred.",
      "exactQuote": "Any approach moving forward must contain consumer and health protections.",
      "sourceLocator": "Question 4, Do you support legalizing sports betting? Paul Cumings response (not Todd Podgorski).",
      "directionalCandidate": false
    }
  }
];
export const GAMBLING_POLICY_LEDGER:Readonly<Record<string,{start:string;end:string;day:string;batch?:string;state:string;retained:number;failed:number}>>={
 '45941461152:1':{start:'bff299b14cfeb5487f9a91207fc841348def37af46fea03869dbeb76d76d2594',end:'f4d419ed0d51f9760b469df9865290b18e1eebfb27eb072bc888ec359c3c4794',day:'2026-11-26',state:'partial_failure',retained:23,failed:6},
 '46153502912:1':{start:'6618601df8dda4c89507fe9e05a17b5826e00f14ed0a5ce6870edad7d0044084',end:'7bd249b519d2638fa153f794775e905c7d658ea6be8bf69f845b43935abdbf1f',day:'2026-11-28',batch:'pilot-2',state:'completed',retained:29,failed:0},
};
export function gamblingPolicyStatement(p:GamblingPolicyPin){
 return {...p.statement,billId:null,voteChoice:null,representation:'reviewer_paraphrase_of_candidate_position',independentEvidenceProved:false};
}
export function gamblingPolicySelected(message:string){
 const markers=message.split(/\r?\n/).filter(x=>x.includes('VOTEPREDICT_2027_PRESEASON_POLICY_SUPPLEMENT'));
 return markers.length===1&&markers[0]===GAMBLING_POLICY_MARKER;
}

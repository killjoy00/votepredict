# 2027 opening roster audit (read only)

The opening-term roster is a seat-accounting problem, not a minimum headcount.
Minnesota has 134 House districts (1A–67B) and 67 Senate districts. The official
term begins January 4, 2027; regular session convenes January 12. The existing
nominal biennium partition remains 2027-01-01 through 2028-12-31.

Run the bounded public LRL audit only when source requests are appropriate:

```sh
node --import tsx scripts/audit-2027-opening-roster.ts
```

This fetches the 95th Legislature's directory and one detail page per listed
person. It uses no database, credentials, Vercel, paid APIs, or model execution.
The report covers each expected district, duplicate and conflicting term blocks,
missing or invalid term dates, out-of-term records, cross-seat identities and
source-reported oath dates. No missing seat is called vacant without independent
authoritative evidence. A future oath date is a reported date, not an oath event.

Even 201 single-candidate seats do not certify the active roster. Reconcile the
results against certified election outcomes (including final recounts), the
official chamber rosters and actual oath records. Account for genuine vacancies
explicitly using authoritative source evidence. Do not make up a legislator to
fill a seat or change historical models. The initial LRL import now enforces district-level integrity in the roster transaction. Independent certified election, vacancy and oath reconciliation remain tracked in #287.

Official source references:
- https://www.sos.mn.gov/election-administration-campaigns/data-maps/2026-election-by-the-numbers/
- https://www.sos.mn.gov/elections-voting/election-results/2026/2026-general-election-results/2026-state-recounts/
- https://www.leg.mn.gov/leg/faq/faq?id=175
- https://www.house.mn.gov/hinfo/news.asp
- https://www.house.mn.gov/ (House members-elect roster)
- https://www.lrl.mn.gov/legdb/results?body=Both&gender=&q=&search=session&sess=95

The November 26, 2026 source review found published 95th Legislature LRL
individual records and a House members-elect roster. It did not establish
complete directory coverage, final recount outcomes for every district, or the
2027 House voting-system native session key. Do not infer that numeric key from
prior years. The source review did not run this audit against the live directory.

November 26 recheck: the Secretary of State's downloadable district results are distinct from final recount certification. The statewide Senate District 4 recount report (recountId=62) remains explicitly unofficial despite full precinct reporting. The House 32A recount report (recountId=61) likewise carries an unofficial warning; verify the actual canvass certificate. Senate District 33 is reported certified November 19. Do not treat provisional winners or a future oath date as settled opening-day evidence.

## First House votes

The explicit `--session=2027-2028` House history importer resolves the numeric native key from the official regular-session index only, verifies the summary heading and vote page bill/date scope, and rejects `--skip-existing` for the live biennium because previously observed bill pages can receive new votes. The 2027 Senate identity namespace remains unchanged. Start with a bounded source-only dry run after publication; do not activate production collection through this document.

## November 26 live checkpoint

The secret-free public-source checkpoint in [run 45885033629](https://github.com/killjoy00/votepredict/actions/runs/45885033629) successfully observed 201 LRL directory references, valid SOS district exports for all 134 House and 67 Senate districts (387 and 201 candidate rows respectively), and empty official Revisor search results for both chambers. The House index did not publish a 2027 numeric key and the Senate index request failed. These are point-in-time observations, not proof of future source completeness or roster certification.

Run the separate opening-roster detail reconciliation only when the public directory is populated. It is capped at 201 detail pages, paced sequentially, and stops after five detail errors. It reports each identity mismatch and source-reported term/oath issue, records the SHA-256 of decoded HTML (not original wire bytes), and never certifies or activates the roster. Its isolated GitHub workflow is manual-only on main; the initial dedicated PR performs one observation. No recurring source requests are scheduled.

## November 26 full roster checkpoint

[Run 45885687489](https://github.com/killjoy00/votepredict/actions/runs/45885687489) retrieved all 201 detail pages with zero errors: 134 House, 67 Senate, zero missing or conflicting seats, zero invalid districts, unresolved/outside terms or multi-seat identities. All 201 reported oath dates were future dates. Of the 201 seats, 155 were exact normalized name/party matches, 43 were name-string differences with identical district and party, and three were separately held for recount certification (House 32A, Senate 4 and 33). There were **no party disagreements**. The [frozen parsed checkpoint](source-proof/2027-opening-roster-20261126.json) preserves each source result and detail digest. The audit now resolves the 43 exact observed name pairings as matched name variants for 2027 roster planning; it neither claims independent legal identity certification nor alters historical voting aliases, models, or the activation gate. No broad fuzzy matching. A new difference, changed party, or changed LRL ID is unresolved. The previously observed pairings cannot be used before their observation date. Final canvass/recount evidence, official chamber rosters and actual oath/vacancy records remain required before activation.

## Owner-approved preseason roster (November 26)

The [complete projected roster](source-proof/2027-preseason-roster-20261126.json) accounts for all 201 seats: **155 exact matches + 43 resolved name variants + 3 accepted recount leaders**. Nolan West (House 32A, R, LRL 15476), Austin Peterson (Senate 4, R, LRL 15703), and Karin Housley (Senate 33, R, LRL 15382) all match their district, party and LRL identity. The owner authorized using current leaders for preseason preparation. [KSTP's November 24 report](https://kstp.com/kstp-news/top-news/recount-recap-austin-peterson-wins-senate-district-4-nolan-west-wins-house-district-32a/) reports West and Peterson retained their leads; the indexed headline/summary was accessible but the article body returned HTTP 402. [SOS confirms Housley's November 19 recount certification](https://sos.mn.gov/about-the-office/news-room/state-canvassing-board-certifies-results-of-the-2026-general-election/); final certification of West and Peterson remains unverified (Peterson scheduled December 8). Any changed leader, party, or LRL identity reopens the seat. All 201 oath dates are future-reported. The plan is complete for preseason preparation but does not confer production activation. CI replays the frozen parsed source checkpoint and checks exact equality with the committed plan. No new collection, historical/model changes or live database writes.


## December 6 opening-roster evidence reconciliation (#287)

**As of 2026-12-06, Central time; evidence only, no activation.** See the [201-row differences report](source-proof/2027-opening-roster-differences-20261206.csv). Each row binds the frozen seat, LRL ID, projected and election names, retained party, newly observed source name, source party where displayed, match classification, certification disposition and oath status. The immutable November 26 checkpoint and owner-approved roster remain unchanged.

### Inputs and reproducibility

- Frozen parsed [November 26 source proof](source-proof/2027-opening-roster-20261126.json) and [projected roster](source-proof/2027-preseason-roster-20261126.json), Git blobs `e6281de59e5db542494b7b879b9c72bc55c604c4` and `3c67e79cc02d05d3fd3cbf0e2b635dfe7e544882`. All 201 detail-page digests and both SOS export receipts are preserved there. Reuse the December 2 archive readback in [#287](https://github.com/killjoy00/votepredict/issues/287#issuecomment-7346510372): [run 46883548733](https://github.com/killjoy00/votepredict/actions/runs/46883548733) retained 36,156 House and 17,160 Senate original bytes, with 387/201 candidate rows and 201 district-review rows (198 reported, 3 held); independent readback found the prior checkpoint unchanged. This pass did not rerun that protected workflow or independently re-read its database.
- **H** — [House members-elect PDF](https://www.house.mn.gov/hinfo/leginfo/memelectroster.pdf), linked from the [current House homepage](https://www.house.mn.gov/). Page 1 visibly titled 2027–2028 members-elect, list as of November 4, 2026. Observed December 6; all 134 names, districts and printed parties transcribed from the page, not inferred from the projected list. The link's PDF metadata title is stale; visible page heading controls. It is not a sworn roster.
- **S** — [SOS all Senate races](https://electionresults.sos.mn.gov/Results/Index?ersElectionId=201&scenario=StateSenate), observed December 6; page reports 100% precinct reporting and last update November 24 12:48 p.m. All 67 unique named vote leaders transcribed by district. Portal labels results unofficial and does not display party in this aggregate table; Senate party and stable ID therefore come from the retained original district exports and LRL checkpoint, not an invented current-party observation.
- Certification: [November 19 SOS announcement](https://sos.mn.gov/about-the-office/news-room/state-canvassing-board-certifies-results-of-the-2026-general-election/), [state canvass report index](https://www.sos.mn.gov/elections-voting/election-results/2026/2026-general-election-results/2026-state-canvassing-board-general/), [official certificate metadata, document 20263751](https://officialdocuments.sos.mn.gov/Document/Details/160996), [November 30 SOS recount update](https://www.sos.mn.gov/about-the-office/news-room/first-results-from-recount-in-congressional-district-1-now-available/), [state recount index](https://www.sos.mn.gov/elections-voting/election-results/2026/2026-general-election-results/2026-state-recounts/). State certificate metadata was public; signed report bytes are not offered for direct download on the detail page. Do not describe a new raw certificate as retained.
- A fresh full LRL directory and SOS downloadable district export were not accessible in this browser; the Senate homepage redirected to a JavaScript-only page, and no separate 2027 Senate members-elect list was verified. No new full LRL detail-page digest or Senate chamber roster is claimed. [Peterson LRL 15703](https://www.lrl.mn.gov/legdb/fulldetail?ID=15703) still lists Senate 04, R, and future January 12 oath. This is a fresh targeted source lookup, not a sworn record.

### Results and match rules

201 unique seats (134 House, 67 Senate), 201 unique frozen LRL IDs, 201 matched observed names by seat, no observed candidate identity or House-party changes. The 67 Senate leaders match the frozen election names; Senate party is carried forward from retained data. Compare each frozen row against its exact prior parsed leader/ID/party; normalize accents, punctuation and spacing only, then compare the new source name with either frozen LRL or frozen election name. Explicit seat-scoped House display-name variants, where neither normalized frozen string matches, are: house:2A → Bidal Duran; house:8A → Pete Johnson; house:12A → Paul Anderson; house:15A → Brad Hennen; house:19B → Thomas Sexton; house:21B → Marj Fogelman; house:22B → Terry Stier; house:26B → Greg Davids; house:28A → Jimmy Gordon; house:44B → Leon Lillie; house:48B → Lucy Rehm. They are presentation variants, not new LRL IDs, not a general nickname matcher. The CSV retains the original strings so reviewers can independently recheck them. No new alias is added to runtime matching. The previous 43 frozen election/LRL name variants remain documented separately; the House display comparison is not a replacement for that record.

Election-winner disposition: 198 state-certified November 19 outside the three recount seats, plus 2 county-certified recount winners, plus 1 pending final recount (200/201 certified winners on this evidence; 201/201 projected). The certified-winner classification combines the state canvass declaration with retained district identities; it is not a fresh independent 201-row signed-certificate comparison. All 201 remain not-yet-verified for sworn opening membership. No vacancy or party-switch is inferred from inaccessible sources.

### Recount exceptions and tallies

| Seat / frozen LRL | Winner disposition | Pre-recount candidate totals | SOS unofficial recount totals | Required outstanding receipt |
|---|---|---|---|---|
| House 32A / 15476 | Nolan West (R); Anoka County canvass certified Nov 24 per Nov 30 SOS | West 11,833; Amanda Matchett 11,811 | West 11,840; Matchett 11,827; +13; 15/15 precincts; portal updated Nov 24 12:39 p.m. | Signed county canvass / explicitly certified final tally; winner confirmed |
| Senate 33 / 15382 | Karin Housley (R); Washington County canvass certified Nov 19 per SOS | Housley 23,977; Nat Smith 23,935 | Housley 23,978; Smith 23,936; +42; 27/27 precincts; portal updated Nov 18 2:44 p.m. | Signed county canvass / explicitly certified final tally; winner confirmed |
| Senate 4 / 15703 | Austin Peterson (R) remains projected; Rob Kupec (DFL) challenger; final certification pending | Peterson 18,107; Kupec 18,103 | Peterson 18,143; Kupec 18,138; +5; 68/68 precincts; portal updated Nov 25 10:03 a.m. | Dec 8 2 p.m. Central state canvass decision, challenged-ballot adjudication, actual certificate and final certified tallies |

Tally sources: [32A recount 61](https://electionresults.sos.mn.gov/Results/Recount/Index?ersElectionId=201&recountId=61&scenario=RecountStatewide), [33 recount 59](https://electionresults.sos.mn.gov/Results/Recount/Index?ersElectionId=201&recountId=59&scenario=RecountStatewide), [4 recount 62](https://electionresults.sos.mn.gov/Results/Recount/Index?ersElectionId=201&recountId=62&scenario=RecountStatewide). All three tally pages still carry unofficial warnings. Do not label these numbers certified merely because the county winner is certified. SOS November 30 reports 31 challenged ballots for SD4; portal separately shows 11 challenged by Kupec, 20 by Peterson, and 2 by both (do not sum these into a unique total). Keep the SOS count as reported and reconcile challenge counts from final adjudication. County certificate searches did not yield directly inspectable signed instruments. No identity changes established today.

### Checkpoints and join invalidation

1. **December 8 after 2 p.m. Central:** retrieve the state board's actual SD4 decision, certificate/document identifier, source date, certified candidate totals, challenged-ballot disposition, and original digest if direct public bytes are available. Record whether the winner differs from Peterson 15703; if absent, keep pending and record exact source and observation date. Recheck county signed tallies via self-service official records as available; do not substitute unofficial portal figures.
2. **January 4, 2027:** term turnover under the [official legislative term FAQ](https://www.leg.mn.gov/leg/faq/faq?id=175). Re-run bounded public `scripts/audit-2027-opening-roster.ts` and `scripts/audit-2027-election-roster.ts` when the directory is available; compare all 201 seats with updated election certificates and official House and Senate roster, check substitutions, vacancies, contests, resignations, LRL identity and party with effective date. A term start is not proof of oath.
3. **January 12, 2027 and following publication:** verify first-day House and Senate journals (House homepage Journal of the House; [Senate official site](https://www.senate.mn/), Senate Journal), roll of members-elect, actual oath/qualification entries and authoritative vacancy or delayed oath records. Recheck the chamber roster and LRL record for each seat; unresolved or delayed entries remain open. Never treat future-reported oath dates as actual events. Verify the House native session key from official index, not inference. Production activation, protected collection and forecasting remain the existing owner's responsibility.

If SD4 changes to Kupec (or any other seat changes identity), quarantine only affected prospective joins, preserve both people's historical records and immutable original receipts, and issue a named diff (old/new LRL ID, chamber, district, party, effective date; verify replacement's actual ID from LRL). Specifically recheck:
- **Finance #1693 / #1696**: exact frozen `lrlId + seat + name/electionName + cohort` crosswalk in [current CFB finance intake](../evaluation/2027-current-cfb-finance.md) and [matcher](../../src/evidence/2027-current-cfb-finance.ts); candidate committee registration number, exact official candidate name/seat, report reference and max amendment, original PDF digest/printed header, V2 summary and transaction-to-filer attribution. A different winner needs their own filing verification even if all 201 projected filers were previously complete. Never transfer Peterson's registration/report or gambling relationships to Kupec.
- **Policy #1696 / incoming policy review:** `lrlId + seat + memberName + cohort`, pinned roster hash, review and supplement receipt, source URL/digest, exact question/statement and proposal version; [exact policy validator](../../src/operations/2027-preseason-exact-policy-review.ts). Recompute incoming/returning scope and affected issue matrix row. Person-specific observations stay with the person, district context can be rejoined by unchanged district and effective boundary.
- **Government votes #1697 / canonical legislative voting:** [incoming service inventory](2027-incoming-government-vote-inventory.md), [government PDF identity validator](../../src/operations/2027-preseason-government-pdfs.ts): `lrlId + seat + name + electionName + cohort`, roster digest, exact source/receipt and source named choice. Check `legislators(jurisdiction_id, external_key)`, `memberships(session_id, chamber_id, legislator_id, district, party, starts_on, ends_on)`, `membership_source_aliases`, and `member_votes.membership_id` against `vote_events(session_id, chamber_id, occurred_on)` in [database schema](../../src/lib/db/schema.ts); verify historical aliases and actual service windows, not a district-only reassignment. Check evidence_items.membership_id, any profile/derived joins and prospective membership eligibility for the replacement; immutable past forecast revisions and predictions remain unchanged.

This docs-only observation does not change the existing code's frozen accepted recount categories or archive review flags. The new CSV is a reproducible comparison input/result, not canonical roster or a newly captured original source. No DB, protected workflow, model, production roster, or live forecast mutation.

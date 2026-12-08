# VotePredict master plan

December 7, 2026 · [December 2 baseline revision reviewed](https://github.com/killjoy00/votepredict/commit/7878e1092c12577f041d14f4b2c63e3bb34ff894)

The next product milestone is one official Minnesota bill the owner can follow from a saved pre-vote forecast, through a matching roll call, to a score in Operations. Campaign-finance and incoming policy collection are closed. The independent audit is BLOCKED pending the four-member historical voting recovery, gambling evidence integration, and signed-in production verification. The audit must pass before the live 2027 forecasting handoff. [#1693 finance prerequisite][finance] · [#1698 readiness audit][audit]

## What the review found

| Area | Latest dated checkpoint |
| --- | --- |
| Projected roster | 201 seats, 134 House and 67 Senate. The evidence work covers 51 incoming and 150 returning legislators. The roster is approved for preseason research. Activation depends on official terms, oaths and vacancies. [Roster and recount record](evaluation/2027-opening-roster-audit.md) |
| Campaign finance | **201/201** projected members have distinct retained pre-general PDF/report-review/V2 pairs; independently verified identity, source hash/size, lineage, arithmetic and timing. 51 incoming, 150 returning; zero unresolved. The December 2 historical baseline was 123/201. [Finance closeout][finance] · [Independent audit report](evaluation/2027-independent-evidence-audit-20261206.md) |
| Private dashboard | Five display PRs #1733/#1737–#1740 merged; independently verified main `a2cc666c` CI 47880078621 SUCCESS. Dec 7 Vercel alias remains READY on older `870849cf`; code-only undecided-counter correction verified but not deployed. Single coordinated release through #1685 under standing manual-only #732 after intended evidence integration and cost/canary/staged binding gates. Authenticated desktop/mobile owner/nonowner and source links remain unverified. [Release tracker][dashboard] · [Deployment](https://vercel.com/killjoy00s-projects/votepredict/476MxpdyEfHSdeXrDe8NNbKKcwHQ) |
| Forecasts and capture | The December 2 database readback recorded seven forecast objects, 849 revisions and zero official resolutions. Six objects are hypothetical. The official-bill forecast lacks a qualifying later passage vote. One enabled schedule row was observed. Live scheduling remains unverified. The P8 lifecycle ledger has zero captures and the bounded bill collector is manual. [Recorded baseline](https://github.com/killjoy00/votepredict/blob/a8db8fa622a22ea9beac68cedf4be9bedb1b413d/docs/MASTER_PLAN.md#what-the-review-found) · [Collector](../.github/workflows/2027-daily-collection.yml) · [P8 ledger](evaluation/lifecycle-p8-durable-daily-capture.md) |

## What gets time

Finance-first collection reservation has been released. Source review may proceed in parallel under scoped limits; protected operations are exclusively serialized by the designated operator. Credit admission only after actual production readback. The independent auditor does not acquire, admit, implement or deploy evidence.

| Assignment | Current evidence | Next action and completion test |
| --- | --- | --- |
| Finance · matched, registration and incoming-header lanes | **Complete, 201/201**, 177 direct exact-run V2s and 24 legacy V1-linked V2s; all 201 pass scoped independent integrity and arithmetic checks. | No new collection. Reopen only for a changed official roster identity or a concrete source defect. Raw layout re-extraction not repeated in audit. [Finance closeout][finance] |
| Original-source policy for 51 incoming members | **Complete coverage, 51/51**, 81 hash-bound reviews; 384 total observations, 380 qualifying, including three explicitly undecided and eight exploratory. | Preserve conditional/unknown distinctions. Do not claim 380 unambiguous directional positions. Reverify changed roster identities, no new broad collection. [#1701][policy] |
| Returning legislative voting histories | **150/150** (including 2025–26); 222,940 distinct member/event pairs, 4,090 events and 941 source IDs. | Existing historical source limitations remain documented; distinct source ordinals are not duplicates. No broad historical repair; route only concrete defects. |
| Prior state legislative votes | #1697 narrowed to Dorholt, Cantrell, Munson and Olson. 533/533 original MN keys reconciled; fresh 44/179 detail originals and 181/533 named choices retained; 355 strong staged baseline keys and 178 still below strong acceptance, including SF4062 conflict. Broader 2,031/3,042 strong staged, not admitted. Olson 1,504 floor + 252 committee decisions reconstructed; nine retained originals, 155 further named-decision sources pending. | #1734/#1735 verify sources and exact exceptions; #1730 owns original retention/admission; #1685 verifies four profiles. No new local-government research. Preserve existing local evidence and 51-member inventory. [#1697][service] |
| Gambling evidence by proposal | Full 201×13 draft (2,613 cells), production uncertified. Separate standalone 201×10 overlay: 147 members/559 direct member-topic cells, 37 questions/451 choices; sports 201×7 overlay; overlapping, not additive. Three admitted policy supplements verified. #1703 conflicted and not integrated. | #1703/#1731 consolidate proposal/version/context and existing source references. #1730 retains/admit exact originals; #1736 handles scoped finance verification. All 201 current filing triples valid but itemized scans outstanding; 269 historical lead keys (90 located, 179 missing); 59 original PDFs/69 pages/94 cached line references independently valid, not visual transaction certification. District joins and consolidated app readback outstanding. No contextual or procedural stance inference. [#1696][gambling] |
| Independent audit | **BLOCKED**. [Dec 7 refreshed 201-member matrix](evaluation/source-proof/2027-independent-evidence-coverage-20261207.json) · [integrity report, gambling readback, exceptions and inventory](evaluation/2027-independent-evidence-audit-20261206.md). All checked production member fields unchanged from Dec 6; zero member-level finance/policy/returning vote defects. Earlier 43 MN missing-pin findings now reference-reconciled; undecided counter corrected in merged code. | #1698/#1705 independently reverify new receipts, integrated matrices and actual authenticated app; maintain pinned readbacks, route concrete defects, refresh complete issue/PR inventory. No live handoff before applicable gates PASS. [#1698][audit] |

Finance collection gate is satisfied for the pinned projected roster; certification and activation remain separate. If Senate District 4 changes, rejoin the affected identity and all dependent finance/policy/vote/gambling evidence. Preserve the distinct disposable rehearsal and live Quick gates. #310/P8 remains parked pending explicit owner authorization.

## Current ownership and stop rules

| Responsible workstream | Exclusive scope and handoff |
| --- | --- |
| #1734, #1735 | Four former state legislators' source verification and documented exceptions; hand exact keys and pins to archive operator. |
| #1730, #1736 | Exclusive protected archive operations, original retention, eligible admission and scoped gambling-finance verification. Serialize protected operations; no duplicate collection. |
| #1703, #1731, #1685 | Gambling consolidation, application integration and verification, coordinated single release under #732. #732 is standing manual-only policy, not a separate unassigned delivery agent. |
| #1732, #287 | Official roster reconciliation and Opening Day readiness; separate certified/sworn/activated gates. |
| #1705, #1698 | Independent evidence audit, coverage matrix, exception register, master plan and final readiness. No acquisition, admission, implementation or release. |

The Dec 7 complete open inventory (11 issues, 15 PRs) is recorded in the [audit report](evaluation/2027-independent-evidence-audit-20261206.md#complete-open-repository-inventory-dec-7-chicago). All active items have identified owners. Keep #1731 until accepted into #1703; do not close another lane prematurely. Keep #310, #864, #1493, #1498, #1561 and unrelated dependency PRs #1588/#1593–#1598 parked unless explicitly authorized or a concrete release-blocking defect requires attention. Repeat the inventory before final sign-off.

## Release order

| When | Deliverable and acceptance |
| --- | --- |
| December, coordinated | #1685 owns one exact-green-main manual release under #732, after intended evidence integrations, cost/headroom check, staged health/default-primary binding proof and authorized promotion. Verify actual signed-in desktop/mobile owner and nonowner boundary; representative profiles, source originals, comparison (SF757 two versions), gambling workspace, search/filter/pagination and unknown/procedural labels. Record deployed SHA and acceptance. The independent audit must verify real production availability, not just CI or READY status. [Dashboard tracker][dashboard] · [Deployment policy][deploy] |
| Disposable rehearsal, under #287; no live forecast | Reuse the disposable PostgreSQL opening-day fixture. It already runs Quick, preserves revisions through a bill-text change, resolves a later synthetic roll call and tests sealed scoring. Finish the owner-facing Operations rehearsal, including missing and ambiguous results and a repeat run that resolves only once. Record the bill version, cutoff, immutable revision, matched outcome and displayed result. [Integration test](../tests/2027-opening-day-preseason.integration.test.ts) · [Forecast tracker][quick] |
| Official election and session dates | Follow published recount and canvass records as they arrive. #1732 reports 200/201 certified winners, Senate 4 pending December 8; do not infer oath or activation. Reconcile membership at the January 4, 2027 term turnover. At the January 12 convening, verify House and Senate bill inputs and record their freshness and gaps. These calendar checks proceed even while evidence is open. Start bounded collection only after its source, permission and operating requirements pass. [Roster record](evaluation/2027-opening-roster-audit.md) · [Collection requirements](evaluation/2027-daily-collection.md) · [Session calendar rule](https://www.leg.mn.gov/leg/faq/faq?id=88) |
| First live forecast after the audit handoff | Freeze the party-only comparator before outcomes accrue. Save the first eligible Quick forecast and evidence shadow before the vote, then link the later matching official passage result and show its score in private Operations. Preserve both the source availability cutoff and the revision. Compare identical member–roll-call pairs, report denominators, Brier score, log loss and chamber-passage accuracy, and show House, Senate and within-party differences. Primary scoring requires **40 resolved forecasts, 2,000 member outcomes and 50 members receiving directional candidate evidence**. [Frozen Quick protocol][quick] |
| Parked: full introduced-bill evaluation (#310/P8) | Do not resume until explicitly authorized. Preserve frozen protocol, earliest metric reveal July 1, 2028 UTC, and coverage thresholds (95% introduction predictions, 90% lifecycle capture, 95% process sources on scored lifecycle rows). [Lifecycle tracker][lifecycle] · [Frozen thresholds](../data/evaluation/lifecycle-p8-prospective-plan-v1.json) |

Keep introduction-stage passage and Quick's current selected-chamber passage and member choices distinct in the UI and scorecards. Keep the serving models frozen. A probability change requires dated eligible evidence and a successful evaluation under the [evaluation standard](EVALUATION_STANDARD.md).

## Repository cleanup

The first cleanup pass archived 25 completed one-time workflows with their run receipts. The reviewed tree has 371 registered workflow definitions, down from 396. Before retiring another group, check active callers, tests and reproduction paths. Inventory open PR heads, release and rollback refs, frozen model pins and unique commits before pruning merged branches. [Workflow archive](../research/archived-workflows/README.md)

Do not resume parked work or unrelated dependency upgrades. #732 remains the standing manual-only release policy; no new schedules or automation re-enable in this audit. Keep broader Senate remediation, broader finance and policy collection beyond the assigned scoped gambling verification, new gambling features, new jurisdictions, Deep billing recovery and retrospective model sweeps parked. Only a concrete release-blocking defect or explicit owner authorization can reopen them. [Vercel operating policy][deploy] · [Historical source holds](https://github.com/killjoy00/votepredict/issues/864) · [Vote-to-text attribution](https://github.com/killjoy00/votepredict/issues/1498)

Update this plan when a dated readback, release, capture, resolution or audit decision changes the next action. Keep per-member records and run details in their owning trackers.

[finance]: https://github.com/killjoy00/votepredict/issues/1693
[finance-readback]: https://github.com/killjoy00/votepredict/issues/1693#issuecomment-7350545118
[finance-handoff]: https://github.com/killjoy00/votepredict/issues/1693#issuecomment-7350953054
[policy]: https://github.com/killjoy00/votepredict/issues/1701
[service]: https://github.com/killjoy00/votepredict/issues/1697
[gambling]: https://github.com/killjoy00/votepredict/issues/1696
[audit]: https://github.com/killjoy00/votepredict/issues/1698
[dashboard]: https://github.com/killjoy00/votepredict/issues/1685
[deploy]: https://github.com/killjoy00/votepredict/issues/732
[quick]: https://github.com/killjoy00/votepredict/issues/287
[lifecycle]: https://github.com/killjoy00/votepredict/issues/310

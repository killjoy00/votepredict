# VotePredict master plan

December 6, 2026 · [December 2 baseline revision reviewed](https://github.com/killjoy00/votepredict/commit/7878e1092c12577f041d14f4b2c63e3bb34ff894)

The next product milestone is one official Minnesota bill the owner can follow from a saved pre-vote forecast, through a matching roll call, to a score in Operations. Campaign-finance and incoming policy collection are closed. The independent audit is BLOCKED pending the four-member historical voting recovery, gambling evidence integration, and signed-in production verification. The audit must pass before the live 2027 forecasting handoff. [#1693 finance prerequisite][finance] · [#1698 readiness audit][audit]

## What the review found

| Area | Latest dated checkpoint |
| --- | --- |
| Projected roster | 201 seats, 134 House and 67 Senate. The evidence work covers 51 incoming and 150 returning legislators. The roster is approved for preseason research. Activation depends on official terms, oaths and vacancies. [Roster and recount record](evaluation/2027-opening-roster-audit.md) |
| Campaign finance | **201/201** projected members have distinct retained pre-general PDF/report-review/V2 pairs; independently verified identity, source hash/size, lineage, arithmetic and timing. 51 incoming, 150 returning; zero unresolved. The December 2 historical baseline was 123/201. [Finance closeout][finance] · [Independent audit report](evaluation/2027-independent-evidence-audit-20261206.md) |
| Private dashboard | #1685 independently read deployment `870849cf14924d7449745069e8cbc4a84ccaa678` on Dec 6. The deployed loader misses two education originals and lacks the historical-government section; #1733 merged at `1f5ec9fa`, exact-main CI green; deployed evidence still stale, and undecided observation counter correction routed to #1685. Signed-in desktop/mobile and original links remain unverified. [Release tracker][dashboard] · [Deployment](https://vercel.com/killjoy00s-projects/votepredict/476MxpdyEfHSdeXrDe8NNbKKcwHQ) |
| Forecasts and capture | The December 2 database readback recorded seven forecast objects, 849 revisions and zero official resolutions. Six objects are hypothetical. The official-bill forecast lacks a qualifying later passage vote. One enabled schedule row was observed. Live scheduling remains unverified. The P8 lifecycle ledger has zero captures and the bounded bill collector is manual. [Recorded baseline](https://github.com/killjoy00/votepredict/blob/a8db8fa622a22ea9beac68cedf4be9bedb1b413d/docs/MASTER_PLAN.md#what-the-review-found) · [Collector](../.github/workflows/2027-daily-collection.yml) · [P8 ledger](evaluation/lifecycle-p8-durable-daily-capture.md) |

## What gets time

Finance-first collection reservation has been released. Preserve one dashboard release PR and the archive operator's serialized protected operations. Source review can proceed in parallel under the scoped limits; credit admission only after actual production readback.

| Assignment | Current evidence | Next action and completion test |
| --- | --- | --- |
| Finance · matched, registration and incoming-header lanes | **Complete, 201/201**, 177 direct exact-run V2s and 24 legacy V1-linked V2s; all 201 pass scoped independent integrity and arithmetic checks. | No new collection. Reopen only for a changed official roster identity or a concrete source defect. Raw layout re-extraction not repeated in audit. [Finance closeout][finance] |
| Original-source policy for 51 incoming members | **Complete coverage, 51/51**, 81 hash-bound reviews; 384 total observations, 380 qualifying, including three explicitly undecided and eight exploratory. | Preserve conditional/unknown distinctions. Do not claim 380 unambiguous directional positions. Reverify changed roster identities, no new broad collection. [#1701][policy] |
| Returning legislative voting histories | **150/150** (including 2025–26); 222,940 distinct member/event pairs, 4,090 events and 941 source IDs. | Existing historical source limitations remain documented; distinct source ordinals are not duplicates. No broad historical repair; route only concrete defects. |
| Prior state legislative votes | #1697 owner-narrowed to Dorholt, Cantrell, Munson and Olson. 181/533 existing Minnesota choices retained (20/20, 54/54, 107/459); all 533 reconciled with 352 public-only replay. All 3,042 known Minnesota routes located, but semantic/source holds remain. Olson: 1,504 floor choices, 252 committee decisions reconstructed; 9 journals retained, 155 additional originals needed, no broader admission yet. | Recover/admit exact state legislative sources or document genuine source exceptions; verify all four authorized profiles. No additional local-government research; preserve 51-member inventory and existing local evidence. [#1697][service] |
| Gambling evidence by proposal | 201-member, 13-topic draft matrix; 2,613 cells, all present positions unknown and production uncertified. Three separately retained policy supplements verified in production. Standalone handoff independently reconciles 201 members and 2,010 overlay cells (18 questions, 268 choices); not additive coverage or admission. | Reconcile source/transaction/district-context handoffs, exact questions and originals; integrate and independently read back matrix. Context and procedural votes do not establish positions. [#1696][gambling] · [#1703](https://github.com/killjoy00/votepredict/pull/1703) |
| Independent audit | **BLOCKED**. [201-member pinned matrix](evaluation/source-proof/2027-independent-evidence-coverage-20261206.json) · [integrity report, gambling readback and exceptions](evaluation/2027-independent-evidence-audit-20261206.md). | Independent offline handoff checks added; 43 Minnesota candidate-detail bindings and app undecided counter routed to owning lanes. Final refresh after #1697/#1696 and signed-in #1685. Resolve material defects, preserve exact scope and source limitations, record PASS/BLOCKED. No live handoff before PASS. [#1698][audit] |

Finance collection gate is satisfied for the pinned projected roster; certification and activation remain separate. If Senate District 4 changes, rejoin the affected identity and all dependent finance/policy/vote/gambling evidence. Preserve the separate disposable rehearsal, live Quick scoring, and P8 gates.

## Release order

| When | Deliverable and acceptance |
| --- | --- |
| December, in parallel | Verify the signed-in flow on desktop and mobile. From the command center, open an official bill, compare two stored versions, follow a legislator and inspect an original. HF778 (2021–22) has distinct versions suitable for this check. Verify preseason labels and the distinction between context, attributed votes and probabilities. Record the deployed revision and route results. Batch essential fixes into one manual release under #732 if needed. [Dashboard tracker][dashboard] · [Comparison cases](bill-version-comparison.md) · [Deployment policy][deploy] |
| After finance closeout | Reuse the disposable PostgreSQL opening-day fixture. It already runs Quick, preserves revisions through a bill-text change, resolves a later synthetic roll call and tests sealed scoring. Finish the owner-facing Operations rehearsal, including missing and ambiguous results and a repeat run that resolves only once. Record the bill version, cutoff, immutable revision, matched outcome and displayed result. [Integration test](../tests/2027-opening-day-preseason.integration.test.ts) · [Forecast tracker][quick] |
| Official election and session dates | Follow published recount and canvass records as they arrive. #1732 reports 200/201 certified winners, Senate 4 pending December 8; do not infer oath or activation. Reconcile membership at the January 4, 2027 term turnover. At the January 12 convening, verify House and Senate bill inputs and record their freshness and gaps. These calendar checks proceed even while evidence is open. Start bounded collection only after its source, permission and operating requirements pass. [Roster record](evaluation/2027-opening-roster-audit.md) · [Collection requirements](evaluation/2027-daily-collection.md) · [Session calendar rule](https://www.leg.mn.gov/leg/faq/faq?id=88) |
| First live forecast after the audit handoff | Freeze the party-only comparator before outcomes accrue. Save the first eligible Quick forecast and evidence shadow before the vote, then link the later matching official passage result and show its score in private Operations. Preserve both the source availability cutoff and the revision. Compare identical member–roll-call pairs, report denominators, Brier score, log loss and chamber-passage accuracy, and show House, Senate and within-party differences. Primary scoring requires **40 resolved forecasts, 2,000 member outcomes and 50 members receiving directional candidate evidence**. [Frozen Quick protocol][quick] |
| Full introduced-bill evaluation (P8) | Track originating-chamber passage from introduction across the complete bill universe. Verify the official bill index, calendar and original bytes, restricted writer, independent archive and daily seals before live capture. Score member choices only where an actual roll call supplies them. The earliest metric reveal is July 1, 2028 UTC, with complete strict labels and the frozen coverage thresholds of 95% for introduction predictions, 90% for lifecycle capture and 95% for process sources on scored lifecycle rows. [Lifecycle tracker][lifecycle] · [Frozen thresholds](../data/evaluation/lifecycle-p8-prospective-plan-v1.json) |

Keep introduction-stage passage and Quick's current selected-chamber passage and member choices distinct in the UI and scorecards. Keep the serving models frozen. A probability change requires dated eligible evidence and a successful evaluation under the [evaluation standard](EVALUATION_STANDARD.md).

## Repository cleanup

The first cleanup pass archived 25 completed one-time workflows with their run receipts. The reviewed tree has 371 registered workflow definitions, down from 396. Before retiring another group, check active callers, tests and reproduction paths. Inventory open PR heads, release and rollback refs, frozen model pins and unique commits before pruning merged branches. [Workflow archive](../research/archived-workflows/README.md)

Review the two repository schedules (Senate GOP press and issue-finance capture) and the historical CFB handoff for actual output and cost. Confirm live Vercel cron state through #732. Keep broader Senate historical repairs, finance beyond the pre-general filings, broader policy collection, new gambling features, new jurisdictions, Deep billing recovery and retrospective model sweeps parked until an exact original or a named release or evaluation decision reopens them. Targeted dependency fixes can proceed for an identified affected package. [Vercel operating policy][deploy] · [Historical source holds](https://github.com/killjoy00/votepredict/issues/864) · [Vote-to-text attribution](https://github.com/killjoy00/votepredict/issues/1498)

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

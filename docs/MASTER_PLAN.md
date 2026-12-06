# VotePredict master plan

December 2, 2026 · [Repository revision reviewed](https://github.com/killjoy00/votepredict/commit/7878e1092c12577f041d14f4b2c63e3bb34ff894)

The next product milestone is one official Minnesota bill the owner can follow from a saved pre-vote forecast, through a matching roll call, to a score in Operations. Campaign-finance completion comes first. Three other evidence reviews are active alongside it. Their findings go to an independent roster-wide audit before the handoff to live 2027 forecasting. [#1693 finance prerequisite][finance] · [#1698 readiness audit][audit]

## What the review found

| Area | December 2 checkpoint |
| --- | --- |
| Projected roster | 201 seats, 134 House and 67 Senate. The evidence work covers 51 incoming and 150 returning legislators. The roster is approved for preseason research. Activation depends on official terms, oaths and vacancies. [Roster and recount record](evaluation/2027-opening-roster-audit.md) |
| Campaign finance | **123 of 201** members have a retained 2026 pre-general filing and a verified V2 summary linked to that exact original. The December 2 batch added 14, bringing coverage to **51/51 incoming** and **72/150 returning**. All **78 outstanding** cases are returning members. [Protected recovery](https://github.com/killjoy00/votepredict/actions/runs/46915259471) · [Independent readback][finance-readback] |
| Private dashboard | The last recorded production release, `870849cf`, includes the command center, bill comparison, legislator profiles and gambling workspace. The signed-out redirect passed. The signed-in desktop and mobile journeys are still open. The copy changes in #1689 are on `main` and postdate that release. [Release tracker][dashboard] · [Deployment](https://vercel.com/killjoy00s-projects/votepredict/476MxpdyEfHSdeXrDe8NNbKKcwHQ) |
| Forecasts and capture | The December 2 database readback recorded seven forecast objects, 849 revisions and zero official resolutions. Six objects are hypothetical. The official-bill forecast lacks a qualifying later passage vote. One enabled schedule row was observed. Live scheduling remains unverified. The P8 lifecycle ledger has zero captures and the bounded bill collector is manual. [Recorded baseline](https://github.com/killjoy00/votepredict/blob/a8db8fa622a22ea9beac68cedf4be9bedb1b413d/docs/MASTER_PLAN.md#what-the-review-found) · [Collector](../.github/workflows/2027-daily-collection.yml) · [P8 ledger](evaluation/lifecycle-p8-durable-daily-capture.md) |

## What gets time

Finance has first priority. Use public sources and the shared archive for the six assignments below. Source review can proceed in parallel. Keep one finance collector and one dashboard release PR at a time. Serialize protected operations and observe the separate finance and shared evidence acquisition limits. Count a record as admitted only after independent readback.

| Assignment | Current evidence | Next action and completion test |
| --- | --- | --- |
| Finance · matched returning members | 40 have an established registration and await collection. | Collect up to 12 returning filings per eligible Chicago day. Verify the indexed version, original PDF, receipt and exact-run V2 summary. December 3 is the next eligible day. [Finance handoff][finance-handoff] |
| Finance · returning registration review | The other 38 have reviewed registration and filing references in #1699. The manifest accounts for 38 distinct members outside the verified 123 and matched 40. | Retain the official identity evidence, recheck the Board reference and printed report header, and hand verified cases to the same collector. An exception requires retained Board evidence of non-applicability. Ambiguous and missing filings stay open. [Registration review](https://github.com/killjoy00/votepredict/pull/1699) |
| Finance · incoming report headers | **Complete.** Both held headers were resolved and their summaries verified in the December 2 batch. | Carry the two linked retry receipts into the final 201-member reconciliation. [Independent readback][finance-readback] |
| Original-source policy for 51 incoming members | **48/51** have verified coverage. Six observations from the retained Birkeland and Trautmann Cordova questionnaires are staged. Bertschinger has a publisher lead. | Admit the six reviewed observations, seek the Bertschinger original, and verify coverage in the profiles and archive. Record any source limitation by member. [#1701 policy review][policy] · [Readback](https://github.com/killjoy00/votepredict/issues/1701#issuecomment-7351118850) |
| Prior government service and named votes | All 51 incoming members received an initial Legislative Reference Library screen. Independent corroboration is partial. The 533 existing Minnesota House choices span 179 sources whose original bodies were missing at readback. | Corroborate offices and recover attributable decisions for Dorholt, Cantrell and Munson in Minnesota, Richard Olson in Michigan, and relevant local bodies. Record the exact motion, choice, date, source and gaps. [#1697 service inventory][service] · [Original-body readback](https://github.com/killjoy00/votepredict/issues/1697#issuecomment-7350208825) |
| Gambling evidence by proposal | The working matrix covers all 201 seats. **147/201** have a source-reviewed vote, sponsorship or statement lead. Production admission and proposal-level judgments are pending. | Verify the exact proposal, version, motion or quotation. Show supported, opposed, conditional, conflicting and unknown positions in the existing workspace and profiles. Keep finance and district interests as context. [#1696 proposal review][gambling] · [Research checkpoint](https://github.com/killjoy00/votepredict/issues/1696#issuecomment-7351971614) |

**Finance closes** when an independent roster-to-archive check accounts for all 201 as verified filing plus summary or documented exception, with zero unresolved cases. Reconcile any official roster change first. At the existing cap, 78 applicable filings would require at least seven more collection days. Forecast rehearsal, fitting, comparator development and prospective forecasts wait for finance closeout. [Finance tracker][finance] · [Remaining cases][finance-handoff]

**Independent audit.** After the six assignments report their results and source limits, an auditor independent of acquisition checks the retained originals, the production records and their display. Deliver a 201-member coverage matrix, a member-by-proposal gambling matrix, a provenance and integrity report, and a **PASS or BLOCKED** decision tied to the audited snapshot. Check all 150 returning members' voting histories, all 51 incoming inventories, attribution, duplicates, availability before the vote, and signed-in access. A PASS requires zero unresolved finance or identity cases and resolution of material defects. Document genuine source gaps and unknown positions. Return each defect to its owning tracker. A PASS closes broad preseason collection and hands the snapshot to #287 and #310. [Audit and deliverables][audit]

## Release order

| When | Deliverable and acceptance |
| --- | --- |
| December, in parallel | Verify the signed-in flow on desktop and mobile. From the command center, open an official bill, compare two stored versions, follow a legislator and inspect an original. HF778 (2021–22) has distinct versions suitable for this check. Verify preseason labels and the distinction between context, attributed votes and probabilities. Record the deployed revision and route results. Batch essential fixes into one manual release under #732 if needed. [Dashboard tracker][dashboard] · [Comparison cases](bill-version-comparison.md) · [Deployment policy][deploy] |
| After finance closeout | Reuse the disposable PostgreSQL opening-day fixture. It already runs Quick, preserves revisions through a bill-text change, resolves a later synthetic roll call and tests sealed scoring. Finish the owner-facing Operations rehearsal, including missing and ambiguous results and a repeat run that resolves only once. Record the bill version, cutoff, immutable revision, matched outcome and displayed result. [Integration test](../tests/2027-opening-day-preseason.integration.test.ts) · [Forecast tracker][quick] |
| Official election and session dates | Follow published recount and canvass records as they arrive. Reconcile membership at the January 4, 2027 term turnover. At the January 12 convening, verify House and Senate bill inputs and record their freshness and gaps. These calendar checks proceed even while evidence is open. Start bounded collection only after its source, permission and operating requirements pass. [Roster record](evaluation/2027-opening-roster-audit.md) · [Collection requirements](evaluation/2027-daily-collection.md) · [Session calendar rule](https://www.leg.mn.gov/leg/faq/faq?id=88) |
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


## December 6 independent audit checkpoint

**Interim decision: BLOCKED (#1698).** This checkpoint supersedes the December 2 collection counts above, which are retained as historical context. Independent primary Neon read-only repeatable-read queries with explicit rollback on December 6 returned exactly 201 pinned member rows: 201/201 finance original/review/V2 hash, PDF signature/length, seat/cohort, registration/reference and non-serving flag checks passed; 51/51 incoming members have at least one policy review with hash-matching original and receipt; 150/150 returning members have historical vote events linked by stable LRL identity. No exceptions under these initial checks. Detailed financial arithmetic, policy directional classification, semantic duplication, availability timing, and source-level vote integrity remain open audit checks. #1693 and #1701 are closed; their reported final counts are 201 pairs and 380 strictly directional observations respectively.

- #1697 owner-narrowed scope: recover state legislative histories only for Dorholt, Cantrell, Munson and Olson, with originals and authorized profile readback; preserve existing 51-member inventory and local evidence without new local research. Historical lane remains open.
- #1696 / #1703 remains open: 149 broader / 148 scoped source-reviewed member leads at the December 5 audit handoff, not final production positions. Itemized finance, district joins, original retention/admission and matrix readback remain outstanding.
- #1685 signed-in desktop/mobile production acceptance remains open; last recorded deployment 870849cf. No deployment or protected acquisition triggered by this audit.
- Official roster certification and activation remain separate: Senate 4 scheduled December 8, January 4 term turnover, January 12 convening; future-reported oaths are not actual oath evidence. Reconcile any changed identity before handoff.

Do not close #1698 or authorize live forecast handoff until the pinned per-member audit, gambling readback, material exceptions and signed-in access are verified. Keep exact-main/protected operations with the existing archive operator. This branch-only documentation update does not activate anything.

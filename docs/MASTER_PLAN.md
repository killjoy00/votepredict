# VotePredict master plan

December 2, 2026

VotePredict is a private workspace for following the Minnesota Legislature and testing how well we can forecast its votes. The next release should let the owner open a real bill, see which legislators matter and inspect their records, save a forecast before the vote, and see how it scored after an official result. That is the work to finish before expanding the product or starting another evidence campaign.

## What the review found

| Area | Verified on December 2 |
| --- | --- |
| Product | The command center, bill comparison, legislator profiles and gambling workspace are on `main`. The latest ready production deployment is `870849cf` (December 1). It includes the integrated dashboard work and predates the plain-language pass in #1689. The live dashboard redirects logged-out visitors to sign-in. Signed-in use still needs verification. [Release tracker](https://github.com/killjoy00/votepredict/issues/1685) · [Production deployment](https://vercel.com/killjoy00s-projects/votepredict/476MxpdyEfHSdeXrDe8NNbKKcwHQ) |
| Forecasts | A read-only primary Neon query found seven forecast objects and 849 revisions, with zero official resolutions. Six objects are hypothetical proposals. The one official-bill forecast had no matching later passage vote under the existing resolution rules. One schedule was marked enabled in Neon. That flag does not confirm that a live scheduler runs. |
| 2027 readiness | The projected roster covers 201 seats, including 51 incoming members. The archive has 109 finance-report review receipts and 109 exact-original V2 summary receipts. The P8 append-only ledger exists and contains zero captures. The bounded daily collector is manual and gated. P8 still needs the authoritative inputs and a wired operational writer. [Projected roster](LEGISLATOR_PRESEASON_PREVIEW.md) · [Collector](../.github/workflows/2027-daily-collection.yml) · [P8 requirements](evaluation/lifecycle-p8-durable-daily-capture.md) |
| Maintenance | The audited checkout had 4,680 tracked files, 396 Actions definitions and 1,681 remote branches. The December 2 district-retention push produced 32 workflow runs. Thirty skipped, CI and district retention succeeded. [Baseline commit](https://github.com/killjoy00/votepredict/commit/09baee954ec6a1f6982c235b4ccd91007a1d0167) |

## Release order

| When | Deliverable and acceptance | Tracker |
| --- | --- | --- |
| December, first | Verify the private owner flow on desktop and mobile, from command center to an official bill, then to bill comparison, a legislator's profile and a source original. Check the 2027 profile labeling and that context, attributed votes and model probabilities are visually distinct. Use the current release where possible. If a product fix needs to ship, batch it into one exact-green-main manual release under the existing deployment policy. Record the deployed SHA and route results. | [#1685](https://github.com/killjoy00/votepredict/issues/1685), under [#732](https://github.com/killjoy00/votepredict/issues/732) |
| December, before the holiday break | Rehearse one official-bill path end to end against disposable PostgreSQL with dated official fixtures. Record bill/version and roster, save the frozen Quick revision with cutoffs and member predictions, then bring in the later official roll call, resolve it once and show a scored result in Operations. Exercise the no-result, ambiguous-vote and repeat-run cases. Check P8's official inputs, permissions, seal and archive path separately, and record any remaining activation gaps. | [#287](https://github.com/killjoy00/votepredict/issues/287) and [#310](https://github.com/killjoy00/votepredict/issues/310) |
| January 4 and January 12 | Reconcile the opening roster against official sources at the January 4 term turnover and record unsettled seats. At the January 12 convening, verify the first eligible official House/Senate bill inputs and record freshness and gaps. Start a bounded collection run only when its operating gate is met. Capture the first eligible live Quick forecast before the vote, link it to the matching official result when available, and publish the first scored result in private Operations. | [#287](https://github.com/killjoy00/votepredict/issues/287), [#310](https://github.com/killjoy00/votepredict/issues/310) · [Session rules](https://www.leg.mn.gov/leg/faq/faq?id=88) |
| First 2027 outcomes | Show coverage and accuracy on the same prospective member-roll-call pairs for a party-only baseline, frozen Quick and the frozen evidence shadow. Predeclare the party baseline and comparison before outcomes accrue. Show House/Senate slices and within-party deviations. Report Brier score, log loss and chamber-passage accuracy with denominators; retain the frozen #287 primary-scoring minimum of 40 resolutions, 2,000 member outcomes and 50 members receiving directional candidate evidence. P8 remains a separate full-universe evaluation with its own dates and gates. | [#287](https://github.com/killjoy00/votepredict/issues/287) and [#310](https://github.com/killjoy00/votepredict/issues/310) |

Keep introduction forecasts (source-chamber passage as of introduction) and Quick forecasts (current selected-chamber passage and member choices) separate in the UI, data and scorecards. Keep the serving models frozen under the existing evaluation standard. Campaign finance, district context and attributed local decisions can help a profile reader. A change to a probability requires eligible, dated evidence and a successful evaluation against the frozen baseline.

## What gets time

- **Active** — The integrated dashboard release and the prospective rehearsal. Keep one product PR and one reliability PR in flight at a time. Link work to its outcome and close it once there is a verifiable result.
- **Date-bound** — Recount verification and opening roster identity when official results become available. Collection begins when the official inputs and operating gates are ready. Dependency security fixes can enter the queue with a specific affected package and a focused change.
- **Parked** — More batches of finance and policy leads, broad Senate historical repair, new gambling features, new jurisdictions, Deep billing recovery and any new retrospective model sweep. Reopen a source hold when an exact original appears or there is a named release or evaluation decision that depends on it.

## Repository cleanup

Start with completed fixed-scope Actions that still register on normal pushes. Preserve their definitions and recorded runs, and check each candidate for active callers or CI dependencies before retiring it. Use [the workflow archive](../research/archived-workflows/README.md) to find the first batch and its run receipts.

Next, inventory branches against open PR heads, release/rollback refs, model pins and any unique work. Retire merged branches in bounded groups after checking their references. Group one-off research entry points under `research/` only after checking runtime, package, Actions and test dependencies. Retained originals, migration history and frozen model/benchmark artifacts remain the basis for reproducibility.

The two source-controlled schedules (Senate GOP first-party press and issue-finance capture) and the historical CFB handoff remain operational review items. Review their output, cost and time-sensitive value before changing them. Verify the actual Vercel cron state through #732 before claiming the pause is complete.

Update this plan when a release, collection or evaluation gate moves. Track implementation and proof in the linked issues. A meaningful status update is a verified release, a completed rehearsal, an actual dated capture, an official resolution, a score with its denominator or a specific blocker.

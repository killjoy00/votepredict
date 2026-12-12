# Minnesota House source verification checkpoint — December 6 continuation

Scope: #1697, Minnesota House only (LRL identities 15393 Dorholt, 15524 Cantrell, 15496 Munson). No production writes, archive activation, forecasting, model changes, or deployment.

## Baseline reconciliation

All 179 previously recorded source bodies now have either an independently checked original-retained receipt (44) or an exact public-only historical fingerprint replay (135). All 533 old named choices are independently reconciled, including seven shifted ordinals preserved by explicit stable-key crosswalks. Original-retained choices remain 181; 352 exact public-only matches await original archival. The 14 tranche-two failures are diagnosed; never retry the existing 44 retained sources or accept a general motion mismatch override.

| Member | Old choice matches | Old retained choices | Old exact public-only replay | Additional located candidates | Missing-locator candidates | Additional named candidates on old sources | Known potential choices |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Dorholt (15393) | 20/20 | 20 | 0 | 1006 | 0 | 0 | 1026 |
| Cantrell (15524) | 54/54 | 54 | 0 | 584 | 0 | 0 | 638 |
| Munson (15496) | 459/459 | 107 | 352 | 825 | 88 | 6 | 1378 |
| Total | 533/533 | 181 | 352 | 2415 | 88 | 6 | 3042 |

The six added candidates had no same-bill or cross-bill matching tuple in the prior 533 and existing 2503 discovered located/held records. Three other panels did not list Munson; no choice inferred. The six newly discovered named rows are procedurally categorized and now journal question/outcome-reviewed. Preserve the original 533 stable keys and use the crosswalk as linkage metadata, never as duplicate canonical keys. 3042 is an observed lower bound, not all historical named votes; nine excluded resolution entries and unindexed/non-bill records remain outside this denominator.

## Source-level evidence and exceptions

- [Prior 44 original receipts and recovery inventory](2027-minnesota-source-verification-checkpoint-20261206.json)
- [14 failed tranche-two exact replays](2027-minnesota-failed-tranche2-exact-replay-20261206.json): run 47705657337; 183 choices, 48 contaminated motion strings, two vote-kind discrepancies on those same rows.
- [Remaining 121 baseline replays](2027-minnesota-remaining-baseline-replay-20261206.json): run 47708449925; all exact fingerprints, 162/169 exact old keys. The two job failures were the seven event-key holds, not source fetch failures.
- [Five-source ordinal crosswalk](2027-minnesota-baseline-ordinal-crosswalk-20261206.json): run 47708691080; seven shifted old keys resolved, nine extra panels (six named, three unlisted).
- [Targeted journal review](2027-minnesota-targeted-journal-review-20261206.json): run 47708921718; 54 high-priority choices (48 contaminated old, six new), 18 structured matches, three new manual publisher-text matches and one prior text review consolidated. All six new choices have exact question and explicit outcome evidence, while 32/48 contaminated rows remain semantic holds. Nine large HTML journals exceeded the unchanged size cap. Distinguish official journal fingerprints from manual text and from retained original receipts.
- [Missing-locator consolidation](2027-munson-missing-locator-consolidation-20261206.json) and [six-record supplement](2027-munson-missing-locator-text-supplement-20261206.json): 57 same-date matches, two civil-date holds, 29 unmatched out of 88. All 88 retain archival/review requirements.

The 1013-source bill inventory (179 baseline + 834 additional) remains a finite denominator for indexed bill pages. 44 originals are retained; 969 outstanding source originals plus separate journal originals require the existing archive operator. Additional 2415 located choices and 88 missing-locator candidates require exact source and semantic checks; 57/88 journal matches are not admitted. No exact whole-history denominator beyond the known source index is established.

## Integration and operator handoff

Prioritize reviewed exact-byte original recovery of 14 failed tranche-two pages, then 121 other prior pages following the frozen sequence, preserving successful receipts. For the three legacy ordinal-mismatch sources require unique panel/date/page/named/tally tuple matches with immutable old keys and explicit crosswalk; do not bypass validation. Then archive 834 additional indexed sources and review their exact legislative questions and outcomes; handle remaining page/semantic holds via publisher alternatives and the bounded approved operator route. No protected workflow activation, retry or main change is requested by this PR. Temporary public-only probe workflows were removed after their terminal results. Do not mark records serving-eligible or close #1697 until original archival, semantic review, exceptions, and profile handoff are reconciled.

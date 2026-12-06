# Minnesota source verification — December 6, 2026

Scope: issue #1697; Minnesota House service only. Stable LRL identities: Zachary Dorholt 15393 (14B), Hunter Cantrell 15524 (56A), Jeremy Munson 15496 (23B). No Michigan, protected workflow execution, main change, deployment, forecast, model, or serving writes.

Companion machine-readable checkpoint: [2027-minnesota-source-verification-checkpoint-20261206.json](2027-minnesota-source-verification-checkpoint-20261206.json), first committed as 9feb2fa5a4133012769eaf39dd962e238933bb39. It contains all 533 old reconciliation rows, 179 old-source statuses, independently parsed records for 181 retained named choices, 14 failure dossiers including contaminated legacy keys, all 834 additional-source recovery pointers and 88 missing-locator rows. This is a reviewable research-evidence checkpoint, not profile-admission authorization.

## Production readback

| Batch | Sources retained / attempted | Reconciled choices / expected |
| --- | ---: | ---: |
| government-house-1 (47676209455:1) | 29/29 | 128/128 |
| government-house-2 (47679095516:1) | 15/29 | 53/236 |
| Total | 44/58 | 181/364 |

All 44 receipt hashes and exact original byte hashes and lengths matched; both run ledgers were checked, including tranche 2's partial-failure terminal. Independently split original HTML into collapsible panels, matched summary cells and heading date/tallies/pages, checked named lists against counts, and reconciled the stable member/event identity, district, named choice and tally for every retained prior choice. No additional named rows on those retained prior sources. Preserve all successes; do not re-download or replace them.

## Denominators and open exceptions

| LRL identity | Old choices retained / old total | Indexed source originals / indexed sources | Additional located candidates | Additional missing page | Known potential choices |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dorholt 15393 | 20/20 | 9/370 | 1006 | 0 | 1026 |
| Cantrell 15524 | 54/54 | 20/226 | 584 | 0 | 638 |
| Munson 15496 | 107/459 | 35/643 | 825 | 88 | 1372 |
| Distinct-source / member-choice total | 181/533 | 44/1013 | 2415 | 88 | 3036 |

The 1013 unique sources include 179 old + 834 additional; per-member source counts overlap. 135 prior sources (352 choices) and 834 additional sources are unretained: 969 outstanding distinct sources. The 2415 located candidates and 88 missing-locator candidates remain unadmitted. The 66 initial keyless failures were resolved to candidate/fingerprint results by the existing exception discovery, not archived originals. Stable member/event keys were checked for uniqueness and disjointness against the 533 baseline; future journal/alternate-source evidence must be joined to the same event, not counted twice. Nine excluded resolution rows and unenumerated legislative events are outside the bill-index denominator; do not represent 3036 as the complete historical universe.

All 181 independently reconciled rows still require the exact journal question/disposition to be confirmed as needed. The detail-site headings alone do not establish final outcome. Three retained-choice records have a separate official status-text cross-check, but the outcome-source originals have not been archived. Zero fully archived, question-and-outcome-complete records are claimed by this checkpoint.

## Targeted failure diagnosis

Tranche 2's 14 failed detail sources all reached the motion parity check and returned HOUSE_ORIGINAL_MOTION_MISMATCH. The legacy parser searches backward for a bill heading across non-bill procedural panels. All 14 failed source histories contain demonstrable cross-roll contamination (48 recorded motion strings containing a preceding roll's tally/date/page/roster). The precise first failing field for each fresh response remains unresolved because the failed originals were not retained and the job logged only the common check failure. No mismatch override.

| Session 257 bill | Old choices on failed source | Legacy cross-roll contamination |
| --- | ---: | ---: |
| HF2128 | 34 | 7 |
| HF1952 | 29 | 7 |
| SF0970 | 20 | 11 |
| SF0972 | 18 | 4 |
| HF1065 | 17 | 1 |
| HF4293 | 11 | 3 |
| SF4410 | 11 | 4 |
| SF4091 | 8 | 2 |
| SF0959 | 7 | 3 |
| SF2677 | 7 | 1 |
| SF1098 | 6 | 1 |
| SF4062 | 6 | 2 |
| HF4300 | 5 | 1 |
| HF4366 | 4 | 1 |
| Total | 183 | 48 |

### Two independently confirmed procedural questions (text review only)

These are exact journal-backed corrections to existing named choices, not additional choices. They demonstrate why the legacy motion cannot be treated as authoritative. Keep the source archive and admission exception open; no original journal body was retained by this review.

| Identity | Bill | Date | Journal page | Question | Named choice | Tally | Disposition | Official source |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- |
| 15496 Munson | HF2128 | 2021-04-26 | 6778 | Shall the decision of Speaker pro tempore Carlson stand as the judgment of the House? | Nay | 70 yea, 61 nay | Chair decision stood | [46th legislative day](https://www.house.mn.gov/cco/journals/2021-22/J0426046.htm) |
| 15496 Munson | HF1065 | 2021-04-19 | 5562 | Shall the decision of the Speaker stand as the judgment of the House? | Nay | 70 yea, 63 nay | Speaker decision stood | [42nd legislative day](https://www.house.mn.gov/cco/journals/2021-22/J0419042.htm) |

The HF2128 row is the existing 257:HF2128:2021-04-26:6778:3. For HF1065 use the existing member/event match on session, bill, date, page, tally and named choice; require a unique match before linking. Do not create a new row solely from this text review.

## Operator handoff and remaining order

1. Reuse tranche 1 and tranche 2 successful original receipts; never retry these 44. Coordinate with the existing #1730 owner before further protected execution.
2. For the 14 failed sources, obtain fresh response diagnostics under the existing approved gate; compare per-panel bill/ordinal/date/page/choice/tally and the first failing motion field, record exact current and legacy values and source hashes. Keep old values intact in audit provenance. Test procedural headings and panel boundaries using HF2128 p6778 and HF1065 p5562; use official journal to resolve ambiguous same-page events and outcome. Only retry after per-source diagnosis, no broad acceptance fallback.
3. Continue unretained baseline inventory (121 other sources/169 choices, including #1730's prepared tranche 3 of 29 sources/69 choices) in existing order after archive-operator clearance. Then recover 834 additional source originals via the existing discovery pointers and protected path, preserving member/event keys; handle 88 missing-locator choices with journal evidence before admission.
4. Review exact questions and dispositions against official journal text and retain those original sources. Include non-bill resolution exceptions explicitly. Recompute all denominators and reconcile any conflicting choice, tally, term, or same-page ordinal before profile integration.
5. Do not close #1697 or mark this research checkpoint serving-eligible. Archive operator alone owns protected runs and main changes.

Limitations: local direct public-source byte retrieval was unavailable. Public official journal text review was possible for the two examples, but no new source original was archived. No runtime/parser changes or protected runs were made and no CI/test result is claimed for this evidence-only checkpoint.

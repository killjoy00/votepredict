# Minnesota source-to-input reconciliation checkpoint, Dec. 16

Read-only repeatable-read queries against the existing Minnesota database; explicit rollback. No writes, forecast, training or activation. The non-serving input preview is on main in #1876.

Initial retained-row census (not deduplicated records or input counts): 2,138 statements, including 299 bill-linked; 67,402 contextual/other rows, including 905 with invalid/empty source fingerprints; 222,037 finance rows, all member-linked and not bill-linked. This scope includes only rows with at least a member or bill link. Vote-event census from Jan. 1, 2021: 1,380 final passage (658 invalid/empty origin fingerprints), and 2,745 other votes (402 missing bill link; 1,477 invalid/empty origin fingerprints). Holds may overlap. Neither shipping a reader nor counting rows establishes complete source-to-payload coverage.

## Eleven official Senate amendment-to-parent candidates

The [read-only replay](./mn-senate-11-link-input-readback-20261216.sql) compares exact session, date, chamber, tally, full printed named-choice digest and motion text against the [official-source overlay](../../data/evaluation/senate-2026-null-bill-official-candidates-20261216.json). It ignores a known bracketed print extraction marker after the question and compares ASCII letters and digits. The stored printed page fields are null, so the page references below come from the separately verified official PDFs, not from database page metadata. Nothing binds a specific as-voted assembled bill version.

All 11 candidates matched exactly one stored unlinked motion by the combined question and ballot proof. The corresponding parent bills exist in the same session. All 731 named binary choices are bound to memberships in the correct chamber and session. Two motions had a second equally matching ballot; only the exact question distinguishes the chair ruling from A11 and a different motion from the nested A52. All 11 stored origin hashes are the hash of empty bytes, not the official PDF hashes. Preserve both the observed match and the reason it remains excluded from model input; do not rewrite or relabel the canonical live record.

| Day | Parent | Amendment | Official journal page | Ballot candidates | Exact question and ballot | Named choices |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 2025-04-29 | SF2077 | A58 | 4186 | 1 | 1 | 66 |
| 2026-04-21 | SF4760 | A11 | 8915 | 2 | 1 | 67 |
| 2026-04-21 | SF4282 | A-4 | 8928 | 1 | 1 | 67 |
| 2026-04-29 | SF4612 | A101 | 9231 | 1 | 1 | 66 |
| 2026-04-29 | HF4188 | A-6 | 9241 | 1 | 1 | 66 |
| 2026-05-05 | SF4059 | A31 | 9907 | 1 | 1 | 66 |
| 2026-05-05 | SF4059 | A20 | 9910 | 1 | 1 | 66 |
| 2026-05-11 | SF3699 | A-9 | 10403 | 1 | 1 | 67 |
| 2026-05-11 | SF3699 | A52 | 10403 | 2 | 1 | 67 |
| 2026-05-12 | SF4401 | A21 | 10427 | 1 | 1 | 67 |
| 2026-05-12 | SF4401 | A21 | 10429 | 1 | 1 | 66 |

Next wiring step: build a separately provenance-bound non-serving attachment from the 11 exact question/ballot matches and retained original receipts. Confirm immutable source observation and preserve distinct original pages and amendment relationships. Do not treat as final passage, a policy position on the whole bill, or a historical as-of input before the evidence is verifiably available. Continue the other families' actual source-to-payload reconciliation; this checkpoint covers only the specified 11 Senate records and aggregate baseline counts.

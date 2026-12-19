# Minnesota archived publisher statements in the input preview

The existing candidate-owned archive lane already supplies 1,194 literal website excerpts (#1889). This change does not reimport any of them. It makes a different source class usable as literal, non-serving context in both projected and retained previews, using the [immutable #1188 source ledger](../../data/evaluation/senate-three-original-publisher-direct-speech-20-excerpts-v1.json).

| Named speaker | LRL | Original publisher | Exact archive capture (UTC) | Coverage |
| --- | --- | --- | --- | --- |
| Doron Clark | 15649 | MPR News | 2025-01-14 12:21:40 | Seven pre-special-election candidate interview passages |
| Susan Pha | 15583 | Sahan Journal | 2022-11-22 13:05:31 | Seven post-general-election senator-elect interview passages |

The original #1188 independent audit reopened the full publisher originals, capture index, exact named quote sections and official Senate identities. The setup for this wiring independently rechecked the two original official LRL profiles and re-fetched the exact Pha archive (245,801 bytes, full SHA-256 matches the original ledger). The current Clark archive endpoint returned HTTP 500; its original hash and named passages are reused from the independently verified #1188 receipt rather than labeled a fresh byte replay. The immutable source ledger and the projected roster must agree by exact name and Senate district. Tomassoni is outside the pinned projected roster; no observation is assigned to another member.

The input retains stable LRL, verbatim source text, original and archive URLs, original-byte SHA-256, indexed digest, election/capture distinction, and exact source locator. The capture is a public-by timestamp, not first publication. At or before capture, the statement is excluded from model bytes; Pha cannot be used before the 2022 general election. Neither source establishes a current proposal stance or a vote. No database writes, scorer, weights, serving or deployment change.

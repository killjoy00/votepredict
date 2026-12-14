# Minnesota journal size exception: proposed archive follow-up (#1697)

This implementation and its tests do not authorize or start acquisition. It does not replace the accepted 2,297-row snapshot or change the application, canonical votes, or forecast inputs.

## Frozen scope

- [Prior evidence crosswalk](https://github.com/killjoy00/votepredict/blob/7de9ad1d89634e08da83146d08aa6ec31c6b18f1/docs/evaluation/source-proof/2027-minnesota-positive-receipt-crosswalk-20261213.json) (blob b12123bc2d02e14f0ca2f0988459d789b3434b50) supplies literal source URLs, lengths, SHA-256 digests and reviewed choice/tally keys. The cohort is precisely its 586 already-reviewed keys with above-cap journal pins, also listed as such in the [closed acceptance contract](https://github.com/killjoy00/votepredict/blob/1d5dffd600075a1bf12ef1a6c49ebfd651a98c76/docs/evaluation/source-proof/2027-mn-retained-acceptance-contract-20261213.json). It includes 143 prior baseline keys.
- [Frozen acquisition manifest](source-proof/2027-mn-oversize-original-plan-20261214.json): 27 new PDFs, 33 new HTML vote-detail originals and 70 previously planned HTML originals to reuse, not fetch. Literal publisher URLs, including zero padding, remain unchanged. No Michigan, no new discovery, and the other 19 positive holds and 140 unresolved records remain out of scope.
- The ordinary per-response cap remains 2 MiB. For the 27 exact PDFs only, the streaming ceiling equals each previously fingerprinted size (largest 11,263,785 bytes); nothing can exceed 12 MiB. Every original still needs the exact URL, MIME, byte count and SHA-256. HTTP errors, redirects, compressed PDFs or a changed source stop the group without a partial commit.

| Group | PDFs | New details | Exact bytes |
| --- | ---: | ---: | ---: |
| mn-oversize-original-1 | 6 | 6 | 25,064,703 |
| mn-oversize-original-2 | 7 | 6 | 25,052,739 |
| mn-oversize-original-3 | 7 | 11 | 25,049,703 |
| mn-oversize-original-4 | 7 | 10 | 24,998,991 |

Each group is inside the unchanged 29-request, 32 MiB batch and three-minute capture limits. Normal network timeout, restricted Neon role, transaction lock, exact-current-main gate, 10 shared historical starts per Chicago day, receipt freshness, and January 12 exclusive cutoff are unchanged. No new workflow, cron, dispatch choice, role or database migration is introduced. Before December 15 Chicago, this new cohort cannot start.

## Before a separately authorized run

1. Finish review of this implementation with keyless exact-head CI. This implementation PR must be unmarked and not used as an activation commit.
2. The archive operator uses the existing serialized protected workflow with a separate, reviewed, exact group activation on current main. Before each group, in the verified primary database, use the existing read-only repeatable-read preflight with explicit rollback: check the nine prior detail starts/terminals and exact receipt and body matches for 70 reuse pins against the accepted snapshot; verify earlier recovery groups' immutable terminal and receipt bindings; confirm absent target bodies/receipts/ledger entries, no unreconciled starts/held archive lock, eligible Chicago day and available slots. If any target has already been retained or changed, reconcile instead of running or retrying blindly.
3. After each group, independently reconcile the new exact original and receipt per pin and one started/completed pair from the same first-attempt run, verifying transaction role, dates, all digests, byte counts, type and PDF magic. The receipt media type is application/vnd.votepredict.2027-preseason-mn-oversize-original-review+json. Its archive-plan Git blob, literal URL, body digest and byte count must match; check review-only, nonserving and zero-weight flags. Stop on any mismatch.
4. Join the 586 exact routes against the original and receipt for each of their two pins. Compare back to the original frozen choice/tally and staged review proof, preserve all previously accepted receipt bindings and remaining holds, and require zero duplicate canonical keys. Only a fresh matching readback can move the verified-source count from 2,297 toward 2,883. App integration, canonical admission, and deployment remain separate.

Keyless check: node --import tsx scripts/run-2027-preseason-existing-neon-archive.ts --plan. It reads the immutable plan and makes no HTTP requests or database connections.

# #1696 permanent gambling originals archive, prepared (not activated)

Owner requested permanent Neon retention. Source capture manifest Git blob `598a1932c598a93ad007bfff526d1ce62186ce70` pins 17 files, 50,781,147 bytes. Complete artifact bytes only, no publisher re-fetch, no global cap change. The prior #1697 12 MiB exception remains untouched. Two exact batch selectors:

| Batch | Artifact/run | Sources | Bytes |
| --- | --- | ---: | ---: |
| gambling-original-1 | 16802123168 / 49377101512 | 2 | 31,374,970 |
| gambling-original-2 | 16802167818 / 49376891196 | 15 | 19,406,177 |

Dec 14 primary repeatable-read preflight: 9 shared historical starts, zero unreconciled, zero active archive locks, 0/17 exact body hashes, zero matching receipt URLs in the bounded 2027 receipt census. Only one slot remains Dec 14; recheck fresh before each activation. No expansion of the shared ten-start cap, no parallel protected operation. Artifact expiry Jan 13, 2027; existing protected lane closes before Jan 12.

Require exact candidate and current-main CI, actual-artifact verification on disposable Postgres, separate serialized main-lane clearance, and independent primary preflight. Ordinary integration is unmarked and does not activate storage. Use existing protected workflow and expected-head marked activation only; no new credentials, no migrations or role privilege changes. Separate exact activation commit for each batch with these three lines, never combined:

```
VOTEPREDICT_PRESEASON_ORIGINAL_ARCHIVE_20261126
VOTEPREDICT_PRESEASON_GAMBLING_ORIGINAL_V1
VOTEPREDICT_PRESEASON_BATCH=gambling-original-1
```

Repeat with `gambling-original-2` only after terminal readback of first and fresh daily slot. A missing, changed, oversized or previously archived body/receipt, conflicting run or selector fails closed before writing. Preserve raw publisher body and artifact provenance; store HTML as inert octet-stream. Record separate source receipts with review-only, non-serving, non-canonical, zero-weight flags, start and terminal event in the existing transaction. After commit independently read every raw hash/length, receipt hash/fields and exact terminal ledger pair in primary read-only repeatable read. Do not count semantic votes or current positions at retention. Source reuse/semantic review and application integration separate. Never bypass protected gate to save time.

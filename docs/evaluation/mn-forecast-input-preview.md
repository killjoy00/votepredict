# Non-serving Minnesota forecast input preview

This is the first shared input boundary, not a forecast or proof of complete Minnesota coverage. The implementation reads a scoped member and target bill, issues only SELECTs, and returns two distinct outputs:

- `modelJson`: a deterministic typed input with verified retained observations and resolvable source references. The accumulator keeps bill versions, named final passage, other legislative choices, statements, finance and general context distinct. Context does not supply a member vote. A stored named vote without a proved parent bill is held.
- `audit`: internal source dispositions, including mutable authorship, projected local/candidate research without historical timing proof, committee source conflicts, and exact Senate parent-bill candidates pending canonical matching. Holds are deliberately not serialized as content, URLs, identities or counts into the historic model payload.

The loopback-only operator preview is:

```sh
VOTEPREDICT_INTEGRATION_DATABASE_URL=postgresql://fixture@127.0.0.1:55428/mn_fixture \
  node --import tsx scripts/preview-mn-forecast-input.ts MEMBERSHIP_UUID BILL_UUID 2026-12-16T22:00:00Z
```

It verifies a read-only repeatable-read transaction and rolls it back. Standard output is only the model payload; the internal audit count is emitted separately to standard error. No serving call sites, model weights, probability calculations, production permissions or deployment are changed.

The cutoff uses the known retained and association timestamps conservatively, not a guessed earlier publication date. Model payload tests prove byte-for-byte equality at the earlier cutoff when later corrections or held sources are added, and verify that later positively timed evidence reaches the serialized bundle. The first census covers only one exact Minnesota membership and bill and fails rather than accepting silently truncated rows. It does not yet match the full immutable original corpus or receive every gathered source. House authorship, archival statement and campaign proof clocks, exact Senate/amendment and candidate attachments, and source-owned immutable corrections need additional evidence-led adapters and exact reconciliation before claiming completion.

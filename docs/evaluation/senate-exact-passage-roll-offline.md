# Minnesota Senate exact named-roll proof, offline only

This is a source-level prerequisite for [#287](https://github.com/killjoy00/votepredict/issues/287) and a bounded finding for [#1498](https://github.com/killjoy00/votepredict/issues/1498). It adds no ingestion, database action, new serving surface or forecast. The explicit Senate gate in `src/operations/2027-canonical-vote-admission.ts` stays in place. The proof returns `canonicalWriteAllowed: false`.

## Rehearsal: original HF100 final-passage roll

The pinned [April 28, 2023 Senate Journal](https://www.senate.mn/journals/2023-2024/20230428059.pdf#page=290) records final passage as amended at printed page 6890; its explicit result appears on 6891. The same day's referral and other procedural/amendment actions remain separate. The existing source-ledger fixture already knew this event, so it is not a newly recovered vote-to-bill link. The offline verifier rechecks the original fingerprint before PDF parsing, native sitting date and physical/printed pages, an explicit unique bill-bearing final-passage question, separate full printed sides, exact immediate result and stable dated roster choices. The replay confirmed 67 named ballots (34–33), including 20 explicit Rule 40 proxy notations. The named member receives the recorded ballot; the named proxy actor is metadata, never an extra ballot. The unit test also reconciles the existing Senate candidate parser against the exact-read comparator.

The public fixture uses the [93rd Legislature Senate LRL roster](https://www.lrl.mn.gov/legdb/results?body=Senate&gender=&q=&search=session&sess=93) and public profile/district keys, **not** production membership IDs. Its 67 identities are scoped to the fixture date. The adapter accepts caller-supplied exact journal name aliases from a dated roster; ambiguous or unknown labels, additional entries, mixed questions, same-day competing passages, missing intermediate printed pages, proxy conflicts or non-final outcomes fail closed. A single fixture does not qualify every possible Senate page or outcome layout.

The [first unofficial engrossment](https://www.revisor.mn.gov/bills/93/2023/0/HF/100/versions/ue/1/) is an explicitly identified amendment base in the source history, not the final as-amended text. The current [second unofficial engrossment page](https://www.revisor.mn.gov/bills/93/2023/0/HF/100/versions/ue/2/) reports April 28 at 6:31 p.m. as the posting time. That claim is not proof of public availability at the vote or an exact as-voted text assembly. The replay does not claim either. Reproduction requires a locally retained official PDF; the command does not fetch anything:

```sh
node --import tsx --test tests/senate-journal-passage-proof.test.ts
node --import tsx scripts/rehearse-exact-senate-journal-passage.ts /path/to/exact-public-original.pdf
```

## Four separately confirmed bill-link candidates, no admission

The [public source receipts](../../data/evaluation/senate-2026-null-bill-official-candidates-20261216.json) preserve four unassigned accepted-event matches without exposing opaque internal event/member keys. In each case the official Journal contains an explicit initiating bill/amendment pair and a matching named question, and the complete published names and choices match the bounded accepted-event readback with no extras, omissions or side changes. Totals alone, nearby bill mentions and date proximity were not used to assign a bill.

| Official bill | Printed vote | Vote and disposition | Initiating motion | Named roll |
| --- | --- | --- | --- | --- |
| SF3699 | Kreun A-9 | 40–27, adopted | [printed 10393](https://www.mnsenate.gov/journals/2025-2026/20260511072.pdf#page=193) | [10403–10404](https://www.mnsenate.gov/journals/2025-2026/20260511072.pdf#page=203) |
| SF3699 | A52 to A-9 | 33–34, rejected | [10399](https://www.mnsenate.gov/journals/2025-2026/20260511072.pdf#page=199) | [10403](https://www.mnsenate.gov/journals/2025-2026/20260511072.pdf#page=203) |
| SF4401 | Nelson A21, first part | 35–32, adopted | [10421](https://www.mnsenate.gov/journals/2025-2026/20260512073.pdf#page=11) | [10427](https://www.mnsenate.gov/journals/2025-2026/20260512073.pdf#page=17) |
| SF4401 | Nelson A21, second part | 25–41, rejected | [10421](https://www.mnsenate.gov/journals/2025-2026/20260512073.pdf#page=11) | [10429](https://www.mnsenate.gov/journals/2025-2026/20260512073.pdf#page=19) |

These four are **267 named choices** and strong *bill-link candidates*, not writes to accepted rows, four passage events, or exact complete text-at-vote proofs. The legacy accepted events' associated source-document hash is SHA-256 of empty bytes; it does not match either exact re-acquired original. Correct the source binding through an independently reviewed append-only lane before any canonical admission; do not overwrite accepted events, infer full text, or open a model gate from this proof. The divided/nested amendments remain separate from their parent and from final passage. For the A-9 parent, the Journal names adoption of A-9, not adoption of A-9 as amended: A10 was ruled not germane and A52 failed.

## Offline evidence consumer: all eleven verified candidates

The same [public source receipt](../../data/evaluation/senate-2026-null-bill-official-candidates-20261216.json) now contains all **11** exact source-linked findings (**731** named choices across **six** official PDFs). The four above are the original subset; the other seven are not new canonical rows. The two Senate Resolution 69 questions remain outside the bill lane, and 59 unassigned questions outside the reviewed literal label subset were not assigned. A fixed cohort need not be mistaken for completed statewide coverage.

Consumers can use `indexSenateOfficialBillLinkReceipt` and `querySenateOfficialBillLinks` in `src/operations/senate-official-bill-link-review.ts`. This validates the receipt and provides stable exact-question keys, separate motion/question/tally/result links, the public original and individual roll fingerprints, and a retained source-repair/edition hold per candidate. Identical member ballots on different questions do not create duplicate event keys. For example, SF3699 A52 and SF4282 A-4 have the same named ballot fingerprint, but different originals and bill/question identities. SF2077 A58’s first adoption is independently pinned and its later reconsidered rejection stays separate.

```sh
# Read-only inspect by bill/date/amendment/disposition; no PDFs needed for a receipt query.
node --import tsx scripts/review-senate-official-bill-links.ts --bill SF4401 --amendment A21

# Replay any or all candidates against local, already-retained official originals.
# Name each file exactly as shown in its official URL. Requires local Poppler pdftotext.
node --import tsx scripts/review-senate-official-bill-links.ts --original-dir /path/to/retained-public-pdfs
```

Replay checks exact entity bytes before passing those same bytes through standard input to `pdftotext`. It validates physical and printed pages, literal initiating motion and separately identified question, immediate tally, exact list fingerprint and immediate official outcome. It never adds proxy annotations as votes. It returns only the indexed source receipt and check results, not new canonical votes, newly inferred member choices or application data. No database lease, secret, deploy, gate change, or model execution is part of either mode.

# #1696 — Blaine separate permanent-retention preparation (unmarked)

Four exact municipal PDFs, 20,368,020 bytes, already exist in the durable pinned GitHub ZIP and match the source-reviewed artifact. Reuse those exact bytes, never reacquire originals or repurpose the unrelated frozen 17-source state gambling manifest.

- Candidate pins: `2027-gambling-blaine-ford-candidate-20261214.json`, Git blob ac2b22ead1f329eedb21b8106689969aa4f5dc26. Retain the four existing exact source URLs, file IDs, body hashes, lengths and page locators without changes. Member 15691, Chris Ford, senate:32; two direct municipal actions and two permit-context actions.
- Independent reviewed proof: `2027-gambling-blaine-ford-reviewed-20261214.json`, blob 0b7a515aefc8743bcf7aecbc2987f0645b13efd5. Run 49448484209 / artifact 16837321743, artifact SHA-256 c55348a550741ee55b88e25b0eabedbab2437457d3c902a21b0ead22afc92f14; artifact created 2026-12-15 02:39:37 UTC. This timestamp is artifact creation, not an original publication or independently verified per-file acquisition time.
- Dot ZIP: commit 31fb33f1a12d16f71e1e92f123587b8278826011, path research/source-archives/2026-12-14/Blaine CivicClerk Originals.zip, blob b348cd0c55f30e093dfc1e2b55002b3024bba5b5, 18,570,514 compressed bytes, SHA-256 295efda55b03494a75db9822aa77545403fd8067f11b85f302769e2aa81de6a8. Keyless proof 49474688760 / job 152303288097: 4 PDF entries, four exact reviewed bodies each once. No Neon receipt.

| Original pin | Bytes | SHA-256 |
|---|---:|---|
| 2026-minutes / 4437 | 336962 | 21fa9ea83146a851dbdf037bc443a15fb6128d0b74f359dacbc5212f2b3fdcda |
| 2025-minutes / 2727 | 251718 | 5d1fe382305365fe158b262ee7eb33929ab72cddd345cdffd556e52800541fca |
| 2025-packet / 2693 | 19415849 | 75193ed4dcf6409b33b015f122d75f1c3705c901d9def64243a734e4483ae3fd |
| 2025-reconsideration / 2752 | 363491 | 7bd7abcb9dd4e3aac8b05cdb457a69864e5cfa2a259edb52de9e337dac68e61d |

## Guarded implementation requirements

Total fits 32 MiB batch budget; the 19,415,849-byte packet exceeds the ordinary 2 MiB per-page acquisition cap. The existing exact-pinned gambling archive parser accepts only its two frozen groups and three state publisher hosts. The shared historical batch selector does not accept a municipal group. Do not bypass these checks or change global cap. A narrowly scoped separate frozen-batch adapter and explicit selector, keyless artifact proof and disposable PostgreSQL transaction tests are prerequisites. No production workflow or writer changes here. The PR-only keyless staging workflow exercises the frozen ZIP without production credentials, then deletes the temporary staged files.

1. Reuse the exact verified ZIP via pinned Git object; bound decompression, check inventory and PDF signatures and exact fingerprints one-to-one. No source refetch; no execution of archive content.
2. Reuse existing protected primary connection, shared advisory lock and daily ledger. Fresh primary repeatable-read verification: target hashes/receipt URLs and ledger absence, free Chicago-day slot, no active competing operation. If already retained, independently verify matching receipts rather than duplicate.
3. Prove exact body/receipt retention, scoped review-only flags, one started/completed ledger pair, and zero canonical/forecast/serving writes in disposable PostgreSQL; test rollback, tamper, replay, lock and capacity.
4. Require exact candidate/main CI and separate reviewed activation. Independently read all hashes, sizes, receipt fingerprints and ledger after commit. First finish gambling-original-2 and its independent 17-body readback.
5. Preserve original source/date/attribution, two direct local regulatory references and two contextual permit actions. No new present positions, serving or canonical admission, model weight or count change. No retained download UI until verified runtime admission.

This is an unmarked preparation only, not executable production approval. No new archive run, external contact, forecast change or release.

## Keyless staging implementation

`python3 scripts/stage-2027-gambling-blaine-frozen-originals.py <exact ZIP> <new stage directory>` validates the pinned candidate/review Git blobs, ZIP Git and SHA-256 fingerprints, bounded archive inventory and one-to-one PDF fingerprints. Only fixed reviewed filenames and a provenance-only capture manifest are written; the manifest deliberately has no fabricated observation timestamp and false production flags. The PR-only job recomputes staged fingerprints and rejects changed ZIP bytes and duplicate destination. This is not the future protected database adapter or an archive receipt. No staged raw body is uploaded or committed.

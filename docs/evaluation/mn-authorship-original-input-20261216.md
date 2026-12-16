# Minnesota dated House authorship input

The 93rd House journals verify 16 member/action observations for HF2000 and HF5274: 12 introduction authors, three additions, and one removal. Introductory authorships include the exact introduced version from the Revisor. Later motions are bill-level only; the recorded motion and journal dates override author headings that incorporate names added later. For example, HF5274's intro PDF displays Long and Davids, but the April 4 journal lists only Stephenson, Hortman, and Klevorn. Separate April 8 and 9 motions add Long and Davids. The May 17 journal removes Davids and adds Tabke. Neither a motion that prevailed nor an authorship is a binary vote by the person named.

The shared non-serving input uses stable LRL identity, uniquely bound active original House membership and historical parent bill even when the preview concerns a different bill. A projected preview uses an explicit historical bill reference; it cannot create a sworn or canonical identity. No claim is made that these exact bindings were available to prior runs: they enter after the verification cutoff. Exact source URLs, byte fingerprints and PDF/printed page citations are in the receipt.

Run `node --import tsx scripts/preview-mn-projected-authorship-input.ts 15523 sports-betting 2026-12-17T00:00:00Z`. No model scoring, deployment or data mutation is involved.

Read-only binding replay matched all 16 official member/action rows uniquely to the historical House membership and parent bill.

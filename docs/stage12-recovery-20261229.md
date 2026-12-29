# Texas and Minnesota evidence review, December 29, 2026

This change covers Stages 1 and 2 only. The existing 45 migrations, ballots, election roster, serving terms, model settings and forecasts remain in place.

## Minnesota

The 240 event receipts in `data/evidence/mn-roll-publication-20261229.json` cover 11,121 individual ballots. Of these, 10,039 clear the exclusive April 1, 2025 UTC cutoff. Admission compares the exact session, chamber, source URL and digest, event key, day, motion hash, bill, vote type, original page, tally, and SHA-256 of the sorted names, choices, source ordinals and legislative identities. It appends a proof object to event metadata. The application requires that object and the independent release manifest to agree.

- For 34 House votes, compare the official bill, motion and ordered lists by choice with the daily journal. The speaker may be listed at the end. For repeated votes, follow the recorded sequence of motions, including adjacent votes with matching counts. Four votes after midnight appear in the preceding legislative day. Preserve the civil vote date and original page. Apply the later of the journal availability proof and the end of the civil vote day. Eleven calls of the House and three incompatible rolls received no earlier clock.
- For 126 committee rolls, compare the full raw archived bytes to the official minutes and require the exact archive URL and Memento timestamp. A meeting date or modification header alone supplies no public clock.
- For 80 previously later-bound journal rolls, retain both editions. Check an original Wayback identity response, final capture timestamp and exact SHA-256. The only URL variation accepted is one redundant slash following the Senate journals directory. Convert each original PDF with pdftotext in layout mode, remove zero-width separators, normalize apostrophes and collapse whitespace. Compare the entire ordered array of roll passages, each starting 32 characters before the printed tally and ending 620 after. Require the same tally multiplicities for the admitted rolls. The House HTML comparison covers the entire normalized body from the first printed page onward. Each archived edition has its own file hash and a shared normalized passage hash. Preserve the existing same-URL, verified-document requirement for legacy Senate imports.

## Texas

Keep the original 691 hold records unchanged. The 57 earlier publication recoveries retain their original ownership and dates. Review the remaining 634 references separately in `data/texas/source-review-20261229.json`. The 106 eligible original publications cover 69 projected people. A fully named press mention, event listing or party profile supplies attributed context. No inferred vote, personal quote, policy position or service term is created. Campaign pages have a separate website classification. Printed dates in headlines do not move evidence earlier. Use the later of the verified observation and review time.

The original snapshot remains immutable. Use the independent `20261229-publications` vintage for the supplement and decision log. The profile and forecast readers compare each complete ordered subset against the approved release. A missing, partial or altered subset falls back to the exact reviewed records. The decision log is ineligible for serving.

## Verification

After migrations on disposable local PostgreSQL, run `node --import tsx scripts/deploy-stage12.ts --rehearse-review`. The protected main run verifies the migration ledger and original source bindings, checks repeat writes, exercises both live reader paths, commits, and repeats verification in a separate read-only transaction. The local rehearsal uses a synthetic one-ballot roster per reviewed event. Production requires the original rosters.

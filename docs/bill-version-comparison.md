# Legislative bill version comparison

Read-only authenticated workspace: /dashboard/bills/compare. Integration contract:
- /dashboard/bills/compare?bill=<bills.id>
- /dashboard/bills/compare?bill=<bills.id>&from=<bill_versions.id>&to=<bill_versions.id>

Use actual UUIDs, not bill numbers or version keys. The server verifies both
versions belong to the selected bill, and requires owner auth before querying.
Reverse direction by swapping from and to. Dates are UTC calendar dates from
stored publication metadata; unknown or same-day ordering is not inferred.
The comparison never claims a text was the precise version before a vote.

Production read-only inventory on November 30, 2026: 31,010 bills, 34,023
non-null raw_text version rows, 712 bills with at least two such rows, and
30,298 with one. These are rows, not certified distinct or nonblank editions.
The workspace checks blank bodies and displays duplicate hashes. HF778
(2021–22) has nine rows, including seven numbered distinct hashes and two
aliases of the sixth engrossment. HF1842 and SF757 (2025–26) each have two
rows with identical hashes. SF3414, SF978, HF4090 and HF4204 have one stored
version each. HF167 (2021–22) shows an apparent title/body mismatch; this is
an evidence integrity follow-up, not a comparison-engine correction. No new
evidence ingestion or changes to originals were performed.

Comparison: conservative whitespace/layout normalization, dense sequential
Revisor line-number stripping, article and section parsing, cited-statute
alignment where available, deterministic bounded word/punctuation diff,
with order-preserving anchors and coarse fallback. Revisor legislative
editorial markup remains literal text. Original stored text and links remain
available; all React text is escaped. Section labels and keyword cues are
descriptive, not legal judgments. Reordering may surface as remove/add;
same-title companions are not silently joined. Unrecognized headers and
potentially substantive numbers are retained rather than silently deleted.
A 2,000,000-character per-document ceiling bounds resource usage. The UI
collapses large blocks; mobile uses one-column inline reading.

No migrations, model updates, forecasts, external AI, acquisition, scheduling
or modifications of historical classifications. The gambling and command
center agents can link to the stable route without sharing page ownership.

The integrated dashboard layout owns the single global navigation header.
Bill discovery and reverse-direction links disable automatic prefetch to avoid
unrequested server reads; the scrollable result list is keyboard focusable.

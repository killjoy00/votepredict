# Minnesota Senate historical CFB year-end report inputs

The prior report input had verified 2025 aggregates. This pass replayed 27
2023/2024 original-as-filed year-end versions from the retained v41 government
PDF and v42 content ledgers, bounded to already-verified principal committees
and the 2027 projected roster. It admits 26 reports for 13 people, one each per
year. That is not a census of all reports or historical terms.

For every admitted version the current official PDF matches the earlier byte
count and SHA-256 in both ledgers, and its report cover matches the verified
principal label, registration, exact period, printed Board receipt and Senate
district on the official LRL 93rd-session record. Summary-cent arithmetic
reconciles with the independently retained original receipts and with ending
cash. Two 2023 forms leave both debt fields blank; this reader preserves those
two fields as null, never zero. The Lang 2023 original remains held: the Board
receipt precedes the end of the covered period. No amounts from that version
reach input.

The report snapshot is admissible only strictly after this verification, not
retroactively on the agency receipt date. No amendments, transaction-level
contents, contributor identifiers, policy positions, or serving behavior are
created. The repo keeps the source proof and the original URLs; only the first
two pages are needed for replay. No production data, forecast scores, or
deployment are changed.

Replay with Python and Poppler:
`python3 scripts/verify-mn-cfb-2023-24-senate-input.py <originals-directory>`
using the official original PDF files named `<registration>-<year>.pdf` and
the LRL profile snapshots named `lrl-<permanent-id>.html`. The published
fixture includes exact bytes and URLs for each admitted pair.

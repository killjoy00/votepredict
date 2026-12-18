# Minnesota independent expenditure inputs: pinned 2021–22 original

This change makes one verified group available to the **protected, non-serving
Minnesota input preview**. It neither writes to a database nor changes a live
forecast, coefficients, scores, or activation.

The [CFB download captured on June 12, 2023](https://web.archive.org/web/20230612043206id_/https://cfb.mn.gov/reports-and-data/self-help/data-downloads/campaign-finance/?download=-617535497)
was authenticated against the pinned V4 CDX record (7,555,831 bytes;
CDX SHA-1 `BAFB2WZTN23HXTTH5F4ACQJXJQDNCLQH`; SHA-256
`03aaa6009fa5f7643da22d8100cb00e1453d618b64dfc416d19926d4653b1691`).
The canonical parser returned 7,907 2021–22 rows, 7,306 distinct. Protected
read-only parity matched the canonical content, archived publication day and
historic Senate identity for 1,240 retained claims in the pinned 201-member
roster. Those are 248 distinct transactions across eight LRL identities, five
stored copies each. The aggregate historical person/district binding is pinned;
the raw source and individual transaction identifiers are not checked in.

Use the existing disposable loopback preview entry point, optionally setting
`VOTEPREDICT_MN_PINNED_IE_ORIGINAL` to the exact raw CSV. The preview reads no
archive file without explicit opt-in and no original when the scoped person has
no claim or the cutoff precedes independent verification. On opt-in for a
covered member, the reader verifies source bytes and every canonical field,
bounds and checks the historical cohort, and fails closed on any mismatch or
ambiguous identity. It emits a neutral, deduplicated transaction reference
with transaction date, amount, direction of *third-party spending*, public-by
date, and original citation. This is not a donation to a candidate, a statement
by them, or a vote. No unnamed or missing data is inferred. June 12, 2023 is
public-by, not first publication; the default payload still requires the later
December 18, 2026 verification cutoff.

The parser and protected input are covered by the Minnesota test suite. To
add the exact-original parser test, run with
`TEST_MN_PINNED_IE_ORIGINAL=/private/path/to/the/original.csv`; the unit test
does not require a network fetch or protected database. Other independent
expenditures and unavailable candidate archives stay on their existing paths.

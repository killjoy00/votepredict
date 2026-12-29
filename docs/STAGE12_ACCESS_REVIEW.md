# Finding legislator evidence in Minnesota and Texas

December 28, 2026 · Stages 1 and 2 · Baseline `e0fdfad6`

## What is available

| State | Evidence available in the reviewed code | Limits |
| --- | --- | --- |
| Minnesota | All 201 projected members have finance receipts. The projected roster has 5,907 verified records across all families at the January 1, 2027 test cutoff. Historical profiles combine database records and verified receipts. | The projection is separate from service. 50 projected members have no linked term in the December 28 production snapshot. Earlier evidence still needs proof of availability at each historical cutoff. |
| Texas | All 178 filled seats have finance evidence. The local admission contains 264 historical and incoming people with 703 linked terms, 1,512,925 ballots and 127,659 named historical bill roles. | 28 filled seats await service verification. The election roster has three vacancies. 723 source references remain held. A press citation alone establishes no policy position. |

The [Minnesota review](MINNESOTA_STAGE12_REVIEW.md) and [Texas review](TEXAS_ORIGINAL_REVIEW.md) give source decisions and replay procedures. These counts describe different populations. No member is expected to have a vote for a term they did not serve.

## Find and verify the evidence

- In Minnesota, open a legislator and choose **View all evidence**. Search by bill or text and filter by family, source, gambling relevance or exclusive UTC cutoff. The separate public records library includes all dates and labels superseded material. The 2027 profiles also support searching and paging through verified receipts. Where available, follow the history link for the full legislative record.
- In Texas, open a member or elected seat and use the evidence ledger. Try **property tax** under websites for HD 1. The original source and observation or publication bound are attached to the record. A document may discuss opponents or several candidates.
- The owner APIs use `/api/legislators/{id}/evidence` and `/api/texas/legislators/{id}/evidence`. The Minnesota ID may be a legislator UUID for the full ledger or an exact projected key such as `lrl:15301` for the receipt list. Texas accepts seat keys such as `TX-H-001` or `TX-S-01`. Filters include `asOf`, `family`, `q`, `page` and `pageSize`.
- Quick, Shadow and Deep accept a verified `membershipId` or a separate `projectedKey` with explicit jurisdiction and cutoff. A projection has no membership ID and cannot establish service. A key from another state, a vacancy, an unknown identity or a projection requested too early produces no projected data. The readers do not change serving probabilities.

## What changed

The Minnesota explorer used to fetch at most 500 votes per person. A read-only count found 127 projected members with more than 500 linked ballots before availability checks. The explorer, API and paginated forecast reads now filter the whole eligible ledger before paging. The regression places the original SF 26 vote behind 1,050 more recent votes. The historical lookup still has to satisfy its journal proof.

The local Texas audit compared the statement, website, questionnaire and context results with all three forecast readers for all 178 filled seats. All 487 member-document records with terms matched across 142 seats. The three vacant seats returned no projection.

The Texas document index uses literal matches from embedded PDF text and HTML bodies. It checks the exact byte count and SHA-256 for 636 verified references, excluding the 18 isolated prior-office references. Of 596 unique documents, 548 contain one or more terms on the fixed list. Nine have fewer than 120 extracted characters. A missing term is inconclusive. No article text is republished and no term implies endorsement. A partial import may suppress only the corresponding original's key. Held or superseded keys stay excluded.

Rebuild with `python scripts/index-texas-document-terms.py CACHE` using an original-byte cache keyed by the SHA-256 of each receipt URL and Poppler's `pdftotext`. Compare stdout with `data/texas/document-terms.json`. Run `node --import tsx scripts/audit-projected-texas-evidence.ts` against an already admitted disposable PostgreSQL database to check the projection and document families. Run `npm run test:tx-unbounded-audit` on a clean, migrated disposable database for full admission and repeat import.

## What still prevents live sign-off

The read-only production check found Minnesota only and migrations through 0037. The reviewed code includes 0044. The production app still pointed to an earlier build. Neither state has a verified live end-to-end pass for these changes. The dashboard and APIs continue to require the existing owner role.

Production admission requires the scoped migrations, a verified Texas import and reconciliation, and application release followed by signed-in checks of searches, originals, time cutoffs and runtime parity. Retain separate restrictions on research-only material, unverified identity, ambiguous authorship and records lacking historical timing proof. No deployment, production write, training or Stage 3 change was made in this review.

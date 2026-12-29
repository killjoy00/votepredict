# Finding legislator evidence in Minnesota and Texas

December 28, 2026 · Stages 1 and 2 · Baseline `e0fdfad6`

## What is available

| State | Evidence available in the reviewed code | Limits |
| --- | --- | --- |
| Minnesota | All 201 projected members have finance receipts. The projected roster has 5,907 verified records across all families at the January 1, 2027 test cutoff. Historical profiles combine database records and verified receipts. | The projection is separate from service. 50 projected members have no linked term in the December 28 production snapshot. Earlier evidence still needs proof of availability at each historical cutoff. |
| Texas | All 178 filled seats have finance evidence. The local admission contains 264 historical and incoming people with 703 linked terms, 1,512,925 ballots and 127,659 named historical bill roles. | 28 filled seats await service verification. The election roster has three vacancies. 691 source references remain held. A press citation alone establishes no policy position. |

The [Minnesota review](MINNESOTA_STAGE12_REVIEW.md) and [Texas review](TEXAS_ORIGINAL_REVIEW.md) give source decisions and replay procedures. These counts describe different populations. No member is expected to have a vote for a term they did not serve.

## Find and verify the evidence

- In Minnesota, open a legislator and choose **View all evidence**. Search by bill or text and filter by family, source, gambling relevance or exclusive UTC cutoff. The separate public records library includes all dates and labels superseded material. The 2027 profiles also support searching and paging through verified receipts. Where available, follow the history link for the full legislative record.
- In Texas, open a member or elected seat and use the evidence ledger. Try **property tax** under websites for HD 1. The original source and observation or publication bound are attached to the record. A document may discuss opponents or several candidates.
- The owner APIs use `/api/legislators/{id}/evidence` and `/api/texas/legislators/{id}/evidence`. The Minnesota ID may be a legislator UUID for the full ledger or an exact projected key such as `lrl:15301` for the receipt list. Texas accepts seat keys such as `TX-H-001` or `TX-S-01`. Filters include `asOf`, `family`, `q`, `page` and `pageSize`.
- Quick, Shadow and Deep accept a verified `membershipId` or a separate `projectedKey` with explicit jurisdiction and cutoff. A projection has no membership ID and cannot establish service. A key from another state, a vacancy, an unknown identity or a projection requested too early produces no projected data. The readers do not change serving probabilities.

## What changed

The Minnesota explorer used to fetch at most 500 votes per person. A read-only count found 127 projected members with more than 500 linked ballots before availability checks. The explorer, API and paginated forecast reads now filter the whole eligible ledger before paging. The regression places the original SF 26 vote behind 1,050 more recent votes. The historical lookup still has to satisfy its journal proof.

The local Texas audit compared the statement, website, questionnaire and context results with all three forecast readers for all 178 filled seats. The updated index covers 512 member-document records with terms across 146 seats. The three vacant seats returned no projection.

The Texas document index uses literal matches from embedded PDF text and HTML bodies. It checks the exact byte count and SHA-256 for 668 verified references, excluding the 18 isolated prior-office references. Of 628 unique documents, 578 contain one or more terms on the fixed list. Ten have fewer than 120 extracted characters. A missing term is inconclusive. No article text is republished and no term implies endorsement. A partial import may suppress only the corresponding original's key. Held or superseded keys stay excluded.

Rebuild with `python scripts/index-texas-document-terms.py CACHE` using an original-byte cache keyed by the SHA-256 of each receipt URL and Poppler's `pdftotext`. Compare stdout with `data/texas/document-terms.json`. Run `node --import tsx scripts/audit-projected-texas-evidence.ts` against an already admitted disposable PostgreSQL database to check the projection and document families. Run `npm run test:tx-unbounded-audit` on a clean, migrated disposable database for full admission and repeat import.

## Live database verification

The December 28 preflight found Minnesota only and migrations through 0037. The marked main push for this import requires green PostgreSQL checks and a successful full rollback rehearsal. The importer checks the primary, migration checksums and initial counts before writing. It checks the new rows, the unchanged Minnesota totals, the active sessions and forecast counts before and after commit. A successful rehearsal alone gives no evidence of a live commit.

Use the snapshot key `20261228` with the state slug and exact projected key. The database keeps historical people separate from elected seats. A projected receipt can describe a historical role that also appears in the role table. Never add these counts together to estimate unique sources.

```sql
SELECT family, receipt->>'label' AS label, receipt->>'sourceUrl' AS source_url
FROM projected_evidence_asof('us-tx','20261228','TX-H-001','2026-12-29 00:00:00+00')
WHERE to_tsvector('english', receipt) @@ plainto_tsquery('english','property tax')
ORDER BY usable_after DESC, receipt_key;

SELECT family,count(*) FROM projected_evidence_asof(
  'us-mn','20261228','lrl:15538','2026-12-29 00:00:00+00'
) GROUP BY family;
```

Use `texas_bill_roles` by bill ID, actor key and strict availability cutoff. Historical actor keys use `tx-lrl:` and prefile keys are provisional seat IDs. The 393 Minnesota journal proofs retain their full source and roll metadata. Apply the matching predicates in the Minnesota unified evidence reader before using any earlier date. The review queue stays separate from all forecast queries.

The application deployment remains paused. Sign-off for live user access still requires the updated application and signed-in checks of search, original documents, time cutoffs and forecast parity. The dashboard and APIs require the existing owner role.

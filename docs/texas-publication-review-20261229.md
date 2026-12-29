# Texas member publications, December 29, 2026

Stage 1 and 2 follow-up to snapshot 20261228. The reviewed manifest uses one-based ordinals from the immutable original-holds-20261227.json file. Each URL, exact byte length, SHA-256 and observation time comes from a saved original. The separate listing digest comes from the official member directory or House newsletter index. The historical person, district, chamber and term must all agree. The records describe office publications, including joint releases, and carry no stance or vote.

| Original | Checks performed | Admitted clock |
|---|---|---|
| 30 Senate HTML releases | Exact official release, named senator, title and date in the document and index, matching district and issue ID | 07:00 UTC on the following day |
| 20 House PDF newsletters | Visual inspection of the first-page masthead. Confirmed Muñoz HD36, Morales HD74 and Harless HD126 | 11 matching issue dates use the following day. Five conflicts and four month-only issues use observation. |
| 4 Capitol Hall Report PDFs | District 2 index, named series, district, month and year on the original | Observation |
| 3 other Senate PDFs | Official author or office, content and listing, issue year from dated listing and filename | Observation |

For HD36 ordinals 2, 7, 11, 12 and 13, the printed issue date differs from the filename. The title uses the printed date. None gets a historic availability date. The 2019 HTML item and the caucus release without a verified individual owner remain held.

Run the local PostgreSQL rehearsal with `node --import tsx scripts/deploy-stage12.ts --rehearse-publications` after migrations. Repetition must insert zero further records. The test verifies the strict as-of boundary and checks that the 56 publications for returning members are also visible to both the projected profile and forecast readers. Harless remains with his historical identity. The primary workflow repeats these checks after commit.

To find open source decisions while retaining the historical queue, use the original hold ordinal, URL and listing hash. Never use URL alone as proof of ownership.

```sql
SELECT q.review->>'reason' AS reason, count(*) AS remaining
FROM evidence_review_queue q
WHERE q.jurisdiction='us-tx' AND q.snapshot='20261228' AND q.category='holds'
AND NOT EXISTS (
  SELECT FROM evidence_items e
  JOIN source_documents d ON d.id=e.source_document_id
  JOIN jurisdictions j ON j.id=d.jurisdiction_id AND j.slug=q.jurisdiction
  WHERE e.metadata->>'holdSnapshot'=q.snapshot AND e.metadata->>'holdOrdinal'=q.ordinal::text
    AND d.source_url=q.review->>'url'
    AND e.metadata->>'discoverySha256'=q.review->>'discoverySha256'
    AND e.membership_id IS NOT NULL AND coalesce(e.metadata->>'ownershipHold','false')<>'true'
)
GROUP BY 1 ORDER BY 2 DESC;
```

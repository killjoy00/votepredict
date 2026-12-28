# Minnesota evidence review, stages 1 and 2

Baseline `0277cb3c`. The changes affect Minnesota source collection, member and bill views, API results and the read-only Quick, Shadow and Deep evidence interfaces. No change to scoring, migrations or deployment.

## Historical coverage

Counts below use exclusive UTC midnight. The vote totals are ballots, measured across all Minnesota members in a read-only, rolled-back database transaction. Finance totals are receipts across the projected 201-member roster. A committee can have several years and reporting categories.

| Cutoff | House votes | Senate votes | Total votes | Finance receipts | Members with finance |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2023-04-01 | 30,411 | 29,241 | 59,652 | 79 | 79 |
| 2024-04-01 | 117,215 | 73,972 | 191,187 | 295 | 119 |
| 2025-04-01 | 170,939 | 97,699 | 268,638 | 758 | 141 |

Of 371,885 stored ballots, 281,934 occurred before April 1, 2025. Ingestion clocks previously excluded all 281,934. Of the 13,296 still held at that cutoff, 1,601 are committee ballots outside the daily journal rule, 4,971 Senate and 503 House ballots have a later verified availability bound, and 6,221 House ballots lack a matching day, page and tally with the required source identity. No fuzzy page or tally matching is allowed.

The [Legislature's journal publication guidance](https://www.leg.mn.gov/leg/faq/faq?subject=6) supports a conservative public-by bound. The reader takes the later of the original file modification time and the end of a documented later sitting in Minnesota. It keeps ingestion and observation separate. For the Senate, a zero-byte database copy requires a second original with the exact URL, session, chamber and verified hash. For the House, the official vote detail must match the bill and the daily journal must contain the page and both counts. Unsupported cases retain the latest of the source, event and ballot clocks.

Replayed 393 journal originals and two subsequent sitting witnesses with `python scripts/verify-mn-daily-journals.py`. One misleading March 8 filename contained the March 7 non-sitting notice. The March 8 votes use the separate 32nd-day journal. A February 12 page without an HTML title was checked against the printed heading.

Historical finance uses four archived CFB releases with separate original hashes and capture times. Transaction dates and a filing year alone cannot establish public availability. The archive is a conservative latest-known publication bound, so earlier filings without a dated public copy stay held. A truncated March 2025 download was excluded. Replay with `python scripts/collect-mn-historical-cfb.py /path/to/cache`. The current bridge resolves 201 distinct registrations and exposes 201 contribution, 201 campaign expenditure and 133 nonzero independent expenditure summaries. Independent activity is attributed to its target, without treating it as the candidate's spending.

## House amendments

Matched the nine pilot questions to the official PDF hash, page, posted date, minutes and LRL IDs. H4449A2 and H4449A3 belong to Patti Anderson (15610). Seven overlapping rolls matched on all 102 recorded choices. Two minutes-confirmed rolls add 31 binary choices. The combined 177 rolls contain 2,822 unique ballots, including all 2,791 from the newer archive. The disagreement over Hicks's attendance and abstention has no binary assignment. The pilot retains motion and amendment meaning. The projected roster has 5,907 current receipts, including 2,267 of the committee ballots, with zero missing availability dates. Its former 105 undated amendment entries no longer form a parallel list.

## Safety checks

The adversarial PostgreSQL fixtures use UTC and America/Chicago. A ballot or event available at 02:00 UTC on April 1 is absent at April 1 midnight and at exact equality. A Minnesota legislator attached to a Texas chamber and session yields no page records or batch result. Foreign bills and mismatched documents cannot qualify. The regression compares the full fixture's keys and contents through the profile, API projection, Quick, Shadow and Deep. Re-run with `node --import tsx --test tests/minnesota-stage2-historical.test.ts` against migrated local PostgreSQL 18.

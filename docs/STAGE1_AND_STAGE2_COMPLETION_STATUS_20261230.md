# Minnesota and Texas evidence closeout

Updated January 1, 2027. This report distinguishes the production snapshot from [PR #2035](https://github.com/killjoy00/votepredict/pull/2035). Apply the [jurisdiction workflow](JURISDICTION_WORKFLOW.md) to each state separately.

| State | Stage 1 collection | Stage 2 wiring |
| --- | --- | --- |
| Minnesota | Four December 30 families, three verified campaign identities and 4,547 additional bill records. See the bill-level gaps below. | 37,934 person receipts in production. The follow-up adds 4,550 records to the separate local admission and shared readers. |
| Texas | Seven December 30 families. All 46 flagged seats have a statement or questionnaire in the reviewed sources. | 175,467 person records and 132,337 documents in production. The follow-up adds 43 records to local admission and readers. |

The [manual workflow](https://github.com/killjoy00/votepredict/actions/runs/53012672605) on [#2034](https://github.com/killjoy00/votepredict/pull/2034) completed the 20261230 import. A separate read-only inspection of Neon found migration 0046 and all 345,738 rows. 89R HB10 had two texts, one analysis and two fiscal notes after June 2, 2025 and none on April 1. Member samples used Bryan Hughes (5544) and Patty Acomb (15513). The SF73 comparison ran on the ninth and tenth 2023 engrossments retrieved from storage. Both text hashes matched and the comparison returned 244 sections in reduced-detail mode. Hughes had 1,657 committee records and Acomb had 292. These checks do not establish the deployed app revision.

The 20270101 follow-up collected December 31 and January 1 is **repository and disposable PostgreSQL only**. No new production admission, migration, deployment, prompt change or prediction was authorized. The manual 20261230 workflow still addresses the original vintage only. Merging this change leaves production data unchanged.

## Follow-up collection and scope

The [voted-bill list](../data/evidence/closeout/mn-voted-bills.json) contains 886 Minnesota session and identifier pairs from the vote ledger, including SR33. Adding verified House committee sources gives 1,832 distinct pairs. At least one new source matched 1,425 pairs. Of the 886 original vote-ledger pairs, 516 have a match. The table shows **distinct bills / records**. A bill may appear in multiple columns and have several versions. The remaining 407 pairs have no verified match in these three families.

| Legislative session | Voted pairs | House summaries | House testimony excerpts | Fiscal notes |
| --- | ---: | ---: | ---: | ---: |
| 2021-2022 | 867 | 639 / 1044 | 617 / 1005 | 136 / 180 |
| 2023-2024 | 456 | 289 / 620 | 264 / 459 | 88 / 129 |
| 2025-2026 | 509 | 367 / 606 | 295 / 396 | 88 / 108 |
| Total | 1,832 | 1,295 / 2,270 | 1,176 / 1,860 | 312 / 417 |

The [coverage file](../data/evidence/closeout/coverage.json) lists each unmatched bill per family. Unverified means no accepted source in this pass. It cannot establish that a document was never issued. Bill numbers restart each session. No evidence was transferred across companions.

- [House Research](https://www.house.mn.gov/hrd/billsum.aspx?ls=94) records require a matching session directory, detail page and printed PDF identifier. The receipt links to the full original. Five missing links and twelve header or session mismatches are held.
- [House minutes](https://www.house.mn.gov/Committees/Minutes/List/94) supply excerpts under explicit testimony headings near a single bill reference. They are not a witness census or evidence of a member's position. The separate [508 calendar leads](../data/evidence/closeout/testifier-documents.json) include sign-in sheets and requests. They cannot establish attendance and are excluded from the readers.
- The [LBO search](https://mn.gov/mmbapps/fnsearchlbo/) did not return usable results. Search markers and the legacy 198 bills with search context contributed zero documents. [House calendars](https://www.house.mn.gov/schedules/03052025) provided 394 fiscal notes. The [old Senate calendar](https://github.com/killjoy00/votepredict/actions/runs/53082958593) redirected to a new domain, and the [new calendar sample](https://github.com/killjoy00/votepredict/actions/runs/53150062418) returned no document links. We [fetched](https://github.com/killjoy00/votepredict/actions/runs/53150353204) all [110 indexed Senate committee PDFs](../data/evidence/closeout/senate-candidates.json) in our candidate list directly. We accepted 23 more fiscal notes, including [SF73 ninth engrossment](https://assets.mnsenate.gov/committees/2023-2024/1007_Committee_on_Finance/Fin_20230425_SF73_9E-Fiscal-Note.pdf). Each accepted note has a unique fingerprint and a printed bill and session matching the scope. Preliminary and revised versions retain their labels. Search coverage remains incomplete.
- The [2022 official ballot file](https://electionresultsfiles.sos.mn.gov/20221108/cand.txt) and the Legislative Reference Library histories for [Tama Theis](https://www.lrl.mn.gov/legdb/fulldetail?ID=15424), [Kari Rehrauer](https://www.lrl.mn.gov/legdb/fulldetail?ID=15640) and [Tom Dippel](https://www.lrl.mn.gov/legdb/fulldetail?ID=15628) establish candidacies for Senate districts 14, 35 and 41. The three original scorecard rows stay unmodified. They confer no Senate service.
- The [new member receipts](../data/evidence/closeout/members.json) include one signed [89R House journal](https://journals.house.texas.gov/HJRNL/89R/HTML/89RDAY51FINAL.HTM) statement per 36 previously uncovered Texas members. Each matches a unique printed signer, roster district, record number and journal hash. These statements describe intent and never correct a ledger vote. Six additional campaign statements and one questionnaire complete the 43 new subjects. TX-H-080, TX-H-128 and TX-H-132 remain seat-only. TX-H-021, TX-H-063 and TX-H-150 already had questionnaires and were not counted twice. At the January 2 test cutoff 174 of the 178 filled seats have a statement and four have questionnaire coverage only. A signed statement of voting intent does not establish a policy position.

## Follow-up storage and readback

[Admission](../src/evidence/stage2-followup-admission.ts) uses state-scoped source documents and context-only evidence items. Every item has a deterministic key and a person, 90R projected seat or session-specific bill subject. No memberships, inferred choices, inferred dates or model weight are added. It leaves membership and bill foreign keys empty so no member stance or automatic model input is created. The [reader](../src/evidence/stage2-followup.ts) checks reviewed identity, original hash and the latest required capture. Each record reports contextSource as db or bundle. Database corrections to reviewed text and withdrawals take effect after that state is admitted. A rejection propagates. The December 28 frozen projection and December 30 receipt counts stay fixed.

The comparison dashboard, member readers, Quick, Shadow and Deep share the new records. Bill context stays outside member totals and pagination. No prompt consumes stored evidence. Any Stage 3 proposal requires owner approval and prospective evaluation with a frozen baseline, pre-vote cutoffs, outcomes scored once against official votes, calibration and error comparisons by state, chamber and member cohort.

To review a fresh collection, run [collect-closeout.py](../scripts/collect-closeout.py) once for each source mode (tx, campaign, ligon, districts, summaries, detail, additional, minutes, remaining, attachments and senate) with Python 3, requests, Beautiful Soup and pdftotext. Inspect errors and original links. Run [review-closeout.py](../scripts/review-closeout.py) from the repository root in a separate checkout. Fresh sources and clocks create a new snapshot. The checked-in [bill receipts](../data/evidence/closeout/bills.json) contain a gzip payload encoded as base64 with SHA-256 of the uncompressed JSON. They contain document references and excerpts, not full PDFs. The optional fiscal mode checks the LBO search separately and fails when blocked.

## What enters the readers

| Collection | Eligible evidence or explicit hold |
| --- | --- |
| MN 1 | 22 recovered PDFs and 117 additional HTML rolls contribute 2,289 ballots after overlap checks. The 3,601 ballots from posted PDFs are stored with them, because 672 for projected members were added after the 20261228 projection. |
| MN 2 | 1,769 rolls in 2021–24 contribute 29,148 ballots. Five more rolls repeat a joint meeting listed under a second meeting ID. |
| MN 3 | 1,786 committee assignments and 65 leadership records. |
| MN 4 | 1,045 of 1,485 scorecards and endorsements link to an LRL person. One is a misspelled name confirmed by its LRL record. |
| TX 1 | 92,977 historical bill versions across 48,618 session and bill pairs. |
| TX 2 | 5,017 committee rolls with 46,843 senator ballots. |
| TX 3 | 2,710 unanimous rolls yield 83,994 derived ballots. 298 explicit references yield 330 previous-roll ballots, including one non-passage ballot. 990 holds yield zero. |
| TX 4 | 87R has 3,497 hearings and 44,427 entries. 88R has 3,880 and 60,763. 89R has 3,870 and 52,946. The 43 gambling hearings are a subset of the 11,247 hearings and 158,136 entries. |
| TX 5 | 17,641 analyses and 21,719 fiscal notes on 11,373 bills. |
| TX 6 | 432 direct expenditures, 1,833 notices and one additional SPAC record. 41,992 individual PAC purpose filings are separate context. |
| TX 7 | 39 net new official statements and three linked questionnaires from the six-candidate pilot. |

The two [Minnesota](../data/evidence/mn-stage1-inventory-20261230.json) and [Texas](../data/texas/stage1-inventory-20261225.json) inventories retain the original collection dates, branch labels and source caveats. Counts above measure different units. The 345,738 rows in `stage2_receipts` exclude the witness lists, the pre-existing Texas vote ledger and computed summaries.

## How to verify the wiring

- [Migration 0046](../migrations/0046_stage2_receipts.sql) and [admission](../src/evidence/stage2-admission.ts) bind receipts to state, vintage, person or session and bill, original, key and availability clock. Admission runs inside a caller-owned transaction. A replay checks existing contents. The [reader](../src/evidence/stage2-receipts.ts) returns the stored rows, including any correction, once a state's receipts are admitted. It uses the reviewed bundle only when the table is missing or empty, or the database does not answer, and reports which. Other database errors reach the caller. The older [projection reader](../src/evidence/stored-projection.ts) is different: it is a frozen review and serves only rows that match the bundle.
- [Minnesota](../src/evidence/minnesota-unified-evidence.ts) and [Texas](../src/sources/texas/unified-evidence.ts) share their member records with the [runtime adapters](../src/forecasting/unified-evidence-runtime.ts). Check the same subject and cutoff through the profile, Quick, Shadow and Deep. Projections never create a service term. Texas floor supplements require `includeDerivedUnanimous`. Raw PAC filings require `includePacPurposes` and carry no stance.
- [Texas corpus admission](../src/sources/texas/corpus-admission.ts) stores parsed lists against the exact bill as context with no member or stance. [Bill readers](../src/sources/texas/stored-research.ts) serve the owner API and Deep research. Preserve registration versus testimony. Readiness must decompress zero document shards. A bill lookup should touch only the requested session shards.
- Check strict availability before the cutoff. Undated minutes, newsletters and questionnaires keep null publication dates and use capture time. Completed-session Texas documents retain null publication dates and use the session-end bound. Enrolled analyses use their printed date when it is later: 1,127 of them were printed after the session ended. One with an unreadable date uses capture time. TEC uses the receipt date and exact person. Exclude later prefiles, dispositions, roles, recovered histories and future seat winners.

## Remaining evidence limits

Minnesota retains eight quarantined and five held scans, 25 ambiguous newer minutes rolls, 159 older ones, three unresolved Lee assignments and unlinked scorecards. Texas retains three mismatched Senate reports, unavailable reports, video-only items and a limited VOTE411 sample. The Senate floor manifest splits the 990 holds into 577 sub-quorum, 412 absent-only references and one certification anomaly. Ballotpedia remains gated. Texas vacancies, 28 incoming IDs and 90R committee assignments need official updates. These are recorded limits on completeness. Do not infer identities, ballots, opinions or publication dates to fill them.

## Reproduce the gates

The completed December 28 import and its obsolete plain --rehearse and --commit commands have been retired. The separate search, review and publication checks remain. Use Node 22 and empty loopback PostgreSQL 18 databases with database creation privileges. Point both `DATABASE_URL_UNPOOLED` and `VOTEPREDICT_INTEGRATION_DATABASE_URL` at the disposable database. Run each large gate separately or on its own runner. Do not use production credentials.

```sh
npm ci --no-fund --no-audit
npm run db:migrate
TZ=UTC npm run check
TZ=America/Chicago npm test
TZ=UTC npm run test:tx-unbounded-audit
TZ=UTC npm run test:stage2-admission -- --replay
TZ=UTC node --import tsx scripts/admit-stage2-production.ts --rehearse
```

Require the full 46-migration ledger at this revision, typecheck, build, both complete test suites, cross-state SQL isolation and no failed or cancelled tests. Record every skip. The optional Minnesota original CSV check requires the pinned private fixture via `TEST_MN_PINNED_IE_ORIGINAL`. The unbounded gate must reconcile 50,850 bills, 32,369 events, 1,512,925 ledger ballots, zero outside-term ballots and all three hearing counts. It creates and drops an isolated database to avoid holding the Texas jurisdiction key against concurrent tests. The receipt gate must insert each row once, insert zero on replay, read back real SQL results and leave zero rows after rollback.

## Independent audit prompt

> Audit killjoy00/votepredict at the merged revision of #2035, recording the exact SHA and any subsequent drift on main. Work read-only except for disposable local PostgreSQL 18. Leave production, deployments, Stage 3 and serving settings untouched. Treat every completion claim as a hypothesis. Apply AGENTS.md and docs/JURISDICTION_WORKFLOW.md independently to Minnesota Stage 1, Minnesota Stage 2, Texas Stage 1 and Texas Stage 2.
>
> Reconcile #2018 through #2035 with the actual files. Derive denominators, duplicates, exclusions and hashes directly from manifests and shards for all eleven collections. Trace a reproducible sample per collection to original evidence where available. Distinguish unverified, inaccessible, ambiguous and unpublished sources. Look for material gaps in baseline member coverage beyond the December wave. Trace each eligible family from admission into working presentation and forecast readers, including identities, pagination, source links and dates. Demonstrate actual SQL reads even with fallback enabled. Inject a changed row and a wrong-state key in the disposable database.
>
> Run every gate above and report exact pass, fail, skip and cancellation counts. Try equal, earlier, later, invalid and zone-less cutoffs. Check TX-H-001 on 2025-04-01, 89R HB10 before and after June 2, 2025, and 87R HB1002 at its hearing boundary. Check unmapped members, duplicate gambling hearings, registration versus testimony, opt-in Senate provenance, non-passage rolls, all zero-ballot holds and non-stance PAC context. Reconcile Quick, Shadow and Deep against the profile at identical cutoffs. Check lazy loading, replay, rollback and unchanged Stage 3 behavior.
>
> Rebuild the Minnesota bill universe and all counts in the follow-up. Trace the three campaign links to both official sources. Check all 46 Texas gaps and the absence of vote edits, inferred terms and duplicate questionnaires. Test the follow-up once before admission and once after SQL mutation, replay, withdrawal, wrong-state injection and rollback. Verify that sign-in sheets and failed searches yield no testimony or fiscal notes. Check the 2023 SF73 ninth and tenth engrossments and confirm the original production vintage separately from the unpromoted additions. Use only bounded SQL inside BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY and end in ROLLBACK for any authorized production read.
>
> Return four independent verdicts with evidence, file and line references, reproducible defects ranked by severity, exact counts, uncertainty and the smallest fix for each blocker. Separate repository readiness, production status and remaining source gaps. Do not infer success from a green workflow alone.

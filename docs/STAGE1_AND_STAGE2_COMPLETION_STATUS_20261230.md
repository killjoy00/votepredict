# Minnesota and Texas evidence closeout

Updated January 1, 2027. This report distinguishes the production snapshot from [PR #2035](https://github.com/killjoy00/votepredict/pull/2035) and [PR #2037](https://github.com/killjoy00/votepredict/pull/2037). Apply the [jurisdiction workflow](JURISDICTION_WORKFLOW.md) to each state separately.

| State | Stage 1 collection | Stage 2 wiring |
| --- | --- | --- |
| Minnesota | Four December 30 families, three verified campaign identities and 5,344 additional bill records. See the bill-level gaps below. | 37,934 person receipts in production. The follow-up adds 5,347 records to the separate local admission and shared readers. |
| Texas | Seven December 30 families. All 46 flagged seats have a statement or questionnaire in the reviewed sources. | 175,467 person records and 132,337 documents in production. The follow-up adds 43 member records, 50 prefile texts and 677 PDF amendment documents to local admission and readers. |

The [manual workflow](https://github.com/killjoy00/votepredict/actions/runs/53012672605) on [#2034](https://github.com/killjoy00/votepredict/pull/2034) completed the 20261230 import. A separate read-only inspection of Neon found migration 0046 and all 345,738 rows. 89R HB10 had two texts, one analysis and two fiscal notes after June 2, 2025 and none on April 1. Member samples used Bryan Hughes (5544) and Patty Acomb (15513). The SF73 comparison ran on the ninth and tenth 2023 engrossments retrieved from storage. Both text hashes matched and the comparison returned 244 sections in reduced-detail mode. Hughes had 1,657 committee records and Acomb had 292. These checks do not establish the deployed app revision.

The 20270101 follow-up collected December 31 and January 1 is **repository and disposable PostgreSQL only**. No new production admission, migration, deployment, prompt change or prediction was authorized. The manual 20261230 workflow still addresses the original vintage only. Merging this change leaves production data unchanged.

## Follow-up collection and scope

### Minnesota

The [vote ledger](../data/evidence/closeout/mn-voted-bills.json) has 886 session and bill pairs. Adding verified House committee sources gives 1,832, including the Senate resolution SR33. The [first pass](../data/evidence/closeout/coverage.json) found 4,547 records for 1,425 pairs. The [expanded inventory](../data/evidence/closeout/coverage-expanded.json) records three different measures.

| Scope | Records | Distinct pairs | Unmatched | Of the original 886 |
| --- | ---: | ---: | ---: | ---: |
| House Research summaries, House minutes testimony and fiscal notes | 4,654 | 1,452 | 380 | 541 |
| Also Senate Counsel summaries and separately identified House written submissions | 4,937 | 1,615 | 217 | 703 |
| Also links and opening excerpts from the original introductions | 5,344 | 1,832 | 0 | 886 |

Of the 380 unresolved pairs in the original three families, 306 are Senate files, 73 are House files and one is a Senate resolution. A missing match cannot establish whether that type of record exists. The 407 verified introductions cover the original gaps. Other newly collected documents overlap 190 of them. An introduction establishes its own wording only. It cannot establish which version came to a vote.

Each cell below counts distinct pairs / records. Different families can cover the same pair.

| Session | Voted | House summaries | House minutes | Fiscal notes | Senate summaries | Written submissions | Introductions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2021-2022 | 867 | 639 / 1,047 | 618 / 1,006 | 144 / 193 | 35 / 35 | 2 / 2 | 156 / 156 |
| 2023-2024 | 456 | 289 / 624 | 265 / 460 | 104 / 176 | 131 / 131 | 1 / 3 | 137 / 137 |
| 2025-2026 | 509 | 367 / 608 | 307 / 414 | 92 / 126 | 112 / 112 | 0 / 0 | 114 / 114 |
| Total | 1,832 | 1,295 / 2,279 | 1,190 / 1,880 | 340 / 495 | 278 / 278 | 3 / 5 | 407 / 407 |

- [House Research](https://www.house.mn.gov/hrd/billsum.aspx?ls=94) added nine comparison summaries with a matching detail page, session directory and printed House File or Senate File. Comparisons stay with the indexed file. Five unavailable links and three other unverified documents remain excluded.
- [House minutes](https://www.house.mn.gov/Committees/Minutes/List/94) added 20 excerpts, including explicit sentences that repeat a bill number under the named testifier heading. The five written submissions require one unambiguous bill on the first page and matching minutes. A letter labeled HF2680 but printed HF2860 was excluded. The [508 calendar leads](../data/evidence/closeout/testifier-documents.json) include sign-in sheets and requests. No registration, submission or excerpt creates a member position.
- Of 495 distinct fiscal notes, 394 came from the House, 23 from the earlier Senate pass, 47 more from [Senate daily agenda attachments](https://www.mnsenate.gov/api/schedule/daily?date=20250402), and 31 from the LBO [2023-24](https://www.lbo.mn.gov/fn/revisedfiscalnotes2023-2024.html) and [2025-26](https://www.lbo.mn.gov/fn/revisedfiscalnotes2025-2026.html) archives of superseded originals. Sessions and bill IDs must match the printed heading. Superseded versions are labeled. The [LBO search](https://mn.gov/mmbapps/fnsearchlbo/) blocked automated retrieval. All 30 in-scope older archive links returned 404 on recheck. The 198 legacy search markers contribute zero notes.
- The [Senate Counsel index](https://www.mnsenate.gov/api/billsummary/bill/2025/0) supplied 285 candidate PDFs across six yearly queries. Two were unavailable, four failed verification and one repeated a file. The 2021 query returned no rows. For each introduction, the regular-session URL, year, bill number and heading must agree, including [HF475](https://www.revisor.mn.gov/bills/94/2025/0/HF/475/versions/0/) and the [Senate original of SR33](https://www.mnsenate.gov/resolutions/display_resolution.html?ls=94&bill_type=SR&bill_number=0033&ss_number=0&ss_year=2025).

### Texas

The [Texas reconciliation](../data/evidence/closeout/texas-language.json) compares filenames, versions and listing digests from the public TLO billtext HTML and PDF directories on January 1. It covers 86R through 89R, nine special sessions and 90R prefiling. A listing comparison cannot detect an in-place revision of an old file with the same name.

- The 13 historical HTML directories matched all 92,977 stored versions. The [50 new introduced texts](../data/evidence/closeout/texas-prefiles.json) bring 90R to 2,293 of 2,293. They enter search and detail after both filing-report and document capture. No new author identities are assigned. The dashboard now shows prefile text.
- The PDF directories contain 677 additional Senate amendment documents (suffix A), all for existing bill IDs. These have a separate lazy index, original hashes, capture clocks and extracted text. The official PDF controls wording, formatting and amendatory marks. The extraction can omit image pages and misread spaces, symbols and tables. All 677 came from the [official FTP collection](https://github.com/killjoy00/votepredict/actions/runs/53209204136). Of those, [437 also matched the web PDF byte for byte](https://github.com/killjoy00/votepredict/actions/runs/53210267065). The other 240 web checks timed out. The [two image-based budget covers](https://github.com/killjoy00/votepredict/actions/runs/53210590403) were separately verified against the original hash, printed bill ID and PDF title. 87R HB413 introduced is HTML-only. Across both formats there are 95,947 distinct published file identifiers. These counts exclude separate amendment motions, analyses, fiscal notes and future publications.
- Texas uses HJ, HC, SJ and SC in filenames. Both the full resolution identifier and abbreviated archive identifier now retrieve matching documents without changing stored keys. The historical text set covers 48,604 of 48,607 history IDs plus 14 IDs outside the history index. Three filings lack text in either directory. The TLO pages for [873 SB56](https://capitol.texas.gov/BillLookup/Text.aspx?LegSess=873&Bill=SB56) and [873 SJR13](https://capitol.texas.gov/BillLookup/Text.aspx?LegSess=873&Bill=SJR13) explicitly report unavailable text. The [891 SB18](https://capitol.texas.gov/BillLookup/Text.aspx?LegSess=891&Bill=SB18) request redirected to the home page. No text was inferred. The vote source also has an unmatched 87R SB3252 identifier outside the history index. All 5,017 Senate committee report IDs match stored text.
- The [new member receipts](../data/evidence/closeout/members.json) include one signed [89R House journal](https://journals.house.texas.gov/HJRNL/89R/HTML/89RDAY51FINAL.HTM) statement per 36 previously uncovered Texas members. Each matches a unique printed signer, roster district, record number and journal hash. These statements describe intent and never correct a ledger vote. Six additional campaign statements and one questionnaire complete the 43 new subjects. TX-H-080, TX-H-128 and TX-H-132 remain seat-only. TX-H-021, TX-H-063 and TX-H-150 already had questionnaires and were not counted twice. At the January 2 test cutoff 174 of the 178 filled seats have a statement and four have questionnaire coverage only. A signed statement of voting intent does not establish a policy position.

## Follow-up storage and readback

[Admission](../src/evidence/stage2-followup-admission.ts) uses state-scoped source documents and context-only evidence items. Every item has a deterministic key and a person, 90R projected seat or session-specific bill subject. No memberships, inferred choices, inferred dates or model weight are added. It leaves membership and bill foreign keys empty so no member stance or automatic model input is created. The [reader](../src/evidence/stage2-followup.ts) checks reviewed identity, original hash and the latest required capture. Each record reports contextSource as db or bundle. Database corrections to reviewed text and withdrawals take effect after that state is admitted. A rejection propagates. The December 28 frozen projection and December 30 receipt counts stay fixed.

Minnesota bill contexts reach the comparison dashboard and the shared runtime adapters. Texas 90R introductions and completed-session amendment packets are available in bill detail and Stage 2 Deep research. Neither is a member record. Texas prefiles require the filing and text capture checks. Amendments require all applicable observation clocks. Bill context stays outside member totals and pagination. No prompt consumes stored evidence. Any Stage 3 proposal requires owner approval and prospective evaluation with a frozen baseline, pre-vote cutoffs, outcomes scored once against official votes, calibration and error comparisons by state, chamber and member cohort.

To review a fresh collection, run [collect-closeout.py](../scripts/collect-closeout.py) once for each source mode (tx, campaign, ligon, districts, summaries, detail, additional, minutes, remaining, attachments and senate) with Python 3, requests, Beautiful Soup and pdftotext. Inspect errors and original links. Run [review-closeout.py](../scripts/review-closeout.py) from the repository root in a separate checkout. Fresh sources and clocks create a new snapshot. The checked-in [bill receipts](../data/evidence/closeout/bills.json) contain a gzip payload encoded as base64 with SHA-256 of the uncompressed JSON. They contain document references and excerpts, not full PDFs. The optional fiscal mode checks the LBO search separately and fails when blocked.

For the supplement, use [collect-bill-supplement.py](../scripts/collect-bill-supplement.py) with mn and tx separately. Install Poppler and Tesseract with English recognition data for the PDF checks. Keep the baseline minute and summary extracts in collected/. Inspect errors, compare listing hashes, and run [review-mn-supplement.py](../scripts/review-mn-supplement.py) and [review-texas-language.py](../scripts/review-texas-language.py) in a separate checkout. A fresh run changes observation clocks. The [Minnesota supplement](../data/evidence/closeout/bill-supplement.json) uses the same archive format as the original. Texas PDF text is stored in individually hashed gzip shards. All additions use the independent follow-up admission. The historical canonical corpus and the protected receipt workflow retain their original counts.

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

> Audit killjoy00/votepredict at the merged revision of #2037, recording the exact SHA and any subsequent drift on main. Work read-only except for disposable local PostgreSQL 18. Leave production, deployments, Stage 3 and serving settings untouched. Treat every completion claim as a hypothesis. Apply AGENTS.md and docs/JURISDICTION_WORKFLOW.md independently to Minnesota Stage 1, Minnesota Stage 2, Texas Stage 1 and Texas Stage 2.
>
> Reconcile #2018 through #2037 with the actual files. Derive denominators, duplicates, exclusions and hashes directly from manifests and shards for all eleven collections. Trace a reproducible sample per collection to original evidence where available. Distinguish unverified, inaccessible, ambiguous and unpublished sources. Look for material gaps in baseline member coverage beyond the December wave. Trace each eligible family from admission into working presentation and forecast readers, including identities, pagination, source links and dates. Demonstrate actual SQL reads even with fallback enabled. Inject a changed row and a wrong-state key in the disposable database.
>
> Run every gate above and report exact pass, fail, skip and cancellation counts. Try equal, earlier, later, invalid and zone-less cutoffs. Check TX-H-001 on 2025-04-01, 89R HB10 before and after June 2, 2025, and 87R HB1002 at its hearing boundary. Check unmapped members, duplicate gambling hearings, registration versus testimony, opt-in Senate provenance, non-passage rolls, all zero-ballot holds and non-stance PAC context. Reconcile Quick, Shadow and Deep against the profile at identical cutoffs. Check lazy loading, replay, rollback and unchanged Stage 3 behavior.
>
> Rebuild the Minnesota bill universe and all counts in the follow-up. Trace the three campaign links to both official sources. Check all 46 Texas gaps and the absence of vote edits, inferred terms and duplicate questionnaires. Test the follow-up once before admission and once after SQL mutation, replay, withdrawal, wrong-state injection and rollback. Verify that sign-in sheets and failed searches yield no testimony or fiscal notes. Check the 2023 SF73 ninth and tenth engrossments and confirm the original production vintage separately from the unpromoted additions. Use only bounded SQL inside BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY and end in ROLLBACK for any authorized production read.
>
> Rebuild both the original and expanded coverage sets. Require the three original Minnesota families to stand on their own. Check the separate 380 and 217 gaps, superseded notes, PDF headings, introductions, companion mismatches, SR33 and the absence of inferred testimony. Compare fresh TLO directory listings to all 14 sessions. Independently verify resolution aliases and all versions for HJR1 in both SQL and fallback. Trace each new 90R text to its dated report and official original. Check identical display and research text for HJR95 before and after a disposable SQL withdrawal. Verify the A packets separately, check the budget PDF and distinguish missing publications from uncollected files. Test withdrawal and equality at the later capture clock.
>
> Return four independent verdicts with evidence, file and line references, reproducible defects ranked by severity, exact counts, uncertainty and the smallest fix for each blocker. Separate repository readiness, production status and remaining source gaps. Do not infer success from a green workflow alone.

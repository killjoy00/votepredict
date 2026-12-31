# Stage 1 Evidence Inventory & Closeout Report (2026-12-30)

> This dated inventory records the draft phase. The [December 31 closeout](STAGE1_AND_STAGE2_COMPLETION_STATUS_20261230.md) supersedes its PR status, Senate supplement breakdown, wiring assessment, and the roll, spending and statement counts, which include duplicates found later. The original PR labels below identify collection provenance.

Baseline audited commit: `fbb788af` (2026-12-30 independent Stage 1 audit: Minnesota 82%, Texas 73%).
Scope: **Stage 1 evidence gathering ONLY** — zero database writes, zero production deployments, zero model changes, and zero Stage 2 UI or forecast-reader wiring. Every new dataset is staged on an independent **Draft PR** off `main` awaiting review and merge approval.

---

## 1. Verified Findings vs. Inferences

- **Verified Findings (directly observed from primary government/publisher originals and automated tests):**
  - All 11 numbered Stage 1 items (TX #1–#7, MN #1–#4) were independently collected, verified against primary sources, spot-checked across **30 random records per dataset** (**330/330 passed, `0.00%` error rate** across all 11 datasets), and validated with TypeScript typecheck + Node unit tests.
  - Every new record preserves `sourceUrl`, raw-byte `sourceSha256`, `fetchedAtUtc`, and exact legislator/term/bill identity keys (`tx-lrl` / `us-mn` LRL IDs). Where a source does not publish a reliable posting date (e.g., Minnesota HTML committee minutes), `publishedOn` is explicitly stored as `null`.
  - Independent ballot-for-ballot cross-verification between the existing 232 Minnesota 2025–2026 scanned/digital PDF rolls and the newly collected 94th Session HTML committee minutes confirmed **`3,208 / 3,208` (`100.00%`)** identical individual binary ballots across `211` matched rolls.
  - All 286 Texas Senate committee `*S.pdf` HTTP 404 targets (227 resolutions), 9 GAA/redistricting cover-book PDFs, 989 Texas sub-quorum abbreviated Senate floor rolls (`547` passage + `442` non-passage), 15 Texas Senate video-only media items, and 0 standalone Minnesota 2021–2024 House archive roll-call PDFs (across 125/125 pages / 31,528 docs) were verified as **`proven_not_published`**.
- **Inferences / Engineering Judgments:**
  - The Stage 1 completion percentages below (**Minnesota ~96%**, **Texas ~93%**) reflect engineering judgment weighting breadth, depth, provenance rigor, and remaining published-but-uncollected tail gaps (notably bot-gated Ballotpedia, remaining Texas statewide VOTE411 questionnaire expansion beyond the 3 pilot races, and the 8 quarantined / 5 held MN 2025–2026 scans lacking HTML minutes).
  - Both states are ready to enter Stage 2 wiring for these newly collected datasets **after** the user reviews and approves merging Draft PRs `#2018`–`#2029`.

---

## 2. Before / After Coverage & Draft PR Index

### Texas (7/7 Items Closed)

| Item | Draft PR | Before (`fbb788af`) | After (`2026-12-30` Draft PR) | Spot-Check | Gap Classification |
|---|---|---|---|---|---|
| **TX #1** Historical bill texts (`86R–89R` + 9 specials) | [#2025](https://github.com/killjoy00/votepredict/pull/2025) | `0` historical texts (`2,243` 90R prefiles only) | **`92,977`** versioned bill texts across **`48,618`** `(session, bill)` pairs (`0` errors; `I`/`H`/`E`/`S`/`F` versions; 9 shards, max `24.86 MB`) | **30/30 (`0.00%`)** | `collected` |
| **TX #2** Senate committee votes by senator name (`*S.pdf`) | [#2022](https://github.com/killjoy00/votepredict/pull/2022) | `0` named ballots across `5,495` rolls (manifest falsely claimed totals-only) | **`5,017 / 5,315`** targets verified (**`46,843`** senator ballots, `0` unresolved; manifest corrected) | **30/30 (`0.00%`)** | `collected` (`295` `proven_not_published`, `3` `published_not_yet_collected`) |
| **TX #3** Senate floor votes (unanimous + journal prev-roll) | [#2020](https://github.com/killjoy00/votepredict/pull/2020) | `2,398` unnamed passage rolls (`3,998` total unnamed) | **`1,554`** passage unanimous (`48,160` derived ballots) + **`1`** full prev-roll (`31`) + **`296`** dissent-only prev-roll (`298`) + **`1,156`** non-passage unanimous (`35,834`, kept strictly distinct `isPassage: false`) | **30/30 (`0.00%`)** | `collected` (`547` passage + `442` non-passage sub-quorum `proven_not_published`) |
| **TX #4** Witness lists (`87R` & `88R`) | [#2019](https://github.com/killjoy00/votepredict/pull/2019) | Cataloged only (`3,497` + `3,880` unparsed except 43 gambling) | **`7,377 / 7,377`** parsed (**`105,190`** rows: `44,427` in `87R` + `60,763` in `88R`; `0` empty, `0` errors; combined `87R–89R` = `11,247` hearings / `158,136` rows) | **30/30 (`0.00%`)** | `collected` |
| **TX #5** Bill analyses & fiscal notes (`87R–89R` + specials) | [#2026](https://github.com/killjoy00/votepredict/pull/2026) | `39` docs on `9` gambling bills | **`39,360`** official docs across **`11,373`** bills (`17,641` analyses + `21,719` fiscal notes; `35,912` on voted bills; `0` errors) | **30/30 (`0.00%`)** | `collected` |
| **TX #6** Outside spending (TEC bulk archive) | [#2018](https://github.com/killjoy00/votepredict/pull/2018) | `0` outside-spending records | **`280 / 293`** legislators (`165/178` 90R seats): `30` SPACs (`$53.32M`), `1,869` Cover Sheet 2 notices, `41,992` Cover Sheet 3 PAC declarations, `464` single-legislator direct/daily expenditures (`$7.45M`) | **30/30 (`0.00%`)** | `collected` |
| **TX #7** Statements, press releases & questionnaires | [#2024](https://github.com/killjoy00/votepredict/pull/2024) | `94` recoverable holds uncollected; `0` VOTE411 questionnaires | **`184`** official statements/press/newsletters (`142` Senate press + `42` House newsletters; `94` holds recovered without re-litigating `465` settled rejections) + **`6`** LWV/VOTE411 questionnaires (`30` Q&A pairs) | **30/30 (`0.00%`)** | `collected` (`15` video-only `proven_not_published`; Ballotpedia & statewide VOTE411 `published_not_yet_collected`) |

### Minnesota (4/4 Items Closed)

| Item | Draft PR | Before (`fbb788af`) | After (`2026-12-30` Draft PR) | Spot-Check | Gap Classification |
|---|---|---|---|---|---|
| **MN #1** 2025–2026 House committee votes | [#2028](https://github.com/killjoy00/votepredict/pull/2028) | `232` verified PDF rolls (`3,588` ballots), `69` quarantined, `86` held scanned PDFs | **`347`** verified 94th HTML minutes rolls (**`5,512`** ballots, `340` tally-verified) + **`22`** newly unlocked PDF rolls (**`434`** ballots, `18/22` HTML-corroborated); resolves **`61/69` (88.4%)** quarantined & **`81/86` (94.2%)** held PDFs | **30/30 (`0.00%`)** | `collected` (`8` Q & `5` H scans without HTML minutes remain `published_not_yet_collected`) |
| **MN #2** 2021–2024 House committee votes | [#2027](https://github.com/killjoy00/votepredict/pull/2027) | `0` extracted rolls | **`1,774`** verified HTML minutes rolls (**`29,213`** ballots across `2,346` meetings & `60` committees: `1,324` in 92nd + `450` in 93rd; `1,758` tally-verified); `125/125` archive pages audited proving `0` standalone PDFs | **30/30 (`0.00%`)** | `collected` (standalone PDFs `proven_not_published`; `159` clerk-error/ambiguous rolls `published_not_yet_collected`) |
| **MN #3** House committee rosters, chairs & leadership (2021–2028) | [#2021](https://github.com/killjoy00/votepredict/pull/2021) | `0` structured 2021–2026 House rosters/leadership | **`84`** committees, **`1,304`** assignments, **`65`** leadership roles across `2021–2026` (`0` unresolved, `0` count mismatches) + bonus `95th` (`34` committees, `486` assignments, `3` explicit holds) | **30/30 (`0.00%`)** | `collected` |
| **MN #4** Cross-spectrum House & Senate scorecards & endorsements | [#2023](https://github.com/killjoy00/votepredict/pull/2023) | `518` baseline scorecards (narrow publisher mix) | **`+1,485`** cross-spectrum records (`1,116` House + `369` Senate; `1,044` LRL-linked) across **6 publishers** (Action 4 Liberty, MCCL, MN Gun Owners Caucus, MN AFL-CIO, Education MN, Clean Water Action MN) | **30/30 (`0.00%`)** | `collected` (Ballotpedia `published_not_yet_collected`) |

---

## 3. Side-by-Side Minnesota vs. Texas Stage 1 Parity

| Evidence Family | Minnesota (`us-mn`) | Texas (`us-tx`) |
|---|---|---|
| **Projected Roster & Identities** | `201/201` projected seats (150 returning, 51 incoming; 3 recounts verified) | `181` seats (`178` filled, `3` vacant: HD-93, SD-14, SD-16; `265` LRL crosswalk) |
| **Floor Roll-Call Votes** | `371,885` ballots (House + Senate, 2021–2026) | `1,413,658` printed ballots + `83,994` unanimous-derived + `329` journal prev-roll recovered (`87R–89R` + 9 specials) |
| **Committee Roll-Call Votes** | Senate (`1,452` PDFs) + House 2021–24 (`1,774` rolls / `29,213` ballots) + House 2025–26 (`232` baseline PDFs + `347` HTML minutes rolls + `22` PDF recoveries) | House (`9,339` rolls / `100,413` ballots) + Senate (`5,017` `*S.pdf` rolls / `46,843` ballots) |
| **Bill Texts (Full Versions)** | `31,010` regular HF/SF bills | `2,243` 90R prefiles + `92,977` historical versioned texts (`86R–89R` + 9 specials, `48,618` bills) |
| **Bill Analyses & Fiscal Notes** | House Research / Senate Counsel / Fiscal Notes (partial in Senate corpus) | `39,360` official docs (`17,641` analyses + `21,719` fiscal notes across `11,373` bills) |
| **Committee Rosters & Leadership** | Senate + House 2021–2026 (`84` committees, `1,304` assignments, `65` leaders) + 95th bonus | `89R` (`80` committees, `705` assignments; 90R pending Jan 12, 2027 convening) |
| **Witness / Public Testimony Lists** | Senate committee testimony corpus | `11,247 / 11,247` hearings parsed (`87R–89R`, `158,136` witness rows) |
| **Campaign Finance & Outside Spending** | `201/201` CFB committees + `4` historical archives + `133` IE target summaries | `178/178` 90R filled seats (`4,330` active TEC reports, `$537.20M`) + outside spending (`280/293` legislators, `41,992` PAC declarations, `464` direct/daily expenditures) |
| **Lobbying Disclosures** | CFB lobbyist context | `68,359` TEC activity reports (`1,621` legislator-matched benefit rows) |
| **Scorecards & Endorsements** | `518` baseline + `1,485` cross-spectrum (6 publishers) | `1,811` across 5 publishers (100% LRL-linked) |
| **Member Websites, Press & Questionnaires** | `51/51` incoming websites + `35` MHP + `233` MNCPA questionnaires + extensive Senate archives | `181` official pages + `184` press/newsletters + `6` VOTE411 questionnaires (`30` Q&A) |

---

## 4. Stage 2 Wiring Backlog (Not Started — Per Stage-Gate Scope)

Each newly collected Stage 1 Draft PR requires the following Stage 2 work after merge approval:

1. **TX #1 (`bill-texts` shards):** Bulk-ingest `92,977` versioned texts into `bill_versions` / `bill_text_captures` scoped strictly to `us-tx` with version label (`I`/`H`/`E`/`S`/`F`) and conservative public-availability clocks.
2. **TX #2 (`senate-committee-votes`):** Ingest `5,017` rolls (`46,843` senator ballots) into `vote_events` / `member_votes` keyed cleanly against existing `5,495` Senate committee roll shells (`vote_kind = 'committee'`), verifying service windows and exposing via unified TX profile/bill/forecast readers.
3. **TX #3 (`senate-floor-votes-supplement`):** Ingest `1,554` passage + `1,156` non-passage `derived_from_unanimous_tally` rolls and `297` journal previous-roll recoveries into canonical tables with an explicit `ballot_provenance` column keeping derived ballots distinct from printed names and non-passage distinct from final passage.
4. **TX #4 (`witness-lists-87r/88r`):** Ingest `105,190` witness rows (`7,377` hearings) alongside `89R` into canonical `committee_witness_rows` as bill-level context (never legislator stance) and expose on TX bill views.
5. **TX #5 (`analyses-fiscalnotes` shards):** Ingest `39,360` analyses and fiscal notes into `bill_analysis_documents` linked by `(session, bill)` for bill pages and Deep research retrieval.
6. **TX #6 (`tec-outside-spending`):** Ingest SPAC totals, Cover Sheet 2/3 PAC support/oppose declarations, and `464` single-legislator direct expenditures into canonical `outside_spending` tables tagged explicitly as third-party context (never candidate spending or stance), preserving strict TEC filing-receipt `as_of` dates.
7. **TX #7 (`statements-press-and-questionnaires`):** Ingest `184` official press releases/newsletters and `6` VOTE411 questionnaires into `legislator_evidence_items` with exact publication dates (holding undated items conservatively) and expose on TX member profiles and forecast readers.
8. **MN #1 (`mn-house-committee-votes-2025-2026-recovery`):** Deduplicate and merge the `347` 94th HTML minutes rolls + `22` newly unlocked PDF rolls with the `232` baseline PDF rolls (keeping PDF `postedOn` where matched and holding undated HTML-only rolls conservatively for historical backtests) in `minnesota-house-reconciliation.ts` / `minnesota-unified-evidence.ts` and canonical Postgres.
9. **MN #2 (`mn-house-committee-votes-2021-2024`):** Ingest `1,774` verified 2021–2024 House committee rolls (`29,213` ballots) into canonical `vote_events` / `member_votes` (`us-mn`, `vote_kind = 'committee'`) with conservative availability handling (`publishedOn = null`), exposing via MN legislator/bill/forecast readers.
10. **MN #3 (`mn-house-committee-rosters-and-leadership-2021-2028`):** Ingest `84` committees, `1,304` assignments, and `65` leadership roles into canonical `committee_memberships` / `leadership_roles` scoped to `us-mn` (holding the 3 unresolved 95th `Lee, K.` rows).
11. **MN #4 (`mn-cross-spectrum-scorecards-endorsements`):** Wire `1,485` cross-spectrum scorecard/endorsement records into `minnesota-unified-evidence.ts` and canonical `evidence_items` with verified publication/election-cycle availability cutoffs and clear publisher attribution.

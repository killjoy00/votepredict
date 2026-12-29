# Texas stages 1 and 2 · original source review

Reviewed the December 25 corpus and the December 16 public companion on December 27–28, 2026. The Stage 1 receipts feed the Stage 2 profile, bill and runtime readers. No production write or prediction is part of this review.

## Source decisions

[Original receipts](../data/texas/original-receipts-20261227.json) records the original URL, final URL, byte count, SHA-256, UTC observation, owner, and separate discovery information where available. The [hold ledger](../data/texas/original-holds-20261227.json) lists excluded leads individually. Counts below are original source references before collapsing repeated links or shared documents. The discovery inventory covers more leads than the old database import.

| Discovery type | Accepted references | Held references |
| --- | ---: | ---: |
| House newsletter | 261 | 147 |
| House media | 4 | 7 |
| Senate press | 89 | 88 |
| Campaign | 90 | 260 |
| Press article | 176 | 162 |
| Questionnaire | 8 | 10 |
| Existing capture | 40 | 17 |
| Prior office, isolated review only | 18 | 0 |
| **Total** | **686** | **691** |

Rehashed the downloaded bytes for all 686 references, 42 Legislative Reference Library (LRL) profiles and the current Secretary of State election results. The references include 645 distinct original digests. Repeated aliases of a campaign page and multiple references to one article can describe the same document. Per-person deduplication happens before exposure. Party and policy directories are contextual sources. A questionnaire needs a substantive response. Campaign sites require candidate identity and evidence of campaign control. The 237 rejected site classifications include generic election databases. An unavailable original remains unknown.

For House and Senate documents, matched owner names in the original PDF text or OCR to the official listing and the relevant LRL term, chamber and district. The 111 official publications with matching date evidence in the original and listing use 07:00 UTC on the following day, after the civil publication day in both Texas time zones. Other sources use actual observation time. A year in a newsletter title can support a legislative session but cannot establish a publication day. A discovery URL may lack a preserved hash. Only original bytes supply the evidence digest.

A second review of 49 uncertain publication years recovered 32 official PDFs. Those include 27 Senate publications and five House publications. Each file matched the official host, original digest, owner, chamber, district and service term. Mastheads, legislative session numbers and official listings establish the term. Only five also had matching day evidence in the original and the listing. The other 27 use the observed timestamp. For example, the May 15 Bryan Hughes release has a matching printed day, while the summer 2022 Hinojosa newsletter remains observation-only. The remaining 17 references stayed on hold.

## Identity checks

The [official election canvass](https://electionresults.sos.state.tx.us/results.html) matched all 28 pending House winners by name, district, party and vote total. The fresh canvass has its own acquisition timestamp and digest. Existing verified snapshots retain their own source versions.

| LRL profiles 5944–5985 | Count | Treatment |
| --- | ---: | --- |
| Unique name and election match | 27 | Provisional identity linked to the seat. Sworn service held. |
| Tyler Smith, 5976 and 5977 | 2 | Both retained for HD138. Neither selected. |
| Existing projected references | 12 | No new service inferred. |
| Ericka Lomick, 5985 | 1 | Never sworn. HD93 remains vacant. |

Examples include [Chris Spencer, HD1](https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID=5944), [Rocky Thigpen, HD9](https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID=5946) and [Sara McGee, HD132](https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID=5980). All 28 pending seats retain a qualification hold, as do three vacancies. Each hold carries the relevant source and metadata. The existing CLI count named `unresolvedFreshmenPendingLrlId` includes both provisional and ambiguous cases for compatibility.

## Research companion

The [original companion](../research/texas-public-source-evidence-20261216.json) marks itself isolated, with both production and forecast eligibility false. The `researchReview` section of the hold ledger records 152 decisions by source key or measure and person. No companion rows enter the shared store. Independently collected official evidence remains accessible under its own owner, source and timing rules. The public companion command now supports inspection only.

| Review | Finding |
| --- | --- |
| 24 candidate gambling statements | Original page, name and normalized quotation matched for 22. Two WFAA articles for LRL 5651 and 5839 could not be recaptured. No issue claim becomes a legislative vote. |
| 2 additional attributed reports | Recovered both originals. Keep the reporter's attribution separate from direct statements. |
| 18 prior offices | All 18 have documentary support. Five use corroborating public records for LRL 5947, 5956, 5968 (two offices) and 5971. The alternate records establish the office only. No exact tenure inferred. |
| 21 prefile versions and 23 author references | All measure versions and author identities independently match the 90R TLO corpus. Research uses PDF versions. The shared corpus keeps its own HTML receipts. |
| 17 historical author references | 16 independently match 86R–89R bill roles. Follow [TLO role definitions](https://capitol.texas.gov/tloDocs/webHelp/Authors_and_Sponsors_Screen.htm) for additional Senate primary authors, including 88R SB715 and SJR39. 77R HB514 falls outside the admitted period. |
| 34 historical vote references | Matched 26 House journal records by session, record number, bill and yea/nay totals, including 88R HB2843 record 1541. Two Senate rolls have full named tallies. Four Senate references identify only selected names. Two additional votes concern 77R HB514. |
| 6 aggregate decisions | No named choices inferred. |
| 2 proposal records and 1 fantasy sports committee reference | Proposal context only. The 86R committee is outside the committee archive. |
| 2 prediction-market hearings and 2 statements | Collection only. No member vote inferred from remarks. |

The selective Senate entries cover 89R SB3070 amendments 2 and 4, and 88R SB643 engrossment and final passage. Only independently supported named choices can appear in the regular corpus. Subsequent statements of intent, absence and procedural motions retain their distinct meanings. Verified [77R HB514 authorship](https://capitol.texas.gov/billlookup/History.aspx?Bill=HB514&LegSess=77R) and the three cited yeas in each of [record 199](https://journals.house.texas.gov/hjrnl/77r/pdf/day58.pdf#page=65) and [record 209](https://journals.house.texas.gov/hjrnl/77r/pdf/day59.pdf#page=20). Those rows remain outside the admitted session range.

## Repeatable checks

Run from the repository root. These commands use the checked-in receipts and require no database credentials.

```sh
node --import tsx scripts/admit-texas-profiles-finance.ts --inspect --stage1-corpus
node --import tsx scripts/admit-texas-profiles-finance.ts --inspect --public-companion
node --import tsx --test tests/texas-original-review.test.ts tests/texas-profiles-finance.test.ts
```

A replay against the live web can encounter different bytes. Treat a changed original as a new observation and reassess ownership, content and public availability before replacing a receipt.

## Reconciliation on disposable PostgreSQL 18

Replayed the original import at `0277cb3c` and then readmitted the repaired corpus in the same disposable database. The repeat preserved 264 people, 703 memberships, 31 seat holds, 50,850 bills, 32,369 events and 1,512,925 individual votes. Zero ballots fell outside service. The 181 dossiers include 178 filled seats with finance and three vacancies.

| Check | Baseline | After repair |
| --- | ---: | ---: |
| Wrong historical websites | 13 | 0 |
| Wrong historical media | 21 | 0 |
| Parent listing used as the document digest | 473 | 0 |
| Campaign and press references using Wikipedia digests | 332 and 330 | 0 |
| Committee assignments | 703 | 705 |
| Publisher score rows | 1,810 | 1,811 |
| Stale 90R primary author counts | 15 | 0 |
| Jeff Leach historical roles at April 1, 2025 | 0 | 539 |

The 34 incorrect assignments involved 13 people. The Ashby statement page included a Nichols column in Quick, Shadow and Deep. Replaying it after repair excludes that column from all three. The new import detaches unverified legacy links, preserves the original source documents for inspection and repairs incorrectly linked rows on repeat. The live member links include 175 official websites, 322 original legislative documents, 65 campaign sites and 138 press articles. Six inactive or incompatible official pages stay out of both the dossier and its identity metadata. The owner and service checks cover all 700 links. A shared URL alone cannot settle ownership.

The missing committee assignments were Terry Meza's C200 and C473. The Texas Alliance for Life scorecard printed incompatible district numbers for Button, Campos and Phelan. Preserving the printed district separately from the verified LRL district recovers the row previously lost to a district collision.

## Bill roles

The [name bindings](../data/texas/bill-role-bindings.json) cover 887 session, chamber and printed-name combinations. The role reader separates House joint authors from Senate primary authors and looks for sponsors in the opposite chamber. Special sessions keep their session keys. The 86R identity index supports historical roles without creating a new sworn term. Collective “et al.” and the presiding officer on 871 SR3 do not become individual member records.

| Historical role | Named relationships | Bills |
| --- | ---: | ---: |
| Author | 53,253 | 48,607 |
| Joint author | 16,957 | 7,044 |
| Coauthor | 40,792 | 6,089 |
| Sponsor | 6,855 | 6,844 |
| Joint sponsor | 1,880 | 721 |
| Cosponsor | 7,922 | 1,348 |

The bill detail and member readers expose 127,659 historical relationships, including Jeff Leach on 88R HB1942. The 2,243 prefiles have 2,346 primary author relationships across 139 projected seats. No prefile creates sworn service.

The supplement uses 27,967 XML originals whose digests match the index. The availability bound is the start of the next Central day after TLO's last update. Another 500 bills use recovered originals. The remaining 20,140 use the session's filed report. Recovery and report-only rows use observation time. Missing coauthors are never inferred from an abbreviated list. To rebuild, run `python scripts/collect-texas-bill-roles.py` with the extracted source archive directory described in the script.

Run `npm run test:tx-unbounded-audit` on migrated disposable PostgreSQL 18 for full import, repair and repeat checks. To compare all pages on an already admitted local copy, set `VOTEPREDICT_INTEGRATION_DATABASE_URL` to that copy and run `node --import tsx scripts/audit-texas-evidence-parity.ts`. It compares the profile ledger, API pagination function and Quick, Shadow and Deep readers at two exclusive UTC cutoffs. It checks every person, verifies alternate membership links and reuses identical SQL results within a read-only snapshot. It does not invoke the authenticated HTTP endpoint or score probabilities.

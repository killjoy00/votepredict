# Independent 2027 evidence audit — December 6, 2026

**Decision: BLOCKED (interim).** Issue [#1698](https://github.com/killjoy00/votepredict/issues/1698). This is not an acquisition, admission, release, or forecast authorization.

## Pinned audit evidence

- [201-row matrix](https://github.com/killjoy00/votepredict/blob/bd2eb59b7f6be967249b14966f4347ad30d6cded/docs/evaluation/source-proof/2027-independent-evidence-coverage-20261206.json), blob `a25e99acfb75a3afa9d50ff0ff9dcd945c2c54a3`; independently read back 201 unique LRL IDs, 201 unique seats, 2,613 topic cells.
- Primary/default Neon votepredict, branch `br-billowing-wave-aecfbwky`, matrix transaction 2026-12-06T22:13:05.923Z, REPEATABLE READ READ ONLY, statement timeout 60s, zero granted advisory locks, explicit ROLLBACK. Additional bounded read-only checks were separate snapshots later in the same session. No database writes or protected starts.
- Roster blob `3c67e79cc02d05d3fd3cbf0e2b635dfe7e544882`, incoming manifest blob `5878f24ae03dca0f992420a28a57fe82385fb3c0`; 201 projected seats, 134 House/67 Senate, 51 incoming/150 returning. Matrix pins exact gambling draft commit `e60e6e35eaaa8d9e685787bc3c6ac440cf701a48`, blob `5e751d46dbc247a4d9278c30a871abe409b6ca86`.

## Finance — #1693

201 distinct member IDs, PDF hashes, original report-review hashes, V2 validation hashes and filing references. 201/201 pass recomputed original/review/V2 SHA-256, PDF magic/media and byte length, original/review/V2 reference, registration, seat/cohort binding and non-serving V2 flags. Lineage: 177 direct V2s match their committed exact-source-run events and report review run; 24 legacy V2s match hash-valid V1 validation, original, review, reference and identity. Ten finance event hashes valid. Recomputed receipts, disbursements and ending-cash equations 201/201; stored loan verification and label/diagnostic booleans 201/201. Initial report review receipt totals agree with V2 201/201; the original review has null disbursement, cash and loan summary fields on all 201, so these are V2-enriched, not duplicate original-summary comparisons. Independent extraction of all four values or loan cells from raw PDF layout was not replayed in this audit. All reporting periods end Oct 19; Board receipt dates Oct 19–Nov 24, 2026. All 201 review observation timestamps match V2 and precede admission, with review after observation. No exact earlier public-availability date; all 201 explicitly disallow backdating and serving. No unresolved member, lineage, or arithmetic exception found.

## Policy — #1701

51/51 incoming members, 81/81 reviewed records bound to retained bytes, verified receipt SHA, exact receipt LRL ID/seat/body SHA/URL/observation time, and safe flags. 68 singular prior review references and 12 prior-review array records independently hash-linked; categories may overlap. 384 total stored validation/statement rows; 380 qualifying under owner lane's rule (294 supported or supported-with-clarification validations plus 86 archived statements not explicitly non-directional). Three of the 380 are explicitly undecided (LRL 15676, 15680, 15693); eight have open/exploratory directions. **380 qualifying observations, not 380 unambiguously directional positions**. Do not collapse conditional/exploratory/undecided positions into yes/no. Four non-directional rows excluded from qualifying count. No missing locators; no duplicate by LRL + original digest + locator + topic + direction. All 81 observations/review dates precede or match acceptance; all explicitly lack proof of pre-observation availability; 80 lack a claimed source date. No serving weights. Scope: binding and classification audit, not independent visual re-review of all policy texts.

## Returning vote coverage

All 150 returning members have stable LRL-linked vote rows, all 150 in 2025–26. 222,940 distinct member/event pairs on 4,090 events and 941 source-document IDs across prior session inventory (2021–26): 141,494 yeas and 81,446 nays. Zero duplicate member/event rows; zero missing source-document links, source URL, content digest, source member name or event/fetch date; zero member/event chamber/session or explicit source scope conflicts, out-of-term vote rows or fetched-before-event dates.

| Source kind | Events | Member rows | Source IDs |
|---|---:|---:|---:|
| House vote detail | 1769 | 142646 | 622 |
| Senate journal PDF | 2135 | 79269 | 235 |
| Senate committee minutes | 151 | 814 | 69 |
| Senate committee minutes HTML | 25 | 181 | 14 |
| Senate committee minutes PDF | 10 | 30 | 1 |

Same-question candidate screen grouped by session/chamber/bill/date/kind/motion/amendment/tallies/page: 110 groups, 313 events (203 excess under naive grouping); all 110 are same-source, same external-key prefix, distinct numeric source ordinal; none are passage; 103 groups are Senate records without journal page. These are **not confirmed duplicates** and must not be collapsed. Exact motion equivalence/ordinal verification against publisher text remains a documented legacy limitation. 10 of 941 source-document digests have a matching blob in the shared preseason archive; zero matching bound extracted-text rows in source_document_texts. This is not proof that other storage lacks originals, nor evidence of missing member vote coverage. Do not claim original replay of the 931 without shared-archive matches. Existing #864/#1498 historical source limitations are not a reopened broad repair program. Availability from recorded fetch timestamps only; no pre-fetch public claim or model change.

## Narrowed #1697

Fresh primary count of exact retained Minnesota choices: Dorholt 20/20, Cantrell 54/54, Munson 107/459; 181/533 (44 review documents). Remaining 352 originals: 183 verified public-only replay of 14 failed tranche-2 bodies; 169 not replayed per [owner handoff](https://github.com/killjoy00/votepredict/issues/1697#issuecomment-7465541410). Do not repeat 44 retained successes or rerun the unchanged failing motion verifier. Additional missing-locator follow-up: 57 same-date text matches, 2 date holds, 29 unmatched out of 88, not admissions ([handoff](https://github.com/killjoy00/votepredict/issues/1697#issuecomment-7465555500)). Additional 834 source fingerprints/2,415 candidates are not retained votes. Olson: #1685 reported nine retained exact source journals and 143 merged reviewed choices at its last main checkpoint, with additional publisher-only work in #1697; this audit did not independently reconstruct his current manifest or profile readback. Do not count publisher-only discoveries as retained. Keep the owner-narrowed four-member state-legislative scope; preserve 51-member inventory/local evidence without new local-government acquisition.

## Gambling matrix readback — #1696 / #1703

Pinned draft matrix independently matched all 201 member IDs, seat, party and cohort. All 2,613 cells present; all present positions unknown; all 2,613 cells explicitly not certified for production. Counts below are distinct members with at least one reviewed reference in that category, not verified current positions, and can overlap.

| Topic | Direct reviewed refs | Package context |
|---|---:|---:|
| Sports | 83 | 5 |
| Mobile sports | 3 | 60 |
| Retail sports | 4 | 0 |
| Tribal exclusivity | 6 | 55 |
| Racing | 118 | 21 |
| Charitable | 53 | 35 |
| Electronic pull-tabs | 86 | 15 |
| Casino expansion | 1 | 0 |
| Online/emerging | 54 | 19 |
| Tax/revenue/regulation | 27 | 117 |
| Safeguards | 14 | 64 |
| General expansion | 4 | 0 |
| Lottery | 4 | 0 |

One lottery lead remains lead-only in the pinned cells. Verified production three separately admitted original-backed gambling policy supplements (LRL 15658, 15693, 15698) match exact review hashes in #1703 terminal readback. These are not full proposal-matrix admission. Later standalone and Olson/sports handoffs remain review-only and unintegrated into the pinned #1703 draft (including SF2219 failed tabling vs passage ambiguity). Finance transaction locator and district-context joins remain pending. Do not infer positions from these contexts.

## Exception register and decision

| Exception | Type | Owner | Closure requirement |
|---|---|---|---|
| Historical Minnesota and Michigan scope incomplete | Material blocker | #1697 | Exact original/choice recovery or documented genuine exceptions; final admitted/readback coverage for four members |
| Gambling proposal matrix not certified/admitted | Material blocker | #1696/#1703 | Integrate reviewed handoffs; original retention, exact proposal/transaction/context and production matrix readback |
| Deployed evidence loaders stale; signed-in flow unavailable | Material blocker | #1685/#732 | Release exact green reviewed main under #732; authorized desktop/mobile owner verification, originals and role boundary |
| Three undecided and eight exploratory observations | Classification/label caution | #1701/#1685 | Preserve distinct dispositions; no directional binary count; no new acquisition |
| Legacy returning source ordinal/locator and original-byte limitations | Documented legacy limitation | #1698; existing #864/#1498 if material | Preserve distinctions; route only concrete defects, no broad repair; never claim full original replay |
| Senate 4 recount certification | Date-bound, separate | #287 | Dec 8 official result; if identity changes rejoin all affected lanes |
| Term turnover/oaths | Date-bound, separate | #287 | Jan 4/12 official records; do not activate projected roster |

#1732 roster handoff reports 200/201 winner certifications (198 state plus West and Housley county), projected identities agree; signed county tally instruments unavailable, Senate 4 pending Dec 8; all sworn statuses unverified. Alternate Senate 4 would change incoming/returning denominators to 50/151, requiring a fresh audit. #1685 last observed exact deployment `870849cf14924d7449745069e8cbc4a84ccaa678` (main inspected `6245185b0a54b8139266fe1f51c759fb534b777a`); deployed loader incorrectly misses two education originals and lacks government history; draft #1733, no authorized signed-in live session. No assertion of current deployed owner experience.

**BLOCKED** on unfinished historical, gambling and actual production access gates. No forecast authorization. Pinned safe matrix records the closed-lane results independently; final refresh after each remaining lane and signed-in test. No credentials, raw archive contents, monetary amounts or private donor records exported.

## Reproduction specification

Use the exact pinned roster and incoming manifest to create a read-only roster relation (LRL ID, seat, party, cohort). In a single bounded `REPEATABLE READ READ ONLY` transaction with explicit `ROLLBACK`:

- Parse only the selected MIME types from `evidence_content_blobs` via `convert_from(body,'UTF8')::jsonb`. Match V2 by LRL ID, review by `priorReviewSha256`, original by `sourceBodySha256`; compare `encode(sha256(body),'hex')` and `octet_length(body)`, PDF signature, reference/registration/seat/cohort and flags. Direct lineage matches finance-collection event SHA/run/state, legacy lineage previous V1 SHA and exact review/original/reference. Recompute cash+in-kind receipts, cash+in-kind+unpaid-bills disbursements, beginning cash+cash receipts−cash disbursements. Check loan proof flags, reporting period, observation/review/admission date order.
- Exact-policy-validation and archived-policy-review receipts bind sourceBodySha256, sourceReceiptSha256; compare original size/hash and receipt ID/seat/body/URL/observedAt, all safe flags. Flatten validations/statements; count supported and supported_with_clarification or archived statements without directionalCandidate=false; report undecided and open_* separately, group member/source/locator/topic/direction for duplicates.
- Join `legislators.external_key='lrl:'||id` through memberships, legislative_sessions (starts_on before 2027), member_votes, vote_events, source_documents. Count unique event per member, source/date/chamber/session/term defects; group events by exact question/tallies and compare source ID and distinct external-key ordinal before treating as duplicate. Do not conflate source hash metadata with archived bytes. Count distinct verifiedChoices eventKey by LRL ID from house-original-review receipts.
- Read the pinned #1703 draft, join exact identity/seat/party/cohort, preserve all per-topic statuses and counts separately from three hash-bound gambling policy supplements in production. Never treat draft cell as production admission.
- Assert exactly 201 unique rows and 201 unique seat IDs. Export safe counts, booleans and hash references only; retain original bodies and detailed sensitive evidence in authorized archive. Recheck protected-operation state; do not start acquisition, admission or deployment.


## December 6 evening — independent handoff review (supersedes interim lane counts)

**Decision remains BLOCKED.** No acquisition, admission, main merge, deployment or model/forecast change. This review is independent of the acquisition agents and verifies pinned artifacts and production receipts, not every original publisher statement or question.

- Minnesota [#1734 pinned handoff](https://github.com/killjoy00/votepredict/blob/c172e1a1e14e25c702d6f0bc23319fbaf3fae01b/docs/evaluation/source-proof/2027-minnesota-routed-journal-crossmatch-index-20261206.json): six exact blob-pinned partitions, 11 disjoint shards, 264 sources (201 parsed, 63 held), 3,038 distinct HTML candidate keys (1,398 strict machine candidates, 361 no strict match, 16 ambiguous, 1,263 held), plus four separately reviewed PDF routes = 3,042 known distinct routes. All strict machine rows match journal SHA/size, named-list/context digest, question/outcome/page and non-serving flags. 201 strict Munson rows lack detail-body digest; 158 exactly rejoin the 533 prior-choice baseline by member/event/date/choice/tallies with valid detail SHA; 43 missing-page candidate rows do not directly join. Explicit crosswalk required before exact detail/journal claim. Source reviewer retains SF4062 conflicting tally, 12/16 unresolved resolution choices and date/ordinal crosswalks. Fresh production: 44 distinct original receipts and matching bodies, 181 named choices; 42 nonempty receipts and two empty named-choice receipts. [Owner handoff](https://github.com/killjoy00/votepredict/issues/1697#issuecomment-7470103040).
- Michigan [#1735 pinned integration index](https://github.com/killjoy00/votepredict/blob/28e797ef1bcbd55dfd05e6e0ff27b356094145e7/docs/evaluation/source-proof/2027-olson-profile-integration-index-20261206.json) and six manifest partitions: 188 unique journals, 1,504 named floor choices, 252 named committee decisions, 28 explicitly unlisted markers; all 1,784 keys unique and source URL/date/number/hash/size/retention state matches journal inventory. Committee report dates are not individual meeting dates. Nine journals' original PDF hash/length/signature, identity-bound receipt and terminal archive linkage independently passed primary production check (2026-12-07T02:40:18.900Z, read-only repeatable-read, rollback, no advisory locks). 216 floor and 33 committee decisions associated with nine retained journals; not all admitted. 155 additional originals with named decisions in exact archive queue; 24 journals with no named decisions. No new publisher byte replay; no inference from absent names. The existing profile loader is bounded to its own nine-journal/216-floor-choice pin and does not automatically serve #1735.
- Gambling [standalone sixth-pass handoff](https://github.com/killjoy00/votepredict/blob/5f35981f4c5f7c4bfd92777be3fbb4277d15cfa3/docs/evaluation/source-proof/2027-gambling-standalone-handoff-20261206.json): 201 member joins, 2,010 cells all unknown as to present position; 18 new question records, 268 projected member-question choices, 455 topic references reconcile to exact member and choice, 15 procedural refs exclusively in procedure fields. One unprinted HF733 nay remains held; 16 source exception groups, SF2219 failed tabling vs passed-as-amended distinction still awaiting original. The overlay is not additive to #1703's 2,613 full-matrix cells and not production admission. [Owner handoff](https://github.com/killjoy00/votepredict/issues/1696#issuecomment-7470103516).
- Application #1733 merged exact main `1f5ec9fa8f97ee8f29085de8d37718ad69fb5251`; [push CI 47710901895](https://github.com/killjoy00/votepredict/actions/runs/47710901895) independently read SUCCESS. Code review confirms owner guard before DB reads, fail-closed independent loaders, exact member/publisher URL for education original link, legacy sampled motion labels withheld, bounded Olson contract. Concrete classification issue: three explicitly undecided observations are labeled as such but excluded from profile's No clear position count because nonDirectional checks only explicit flags. Request counter/label regression fix with #1685 (not re-admission); do not collapse conditional/open directions. [App owner handoff](https://github.com/killjoy00/votepredict/issues/1685#issuecomment-7470104027). The last reported deployed revision remains 870849cf; no authorized live signed-in test by this auditor.

### Reproducible offline invariant checks

From a checkout with the pinned Git commit objects available, run (no DB, external fetch, source acquisition or write):

```sh
node scripts/audit-2027-independent-minnesota-handoff.mjs
node scripts/audit-2027-independent-olson-handoff.mjs
node scripts/audit-2027-independent-coverage-handoffs.mjs
```

The core functions were executed independently against exact GitHub connector-fetched artifacts; 3 Minnesota, 4 Olson and 5 coverage/gambling corrupted-input controls rejected. Corrected standalone procedure field coverage also replayed directly against artifact (455 references, 15 procedure). The Node Git-object CLI wrapper itself has not been run in a local checkout, and no full repository CI has been executed by this audit. Git blob verification is required by the runner; it fails if a pinned object is absent or mismatched. These checks certify structural consistency only. The remaining source-review, protected archival/integration and authenticated display gates cannot be replaced by offline invariants.

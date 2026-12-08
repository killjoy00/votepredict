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


## December 7 late-evening independent refresh (Chicago)

**BLOCKED.** This supersedes December 6 counts where explicitly noted. Owner direction: #1698/#1705 exclusive independent audit; #1734/#1735 source verification; #1730/#1736 exclusive protected originals/admission and gambling-finance verification; #1703/#1731/#1685 consolidate/integrate/verify and coordinate the single release via standing manual-only #732; #1732/#287 roster and opening-day. No acquisition, admission, implementation, deployment, production write, model, or forecast change performed by the independent auditor.

### Production snapshot and source integrity

[Refreshed 201-member matrix](https://github.com/killjoy00/votepredict/blob/69024764d33a6eb280b8d5c45eb3acdcd65d02ad/docs/evaluation/source-proof/2027-independent-evidence-coverage-20261207.json), Git blob e698c7c7295ddc386580106ec4759d97fd1c9a21. Exact primary/default Neon database repeatable-read/read-only, explicit rollback; snapshot 2026-12-08T05:10:42.246Z (Dec 7 Chicago), zero granted advisory locks. Recomputed all 201 finance original/review/V2 SHA/size/signature, lineage, cash/disbursement/receipt arithmetic, reported loan proof flag and date-order checks; exact same production member fields as Dec 6, zero changed rows/zero member exceptions. 81/81 original/receipt-bound policy reviews, 51/51 incoming coverage; 384 observations, 380 qualifying including three undecided and eight exploratory. 150/150 returning voting coverage including 2025–26, 222,940 member/event pairs; duplicate/source/term counts unchanged. The original PDF layout and each individual policy text were not visually re-reviewed; prior source-level legacy vote limitation remains. No inference of pre-observation availability. Three separately admitted non-serving gambling policy supplements remain; draft proposal cells not production-certified. The refreshed matrix preserves the original 13-topic draft and separate standalone 10-topic and sports seven-topic research overlays, plus itemized finance preflight dispositions, rather than adding overlapping counts.

### Historical #1697 — latest independent crosswalk and prior defect recheck

- #1734 exact handoff at 30eef6d853ada0529e53a0fddf8041c0f72b98f5 and exception supplement 6d005fac164a331c4cd8ad375d9f1cfa6c2730d7. Independently joined all 533 baseline named choices and 179 unique detail sources to the original baseline and 3,042 unique candidate ledger keys; zero identity/date/choice/tally/digest/tier mismatches. 355/533 strong staged baseline records (254 dual parser, 101 full roster/question), 178 still below strong acceptance (144 holds, 31 targeted/manual, two single-parser, one material official conflict). Exact 178-row exception packet covers every non-strong baseline key, no extra or duplicate. Nine new manual text matches remain non-strong, not fresh byte parity. Broader 2,031/3,042 strong candidates, 67 weaker, 943 holds and one material conflict; none admitted. Priority remains the original 533 and recoverable state histories, not indefinite expansion.
- **Prior 43 missing-detail-pin finding resolved at reference level:** independently joined all 43 missing-locator crosswalk rows (blob da73c72d1c897ece58a7c6c550c3181b51b18dec) to the original 88 missing-locator inventory, prior 834-source fingerprint inventory and prior matched journal route/printed-page span, matching exact URL/date/key/choice/both tallies/hash/size. Zero mismatches. Together with the 158 previously reconciled baseline pins, the 201 earlier missing references are accounted for. No new original retention, semantic promotion or admission implied.
- Fresh archive ledger read 2026-12-08T05:09:01.303Z: 44/179 retained detail reviews/originals, all 44 hash/size-valid, two zero-choice receipts, 181/533 receipt-backed named choices; 135 detail sources/352 choices still without originals. Exact Dec 6 started/terminal receipts: house-1 29/29 completed (47676209455:1), house-2 15/29 partial failure (47679095516:1), government-document-1 18 retained (47663053740:1), no new Dec 7 archive terminal receipt in this query, zero granted advisory locks. No new canonical votes reported by House batches. SF4062 material tally conflict and 115 size-held baseline keys remain open. Do not restart already successful original recovery. #1730 owns protected operator handoff and sequencing.
- #1735 unchanged head 28e797ef1bcbd55dfd05e6e0ff27b356094145e7; earlier independent 188-journal/1,784-event structural audit remains valid at identical head. 1,504 floor and 252 committee named decisions, 28 not-listed markers; nine retained originals previously verified, 155 additional originals with named decisions required. 216 floor+33 committee decisions are associated with retained originals, not all admitted or displayed. No broader source/committee/locator admission or owner-profile readback. Keep report vs meeting dates separate.

### Gambling #1696/#1703 — latest overlays and finance

- Full parent draft remains exact e60e6e35eaaa8d9e685787bc3c6ac440cf701a48, conflicted against main; #1703 owner explicitly took consolidation responsibility. All 2,613 full-draft cells remain present-position unknown/production uncertified. Standalone final handoff 2281feed0f109ba9d6a4aa911b888692d76c975c and supplement 28a60acb5baf5471030e4799558c1ebbc7a3ddd1: independently reconciled 201 identities, 2,010 cells, 559 direct member-topic cells across 147 distinct members (research only), 37 new question records, 451 matched member-question choices, 955 question references and 15 procedural references exclusively in procedure fields. All named-list tally, member/choice reference and cohort/topic count tests passed. One unprinted procedural choice held; 28 source exception groups routed. Research closure is not parent integration or archive admission; no age cutoff or model weight. No claim of re-extraction of all publisher originals.
- Sports #1731 head 2db7077428325e95b8afa6600faa95ec75f0a50c: independently joined 201 identities/party/cohort and 1,407 cells, all present positions unknown. Recomputed topic direct/package-only/unknown counts, no direct procedural re-referral/previously reviewed procedural roll references. Source inventory 80 groups, 68 reuse, 12 preflight; first acquisition batch unchanged per handoff. HF778 V5 correction to 4–6 re-referral (not duplicated as another event) and distinct 5–4–1 advance recommendation preserved. SF3414 named-choice holds remain. Do not add sports and standalone cells to full-draft coverage. Parent owner must integrate exact proposal questions, crosswalks, sources, district context and archive/readback.
- #1736 finance member preflight d67f6159c21e6eaa649f8e7e8b852ae9c271a623: every one of 201 current original/report-review/V2 hash triples exactly matches fresh independent production member audit. 201 current filings are **unscanned for itemized gambling transactions**; zero certified transactions in this scoped handoff. Historical screen: 269 distinct lead keys, 90 located/179 missing, disjoint; 86 members with leads, 115 without leads (not evidence of absence), 52 strict-text and 38 geometry-held keys. 69 unique page locators, 59 distinct historical PDFs, 94 version/line references. Fresh independent read-only query against the existing CFB finance tables (not the shared preseason blob table) recomputed all 59 original PDF hash/size/signature, 69 cached pages, 94 report-version/source-URL joins and 94 exact cached page-line SHA matches (90 distinct located keys). This verifies cache and source reference integrity, not visual PDF layout or transaction semantics. All 179 missing keys remain exceptions; 146 filer-years, four organization registrations not independently hash-verified per owner preflight. Protected read-only finance execution/visual review and retention/admission stay #1736/#1730; current scans, identity, exception handling and district integration still outstanding. No raw transaction lines, names, amounts or credentials exported.

### Application and date-bound roster

- Prior undecided-count defect corrected in merged code: exact main a2cc666cbf0bdd0a46c1b3c1ae15e0587b656e49 has countPoliciesWithoutClearPosition counting explicit undecided separately without changing evidence labels; actual profile uses it and labels mixed/general/undecided. Exact-main CI run 47880078621 independently confirmed SUCCESS. Display PRs #1733/#1737/#1738/#1739/#1740 merged per owner; no second release or speculative changes. Fresh Vercel alias get and deployment readback: vote.planitnow.us still targets READY production dpl_476MxpdyEfHSdeXrDe8NNbKKcwHQ, exact SHA 870849cf14924d7449745069e8cbc4a84ccaa678. New code is not live. Actual authenticated desktop/mobile owner and nonowner journeys, original access, safe labels and final gambling display remain unverified; Vercel readiness is not browser acceptance. #1685 coordinates single intended-green-main release via standing manual-only #732 after evidence integration, cost/canary/staged health/binding gates and authorized promotion; GitHub connector lacks workflow dispatch per release owner. No release by auditor.
- #1732 head 5d56460aeeeb433bdec7749bd17c81e49f975a0f, CSV blob ffb04d58e21075ace517c06353714721879c1514: independently joined all 201 stable IDs/seat/party to current pinned matrix, zero discrepancies. 198 state certified + two county certified = 200/201, SD4 pending Dec 8, all 201 sworn statuses unverified. This checks pinned official-source handoff, not a new public election source replay. No alternate roster activation. If SD4 changes to Kupec, rejoin affected evidence and change denominators 51/150 to 50/151. Jan 4 term turnover, Jan 12 convening and oath records remain separate official gates.

### Complete open repository inventory (Dec 7 Chicago)

Queried GitHub issues and dedicated PR search, each with limit 100 (11 issues, 15 PRs returned).

| Open issue | Recommended disposition |
| --- | --- |
| #1698 | Active, independent auditor, blocked |
| #1697 | Active, historical source and protected operations |
| #1696 | Active, gambling consolidation/readback |
| #1685 | Active, integration and coordinated release |
| #732 | Standing manual-only policy, not a separate unassigned delivery agent; keep open |
| #287 | Active date-bound roster/opening-day; live forecast only after applicable gates |
| #310 | Parked pending explicit owner authorization |
| #864, #1493, #1498, #1561 | Parked broader historical Senate remediation; concrete release-blocking defects only |

| Open PR | Recommended disposition |
| --- | --- |
| #1705 | Independent audit, keep open until final acceptance |
| #1734, #1735 | Historical source verification handoffs; keep until targeted corrections, owner-reviewed integration |
| #1730, #1736 | Exclusive protected archive/finance operator; keep until receipts/verification, coordinate single safe sequence |
| #1703, #1731 | Parent consolidation + sports delta; fold verified delta once into #1703, recommend closing superseded delta only after documented acceptance; #1703 conflict is owner's integration task |
| #1732 | Official roster reconciliation, keep for Dec 8 and owner acceptance |
| #1588, #1593, #1594, #1595, #1596, #1597, #1598 | Parked dependency upgrades, review supersession or close stale bot PRs only when owner authorizes or concrete release-blocking dependency defect identified |

No unowned active issue or PR identified. No other agent's item closed. Recheck complete inventory before actual final closeout (this is a dated snapshot, not a future guarantee).

### Independent replay and exact blocker register

New [Dec 7 offline replay](https://github.com/killjoy00/votepredict/blob/a16ced5c99bab540efe48921ba17eef3457adfdb/scripts/audit-2027-independent-dec7-refresh.mjs) pins eight inputs and independently checks all baseline/candidate/exception keys, exact source/choice/tallies, overlay member/position/coverage and finance triple invariants. Core code ran against actual connector-fetched exact Git blobs; four negative mutations rejected (wrong tally, candidate serving, inferred gambling position, falsely certified finance). Existing Dec 6 scripts remain reproducible for their original pins. Node Git-object CLI wrapper/full repository CI not run locally by this auditor; no fake execution claim. A structural replay is not independent original recovery or app acceptance.

| Remaining gate | Responsible | Exact reason BLOCKED |
| --- | --- | --- |
| Historical originals and admission | #1734/#1735 source verification, #1730 operator | 135/179 baseline MN detail sources missing; 352/533 choices without retained detail originals, 178 baseline rows below strong tier (overlap, not additive); SF4062 unresolved; 155 Michigan journal originals with named decisions outstanding, final integrated readback absent |
| Gambling proposal matrix and contextual evidence | #1703/#1731, #1730/#1736 | Research overlays not merged/admitted; #1703 conflicted, 28 standalone and sports source holds including 37 SF2219 choices and SF3414, finance visual review and current itemized scans pending (59 PDFs/94 cache locators integrity checked, not certified); district joins and consolidated production readback absent |
| Application | #1685 via #732 | Green main not deployed, signed-in owner/nonowner desktop/mobile and original access not verified; release coordinated after intended evidence integration |
| Final audit | #1698/#1705 | Need independent fresh checks of admitted records and actual displayed data; refresh matrix, exceptions, inventory and issue decision only after gates pass |

Official SD4/term/oath gates are date-bound and separate from preseason evidence status. No live forecasting, P8/#310 resumption, broader Senate remediation or unrelated dependency upgrades authorized. No new independent acquisition requested; wait for owner-specific handoffs, not open-ended research.

### Final original-receipt recheck, Dec 7 Chicago

Additional primary read-only repeatable-read transaction at 2026-12-08T05:15:12.919Z (explicit rollback; zero advisory locks): all 44 exact Minnesota crosswalk receipt hashes independently joined matching source URL, original bytes/size and digest; all nine Olson retained journal pins independently joined valid original PDF signatures/hash/size, identity-bound receipt and terminal archive-event proof (9/9 each). No additional retained/admitted records or visual re-review inferred. Both lanes remain blocked for their previously documented outstanding scope.


## Dec 7 23:22 CT differential checkpoint

**BLOCKED.** This updates only the historical original/receipt fields and branch-level gambling research coverage; the previous 201-member full production snapshot remains immutable and its other fields were not freshly re-queried. [Differential 201-member matrix](https://github.com/killjoy00/votepredict/blob/c3de5e00ad0c1b49f9f43e054260529dff4872c2/docs/evaluation/source-proof/2027-independent-evidence-delta-20261207-2322.json), blob `fd432aa6efe1ff8e89680e2ba31f3a42720ee52b`.

- **Historical production:** primary REPEATABLE READ READ ONLY at 2026-12-08T05:22:33.874Z, explicit rollback, zero granted advisory locks. [Run 47992950853](https://github.com/killjoy00/votepredict/actions/runs/47992950853), attempt 1, started and completed ledger events hash-verified; 14 new exact originals, 183 newly receipt-backed named choices, all 15 prior archived preserved, zero failures/new votes/serving evidence. All 58 source URL/hash/length/receipt pairs and all 364 unique attributed choice keys independently joined to baseline crosswalk `30eef6d853ada0529e53a0fddf8041c0f72b98f5`, blob `a5696ba35fdeea547916b815f9c1b3ebecff5c40`. Dorholt 20, Cantrell 54, Munson 290; retained 140 dual parser + 78 full roster/question + 114 hold + 31 targeted/manual + one official conflict. New 183: 43 dual + 37 full + 71 hold + 31 targeted/manual + one conflict. Retention and question acceptance are separate; no promotion, current policy inference or admission. 121/179 originals and 169/533 choice bindings outstanding. The 178 below-strong baseline keys overlap with retention gaps; SF4062 remains held.
- **Olson:** #1735 head `061543becb87e19f65d1a17b04969115bc5a74c4`, artifact blob `2b47079debe770a55458e6e0ed478cfb25a8a149`, frozen plan blob `4b887039e37fc43c44a9cea938359fe287c201a3`. 188 unique journal identities/URL/hash/length reconciled: nine retained, 168 frozen-plan, 11 supplemental review. 155 outstanding named-decision journals: 153 frozen and two supplemental (four named decisions). 1,507 named decisions lack original retention. No reacquisition or admission by auditor.
- **Gambling:** #1703 audited matrix at `e96259ce73d604dcf00af1bb706aaf3e6706a426`, blob `882ef5b1075fe9feea3df27ef692666d34265213`. All 201 identities, 2,613 cells and 2,447 evidence links independently reconciled; 1,112 choice links, 307 sponsorship, 1,220 baseline reference and 2,447 date checks; 314 duplicate topic links collapsed; 1,384 distinct member-reference pairs. 671 direct, 258 package, 32 unresolved, 24 context, 1,628 unknown; 151 distinct members with direct evidence (11 incoming). No discrepancies. No current positions or admission certified. Latest head `53c204dd36c25f4d253a2b830d59e51026425ff1`, blob `bcc1422030c9cda23b8e2b026952c3b14117f42f`, preserves all prior cell/reference/coverage/exception data exactly; adds source routing and seventh input. All seven actual input blob pins match, 377 unique groups / 379 unique exact URLs recounted; 231 baseline groups plus 146 additional preflight groups, 29-source frozen first batch remains owner-reported pending operator preflight. Route grouping is not current receipt proof or approval. [Finance run 47993297682](https://github.com/killjoy00/votepredict/actions/runs/47993297682) verify succeeded (typecheck, tests, plans); protected originals job skipped. No execution/visual verification/admission credited.
- **Opening Day:** #1741 is owned by #287; exact head `d261485ee6731fe6ee78c41d8f852248f147240a` CI [47993242466](https://github.com/killjoy00/votepredict/actions/runs/47993242466) failed TS2352 at tests/scheduled-claim.integration.test.ts:38:44 (conversion to void); npm check exit 1. Require exact-head green CI and independent review; offline rehearsal is not live authorization. Date-bound roster gates remain separate.
- **Application:** prior deployment revision remains the last independently verified alias binding (870849cf). No fresh signed-in desktop/mobile production acceptance in this checkpoint; no deploy, schedule or protected workflow dispatch by auditor.

### Current exception register and complete inventory

| Gate | Remaining issue / disposition | Owner |
| --- | --- | --- |
| MN historical | 121 detail originals; 169 named-choice bindings; 178 below strong acceptance (overlapping, not additive); motion/question verification and SF4062 conflict; final admission/readback | #1734 / #1730 |
| Michigan historical | 155 named-decision journals / 1,507 decisions; two named-decision supplemental journals; original retention, question verification, admission and profile readback | #1735 / #1730 |
| Gambling | Exact latest parent CI and integration, unresolved SF2219/SF3414 holds, route preflight, itemized finance and visual checks, 179 missing historical finance lead keys, district joins, admission and production readback | #1703 / #1730 / #1736 |
| Application | Coordinated authorized deployment and authenticated desktop/mobile acceptance on actual intended evidence | #1685 / #732 |
| Offline readiness | #1741 TS2352 then exact-green rehearsal; date-bound activation independently held | #287 / #1732 / #1741 |
| Audit | Reverify subsequent admitted evidence, exact deployed revision and actual display; no live forecast authorization | #1698 / #1705 |

GitHub open inventory queried again (100-item page, 24 returned): **11 issues / 13 PRs**. Active issues #1698, #1697, #1696, #1685, #287, standing #732; parked #310, #864, #1493, #1498, #1561. Active PRs #1705, #1734, #1735, #1703, #1732, #1741; seven parked dependency PRs #1588 and #1593–#1598. #1730 merged; #1731/#1736 merged into #1703 branch, not production. No unowned active work identified. Recommend retain all active items until their respective acceptance; no premature closure or parked-scope restart.


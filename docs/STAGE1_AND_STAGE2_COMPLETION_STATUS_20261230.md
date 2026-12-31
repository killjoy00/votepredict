# Minnesota and Texas evidence closeout

Reviewed December 31, 2026 for the December 30 collection. This report uses the [jurisdiction workflow](JURISDICTION_WORKFLOW.md). It supersedes the draft status and Senate counts in the [collection inventory](STAGE1_INVENTORY_AND_CLOSEOUT_20261230.md).

| State | Stage 1 | Stage 2 |
| --- | --- | --- |
| Minnesota | Substantially complete for the current cycle. All four collection items have source artifacts and explicit exclusions. | Wired in the repository. Not admitted to production. The PostgreSQL rehearsal expects 37,934 person records. |
| Texas | Substantially complete for the current cycle. All seven items have source artifacts and explicit exclusions. | Wired in the repository. Not admitted to production. The rehearsal expects 175,467 person records and 132,337 documents plus witness lists in the main Texas corpus. |

The collection and inventory merged in PRs #2018–#2029. [#2030](https://github.com/killjoy00/votepredict/pull/2030), [#2031](https://github.com/killjoy00/votepredict/pull/2031) and [#2032](https://github.com/killjoy00/votepredict/pull/2032) wired the three waves. [#2033](https://github.com/killjoy00/votepredict/pull/2033) adds admission, readback, historical cutoff fixes and the verification jobs. Use the checks on the exact reviewed revision for results.

Until `stage2-production.yml` runs, production readers use the reviewed file bundle and say so in `stage2Receipts`. The Quick shadow and Deep provider receive the stored records at zero weight. The Deep prompt does not use them. That is a Stage 3 decision.

This is a repository and disposable PostgreSQL decision. Production import, Vercel release, live predictions, scheduling and serving changes remain outside this closeout. The release schema now includes migration 0046. Any later rollout must reconcile that schema and the protected deployment plan before promotion.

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

Not collected: Minnesota fiscal notes, House Research bill summaries and House testimony lists for voted bills since 2021, and Texas statements or questionnaires for 46 filled seats. Three 2022 Minnesota Senate candidates share a name with a House member and stay unlinked. Minnesota retains eight quarantined and five held scans, 25 ambiguous newer minutes rolls, 159 older ones, three unresolved Lee assignments and unlinked scorecards. Texas retains three mismatched Senate reports, unavailable reports, video-only items and a limited VOTE411 sample. The Senate floor manifest splits the 990 holds into 577 sub-quorum, 412 absent-only references and one certification anomaly. Ballotpedia remains gated. Texas vacancies, 28 incoming IDs and 90R committee assignments need official updates. These are recorded limits on completeness. Do not infer identities, ballots, opinions or publication dates to fill them.

## Reproduce the gates

Use Node 22 and empty loopback PostgreSQL 18 databases with database creation privileges. Point both `DATABASE_URL_UNPOOLED` and `VOTEPREDICT_INTEGRATION_DATABASE_URL` at the disposable database. Run each large gate separately or on its own runner. Do not use production credentials.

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

> Audit killjoy00/votepredict at the merged revision of #2033, recording the exact SHA and any subsequent drift on main. Work read-only except for disposable local PostgreSQL 18. Leave production, deployments, Stage 3 and serving settings untouched. Treat every completion claim as a hypothesis. Apply AGENTS.md and docs/JURISDICTION_WORKFLOW.md independently to Minnesota Stage 1, Minnesota Stage 2, Texas Stage 1 and Texas Stage 2.
>
> Reconcile #2018–#2033 with the actual files. Derive denominators, duplicates, exclusions and hashes directly from manifests and shards for all eleven collections. Trace a reproducible sample per collection to original evidence where available. Distinguish unverified, inaccessible, ambiguous and unpublished sources. Look for material gaps in baseline member coverage beyond the December wave. Trace each eligible family from admission into working presentation and forecast readers, including identities, pagination, source links and dates. Demonstrate actual SQL reads even with fallback enabled. Inject a changed row and a wrong-state key in the disposable database.
>
> Run every gate above and report exact pass, fail, skip and cancellation counts. Try equal, earlier, later, invalid and zone-less cutoffs. Check TX-H-001 on 2025-04-01, 89R HB10 before and after June 2, 2025, and 87R HB1002 at its hearing boundary. Check unmapped members, duplicate gambling hearings, registration versus testimony, opt-in Senate provenance, non-passage rolls, all zero-ballot holds and non-stance PAC context. Reconcile Quick, Shadow and Deep against the profile at identical cutoffs. Check lazy loading, replay, rollback and unchanged Stage 3 behavior.
>
> Return four independent verdicts with evidence, file and line references, reproducible defects ranked by severity, exact counts, uncertainty and the smallest fix for each blocker. Separate repository readiness, production status and remaining source gaps. Do not infer success from a green workflow alone.

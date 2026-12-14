# Texas expansion — 90th Legislature (2027)

Owner requested setup on December 14, 2026. [Epic #1803](https://github.com/killjoy00/votepredict/issues/1803) is the integration tracker. This is a narrowly reopened expansion-planning and offline-foundation lane; it does not supersede the Minnesota release/activation order in [MASTER_PLAN.md](MASTER_PLAN.md) or authorize production actions. Other parked jurisdictions remain parked.

## Workstream ownership and order

| Issue | Deliverable | Dependency |
| --- | --- | --- |
| [#1804](https://github.com/killjoy00/votepredict/issues/1804) | Official source probe, dated prefile capture, 181-seat identity ledger, historical bill/roll-call inventory | Start first; independent bounded offline acquisition |
| [#1805](https://github.com/killjoy00/votepredict/issues/1805) | Explicit jurisdiction resolution, state-aware queries and UI, adapter capabilities, isolation tests | Start in parallel; one shared-code integration owner |
| [#1806](https://github.com/killjoy00/votepredict/issues/1806) | Distinct introduction/floor evaluations and procedure verification | Source contract + architecture; plan before inspecting holdout |
| [#1807](https://github.com/killjoy00/votepredict/issues/1807) | Profile and campaign-finance evidence denominator | Roster identity contract; can probe TEC in parallel |
| [#1808](https://github.com/killjoy00/votepredict/issues/1808) | Gambling evidence workspace and constitutional resolution corpus | Source/identity contract; can inventory in parallel |
| [#1809](https://github.com/killjoy00/votepredict/issues/1809) | Independent coverage, isolation, release and scoring acceptance | Review each lane; separate research-only and forecast launch |

## Foundation

- Jurisdiction: `us-tx`; Minnesota `us-mn` remains unchanged. Proposed database slugs `87r`, `88r`, `89r`, `90r`; retain source codes and official identifiers separately. No database mutation or active registry wiring is present in this scaffold.
- Regular-session dates: 87R Jan 12–May 31, 2021; 88R Jan 10–May 29, 2023; 89R Jan 14–Jun 2, 2025; 90R Jan 12–May 31, 2027. [LRL session calendar](https://lrl.texas.gov/sessions/sessionYears.cfm). Legislative service terms, filing, introduction, convening, adjournment, qualification and observation clocks are distinct.
- Statutory chamber seat inventory: 150 House / 31 Senate. These counts are not a verified list of officeholders, proof of eligibility, a quorum or a passage threshold.
- Special sessions have independent identity and procedural rules; do not map them to a regular session or include them in the primary evaluation without separate specifications. Joint resolutions have separate outcome semantics.
- Source metadata is initially isolated in [src/sources/texas/sessions.ts](../src/sources/texas/sessions.ts), with direct unit tests. Other adapters should use this contract or revise it through #1805; there is no active Texas importer or scheduler yet.

## Official source acquisition

| Source | Scope | Acceptance |
| --- | --- | --- |
| [TLO bulk file policy](https://capitol.texas.gov/billlookup/filedownloads.aspx) | FTP bill history XML, filed reports, text/versions, fiscal notes, analyses, witness lists | Verify exact samples from both chambers/each selected session; follow bulk-use policy; do not mine TLO public pages |
| [Texas LRL](https://lrl.texas.gov/) | Member history, journals and legislative dates | Reconcile official journal vote questions, member choices, corrections, event totals and roster identity; preserve originals |
| [Texas Secretary of State](https://www.sos.texas.gov/elections/) | Certified results and official election records | Projected/certified/qualified/sworn states; retain actual dates and source holds |
| [Texas Ethics Commission bulk](https://www.ethics.texas.gov/data-reports/campaign-finance/downloadable-database/) | Public CSV extracts and codebook, filing/report lineage | Filer identity, amendments, filing/publication dates, duplicate/overlap rules, original receipt and exception register |
| [TEC reports](https://www.ethics.texas.gov/data-reports/) | Lobby disclosures and other public evidence | Attributed context only; no policy stance or forecast movement inferred from registration/contributions |

These are verified public source entry points, not verified downloads or corpus coverage. First priority: bounded 90R prefile receipts with actual collection timestamps, and representative historical samples. No automatic backdating, source-free assertions or synthetic votes.

## Shared architecture and model isolation

Reuse PostgreSQL jurisdiction/session/chamber/person/membership/bill/version/vote/evidence/forecast entities and immutable revisions. Audit default Minnesota SQL and scope every query, route, cache, job, artifact, scorecard and share to the correct jurisdiction/session. Preserve existing Minnesota defaults and behavior. Cross-state identifier collision tests and unsupported-target fail-closed tests are required. No new data store assumed; additive migrations only if reviewed as necessary.

Initial Texas workspace is research-only. Ordinary HB/SB introduction model, lifecycle research and conditional floor forecasts have separate populations and outcomes. Separate HJR/SJR, called-session or special-vote thresholds. Verify adopted 90R rules and official vote semantics; do not copy Minnesota fixed-majority logic. Evaluate Texas-only and possible pooled approaches on predeclared chronological holdouts, against simple baselines and current methodology; no model promotion without the [evaluation standard](EVALUATION_STANDARD.md). Distinguish first public filing from formal introduction, and missing evidence from a negative observation. Retain immutable source hashes, publication/retrieval/eligibility clocks and exact target labels.

## Opening and release gates

1. Public-source feasibility, actual immutable prefile receipts and reproducible staging contracts.
2. Exact 181-seat source-backed projected roster reconciliation, followed by official certification/qualification/oath checks at the appropriate times. Document vacancies and unresolved holds.
3. Independently checked historical inventory/roll calls, evidence denominators, Texas-only scope and Minnesota regressions.
4. Research-only route acceptance on staging; then separately approved production release under #732.
5. Independent state-scoped model validation, frozen artifacts, adopted rules, and an actual pre-vote immutable forecast -> exact official resolution -> idempotent score before claiming prospective forecasting acceptance.

January 12, 2027 is the time-sensitive capture/readiness target, not a guaranteed production-model launch date. Minnesota #287/#310/#1685/#1698 and existing main-changing/protected lanes retain priority; no overlapping production writes, automatic Vercel dispatch or change to serving weights. This document does not assign specific humans/agents or authorize protected execution. The integration owner must coordinate exact-head CI and a safe merge boundary.

# VotePredict V2 status snapshot

This is the October 9, 2026 snapshot of V2. See the [master plan](MASTER_PLAN.md) for the current production baseline and priorities.

VotePredict V2 is no longer a rebuild project. The clean-slate V2 sequence is complete through production hardening, introduction forecasting, current/floor forecasting, immutable revisions, evidence storage, scheduled production forecasting, forecast-vs-actual scoring infrastructure, and the automated 2027-28 Opening Day transition path. The **2027 Opening Day Ready** release-integrity milestone is now complete; the project is in **operate, validate prospectively, and selectively expand** mode.

## Production posture

- Production application: Vercel continues to serve its previously deployed release. Repository production deployments are **paused / manual-only**, not automatically triggered by green CI; any intentional release remains governed by #732.
- Primary database: Neon Postgres with private owner authentication and recovery controls.
- Current/floor serving member model: `member-eb-v1.2-decay180`.
- Current/floor rollback arm: `member-eb-v1.1`.
- Minnesota 2025-26 introduction model: `intro-title-text-eb-v4`, frozen and session-pinned.
- 2027-28 introduction artifact: frozen from completed prior-biennium data and prepared for the future session; it does not use 2027 outcomes.
- Production forecast scheduling: the GitHub workflow is **manual-only / paused** under #732; the already-deployed Vercel cron's actual live state remains **unverified**. No active hourly or daily automation is claimed.
- Source/bootstrap runtime routines: code and test fixtures remain, but Vercel-dependent automatic triggers are paused under #732; previously documented automatic operation should not be assumed active.
- Release migration integrity: the live Neon ledger is reconciled through `0012`, and every Vercel production build now requires an exact repository-vs-production migration-ledger match before the application build can complete.
- Public evidence ingestion: durable collectors and monitoring code exist, but **evidence refresh is suspended**. The manual GitHub refresh workflow still pulls Vercel production environment variables and is not a separately approved direct-Neon path. No production-source freshness was verified during the #847 documentation audit.
- Process-history research: completed and manual-only; the selected enriched process candidate did not earn a prospective shadow or production action.
- Deep research: explicitly unavailable while Vercel AI Gateway returns `billing_required`. Quick forecasting remains independent and operational.

The owner Operations page is the live production source of truth. Its Production readiness panel separates the availability of core Quick/introduction forecasting from optional/blocked modes such as Deep and from 2027-28 source provisioning.

## Data posture

The authoritative Minnesota introduced-bill universe contains 31,010 bills across the 2021-22, 2023-24, and 2025-26 biennia. The current/floor historical corpus contains 1,264 official passage vote events.

The dated Revisor process-history corpus has now been reconstructed across the full 31,010-bill universe under #310. The frozen P2 gate passed with 30,964 parsed/audited bills (99.8517% parser coverage), 46 explicitly source-deferred bills, zero permanent exclusions, zero pre-introduction/post-expiration hard failures, and zero passage-label mismatches. The frozen P3 artifact contains 63,974 leakage-safe event-time lifecycle snapshots with strict calendar-date-exclusive cutoffs. This is research infrastructure only and does not change serving probabilities.

## Durable public evidence

External public evidence is **not synonymous with Deep**. VotePredict has a durable evidence layer built on `source_documents`, `evidence_items`, and provenance/supersession relationships. Evidence can be ingested and displayed without invoking an AI research run.

Current production evidence includes:

- official Minnesota Campaign Finance and Public Disclosure Board candidate-contribution aggregates;
- candidate general-expenditure aggregates;
- independent-expenditure aggregates;
- official member/committee context;
- curated member statements and official news;
- selected interest-group positions and official bill-status facts.

The September 16 status snapshot contained 1,867 campaign-finance evidence rows historically and **453 current unsuperseded campaign-finance context items covering 200 current memberships**. These records are deliberately neutral/context-only and do not mechanically move a member probability.

### What is currently Deep-specific

Deep is the mechanism that performs targeted fresh research for consequential/uncertain members, verifies source-backed directional evidence, applies the evidence-impact policy, and creates a new Deep revision. Its preloaded context currently includes:

- GDELT news-index results for the bill and selected members;
- campaign-finance catalog references;
- deterministic campaign-finance snapshots already available to VotePredict.

GDELT results are an index/discovery surface; article content still requires source verification before it can become evidence.

### What is not yet a durable recurring feed

VotePredict does not yet have a general recurring crawler/ingester for:

- campaign websites and issue pages;
- legislator/candidate press-release archives outside the existing curated evidence;
- arbitrary news article content discovered through GDELT;
- endorsements or organizational scorecards at broad coverage.

Those sources can be added to the durable evidence layer without requiring Deep at ingestion time. The correct architecture is **ingest broadly, preserve source/date/provenance, expose as context, and evaluate separately before allowing a new evidence class to move probabilities**.

Campaign-finance relationships in particular must remain context rather than an inferred vote stance unless an independently evaluated model demonstrates predictive value. A contribution, employer, donor category, or independent expenditure does not by itself establish how a legislator will vote.

## Historical evidence density

**2026-10-09 pivot: #718 is PAUSED, not an active historical source-recovery queue.** The final bounded SF958 pre-vote publication check and five-page official House member-news target-overlap pilot produced **0** new strict directional feature rows. Additional MP3, transcript, Wayback and broad 2021-22 press archive expansion stops under the existing diminishing-yield rule. The [documented decision](evaluation/historical-2021-22-pivot-decision-2026-10-09.md) preserves the verified source leads, failure reasons, and unchanged **9 / 35,510** baseline. Forecast-improvement work instead uses the *already built and frozen* prospective/validation programs [#287](https://github.com/killjoy00/votepredict/issues/287) and [#310](https://github.com/killjoy00/votepredict/issues/310); no 2027 operational activation, model retune, production, or serving action is authorized by this documentation update.

Issue #718 remains open for its primary **2021-22 strict-pre-vote training-evidence** objective. The canonical v1.8 historical feature matrix from #782 preserves the 135,457-row universe and 38 original exact-bill directional rows; combined directional rows total **92**, split **9 / 35,510** in 2021-22, **32 / 49,827** in 2023-24, and **51 / 50,120** in 2025-26. No model fitting or production/serving changes are authorized by this program.

All 11 ranked 2025-26 House cohort-2 applicability tranches are finished (#845; 49 aligned context-only pairs, zero integration-ready). These are not feature-ready records and cannot be claimed as a gain for the 2021-22 primary objective.

**Binding user restriction — 2021 Senate source recovery is PUBLIC SELF-SERVICE ONLY. Do not contact the Minnesota Legislative Reference Library or another office; do not email, call, draft outreach, send requests, solicit digitization, arrange visits, or ask to contact anyone.** Earlier 2021 print-minute request and offline-intake artifacts exist only as historical frozen target/provenance data, not an outreach work queue. If staff-only records are required, mark them unavailable and stop.

An independent public-archive desk pass dated **2026-10-08** found **eight** 2021 Senate indexed meeting agendas explicitly naming **14** frozen priority-bill identities within the exact pre-vote windows for **17** existing candidate-event associations. This is discovery metadata only: **0 recording bytes independently verified, 0 member-specific directional statements adjudicated, 0 evidence/feature rows created**. Follow `docs/evaluation/2021-senate-public-source-audit.md` for individual dated links, rigorous limits and the self-service-only next steps. The older v1.7 2021-22 gap of 35,501 uncovered rows remains the priority (v1.8 did not change 2021-22 coverage).

See `docs/evaluation/historical-evidence-density-program.md` for canonical baselines, closed lanes and the operator safety contract.

**Current cross-project evidence tracker:** [issue #847](https://github.com/killjoy00/votepredict/issues/847) and [`docs/evaluation/evidence-program-scorecard.md`](evaluation/evidence-program-scorecard.md). The scorecard separates dated source-family corpus metrics from the v1.8 **92 strict directional feature rows**, identifies the extra **49 review-only** 2025-26 cohort-2 pairs, and records Vercel/evidence refresh as suspended. #847 now includes an **offline-default, sandbox-only** direct-Neon **read-only** health auditor and manual GitHub workflow, with least-privilege SQL checks and no Vercel dependencies; it is **not provisioned or activated** and cannot write evidence. No 2027 actions, live DB reads or production refreshes are authorized by #847.

## Modeling posture

Retrospective research has now screened member-history decay, participation, issue conditioning, analogue alternatives, process context, richer dated process history, event-level uncertainty, and passage fragility. The strongest accepted production change was 180-day member-history decay.

The recent process-history candidate slightly improved expected chamber vote-count error but worsened passage Brier score in both validation and descriptive test periods, so the frozen gate correctly rejected it.

The project should therefore reduce broad retrospective feature searching on the same 2021-26 floor-vote outcomes. The identified selection problem is now handled as a separate lifecycle research program: model bill advancement/floor access over the full introduced-bill universe, retain member-vote scoring only where an actual floor vote supplies a label, and evaluate the end-to-end source-chamber passage probability against the accepted introduction prior. This is a target/population correction rather than another feature hunt.

The frozen `member-history-cap20-prospective-v1` experiment remains intentionally bound to its declared `member-eb-v1.1` baseline. The current `member-eb-v1.2-decay180` serving model is ineligible for that old experiment; any decay180 cap candidate must be a newly frozen protocol rather than a redefinition of the existing one.

## Structured public-data reassessment

The five structured public-data families have now been reassessed against the same 2021-22 training / 2023-24 validation / 2025-26 descriptive historical Quick replay framework, with strict pre-vote timing and no production weight changes.

- **District context:** the frozen diagnostic did not improve validation enough to clear its gate. Keep at zero weight.
- **Floor activity:** the broader frozen prior same-bill non-passage vote screen had 1,431 covered training member outcomes and 7,454 validation outcomes. It materially improved member-level validation metrics, but validation passage Brier worsened by +0.0029549, above the frozen +0.002 limit, so the signal failed. The narrower official floor-amendment proposer evidence is too sparse for its own member-level frozen screen (5 strict pre-vote training outcomes; 39 validation).
- **Session Daily speech:** historical backfill produced 868 durable evidence rows, but strict member/bill pre-vote overlap is still too sparse for a frozen member-level diagnostic (34 training outcomes; 111 validation; 0 descriptive).
- **Conference conferees:** combined House/Senate historical coverage cleared the predeclared coverage gate (97 training positives; 314 validation), but the frozen diagnostic did not improve validation member Brier/log loss and returned no hypothesis signal. Keep at zero weight.
- **Bill context:** House Research backfill is complete for all targeted historical passage bills (196/196 in 2021-22; 205/205 in 2023-24). Replay overlap was ample (17,674 covered training member outcomes across 169 events; 33,537 validation outcomes across 314 events), but the frozen diagnostic failed because validation passage Brier worsened by +0.0058624, above the +0.002 limit. Keep at zero weight.

No original five-family screen earned a serving change or automatic promotion.

Two final pre-prospective experiments were then frozen before results were observed. A later audit found that the original historical Quick replay could use mutable current bill titles/persisted features in dated replay. The replay has therefore been replaced by `historical-quick-replay-v2`, which derives identity/features from dated official bill text, ignores unsafe persisted historical feature sets, excludes current companion metadata, and enforces stricter historical availability boundaries. The original v1 experiment record is preserved, but its exact retrospective effect sizes are superseded by the v2 robustness results below. Because the 2023-24 outcomes were already inspected, these v2 reruns are robustness audits rather than fresh independent validation.

- **Broad House committee roll calls — corrected v2 robustness:** the same frozen outcome-blind committee corpus and original threshold policy still clear. Validation member Brier improves by **0.0016150**, member log loss by **0.0035121**, chamber Yes-count MAE by **0.2750 votes**, and passage Brier worsens by only **+0.0002050**, inside the +0.002 guardrail. The 2025-26 descriptive member Brier improves by **0.0003697**. This supports continued zero-weight prospective measurement only; no serving weight is authorized.
- **All reconstructable evidence together — corrected v2 robustness:** the 32-feature candidate improves validation member Brier by **0.0049414**, log loss by **0.0102407**, calibration error by **0.0183892**, and chamber Yes-count MAE by **0.9101 votes**, but passage Brier worsens by **+0.0022187**, narrowly above the old +0.002 safety limit. Event-balanced member Brier also improves (-0.0022446), while chamber-balanced member log loss is essentially flat/slightly worse (+0.0004366). The chamber split is decisive: House member Brier improves by **0.0095538** and Yes-count MAE by **2.0661 votes**, but House passage Brier worsens **+0.0077636**; Senate member Brier worsens **+0.0091608** while Senate passage Brier improves **-0.0064433**. Omitting either of the two validation failed-passage events still leaves passage Brier above the old +0.002 guardrail (+0.0022442 or +0.0024288), so the failure is not attributable to only one failed vote.

The broad retrospective **model-tuning** phase is complete. Serving Quick remains unchanged and all new evidence weights remain non-serving. The corrected historical suite says the standalone House committee signal is robust, while a single pooled cross-chamber evidence offset is not chamber-stable and still fails passage safety. Broad retuning on the same 2021-26 outcomes should stop. Targeted historical evidence-density/provenance work under #718 remains active, but it is explicitly outcome-blind, zero-weight, non-serving, and does not authorize model fitting. Prospective accumulation/scoring under `quick-evidence-prospective-v1` remains the path for future promotion-quality evidence.

## 2027-28 Opening Day readiness evidence

The application-level transition path is now rehearsed before any 2027 outcomes exist:

- session/roster turnover and guarded source readiness are automated;
- live Revisor House/Senate bill discovery, status, introduction metadata, and initial text/version persistence are automated;
- the 2027-28 introduction serving artifact is frozen from completed prior biennia;
- prospective production-evidence seeding and non-serving future-shadow activation have deterministic rehearsals;
- a clean-database integration rehearsal runs the full migration chain and simulates January 1, 2027 with synthetic, parser-realistic Minnesota source responses;
- that rehearsal verifies 130 House + 65 Senate memberships, session rollover, bill-universe/status persistence, initial-text hashing, passage-action leakage blocking, prospective cohort seeding, and idempotence;
- the rehearsal found and fixed a real handoff defect in live Revisor persistence: camelCase URL payload keys did not match the PostgreSQL `jsonb_to_recordset` snake_case fields, which would have left bill source URLs null and prevented status refresh selection;
- the repaired path passed PR CI, post-merge main CI, exact-green-main deployment, production scheduler, production Opening Day readiness/bootstrap, and public-evidence refresh checks.

The production-engine preseason rehearsal is also complete:

- a disposable Neon branch was cloned directly from production and confirmed to have the expected pre-rollover state: 2025-26 current, with 2027-28 present but zero memberships and zero bills;
- an isolated Neon rehearsal database on that branch successfully ran the schema path through `0012`, including the approved `DROP CONSTRAINT`/replacement steps in `0011` and `0012`;
- the final constraints include `source_chamber_passage` and the complete process-history stage set;
- a separate temporary Neon migration branch cloned from production successfully applied the prepared one-time production reconciliation and produced an exact 12-entry migration ledger with the expected checksums;
- after explicit operator approval, the same reconciliation was applied to production and verified in place.

The production reconciliation repaired the release-integrity drift found during rehearsal:

- the live production migration ledger now contains exact checksums for repository migrations `0001` through `0012`;
- `forecasts_target_kind_check` now includes `source_chamber_passage`;
- `legislative_stage_events_stage_kind_check` matches the expanded process-history stage set;
- the deployment guard was moved into the Vercel production build because `vercel env pull` intentionally redacts sensitive database credentials on external runners;
- the first live guarded production build proved the final design by reporting `expected: 12`, `applied: 12`, and zero missing, unexpected, or checksum-mismatched migrations before completing the Next.js build;
- the exact-main production deployment reached READY, after which scheduler, Opening Day readiness/bootstrap, and public-evidence refresh checks passed;
- the production runtime smoke passed database, health, cron-authentication, Quick-run, and revision checks and failed only on the separately known Deep `billing_required` condition.

## Current gaps

1. **Lifecycle prospective validation.** Full-universe lifecycle phases P2-P7 are complete and frozen under #310. A post-freeze chronology-safe bill-language robustness screen found no proper-score gain from open-vocabulary words (validation selected lexical scale 0), but modest incremental signal from structural language cues beyond P5, with Brier/log-loss/calibration improvements in 2023-24 and smaller same-direction improvements in 2025-26. This remains retrospective development evidence only and does not alter P8 or serving. The P8 prospective plan and exact 2027 model package are also frozen before any 2027-28 data existed (model-content SHA-256 `abcf583153939d46aa021dccf2afe61d698ad4538a981059cdee265c03166a65`). P7 `substantive_vehicle_passage_v1` adds 651 direct-vehicle positives to the 654 strict bill-number passages (1,305 total), with frozen label SHA-256 `5b18378725c736dd4eceb37992fd4295cbd779e24e3cdd92123f28192ab75eec`. The unchanged accepted v4 ranking signal transfers to the secondary target (ROC-AUC 0.78341) but is materially under-calibrated because it was trained for the narrower strict target. No recalibration or serving change is authorized. P8 clean 2027-28 prospective validation is the remaining lifecycle phase.
2. **Deep availability.** Deep is explicitly unavailable while AI Gateway returns `billing_required`. If Deep remains a core product mode, billing must be enabled and a successful persisted evidence/revision smoke should be required before re-enabling it.
3. **Prospective production evidence.** The production scorecard infrastructure is built and the single unified `quick-evidence-v1` candidate is frozen for 2027-28 Quick revisions. It records the serving base probability, a bounded non-serving evidence candidate probability, and the complete as-of feature vector. The project still needs real pre-outcome forecasts that later resolve to official votes before promotion-quality scoring is possible.
4. **Durable external-evidence breadth.** Campaign finance, campaign-site ingestion, and systematic House/Senate member-primary publication capture are durable. The press/article lane now uses a 120-day live-discovery window with higher per-member review caps and a 44-source historical Wayback universe spanning statewide, regional, community, culturally focused, student-media, public-affairs television, radio-network, broadcast/public-radio, and business/trade publishers. The completed v3 broad review raised historically timed local/trade news from **112 to 410 items** (**+298**), with **138 / 113 / 159** items across 2021-22 / 2023-24 / 2025-26; post-retry verification is workflow `37090752375`. The completed final depth pass then re-ran the same 44 sources at the collector's 40-capture-per-source hard ceiling and raised the canonical corpus to **948 historically timed items**, a further **+538** over the broad-pass baseline, split **313 / 273 / 362** across 2021-22 / 2023-24 / 2025-26; final read-only verification is workflow `37095808223`. A temporary deep-pass `local-trade-news-history-v4` bookkeeping identity was repaired back to canonical `local-trade-news-history-v3` in workflow `37095431102`: 422 legacy rows were examined, 187 true duplicates were removed, 235 valid v4-only rows were canonicalized, and 135 evidence relationships were rewired without changing article content, provenance, evidence semantics, or serving/model behavior. Historical article acceptance includes unambiguous legislator-name matches so local district reporting is not discarded merely because it omits a generic “Minnesota Legislature” phrase. The first broadened live refresh inserted 4 verified publisher-news articles and 38 member-primary publications across 24 memberships. Generic publisher-verified news remains supplemental, context-only, and non-mechanical. Operations exposes news coverage and prospective-corpus accrual metrics so remaining yield gaps are measurable.

## October operating plan

### P0 — operate release integrity and core forecasting

- Keep the production migration ledger exact; future production builds fail closed on missing, unexpected, or checksum-mismatched migrations.
- Keep Deep explicitly unavailable until AI Gateway billing is enabled and the real persisted Deep smoke passes.
- Keep Quick independent from Deep availability.
- Keep the Production readiness panel as the at-a-glance source of truth for serving model, introduction integrity, scheduler health, Deep state, durable evidence, source warnings, and 2027-28 provisioning.
- Treat any future schema migration as a release artifact that must be reconciled before the corresponding code can become production-ready.

### P1 — operate and deepen the non-Deep durable public-evidence program

- [x] Implement the official CFB finance refresh path in the durable evidence collector; **automatic refresh is currently paused** under #732.
- [x] Implement Minnesota SOS campaign-site discovery and bounded rotating issue/news/about capture; the existing scheduled rotation is **paused** under #732.
- [x] Add deterministic House member-news and Senate caucus member-primary source registries keyed to stable legislator identity.
- [x] Capture recent member-primary publications with content hashes, canonical URLs, publication/capture dates, and supersession history.
- [x] Expose member-primary publication health in Operations and the publications themselves on legislator profiles.
- [x] Keep all newly captured public evidence non-mechanical by default.
- [x] Improve generic publisher-verified news discovery without weakening publisher-page verification: common-name aliases, per-member result fairness, multi-provider union, and GDELT rate-limit backoff.
- [x] Broaden press/article review depth: 120-day live-news discovery, higher verified-article caps, 44-source historical local/trade archive universe, per-source path hints, member-name acceptance for district reporting, and a final 40-capture-per-source deep archive pass.
- [x] Expose news-member coverage, latest-batch yield/failures/no-lead counts, and prospective-corpus age in Operations.
- [x] Raise the implemented web-evidence batch cap to **24 members per run** and deepen bounded member-primary/news capture; no recurring production refresh currently executes from the paused workflow.
- [x] Supersede the unactivated availability-only evidence protocol with one unified `quick-evidence-v1` candidate before any 2027 Quick revision existed.
- [x] Add deterministic exact-bill support/opposition extraction for verified member-primary and campaign pages while keeping extracted items non-mechanical outside the Quick Evidence shadow.
- [x] Add official prior same-bill/companion passage votes to the same Quick Evidence feature vector.
- [x] Record finance, campaign, member-primary, news, source-diversity and freshness features in the same vector with zero directional weight until validated.
- [x] Cap the unified candidate at ±1 logit and persist base/candidate probabilities without changing serving Quick.
- [x] Keep the finance-only retrospective screen as a hypothesis-only component diagnostic under the unified protocol.
- [x] Record historically reconstructable prior same-bill amendment/motion/procedural/other vote counts in the unified Quick Evidence vector at zero weight, with same-day rows excluded.
- [x] Add a frozen retrospective structured-legislative component diagnostic using 2021-22 training, 2023-24 validation, and 2025-26 descriptive scoring.
- [x] Add fail-closed dated sponsorship reconstruction from official Revisor current-author state plus dated author additions/strikes, record `billAuthor` inside the single Quick Evidence vector at zero weight, and freeze an authorship component diagnostic.
- [x] Adopt `evidence-quality-sponsorship-support-v1`: verified sponsor/co-sponsor/authorship is semantically supportive exact-bill evidence, with dated Revisor authorship authoritative and `billAuthor` remaining zero-weight/non-mechanical unless separately promoted.
- [x] Add official House floor-amendment proposer/disposition capture at zero weight.
- [x] Add official conference-committee appointment capture at zero weight.
- [x] Add exact-bill named-member legislative speech/reporting capture at zero weight.
- [x] Add official Minnesota Secretary of State district election context at zero weight.
- [x] Add nonpartisan House Research summary and official fiscal-note context at zero weight.
- [x] Add zero-weight prospective House committee-roll-call capture to the future Quick Evidence corpus under a newly frozen pre-activation protocol; historical Quick v2 robustness confirms the standalone signal still clears, but no serving weight is authorized.
- [x] Add Quick Evidence accrual/schema/source-yield monitoring plus a sealed paired scorecard and disposable end-to-end lifecycle rehearsal.
- [ ] Accumulate enough real prospective/as-of forecasts and outcomes to open the frozen `quick-evidence-prospective-v1` 40 / 2,000 / 50 primary-scoring gate.

### P1 — finish bounded historical evidence density (#718)

- [x] Reconcile the historical Evidence Quality substrate and preserve the 135,457-row universe.
- [x] Recover and semantically review the first 25-source 2021-22 P2 cohort.
- [x] Recover and semantically review the remaining 40 fresh 2021-22 P2 source bodies.
- [x] Canonicalize strict-pre-vote applicability through a fail-closed semantic gate and freeze historical feature matrix v1.7.
- [x] Preserve exact-bill semantics unchanged while adding only explicitly reviewed applicability rows.
- [x] Keep all new historical evidence context-only, mechanically non-actionable, zero-weight, outcome-blind, and non-serving.
- [ ] Freeze and publish the GitHub-only cross-session target-gap inventory from v1.7.
- [ ] Use the 2025-26 gap map for the next bounded newer-session source-recovery inventory, then 2023-24 after that lane reaches its stop rule.
- [ ] **Paused by the 2026-10-09 decision:** reopen 2021-22 only on a genuinely new independently proven source/proof surface that yields qualifying strict-pre-vote member-event rows; do not reopen exhausted Session Daily, House-attachment, media, or other closed archive lanes.

### P1 — prepare 2027-28

- [x] Create/test the 2027-28 legislative session and roster turnover pipeline.
- [x] Automate live Revisor bill-universe, status, introduction, and initial-version ingestion.
- [x] Train/evaluate/freeze the 2027-28 introduction artifact using only completed prior biennia.
- [x] Verify the frozen prospective production-evidence cohort and eligible future shadow protocols activate correctly without outcome use.
- [x] Rehearse the full application transition against a clean disposable PostgreSQL database in CI.
- [x] Validate a disposable Neon production clone has the expected pre-Opening-Day baseline.
- [x] Execute the complete Neon schema write rehearsal through `0012`, including the constraint-replacement migrations.
- [x] Validate the one-time production migration reconciliation on a temporary Neon branch cloned from production.
- [x] Apply and verify the production migration reconciliation through `0012`.
- [x] Prove the fail-closed migration-ledger guard in a real Vercel production build.

### P1 — build the full introduced-bill lifecycle evaluation

- [x] Define the lifecycle target decomposition, state-machine rules, leakage policy, metrics, and promotion boundaries in `docs/evaluation/introduced-bill-lifecycle-program.md`.
- [x] Record the pre-expansion process-history baseline: 31,010 introduced bills, only 660 previously classified/excluded by the process crawler, and 7,819 parser stage events.
- [x] Expand dated Revisor process-history ingestion from passage-voted bills to all introduced bills, deriving official status endpoints when stored URLs are absent.
- [x] Reach and audit the process-source coverage gate, including per-session stage counts, source exclusions, date sanity, and reconciliation with known passage/expiration outcomes.
- [x] Freeze and build event-time lifecycle snapshots over the complete introduced-bill universe.
- [x] Establish stage-only and stage+elapsed-time lifecycle baselines before adding public evidence.
- [x] Test evidence families against the lifecycle stage they actually predict rather than forcing every signal into the conditional floor-vote model.
- [x] Combine lifecycle/floor-access probability with conditional member/chamber passage and score strict source-chamber passage across all introduced bills.
- [x] Define any companion/substantive-vehicle outcome separately with an outcome-blind frozen lineage rule.
- [x] Freeze the P8 2027-28 prospective lifecycle capture/evaluation contract before outcomes accrue.
- [x] Freeze the exact P8 model artifact from completed 2021-26 history before any 2027-28 outcomes accrue.
- [ ] Activate immutable daily P8 lifecycle capture before 2027-28 outcomes accrue.

### P2 — measure rather than tune

Once 2027-28 begins, keep the serving model stable long enough to accumulate genuinely prospective evidence. Resolve real production forecasts to official outcomes, score Quick, and build paired Quick-vs-Deep observations if Deep becomes operational. Resume model research only when new evidence identifies a concrete failure pattern worth testing.

## Project milestone

**2027 Opening Day Ready — achieved for the pre-session production transition path.**

- core Quick/introduction production readiness is green;
- Deep is explicitly unavailable pending AI Gateway billing and does not block Quick;
- 2027-28 session/roster ingestion is automated and guarded;
- the 2027-28 introduction artifact is frozen and deployed;
- Quick model and prospective protocols are frozen before in-scope outcomes;
- scheduler, source-readiness/bootstrap, and durable public-evidence production checks are green;
- disposable PostgreSQL and Neon preseason rehearsals are complete;
- production migration ledger is reconciled through `0012`, and the deployment drift gate is active and proven;
- no manual production database preparation is required when the first 2027 bills arrive.

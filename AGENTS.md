# VotePredict repository guidance for coding agents

## Governing workflow (all jurisdictions)

Every state (Minnesota, Texas, and any future jurisdiction) progresses **independently** through the three-stage pipeline defined in [`docs/JURISDICTION_WORKFLOW.md`](docs/JURISDICTION_WORKFLOW.md):

1. **Gather evidence** — collect all verifiable public evidence for every legislator (bill votes, committee votes, authorship, websites, campaign finance, media interviews, questionnaires, scorecards, prior service).
2. **Wire evidence** — ingest it into canonical state-scoped database tables/contracts consumed by **both** end-user UI presentation and forecasting inputs (not dead-end offline files or uncalled preview overlays).
3. **Predict future votes** — use wired evidence to produce, persist, and prospectively score member and chamber vote predictions.

Every task should state which jurisdiction and stage (1, 2, or 3) it advances and how it connects to the live UI or forecasting runtime.

## Current work queue

Use the [master plan](docs/MASTER_PLAN.md) alongside [`docs/JURISDICTION_WORKFLOW.md`](docs/JURISDICTION_WORKFLOW.md) to pick and scope VotePredict work. The December 2 pre-general campaign-finance prerequisite (#1693) is complete. Reuse existing bounded, protected source acquisition and exact-original verification; never count a failed search as an exception. Earlier plans, research notes and source receipts record their own dated scope. Keep a deferred item out of the active queue until its reopening condition is met.

## End-to-end completion without owner bottlenecks

The repository owner explicitly prefers that agents carry authorized work through implementation, tests, review, merge and any requested launch without requiring the owner to write special GitHub issue comments, click manual GitHub Actions dispatch buttons, paste secrets or repeatedly approve ordinary steps. On October 15, 2026 the owner specifically asked that no routine work in this repository be gated on their personal intervention.

For **new read-only audits and routine CI workflows**, prefer automatically triggered jobs on reviewed `main` commits, with independent keyless verification and strict scope checks before a secret-bearing job. Keep GitHub secrets in their existing protected environments, never in logs, PR text, artifacts or source code. Report deterministic safe success/failure results and keep a documented path to retries through a freshly reviewed commit.

For **requests to merge or deploy**, complete the approved action and verify the actual final state when tools and repository permissions permit. Use existing automated CI, branch-protection rules, code checks and deploy/test verification as safeguards rather than inserting a custom owner-authored approval comment or one-off manual secret gate. Read and honor task-specific limits on production mutations, model/forecast updates, historic data eligibility and external contact.

This owner preference is **not blanket approval for unrelated destructive changes**, unauthorized secret access, unrequested production data writes, new model training/serving changes, or bypassing security and GitHub platform branch/environment protection requirements. If a separately configured required reviewer or unavailable API truly blocks execution, state exactly which platform requirement remains instead of claiming the pipeline ran. Never weaken protected-branch or secret-isolation controls merely to remove a prompt.

## Database deployment: standing owner authorization (2026-10-15)

**The owner explicitly confirmed that GitHub already has a usable database deployment secret. Do not ask for a new Neon key, the owner's password, a personal GitHub dispatch, or renewed owner consent to carry through an in-scope database audit, migration, or deployment. Run the existing GitHub Actions path yourself after tests and CI.** This current instruction overrides older suggestions that the ChatGPT Neon connector or the owner must supply a different database credential.

- Existing protected workflows provide `secrets.NEON_API_KEY` and `vars.VOTEPREDICT_NEON_PROJECT_ID`; `vars.VOTEPREDICT_MEDIA_EXISTING_DATABASE` can select an existing database where needed. The optional legacy `secrets.DATABASE_URL_UNPOOLED` might not be configured, and is not a prerequisite for Neon API-key-based discovery.
- The working implementation is `src/operations/senate-media-neon-api-readonly.ts` using the existing VotePredict project and **independently marked default branch**. Reuse `.github/workflows/evidence-neon-github-credential-preflight.yml` and the protected `evidence-readonly-sandbox` workflow pattern rather than provisioning a new project, branch, role or credential.
- GitHub secrets are usable inside eligible Actions runners, not necessarily exposed to ChatGPT's independent Neon connector, local development tools or PR jobs. **Connector discovery failure is not a credential blocker.** Use checked-in automation; never expose keys/URLs/passwords in repository files, console output, issue comments or artifacts.
- For read-only investigations, execute bounded static SQL inside a verified `REPEATABLE READ READ ONLY` transaction and explicitly `ROLLBACK`. For actual requested writes, migrations or backfills, require independently verified source data, schema/ledger validation, idempotent bounded plans, green tests and post-deployment verification. Run the guarded deployment workflow without another chat approval round-trip when those criteria are met.
- Preserve GitHub branch protection, required environment reviews if configured and task scope; report a specific platform blocker if one exists. Do not invent a manual consent step. This existing Neon deployment path is separate from the Vercel application deployment pause and does not authorize unrelated changes to serving models, forecasts, historical source interpretation or destructive SQL.

## Senate historical source audits

Issue #864 involves original 2021-2025 Minnesota historical Senate records and 2026 current context. Keep all original dates, person/district terms, source fingerprints and evidence types distinct. A candidate-owned campaign statement does not certify a Senate vote or an automatically admissible forecast feature; historic archive capture date is not necessarily first authoring/publication. Treat absence in a bounded database query as an observation, not proof the original statement never existed.

**#864 candidate website prediction research (owner clarification, October 15, 2026):** The research question is whether **text observed on a candidate-owned website before a vote predicts that later vote**. Do **not** require subjective verification that a snippet is a sincere or authoritative policy position, personally spoken, or an independently proved legislative vote. The minimum is reliable candidate-owned original page provenance, literal website text, an authenticated archived observation time, and a strict as-of cutoff. Preserve the source observation date as distinct from original authorship date. Mark website text as eligible for a deliberately selected historical evaluation lane without automatically changing Quick/Deep serving model weights or treating a campaign claim as an actual vote. See `docs/evaluation/senate-864-candidate-website-asof-minimal.md`. Query existing Neon only inside documented read-only transactions with explicit rollback and private-data-safe results unless a separate concrete user request expressly authorizes a mutation.

# Jurisdiction Workflow: Evidence → Wiring → Prediction

Every state jurisdiction in VotePredict (Minnesota, Texas, and any future state) follows the same three-stage product workflow. **Each state progresses independently through these stages** behind strict jurisdiction isolation (`jurisdiction_id` / state-scoped routes, data, and models). Progress, holds, or freezes in one state must never block or leak into another state.

## The Three-Stage Pipeline

### Stage 1: Gather Comprehensive Legislator Evidence

Collect all verifiable public evidence available for every legislator in the jurisdiction, across both returning members and incoming/projected members:

- **Legislative record:** floor votes on bills, committee votes and motions, bill authorship/co-authorship/sponsorship, bill versions and amendments, and relevant prior legislative or local government service.
- **Public statements and positions:** official legislator websites, campaign websites and issue pages, press releases, candidate questionnaires, media interviews, floor/committee remarks, and interest-group scorecards or endorsements.
- **Campaign finance and context:** candidate contributions, expenditures, independent expenditures, lobby disclosures, and district/election context.

**Stage 1 discipline:**

- Retain source URL, content SHA-256, observation/publication timestamps (as-of safety), and exact legislator/bill identity keys.
- Preserve raw semantics: missing data is recorded as *unknown*, campaign finance is factual context rather than an assumed stance, and procedural/committee votes remain distinct from final-passage votes.
- Avoid indefinite diminishing-return archival loops: once core legislator coverage is solid, advance evidence to Stage 2 instead of endlessly chasing marginal historical edge cases.

### Stage 2: Wire Evidence for Both Presentation and Forecasting

Ingest and normalize Stage 1 evidence into VotePredict's canonical, jurisdiction-scoped database and shared read contracts so the application can query it cleanly for **both** purposes:

1. **End-user presentation:** legislator profiles, bill views, issue/topic workspaces (such as gambling intelligence), and evidence drill-downs with inspectable source links and dates.
2. **Forecasting inputs:** a unified, as-of-safe evidence/feature read interface consumed by the forecasting engine (Quick, shadow candidates, and Deep research).

**Stage 2 completion rules (anti-drift):**

- Evidence is **not** wired if it exists only in offline JSON files, local staging scripts, unmerged draft PRs, or isolated preview modules that neither the UI nor the forecast runtime calls.
- Prefer canonical database ingestion (tables/views + generic jurisdiction adapters) over proliferating one-off, per-bill hardcoded TypeScript/JSON overlay files.
- Keep presentation and prediction reading from the same underlying durable store so what the user sees on a legislator's profile matches what the model can inspect at forecast time.

### Stage 3: Use Wired Evidence to Predict Future Votes

Use the Stage 2 dataset and evidence contracts to generate, persist, and prospectively score predictions of future legislator and chamber votes:

- **Introduction forecasts:** unconditional originating-chamber passage probability at bill introduction.
- **Current/floor forecasts:** calibrated member-level vote probabilities (using prior voting history, substantive bill analogues, and validated wired evidence) aggregated into chamber passage probabilities and expected vote ranges, with inspectable supporting evidence.
- **Prospective scoring and iteration:** persist immutable pre-vote forecast revisions with exact as-of cutoffs, resolve them against official roll-call outcomes, and use held-out/prospective scorecards to promote evidence signals that empirically improve accuracy.

**Stage 3 completion rules (anti-drift):**

- Provenance, leakage controls, and evaluation standards exist to make predictions **trustworthy**, not to keep forecasting permanently disabled or stuck at zero evidence weight indefinitely.
- Every active jurisdiction must maintain a clear, executable path from wired evidence to live prospective predictions and outcome scoring.

## Sequential Stage-Gate Rule

Within each state jurisdiction, stages progress **sequentially**:

- **Stage 1 must be substantially complete before investing in Stage 2 wiring**, and **Stages 1 & 2 must be substantially complete before activating Stage 3 live predictions**.
- "Substantially complete" is a practical engineering standard, **not** a rigid numeric threshold (e.g. 99% is not a hard gate) — it means core legislator coverage across votes, committees, websites/statements, finance, and policy records is gathered and cleanly wired before spending effort on downstream stages.
- Because states are completely independent, one state's stage hold never blocks another state from advancing through its own stages.

## Operating Rule for Agents and Contributors

Before starting any new evidence, schema, UI, or modeling task for a state, identify:

1. **Which state** the work serves (never mix jurisdictions);
2. **Which stage (1, 2, or 3)** it advances — and verify the prior stage for that state is substantially complete before starting a downstream stage; and
3. **How it connects end-to-end** (if Stage 1, how it will enter the canonical store; if Stage 2, which UI and/or forecasting runtime path will actually consume it; if Stage 3, which model/evaluation/prospective surface uses it).

Do not add dead-end research artifacts or disconnected preview adapters without an explicit path into the live application presentation layer and forecasting runtime.

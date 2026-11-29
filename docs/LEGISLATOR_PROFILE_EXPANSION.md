# Legislator profile expansion

## Phase 1: longitudinal voting record

The private profile links to a dedicated, owner-gated voting record page. It uses the existing accepted vote_events, member_votes, memberships, legislative_sessions, chambers, bills and source_documents tables. It performs SELECT-only queries, does not add migrations or external services, and does not feed any model, evidence eligibility or prospective evaluation. No Vercel deployment is authorized by this work.

The ledger exposes recorded questions (first 500 characters), stored bill labels, vote type, date, observed choice, recorded chamber tallies/outcome, recorded party/chamber comparison and original source links. Each filter operates on the recorded corpus; results are paginated in the server render, not sent in bulk to a client component. Current titles are not a substitute for historically proven bill text.

One event/membership pair is counted once. Identical name aliases collapse, conflicting choices are explicit and not binary. Unlinked records and cross-session/chamber membership mismatches do not enter comparison denominators. Other choices are not absences or negative votes. The chamber comparison excludes the legislator, uses identical final-passage events with binary subject and peer choices, and averages per-event peer shares. Party comparison excludes the subject, unknown/unaffiliated party labels, fewer than three recorded same-party binary peers, and ties. Session-level party labels may not represent intra-term party switches; the profile's existing overview uses a different comparator. No comparisons imply ideology or coordination.

## Follow-on scope

- Proven committee assignments/actions and sponsorship history, with attribution, dates and source links; never infer a committee vote from attendance or sponsorship from bill text.
- Searchable policy/evidence library with retained original sources, separate dates and verification/eligibility labels; do not expose staged or unadjudicated claims as canonical facts.
- Verified resolved-forecast accuracy by member using pre-outcome immutable revisions; distinguish genuinely prospective from historical replay and missing outcomes.
- Historical and projected 2027 directory support only where identity/roster status is explicit. Do not prematurely treat projected members as sworn-in legislators.
- Finance improvements based on exact original reports with correct reporting-period/version distinctions; no inferred policy positions from contributions.

Each later slice should preserve model/serving immutability, existing evidence permissions, owner-only access and the manual-only Vercel policy.

# Legislator activity dossier

Owner-gated, SELECT-only presentation at /dashboard/legislators/[legislatorId]/activity. No new ingestion, migrations, serving changes or deployment.

Sources:
- Senate bill author inventory (linked membership/session/chamber only, exact bill ID).
- Existing revisor-authorship-v3 metadata (both chambers, explicit resolved membership and legislator IDs, current list and dated add/strike events separately).
- Stored accepted source-chamber passage events for the exact bill and session, never companion passage or enactment.
- Senate role observations and their source snapshots (raw/unverified, not a certified committee roster).

Group by bill and membership; preserve receipts and labels, do not derive a historical author roster or infer a role from list position in the Revisor metadata. Senate inventory role labels may reflect its existing first-listed convention. Keep source dates, retrieval dates and stated role start/end distinct. Exact duplicate role observations collapse with receipt count and retrieval range. No absence or completeness inference. Counts are not effectiveness rates. No House role dataset is claimed, no committee vote or attendance is inferred from a role observation, and no staged material is promoted into accepted evidence. Remaining activity: independently validated committee ballot source view, historical/2027 directory routing, finance and safe individual forecast accuracy.

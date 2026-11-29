# Legislator evidence library

The owner-only evidence library at /dashboard/legislators/[legislatorId]/evidence exposes all existing member-linked evidence items through source-family, original membership, record-kind, supersession and literal search filters. Counts are stored evidence items, not distinct facts or unique source documents. Non-superseded is the default; previous versions are explicitly labeled and remain browseable. The server fetches a single 24-record page with parameterized SQL in a repeatable-read read-only transaction.

Source quality, evidence kind, stance and stored publication date are database labels, not independent proof of a policy position or historical public availability. System retrieval and record creation timestamps are shown separately. No raw archive/staging tables, new collection, evidence admission, model or serving changes, external research, migrations or production writes are part of the library. A member-linked row is necessary for inclusion; a bill-linked but unassigned item is not a legislator claim.

A future profile expansion may surface specifically reviewed exact originals from the 2027 intake after their identity and display eligibility are verified. Do not treat an archive capture as original publication or automatically expose unreviewed leads.

# HF100: original House passage and repassage

| Date | Exact action | Recorded roll | Printed journal | PDF leaves |
| --- | --- | --- | --- | --- |
| 2023-04-25 | House final passage as amended | 71–59 | 6990–6991 | 166–167 |
| 2023-05-18 | House repassage as amended by Conference | 73–57 | 9561–9562 | 549–550 |

The bill anchor on each preceding leaf and the adjacent action, question,
complete named roll and outcome on the following leaf are required. The
official House vote details agree with both journals, name by name and side by
side. All 260 recorded choices reconcile to 130 different same-session LRL
members per roll through the existing House vote rows in a read-only
rolled-back transaction. The detail page is already the pinned source for
these 260 rows, so this is a provenance improvement, not 260 new votes.

The actual input assembly preserves each existing vote key and historical
bill parent, upgrades the primary source to the matching journal original and
keeps the prior House vote detail as supporting evidence. It leaves an
existing row unchanged before the source-proof cutoff, if a roll is only
partially attributed, or if the exact person, vote row or stored source
changes. Neither vote alone establishes a stance on an individual provision
or a separate as-voted version attachment. No forecast scoring, deployment,
database write or new serving behavior is enabled.

To verify the retained original bundle, run
`python3 scripts/verify-mn-hf100-house-originals.py <originals-directory>`.

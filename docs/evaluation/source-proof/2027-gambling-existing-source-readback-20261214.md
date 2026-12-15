# December 14 existing-evidence reuse and coverage checkpoint (#1696)

Primary snapshot: 2026-12-14T16:12:11.383Z; read-only repeatable read, primary. Exact main snapshot 815a33dbe62ae3d904b5a0465db94efa5d2237a1. No protected slot, activation, source retrieval, production write or deployment. Separate agent owns Minnesota acquisition.

- 201 members / 13 topics / 2,613 cells; 1384 distinct reviewed member refs, 1057 direct refs, 151 members with direct reviewed evidence; 65 have at least one direct ref with an exact URL retained-receipt candidate. 86 have direct reviewed refs but no such candidate in this bounded exact-URL readback; not proof of absence.
- 380 distinct exact URLs: {"retained_receipt_candidate":14,"body_hash_match_review_needed":0,"metadata_or_review_only":26,"no_exact_url_match":340}. 377 route groups: {"retained_receipt_candidate":14,"body_hash_match_review_needed":0,"metadata_or_review_only":26,"no_exact_url_match":337}. Direct references: {"retained_receipt_candidate":179,"body_hash_match_review_needed":0,"metadata_or_review_only":360,"no_exact_url_match":518}.
- **Not independent acceptance:** URL matching does not establish the named choice, author date, quote, question, or exact version. Multi-source refs may require more than one original; one matching source is only a candidate. Raw receipt hash, body SHA/length, retained flag, non-serving flags and either terminal event pair or exact linked source receipt checked. Source-document matching body is separate; metadata only never counts as retained. Nested district and finance receipts and nonexact aliases require separate review; no absence inferred. No current position, canonical or model-weight changes.
- Next: prioritize direct retained and body-hash candidates (179 distinct direct member refs), validate each against exact proof and member identity; preserve procedure/package/context, merge by member+reference not topic. Reuse current Minnesota batch proofs and Michigan 13 retained substantive vs one procedure hold, not new acquisition. Finance remains a separate context-only inventory. The gap register is a candidate prioritization, not authorization; coordinate existing government owners and resolve aliases before acquiring any missing sources.

## Group census

| Group | Members | Direct reviewed evidence | At least one direct retained-receipt candidate | No direct reviewed evidence |
|---|---:|---:|---:|---:|
| all | 201 | 151 | 65 | 50 |
| incoming | 51 | 11 | 7 | 40 |
| returning | 150 | 140 | 58 | 10 |
| house | 134 | 96 | 51 | 38 |
| senate | 67 | 55 | 14 | 12 |
| DFL | 116 | 81 | 38 | 35 |
| R | 85 | 70 | 27 | 15 |

## Topic census

| Topic | Direct reviewed members | Direct retained-receipt candidate members | No direct reviewed evidence |
|---|---:|---:|---:|
| sports | 83 | 55 | 118 |
| mobile_sports | 3 | 0 | 198 |
| retail_sports | 4 | 0 | 197 |
| tribal_exclusivity | 9 | 0 | 192 |
| racing | 118 | 54 | 83 |
| charitable | 108 | 48 | 93 |
| electronic_pulltabs | 87 | 0 | 114 |
| casino_expansion | 5 | 0 | 196 |
| online_emerging | 56 | 1 | 145 |
| tax_revenue_regulation | 80 | 48 | 121 |
| safeguards | 24 | 6 | 177 |
| general_expansion | 13 | 1 | 188 |
| lottery | 81 | 2 | 120 |

See the JSON for all member/topic cells, exact reference and URL state, evidence hashes/receipt pointers (no source bodies), and ranked deduplicated route groups; SQL reproduces the bounded read-only census. This supplements rather than replaces the immutable December 7 audit.

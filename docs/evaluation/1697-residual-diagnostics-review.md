# Minnesota residual diagnostics for #1697

[The independent preparation decision](https://github.com/killjoy00/votepredict/issues/1698#issuecomment-7666106156) permits review of this code. No source fetch is authorized. Nothing in this change installs an Actions workflow or adds an authorization file.

The v15 ledger records 858 staged decisions and 140 holds. These diagnostics cover only 63 of those holds. The official SF4062 conflict and 76 others remain outside the operation.

| Scope | Keys | GET limit | Byte limit |
| --- | ---: | ---: | ---: |
| Alternate sitting SF802 | 14 | 2 | 2,799,416 |
| Printed header g5 | 20 | 9 | 4,637,594 |
| Missing locator g11 | 16 | 16 | 3,742,708 |
| Missing locator g19 | 3 | 4 | 5,184,469 |
| Special session 251 journal only | 10 | 1 | 804,460 |

## Independent review boundary

Before any activation, independently inspect the exact runner, inactive template and scope digest. Confirm that the archive still lacks the special-session journal. If the journal has been retained, hold this packet and use the existing body separately. No GET for the four special-session detail records is allowed.

The runner requires a separate disposition on #1698 for one push. Its authorization file must be the sole addition to the reviewed head, at `docs/evaluation/source-proof/2027-minnesota-residual-diagnostic-authorization.json`. The reviewer must check the actual disposition URL and its decision. The local gate validates structure, checkout ancestry, file identity and the approved scope, and does not authenticate issue authors. Authorization fields are defined in `validateApproval`. A changed runner or changed budget requires new review.

The only activation diff permitted by the gate is addition of `.github/workflows/1697-residual-public-research.yml`, byte-identical to the template with the authorization commit and blob in place of the two placeholders. Keep the template inactive until review of that exact packet. No retries or redirects. A run must be the first attempt on the existing evidence branch. The gate rejects a PR, another branch, changed predecessor, dirty tree, other changed paths or configured database credentials.

## Reconciliation

Compare each first-attempt summary with the table and each source digest with its individual pin. Preserve all 63 keys even if a fetch or parser fails. Inspect the source error rows, raw header excerpts, truncation flags, complete rosters, question, outcome, bill and actor, adjacent-page antecedents, rejected competing events, and any date evidence before requesting a new independent decision. Never infer an overnight date, printed page, or identity from the tally alone. All diagnostic outputs remain held even for unique matches. No raw bodies are retained or admitted.

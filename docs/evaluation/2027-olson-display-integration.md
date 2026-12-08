# #1685 — Expanded Olson profile display integration boundary

The current owner-only profile continues to use the merged, nine-journal pinned floor manifest. This PR does not import or approve #1735. It adds a paginated/filterable UI for existing accepted choices and prepares an isolated adapter for the expanded handoff.

The exact source-review handoff at `28e797ef1bcbd55dfd05e6e0ff27b356094145e7` accounts for 188 indexed entries, 1,504 named floor choices, 252 named committee decisions and 28 unlisted floor markers. The 28 are not votes. 216 floor choices and 33 committee decisions reference nine already-retained sources in the handoff; 1,288 floor choices and 219 committee decisions require 155 additional originals. Retained source does not imply an approved decision. Of the 216 old pins, seven use a newly extracted context hash linked to the old hash; require the exact prior digest where changed.

## Future integration requirements

1. The #1697/#1735 owner must finish review and merge the exact approved index, four ordered floor manifests, committee manifest and nonchoice manifest. The archive operator owns actual receipt/byte and terminal-ledger verification. Do not accept `originalRetained` or comment links as proof.
2. Review the exact snapshot and pin its `olsonHandoffDigest` in server-owned code only after the operator approves display integration. Compute it from the reviewed JSON array in the documented order. Do not compute a digest at runtime and immediately treat it as approval; do not take approval from request inputs.
3. Map only actual independently verified archive original receipts into `VerifiedOlsonOriginal`. The existing nine-journal SQL/receipt scope does not authorize 155 more journals: use the operator's final actual archive receipt format, member identity, byte length and SHA-256, receipt SHA and terminal ledger contract. Do not create a parallel archive, bypass the operator, broaden the existing 201-row SQL guard, or assert a new ledger batch before it exists. Keep metadata reads bounded, owner-only, and read-only.
4. Invoke `reviewExpandedOlsonHandoff` server-side only for LRL 15701. Keep the legacy 216-pin view as fallback if the full snapshot is unapproved or invalid, never concatenate and double-count old/new decisions. Render only `decisions`; separate withheld count from reviewed inventory. Reported committee journal date is not an action date. Unlisted markers are a context count, never a choice. Distinguish machine corroboration from human review.
5. Test the actual merged manifests with every independently verified original, missing/altered/duplicate receipts and exact pinned identity; test desktop/mobile, source page links and owner/nonowner access on the exact release through #732.

This preparation is not a production release, archive admission or certification of complete live service history.

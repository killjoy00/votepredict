# Minnesota and Texas evidence search, December 29, 2026

This Stage 1 and 2 change covers the projected 2027 rosters. A topic match says a source mentions the topic. It does not establish a vote or a policy position. The Quick, Shadow and Deep evidence readers can retrieve this context. It has zero probability weight.

## Minnesota

The projected profile, member API and forecasting readers use the existing verified preseason archive for incoming legislators. The 26 reviews missing from the worklist cover 123 entries for 20 people. The same access path covers all 81 reviews and 384 entries for 51 incoming members. Some are non-directional. The worklist check pins the member, review, body and count in data/evidence/mn-projected-policy-checks-20261229.json.

Keep the original archive and existing 5,907 projected receipts intact. Validate the source and review before showing content, respect the observation and review dates, and report archive unavailability separately from a search with no matches. Projected material does not change historical service, vote or position records.

## Texas

The search snapshot adds 18 public sources across 17 filled seats. Sixteen campaign websites bring website coverage to 177 of 178. The Houston League of Women Voters guide supplies context for Kellum, whose campaign domain was parked. Retain that distinction. The other new questionnaire comes from the Beaumont Enterprise.

The 106 earlier publication links resolve to 104 distinct originals. Terms in data/texas/platform-search-20261229.json come from normalized visible HTML or extracted PDF text, matched against a controlled vocabulary. Each entry is bound to its original digest. Event listings describe events only. The index supports topic search, with no guarantee that every word in a document is searchable. For supplemental public fetches see [the source run](https://github.com/killjoy00/votepredict/actions/runs/52627273290).

The new snapshot supplies 124 searchable records across 78 seats. It replaces the old publication projection in later search results while keeping earlier cutoffs reproducible. Review the source link and locator before drawing conclusions about a member.

## Verification

The protected admission workflow checks the previous sources, rehearses an idempotent import with rollback, and checks the schema, exact roster, archive and search results. Its live readback compares the profile and API filters to all three forecast readers for the incoming Minnesota members and the 17 Texas members receiving new sources. It checks stored records separately across both full rosters. No forecast job or scheduler is required.

### Two older Minnesota review formats

Replaying all 81 reviews uncovered two additional display gaps outside the 26 worklist cases. For Dominick Ronnenberg, the November 26 archive uses a longer label for a campaign paraphrase. Accept that spelling only for the pinned 11-entry review, source receipt and homepage. For Dawn Loberg, the retained homepage identifies the campaign by surname and contains the Social Security tax statement. The [Minnesota candidate filings](https://candidates.sos.mn.gov/CandidateFilingResults.aspx?executive=True&judicial=True&representative=True&senate=True) identify the same domain for Dawn Loberg in House 13B. Require that exact one-entry review, original and receipt, and use the later filing check as a strict cutoff. These records remain review-only.

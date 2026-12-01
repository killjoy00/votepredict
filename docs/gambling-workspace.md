# Minnesota gambling workspace — data contracts and gaps

Tracking: #1678. The existing owner-only /dashboard/gambling route is retained with URL-addressable views. No new model, evidence classification, ingestion, scheduled operation or migration. The owner-only gambling member profile no longer makes a live GDELT request. The finance store and bundled fallback are local/stored reads.

- Bill and topic inventory reuses existing gambling classifications. Tribal, racing and electronic pull-tab search leads are literal phrase matches against stored text/title, not new policy tags. Bill detail exposes official source URLs, stored versions, first matching provision excerpts, resolved authorship receipts, stage events, roll-call questions and stored evidence. Excerpts are explicitly not legal conclusions.
- Sources: stage event URL, exact vote source-document URL, version URL, evidence source document and stored observation/publication dates. Missing source links are marked. Event dates are not acquisition dates. The SF3414 procedural record is retained as a specific journal-backed motion; its choices are not general stances.
- Member research uses stored memberships, exact membership-linked votes and evidence, and committee observations. Projected 2027 roster is separate; past records are linked only through a unique exact Minnesota LRL identity (the existing preseason dossier contract), and future-dated/2027 terms are excluded. Prior counts and statements never imply 2027 positions. Statement labels reflect retained directions, not new evidence eligibility. Finance is not a stance input.
- Finance: existing exact report-version transaction links and printed schedule amounts/dates; keyword search leads in stored contribution and independent-spending aggregates. Do not sum across versions, aggregate groups or contributions vs independent spending. No inferred affiliations.
- Saved forecasts are owner scoped, existing only. Bill links use #1679's contract /dashboard/bills/compare?bill=<bill UUID>; no second diff engine. Command center #1677 should point to /dashboard/gambling.

## Evidence-agent handoff (not acquisition requests)

1. Audited multi-topic bill/version tags with exact source locators, including tribal compacts and electronic pull-tab provisions. Current phrase leads are incomplete and cannot establish what language is operative.
2. Full retained version text and verified provision-level tax, licensing, operator, tribal, racing, revenue, regulator, safeguards and effective-date observations. Current first matching excerpts are not interpretations.
3. Resolved author identities, additions/strikes, dates, committee referrals/hearings, amendments, roll-call questions and final outcomes linked to session and bill version with primary sources. Do not equate an isolated passage vote with enactment.
4. Member-specific, dated and exact-proposal-linked directional statements with review status and contradictory observations. Absence is unknown; procedure, funding and party are not stance. Additional validated identities for projected people with no exact existing LRL link; never match by name.
5. Exact transaction-level gaming organization identity/affiliation observations, recipient committee/member mapping, dates, amount, election cycle, amendment lineage and original report/page provenance. Keyword matches do not establish affiliation. Preserve raw filing version versus canonical transaction identity.
6. Stakeholder positions for individual tribes, racetracks and charitable organizations, with proposal/version scope and original sources; no unified tribal position inferred.
7. Stored news evidence and verified source freshness; no live GDELT query from the dashboard.

No new evidence is collected here. Verify using normal protected CI; no direct deployment while #732 pause remains.

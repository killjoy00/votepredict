# Legislative command center

Issue #1677. Application-only; no forecast, evidence, model, migration or schedule mutations.

## Route contracts

- /dashboard: authenticated read-only landing page.
- /dashboard/forecasts/new: existing current/floor workspace, same underlying component and session/chamber query.
- /dashboard/forecasts and /dashboard/forecasts/[forecastId]: history and detail.
- /dashboard/introduction: existing introduction target, distinct from current/floor.
- /dashboard/legislators, /dashboard/legislators/preseason and existing specialist subroutes.
- /dashboard/gambling: specialist #1678.
- /dashboard/bills/compare?bill=<bills.id>&from=<bill_versions.id>&to=<bill_versions.id>: specialist #1679. With bill only, discover stored versions. The command center does not implement or own that route.
- /dashboard/operations: existing detailed readiness and scorecards.

All dashboard pages have shared primary navigation and retain page-level owner guards. New links disable prefetch so navigating the app does not eagerly load specialist server data. Forecast API and calculations are unchanged. A missing or ambiguous current session suppresses the roster rather than substituting historical or projected people. Stored session dates do not establish whether the legislature is meeting. Projected 2027 membership is separate from date-valid current membership and based on the validated pinned roster only. Source timestamps describe stored captures, not current verification. Recent legislative events are bounded to dated stored votes and latest bill actions from the selected session; recent forecasts are owner-scoped and limited to five. Activity links use the source URL retained with each record; no external fetch occurs on page load. The disposable PostgreSQL regression test exercises the exact production SELECT statements with local-only fixtures and explicit rollback.

Integration gate: #1678 and #1679 must confirm their routes, UI overlap and CI before merge or release; #732 Vercel manual-only posture and paused forecasting remain unchanged. No production runtime calls or deployments for this PR.

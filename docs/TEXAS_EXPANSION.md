# Texas workspace

Initial site setup for [#1803](https://github.com/killjoy00/votepredict/issues/1803).

- The shared dashboard header switches Minnesota / Texas. Minnesota keeps its existing URLs. Texas uses `/dashboard/texas` and state-scoped sections for legislators, 2027 profiles, gambling, bill comparison, forecasts, introduction and operations.
- URL path is the state selection. Switching never carries a bill, member, forecast or query ID into the other state. Texas section shells are owner-protected and data-free; there is no Minnesota data fallback and no forecast generation.
- `src/sources/texas/sessions.ts` establishes the proposed `us-tx` source identity, separate regular-session codes and chamber seat metadata. No production database registration or live ingestion is included.
- Future data work replaces the Texas section shells with state-scoped loaders and validated models. Use the existing database architecture, source provenance and evaluation standard. See #1804–#1809 for follow-up scopes.
- Existing Minnesota readiness and #732 release rules remain unchanged. No deployment or production writes from this scaffold.

# Texas jurisdiction isolation audit — initial catalog admission (#1805)

## Scope and admission decision
The first import is the verified 87R/88R/89R filed-bill catalog only: 23,692 bill IDs and captions with source receipts. Every Texas historical session remains noncurrent. No Texas membership, named vote, evidence feature, outcome, forecast, schedule or model artifact is admitted by this importer. 86R targeted bodies and all subsequent profile, finance, vote and model admissions have separate gates. Do not turn on Texas forecasts.

The existing shared schema keys jurisdictions, sessions, chambers, legislators and bills by scoped IDs, but foreign keys alone did not make all readers or target resolvers state-safe. Texas cannot be imported to a live database while the deployed Minnesota app still has unscoped readers.

## Reviewed surfaces and changes
| Surface | Finding / correction |
| --- | --- |
| Texas workspace | Owner-protected routes have no Minnesota fallback. Coverage queries explicitly bind us-tx plus expected sessions and chamber jurisdiction; count admitted catalog rows, not forecast eligibility. |
| Minnesota command center and directory | Existing CURRENT_SESSION_SQL and DIRECTORY_SQL explicitly bind us-mn; activity and composition derive the scoped session ID. Bill comparison now scopes sessions, search and direct bill UUID lookup; collision fixture exercises identical session slug and bill number. |
| Current bill search, forecast creation, new forecast page | Replace global is_current selection with explicit Minnesota jurisdiction join. Existing chamber and bill session checks retained. |
| Profiles, votes, activity, evidence, committee votes, accuracy, issues | Direct Minnesota identity lookup rejects foreign jurisdiction UUIDs; issue dossier resolves profile before reading related votes. Current member queries bind matching state across session, chamber and member. |
| Gambling | Scope bill discovery, current members, benchmark, direct profile identity, global topic evidence, finance and forecast list. Preserve existing named-choice holds and benchmark rules. |
| Quick/Deep serving | Require stored forecast, subject bill/proposal, session, jurisdiction and target chamber to match before text fetching, model computation or Deep revision. Scope historical member and analogue queries to MN, match session and chamber for named choices; frozen model and thresholds unchanged. |
| Introduction, evaluation and scorecard | Scope runtime introduction and prior lookups, authoritative universe and introduction scorecard to Minnesota. Scorecard outcome and scheduler guard Minnesota target chamber. |
| Forecast workflows | Scope owned forecast context, revision, scenario/subset access and shared revision to Minnesota; preserve owner and revision identity checks. Scheduler rejects foreign chamber even with a due schedule; safe resolution rejects foreign chamber and requires same-state bill/session. |
| Durable evidence | Bind source jurisdiction to exact UUID and name/external-key target resolution, reject cross-state source URL/hash conflict, scope ingestion-key reuse to source document and supersession to same state; no rewriting prior evidence dates. |
| Evidence access and refresh | Forecast evidence access requires matching target/source jurisdiction. Minnesota public and finance refresh select only Minnesota memberships. Operational readiness evidence, release smoke, prospective intake and historical outcome lookup explicitly pin MN. |
| Existing Minnesota daily intake | Reviewed current collection scope, opening-day roster and canonical admission: existing Minnesota jurisdiction/session checks retained. No Vercel functions executed. |

## Validation and remaining limits
Initial catalog rehearsal (49450723878, head 99a103af37f927c9d204392e1362738c5fcaf87d) passed: 23,692 inserted then zero on repeat, six exact report source rows, non-Texas counts/current-session IDs unchanged, conflict rejected, rollback; comparison integration 3/3. Added migrated PostgreSQL test that inserts identical session/chamber/bill/member keys in both jurisdictions, accepts MN runtime scope and rejects TX/mixed UUIDs, verifies isolated comparison/profile/forecast-list access and real durable evidence insert/reuse/cross-state rejection. Scheduler fixture includes due foreign forecast; gambling fixture retains original named-choice checks and adds foreign-state exclusion.

Full CI on the final head is required before admission. No claims of whole-repository state safety from this focused serving and catalog audit: old offline evaluation and historical repair scripts require explicit state checks before they are reused with Texas votes/evidence. The global ingestion-run freshness summary remains a legacy global metric; initial Texas importer does not insert ingestion_runs. Fix scope before Texas operational ingestion status is recorded there. No Texas forecast, active roster or training promotion until those further gates.

One separately triggered CFB V29 UI-label check fails on the unchanged base legislator page (blob 8b56e9770e03a9d08b366ef049d4fa36162d46f7), which lacks three expected strings even on main. Do not weaken that separate source-provenance check or silently mark it passed.

Before production: verify final CI and source retention; coordinate main merge with existing lane; intentionally release scoped app before importing Texas shared rows. #732 manual-only Vercel release policy remains in force. Rehearse on disposable PostgreSQL, not the live database. No production mutation, forecast, public research attachment or automatic deployment in this audit.

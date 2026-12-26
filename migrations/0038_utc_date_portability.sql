-- Additive UTC timezone portability for date projections in research/evidence views.
-- Ensures identical calendar-date cutoffs regardless of PostgreSQL session TimeZone
-- (e.g. America/Chicago vs UTC). Existing tables, rows, and prior migration checksums
-- (0001..0037) are unchanged.

CREATE OR REPLACE VIEW senate_scorecard_observed_v AS
SELECT s.id AS snapshot_id,
 (LEAST(s.fetched_at, p.observed_at) AT TIME ZONE 'UTC')::date AS observed_on,
 CASE WHEN p.observed_at < s.fetched_at THEN 'scorecard.verified_archived_body'
 ELSE 'scorecard.fetched_at' END AS observed_basis
FROM senate_scorecard_snapshots s
LEFT JOIN LATERAL (
 SELECT min(o.observed_at) AS observed_at FROM senate_scorecard_content_observations o
 WHERE o.snapshot_id=s.id AND o.body_sha256=s.sha256
) p ON true;

CREATE OR REPLACE VIEW senate_role_history_v AS
SELECT i.*,h.session_id,h.source_url,h.archive_url,h.content_sha256,
 CASE WHEN h.source_kind='official_dated_roster' THEN (h.fetched_at AT TIME ZONE 'UTC')::date
  ELSE coalesce((h.observed_at AT TIME ZONE 'UTC')::date,h.occurred_on) END AS observed_on,
 CASE WHEN h.source_kind='official_action' THEN 'role.official_action_date'
  WHEN h.source_kind='official_dated_roster' THEN 'role.dated_roster_fetched_at'
  ELSE 'role.authenticated_archive_observation' END::text AS observed_basis,
 CASE WHEN h.source_kind='official_dated_roster' THEN h.fetched_at ELSE h.observed_at END AS content_observed_at,
 h.occurred_on AS role_observed_on,h.fetched_at,
 'point_observation_no_unstated_tenure'::text AS tenure_scope
FROM senate_role_history_items i JOIN senate_role_history_sources h ON h.id=i.source_id
LEFT JOIN source_documents d ON d.id=h.source_document_id
WHERE h.source_document_id IS NULL OR h.source_payload_sha256=encode(sha256(convert_to((d.metadata->'rawPrepassageVotes')::text,'UTF8')),'hex');

CREATE OR REPLACE VIEW senate_role_evidence_v AS
SELECT o.id,o.membership_id,o.session_id,o.role,o.committee,
 o.starts_on AS effective_starts_on,o.ends_on AS effective_ends_on,
 (LEAST(o.fetched_at,s.fetched_at) AT TIME ZONE 'UTC')::date AS observed_on,
 'role.original_source_fetched_at'::text AS observed_basis,
 o.source_date AS source_stated_date,o.raw_content,s.content_sha256,o.source_url
FROM senate_role_observations o JOIN senate_role_source_snapshots s ON s.id=o.source_snapshot_id
UNION ALL
SELECT h.id,h.membership_id,h.session_id,h.role,h.committee,h.starts_on,h.ends_on,
 h.observed_on,h.observed_basis,h.role_observed_on::text,h.raw_content,h.content_sha256::text,h.source_url
FROM senate_role_history_v h;

CREATE OR REPLACE VIEW senate_bill_text_inventory_v AS
SELECT bt.bill_id,'raw_capture'::text AS text_source,bt.id::text AS capture_key,
 bt.raw_text,bt.source_url,bt.posted_on AS claimed_posted_on,
 (LEAST(bt.archived_observed_at,bt.fetched_at) AT TIME ZONE 'UTC')::date AS observed_on
FROM senate_official_bill_text_captures bt
UNION ALL
SELECT bv.bill_id,'legacy_bill_version',bv.id::text,bv.raw_text,
 coalesce(bv.text_url,bv.source_url),(bv.published_at AT TIME ZONE 'UTC')::date,NULL::date
FROM bill_versions bv
JOIN bills b ON b.id=bv.bill_id
JOIN legislative_sessions s ON s.id=b.session_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
WHERE s.slug IN ('2021-2022','2023-2024','2025-2026') AND length(bv.raw_text)>0;

CREATE OR REPLACE VIEW senate_vote_paper_coverage_v AS
WITH base_dates AS MATERIALIZED (
 SELECT c.action_id,(min(t.archived_observed_at) AT TIME ZONE 'UTC')::date AS first_observed
 FROM senate_vote_paper_components_current_v c JOIN senate_official_bill_text_captures t ON t.id=c.capture_id GROUP BY c.action_id
), links AS MATERIALIZED (
 SELECT x.vote_event_id,bool_or(x.proposed_text IS NOT NULL) AS proposal,bool_or(x.original_source_verified) AS verified,
 bool_or(b.first_observed<x.action_on) AS base_before
 FROM senate_vote_paper_exact_event_v x LEFT JOIN base_dates b ON b.action_id=x.id GROUP BY x.vote_event_id
), text_dates AS MATERIALIZED (
 SELECT bill_id,(min(archived_observed_at) AT TIME ZONE 'UTC')::date AS first_observed FROM senate_official_bill_text_captures GROUP BY bill_id
)
SELECT s.slug AS session,v.vote_kind,count(*) AS official_events,
 count(l.vote_event_id) AS exact_question_links,
 count(*) FILTER(WHERE l.proposal) AS exact_proposal_text,
 count(*) FILTER(WHERE l.verified) AS source_verified_links,
 count(*) FILTER(WHERE t.first_observed<v.occurred_on) AS bill_text_observed_before_day,
 count(*) FILTER(WHERE l.base_before) AS exact_base_observed_before_day
FROM vote_events v JOIN chambers ch ON ch.id=v.chamber_id AND ch.slug='senate'
JOIN legislative_sessions s ON s.id=v.session_id JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
LEFT JOIN links l ON l.vote_event_id=v.id LEFT JOIN text_dates t ON t.bill_id=v.bill_id
WHERE s.slug IN ('2021-2022','2023-2024','2025-2026') GROUP BY s.slug,v.vote_kind;

CREATE OR REPLACE VIEW public.senate_evidence_v AS
SELECT
  CASE WHEN floor_source.source_kind IN ('senate_committee_minutes','senate_committee_minutes_html','senate_committee_minutes_pdf') THEN 'committee_vote' ELSE 'official_floor_vote' END::text AS evidence_type,
  mv.membership_id,
  ve.bill_id,
  ve.occurred_on AS observed_on,
  'vote_events.occurred_on'::text AS observed_basis,
  mv.choice AS value_text,
  NULL::numeric AS value_numeric,
  ve.vote_kind AS detail,
  'member_votes'::text AS source_table,
  mv.id::text AS source_row,
  NULL::text AS source_url
FROM public.member_votes mv
JOIN public.vote_events ve ON ve.id = mv.vote_event_id
JOIN public.source_documents floor_source ON floor_source.id=ve.source_document_id
JOIN public.chambers c ON c.id = ve.chamber_id AND c.slug = 'senate'

UNION ALL
SELECT
  CASE WHEN r.venue = 'committee' THEN 'committee_vote' ELSE 'raw_floor_vote' END,
  v.membership_id,
  r.bill_id,
  r.occurred_on,
  'raw_vote.source_date',
  v.choice,
  NULL::numeric,
  concat_ws(' | ', r.committee, r.vote_kind, r.amendment_ref),
  'senate_raw_member_votes_v',
  r.source_document_id::text || ':' || r.record_ordinal || ':' || v.name_ordinal,
  r.source_url
FROM public.senate_raw_vote_records_v r
JOIN public.senate_raw_member_votes_v v
  ON v.source_document_id = r.source_document_id AND v.record_ordinal = r.record_ordinal

UNION ALL
SELECT
  CASE WHEN r.venue = 'committee' THEN 'committee_motion' ELSE 'raw_floor_motion' END,
  r.mover_membership_id,
  r.bill_id,
  r.occurred_on,
  'raw_vote.source_date',
  r.outcome,
  NULL::numeric,
  concat_ws(' | ', r.committee, r.vote_kind, r.amendment_ref),
  'senate_raw_vote_records_v',
  r.source_document_id::text || ':' || r.record_ordinal,
  r.source_url
FROM public.senate_raw_vote_records_v r
WHERE r.mover_raw IS NOT NULL

UNION ALL
SELECT CASE WHEN i.author_order=1 THEN 'bill_chief_author' ELSE 'bill_coauthor' END,
 i.membership_id, i.bill_id, i.introduced_on, 'journal.introduction',
 CASE WHEN i.author_order=1 THEN 'chief' ELSE 'coauthor' END,
 i.author_order::numeric, 'senate', 'senate_bill_introduction_authors',
 i.id::text, i.source_url
FROM senate_bill_introduction_authors i

UNION ALL
SELECT CASE WHEN e.operation='add' THEN 'bill_author_added' ELSE 'bill_author_removed' END,
 e.membership_id,e.bill_id,e.occurred_on,'journal.author_change',
 e.operation,NULL::numeric,e.role,'senate_author_journal_events',
 e.source_document_id::text || ':' || e.event_key,e.source_url
FROM senate_author_journal_events e

UNION ALL
SELECT 'bill_author_snapshot',a.membership_id,a.bill_id,(s.fetched_at AT TIME ZONE 'UTC')::date,
 'author_snapshot.fetched_at',a.role,a.author_order::numeric,a.chamber,
 'senate_bill_authors',a.id::text,a.source_url
FROM senate_bill_authors a
JOIN senate_bill_author_snapshots s ON s.id=a.snapshot_id
WHERE a.chamber='senate'

UNION ALL
SELECT
  'committee_testimony',
  t.membership_id,
  t.bill_id,
  CASE WHEN t.source_type='document' THEN GREATEST((t.fetched_at AT TIME ZONE 'UTC')::date,(tx.fetched_at AT TIME ZONE 'UTC')::date)
       ELSE t.hearing_date END,
  CASE WHEN t.source_type='document' THEN 'testimony.content_observed_at' ELSE 'testimony.hearing_date' END,
  CASE WHEN t.source_type='document' THEN COALESCE(NULLIF(t.raw_content,''),tx.raw_text)
       ELSE concat_ws(E'\n',t.stated_position,t.raw_content) END,
  NULL::numeric,
  concat_ws(' | ', t.committee, t.organization, t.witness_name, t.document_kind),
  'senate_committee_testimony_raw', t.id::text,t.source_url
FROM public.senate_committee_testimony_raw t
LEFT JOIN LATERAL (
 SELECT c.raw_text,c.fetched_at FROM senate_committee_attachment_text_captures c
 WHERE c.source_url=t.source_url AND c.extraction_status='extracted'
 ORDER BY c.fetched_at ASC,c.id ASC LIMIT 1
) tx ON t.source_type='document' AND NULLIF(t.raw_content,'') IS NULL

UNION ALL
SELECT
  'press_statement_member',
  m.membership_id,
  st.bill_id,
  (LEAST(st.fetched_at, ac.captured_at) AT TIME ZONE 'UTC')::date,
  CASE WHEN ac.captured_at < st.fetched_at THEN 'statement.verified_archive_capture'
       ELSE 'statement.fetched_at' END,
  st.raw_text,
  NULL::numeric,
  st.source_type,
  'senate_statement_member_mentions',
  m.statement_id::text || ':' || m.source_ordinal,
  st.source_url
FROM public.senate_statement_member_mentions m
JOIN public.senate_raw_statements st ON st.id = m.statement_id
LEFT JOIN public.senate_raw_statement_archive_captures ac ON ac.source_url=st.source_url

UNION ALL
SELECT
  'press_statement_bill',
  st.membership_id,
  bm.bill_id,
  (LEAST(st.fetched_at, ac.captured_at) AT TIME ZONE 'UTC')::date,
  CASE WHEN ac.captured_at < st.fetched_at THEN 'statement.verified_archive_capture'
       ELSE 'statement.fetched_at' END,
  st.raw_text,
  NULL::numeric,
  st.source_type,
  'senate_statement_bill_mentions',
  bm.statement_id::text || ':' || bm.source_ordinal,
  st.source_url
FROM public.senate_statement_bill_mentions bm
JOIN public.senate_raw_statements st ON st.id = bm.statement_id
LEFT JOIN public.senate_raw_statement_archive_captures ac ON ac.source_url=st.source_url

UNION ALL
SELECT
  'election_result',
  e.membership_id,
  NULL::uuid,
  e.election_date,
  'election.election_date',
  concat_ws(' ', e.party, CASE WHEN e.winner THEN 'winner' ELSE 'not elected' END),
  e.vote_share_percent,
  'district ' || e.district || ' ' || e.election_type,
  'mn_senate_election_raw_results',
  e.id::text,
  e.source_url
FROM public.mn_senate_election_raw_results e

UNION ALL
SELECT
  'candidate_questionnaire',
  q.membership_id,
  NULL::uuid,
  CASE WHEN q.source_kind='archived_response' AND q.archive_captured_at IS NOT NULL
       THEN (LEAST(q.archive_captured_at,q.fetched_at) AT TIME ZONE 'UTC')::date ELSE (q.fetched_at AT TIME ZONE 'UTC')::date END,
  CASE WHEN q.source_kind='archived_response' AND q.archive_captured_at < q.fetched_at
       THEN 'questionnaire.archive_captured_at' ELSE 'questionnaire.fetched_at' END,
  (SELECT string_agg('Q: ' || qa.question_text || E'\nA: ' || qa.answer_text,E'\n' ORDER BY qa.question_ordinal)
   FROM mn_senate_questionnaire_qa qa WHERE qa.capture_id=q.id),
  NULL::numeric,
  q.publisher,
  'mn_senate_questionnaire_captures',
  q.id::text,
  q.source_url
FROM public.mn_senate_questionnaire_captures q

UNION ALL
SELECT
  'scorecard_' || se.kind,
  se.membership_id,
  NULL::uuid,
  so.observed_on,
  so.observed_basis,
  se.value_raw,
  se.value_numeric,
  se.group_name || ' ' || se.year,
  'senate_scorecard_entries',
  se.id::text,
  se.source_url
FROM public.senate_scorecard_entries se
JOIN public.senate_scorecard_snapshots sn ON sn.id = se.snapshot_id
JOIN public.senate_scorecard_observed_v so ON so.snapshot_id=sn.id

UNION ALL
SELECT
  'scorecard_bill_position',
  NULL::uuid,
  vp.bill_id,
  so.observed_on,
  so.observed_basis,
  vp.group_position_raw,
  NULL::numeric,
  vp.group_name || ' ' || vp.year,
  'senate_scorecard_vote_positions',
  vp.id::text,
  sn.url
FROM public.senate_scorecard_vote_positions vp
JOIN public.senate_scorecard_snapshots sn ON sn.id = vp.snapshot_id
JOIN public.senate_scorecard_observed_v so ON so.snapshot_id=sn.id

UNION ALL
SELECT
  'scorecard_member_vote',
  smv.membership_id,
  smv.bill_id,
  so.observed_on,
  so.observed_basis,
  smv.vote_raw,
  NULL::numeric,
  smv.group_name,
  'senate_scorecard_member_votes_raw',
  smv.id::text,
  smv.source_url
FROM public.senate_scorecard_member_votes_raw smv
JOIN public.senate_scorecard_observed_v so ON so.snapshot_id=smv.snapshot_id

UNION ALL
SELECT
  'district_partisanship',
  mem.id,
  NULL::uuid,
  make_date(p.election_year, 11, 30),
  'partisanship.election_year_nov30',
  p.office || ' ' || p.election_year,
  CASE WHEN (p.dem_votes + p.rep_votes) > 0
    THEN round(100.0 * p.dem_votes / (p.dem_votes + p.rep_votes), 2) END,
  'district ' || p.district || ' plan ' || p.district_plan,
  'mn_senate_district_partisanship_raw',
  p.id::text || ':' || mem.id::text,
  p.source_url
FROM public.mn_senate_district_partisanship_raw p
JOIN public.memberships mem
  ON regexp_replace(mem.district, '\D', '', 'g') = p.district
JOIN public.chambers c ON c.id = mem.chamber_id AND c.slug = 'senate'
JOIN public.legislative_sessions s ON s.id = mem.session_id
WHERE (p.district_plan = '2012' AND s.slug = '2021-2022')
   OR (p.district_plan = '2022' AND s.slug IN ('2023-2024', '2025-2026'))

UNION ALL
SELECT
  'bill_text_version',
  NULL::uuid,
  bt.bill_id,
  (LEAST(bt.archived_observed_at,bt.fetched_at) AT TIME ZONE 'UTC')::date,
  CASE WHEN bt.archived_observed_at < bt.fetched_at THEN 'bill_text.archived_observed_at'
       ELSE 'bill_text.fetched_at' END,
  bt.raw_text,
  length(bt.raw_text)::numeric,
  bt.family,
  'senate_official_bill_text_captures',
  bt.id::text,
  bt.source_url
FROM public.senate_official_bill_text_captures bt

UNION ALL
SELECT
  'omnibus_inclusion_mention',
  NULL::uuid,
  im.source_bill_id,
  COALESCE(im.source_date, (im.fetched_at AT TIME ZONE 'UTC')::date),
  CASE WHEN im.source_date IS NOT NULL THEN 'inclusion.source_date' ELSE 'inclusion.fetched_at' END,
  im.mention_type,
  NULL::numeric,
  im.target_bill_identifier,
  'bill_inclusion_mentions',
  im.id::text,
  im.source_url
FROM public.bill_inclusion_mentions im

UNION ALL
SELECT CASE WHEN r.committee IS NULL THEN 'leadership_role' ELSE 'committee_role' END,
 r.membership_id,NULL::uuid,r.observed_on,r.observed_basis,
 r.raw_content,NULL::numeric,concat_ws(' | ',r.committee,r.role),
 'senate_role_observations',r.id::text,r.source_url
FROM senate_role_evidence_v r

UNION ALL
SELECT 'candidate_website_text',ei.membership_id,ei.bill_id,(ei.published_at AT TIME ZONE 'UTC')::date,
 'website.authenticated_archive_observation',ei.excerpt,NULL::numeric,
 ei.metadata->>'issueTag','evidence_items',ei.id::text,sd.source_url
FROM evidence_items ei JOIN source_documents sd ON sd.id=ei.source_document_id
JOIN memberships m ON m.id=ei.membership_id
JOIN chambers c ON c.id=m.chamber_id AND c.slug='senate'
JOIN legislative_sessions s ON s.id=m.session_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
WHERE ei.metadata->>'experimentalWebsiteTextForHistoricalEvaluation'='true'
 AND ei.metadata->>'mechanicallyActionable'='false'
 AND ei.extraction_version='senate-864-literal-website-observed-asof-v1'
 AND ei.metadata->>'availabilityProof'='original_site_html_cdx_index_in_existing_research'
 AND ei.published_at IS NOT NULL

UNION ALL
SELECT 'durable_public_text',ei.membership_id,ei.bill_id,
 (GREATEST(sd.fetched_at,ei.created_at) AT TIME ZONE 'UTC')::date,'durable.content_observed_at',
 ei.excerpt,NULL::numeric,sd.source_kind,'evidence_items',ei.id::text,sd.source_url
FROM evidence_items ei JOIN source_documents sd ON sd.id=ei.source_document_id
JOIN memberships m ON m.id=ei.membership_id
JOIN chambers c ON c.id=m.chamber_id AND c.slug='senate'
JOIN legislative_sessions s ON s.id=m.session_id
JOIN jurisdictions j ON j.id=s.jurisdiction_id AND j.slug='us-mn'
WHERE ei.metadata->>'experimentalWebsiteTextForHistoricalEvaluation' IS DISTINCT FROM 'true'
 AND ei.evidence_kind <> 'inference' AND length(ei.excerpt)>0
 AND sd.source_kind NOT ILIKE '%cfb%' AND sd.source_kind NOT ILIKE '%finance%';

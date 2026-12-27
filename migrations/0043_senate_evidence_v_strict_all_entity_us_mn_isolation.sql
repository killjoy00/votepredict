-- Additive migration 0043: enforce strict all-entity `us-mn` jurisdiction isolation
-- across EVERY UNION branch of public.senate_evidence_v. Whenever any referenced
-- bill_id, membership_id (including its legislator, session, and chamber), session_id,
-- chamber_id, or source_document_id is non-NULL, it must belong to `us-mn`, while
-- preserving legitimate NULL relationships. Existing migrations 0001..0042 are unchanged.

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
  NULL::text AS source_url,
  floor_source.content_sha256::text AS source_sha256
FROM public.member_votes mv
JOIN public.vote_events ve ON ve.id = mv.vote_event_id
JOIN public.source_documents floor_source ON floor_source.id = ve.source_document_id
JOIN public.chambers c ON c.id = ve.chamber_id AND c.slug = 'senate'
JOIN public.legislative_sessions s_ve ON s_ve.id = ve.session_id
JOIN public.jurisdictions j_ch ON j_ch.id = c.jurisdiction_id AND j_ch.slug = 'us-mn'
JOIN public.jurisdictions j_sd ON j_sd.id = floor_source.jurisdiction_id AND j_sd.slug = 'us-mn'
JOIN public.jurisdictions j_s ON j_s.id = s_ve.jurisdiction_id AND j_s.slug = 'us-mn'
WHERE (
  mv.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_mv
    JOIN public.legislative_sessions s_mv ON s_mv.id = mem_mv.session_id AND s_mv.jurisdiction_id = j_ch.id
    JOIN public.chambers c_mv ON c_mv.id = mem_mv.chamber_id AND c_mv.jurisdiction_id = j_ch.id
    JOIN public.legislators l_mv ON l_mv.id = mem_mv.legislator_id AND l_mv.jurisdiction_id = j_ch.id
    WHERE mem_mv.id = mv.membership_id
  )
)
AND (
  ve.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_ve
    JOIN public.legislative_sessions s_bve ON s_bve.id = b_ve.session_id AND s_bve.jurisdiction_id = j_ch.id
    WHERE b_ve.id = ve.bill_id
  )
)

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
  r.source_url,
  sd_rv.content_sha256::text
FROM public.senate_raw_vote_records_v r
JOIN public.senate_raw_member_votes_v v
  ON v.source_document_id = r.source_document_id AND v.record_ordinal = r.record_ordinal
JOIN public.source_documents sd_rv ON sd_rv.id = r.source_document_id
JOIN public.jurisdictions j_rv ON j_rv.id = sd_rv.jurisdiction_id AND j_rv.slug = 'us-mn'
WHERE (
  v.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_rv
    JOIN public.legislative_sessions s_rv ON s_rv.id = mem_rv.session_id AND s_rv.jurisdiction_id = j_rv.id
    JOIN public.chambers c_rv ON c_rv.id = mem_rv.chamber_id AND c_rv.jurisdiction_id = j_rv.id
    JOIN public.legislators l_rv ON l_rv.id = mem_rv.legislator_id AND l_rv.jurisdiction_id = j_rv.id
    WHERE mem_rv.id = v.membership_id
  )
)
AND (
  r.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_rv
    JOIN public.legislative_sessions s_brv ON s_brv.id = b_rv.session_id AND s_brv.jurisdiction_id = j_rv.id
    WHERE b_rv.id = r.bill_id
  )
)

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
  r.source_url,
  sd_rm.content_sha256::text
FROM public.senate_raw_vote_records_v r
JOIN public.source_documents sd_rm ON sd_rm.id = r.source_document_id
JOIN public.jurisdictions j_rm ON j_rm.id = sd_rm.jurisdiction_id AND j_rm.slug = 'us-mn'
WHERE r.mover_raw IS NOT NULL
AND (
  r.mover_membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_rm
    JOIN public.legislative_sessions s_rm ON s_rm.id = mem_rm.session_id AND s_rm.jurisdiction_id = j_rm.id
    JOIN public.chambers c_rm ON c_rm.id = mem_rm.chamber_id AND c_rm.jurisdiction_id = j_rm.id
    JOIN public.legislators l_rm ON l_rm.id = mem_rm.legislator_id AND l_rm.jurisdiction_id = j_rm.id
    WHERE mem_rm.id = r.mover_membership_id
  )
)
AND (
  r.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_rm
    JOIN public.legislative_sessions s_brm ON s_brm.id = b_rm.session_id AND s_brm.jurisdiction_id = j_rm.id
    WHERE b_rm.id = r.bill_id
  )
)

UNION ALL
SELECT CASE WHEN i.author_order=1 THEN 'bill_chief_author' ELSE 'bill_coauthor' END,
 i.membership_id, i.bill_id, i.introduced_on, 'journal.introduction',
 CASE WHEN i.author_order=1 THEN 'chief' ELSE 'coauthor' END,
 i.author_order::numeric, 'senate', 'senate_bill_introduction_authors',
 i.id::text, i.source_url,
 sd_ia.content_sha256::text
FROM public.senate_bill_introduction_authors i
JOIN public.legislative_sessions s_ia ON s_ia.id = i.session_id
JOIN public.jurisdictions j_ia ON j_ia.id = s_ia.jurisdiction_id AND j_ia.slug = 'us-mn'
LEFT JOIN public.source_documents sd_ia ON sd_ia.id = i.source_document_id
WHERE (sd_ia.id IS NULL OR sd_ia.jurisdiction_id = j_ia.id)
AND (
  i.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_ia
    JOIN public.legislative_sessions s_mia ON s_mia.id = mem_ia.session_id AND s_mia.jurisdiction_id = j_ia.id
    JOIN public.chambers c_mia ON c_mia.id = mem_ia.chamber_id AND c_mia.jurisdiction_id = j_ia.id
    JOIN public.legislators l_mia ON l_mia.id = mem_ia.legislator_id AND l_mia.jurisdiction_id = j_ia.id
    WHERE mem_ia.id = i.membership_id
  )
)
AND (
  i.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_ia
    JOIN public.legislative_sessions s_bia ON s_bia.id = b_ia.session_id AND s_bia.jurisdiction_id = j_ia.id
    WHERE b_ia.id = i.bill_id
  )
)

UNION ALL
SELECT CASE WHEN e.operation='add' THEN 'bill_author_added' ELSE 'bill_author_removed' END,
 e.membership_id, e.bill_id, e.occurred_on, 'journal.author_change',
 e.operation, NULL::numeric, e.role, 'senate_author_journal_events',
 e.source_document_id::text || ':' || e.event_key, e.source_url,
 sd_aj.content_sha256::text
FROM public.senate_author_journal_events e
JOIN public.source_documents sd_aj ON sd_aj.id = e.source_document_id
JOIN public.jurisdictions j_aj ON j_aj.id = sd_aj.jurisdiction_id AND j_aj.slug = 'us-mn'
JOIN public.bills b_aj ON b_aj.id = e.bill_id
JOIN public.legislative_sessions s_aj ON s_aj.id = b_aj.session_id AND s_aj.jurisdiction_id = j_aj.id
WHERE (
  e.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_aj
    JOIN public.legislative_sessions s_maj ON s_maj.id = mem_aj.session_id AND s_maj.jurisdiction_id = j_aj.id
    JOIN public.chambers c_maj ON c_maj.id = mem_aj.chamber_id AND c_maj.jurisdiction_id = j_aj.id
    JOIN public.legislators l_maj ON l_maj.id = mem_aj.legislator_id AND l_maj.jurisdiction_id = j_aj.id
    WHERE mem_aj.id = e.membership_id
  )
)

UNION ALL
SELECT 'bill_author_snapshot', a.membership_id, a.bill_id, (s.fetched_at AT TIME ZONE 'UTC')::date,
 'author_snapshot.fetched_at', a.role, a.author_order::numeric, a.chamber,
 'senate_bill_authors', a.id::text, a.source_url,
 s.sha256::text
FROM public.senate_bill_authors a
JOIN public.senate_bill_author_snapshots s ON s.id = a.snapshot_id
JOIN public.legislative_sessions s_ba ON s_ba.id = a.session_id
JOIN public.jurisdictions j_ba ON j_ba.id = s_ba.jurisdiction_id AND j_ba.slug = 'us-mn'
WHERE a.chamber = 'senate'
AND (
  a.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_ba
    JOIN public.legislative_sessions s_mba ON s_mba.id = mem_ba.session_id AND s_mba.jurisdiction_id = j_ba.id
    JOIN public.chambers c_mba ON c_mba.id = mem_ba.chamber_id AND c_mba.jurisdiction_id = j_ba.id
    JOIN public.legislators l_mba ON l_mba.id = mem_ba.legislator_id AND l_mba.jurisdiction_id = j_ba.id
    WHERE mem_ba.id = a.membership_id
  )
)
AND (
  a.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_ba
    JOIN public.legislative_sessions s_bba ON s_bba.id = b_ba.session_id AND s_bba.jurisdiction_id = j_ba.id
    WHERE b_ba.id = a.bill_id
  )
)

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
  'senate_committee_testimony_raw', t.id::text, t.source_url,
  COALESCE(tx_sha.content_sha256::text, sd_ct.content_sha256::text)
FROM public.senate_committee_testimony_raw t
JOIN public.legislative_sessions s_ct ON s_ct.id = t.session_id
JOIN public.jurisdictions j_ct ON j_ct.id = s_ct.jurisdiction_id AND j_ct.slug = 'us-mn'
LEFT JOIN LATERAL (
 SELECT c.raw_text, c.fetched_at FROM public.senate_committee_attachment_text_captures c
 WHERE c.source_url = t.source_url AND c.extraction_status = 'extracted'
 ORDER BY c.fetched_at ASC, c.id ASC LIMIT 1
) tx ON t.source_type = 'document' AND NULLIF(t.raw_content, '') IS NULL
LEFT JOIN LATERAL (
 SELECT c.content_sha256 FROM public.senate_committee_attachment_text_captures c
 WHERE c.source_url = t.source_url AND c.content_sha256 IS NOT NULL
 ORDER BY c.fetched_at ASC, c.id ASC LIMIT 1
) tx_sha ON t.source_type = 'document'
LEFT JOIN LATERAL (
 SELECT sd.content_sha256 FROM public.source_documents sd
 WHERE sd.source_url = t.source_url AND sd.jurisdiction_id = j_ct.id AND sd.content_sha256 IS NOT NULL
 ORDER BY sd.fetched_at ASC, sd.id ASC LIMIT 1
) sd_ct ON tx_sha.content_sha256 IS NULL
WHERE (
  t.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_ct
    JOIN public.legislative_sessions s_mct ON s_mct.id = mem_ct.session_id AND s_mct.jurisdiction_id = j_ct.id
    JOIN public.chambers c_mct ON c_mct.id = mem_ct.chamber_id AND c_mct.jurisdiction_id = j_ct.id
    JOIN public.legislators l_mct ON l_mct.id = mem_ct.legislator_id AND l_mct.jurisdiction_id = j_ct.id
    WHERE mem_ct.id = t.membership_id
  )
)
AND (
  t.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_ct
    JOIN public.legislative_sessions s_bct ON s_bct.id = b_ct.session_id AND s_bct.jurisdiction_id = j_ct.id
    WHERE b_ct.id = t.bill_id
  )
)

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
  st.source_url,
  COALESCE(ac.body_sha256::text, sd_stm.content_sha256::text)
FROM public.senate_statement_member_mentions m
JOIN public.senate_raw_statements st ON st.id = m.statement_id
LEFT JOIN public.senate_raw_statement_archive_captures ac ON ac.source_url = st.source_url
LEFT JOIN LATERAL (
 SELECT sd.content_sha256 FROM public.source_documents sd
 JOIN public.jurisdictions j_sd ON j_sd.id = sd.jurisdiction_id AND j_sd.slug = 'us-mn'
 WHERE sd.source_url = st.source_url AND sd.content_sha256 IS NOT NULL
 ORDER BY sd.fetched_at ASC, sd.id ASC LIMIT 1
) sd_stm ON ac.body_sha256 IS NULL
WHERE (
  m.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_m
    JOIN public.legislative_sessions s_m ON s_m.id = mem_m.session_id
    JOIN public.jurisdictions j_m ON j_m.id = s_m.jurisdiction_id AND j_m.slug = 'us-mn'
    JOIN public.chambers c_m ON c_m.id = mem_m.chamber_id AND c_m.jurisdiction_id = j_m.id
    JOIN public.legislators l_m ON l_m.id = mem_m.legislator_id AND l_m.jurisdiction_id = j_m.id
    WHERE mem_m.id = m.membership_id
  )
)
AND (
  st.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_m
    JOIN public.legislative_sessions s_bm ON s_bm.id = b_m.session_id
    JOIN public.jurisdictions j_bm ON j_bm.id = s_bm.jurisdiction_id AND j_bm.slug = 'us-mn'
    WHERE b_m.id = st.bill_id
  )
)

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
  st.source_url,
  COALESCE(ac.body_sha256::text, sd_stb.content_sha256::text)
FROM public.senate_statement_bill_mentions bm
JOIN public.senate_raw_statements st ON st.id = bm.statement_id
LEFT JOIN public.senate_raw_statement_archive_captures ac ON ac.source_url = st.source_url
LEFT JOIN LATERAL (
 SELECT sd.content_sha256 FROM public.source_documents sd
 JOIN public.jurisdictions j_sd ON j_sd.id = sd.jurisdiction_id AND j_sd.slug = 'us-mn'
 WHERE sd.source_url = st.source_url AND sd.content_sha256 IS NOT NULL
 ORDER BY sd.fetched_at ASC, sd.id ASC LIMIT 1
) sd_stb ON ac.body_sha256 IS NULL
WHERE (
  bm.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_sb
    JOIN public.legislative_sessions s_sb ON s_sb.id = b_sb.session_id
    JOIN public.jurisdictions j_sb ON j_sb.id = s_sb.jurisdiction_id AND j_sb.slug = 'us-mn'
    WHERE b_sb.id = bm.bill_id
  )
)
AND (
  st.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_sb
    JOIN public.legislative_sessions s_msb ON s_msb.id = mem_sb.session_id
    JOIN public.jurisdictions j_msb ON j_msb.id = s_msb.jurisdiction_id AND j_msb.slug = 'us-mn'
    JOIN public.chambers c_msb ON c_msb.id = mem_sb.chamber_id AND c_msb.jurisdiction_id = j_msb.id
    JOIN public.legislators l_msb ON l_msb.id = mem_sb.legislator_id AND l_msb.jurisdiction_id = j_msb.id
    WHERE mem_sb.id = st.membership_id
  )
)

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
  e.source_url,
  ess.content_sha256::text
FROM public.mn_senate_election_raw_results e
JOIN public.mn_senate_election_source_snapshots ess ON ess.id = e.source_snapshot_id
WHERE (
  e.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_er
    JOIN public.legislative_sessions s_er ON s_er.id = mem_er.session_id
    JOIN public.jurisdictions j_er ON j_er.id = s_er.jurisdiction_id AND j_er.slug = 'us-mn'
    JOIN public.chambers c_er ON c_er.id = mem_er.chamber_id AND c_er.jurisdiction_id = j_er.id
    JOIN public.legislators l_er ON l_er.id = mem_er.legislator_id AND l_er.jurisdiction_id = j_er.id
    WHERE mem_er.id = e.membership_id
  )
)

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
   FROM public.mn_senate_questionnaire_qa qa WHERE qa.capture_id = q.id),
  NULL::numeric,
  q.publisher,
  'mn_senate_questionnaire_captures',
  q.id::text,
  q.source_url,
  q.content_sha256::text
FROM public.mn_senate_questionnaire_captures q
WHERE (
  q.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_q
    JOIN public.legislative_sessions s_q ON s_q.id = mem_q.session_id
    JOIN public.jurisdictions j_q ON j_q.id = s_q.jurisdiction_id AND j_q.slug = 'us-mn'
    JOIN public.chambers c_q ON c_q.id = mem_q.chamber_id AND c_q.jurisdiction_id = j_q.id
    JOIN public.legislators l_q ON l_q.id = mem_q.legislator_id AND l_q.jurisdiction_id = j_q.id
    WHERE mem_q.id = q.membership_id
  )
)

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
  se.source_url,
  sn.sha256::text
FROM public.senate_scorecard_entries se
JOIN public.senate_scorecard_snapshots sn ON sn.id = se.snapshot_id
JOIN public.senate_scorecard_observed_v so ON so.snapshot_id = sn.id
WHERE (
  se.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_se
    JOIN public.legislative_sessions s_se ON s_se.id = mem_se.session_id
    JOIN public.jurisdictions j_se ON j_se.id = s_se.jurisdiction_id AND j_se.slug = 'us-mn'
    JOIN public.chambers c_se ON c_se.id = mem_se.chamber_id AND c_se.jurisdiction_id = j_se.id
    JOIN public.legislators l_se ON l_se.id = mem_se.legislator_id AND l_se.jurisdiction_id = j_se.id
    WHERE mem_se.id = se.membership_id
  )
)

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
  sn.url,
  sn.sha256::text
FROM public.senate_scorecard_vote_positions vp
JOIN public.senate_scorecard_snapshots sn ON sn.id = vp.snapshot_id
JOIN public.senate_scorecard_observed_v so ON so.snapshot_id = sn.id
WHERE (
  vp.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_vp
    JOIN public.legislative_sessions s_vp ON s_vp.id = b_vp.session_id
    JOIN public.jurisdictions j_vp ON j_vp.id = s_vp.jurisdiction_id AND j_vp.slug = 'us-mn'
    WHERE b_vp.id = vp.bill_id
  )
)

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
  smv.source_url,
  sn.sha256::text
FROM public.senate_scorecard_member_votes_raw smv
JOIN public.senate_scorecard_snapshots sn ON sn.id = smv.snapshot_id
JOIN public.senate_scorecard_observed_v so ON so.snapshot_id = smv.snapshot_id
WHERE (
  smv.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_smv
    JOIN public.legislative_sessions s_smv ON s_smv.id = mem_smv.session_id
    JOIN public.jurisdictions j_smv ON j_smv.id = s_smv.jurisdiction_id AND j_smv.slug = 'us-mn'
    JOIN public.chambers c_smv ON c_smv.id = mem_smv.chamber_id AND c_smv.jurisdiction_id = j_smv.id
    JOIN public.legislators l_smv ON l_smv.id = mem_smv.legislator_id AND l_smv.jurisdiction_id = j_smv.id
    WHERE mem_smv.id = smv.membership_id
  )
)
AND (
  smv.bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_smv
    JOIN public.legislative_sessions s_bsmv ON s_bsmv.id = b_smv.session_id
    JOIN public.jurisdictions j_bsmv ON j_bsmv.id = s_bsmv.jurisdiction_id AND j_bsmv.slug = 'us-mn'
    WHERE b_smv.id = smv.bill_id
  )
)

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
  p.source_url,
  p.sha256::text
FROM public.mn_senate_district_partisanship_raw p
JOIN public.memberships mem
  ON regexp_replace(mem.district, '\D', '', 'g') = p.district
JOIN public.chambers c ON c.id = mem.chamber_id AND c.slug = 'senate'
JOIN public.jurisdictions j_dp ON j_dp.id = c.jurisdiction_id AND j_dp.slug = 'us-mn'
JOIN public.legislative_sessions s ON s.id = mem.session_id AND s.jurisdiction_id = j_dp.id
JOIN public.legislators l_dp ON l_dp.id = mem.legislator_id AND l_dp.jurisdiction_id = j_dp.id
WHERE (p.district_plan = '2012' AND s.slug = '2021-2022')
   OR (p.district_plan = '2022' AND s.slug IN ('2023-2024', '2025-2026'))

UNION ALL
SELECT
  'bill_text_version',
  NULL::uuid,
  bt.bill_id,
  (LEAST(bt.archived_observed_at, bt.fetched_at) AT TIME ZONE 'UTC')::date,
  CASE WHEN bt.archived_observed_at < bt.fetched_at THEN 'bill_text.archived_observed_at'
       ELSE 'bill_text.fetched_at' END,
  bt.raw_text,
  length(bt.raw_text)::numeric,
  bt.family,
  'senate_official_bill_text_captures',
  bt.id::text,
  bt.source_url,
  bt.original_body_sha256::text
FROM public.senate_official_bill_text_captures bt
JOIN public.legislative_sessions s_bt ON s_bt.id = bt.session_id
JOIN public.jurisdictions j_bt ON j_bt.id = s_bt.jurisdiction_id AND j_bt.slug = 'us-mn'
JOIN public.bills b_bt ON b_bt.id = bt.bill_id
JOIN public.legislative_sessions s_btb ON s_btb.id = b_bt.session_id AND s_btb.jurisdiction_id = j_bt.id
WHERE (
  bt.source_document_id IS NULL OR EXISTS (
    SELECT 1 FROM public.source_documents sd_bt
    WHERE sd_bt.id = bt.source_document_id AND sd_bt.jurisdiction_id = j_bt.id
  )
)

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
  im.source_url,
  sd_im.content_sha256::text
FROM public.bill_inclusion_mentions im
JOIN public.legislative_sessions s_im ON s_im.id = im.session_id
JOIN public.jurisdictions j_im ON j_im.id = s_im.jurisdiction_id AND j_im.slug = 'us-mn'
JOIN public.source_documents sd_im ON sd_im.id = im.source_document_id AND sd_im.jurisdiction_id = j_im.id
WHERE (
  im.source_bill_id IS NULL OR EXISTS (
    SELECT 1 FROM public.bills b_im
    JOIN public.legislative_sessions s_bim ON s_bim.id = b_im.session_id
    WHERE b_im.id = im.source_bill_id AND s_bim.jurisdiction_id = j_im.id
  )
)

UNION ALL
SELECT CASE WHEN r.committee IS NULL THEN 'leadership_role' ELSE 'committee_role' END,
 r.membership_id, NULL::uuid, r.observed_on, r.observed_basis,
 r.raw_content, NULL::numeric, concat_ws(' | ', r.committee, r.role),
 'senate_role_observations', r.id::text, r.source_url,
 r.content_sha256::text
FROM public.senate_role_evidence_v r
JOIN public.legislative_sessions s_rl ON s_rl.id = r.session_id
JOIN public.jurisdictions j_rl ON j_rl.id = s_rl.jurisdiction_id AND j_rl.slug = 'us-mn'
WHERE (
  r.membership_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memberships mem_rl
    JOIN public.legislative_sessions s_mrl ON s_mrl.id = mem_rl.session_id AND s_mrl.jurisdiction_id = j_rl.id
    JOIN public.chambers c_mrl ON c_mrl.id = mem_rl.chamber_id AND c_mrl.jurisdiction_id = j_rl.id
    JOIN public.legislators l_mrl ON l_mrl.id = mem_rl.legislator_id AND l_mrl.jurisdiction_id = j_rl.id
    WHERE mem_rl.id = r.membership_id
  )
)

UNION ALL
SELECT 'candidate_website_text', ei.membership_id, ei.bill_id, (ei.published_at AT TIME ZONE 'UTC')::date,
 'website.authenticated_archive_observation', ei.excerpt, NULL::numeric,
 ei.metadata->>'issueTag', 'evidence_items', ei.id::text, sd.source_url,
 sd.content_sha256::text
FROM public.evidence_items ei
JOIN public.source_documents sd ON sd.id = ei.source_document_id
JOIN public.memberships m ON m.id = ei.membership_id
JOIN public.chambers c ON c.id = m.chamber_id AND c.slug = 'senate'
JOIN public.legislative_sessions s ON s.id = m.session_id
JOIN public.legislators l ON l.id = m.legislator_id
JOIN public.jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-mn'
  AND sd.jurisdiction_id = j.id
  AND c.jurisdiction_id = j.id
  AND l.jurisdiction_id = j.id
WHERE ei.metadata->>'experimentalWebsiteTextForHistoricalEvaluation' = 'true'
 AND ei.metadata->>'mechanicallyActionable' = 'false'
 AND ei.extraction_version = 'senate-864-literal-website-observed-asof-v1'
 AND ei.metadata->>'availabilityProof' = 'original_site_html_cdx_index_in_existing_research'
 AND ei.published_at IS NOT NULL
 AND (
   ei.bill_id IS NULL OR EXISTS (
     SELECT 1 FROM public.bills b_cw
     JOIN public.legislative_sessions s_bcw ON s_bcw.id = b_cw.session_id AND s_bcw.jurisdiction_id = j.id
     WHERE b_cw.id = ei.bill_id
   )
 )

UNION ALL
SELECT 'durable_public_text', ei.membership_id, ei.bill_id,
 (GREATEST(sd.fetched_at, ei.created_at) AT TIME ZONE 'UTC')::date, 'durable.content_observed_at',
 ei.excerpt, NULL::numeric, sd.source_kind, 'evidence_items', ei.id::text, sd.source_url,
 sd.content_sha256::text
FROM public.evidence_items ei
JOIN public.source_documents sd ON sd.id = ei.source_document_id
JOIN public.memberships m ON m.id = ei.membership_id
JOIN public.chambers c ON c.id = m.chamber_id AND c.slug = 'senate'
JOIN public.legislative_sessions s ON s.id = m.session_id
JOIN public.legislators l ON l.id = m.legislator_id
JOIN public.jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-mn'
  AND sd.jurisdiction_id = j.id
  AND c.jurisdiction_id = j.id
  AND l.jurisdiction_id = j.id
WHERE ei.metadata->>'experimentalWebsiteTextForHistoricalEvaluation' IS DISTINCT FROM 'true'
 AND ei.evidence_kind <> 'inference' AND length(ei.excerpt) > 0
 AND sd.source_kind NOT ILIKE '%cfb%' AND sd.source_kind NOT ILIKE '%finance%'
 AND (
   ei.bill_id IS NULL OR EXISTS (
     SELECT 1 FROM public.bills b_dp
     JOIN public.legislative_sessions s_bdp ON s_bdp.id = b_dp.session_id AND s_bdp.jurisdiction_id = j.id
     WHERE b_dp.id = ei.bill_id
   )
 );

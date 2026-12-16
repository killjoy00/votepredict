-- Bounded aggregate-only check of manifest senate-2026-null-bill-official-candidates-20261216.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='10s';
WITH p(day,bill,amendment,yes,no,page,named_sha,question) AS (VALUES
  ('2026-05-12'::date, 'SF4401', 'A21', 35, 32, 10427, '70af8490f5e5ae1d860ec77040fad939ad6da7c451c3926be2f496ee42b6dde2', 'The question was taken on the adoption of the first portion of the Nelson (A21) amendment.'),
  ('2026-05-12'::date, 'SF4401', 'A21', 25, 41, 10429, '9ea050e8ecfcbcb722e30a73bbc0c9712f84032598403c349780c658bcc91ddd', 'The question was taken on the adoption of the second portion of the Nelson (A21) amendment.'),
  ('2026-05-11'::date, 'SF3699', 'A-9', 40, 27, 10403, '976f1cbc4624915782413e0cca2ae4c4bfcb6e838a2f85d7ea4fa7d2e2e3d3dd', 'The question was taken on the adoption of the Kreun (A-9) amendment.'),
  ('2026-05-11'::date, 'SF3699', 'A52', 33, 34, 10403, 'f936ddbc49130c732ebe55a211025ca33b566808042a7e90cc03d083fdb00c66', 'The question was taken on the adoption of the Kreun (A52) amendment to the Kreun (A-9) amendment.'),
  ('2026-05-05'::date, 'SF4059', 'A20', 31, 35, 9910, '85709cd0e45d352e43f8058df2bac3cd4434a45ef330b59523376eea8b13c8c5', 'The question was taken on the adoption of the Green (A20) amendment.'),
  ('2026-05-05'::date, 'SF4059', 'A31', 32, 34, 9907, '777c9e8f064c03f41aa1bfa72b5e023b63e112bd501dc3f24a85d772dec7d897', 'The question was taken on the adoption of the Rarick (A31) amendment.'),
  ('2026-04-29'::date, 'HF4188', 'A-6', 29, 37, 9241, '65592bfbb249b4577690db729401638f62ec90ed3a83bb51db75897868a32a6e', 'The question was taken on the adoption of the Dahms (A-6) amendment.'),
  ('2026-04-29'::date, 'SF4612', 'A101', 35, 31, 9231, '20d05a971d41ab380b9ece25772e326fd85fa5a05e44645dd6ac91845577ab41', 'The question was taken on the adoption of the McEwen (A101) amendment.'),
  ('2026-04-21'::date, 'SF4760', 'A11', 34, 33, 8915, '5e9673eb513eef1dbe0f65832700b9ba4051355b17c7201c88c4dc5520130f2a', 'The question was taken on the adoption of the Marty (A11) amendment.'),
  ('2026-04-21'::date, 'SF4282', 'A-4', 33, 34, 8928, 'f936ddbc49130c732ebe55a211025ca33b566808042a7e90cc03d083fdb00c66', 'The question was taken on the adoption of the Rasmusson (A-4) amendment.'),
  ('2025-04-29'::date, 'SF2077', 'A58', 34, 32, 4186, '9de2f2e7c86531d7bafab34385c7ad62bed40943edcaaa48e173cfc7d43f3ec8', 'The question was taken on the adoption of the Green (A58) amendment.')
), checked AS (
 SELECT p.*, ve.id, ve.motion_text, ve.journal_page, sd.content_sha256, b.id AS parent_id, x.named, x.members, x.hash,
        regexp_replace(lower(split_part(ve.motion_text,'[',1)),'[^a-z0-9]','','g')=regexp_replace(lower(p.question),'[^a-z0-9]','','g') AS question_matches
 FROM p
 JOIN vote_events ve ON ve.occurred_on=p.day AND ve.yea_count=p.yes AND ve.nay_count=p.no AND ve.bill_id IS NULL
 JOIN chambers c ON c.id=ve.chamber_id AND c.slug='senate'
 JOIN legislative_sessions s ON s.id=ve.session_id AND s.jurisdiction_id=c.jurisdiction_id AND s.slug='2025-2026'
 JOIN jurisdictions j ON j.id=c.jurisdiction_id AND j.slug='us-mn'
 JOIN source_documents sd ON sd.id=ve.source_document_id AND sd.jurisdiction_id=j.id
 LEFT JOIN bills b ON b.session_id=s.id AND b.identifier=p.bill
 CROSS JOIN LATERAL (
   SELECT count(*) named,count(m.id) members,
     encode(sha256(convert_to('['||coalesce(string_agg('['||to_json(v.nm)::text||','||to_json(v.choice)::text||']',',' ORDER BY v.nm COLLATE "C"),'')||']','UTF8')),'hex') hash
   FROM (SELECT regexp_replace(lower(mv.source_member_name),'[^a-z]','','g') nm,mv.choice,mv.membership_id
         FROM member_votes mv WHERE mv.vote_event_id=ve.id AND mv.choice IN ('yea','nay')) v
   LEFT JOIN memberships m ON m.id=v.membership_id AND m.session_id=s.id AND m.chamber_id=c.id
   LEFT JOIN legislators l ON l.id=m.legislator_id AND l.jurisdiction_id=j.id
   WHERE m.id IS NULL OR l.id IS NOT NULL
 ) x
 WHERE x.hash=p.named_sha
)
SELECT p.day,p.bill,p.amendment,p.page,
 count(c.id) AS exact_ballot_candidates,
 count(c.id) FILTER (WHERE c.question_matches) AS exact_question_and_ballot,
 count(c.id) FILTER (WHERE c.question_matches AND c.parent_id IS NOT NULL) AS parent_present,
 max(c.named) FILTER (WHERE c.question_matches) AS named_binary,
 max(c.members) FILTER (WHERE c.question_matches) AS in_scope_named_memberships,
 count(c.id) FILTER (WHERE c.question_matches AND c.journal_page IS NULL) AS stored_page_missing,
 count(c.id) FILTER (WHERE c.question_matches AND c.content_sha256=encode(sha256(''::bytea),'hex')) AS original_hash_empty
FROM p LEFT JOIN checked c USING (day,bill,amendment,yes,no,page,named_sha,question)
GROUP BY p.day,p.bill,p.amendment,p.page ORDER BY p.day,p.page,p.bill,p.amendment;
ROLLBACK;

-- Validate the requested membership before returning any Minnesota context,
-- including unassigned bill evidence that is shared across valid members.
CREATE OR REPLACE FUNCTION public.senate_evidence_asof(cutoff date, target_membership uuid DEFAULT NULL)
RETURNS SETOF public.senate_evidence_v LANGUAGE sql STABLE AS $$
  WITH target AS (
    SELECT m.legislator_id
    FROM public.memberships m
    JOIN public.legislators l ON l.id = m.legislator_id
    JOIN public.jurisdictions j ON j.id = l.jurisdiction_id AND j.slug = 'us-mn'
    JOIN public.chambers c ON c.id = m.chamber_id AND c.jurisdiction_id = j.id
    JOIN public.legislative_sessions s ON s.id = m.session_id AND s.jurisdiction_id = j.id
    WHERE m.id = target_membership
  )
  SELECT e.* FROM public.senate_evidence_v e
  WHERE e.observed_on < cutoff
    AND (
      target_membership IS NULL
      OR (
        EXISTS (SELECT 1 FROM target)
        AND (
          (e.membership_id IS NULL AND e.evidence_type IN
            ('bill_text_version','committee_testimony','scorecard_bill_position','omnibus_inclusion_mention','press_statement_bill'))
          OR EXISTS (
            SELECT 1 FROM public.memberships source_m
            JOIN target ON target.legislator_id = source_m.legislator_id
            WHERE source_m.id = e.membership_id
          )
        )
      )
    )
$$;

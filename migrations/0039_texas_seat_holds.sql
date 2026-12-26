-- Additive normalized seat-hold registry for Texas Stage 2 admission.
-- Stores each seat-level qualification or vacancy hold individually (keyed by
-- jurisdiction, session, and seat_id) so multiple holds citing the same shared
-- roster/proclamation source_document never collide on (source_url, content_sha256).
-- Existing tables, rows, and prior migration checksums (0001..0038) are unchanged.

CREATE TABLE IF NOT EXISTS public.texas_seat_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jurisdiction_id uuid NOT NULL REFERENCES public.jurisdictions(id),
  session_id uuid NOT NULL REFERENCES public.legislative_sessions(id),
  chamber_id uuid NOT NULL REFERENCES public.chambers(id),
  seat_id text NOT NULL,
  district text NOT NULL,
  hold_kind text NOT NULL,
  reason text NOT NULL,
  source_document_id uuid NOT NULL REFERENCES public.source_documents(id),
  snapshot_id text NOT NULL,
  serving_eligible boolean NOT NULL DEFAULT false,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT texas_seat_holds_serving_eligible_false CHECK (serving_eligible = false),
  CONSTRAINT texas_seat_holds_unique_seat UNIQUE (jurisdiction_id, session_id, seat_id)
);

CREATE INDEX IF NOT EXISTS texas_seat_holds_jurisdiction_session_idx
  ON public.texas_seat_holds (jurisdiction_id, session_id);

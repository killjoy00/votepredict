-- Projected people are deliberately separate from terms and from serving forecasts.
CREATE TABLE public.projected_seats (
  jurisdiction text REFERENCES public.jurisdictions(slug),
  snapshot text NOT NULL,
  projected_key text NOT NULL,
  seat text NOT NULL,
  member_name text,
  status text NOT NULL CHECK(status IN ('returning','incoming','linked','pending','vacant')),
  observed_by timestamptz NOT NULL,
  roster_record jsonb NOT NULL,
  PRIMARY KEY(jurisdiction,snapshot,projected_key),
  UNIQUE(jurisdiction,snapshot,seat),
  CHECK ((status='vacant') = (member_name IS NULL))
);
CREATE INDEX projected_seat_name ON public.projected_seats(jurisdiction,lower(member_name));

CREATE TABLE public.projected_receipts (
  jurisdiction text NOT NULL,
  snapshot text NOT NULL,
  projected_key text NOT NULL,
  receipt jsonb NOT NULL,
  receipt_key text GENERATED ALWAYS AS (receipt->>'key') STORED,
  family text GENERATED ALWAYS AS (receipt->>'family') STORED NOT NULL,
  usable_after timestamptz NOT NULL,
  PRIMARY KEY(jurisdiction,snapshot,receipt_key),
  FOREIGN KEY(jurisdiction,snapshot,projected_key)
    REFERENCES public.projected_seats(jurisdiction,snapshot,projected_key),
  CHECK ((receipt->>'sourceSha256' ~ '^[a-f0-9]{64}$') IS TRUE),
  CHECK (coalesce(length(receipt->>'sourceUrl'),0)>0),
  CHECK ((usable_after=(receipt->>'usableAfter')::timestamptz) IS TRUE)
);
CREATE INDEX projected_receipt_lookup
 ON public.projected_receipts(jurisdiction,snapshot,projected_key,usable_after DESC,receipt_key);
CREATE INDEX projected_receipt_family
 ON public.projected_receipts(jurisdiction,snapshot,family,usable_after);
CREATE INDEX projected_receipt_search
 ON public.projected_receipts USING gin(to_tsvector('english',receipt));

-- Explicit vintage and strict UTC instant semantics. Never infer historical identity
-- from a later roster. No research holds or empty seats in the evidence path.
CREATE FUNCTION public.projected_evidence_asof(
  state_slug text, vintage text, person_key text, cutoff timestamptz
) RETURNS SETOF public.projected_receipts LANGUAGE sql STABLE STRICT AS $$
  SELECT r.* FROM public.projected_receipts r
  JOIN public.projected_seats s USING(jurisdiction,snapshot,projected_key)
  WHERE s.jurisdiction=state_slug AND s.snapshot=vintage AND s.projected_key=person_key
    AND s.status<>'vacant' AND s.observed_by < cutoff AND r.usable_after < cutoff
$$;

CREATE TABLE public.evidence_review_queue (
  jurisdiction text REFERENCES public.jurisdictions(slug),
  snapshot text NOT NULL,
  category text NOT NULL,
  ordinal integer NOT NULL,
  review jsonb NOT NULL,
  serving_eligible boolean NOT NULL DEFAULT false CHECK (NOT serving_eligible),
  PRIMARY KEY(jurisdiction,snapshot,category,ordinal)
);

-- Keep historical person identifiers even for former members with no imported
-- service term. A printed name alone never creates a person or a membership.
CREATE TABLE public.texas_bill_roles (
  bill_id uuid NOT NULL REFERENCES public.bills(id),
  actor_key text NOT NULL,
  role text NOT NULL,
  usable_after timestamptz NOT NULL,
  proof jsonb NOT NULL,
  PRIMARY KEY(bill_id,actor_key,role),
  CHECK ((proof->>'sourceSha256' ~ '^[a-f0-9]{64}$') IS TRUE),
  CHECK (coalesce(length(proof->>'sourceUrl'),0)>0),
  CHECK ((usable_after=(proof->>'usableAfter')::timestamptz) IS TRUE),
  CHECK ((role=proof->>'role') IS TRUE),
  CHECK (((proof->>'seatId') IS NULL) <> ((proof->>'lrlId') IS NULL)),
  CHECK (actor_key=coalesce('tx-lrl:'||(proof->>'lrlId'),proof->>'seatId'))
);
CREATE INDEX texas_roles_by_actor ON public.texas_bill_roles(actor_key,usable_after,bill_id);
CREATE TABLE public.minnesota_journal_proofs (
  source_url text PRIMARY KEY,
  public_by timestamptz NOT NULL,
  proof jsonb NOT NULL,
  CHECK ((source_url=proof->>'url') IS TRUE),
  CHECK ((proof->>'sha' ~ '^[a-f0-9]{64}$') IS TRUE),
  CHECK ((public_by=(proof->>'publicBy')::timestamptz) IS TRUE)
);

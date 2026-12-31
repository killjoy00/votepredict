-- Source-keyed research only. No inferred service terms, seat assignments or predictions.
-- The subject includes the session for bills, including documents outside the history index.
CREATE TABLE public.stage2_receipts (
  jurisdiction text NOT NULL REFERENCES public.jurisdictions(slug),
  vintage text NOT NULL,
  subject text NOT NULL,
  receipt_key text NOT NULL,
  family text NOT NULL,
  usable_after timestamptz NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY (jurisdiction, vintage, subject, receipt_key),
  CHECK ((length(receipt->>'sourceUrl') > 0) IS TRUE),
  CHECK ((receipt->>'sourceSha256' ~ '^[a-f0-9]{64}$') IS TRUE),
  CHECK ((usable_after = (receipt->>'usableAfter')::timestamptz) IS TRUE),
  CHECK (receipt->>'stance' IS NULL AND receipt->>'seatId' IS NULL),
  CHECK ((
    (jurisdiction = 'us-mn' AND subject ~ '^lrl:[1-9][0-9]*$' AND subject = 'lrl:' || (receipt->>'lrlId')
      AND receipt_key LIKE 'receipt:mn-%' AND receipt_key = receipt->>'key' AND family = receipt->>'family')
    OR
    (jurisdiction = 'us-tx' AND subject ~ '^tx-lrl:[1-9][0-9]*$' AND subject = 'tx-lrl:' || (receipt->>'lrlId')
      AND receipt_key LIKE 'tx:%' AND receipt_key = receipt->>'key' AND family = receipt->>'family')
    OR
    (jurisdiction = 'us-tx' AND subject ~ '^tx-bill:(8[6-9]R|87[123]|88[1234]|89[12]):[HS][A-Z]*[0-9]+$'
      AND subject = 'tx-bill:' || (receipt->>'session') || ':' || (receipt->>'billIdentifier')
      AND family IN ('bill_text','bill_analysis','fiscal_note')
      AND receipt_key = receipt->>'sourceUrl' AND receipt->>'publishedOn' IS NULL)
  ) IS TRUE)
);
CREATE INDEX stage2_receipts_asof ON public.stage2_receipts (jurisdiction, vintage, subject, usable_after);

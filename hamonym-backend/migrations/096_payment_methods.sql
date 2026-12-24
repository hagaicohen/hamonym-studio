BEGIN;

-- Only a verified terminal contract can ever grant a wallet. No implicit grants.
CREATE TABLE entity_payment_methods (
  entity_id uuid NOT NULL REFERENCES entities(id),
  terminal_ref text NOT NULL,
  environment text NOT NULL CHECK (environment IN ('test','live')),
  method text NOT NULL CHECK (method IN ('apple_pay','google_pay','bit','paypal')),
  currencies text[] NOT NULL DEFAULT '{}',
  max_minor bigint CHECK (max_minor > 0),
  enabled_by_manager boolean NOT NULL DEFAULT false,
  verification_ref text,
  verified_at timestamptz,
  valid_until timestamptz,
  PRIMARY KEY (entity_id, terminal_ref, environment, method),
  CHECK (verified_at IS NULL OR (valid_until IS NOT NULL AND valid_until > verified_at
        AND NULLIF(btrim(verification_ref),'') IS NOT NULL AND cardinality(currencies)>0))
);
ALTER TABLE entity_payment_methods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON entity_payment_methods FROM PUBLIC, anon, authenticated;

-- Null on old rows. No reconciliation or inferred payment methods.
ALTER TABLE donations
  ADD COLUMN payment_terminal_ref text,
  ADD COLUMN allowed_payment_methods text[] CHECK (allowed_payment_methods <@ ARRAY['card','apple_pay','google_pay','bit','paypal']::text[]),
  ADD COLUMN expected_operation text CHECK (expected_operation IN ('ChargeOnly','ChargeAndCreateToken')),
  ADD COLUMN verified_payment_method text CHECK (verified_payment_method IN
    ('card','apple_pay','google_pay','bit','paypal','unknown')),
  ADD COLUMN settlement_channel text CHECK (settlement_channel IN ('paypal','cardcom'));

CREATE UNIQUE INDEX donations_terminal_transaction_once
  ON donations(payment_terminal_ref,provider_reference)
  WHERE payment_terminal_ref IS NOT NULL AND provider_reference IS NOT NULL AND status='paid';
-- External reconciliation evidence only. No command here can issue a refund.
-- Multiple partial credits may refer to the same captured donation.
CREATE TABLE donation_settlement_evidence (
  donation_id uuid NOT NULL REFERENCES donations(id),
  channel text NOT NULL CHECK (channel IN ('paypal','cardcom')),
  kind text NOT NULL CHECK (kind IN ('capture','refund')),
  external_reference text NOT NULL CHECK (length(trim(external_reference)) BETWEEN 1 AND 128),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  gross_minor bigint NOT NULL CHECK (gross_minor > 0),
  fee_minor bigint NOT NULL,
  net_minor bigint NOT NULL,
  evidence_ref text NOT NULL CHECK (length(trim(evidence_ref)) BETWEEN 1 AND 160),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel,kind,external_reference),
  CHECK (gross_minor - fee_minor = net_minor)
);
CREATE UNIQUE INDEX donation_single_capture ON donation_settlement_evidence(donation_id) WHERE kind='capture';
CREATE INDEX donation_settlement_lookup ON donation_settlement_evidence(donation_id,kind);
ALTER TABLE donation_settlement_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON donation_settlement_evidence FROM PUBLIC, anon, authenticated;
COMMIT;

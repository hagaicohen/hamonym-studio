BEGIN;
CREATE TABLE IF NOT EXISTS legal_terms_versions (
  version text PRIMARY KEY,
  terms_text text NOT NULL,
  effective_at timestamptz
);
CREATE TABLE IF NOT EXISTS legal_terms_acceptances (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  version text NOT NULL REFERENCES legal_terms_versions(version),
  user_id bigint REFERENCES users(id) ON DELETE SET NULL,
  donation_id uuid REFERENCES donations(id) ON DELETE SET NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NULL OR donation_id IS NULL),
  UNIQUE (version, user_id),
  UNIQUE (version, donation_id)
);
ALTER TABLE legal_terms_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE legal_terms_acceptances ENABLE ROW LEVEL SECURITY;
COMMIT;

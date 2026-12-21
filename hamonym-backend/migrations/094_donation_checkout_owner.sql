-- Apply before deploying the server. No historical ownership is inferred.
BEGIN;
ALTER TABLE donations
  ADD COLUMN checkout_user_id BIGINT REFERENCES users(id),
  ADD CONSTRAINT donations_checkout_owner_matches_link
    CHECK (checkout_user_id IS NULL OR donor_user_id IS NOT DISTINCT FROM checkout_user_id);
COMMIT;

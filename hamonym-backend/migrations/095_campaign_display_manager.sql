BEGIN;
-- Campaign-local display identity only. No grants, account edits or historical backfill.
CREATE TABLE campaign_display_manager (
  campaign_id uuid PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
  revision uuid NOT NULL,
  member_id bigint REFERENCES users(id) ON DELETE SET NULL,
  email text,
  phone text,
  show_email boolean NOT NULL DEFAULT false,
  show_phone boolean NOT NULL DEFAULT false,
  CHECK (NOT show_email OR email IS NOT NULL),
  CHECK (NOT show_phone OR phone IS NOT NULL)
);
REVOKE ALL ON campaign_display_manager FROM PUBLIC;
-- Some managed databases grant new public-schema tables to browser roles by default.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON campaign_display_manager FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON campaign_display_manager FROM authenticated;
  END IF;
END $$;
COMMIT;

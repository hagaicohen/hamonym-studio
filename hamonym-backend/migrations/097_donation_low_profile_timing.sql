BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- No defaults or backfill. Older servers may continue inserting without LP timing.
ALTER TABLE public.donations
  ADD COLUMN lp_requested_at timestamptz,
  ADD COLUMN lp_page_language text,
  ADD COLUMN lp_timeout_minutes smallint,
  ADD CONSTRAINT donations_lp_timing_check CHECK (
    (lp_requested_at IS NULL AND lp_page_language IS NULL AND lp_timeout_minutes IS NULL)
    OR (lp_requested_at IS NOT NULL AND lp_page_language IS NOT NULL
        AND lp_page_language IN ('he','en')
        AND (lp_timeout_minutes IS NULL OR lp_timeout_minutes BETWEEN 5 AND 1440))
  );

COMMIT;

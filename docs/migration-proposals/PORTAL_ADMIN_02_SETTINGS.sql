-- Final proposal for PORTAL-INTEGRATION-02. Do not apply without approval.
BEGIN;

CREATE TABLE public.portal_home_revisions (
  state text NOT NULL CHECK (state IN ('draft', 'published')),
  revision bigint NOT NULL CHECK (revision >= 0),
  configuration jsonb NOT NULL CHECK (jsonb_typeof(configuration) = 'object'),
  updated_by bigint NOT NULL REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (state, revision)
);

ALTER TABLE public.portal_home_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.portal_home_revisions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.portal_home_revisions TO service_role;

CREATE FUNCTION public.write_portal_home_revision(
  p_state text,
  p_expected_revision bigint,
  p_expected_draft_revision bigint,
  p_configuration jsonb,
  p_updated_by bigint
)
RETURNS public.portal_home_revisions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_current_revision bigint;
  v_draft public.portal_home_revisions;
  v_configuration jsonb;
  v_result public.portal_home_revisions;
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('draft', 'published') THEN
    RAISE EXCEPTION 'invalid portal revision state' USING ERRCODE = '22023';
  END IF;

  LOCK TABLE public.portal_home_revisions IN SHARE ROW EXCLUSIVE MODE;

  SELECT COALESCE(MAX(revision), 0) INTO v_current_revision
  FROM public.portal_home_revisions
  WHERE state = p_state;

  IF p_expected_revision IS DISTINCT FROM v_current_revision THEN
    RAISE EXCEPTION 'stale portal revision' USING ERRCODE = '40001';
  END IF;

  IF p_state = 'published' THEN
    SELECT * INTO v_draft
    FROM public.portal_home_revisions
    WHERE state = 'draft'
    ORDER BY revision DESC
    LIMIT 1;

    IF NOT FOUND OR p_expected_draft_revision IS DISTINCT FROM v_draft.revision THEN
      RAISE EXCEPTION 'stale or missing portal draft' USING ERRCODE = '40001';
    END IF;
    v_configuration := v_draft.configuration;
  ELSE
    v_configuration := p_configuration;
  END IF;

  INSERT INTO public.portal_home_revisions (state, revision, configuration, updated_by)
  VALUES (p_state, v_current_revision + 1, v_configuration, p_updated_by)
  RETURNING * INTO v_result;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.write_portal_home_revision(text, bigint, bigint, jsonb, bigint)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.write_portal_home_revision(text, bigint, bigint, jsonb, bigint)
  TO service_role;

COMMIT;

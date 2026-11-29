const PUBLIC_AMBASSADOR = "a.status = 'active' AND a.deleted_at IS NULL";

const AMBASSADOR_COUNT = `(
  SELECT COUNT(*)::int FROM campaign_ambassadors a
  WHERE a.campaign_id = c.id AND ${PUBLIC_AMBASSADOR}
)`;

const STUDIO = "c.layout->'simpleStudio'";
const AMBASSADOR_BLOCKS = `jsonb_array_elements(
  CASE WHEN jsonb_typeof(c.blocks) = 'array' THEN c.blocks ELSE '[]'::jsonb END
) AS block(value)`;
const HAS_AMBASSADOR_MODULE = `(
  jsonb_typeof(${STUDIO}) = 'object'
  OR EXISTS (SELECT 1 FROM ${AMBASSADOR_BLOCKS} WHERE value->>'type' = 'ambassadors')
)`;
const SHOW_PUBLIC_AMBASSADOR_COUNT = `CASE WHEN jsonb_typeof(${STUDIO}) = 'object' THEN
  (${STUDIO}#>'{visible,ambassadors}') IS DISTINCT FROM 'false'::jsonb
  AND (${STUDIO}#>'{management,modules,ambassadors,enabled}') IS DISTINCT FROM 'false'::jsonb
  AND (${STUDIO}#>'{management,modules,ambassadors,visible}') IS DISTINCT FROM 'false'::jsonb
ELSE EXISTS (
  SELECT 1 FROM ${AMBASSADOR_BLOCKS}
  WHERE value->>'type' = 'ambassadors' AND (value->'visible') IS DISTINCT FROM 'false'::jsonb
) END`;

module.exports = { PUBLIC_AMBASSADOR, AMBASSADOR_COUNT, HAS_AMBASSADOR_MODULE, SHOW_PUBLIC_AMBASSADOR_COUNT };

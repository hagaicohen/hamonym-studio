// Use the linked account where available. Older records use the same email
// identity as the personal area, provided it identifies one account.
const AMBASSADOR_PHOTOS = `
  COALESCE(NULLIF(BTRIM(to_jsonb(a)->>'photo_url'), ''), (
    SELECT CASE WHEN COUNT(*) = 1 THEN MAX(NULLIF(BTRIM(item->>'photo'), '')) END
    FROM campaigns photo_campaign
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(photo_campaign.layout#>'{simpleStudio,management,modules,ambassadors,items}') = 'array'
        THEN photo_campaign.layout#>'{simpleStudio,management,modules,ambassadors,items}'
        ELSE '[]'::jsonb END
    ) AS items(item)
    WHERE photo_campaign.id = a.campaign_id AND item->>'id' = a.id::text
  )) AS ambassador_photo_url,
  (SELECT CASE WHEN COUNT(*) = 1 THEN MAX(
      CASE WHEN u.is_active AND u.deleted_at IS NULL
             AND (to_jsonb(a)->>'user_id' IS NOT NULL OR u.email_verified)
           THEN NULLIF(BTRIM(u.picture), '') END
    ) END
    FROM users u
    WHERE CASE WHEN to_jsonb(a)->>'user_id' IS NOT NULL
      THEN u.id::text = to_jsonb(a)->>'user_id'
      ELSE LOWER(u.email) = LOWER(NULLIF(BTRIM(a.email), ''))
    END) AS account_photo_url
`;

module.exports = { AMBASSADOR_PHOTOS };

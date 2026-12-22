// Both recurring inserts bind campaign, entity and instruction as $1, $2 and $7.
// Only the original paid LowProfile signup determines disclosure and attribution.
// Preserve historical attribution even if the ambassador has since become inactive.
exports.signup = `signup AS (
         SELECT d.is_anonymous, a.id AS ambassador_id
         FROM donations d
         LEFT JOIN campaign_ambassadors a ON a.id = d.ambassador_id AND a.campaign_id = d.campaign_id
         WHERE d.recurring_instruction_id = $7 AND d.campaign_id = $1 AND d.entity_id = $2
           AND d.status = 'paid' AND d.low_profile_id IS NOT NULL
         ORDER BY d.created_at, d.id
         LIMIT 1
       )`;

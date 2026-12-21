'use strict';

// Manual donations and paid registrations also credit campaign totals.
// Do not apply to historical reads, settlement callbacks or existing charges.
exports.requireManualCollection = async (db, entityId, campaignId) => {
  const { rows: [campaign] } = await db.query(
    `SELECT c.status, e.status AS entity_status
       FROM campaigns c JOIN entities e ON e.id = c.entity_id
      WHERE c.id = $1 AND c.entity_id = $2 AND c.deleted_at IS NULL AND e.deleted_at IS NULL`,
    [campaignId, entityId]);
  if (!campaign) throw new Error('הקמפיין לא נמצא עבור ישות זו');
  if (campaign.entity_status !== 'active' || campaign.status !== 'published') {
    throw Object.assign(new Error('קבלת תרומות מחייבת ארגון מאושר וקמפיין שפורסם'), {
      status: 403, code: 'CAMPAIGN_NOT_COLLECTING',
    });
  }
};

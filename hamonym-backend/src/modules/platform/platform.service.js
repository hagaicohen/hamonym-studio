const { entityResponse } = require('../entities/entity-response');
const { assertAdminTransition, lifecycleError } = require('../entities/organization-lifecycle');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const db = require('../../db/db');
const entitiesService = require('../entities/entities.service');
const ambassadorsService = require('../ambassadors/ambassadors.service');
const donationsService = require('../donations/donations.service');
const emailService = require('../email/email.service');
const adminNotifications = require('../email/admin-notification.service');
const billingProvisioning = require('../billing-engine/provisioning.service');
const { isCommercialEntity } = require('../entities/commercial-entity');

// Business decision (2026-10, FIN-01): every approved nonprofit must have a
// Hamonym billing account. createBillingAccount() itself never defaults
// fee_rate (see its own comment) -- this is the one place that decides what
// "standard" means for auto-provisioning.
const STANDARD_FEE_RATE = 0.03;

const ORG_SORT_COLUMNS = {
  name: 'COALESCE(NULLIF(e.display_name, \'\'), e.legal_name)',
  status: 'e.status',
  created_at: 'e.created_at',
  campaigns: 'campaigns_count',
  raised: 'total_raised',
  activity: 'e.updated_at',
};

const ACTION_LABELS = {
  approve: 'אושרה',
  reject: 'נדחתה',
  request_changes: 'נדרשו תיקונים',
  suspend: 'הושעתה',
  reactivate: 'הופעלה מחדש',
};

const CAMPAIGN_SORT_COLUMNS = {
  title: 'c.title',
  status: 'c.status',
  created_at: 'c.created_at',
  raised: 'c.current_amount',
  entity: 'e.display_name',
};

const CAMPAIGN_STATUS_LABELS = {
  draft: 'טיוטה',
  published: 'פעיל',
  paused: 'מושהה',
  ended: 'הסתיים',
};

const CAMPAIGN_ACTION_LABELS = {
  feature: 'סומן כמומלץ',
  unfeature: 'הוסר סימון מומלץ',
  lock: 'ננעל לעריכה',
  unlock: 'נפתח לעריכה',
  delete: 'נמחק',
  restore: 'שוחזר',
  transfer_ownership: 'הועבר לעמותה אחרת',
  change_slug: 'כתובת הקמפיין שונתה',
  duplicate: 'שוכפל',
};

function campaignActionLabel(action) {
  if (action.startsWith('status_change:')) {
    const status = action.split(':')[1];
    return `סטטוס שונה ל${CAMPAIGN_STATUS_LABELS[status] || status}`;
  }
  return CAMPAIGN_ACTION_LABELS[action] || action;
}

const USER_SORT_COLUMNS = {
  name: 'u.full_name',
  email: 'u.email',
  role: 'r.name',
  created_at: 'u.created_at',
  last_login_at: 'u.last_login_at',
};

const USER_ACTION_LABELS = {
  disable: 'הושבת',
  enable: 'הופעל מחדש',
  delete: 'נמחק',
  restore: 'שוחזר',
  reset_password_link: 'נוצר קישור לאיפוס סיסמה',
  impersonate: 'בוצעה התחברות בשמו (Impersonation)',
  grant_super_admin: 'הוגדר כסופר אדמין מלא',
  revoke_super_admin: 'הוסרה הרשאת סופר אדמין מלא',
  set_permissions: 'הרשאות פלטפורמה עודכנו',
  create_admin: 'נוצר כמנהל פלטפורמה',
};

const VALID_PLATFORM_PERMISSIONS = ['organizations', 'campaigns'];

function userActionLabel(action) {
  return USER_ACTION_LABELS[action] || action;
}

// tax_document (סעיף 46) is only ever collected for entity_type='association'
// — it's the only type whose registration wizard shows that upload field at
// all (organization-registration/config/entity-config.ts's showSection46).
// A חל״צ/מפלגה/עוסק פטור/עוסק מורשה has no way to upload one and shouldn't
// be penalized/flagged for a document that doesn't apply to them.
const TAX_DOCUMENT_REQUIRED_SQL = `e.entity_type = 'association'`;

const PROFILE_COMPLETION_SQL = `
  ROUND((
    (CASE WHEN e.display_name IS NOT NULL AND e.display_name <> '' THEN 1 ELSE 0 END) +
    (CASE WHEN e.legal_name IS NOT NULL AND e.legal_name <> '' THEN 1 ELSE 0 END) +
    (CASE WHEN e.association_certificate_name IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN NOT (${TAX_DOCUMENT_REQUIRED_SQL}) OR e.tax_document_name IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN e.cardcom_connection_status = 'success' THEN 1 ELSE 0 END)
  ) / 5.0 * 100)::int AS profile_completion
`;

// Any 'draft' entity — a registration with missing details — should chase
// up the platform admin immediately, same as a pending_review one. No time
// buffer: flagged the moment it exists, even mid-wizard. See
// DECISIONS.md (2026-07-20).
// Excludes Partner-role entities: they're created via /partner-import and
// stay 'draft' by design (no organization wizard, no "finish registration"
// step) -- same exclusion getKpis()/getOrganizations() already apply, just
// missing here, which let a Partner clone show up as "עמותות עם פרטים
// חסרים" while the list it links to (correctly Partner-excluding) showed
// nothing behind the count.
// Takes the caller's own correlation name for `entities` (bare table name
// when unaliased, or its alias e.g. 'e') -- callers are NOT consistent
// about aliasing this table, and hardcoding one form broke the other
// (Postgres: "invalid reference to FROM-clause entry for table entities"
// inside getKpis(), which aliases it 'e').
const incompleteDraftSql = (entitiesRef) =>
  `(status = 'draft' AND NOT EXISTS (SELECT 1 FROM entity_roles er WHERE er.entity_id = ${entitiesRef}.id AND er.role = 'partner'))`;

// Lightweight — powers the notification bell, which polls far more often
// than the dashboard is loaded. Same query getAlerts() already runs for the
// 'pending_review' entry, split out so a poll doesn't also pay for KPIs/charts.
exports.getNotificationsCount = async () => {
  const result = await db.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'pending_review')::int AS pending_review,
       COUNT(*) FILTER (WHERE ${incompleteDraftSql('entities')})::int AS incomplete_drafts,
       COUNT(*) FILTER (WHERE status = 'active' AND flagged_for_review)::int AS flagged_for_review
     FROM entities`
  );
  return {
    pendingReviewCount: result.rows[0].pending_review,
    incompleteDraftsCount: result.rows[0].incomplete_drafts,
    flaggedForReviewCount: result.rows[0].flagged_for_review,
  };
};

exports.getDashboardData = async () => {
  const [kpis, alerts, charts] = await Promise.all([
    getKpis(),
    getAlerts(),
    getCharts(),
  ]);
  return { kpis, alerts, charts };
};

async function getKpis() {
  const [entitiesRes, campaignsRes, donationsRes, newDonorsRes] = await Promise.all([
    // Excludes soft-deleted rows (status='deleted' — a hard-deleted, test-data-only
    // status; a real deletion removes the row entirely, see entities.service.js)
    // and Partner-role entities (a different concept from an "organization" for
    // this KPI — see getMyEntities()'s equivalent exclusion).
    db.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'active')::int AS active,
         COUNT(*) FILTER (WHERE status = 'pending_review')::int AS pending_review,
         COUNT(*) FILTER (WHERE ${incompleteDraftSql('e')})::int AS incomplete_drafts
       FROM entities e
       WHERE e.status != 'deleted'
         AND NOT EXISTS (SELECT 1 FROM entity_roles er WHERE er.entity_id = e.id AND er.role = 'partner')`
    ),
    db.query(`SELECT COUNT(*)::int AS active FROM campaigns WHERE status = 'published' AND deleted_at IS NULL`),
    db.query(
      `SELECT
         COALESCE(SUM(amount_ils) FILTER (WHERE status = 'paid' AND created_at >= CURRENT_DATE), 0)::float AS today,
         COALESCE(SUM(amount_ils) FILTER (WHERE status = 'paid' AND created_at >= date_trunc('month', NOW())), 0)::float AS month,
         COUNT(*) FILTER (WHERE status = 'failed' AND created_at >= date_trunc('month', NOW()))::int AS failed_this_month
       FROM donations`
    ),
    db.query(
      `WITH donor_first AS (
         SELECT COALESCE(NULLIF(donor_email, ''), NULLIF(donor_phone, ''), donor_name) AS donor_key,
                MIN(created_at) AS first_at
         FROM donations
         WHERE status = 'paid'
         GROUP BY donor_key
       )
       SELECT COUNT(*)::int AS new_donors
       FROM donor_first
       WHERE first_at >= date_trunc('month', NOW())`
    ),
  ]);

  return {
    totalEntities: entitiesRes.rows[0].total,
    activeEntities: entitiesRes.rows[0].active,
    pendingReviewEntities: entitiesRes.rows[0].pending_review,
    incompleteDraftEntities: entitiesRes.rows[0].incomplete_drafts,
    activeCampaigns: campaignsRes.rows[0].active,
    donationsToday: donationsRes.rows[0].today,
    donationsMonth: donationsRes.rows[0].month,
    failedPaymentsThisMonth: donationsRes.rows[0].failed_this_month,
    newDonorsThisMonth: newDonorsRes.rows[0].new_donors,
  };
}

async function getAlerts() {
  const [pendingRes, incompleteDraftsRes, missingDocsRes, flaggedRes, cardcomRes, overdueRes] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS c FROM entities WHERE status = 'pending_review'`),
    db.query(`SELECT COUNT(*)::int AS c FROM entities WHERE ${incompleteDraftSql('entities')}`),
    db.query(
      `SELECT COUNT(*)::int AS c FROM entities e
       WHERE e.association_certificate_name IS NULL
          OR (${TAX_DOCUMENT_REQUIRED_SQL} AND e.tax_document_name IS NULL)`
    ),
    db.query(`SELECT COUNT(*)::int AS c FROM entities WHERE status = 'active' AND flagged_for_review`),
    db.query(
      `SELECT COUNT(*)::int AS c FROM entities
       WHERE status = 'active' AND cardcom_connection_status IS DISTINCT FROM 'success'`
    ),
    db.query(
      `SELECT COUNT(*)::int AS c FROM campaigns
       WHERE status = 'published' AND end_date IS NOT NULL AND end_date < NOW()`
    ),
  ]);

  const alerts = [];
  if (pendingRes.rows[0].c > 0) {
    alerts.push({ key: 'pending_review', label: 'עמותות ממתינות לאישור', count: pendingRes.rows[0].c, linkQuery: { status: 'pending_review' } });
  }
  if (incompleteDraftsRes.rows[0].c > 0) {
    // Same treatment/urgency as pending_review, kept as its own alert (not
    // merged into the count above) so clicking through actually filters to
    // entities with this real status instead of silently showing nothing.
    alerts.push({ key: 'incomplete_drafts', label: 'עמותות עם פרטים חסרים', count: incompleteDraftsRes.rows[0].c, linkQuery: { status: 'draft' } });
  }
  if (flaggedRes.rows[0].c > 0) {
    // An already-approved entity changed something sensitive (documents,
    // registration number, billing) — the original approval no longer
    // reflects what's actually on file. See entities.service.js
    // computeReapprovalFlag / flagForReviewIfActive.
    alerts.push({ key: 'flagged_for_review', label: 'עמותות פעילות שדורשות בדיקה חוזרת', count: flaggedRes.rows[0].c, linkQuery: { flaggedForReview: '1' } });
  }
  if (missingDocsRes.rows[0].c > 0) {
    alerts.push({ key: 'missing_docs', label: 'עמותות ללא מסמכים', count: missingDocsRes.rows[0].c, linkQuery: { missingDocs: '1' } });
  }
  if (cardcomRes.rows[0].c > 0) {
    alerts.push({ key: 'cardcom_issue', label: 'עמותות פעילות עם סליקה מנותקת', count: cardcomRes.rows[0].c, linkQuery: {} });
  }
  if (overdueRes.rows[0].c > 0) {
    alerts.push({ key: 'overdue_campaigns', label: 'קמפיינים שעברו את תאריך הסיום', count: overdueRes.rows[0].c, linkQuery: {} });
  }
  return alerts;
}

const ACTIVITY_TYPES = ['audit', 'campaign_audit', 'user_audit', 'campaign', 'donation', 'user'];

const ACTIVITY_UNION_SQL = `
  SELECT
    'audit'::text AS type, a.created_at AS ts,
    u.full_name AS actor_name, a.action AS action,
    e.display_name AS entity_name, NULL::text AS campaign_title,
    NULL::numeric AS amount, NULL::text AS user_name
  FROM platform_audit_log a
  JOIN users u ON u.id = a.super_admin_user_id
  JOIN entities e ON e.id = a.entity_id
  WHERE a.entity_id IS NOT NULL

  UNION ALL

  SELECT
    'campaign_audit', a.created_at,
    u.full_name, a.action,
    NULL, c.title,
    NULL, NULL
  FROM platform_audit_log a
  JOIN users u ON u.id = a.super_admin_user_id
  JOIN campaigns c ON c.id = a.campaign_id
  WHERE a.campaign_id IS NOT NULL

  UNION ALL

  SELECT
    'user_audit', a.created_at,
    u.full_name, a.action,
    NULL, NULL,
    NULL, COALESCE(t.full_name, t.email)
  FROM platform_audit_log a
  JOIN users u ON u.id = a.super_admin_user_id
  JOIN users t ON t.id = a.target_user_id
  WHERE a.target_user_id IS NOT NULL

  UNION ALL

  SELECT
    'campaign', c.created_at,
    NULL, NULL,
    e.display_name, c.title,
    NULL, NULL
  FROM campaigns c
  JOIN entities e ON e.id = c.entity_id

  UNION ALL

  SELECT
    'donation', d.created_at,
    NULL, d.currency,
    NULL, c.title,
    d.amount, NULL
  FROM donations d
  JOIN campaigns c ON c.id = d.campaign_id
  WHERE d.status = 'paid'

  UNION ALL

  SELECT
    'user', created_at,
    NULL, NULL,
    NULL, NULL,
    NULL, COALESCE(full_name, email)
  FROM users
`;

function formatActivityRow(r) {
  switch (r.type) {
    case 'audit':
      return { type: r.type, title: `עמותת ${r.entity_name}`, subtitle: `${ACTION_LABELS[r.action] || r.action} ע"י ${r.actor_name}`, timestamp: r.ts };
    case 'campaign_audit':
      return { type: r.type, title: `קמפיין ${r.campaign_title}`, subtitle: `${campaignActionLabel(r.action)} ע"י ${r.actor_name}`, timestamp: r.ts };
    case 'user_audit':
      return { type: r.type, title: `משתמש ${r.user_name}`, subtitle: `${userActionLabel(r.action)} ע"י ${r.actor_name}`, timestamp: r.ts };
    case 'campaign':
      return { type: r.type, title: `קמפיין חדש: ${r.campaign_title}`, subtitle: r.entity_name, timestamp: r.ts };
    case 'donation':
      // The donation branch carries its currency in the `action` column.
      return { type: r.type, title: `תרומה: ${({ USD: '$', EUR: '€' })[r.action] || '₪'}${Math.round(r.amount).toLocaleString('he-IL')}`, subtitle: `לקמפיין ${r.campaign_title}`, timestamp: r.ts };
    case 'user':
      return { type: r.type, title: `משתמש חדש: ${r.user_name}`, subtitle: null, timestamp: r.ts };
    default:
      return { type: r.type, title: r.type, subtitle: null, timestamp: r.ts };
  }
}

exports.getActivityFeed = async ({ type, sortDir, page = 0, limit = 20 }) => {
  const typeFilter = type && ACTIVITY_TYPES.includes(type) ? type : null;
  const whereStr = typeFilter ? `WHERE type = $1` : '';
  const sortOrd = sortDir === 'asc' ? 'ASC' : 'DESC';
  const params = typeFilter ? [typeFilter] : [];

  const [listRes, totalRes] = await Promise.all([
    db.query(
      `SELECT * FROM (${ACTIVITY_UNION_SQL}) combined
       ${whereStr}
       ORDER BY ts ${sortOrd}
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, page * limit]
    ),
    db.query(
      `SELECT COUNT(*)::int AS total FROM (${ACTIVITY_UNION_SQL}) combined ${whereStr}`,
      params
    ),
  ]);

  return {
    items: listRes.rows.map(formatActivityRow),
    total: totalRes.rows[0].total,
    page,
    limit,
  };
};

async function getCharts() {
  const [dailyRes, weeklyRes] = await Promise.all([
    db.query(
      `SELECT gs::date AS day, COALESCE(SUM(d.amount_ils) FILTER (WHERE d.status = 'paid'), 0)::float AS total
       FROM generate_series(CURRENT_DATE - INTERVAL '29 days', CURRENT_DATE, INTERVAL '1 day') gs
       LEFT JOIN donations d ON date_trunc('day', d.created_at) = gs
       GROUP BY gs ORDER BY gs`
    ),
    db.query(
      `SELECT gs::date AS week, COUNT(e.id)::int AS count
       FROM generate_series(date_trunc('week', CURRENT_DATE) - INTERVAL '7 weeks', date_trunc('week', CURRENT_DATE), INTERVAL '1 week') gs
       LEFT JOIN entities e ON date_trunc('week', e.created_at) = gs
       GROUP BY gs ORDER BY gs`
    ),
  ]);

  return {
    donationsDaily: dailyRes.rows.map((r) => ({ date: r.day, value: r.total })),
    entitiesWeekly: weeklyRes.rows.map((r) => ({ date: r.week, value: r.count })),
  };
}

exports.getOrganizations = async ({ search, status, sortBy, sortDir, page = 0, limit = 25, missingDocs, flaggedForReview, noCampaigns, newSince }) => {
  const where = [];
  const params = [];
  let idx = 1;

  // Partner (business) entities are managed exclusively via /partners, never
  // through this nonprofit approval workflow — same exclusion as
  // entities.service.js#getMyEntities, so a business never gets shown or
  // treated as an עמותה here.
  where.push(`NOT EXISTS (SELECT 1 FROM entity_roles er WHERE er.entity_id = e.id AND er.role = 'partner')`);
  // Hard-deleted-in-spirit — status='deleted' is a real soft-delete (see
  // entities.service.js#deleteEntity), not a working state, and should never
  // surface in this admin list regardless of which status chip is active.
  where.push(`e.status != 'deleted'`);

  if (status && status !== 'all') {
    where.push(`e.status = $${idx++}`);
    params.push(status);
  }
  if (search) {
    where.push(`(e.display_name ILIKE $${idx} OR e.legal_name ILIKE $${idx}
      OR e.registration_number::text ILIKE $${idx}
      OR EXISTS (SELECT 1 FROM user_entities ue JOIN users u ON u.id = ue.user_id
                 WHERE ue.entity_id = e.id AND ue.role = 'owner' AND u.full_name ILIKE $${idx}))`);
    params.push(`%${search}%`);
    idx++;
  }
  if (missingDocs) {
    where.push(`(e.association_certificate_name IS NULL OR (${TAX_DOCUMENT_REQUIRED_SQL} AND e.tax_document_name IS NULL))`);
  }
  if (flaggedForReview) {
    where.push(`e.flagged_for_review = true`);
  }
  if (newSince) {
    where.push(`e.created_at >= NOW() - ($${idx++} || ' days')::interval`);
    params.push(String(newSince));
  }

  const whereStr = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sortCol = ORG_SORT_COLUMNS[sortBy] || 'e.created_at';
  const sortOrd = sortDir === 'asc' ? 'ASC' : 'DESC';

  // noCampaigns filters on the per-row lateral column, applied after the joins below
  const noCampaignsClause = noCampaigns ? `${where.length ? 'AND' : 'WHERE'} COALESCE(camp.campaigns_count, 0) = 0` : '';

  const [listRes, totalRes, allRes] = await Promise.all([
    db.query(
      `SELECT
         e.id, e.display_name, e.legal_name, e.registration_number, e.logo_url, e.status, e.created_at, e.updated_at,
         e.flagged_for_review, e.flagged_for_review_reason, e.flagged_for_review_at,
         ${PROFILE_COMPLETION_SQL},
         ARRAY_REMOVE(ARRAY[
           CASE WHEN NULLIF(e.display_name, '') IS NULL THEN 'שם תצוגה' END,
           CASE WHEN NULLIF(e.legal_name, '') IS NULL THEN 'שם רשמי' END,
           CASE WHEN e.association_certificate_name IS NULL THEN 'תעודת התאגדות' END,
           CASE WHEN NOT (${TAX_DOCUMENT_REQUIRED_SQL}) OR e.tax_document_name IS NOT NULL THEN NULL ELSE 'אישור סעיף 46' END,
           CASE WHEN e.cardcom_connection_status IS DISTINCT FROM 'success' THEN 'חיבור סליקה' END
         ], NULL) AS missing_profile_fields,
         owner.full_name AS owner_name, owner.email AS owner_email,
         COALESCE(camp.campaigns_count, 0) AS campaigns_count,
         COALESCE(camp.active_campaigns_count, 0) AS active_campaigns_count,
         COALESCE(camp.total_raised, 0)::float AS total_raised
       FROM entities e
       LEFT JOIN LATERAL (
         SELECT u.full_name, u.email
         FROM user_entities ue
         JOIN users u ON u.id = ue.user_id
         WHERE ue.entity_id = e.id AND ue.role = 'owner'
         LIMIT 1
       ) owner ON true
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS campaigns_count,
           COUNT(*) FILTER (WHERE c.status = 'published')::int AS active_campaigns_count,
           COALESCE(SUM(c.current_amount), 0) AS total_raised
         FROM campaigns c
         WHERE c.entity_id = e.id AND c.deleted_at IS NULL
       ) camp ON true
       ${whereStr}
       ${noCampaignsClause}
       ORDER BY ${sortCol} ${sortOrd}, e.id
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, page * limit]
    ),
    db.query(
      `SELECT COUNT(*)::int AS total
       FROM entities e
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS campaigns_count FROM campaigns c WHERE c.entity_id = e.id AND c.deleted_at IS NULL
       ) camp ON true
       ${whereStr}
       ${noCampaignsClause}`,
      params
    ),
    db.query(`SELECT COUNT(*)::int AS total FROM entities e
      WHERE e.status != 'deleted'
        AND NOT EXISTS (SELECT 1 FROM entity_roles er WHERE er.entity_id = e.id AND er.role = 'partner')`),
  ]);

  return {
    organizations: listRes.rows,
    total: totalRes.rows[0].total,
    unfilteredTotal: allRes.rows[0].total,
    page,
    limit,
  };
};

const PARTNER_SORT_COLUMNS = {
  name: 'COALESCE(NULLIF(e.display_name, \'\'), e.legal_name)',
  created_at: 'e.created_at',
  campaigns: 'campaigns_count',
};

// Partners (entity_roles.role='partner') never go through the nonprofit
// approval lifecycle (draft/pending_review/active, association_certificate,
// tax_document) — getOrganizations' filters/PROFILE_COMPLETION_SQL don't
// apply to them at all, hence a separate query rather than a shared one with
// extra branches. campaigns_count here counts DISTINCT campaign_partners
// rows, not campaigns.entity_id (a Partner owns no campaigns of its own —
// see PARTNER_DOMAIN_MODEL_ADR.md §11).
exports.getPartners = async ({ search, sortBy, sortDir, page = 0, limit = 25, noCampaigns, newSince, hidden }) => {
  const where = [`er.role = 'partner'`, `e.deleted_at IS NULL`];
  const params = [];
  let idx = 1;

  if (search) {
    where.push(`(e.display_name ILIKE $${idx} OR e.legal_name ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx++;
  }
  if (hidden) {
    where.push(`e.is_hidden = true`);
  }
  if (newSince) {
    where.push(`e.created_at >= NOW() - ($${idx++} || ' days')::interval`);
    params.push(String(newSince));
  }

  const whereStr = `WHERE ${where.join(' AND ')}`;
  const sortCol = PARTNER_SORT_COLUMNS[sortBy] || 'e.created_at';
  const sortOrd = sortDir === 'asc' ? 'ASC' : 'DESC';
  const noCampaignsClause = noCampaigns ? `AND COALESCE(camp.campaigns_count, 0) = 0` : '';

  const [listRes, totalRes] = await Promise.all([
    db.query(
      `SELECT
         e.id, e.display_name, e.legal_name, e.logo_url, e.website, e.is_hidden,
         e.created_at, e.updated_at,
         owner.full_name AS owner_name, owner.email AS owner_email,
         COALESCE(camp.campaigns_count, 0) AS campaigns_count,
         primary_campaign.slug AS campaign_slug
       FROM entities e
       JOIN entity_roles er ON er.entity_id = e.id
       LEFT JOIN LATERAL (
         SELECT u.full_name, u.email
         FROM user_entities ue
         JOIN users u ON u.id = ue.user_id
         WHERE ue.entity_id = e.id AND ue.role = 'owner'
         LIMIT 1
       ) owner ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(DISTINCT cp.campaign_id)::int AS campaigns_count
         FROM campaign_partners cp
         WHERE cp.partner_entity_id = e.id
       ) camp ON true
       -- "אתר" here is a link into OUR system, not the partner's own real-world
       -- website (entities.website is unreliable for clone-imported partners —
       -- it holds the SOURCE page's URL the content was cloned from, not a
       -- real site of theirs). Most-recently-linked campaign, if any.
       LEFT JOIN LATERAL (
         SELECT c.slug
         FROM campaign_partners cp
         JOIN campaigns c ON c.id = cp.campaign_id
         WHERE cp.partner_entity_id = e.id AND c.deleted_at IS NULL
         ORDER BY cp.created_at DESC
         LIMIT 1
       ) primary_campaign ON true
       ${whereStr}
       ${noCampaignsClause}
       ORDER BY ${sortCol} ${sortOrd}
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, page * limit]
    ),
    db.query(
      `SELECT COUNT(*)::int AS total
       FROM entities e
       JOIN entity_roles er ON er.entity_id = e.id
       LEFT JOIN LATERAL (
         SELECT COUNT(DISTINCT cp.campaign_id)::int AS campaigns_count
         FROM campaign_partners cp
         WHERE cp.partner_entity_id = e.id
       ) camp ON true
       ${whereStr}
       ${noCampaignsClause}`,
      params
    ),
  ]);

  return {
    partners: listRes.rows,
    total: totalRes.rows[0].total,
    page,
    limit,
  };
};

exports.getOrganizationDetail = async (entityId) => {
  const [entity, usersRes, campaignsRes, ambassadors, donations, auditRes] = await Promise.all([
    entitiesService.getEntityById(entityId),
    db.query(
      `SELECT u.id, u.full_name, u.email, ue.role
       FROM user_entities ue
       JOIN users u ON u.id = ue.user_id
       WHERE ue.entity_id = $1`,
      [entityId]
    ),
    db.query(
      `SELECT id, title, slug, status, current_amount, target_amount, supporters_count, is_featured, is_locked, created_at
       FROM campaigns
       WHERE entity_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC`,
      [entityId]
    ),
    ambassadorsService.getEntityAmbassadorsList(entityId),
    donationsService.getEntityDonationsSummary(entityId, { limit: 10 }),
    db.query(
      `SELECT a.id, a.action, a.notes, a.reason_tags, a.created_at, u.full_name AS super_admin_name
       FROM platform_audit_log a
       JOIN users u ON u.id = a.super_admin_user_id
       WHERE a.entity_id = $1
       ORDER BY a.created_at DESC`,
      [entityId]
    ),
  ]);

  if (!entity) throw new Error('Entity not found');

  return {
    entity,
    users: usersRes.rows,
    campaigns: campaignsRes.rows,
    ambassadors,
    donations: donations.donations,
    donationsKpi: donations.kpi,
    auditLog: auditRes.rows,
    donorCount: donations.donorCount,
  };
};

async function setStatus(entityId, superAdminUserId, status, action, notes, reasonTags, ip) {
  const client = await db.connect();
  let auditLogId = null;
  let autoPublishedCount = 0;
  let updatedEntity = null;
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT status, flagged_for_review, deleted_at FROM entities WHERE id = $1 FOR UPDATE', [entityId]);
    if (!locked.rows[0] || locked.rows[0].deleted_at) throw lifecycleError('Entity not found', 404, 'ENTITY_NOT_FOUND');
    assertAdminTransition(locked.rows[0], action);
    if (locked.rows[0].status === 'rejected' && action === 'request_changes') {
      const actor = await client.query('SELECT is_super_admin FROM users WHERE id = $1', [superAdminUserId]);
      if (!actor.rows[0]?.is_super_admin) throw lifecycleError('Forbidden', 403, 'SUPER_ADMIN_REQUIRED');
    }


    // Approving/reactivating is the admin's sign-off on the entity as it
    // currently stands, so it also clears any reapproval flag raised by
    // computeReapprovalFlag/flagForReviewIfActive since the last review.
    const clearsFlag = status === 'active';
    const result = await client.query(
      `UPDATE entities
       SET status = $1,
           updated_at = NOW(),
           requires_completion = CASE WHEN $3 THEN false ELSE requires_completion END,
           flagged_for_review = CASE WHEN $3 THEN false ELSE flagged_for_review END,
           flagged_for_review_reason = CASE WHEN $3 THEN NULL ELSE flagged_for_review_reason END,
           flagged_for_review_at = CASE WHEN $3 THEN NULL ELSE flagged_for_review_at END
       WHERE id = $2 RETURNING *`,
      [status, entityId, clearsFlag]
    );
    if (!result.rows[0]) throw new Error('Entity not found');
    updatedEntity = result.rows[0];

    // RETURNING id (2026-10-05, Pilot Email P0): this row IS the decision —
    // one audit row per approve/reject click — so its id is the natural
    // stable idempotency key for "the email about THIS decision". A
    // timestamp or the entity id alone would either collide across repeat
    // decisions or dedupe two genuinely different decisions into one.
    const auditRes = await client.query(
      `INSERT INTO platform_audit_log (super_admin_user_id, entity_id, action, notes, reason_tags, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [superAdminUserId, entityId, action, notes || null, reasonTags && reasonTags.length ? reasonTags : null, ip || null]
    );
    auditLogId = auditRes.rows[0].id;

    // Publication intent (2026-09-24) — ONLY the entity's initial approval
    // auto-publishes anything it was asked to. Deliberately gated on
    // action === 'approve', not just status === 'active': a suspend→
    // reactivate cycle also lands on status:'active' via the exact same
    // setStatus() function (see exports.reactivate below), and a draft
    // sitting untouched since before the suspension must never resurface
    // as published just because the entity came back — publish_requested_at
    // means "finished and asked to publish, waiting on the ENTITY'S FIRST
    // approval", not "publish whenever the entity is next active for any
    // reason". Runs inside this same transaction — see
    // campaigns.service.js#publishRequestedCampaigns's own doc comment.
    if (status === 'active' && action === 'approve') {
      const publishedIds = await require('../campaigns/campaigns.service').publishRequestedCampaigns(entityId, client);
      autoPublishedCount = publishedIds?.length || 0;
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const entity = updatedEntity;

  // Transactional email — AFTER COMMIT, never inside the transaction above
  // (same rule donations.service.js#queueReceiptEmail already follows: an
  // email about a state change that a rollback then erased is worse than no
  // email at all). Never throws: the approval/rejection the Super Admin
  // just performed is already durable by this point, so a failure to even
  // *queue* an email must not surface to them as if the decision itself
  // failed. Logged, not raised. emailService.queue is itself
  // fire-and-forget and swallows provider errors (see email.service.js).
  if (action === 'approve' || action === 'reject') {
    await notifyEntityDecision({ entity, entityId, action, auditLogId, autoPublishedCount });
  }

  // Billing-account provisioning (FIN-01, 2026-10) — AFTER COMMIT, its own
  // separate call, deliberately NOT nested inside the transaction above:
  // createBillingAccount() opens its own pool.connect()/BEGIN/COMMIT (it is
  // not written to accept an external client), so calling it while the
  // approve transaction above is still open would be two uncoordinated
  // transactions on two connections -- exactly the unsafe cross-transaction
  // call this change must avoid. Sequencing it after the approve COMMIT
  // means the entity's approval is already durable before this runs, so a
  // failure here can never roll back or appear to invalidate the approval
  // itself -- same resilience shape as notifyEntityDecision above. Scoped to
  // 'approve' only (not 'reactivate', which also reaches status:'active')
  // because a reactivated entity was already approved once and already has
  // an account; BILLING_ACCOUNT_ALREADY_EXISTS is still the catch-all no-op
  // guard underneath, same DB UNIQUE constraint createBillingAccount already
  // relies on, so this is safe even if that scoping assumption is ever wrong.
  if (action === 'approve' && !isCommercialEntity(entity.entity_type)) {
    try {
      await billingProvisioning.createBillingAccount({
        entityId,
        feeRate: STANDARD_FEE_RATE,
        preferredCollectionMethod: 'card',
        superAdminUserId,
        notes: 'Auto-provisioned on entity approval (standard 3% fee) — FIN-01',
        ip,
      });
    } catch (err) {
      if (err.code !== 'BILLING_ACCOUNT_ALREADY_EXISTS') {
        console.error('[setStatus] auto-provisioning billing account failed:', err.message);
      }
    }
  }

  return entityResponse(entity);
}

// Recipient resolution deliberately reuses billing-setup-notification
// .service.js#resolveEntityAdmins rather than inventing a second rule: that
// is the already-settled definition of "entity administrator"
// (user_entities.role = 'owner' AND users.is_active), with its own comment
// explaining why 'owner' is the correct target in today's production data.
// An entity can legitimately have several owners — all of them are notified,
// and no arbitrary single user is ever guessed.
//
// Rejection reason: read back through the EXACT same filtered lookup the
// entity's own Settings page uses (entities.service.js#getApprovalStatus ->
// APPROVAL_DECISION_ACTIONS), i.e. only the note attached to THIS approval
// decision. platform_audit_log is a shared audit trail and its non-decision
// rows have already leaked internal billing notes to a user-facing screen
// once; reading the decision row by its own id can't repeat that. If the
// note is empty, nothing is passed and the template falls back to a neutral
// "requires attention / contact us" wording instead of inventing a reason.
async function notifyEntityDecision({ entity, entityId, action, auditLogId, autoPublishedCount }) {
  try {
    const { resolveEntityAdmins } = require('../billing-engine/billing-setup-notification.service');
    const admins = await resolveEntityAdmins(entityId);
    if (admins.length === 0) return;

    const entityName = entity?.display_name || entity?.legal_name || 'העמותה';
    const frontBase = process.env.FRONTEND_URL || 'http://localhost:4200';

    let template;
    let data;
    let keyPrefix;
    if (action === 'approve') {
      template = 'entity-approved';
      keyPrefix = 'ENTITY_APPROVED';
      data = {
        entityName,
        dashboardUrl: `${frontBase}/dashboard`,
        hadPendingCampaigns: autoPublishedCount > 0,
      };
    } else {
      const decisionRes = await db.query(
        `SELECT notes FROM platform_audit_log WHERE id = $1 AND action = 'reject' LIMIT 1`,
        [auditLogId]
      );
      template = 'entity-rejected';
      keyPrefix = 'ENTITY_REJECTED';
      data = {
        entityName,
        reason: decisionRes.rows[0]?.notes || null,
        settingsUrl: `${frontBase}/settings/entities/${entityId}`,
        supportEmail: process.env.EMAIL_REPLY_TO || null,
      };
    }

    for (const admin of admins) {
      emailService.queue({
        template,
        to: admin.email,
        data,
        entityId,
        userId: admin.id,
        // One email per (decision, recipient) — a repeated approve/reject
        // request writes a NEW audit row and is therefore a new decision,
        // while a retried/duplicated dispatch of the same decision collides
        // on this key and sends nothing (migration 070).
        idempotencyKey: `${keyPrefix}:${entityId}:${auditLogId}:${admin.id}`,
      });
    }
  } catch (err) {
    console.error(`[platform.setStatus] failed to queue ${action} email:`, err.message);
  }
}

exports.approve = (entityId, superAdminUserId, notes, reasonTags, ip) =>
  setStatus(entityId, superAdminUserId, 'active', 'approve', notes, null, ip);

exports.reject = (entityId, superAdminUserId, notes, reasonTags, ip) =>
  setStatus(entityId, superAdminUserId, 'rejected', 'reject', notes, reasonTags, ip);

exports.requestChanges = (entityId, superAdminUserId, notes, reasonTags, ip) =>
  setStatus(entityId, superAdminUserId, 'changes_requested', 'request_changes', notes, reasonTags, ip);

exports.suspend = (entityId, superAdminUserId, notes, reasonTags, ip) =>
  setStatus(entityId, superAdminUserId, 'suspended', 'suspend', notes, reasonTags, ip);

exports.reactivate = (entityId, superAdminUserId, notes, reasonTags, ip) =>
  setStatus(entityId, superAdminUserId, 'active', 'reactivate', notes, null, ip);

// AI Visibility Gate — every AI-labeled capability (campaign creation via
// AI, campaign advisor, publish-step suggestions, partner AI website
// import) is hidden by default; only a Platform Admin can grant it,
// per-entity. Simple boolean toggle, same audited-transaction shape as
// setStatus above, just no flag-clearing side effect.
exports.setAiAccess = async (entityId, superAdminUserId, enabled, ip) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE entities SET ai_features_enabled = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [enabled, entityId]
    );
    if (!result.rows[0]) throw new Error('Entity not found');

    await client.query(
      `INSERT INTO platform_audit_log (super_admin_user_id, entity_id, action, ip_address)
       VALUES ($1, $2, $3, $4)`,
      [superAdminUserId, entityId, enabled ? 'ai_access_grant' : 'ai_access_revoke', ip || null]
    );

    await client.query('COMMIT');
    return entityResponse(result.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// Platform-admin-only permanent erasure — irreversible, unlike the entity
// manager's own soft-delete (entities.service.js softDeleteEntity). Most FK
// children (campaigns, donations, campaign_ambassadors, entity_billing,
// user_entities) cascade automatically; receipts/email_logs/platform_audit_log
// use ON DELETE NO ACTION (financial/audit records shouldn't silently vanish
// via an unrelated cascade), so those are cleared explicitly first. The audit
// trail for this exact action is preserved with entity_id set to NULL —
// the entity is gone by the time it would try to reference it.
exports.hardDeleteEntity = async (entityId, superAdminUserId, notes, ip) => {
  const client = await db.connect();
  let auditLogId = null;
  let deletedEntityName = null;
  try {
    await client.query('BEGIN');

    const entityRes = await client.query(
      `SELECT display_name FROM entities WHERE id = $1`,
      [entityId]
    );
    if (!entityRes.rows[0]) throw new Error('Entity not found');
    const entityName = entityRes.rows[0].display_name;

    await client.query(
      `DELETE FROM receipts WHERE entity_id = $1
         OR campaign_id IN (SELECT id FROM campaigns WHERE entity_id = $1)`,
      [entityId]
    );
    await client.query(
      `DELETE FROM email_logs WHERE entity_id = $1
         OR campaign_id IN (SELECT id FROM campaigns WHERE entity_id = $1)`,
      [entityId]
    );
    await client.query(
      `UPDATE platform_audit_log SET entity_id = NULL, campaign_id = NULL
       WHERE entity_id = $1
          OR campaign_id IN (SELECT id FROM campaigns WHERE entity_id = $1)`,
      [entityId]
    );

    await client.query(`DELETE FROM entities WHERE id = $1`, [entityId]);

    // RETURNING id (2026-10-07, Admin Notifications P0) — this row is the
    // permanent, in-transaction record of the deletion, so its id is the
    // natural idempotency basis for the notification about it. Nothing else
    // survives: the entity row is gone by this point.
    const auditRes = await client.query(
      `INSERT INTO platform_audit_log (super_admin_user_id, entity_id, action, notes, ip_address)
       VALUES ($1, NULL, 'hard_delete', $2, $3)
       RETURNING id`,
      [superAdminUserId, `מחיקה לצמיתות: ${entityName} (${entityId})${notes ? ' — ' + notes : ''}`, ip || null]
    );
    auditLogId = auditRes.rows[0].id;
    deletedEntityName = entityName;

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  // Admin/ops notification (event H) — strictly AFTER COMMIT. A rollback
  // must never leave behind an email announcing a deletion that did not
  // happen, and this notification can never affect the delete: by the time
  // it runs the transaction is closed and its result already returned below.
  // Keyed on (entityId, auditLogId) so a retried/duplicated request — which
  // would be a NEW audit row — is its own event, while any re-dispatch of
  // this one sends nothing.
  //
  // The email_logs row for this notification deliberately carries no
  // entity_id: the entity is deleted (the FK would reject it), and
  // hardDeleteEntity itself deletes email_logs by entity_id, which must not
  // be able to erase the record of the deletion.
  if (auditLogId) {
    adminNotifications.queueAdminNotification('entity_hard_deleted', {
      incidentKey: `ENTITY_HARD_DELETE:${entityId}:${auditLogId}`,
      data: {
        entityId,
        entityName: deletedEntityName,
        actingAdminId: superAdminUserId,
        auditLogId,
        deletedAt: new Date().toISOString(),
        notes: notes || null,
      },
    });
  }

  return { success: true, entityName: deletedEntityName };
};

exports.getCampaigns = async ({ search, status, entityId, sortBy, sortDir, page = 0, limit = 25, showDeleted, featuredOnly }) => {
  const where = [];
  const params = [];
  let idx = 1;

  where.push(showDeleted ? `c.deleted_at IS NOT NULL` : `c.deleted_at IS NULL`);

  if (status && status !== 'all') {
    where.push(`c.status = $${idx++}`);
    params.push(status);
  }
  if (entityId) {
    where.push(`c.entity_id = $${idx++}`);
    params.push(entityId);
  }
  if (search) {
    where.push(`c.title ILIKE $${idx}`);
    params.push(`%${search}%`);
    idx++;
  }
  if (featuredOnly) {
    where.push(`c.is_featured = true`);
  }

  const whereStr = `WHERE ${where.join(' AND ')}`;
  const sortCol = CAMPAIGN_SORT_COLUMNS[sortBy] || 'c.created_at';
  const sortOrd = sortDir === 'asc' ? 'ASC' : 'DESC';

  const [listRes, totalRes] = await Promise.all([
    db.query(
      `SELECT
         c.id, c.title, c.slug, c.status, c.current_amount, c.target_amount, c.supporters_count,
         c.is_featured, c.is_locked, c.deleted_at, c.created_at,
         (SELECT btrim(media.url)
          FROM (VALUES
            (1, CASE WHEN COALESCE(NULLIF(c.layout #>> '{simpleStudio,content,hero,mediaType}', ''), c.hero_type::text) = 'video'
                     THEN c.layout #>> '{simpleStudio,content,hero,videoPoster}' END),
            (2, c.layout #>> '{simpleStudio,content,hero,image}'),
            (3, c.cover_image_url)
          ) AS media(priority, url)
          WHERE btrim(media.url) ~* '^https?://[^[:space:]]+$'
             OR btrim(media.url) ~ '^/(assets|portal)/[^[:space:]]+$'
          ORDER BY media.priority
          LIMIT 1) AS thumbnail_url,
         e.id AS entity_id, e.display_name AS entity_name
       FROM campaigns c
       JOIN entities e ON e.id = c.entity_id
       ${whereStr}
       ORDER BY ${sortCol} ${sortOrd}
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, page * limit]
    ),
    db.query(
      `SELECT COUNT(*)::int AS total FROM campaigns c JOIN entities e ON e.id = c.entity_id ${whereStr}`,
      params
    ),
  ]);

  return {
    campaigns: listRes.rows,
    total: totalRes.rows[0].total,
    page,
    limit,
  };
};

exports.getCampaignDetail = async (campaignId) => {
  const [campaignRes, auditRes] = await Promise.all([
    db.query(
      `SELECT c.*, e.display_name AS entity_name
       FROM campaigns c
       JOIN entities e ON e.id = c.entity_id
       WHERE c.id = $1
       LIMIT 1`,
      [campaignId]
    ),
    db.query(
      `SELECT a.id, a.action, a.notes, a.created_at, u.full_name AS super_admin_name
       FROM platform_audit_log a
       JOIN users u ON u.id = a.super_admin_user_id
       WHERE a.campaign_id = $1
       ORDER BY a.created_at DESC`,
      [campaignId]
    ),
  ]);

  if (!campaignRes.rows.length) throw new Error('Campaign not found');

  return {
    campaign: campaignRes.rows[0],
    auditLog: auditRes.rows,
  };
};

async function campaignAction(campaignId, superAdminUserId, action, notes, ip, mutate) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const result = await mutate(client);
    if (!result.rows[0]) throw new Error('Campaign not found');

    await client.query(
      `INSERT INTO platform_audit_log (super_admin_user_id, campaign_id, action, notes, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [superAdminUserId, campaignId, action, notes || null, ip || null]
    );

    await client.query('COMMIT');
    return result.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

exports.setCampaignStatus = (campaignId, superAdminUserId, status, notes, ip) =>
  campaignAction(campaignId, superAdminUserId, `status_change:${status}`, notes, ip, (client) =>
    client.query(
      `UPDATE campaigns SET status = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [status, campaignId]
    )
  );

exports.setCampaignFeatured = (campaignId, superAdminUserId, featured, ip) =>
  campaignAction(campaignId, superAdminUserId, featured ? 'feature' : 'unfeature', null, ip, (client) =>
    client.query(
      `UPDATE campaigns SET is_featured = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [featured, campaignId]
    )
  );

exports.setCampaignLocked = (campaignId, superAdminUserId, locked, notes, ip) =>
  campaignAction(campaignId, superAdminUserId, locked ? 'lock' : 'unlock', notes, ip, (client) =>
    client.query(
      `UPDATE campaigns SET is_locked = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [locked, campaignId]
    )
  );

exports.softDeleteCampaign = (campaignId, superAdminUserId, notes, ip) =>
  campaignAction(campaignId, superAdminUserId, 'delete', notes, ip, (client) =>
    client.query(
      `UPDATE campaigns SET deleted_at = NOW(), deleted_by = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [superAdminUserId, campaignId]
    )
  );

// Slug-reuse collision on restore (2026-10-08, migration 069): the partial
// unique index campaigns_slug_unique_active only covers non-deleted rows, so
// a campaign's slug can legitimately be taken by a different, newer active
// campaign while this one was soft-deleted. Restoring it then collides.
// Same translation campaigns.service.js already uses for this exact
// constraint (err.code === '23505' -> 'Campaign slug already exists'), so
// the Super Admin sees the same clean, understood message instead of a raw
// Postgres constraint-violation string.
exports.restoreCampaign = (campaignId, superAdminUserId, notes, ip) =>
  campaignAction(campaignId, superAdminUserId, 'restore', notes, ip, async (client) => {
    try {
      return await client.query(
        `UPDATE campaigns SET deleted_at = NULL, deleted_by = NULL, updated_at = NOW() WHERE id = $1 AND deleted_at IS NOT NULL RETURNING *`,
        [campaignId]
      );
    } catch (err) {
      if (err.code === '23505') {
        throw new Error('Campaign slug already exists');
      }
      throw err;
    }
  });

exports.transferCampaignOwnership = (campaignId, superAdminUserId, newEntityId, notes, ip) =>
  campaignAction(campaignId, superAdminUserId, 'transfer_ownership', notes, ip, (client) =>
    client.query(
      `UPDATE campaigns SET entity_id = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [newEntityId, campaignId]
    )
  );

exports.setCampaignSlug = (campaignId, superAdminUserId, newSlug, notes, ip) =>
  campaignAction(campaignId, superAdminUserId, 'change_slug', notes, ip, (client) =>
    client.query(
      `UPDATE campaigns SET slug = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [newSlug, campaignId]
    )
  );

exports.duplicateCampaign = async (campaignId, superAdminUserId, notes, ip) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const srcRes = await client.query(`SELECT * FROM campaigns WHERE id = $1 LIMIT 1`, [campaignId]);
    const src = srcRes.rows[0];
    if (!src) throw new Error('Campaign not found');

    const columns = Object.keys(src).filter((k) => !['id', 'created_at', 'updated_at', 'published_at'].includes(k));
    const newSlug = `${src.slug}-copy-${Date.now()}`;

    // Matches campaigns.service.js's JSON_COLUMNS: these are jsonb, so they need an
    // explicit JSON.stringify — pg's default Array.isArray branch would otherwise
    // format them as Postgres array literals instead of JSON. Everything else
    // (including the native numeric[] columns suggested_amounts/monthly_amounts)
    // must be passed through untouched so pg's own array serialization applies.
    const JSONB_COLUMNS = new Set([
      'hero_text_style', 'hero_cta_config', 'rewards', 'sponsors',
      'ambassadors', 'updates', 'blocks', 'layout',
    ]);
    const toInsertValue = (key, v) => {
      if (v === null || v === undefined || v instanceof Date) return v;
      return JSONB_COLUMNS.has(key) && typeof v === 'object' ? JSON.stringify(v) : v;
    };

    const values = columns.map((k) => {
      if (k === 'slug') return newSlug;
      if (k === 'status') return 'draft';
      if (k === 'current_amount' || k === 'supporters_count') return 0;
      return toInsertValue(k, src[k]);
    });
    const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');

    const insertRes = await client.query(
      `INSERT INTO campaigns (${columns.join(', ')}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    const newCampaign = insertRes.rows[0];

    await client.query(
      `INSERT INTO platform_audit_log (super_admin_user_id, campaign_id, action, notes, ip_address)
       VALUES ($1, $2, 'duplicate', $3, $4)`,
      [superAdminUserId, campaignId, notes || `שוכפל ל: ${newCampaign.title} (${newCampaign.id})`, ip || null]
    );

    await client.query('COMMIT');
    return newCampaign;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

exports.getRoles = async () => {
  const res = await db.query(`SELECT id, code, name FROM roles ORDER BY id`);
  return res.rows;
};

exports.getUsers = async ({ search, roleId, status, sortBy, sortDir, page = 0, limit = 25 }) => {
  const where = [];
  const params = [];
  let idx = 1;

  if (status === 'deleted') {
    where.push(`u.deleted_at IS NOT NULL`);
  } else {
    where.push(`u.deleted_at IS NULL`);
    if (status === 'active') where.push(`u.is_active = true`);
    if (status === 'disabled') where.push(`u.is_active = false`);
    if (status === 'super_admin') where.push(`u.is_super_admin = true`);
  }

  if (roleId) {
    where.push(`u.role_id = $${idx++}`);
    params.push(roleId);
  }
  if (search) {
    where.push(`(u.full_name ILIKE $${idx} OR u.email ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx++;
  }

  const whereStr = `WHERE ${where.join(' AND ')}`;
  const sortCol = USER_SORT_COLUMNS[sortBy] || 'u.created_at';
  const sortOrd = sortDir === 'asc' ? 'ASC' : 'DESC';

  const [listRes, totalRes] = await Promise.all([
    db.query(
      `SELECT
         u.id, u.email, u.full_name, u.phone, u.role_id, r.name AS role_name,
         u.is_active, u.is_super_admin, u.email_verified, u.last_login_at,
         u.created_at, u.deleted_at, u.platform_permissions,
         COALESCE(ec.entities_count, 0) AS entities_count
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS entities_count FROM user_entities ue WHERE ue.user_id = u.id
       ) ec ON true
       ${whereStr}
       ORDER BY ${sortCol} ${sortOrd}
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, page * limit]
    ),
    db.query(
      `SELECT COUNT(*)::int AS total FROM users u JOIN roles r ON r.id = u.role_id ${whereStr}`,
      params
    ),
  ]);

  return { users: listRes.rows, total: totalRes.rows[0].total, page, limit };
};

exports.getUserDetail = async (userId) => {
  const [userRes, entitiesRes, auditRes] = await Promise.all([
    db.query(
      `SELECT u.id, u.email, u.full_name, u.phone, u.role_id, r.name AS role_name,
              u.is_active, u.is_super_admin, u.email_verified, u.last_login_at,
              u.created_at, u.updated_at, u.deleted_at, u.platform_permissions,
              u.google_id IS NOT NULL AS is_oauth
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1 LIMIT 1`,
      [userId]
    ),
    db.query(
      `SELECT ue.entity_id, e.display_name AS entity_name, ue.role
       FROM user_entities ue JOIN entities e ON e.id = ue.entity_id
       WHERE ue.user_id = $1`,
      [userId]
    ),
    db.query(
      `SELECT a.id, a.action, a.notes, a.created_at, u.full_name AS super_admin_name
       FROM platform_audit_log a JOIN users u ON u.id = a.super_admin_user_id
       WHERE a.target_user_id = $1 ORDER BY a.created_at DESC`,
      [userId]
    ),
  ]);

  if (!userRes.rows.length) throw new Error('User not found');

  return { user: userRes.rows[0], entities: entitiesRes.rows, auditLog: auditRes.rows };
};

async function userAction(userId, superAdminUserId, action, notes, ip, mutate) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const result = await mutate(client);
    if (!result.rows[0]) throw new Error('User not found');

    await client.query(
      `INSERT INTO platform_audit_log (super_admin_user_id, target_user_id, action, notes, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [superAdminUserId, userId, action, notes || null, ip || null]
    );

    await client.query('COMMIT');
    const user = result.rows[0];
    delete user.password_hash;
    delete user.password_reset_token;
    return user;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

exports.setUserActive = (userId, superAdminUserId, active, notes, ip) => {
  if (String(userId) === String(superAdminUserId)) throw new Error('Cannot modify own account');
  return userAction(userId, superAdminUserId, active ? 'enable' : 'disable', notes, ip, (client) =>
    client.query(
      `UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [active, userId]
    )
  );
};

exports.softDeleteUser = (userId, superAdminUserId, notes, ip) => {
  if (String(userId) === String(superAdminUserId)) throw new Error('Cannot modify own account');
  return userAction(userId, superAdminUserId, 'delete', notes, ip, (client) =>
    client.query(
      `UPDATE users SET deleted_at = NOW(), deleted_by = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [superAdminUserId, userId]
    )
  );
};

exports.restoreUser = (userId, superAdminUserId, notes, ip) =>
  userAction(userId, superAdminUserId, 'restore', notes, ip, (client) =>
    client.query(
      `UPDATE users SET deleted_at = NULL, deleted_by = NULL, updated_at = NOW() WHERE id = $1 AND deleted_at IS NOT NULL RETURNING *`,
      [userId]
    )
  );

exports.generatePasswordResetLink = async (userId, superAdminUserId, notes, ip) => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  const user = await userAction(userId, superAdminUserId, 'reset_password_link', notes, ip, (client) =>
    client.query(
      `UPDATE users SET password_reset_token = $1, password_reset_expires_at = $2, updated_at = NOW()
       WHERE id = $3 AND deleted_at IS NULL RETURNING *`,
      [tokenHash, expiresAt, userId]
    )
  );

  const frontBase = process.env.FRONTEND_URL || 'http://localhost:4200';
  const resetUrl = `${frontBase}/reset-password?token=${rawToken}`;

  emailService.queue({
    template: 'reset-password',
    to: user.email,
    data: { fullName: user.full_name, resetUrl },
    userId: user.id,
  });

  return { user, resetToken: rawToken, expiresAt };
};

exports.impersonateUser = async (userId, superAdminUserId, notes, ip) => {
  if (String(userId) === String(superAdminUserId)) throw new Error('Cannot impersonate self');

  const userRes = await db.query(
    `SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL AND is_active = true LIMIT 1`,
    [userId]
  );
  if (!userRes.rows.length) throw new Error('User not found');
  const target = userRes.rows[0];

  if (target.is_super_admin) throw new Error('Cannot impersonate a super admin');

  const adminRes = await db.query(`SELECT full_name, email FROM users WHERE id = $1 LIMIT 1`, [superAdminUserId]);
  const admin = adminRes.rows[0];

  await db.query(
    `INSERT INTO platform_audit_log (super_admin_user_id, target_user_id, action, notes, ip_address)
     VALUES ($1, $2, 'impersonate', $3, $4)`,
    [superAdminUserId, userId, notes || null, ip || null]
  );

  const token = jwt.sign(
    {
      userId: target.id,
      roleId: target.role_id,
      isSuperAdmin: false,
      impersonatedBy: superAdminUserId,
      impersonatorName: admin?.full_name || admin?.email,
    },
    process.env.JWT_SECRET,
    { expiresIn: '2h' }
  );

  return {
    token,
    user: {
      id: target.id,
      email: target.email,
      full_name: target.full_name,
      role_id: target.role_id,
      picture: target.picture ?? null,
      is_super_admin: false,
    },
  };
};

exports.setUserSuperAdmin = (userId, superAdminUserId, isSuperAdmin, notes, ip) => {
  if (String(userId) === String(superAdminUserId)) throw new Error('Cannot modify own account');
  return userAction(userId, superAdminUserId, isSuperAdmin ? 'grant_super_admin' : 'revoke_super_admin', notes, ip, (client) =>
    client.query(
      `UPDATE users SET is_super_admin = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [isSuperAdmin, userId]
    )
  );
};

exports.setUserPermissions = (userId, superAdminUserId, permissions, notes, ip) => {
  if (String(userId) === String(superAdminUserId)) throw new Error('Cannot modify own account');
  const clean = Array.isArray(permissions) ? permissions.filter((p) => VALID_PLATFORM_PERMISSIONS.includes(p)) : [];
  return userAction(userId, superAdminUserId, 'set_permissions', notes, ip, (client) =>
    client.query(
      `UPDATE users SET platform_permissions = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
      [clean.length ? clean : null, userId]
    )
  );
};

exports.createAdminUser = async ({ email, fullName, isSuperAdmin, permissions, superAdminUserId, notes, ip }) => {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) throw new Error('Email is required');

  const existing = await db.query(`SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [cleanEmail]);
  if (existing.rows.length) throw new Error('Email already exists');

  const clean = Array.isArray(permissions) ? permissions.filter((p) => VALID_PLATFORM_PERMISSIONS.includes(p)) : [];

  // Unusable random password hash — forces the new admin through the reset-password
  // link (generated below) instead of leaving password_hash NULL, which would throw
  // inside bcrypt.compare on login instead of cleanly rejecting with "Invalid credentials".
  const randomPassword = crypto.randomBytes(24).toString('hex');
  const passwordHash = await bcrypt.hash(randomPassword, 10);

  const client = await db.connect();
  let newUser;
  try {
    await client.query('BEGIN');

    const result = await client.query(
      `INSERT INTO users (role_id, email, full_name, password_hash, is_active, is_super_admin, platform_permissions)
       VALUES (5, $1, $2, $3, true, $4, $5)
       RETURNING *`,
      [cleanEmail, fullName || null, passwordHash, !!isSuperAdmin, clean.length ? clean : null]
    );
    newUser = result.rows[0];

    await client.query(
      `INSERT INTO platform_audit_log (super_admin_user_id, target_user_id, action, notes, ip_address)
       VALUES ($1, $2, 'create_admin', $3, $4)`,
      [superAdminUserId, newUser.id, notes || null, ip || null]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') throw new Error('Email already exists');
    throw err;
  } finally {
    client.release();
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await db.query(
    `UPDATE users SET password_reset_token = $1, password_reset_expires_at = $2 WHERE id = $3`,
    [tokenHash, expiresAt, newUser.id]
  );

  delete newUser.password_hash;
  delete newUser.password_reset_token;

  const frontBase = process.env.FRONTEND_URL || 'http://localhost:4200';
  emailService.queue({
    template: 'invite-admin',
    to: newUser.email,
    data: { fullName: newUser.full_name, resetUrl: `${frontBase}/reset-password?token=${rawToken}` },
    userId: newUser.id,
  });

  return { user: newUser, resetToken: rawToken, expiresAt };
};

const { credentialFields, entityResponse } = require('./entity-response');
const entityIdentity = require('./entity-identity');
const { missingProfileFields, lifecycleError } = require('./organization-lifecycle');
const db =
  require('../../db/db');

const supabase =
  require('../../lib/supabase');

const { isEntityMember } =
  require('../../middleware/entity-permission.middleware');

const emailService = require('../email/email.service');

// Fire-and-forget alert to every platform admin who can act on organizations
// (super admins + anyone granted the 'organizations' permission — same
// eligibility require-permission.js uses), when a previously-approved entity
// gets flagged for review. Never awaited by callers — a slow/down email
// provider must not stall the document upload / entity save request that
// triggered it.
function notifyAdminsEntityFlagged(entityId, entityName, reason) {
  const frontBase = process.env.FRONTEND_URL || 'http://localhost:4200';
  db.query(
    `SELECT email FROM users
     WHERE is_active = true AND (is_super_admin = true OR 'organizations' = ANY(platform_permissions))`
  ).then(({ rows: admins }) => {
    for (const admin of admins) {
      emailService.queue({
        template: 'entity-flagged-for-review',
        to: admin.email,
        data: { entityName, reason, entityUrl: `${frontBase}/platform/organizations/${entityId}` },
        entityId,
      });
    }
  }).catch((err) => console.error('[notifyAdminsEntityFlagged]', err.message));
}

// entities.* / RETURNING * pull in raw document bytea blobs stored on the
// row (multi-MB PDFs) — fine for the upload/download endpoints that need
// them, but every other entity read only ever displays metadata (name,
// counts, etc). Sending the blobs as JSON byte arrays on those reads was
// bloating responses to 10+ MB and made pages feel like they'd hung.
const BLOB_COLUMNS = [
  'registration_document_data',
  'association_certificate_data',
  'tax_document_data',
  'logo_data',
];

function stripBlobs(row) {
  if (!row) return row;
  for (const col of BLOB_COLUMNS) delete row[col];
  return entityResponse(row);
}

// Registration wizard step (1-6) a draft was saved on; anything else is ignored.
function wizardStep(value) {
  const step = Number(value);
  return Number.isInteger(step) && step >= 1 && step <= 6 ? step : null;
}

exports.createEntity =
  async ({
    userId,
    data
  }) => {

    const client =
      await db.connect();

    try {

      await client.query('BEGIN');
      await entityIdentity.assertAvailable(client, {userId, entityType:data.entity_type, registrationNumber:data.registration_number});

      const entityResult =
        await client.query(

          `
            INSERT INTO entities (

              entity_type,
              legal_name,
              display_name,
              registration_number,

              email,
              phone,
              website,

              description,
              logo_url,

              onboarding_completed,
              onboarding_step,

              status,

              created_by_user_id,

              is_profile_complete,

              primary_category,
              secondary_categories,

              campaign_types,

              monthly_goal,
              yearly_goal,

              cardcom_terminal_number,
              cardcom_api_username,
              cardcom_api_password_encrypted,

              cardcom_connection_status,
              cardcom_last_verified_at,
              cardcom_last_error,

              contact_full_name,
              contact_phone,
              contact_email,

              association_certificate_url,
              association_certificate_name,

              tax_document_url,
              tax_document_name

            )

            VALUES (

              $1,$2,$3,$4,
              $5,$6,$7,
              $8,$9,
              $10,$11,
              $12,
              $13,
              $14,
              $15,$16,
              $17::text[],

              $18,$19,

              $20,$21,$22,

              $23,$24,$25,

              $26,$27,$28,

              $29,$30,

              $31,$32

            )

            RETURNING *
          `,

          [

            // =========================
            // BASIC
            // =========================

            data.entity_type,

            data.legal_name,

            data.display_name,

            data.registration_number,

            data.email,

            data.phone,

            data.website,

            data.description,

            data.logo_url,

            true,

            wizardStep(data.onboarding_step) ?? 6,

            'draft',

            userId,

            missingProfileFields(data).length === 0,

            data.primary_category,

            data.secondary_categories || [],

            data.campaign_types || [],

            // =========================
            // GOALS
            // =========================

            data.monthly_goal,

            data.yearly_goal,

            // =========================
            // CARDCOM
            // =========================

            data.cardcom_terminal_number,

            data.cardcom_api_username,

            data.cardcom_api_password_encrypted,

            data.cardcom_connection_status || 'not_tested',

            null,

            null,

            // =========================
            // CONTACT
            // =========================

            data.contact_full_name,

            data.contact_phone,

            data.contact_email,

            // =========================
            // DOCUMENTS
            // =========================

            data.association_certificate_url,

            data.association_certificate_name,

            data.tax_document_url,

            data.tax_document_name

          ]

        );

      const entity =
        entityResult.rows[0];

      await client.query(

        `
        INSERT INTO user_entities (

          user_id,
          entity_id,
          role

        )

        VALUES ($1, $2, $3)
        `,

        [

          userId,

          entity.id,

          'owner'

        ]

      );

      await client.query('COMMIT');

      return stripBlobs(entity);

    } catch (err) {

      await client.query('ROLLBACK');

      throw err;

    } finally {

      client.release();

    }

};

exports.getMyEntities =
  async (userId) => {

    const result =
      await db.query(

        `
        SELECT

          e.id, e.entity_type, e.display_name, e.legal_name, e.registration_number, e.description,
          e.logo_url, e.website, e.city, e.address, e.contact_full_name, e.contact_email, e.contact_phone,
          e.cardcom_terminal_number, e.cardcom_api_username, e.cardcom_api_password_encrypted,
          e.cardcom_clearing_company, e.cardcom_invoice_name, e.cardcom_invoice_email, e.cardcom_is_production,
          e.cardcom_connection_status, e.cardcom_last_verified_at, e.cardcom_last_error,
          e.association_certificate_url, e.bank_document_url, e.identity_document_url, e.tax_document_url,
          e.requires_completion, e.missing_fields, e.onboarding_completed_at, e.created_by_user_id,
          e.created_at, e.updated_at, e.created_by, e.status, e.is_profile_complete, e.type, e.email, e.phone,
          e.onboarding_completed, e.onboarding_step, e.association_certificate_name, e.tax_document_name,
          e.primary_category, e.secondary_categories, e.registration_document_name, e.registration_document_mime,
          e.association_certificate_mime, e.tax_document_mime, e.logo_mime, e.campaign_types, e.monthly_goal,
          e.yearly_goal, e.billing_method, e.billing_masav_file_name, e.cardcom_terminal, e.cardcom_api_name,
          e.cardcom_api_password, e.ga_measurement_id, e.deleted_at, e.deleted_by, e.is_hidden,
          e.flagged_for_review, e.flagged_for_review_reason, e.flagged_for_review_at, e.ai_features_enabled,
          ue.role,

          CASE

            WHEN e.billing_method = 'masav'
            THEN 'masav'

            WHEN eb.id IS NOT NULL
            THEN 'credit-card'

            ELSE NULL

          END AS billing_method,

          eb.provider AS billing_provider,

          eb.last4 AS billing_last4,

          eb.exp_month,
          eb.exp_year,

          (SELECT COUNT(*)::int FROM campaigns c
            WHERE c.entity_id = e.id AND c.deleted_at IS NULL) AS "campaignsCount",

          (SELECT COUNT(*)::int FROM user_entities ue2
            WHERE ue2.entity_id = e.id) AS "usersCount"

        FROM entities e

        INNER JOIN user_entities ue
          ON ue.entity_id = e.id

        LEFT JOIN entity_billing eb
          ON eb.entity_id = e.id
          AND eb.status = 'active'

        WHERE ue.user_id = $1
          AND e.deleted_at IS NULL
          -- Partner entities are managed entirely via /partners (their own
          -- dedicated Builder/back-office) — they are never a "run the whole
          -- app as this organization" dashboard context the way a real
          -- fundraising organization is (no campaigns of their own under
          -- this model, per PARTNER_DOMAIN_MODEL_ADR.md §11). Without this,
          -- a Partner an editor created/was invited to shows up in the
          -- entity-manager topbar switcher mislabeled "מנהל עמותה" (that
          -- role label is hardcoded per-role, not per-entity — see
          -- current-context.service.ts ROLE_META). §7's "one Entity can be
          -- both Organization and Partner" is a documented future case, not
          -- relied on anywhere yet (no entity_roles row is ever created for
          -- 'organization' in practice) — revisit this filter if that changes.
          AND NOT EXISTS (
            SELECT 1 FROM entity_roles er WHERE er.entity_id = e.id AND er.role = 'partner'
          )

        ORDER BY e.created_at DESC
        `,

        [userId]

      );

    return result.rows.map(stripBlobs);

  };

// multer/busboy decode multipart filenames as latin1 even when the browser
// sent UTF-8 bytes (e.g. Hebrew filenames) — re-decode to recover the
// original text instead of storing mojibake.
function fixFilenameEncoding(name) {
  return Buffer.from(name, 'latin1').toString('utf8');
}

// Same reapproval flag as computeReapprovalFlag in updateEntity, but for the
// document upload/remove endpoints, which write directly and don't go
// through updateEntity at all.
async function flagForReviewIfActive(entityId, reasonLabel) {
  const { rows } = await db.query(
    `SELECT status, display_name, flagged_for_review FROM entities WHERE id = $1`,
    [entityId]
  );
  const before = rows[0];
  if (!before || before.status !== 'active') return;

  await db.query(
    `UPDATE entities
     SET flagged_for_review = true,
         flagged_for_review_reason = $2,
         flagged_for_review_at = NOW()
     WHERE id = $1`,
    [entityId, reasonLabel]
  );

  if (!before.flagged_for_review) {
    notifyAdminsEntityFlagged(entityId, before.display_name, reasonLabel);
  }
}

exports.uploadAssociationDocument =
  async ({
    entityId,
    file
  }) => {

    await flagForReviewIfActive(entityId, 'תעודת ההתאגדות הוחלפה');

    const result =
      await db.query(

        `
        UPDATE entities
        SET

          association_certificate_name = $1,

          association_certificate_mime = $2,

          association_certificate_data = $3

        WHERE id = $4

        RETURNING id
        `,

        [

          fixFilenameEncoding(file.originalname),

          file.mimetype,

          file.buffer,

          entityId

        ]

      );

    return result.rows[0];

  };

exports.uploadTaxDocument =
  async ({
    entityId,
    file
  }) => {

    await flagForReviewIfActive(entityId, 'אישור סעיף 46 הוחלף');

    const result =
      await db.query(

        `
        UPDATE entities
        SET

          tax_document_name = $1,

          tax_document_mime = $2,

          tax_document_data = $3

        WHERE id = $4

        RETURNING id
        `,

        [

          fixFilenameEncoding(file.originalname),

          file.mimetype,

          file.buffer,

          entityId

        ]

      );

    return result.rows[0];

  };

exports.getAssociationDocument =
  async (entityId) => {

    const result =
      await db.query(

        `
        SELECT

          association_certificate_name,

          association_certificate_mime,

          association_certificate_data

        FROM entities

        WHERE id = $1
        `,

        [entityId]

      );

    return result.rows[0];

  };

exports.getTaxDocument =
  async (entityId) => {

    const result =
      await db.query(

        `
        SELECT

          tax_document_name,

          tax_document_mime,

          tax_document_data

        FROM entities

        WHERE id = $1
        `,

        [entityId]

      );

    return result.rows[0];

  };

// Metadata only (name/mime, no bytea data) — for callers that only need to
// know whether a document was uploaded, not download it. getAssociationDocument/
// getTaxDocument above stay as-is since entities.controller.js's download
// routes need the real bytes.
exports.getAssociationDocumentMeta = async (entityId) => {
  const { rows } = await db.query(
    `SELECT association_certificate_name, association_certificate_mime,
            (association_certificate_data IS NOT NULL) AS has_data
     FROM entities WHERE id = $1`,
    [entityId]
  );
  return rows[0];
};

exports.getTaxDocumentMeta = async (entityId) => {
  const { rows } = await db.query(
    `SELECT tax_document_name, tax_document_mime,
            (tax_document_data IS NOT NULL) AS has_data
     FROM entities WHERE id = $1`,
    [entityId]
  );
  return rows[0];
};

/*exports.uploadLogo =
  async ({
    entityId,
    file
  }) => {

    const logoUrl =
      `/api/entities/${entityId}/logo`;

    const result =
      await db.query(

        `
        UPDATE entities
        SET

          logo_url = $1,

          logo_mime = $2,

          logo_data = $3

        WHERE id = $4

        RETURNING
        id,
        logo_url
        `,

        [

          logoUrl,

          file.mimetype,

          file.buffer,

          entityId

        ]

      );

    return result.rows[0];

};*/

exports.uploadLogo =
  async ({
    entityId,
    file
  }) => {

    const extension =
      file.originalname
        .split('.')
        .pop();

    const filePath =
      `entities/${entityId}/logo-${Date.now()}.${extension}`;

    const {
      error
    } = await supabase
      .storage
      .from('media')
      .upload(

        filePath,

        file.buffer,

        {

          contentType:
            file.mimetype,

          upsert: true

        }

      );

    if (error) {
      throw error;
    }

    const {
      data
    } = supabase
      .storage
      .from('media')
      .getPublicUrl(
        filePath
      );

    const result =
      await db.query(

        `
        UPDATE entities

        SET
          logo_url = $1

        WHERE id = $2

        RETURNING
          id,
          logo_url
        `,

        [

          data.publicUrl,

          entityId

        ]

      );

    return result.rows[0];

};

/*exports.getLogo =
  async (entityId) => {

    const result =
      await db.query(

        `
        SELECT

          logo_mime,
          logo_data

        FROM entities

        WHERE id = $1
        `,

        [

          entityId

        ]

      );

    return result.rows[0];

};*/

// Sensitive fields that, if changed on an already-approved (active) entity,
// invalidate the admin's original review without them ever seeing it happen —
// flag the entity so it resurfaces for another look. Approving/reactivating
// (setStatus in platform.service.js) clears the flag again.
const REAPPROVAL_SENSITIVE_FIELDS = {
  registration_number: 'מספר הרישום השתנה',
  cardcom_terminal_number: 'פרטי הסליקה (קארדקום) השתנו',
  cardcom_api_username: 'פרטי הסליקה (קארדקום) השתנו',
  cardcom_api_password_encrypted: 'פרטי הסליקה (קארדקום) השתנו',
  billing_method: 'שיטת החיוב השתנתה',
};

async function computeReapprovalFlag(entityId, data) {
  const { rows } = await db.query(
    `SELECT status, display_name, flagged_for_review, registration_number, cardcom_terminal_number,
            cardcom_api_username, cardcom_api_password_encrypted, billing_method
     FROM entities WHERE id = $1`,
    [entityId]
  );
  const before = rows[0];
  if (!before || before.status !== 'active') return { flag: false, reason: null, shouldNotify: false, entityName: null };

  const reasons = new Set();
  for (const [field, label] of Object.entries(REAPPROVAL_SENSITIVE_FIELDS)) {
    if (credentialFields.includes(field) && !data[field]) continue;
    if ((before[field] ?? null) !== (data[field] ?? null)) reasons.add(label);
  }
  const flag = reasons.size > 0;
  return {
    flag,
    reason: flag ? [...reasons].join('; ') : null,
    // Only alert admins on the false→true transition — an entity that's
    // already flagged and gets a second sensitive edit before anyone
    // reviewed the first one shouldn't re-spam the same admins.
    shouldNotify: flag && !before.flagged_for_review,
    entityName: before.display_name,
  };
}

exports.updateEntity =
  async ({
    entityId,
    userId,
    data
  }) => {

    // =====================================================
    // OWNERSHIP CHECK
    // =====================================================

    if (!(await isEntityMember(userId, entityId))) {
      throw new Error('Unauthorized');
    }

    const identityRow = (await db.query('SELECT entity_type, registration_number FROM entities WHERE id=$1', [entityId])).rows[0];
    await entityIdentity.assertAvailable(db, {userId, entityType:data.entity_type || identityRow.entity_type, registrationNumber:data.registration_number === undefined ? identityRow.registration_number : data.registration_number, excludeEntityId:entityId});

    const reapproval = await computeReapprovalFlag(entityId, data);

    /*
    |--------------------------------------------------------------------------
    | SWITCH TO MASAV
    | DISABLE ACTIVE CREDIT CARDS
    |--------------------------------------------------------------------------
    */

    if (
      data.billing_method === 'masav'
    ) {

      await db.query(

        `
        UPDATE entity_billing

        SET status = 'inactive'

        WHERE entity_id = $1
        `,

        [entityId]

      );

    }

    // =====================================================
    // UPDATE
    // =====================================================

    const result =
      await db.query(

        `
        UPDATE entities

        SET

          display_name = $1,
          legal_name = $2,
          registration_number = $3,

          email = $4,
          phone = $5,

          website = $6,
          description = $7,

          city = $8,
          address = $9,

          primary_category = $10,
          secondary_categories = $11::text[],
          campaign_types = $12::text[],

          monthly_goal = $13,
          yearly_goal = $14,

          cardcom_terminal_number = COALESCE($15, cardcom_terminal_number),
          cardcom_api_username = COALESCE($16, cardcom_api_username),
          cardcom_api_password_encrypted = COALESCE($17, cardcom_api_password_encrypted),

          cardcom_clearing_company = $18,
          cardcom_invoice_name = $19,
          cardcom_invoice_email = $20,
          cardcom_is_production = COALESCE($21, cardcom_is_production),

          cardcom_connection_status = $22,
          cardcom_last_verified_at = $23,
          cardcom_last_error = $24,

          contact_full_name = $25,
          contact_phone = $26,
          contact_email = $27,

          billing_method = $28,
          billing_masav_file_name = $29,

          ga_measurement_id = $30,

          entity_type = COALESCE($32, entity_type),
          -- Recompute the existing onboarding flag from values actually saved,
          -- never from a client-supplied boolean. Saving never submits a draft.
          is_profile_complete = $33,

          -- see computeReapprovalFlag above — only ever flips true here, never
          -- resets to false (that only happens via admin approve/reactivate)
          flagged_for_review = CASE WHEN $34 THEN true ELSE flagged_for_review END,
          flagged_for_review_reason = CASE WHEN $34 THEN $35 ELSE flagged_for_review_reason END,
          flagged_for_review_at = CASE WHEN $34 THEN NOW() ELSE flagged_for_review_at END,

          -- The registration wizard's resume step; only a draft remembers it.
          onboarding_step = CASE WHEN status = 'draft' AND $36::int IS NOT NULL THEN $36::int ELSE onboarding_step END,

          updated_at = NOW()

        WHERE id = $31

        RETURNING
          id, entity_type, display_name, legal_name, registration_number, description,
          logo_url, website, city, address, contact_full_name, contact_email, contact_phone,
          cardcom_terminal_number, cardcom_api_username, cardcom_api_password_encrypted,
          cardcom_clearing_company, cardcom_invoice_name, cardcom_invoice_email, cardcom_is_production,
          cardcom_connection_status, cardcom_last_verified_at, cardcom_last_error,
          association_certificate_url, bank_document_url, identity_document_url, tax_document_url,
          requires_completion, missing_fields, onboarding_completed_at, created_by_user_id,
          created_at, updated_at, created_by, status, is_profile_complete, type, email, phone,
          onboarding_completed, onboarding_step, association_certificate_name, tax_document_name,
          primary_category, secondary_categories, registration_document_name, registration_document_mime,
          association_certificate_mime, tax_document_mime, logo_mime, campaign_types, monthly_goal,
          yearly_goal, billing_method, billing_masav_file_name, cardcom_terminal, cardcom_api_name,
          cardcom_api_password, ga_measurement_id, deleted_at, deleted_by, is_hidden,
          flagged_for_review, flagged_for_review_reason, flagged_for_review_at
        `,

        [

          data.display_name,
          data.legal_name,
          data.registration_number,

          data.email,
          data.phone,

          data.website,
          data.description,

          data.city,
          data.address,

          data.primary_category,
          data.secondary_categories || [],
          data.campaign_types || [],

          data.monthly_goal,
          data.yearly_goal,

          data.cardcom_terminal_number || null,
          data.cardcom_api_username || null,
          data.cardcom_api_password_encrypted || null,

          data.cardcom_clearing_company,
          data.cardcom_invoice_name,
          data.cardcom_invoice_email,
          typeof data.cardcom_is_production === 'boolean' ? data.cardcom_is_production : null,

          data.cardcom_connection_status,
          data.cardcom_last_verified_at,
          data.cardcom_last_error,

          data.contact_full_name,
          data.contact_phone,
          data.contact_email,

          data.billing_method,

          data.billing_masav_file_name,

          data.ga_measurement_id || null,

          entityId,

          data.entity_type || null,
          missingProfileFields(data).length === 0,

          reapproval.flag,
          reapproval.reason,

          wizardStep(data.onboarding_step)

        ]

      );

    if (reapproval.shouldNotify) {
      notifyAdminsEntityFlagged(entityId, reapproval.entityName, reapproval.reason);
    }

    return stripBlobs(result.rows[0]);

  };

exports.getEntityById =
  async (entityId) => {

    const result =
      await db.query(

        `
        SELECT

          e.id, e.entity_type, e.display_name, e.legal_name, e.registration_number, e.description,
          e.logo_url, e.website, e.city, e.address, e.contact_full_name, e.contact_email, e.contact_phone,
          e.cardcom_terminal_number, e.cardcom_api_username, e.cardcom_api_password_encrypted,
          e.cardcom_clearing_company, e.cardcom_invoice_name, e.cardcom_invoice_email, e.cardcom_is_production,
          e.cardcom_connection_status, e.cardcom_last_verified_at, e.cardcom_last_error,
          e.association_certificate_url, e.bank_document_url, e.identity_document_url, e.tax_document_url,
          e.requires_completion, e.missing_fields, e.onboarding_completed_at, e.created_by_user_id,
          e.created_at, e.updated_at, e.created_by, e.status, e.is_profile_complete, e.type, e.email, e.phone,
          e.onboarding_completed, e.onboarding_step, e.association_certificate_name, e.tax_document_name,
          e.primary_category, e.secondary_categories, e.registration_document_name, e.registration_document_mime,
          e.association_certificate_mime, e.tax_document_mime, e.logo_mime, e.campaign_types, e.monthly_goal,
          e.yearly_goal, e.billing_method, e.billing_masav_file_name, e.cardcom_terminal, e.cardcom_api_name,
          e.cardcom_api_password, e.ga_measurement_id, e.deleted_at, e.deleted_by, e.is_hidden,
          e.flagged_for_review, e.flagged_for_review_reason, e.flagged_for_review_at, e.ai_features_enabled,

          CASE

            WHEN e.billing_method = 'masav'
            THEN 'masav'

            WHEN eb.id IS NOT NULL
            THEN 'credit-card'

            ELSE NULL

          END AS billing_method,

          eb.provider AS billing_provider,

          eb.last4 AS billing_last4,

          -- A card counts as saved only with a reusable token (never exposed).
          (eb.token IS NOT NULL) AS billing_card_ready,

          eb.card_holder_name,

          eb.exp_month,

          eb.exp_year

        FROM entities e

        LEFT JOIN entity_billing eb
          ON eb.entity_id = e.id
          AND eb.status = 'active'

        WHERE e.id = $1

        ORDER BY eb.created_at DESC

        LIMIT 1
        `,

        [entityId]

      );

    const entity = stripBlobs(result.rows[0]) || null;
    if (entity) {
      const methods = await require('../payment/payment-methods').safeStatus(db, entityId);
      entity.payment_method_status = methods.map(({method, status, verified}) => ({
        method, status: status === 'available' && verified === false ? 'enabled' : status,
      }));
    }
    return entity;

  };

  exports.removeTaxDocument =
  async (entityId) => {

    await flagForReviewIfActive(entityId, 'אישור סעיף 46 הוסר');

    const result =
      await db.query(

        `
        UPDATE entities

        SET

          tax_document_name = NULL,

          tax_document_mime = NULL,

          tax_document_data = NULL

        WHERE id = $1

        RETURNING id
        `,

        [

          entityId

        ]

      );

    return result.rows[0];

  };

exports.removeAssociationDocument =
  async (entityId) => {

    await flagForReviewIfActive(entityId, 'תעודת ההתאגדות הוסרה');

    const result =
      await db.query(

        `
        UPDATE entities

        SET

          association_certificate_name = NULL,

          association_certificate_mime = NULL,

          association_certificate_data = NULL

        WHERE id = $1

        RETURNING id
        `,

        [ entityId ]

      );

    return result.rows[0];

  };

async function checkOwnership(userId, entityId) {
  if (!(await isEntityMember(userId, entityId))) throw new Error('Unauthorized');
}

// platform_audit_log is a general-purpose Super Admin audit trail shared by
// many unrelated actions (billing account provisioning, MASAV bank-detail
// edits, etc, each writing their own internal notes) -- only these five
// action values are actual approval-lifecycle decisions
// (platform.service.js#approve/reject/requestChanges/suspend/reactivate).
// Without this filter, the single most-recent audit row for the entity --
// whatever it happened to be -- got surfaced verbatim as the association-
// facing approval comment, once literally leaking an internal note like
// "fee_rate=0.03 vat_rate=0.18 preferred_collection_method=card" onto the
// entity's own Settings page.
const APPROVAL_DECISION_ACTIONS = ['approve', 'reject', 'request_changes', 'suspend', 'reactivate'];

exports.getApprovalStatus = async (entityId, userId) => {
  await checkOwnership(userId, entityId);


  const [entityRes, auditRes] = await Promise.all([
    db.query(`SELECT status, updated_at FROM entities WHERE id = $1`, [entityId]),
    db.query(
      `SELECT a.action, a.notes, a.reason_tags, a.created_at, u.full_name AS actor_name
       FROM platform_audit_log a
       JOIN users u ON u.id = a.super_admin_user_id
       WHERE a.entity_id = $1 AND a.action = ANY($2)
       ORDER BY a.created_at DESC
       LIMIT 1`,
      [entityId, APPROVAL_DECISION_ACTIONS]
    ),
  ]);

  const entity = entityRes.rows[0];
  const audit = auditRes.rows[0];

  return {
    status: entity.status,
    updatedAt: audit?.created_at ?? entity.updated_at,
    comment: audit?.notes ?? null,
    reasonTags: audit?.reason_tags ?? [],
    actionBy: audit?.actor_name ?? null,
  };
};

// Unread platform-admin decisions for this entity — powers the entity-
// manager-facing notification bell. Every admin action already writes a
// platform_audit_log row; "unread" just means acknowledged_at IS NULL.
exports.getNotifications = async (entityId, userId) => {
  await checkOwnership(userId, entityId);

  // Same leak this file already fixed once for getApprovalStatus above (see
  // APPROVAL_DECISION_ACTIONS' comment) -- without this filter, every
  // unrelated Super Admin action on this entity (billing account
  // provisioning, MASAV edits, etc.) surfaced verbatim in the bell too, e.g.
  // "fee_rate=0.03 vat_rate=0.18 preferred_collection_method=card".
  const result = await db.query(
    `SELECT a.id, a.action, a.notes, a.reason_tags, a.created_at, u.full_name AS actor_name
     FROM platform_audit_log a
     JOIN users u ON u.id = a.super_admin_user_id
     WHERE a.entity_id = $1 AND a.acknowledged_at IS NULL AND a.action = ANY($2)
     ORDER BY a.created_at DESC`,
    [entityId, APPROVAL_DECISION_ACTIONS]
  );

  return result.rows.map(r => ({
    id: r.id,
    action: r.action,
    notes: r.notes,
    reasonTags: r.reason_tags,
    createdAt: r.created_at,
    actorName: r.actor_name,
  }));
};

exports.acknowledgeNotifications = async (entityId, userId) => {
  await checkOwnership(userId, entityId);

  await db.query(
    `UPDATE platform_audit_log SET acknowledged_at = NOW()
     WHERE entity_id = $1 AND acknowledged_at IS NULL`,
    [entityId]
  );
};

exports.requestReview = async (entityId, userId) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const membership = await client.query('SELECT 1 FROM user_entities WHERE user_id = $1 AND entity_id = $2', [userId, entityId]);
    if (!membership.rows.length) throw lifecycleError('Unauthorized', 403, 'UNAUTHORIZED');
    const result = await client.query('SELECT * FROM entities WHERE id = $1 FOR UPDATE', [entityId]);
    const entity = result.rows[0];
    if (!entity || entity.deleted_at) throw lifecycleError('Entity not found', 404, 'ENTITY_NOT_FOUND');
    // Serialize repeated/concurrent clicks without creating another submission.
    if (entity.status === 'pending_review') {
      await client.query('COMMIT');
      return stripBlobs(entity);
    }
    if (!['draft', 'changes_requested'].includes(entity.status)) throw lifecycleError('Invalid transition', 409, 'INVALID_TRANSITION');
    const missing = missingProfileFields(entity);
    if (missing.length) throw lifecycleError('יש להשלים את פרטי החובה לפני הגשה לבדיקה', 400, 'PROFILE_INCOMPLETE', missing);
    const updated = await client.query(
      "UPDATE entities SET status = 'pending_review', is_profile_complete = true, updated_at = NOW() WHERE id = $1 RETURNING *", [entityId]);
    await client.query('COMMIT');
    return stripBlobs(updated.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
};

// Entity manager's own "delete entity" — soft delete. All the entity's
// campaigns get soft-deleted too (same deleted_at pattern campaigns already
// use), so they immediately drop out of every public/discover query. The
// entity itself also flips to status='deleted', which independently drops
// it out of the public campaign/donation queries that filter on
// e.status = 'active'. Permanent removal is a platform-admin-only action
// (see platform.service.js hardDeleteEntity).
// Discards an unsubmitted registration draft. Narrower than softDeleteEntity
// on purpose: only the creator, only while still 'draft', never a partner
// entity and never once any campaign (even a deleted one) exists. Touches the
// entities row only; documents, members and billing rows are left as they are.
function draftError(message, status, code) {
  return Object.assign(new Error(message), { status, code });
}

exports.deleteRegistrationDraft = async (entityId, userId) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT e.id, e.status, e.created_by_user_id,
              EXISTS (SELECT 1 FROM campaigns c WHERE c.entity_id = e.id) AS has_campaigns,
              EXISTS (SELECT 1 FROM entity_roles er WHERE er.entity_id = e.id AND er.role = 'partner') AS is_partner
       FROM entities e
       WHERE e.id = $1 AND e.deleted_at IS NULL
       FOR UPDATE OF e`,
      [entityId]
    );
    const entity = rows[0];
    if (!entity || entity.is_partner) throw draftError('Draft not found', 404, 'DRAFT_NOT_FOUND');
    if (String(entity.created_by_user_id) !== String(userId)) throw draftError('Unauthorized', 403, 'NOT_DRAFT_CREATOR');
    if (entity.status !== 'draft') throw draftError('Only drafts can be deleted', 409, 'NOT_A_DRAFT');
    if (entity.has_campaigns) throw draftError('Draft has campaigns', 409, 'DRAFT_HAS_CAMPAIGNS');

    const result = await client.query(
      `UPDATE entities SET deleted_at = NOW(), deleted_by = $1, status = 'deleted', updated_at = NOW()
       WHERE id = $2 AND status = 'draft' AND deleted_at IS NULL
       RETURNING id`,
      [userId, entityId]
    );
    await client.query('COMMIT');
    return result.rows[0];
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
};

exports.softDeleteEntity = async (entityId, userId) => {
  await checkOwnership(userId, entityId);

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const result = await client.query(
      `UPDATE entities SET deleted_at = NOW(), deleted_by = $1, status = 'deleted', updated_at = NOW()
       WHERE id = $2 AND deleted_at IS NULL
       RETURNING id, display_name`,
      [userId, entityId]
    );
    if (!result.rows[0]) throw new Error('Entity not found or already deleted');

    await client.query(
      `UPDATE campaigns SET deleted_at = NOW(), deleted_by = $1, updated_at = NOW()
       WHERE entity_id = $2 AND deleted_at IS NULL`,
      [userId, entityId]
    );

    await client.query('COMMIT');
    return result.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

// Entity manager's own reversible "hide entity" toggle. Hiding cascades to
// hide every campaign under it too (mirrors campaigns' own setVisibility)
// so nothing under a hidden entity stays publicly reachable. Only campaigns
// that were visible at that moment are marked hidden_by_entity_cascade, so
// unhiding the entity can restore exactly those — a campaign already hidden
// independently before the entity was hidden stays hidden, since restoring
// it on entity-unhide would surprise-publish it.
exports.setEntityVisibility = async (entityId, userId, isHidden) => {
  await checkOwnership(userId, entityId);

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const result = await client.query(
      `UPDATE entities SET is_hidden = $1, updated_at = NOW() WHERE id = $2 RETURNING id, display_name, is_hidden`,
      [isHidden, entityId]
    );
    if (!result.rows[0]) throw new Error('Entity not found');

    if (isHidden) {
      await client.query(
        `UPDATE campaigns SET is_hidden = true, hidden_by_entity_cascade = true, updated_at = NOW()
         WHERE entity_id = $1 AND deleted_at IS NULL AND is_hidden = false`,
        [entityId]
      );
    } else {
      await client.query(
        `UPDATE campaigns SET is_hidden = false, hidden_by_entity_cascade = false, updated_at = NOW()
         WHERE entity_id = $1 AND deleted_at IS NULL AND hidden_by_entity_cascade = true`,
        [entityId]
      );
    }

    await client.query('COMMIT');
    return result.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};
// ─────────────────────────────────────────────────────────────────────────
// Entity Roles — see docs/PARTNER_DOMAIN_MODEL_ADR.md §1/§7. A join table,
// not a column on `entities`: an entity can hold multiple roles at once
// (e.g. Organization AND Partner), and adding a new role later (sponsor,
// vendor, ...) is a data change, not a migration. 'organization' is a valid
// CHECK value but no row is ever inserted for it — nothing gates "can this
// entity run a campaign" on this table, that's unrelated to Partner roles.
// ─────────────────────────────────────────────────────────────────────────

exports.hasRole = async (entityId, role) => {
  const { rows } = await db.query(
    `SELECT 1 FROM entity_roles WHERE entity_id = $1 AND role = $2 LIMIT 1`,
    [entityId, role]
  );
  return rows.length > 0;
};

exports.getRoles = async (entityId) => {
  const { rows } = await db.query(
    `SELECT role FROM entity_roles WHERE entity_id = $1 ORDER BY role`,
    [entityId]
  );
  return rows.map(r => r.role);
};

exports.addRole = async (entityId, role) => {
  await db.query(
    `INSERT INTO entity_roles (entity_id, role) VALUES ($1, $2)
     ON CONFLICT (entity_id, role) DO NOTHING`,
    [entityId, role]
  );
  return exports.getRoles(entityId);
};

// Deliberately NOT blocked by existing campaign_partners rows — revoking a
// role stops NEW links (campaign-partners.service.js#create checks hasRole
// at creation time) but does not retroactively invalidate links already
// made while the role was held. See docs/PARTNER_DOMAIN_MODEL_ADR.md,
// "יישום Phase 2" — explicit decision, not an oversight.
exports.removeRole = async (entityId, role) => {
  await db.query(`DELETE FROM entity_roles WHERE entity_id = $1 AND role = $2`, [entityId, role]);
  return exports.getRoles(entityId);
};

// ─────────────────────────────────────────────────────────────────────────
// Partner Draft — Phase 3 (Page Builder Owner Context). Same JSONB shape as
// campaigns.blocks/campaigns.layout, kept as its own small pair of
// functions (not threaded into the giant createEntity/updateEntity SQL
// above) since this is a genuinely separate concern from entity-profile
// settings (documents, Cardcom, onboarding, ...).
// ─────────────────────────────────────────────────────────────────────────

exports.getDraft = async (entityId) => {
  const { rows } = await db.query(`SELECT blocks, layout FROM entities WHERE id = $1`, [entityId]);
  if (!rows.length) {
    const err = new Error('Entity not found');
    err.status = 404;
    throw err;
  }
  return { blocks: rows[0].blocks ?? [], layout: rows[0].layout ?? {} };
};

exports.updateDraft = async (entityId, { blocks, layout }) => {
  const { rows } = await db.query(
    `UPDATE entities SET blocks = $2, layout = $3, updated_at = NOW() WHERE id = $1 RETURNING blocks, layout`,
    [entityId, JSON.stringify(blocks ?? []), JSON.stringify(layout ?? {})]
  );
  if (!rows.length) {
    const err = new Error('Entity not found');
    err.status = 404;
    throw err;
  }
  return rows[0];
};

// ─────────────────────────────────────────────────────────────────────────
// Partner Search — Phase 4 (Partner Management, Epic 2: Discovery). Mirrors
// the ILIKE-search idiom already used in campaigns.service.js#discoverCampaigns
// and platform.service.js#getOrganizations. Deliberately platform-wide (any
// authenticated campaign manager can search ANY partner, not scoped to
// their own entities) — that's the whole point of Discovery preventing
// duplicate creation. Returns only safe/public-ish fields, not the full
// entity row (no Cardcom/documents/etc — same reasoning as stripBlobs()).
// ─────────────────────────────────────────────────────────────────────────
exports.searchPartners = async (query) => {
  const q = (query || '').trim();
  const params = [];
  let where = `er.role = 'partner' AND e.deleted_at IS NULL AND e.is_hidden = false`;
  if (q) {
    params.push(`%${q}%`);
    where += ` AND e.display_name ILIKE $${params.length}`;
  }
  const { rows } = await db.query(
    `SELECT e.id, e.display_name, e.logo_url, e.website
     FROM entities e
     JOIN entity_roles er ON er.entity_id = e.id
     WHERE ${where}
     ORDER BY e.display_name ASC
     LIMIT 20`,
    params
  );
  return rows;
};

// ─────────────────────────────────────────────────────────────────────────
// Public Partner Page — Phase 5, Sprint 5.1. Public Pages are Renderers
// only: this function does no business logic beyond visibility gating —
// it hands back exactly what the Builder already decided (blocks/layout),
// unchanged. No caching, no "publish" step: reads the same row the Builder
// writes to (getDraft/updateDraft), so an edit is visible on refresh
// immediately by construction, not by any extra mechanism.
// ─────────────────────────────────────────────────────────────────────────
exports.getPublicPartner = async (entityId) => {
  const { rows } = await db.query(
    `SELECT e.display_name, e.logo_url, e.blocks, e.layout
     FROM entities e
     JOIN entity_roles er ON er.entity_id = e.id AND er.role = 'partner'
     WHERE e.id = $1 AND e.deleted_at IS NULL AND e.is_hidden = false`,
    [entityId]
  );
  if (!rows.length) {
    const err = new Error('Partner not found');
    err.status = 404;
    throw err;
  }
  const row = rows[0];
  return {
    displayName: row.display_name,
    logoUrl: row.logo_url,
    blocks: row.blocks ?? [],
    layout: row.layout ?? {},
  };
};

// ─────────────────────────────────────────────────────────────────────────
// My Partners — standalone Partner back-office (Scenario 0 / "Partner
// First"). Entities where the caller is an editor (user_entities) AND
// actually holds the 'partner' role — same two axes as everywhere else in
// this domain (§10 of PARTNER_DOMAIN_MODEL_ADR.md): editing rights via
// user_entities, "is this a Partner at all" via entity_roles.
// ─────────────────────────────────────────────────────────────────────────
// Fallback icon (2026-08-04): if the partner never set their own logo_url,
// fall back to the imageUrl of a reward (campaigns.rewards is a JSONB array;
// campaign_partners.reward_id is a soft/unenforced reference into it — see
// migration 032) this partner is linked to, rather than the generic building
// placeholder. Most-recently-linked reward wins if there's more than one;
// still null (placeholder shown) if neither exists.
exports.getMyPartners = async (userId) => {
  const { rows } = await db.query(
    `SELECT e.id, e.display_name, e.website,
            COALESCE(e.logo_url, fallback_img.image_url) AS logo_url
     FROM entities e
     JOIN user_entities ue ON ue.entity_id = e.id AND ue.user_id = $1
     JOIN entity_roles er ON er.entity_id = e.id AND er.role = 'partner'
     LEFT JOIN LATERAL (
       SELECT elem->>'imageUrl' AS image_url
       FROM campaign_partners cp
       JOIN campaigns c ON c.id = cp.campaign_id
       CROSS JOIN LATERAL jsonb_array_elements(c.rewards) AS elem
       WHERE cp.partner_entity_id = e.id
         AND cp.reward_id IS NOT NULL
         AND elem->>'id' = cp.reward_id
         AND NULLIF(elem->>'imageUrl', '') IS NOT NULL
       ORDER BY cp.created_at DESC
       LIMIT 1
     ) fallback_img ON true
     WHERE e.deleted_at IS NULL
     ORDER BY e.display_name ASC`,
    [userId]
  );
  return rows;
};

exports.checkRegistrationAvailability = args => entityIdentity.availability(db, args);

// Same membership boundary as campaign editing. Never expose email or fall back to it.
exports.campaignManagers = async (userId, entityId) => {
  const { rows } = await db.query(
    `SELECT DISTINCT u.id, btrim(u.full_name) AS name
       FROM user_entities member
       JOIN entities e ON e.id = member.entity_id AND e.deleted_at IS NULL
       JOIN users u ON u.id = member.user_id AND u.is_active AND u.deleted_at IS NULL
      WHERE member.entity_id = $2 AND NULLIF(btrim(u.full_name), '') IS NOT NULL
        AND EXISTS (SELECT 1 FROM user_entities viewer
                    JOIN users account ON account.id = viewer.user_id
                   WHERE viewer.user_id = $1 AND viewer.entity_id = member.entity_id
                     AND account.is_active AND account.deleted_at IS NULL)
      ORDER BY name, u.id`, [userId, entityId]);
  return rows.map(({ id, name }) => ({ id, name }));
};

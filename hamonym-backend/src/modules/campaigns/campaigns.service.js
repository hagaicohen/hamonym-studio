const displayManager = require('./display-manager');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { sanitizeStoryLayout } = require('./studio-rich-text');
const { AMBASSADOR_COUNT, HAS_AMBASSADOR_MODULE, SHOW_PUBLIC_AMBASSADOR_COUNT } = require('../ambassadors/public-ambassador-sql');
function validateCampaignSlug(value) {
  if (typeof value !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}-]{1,68}[\p{L}\p{N}]$/u.test(value) || value.includes('--')) throw new Error('Invalid campaign slug');
  return value;
}
exports.validateCampaignSlug = validateCampaignSlug;

// These paths belong to the application router, not public campaign pages.
function reservedCampaignPath(slug) {
  return /^(create|discover)$/i.test(slug);
}

function validateMvpFields(data) {
  const money = (value, min) => Number.isFinite(value) && value >= min &&
    value <= Number.MAX_SAFE_INTEGER / 100 && /^\d+(?:\.\d{1,2})?$/.test(String(value));
  if (data.target_amount !== undefined && !money(data.target_amount, 0)) throw new Error('Invalid campaign amounts');
  for (const [key,limit] of [['suggested_amounts',8],['monthly_amounts',6]]) {
    const amounts = data[key];
    if (amounts !== undefined && (!Array.isArray(amounts) || amounts.length > limit ||
        amounts.some(value => !money(value,1)) || new Set(amounts).size !== amounts.length)) {
      throw new Error('Invalid campaign amounts');
    }
  }
  if (data.rewards !== undefined && (!Array.isArray(data.rewards) ||
      data.rewards.some(row => !row || typeof row.id !== 'string' || !row.id || typeof row.title !== 'string' ||
        !row.title.trim() || !money(row.minimumAmount, 0.01) ||
        (row.stock != null && (!Number.isSafeInteger(row.stock) || row.stock < 0))) ||
      new Set(data.rewards.map(row => row.id)).size !== data.rewards.length)) throw new Error('Invalid campaign amounts');
  for (const key of ['allow_custom_amount','enable_suggested_amounts','allow_monthly_donation','rewards_enabled']) {
    if (data[key] !== undefined && typeof data[key] !== 'boolean') throw new Error('Invalid campaign amounts');
  }
}

function campaignWriteError(err) {
  if (err.code === '23505' && ['campaigns_slug_unique_active', 'campaigns_slug_key'].includes(err.constraint)) {
    return Object.assign(new Error('Campaign slug already exists'), {status:409});
  }
  return err;
}

function checkCampaignDates(changes, previous = {}) {
  const start = changes.start_date === undefined ? previous.start_date : changes.start_date;
  const end = changes.end_date === undefined ? previous.end_date : changes.end_date;
  const lifecycle = changes.campaign_lifecycle ?? previous.campaign_lifecycle;
  if (changes.campaign_lifecycle !== undefined && changes.campaign_lifecycle !== previous.campaign_lifecycle &&
      !['one-time','ongoing'].includes(changes.campaign_lifecycle)) {
    throw new Error('Invalid campaign lifecycle');
  }
  const time = value => value == null ? null : new Date(value).getTime();
  if (time(start) === time(previous.start_date) && time(end) === time(previous.end_date) &&
      lifecycle === previous.campaign_lifecycle) return;
  for (const value of [start,end]) {
    if (value == null) continue;
    if (!(value instanceof Date || typeof value === 'string') || !Number.isFinite(time(value)) || (typeof value === 'string' &&
        (!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) ||
          new Date(value.slice(0,10)).toISOString().slice(0,10) !== value.slice(0,10)))) {
      throw new Error('Invalid campaign date');
    }
  }
  if (start != null && end != null && time(end) < time(start)) throw new Error('Invalid campaign date order');
}

const db =
  require('../../db/db');

const { isEntityMember } =
  require('../../middleware/entity-permission.middleware');

const { isValidCategoryId } =
  require('./entity-categories');

const { validateContentI18n, publicContentI18n, hasContentI18nColumn, hasOptionUidColumn, cleanOptionUid } =
  require('./content-i18n');

// Reused only for the ambassador personal-link slug rules, so that the
// Ambassador Studio self-edit path (updateMyAmbassadorRecord) and the
// Campaign Builder draft path (syncAmbassadors) share exactly ONE
// normalization/validation implementation with the admin CRUD path
// (ambassadors.service.js#update) instead of drifting copies.
const { validateAndReserveSlug, normalizeSlugOrThrow } =
  require('../ambassadors/ambassadors.service');

// The placeholder createCampaign backfills when a draft has no title yet
// (see below) — exported so anything that needs to tell "a real title" apart
// from "just the cosmetic default" (e.g. CampaignAdvisorAgent's hasTitle
// fact) can compare against it instead of duplicating the literal.
exports.DEFAULT_TITLE = 'קמפיין ללא כותרת';

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

async function validateOwnership(
  userId,
  entityId
) {

  return isEntityMember(userId, entityId);

}

// Exactly the columns campaign-api.service.ts#toSnake() actually sends
// (Production Launch Readiness pass, 2026-09-10). Before this whitelist,
// buildUpdateQuery() SET a column for every key present in the raw request
// body with no restriction beyond the 5 fields sanitizeUpdateData stripped
// -- any authenticated owner of the target entity could PATCH current_amount,
// supporters_count, is_locked, is_featured, is_hidden, deleted_at/deleted_by,
// hidden_by_entity_cascade, etc. directly, bypassing every dedicated
// endpoint (setCampaignVisibility, Super Admin lock, aggregate totals) that
// exists specifically to guard those fields.
const UPDATABLE_CAMPAIGN_COLUMNS = new Set([
  'status', 'slug', 'title', 'short_description', 'campaign_lifecycle',
  'funding_type', 'category', 'manager_name', 'target_amount', 'start_date',
  'end_date', 'logo_placement', 'logo_strip_align', 'logo_strip_bg',
  'show_entity_name', 'show_logo', 'campaign_logo_url', 'hero_logo_position',
  'show_hero_title', 'show_hero_subtitle', 'hero_type', 'hero_layout',
  'hero_text_style', 'hero_cta_config', 'hero_custom_html', 'cover_image_url',
  'video_url', 'enable_suggested_amounts', 'allow_custom_amount',
  'allow_monthly_donation', 'suggested_amounts', 'monthly_amounts',
  'recurring_billing_mode', 'recurring_installments_count', 'rewards_enabled',
  'rewards', 'registration_field_label', 'registration_field_icon',
  'sponsors', 'ambassadors', 'updates', 'blocks', 'layout',
  // Bilingual campaign content (migration 088) -- validated in updateCampaign.
  'content_i18n',
]);

function sanitizeUpdateData(
  data
) {

  const clone = {};

  for (const key of Object.keys(data)) {
    if (UPDATABLE_CAMPAIGN_COLUMNS.has(key)) {
      clone[key] = key === 'layout' ? sanitizeStoryLayout(data[key]) : data[key];
    }
  }

  return clone;

}

const JSON_COLUMNS = new Set([
  'hero_text_style',
  'hero_cta_config',
  'rewards',
  'sponsors',
  'ambassadors',
  'updates',
  'blocks',
  'layout',
  'content_i18n',
]);

function buildUpdateQuery(
  data
) {

  const keys =
    Object.keys(data)
      .filter(

        key =>

          data[key] !== undefined

      );

  if (!keys.length) {

    throw new Error(
      'No fields supplied'
    );

  }

  const values = [];

  const updates = [];

  keys.forEach(

    (key, index) => {

      updates.push(
        `${key} = $${index + 1}`
      );

      const val = data[key];

      values.push(
        JSON_COLUMNS.has(key) && val !== null && typeof val === 'object'
          ? JSON.stringify(val)
          : val
      );

    }

  );

  return {

    updates:
      updates.join(', '),

    values

  };

}

// Shared by explicit manager and platform publication, never by entity approval.
function getPublishBlockers(row, overrides = {}) {
  const blockers = [];

  const effectiveTitle = (overrides.title ?? row.title ?? '').trim();
  if (!effectiveTitle) blockers.push('Campaign title is required to publish');

  const effectiveSlug = (overrides.slug ?? row.slug ?? '').trim();
  if (!effectiveSlug) blockers.push('Campaign slug is required to publish');

  // MinimalDonationPageComponent never renders a hero image/video — this
  // check used to apply unconditionally, matching the client's OWN
  // pre-2026-09 gate but not the 2026-09-24 minimal-format exemption
  // (campaign-publish-step.component.ts#isMinimalFormat) that the client
  // side already got. Found while extracting this function: any minimal-
  // format campaign hitting the real publish PATCH would have been
  // rejected here even though its own Builder never asks for a hero at
  // all — fixed here since both manual publication paths share
  // this function now.
  const effectiveLayout = overrides.layout ?? row.layout ?? {};
  const isMinimalFormat = effectiveLayout?.pageFormat === 'minimal';
  if (!isMinimalFormat) {
    const effectiveHeroType = overrides.hero_type ?? row.hero_type ?? 'image';
    const effectiveCoverImageUrl = overrides.cover_image_url ?? row.cover_image_url;
    const effectiveVideoUrl = overrides.video_url ?? row.video_url;
    const hasHero = effectiveHeroType === 'image' ? !!effectiveCoverImageUrl : !!effectiveVideoUrl;
    if (!hasHero) blockers.push('A hero image or video is required to publish');
  }

  const effectiveTargetAmount = overrides.target_amount ?? row.target_amount;
  if (!effectiveTargetAmount || Number(effectiveTargetAmount) <= 0) {
    blockers.push('A fundraising goal is required to publish');
  }

  const effectiveLifecycle = overrides.campaign_lifecycle ?? row.campaign_lifecycle ?? 'one-time';
  const effectiveStartDate = overrides.start_date ?? row.start_date;
  const effectiveEndDate = overrides.end_date ?? row.end_date;
  if (effectiveLifecycle !== 'ongoing' && effectiveStartDate && effectiveEndDate
      && new Date(effectiveEndDate) < new Date(effectiveStartDate)) {
    blockers.push('End date must be on or after the start date to publish');
  }

  return blockers;
}

// Caller holds the transaction through the status write. Platform authorization
// comes from its existing route. Manager publication also checks membership here.
exports.lockForPublication = async (client, campaignId, manager) => {
  const { rows: [row] } = await client.query(
    `SELECT c.id, c.entity_id, c.is_locked, c.title, c.slug, c.cover_image_url,
            c.video_url, c.hero_type, c.target_amount, c.start_date, c.end_date,
            c.campaign_lifecycle, c.layout, e.status AS entity_status
       FROM campaigns c JOIN entities e ON e.id = c.entity_id
      WHERE c.id = $1 AND c.deleted_at IS NULL AND e.deleted_at IS NULL
      FOR UPDATE OF c FOR SHARE OF e`, [campaignId]);
  if (!row) throw new Error('Campaign not found');
  if (manager && (row.entity_id !== manager.entityId ||
      !await isEntityMember(manager.userId, row.entity_id, client))) throw new Error('Unauthorized');
  if (row.entity_status !== 'active') throw new Error('Entity is not approved to fundraise yet');
  if (row.is_locked) throw new Error('Campaign is locked');
  const blockers = getPublishBlockers(row);
  if (blockers.length) throw new Error(blockers[0]);
  validateCampaignSlug(row.slug);
  // MVP campaigns choose their address in the Studio. A generated draft address is never published.
  if (row.layout?.simpleStudio?.mvp?.id === 'gadi-mvp-v1' && /^draft-\d{13}-[a-z0-9]{5}$/.test(row.slug)) {
    throw new Error('Campaign address must be chosen before publishing');
  }
};

/*
|--------------------------------------------------------------------------
| CREATE CAMPAIGN
|--------------------------------------------------------------------------
*/

exports.createCampaign =
  async ({
    userId,
    data
  }) => {

    if (!data.entity_id) {

      throw new Error(
        'Entity ID is required'
      );

    }

    // טיוטה ללא כותרת נשארת ריקה בפועל — לא חוסמים יצירת קמפיין רק כי עדיין
    // לא מולאה כותרת (המשתמש עדיין "בבנייה" ויכול לנווט חופשי בין השלבים
    // בכל סדר, ר' DECISIONS.md), אבל אין סיבה לכתוב ערך פיקטיבי לעמודה —
    // ה-DB כבר מקבל '' (ברירת המחדל של העמודה עצמה), ואין דבר שדורש כאן ערך
    // אמת. כתיבת "קמפיין ללא כותרת" בעבר גרמה לכותרת הזו להיראות כאילו היא
    // אמיתית בכל מקום שקורא אותה — בשדה הכותרת עצמו, בצ'קליסט הפרסום, ואצל
    // CampaignAdvisorAgent (שדילג על הצעת כותרת כי חשב שכבר יש אחת). ר.
    // DEFAULT_TITLE למעלה — עדיין נשמר כתאימות-לאחור לקמפיינים ישנים שכבר
    // נשמרו עם הערך הזה, לא לשימוש חדש. See DECISIONS.md (2026-07-17).
    data.title = data.title || '';

    // טיוטה ללא slug — מייצרים אוטומטית
    if (!data.slug) {
      data.slug = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }
    validateCampaignSlug(data.slug);
    if (data.layout?.simpleStudio?.mvp?.id === 'gadi-mvp-v1') {
      if (reservedCampaignPath(data.slug)) throw new Error('Invalid campaign slug');
      validateMvpFields(data);
    }

    const hasAccess =
      await validateOwnership(
        userId,
        data.entity_id
      );

    if (!hasAccess) {

      throw new Error(
        'Unauthorized'
      );

    }

    // A registration still in 'draft' is not an organization yet: campaigns
    // (even campaign drafts) start once it is submitted (pending_review on).
    // Publication and donations keep their own approval/activation checks.
    const { rows: [entity] } = await db.query(
      'SELECT status FROM entities WHERE id = $1 AND deleted_at IS NULL',
      [data.entity_id]
    );
    if (!entity) throw new Error('Unauthorized');
    if (!['active', 'pending_review'].includes(entity.status)) {
      if (entity.status !== 'draft') throw new Error('Entity is not approved to fundraise yet');
      const err = new Error('Organization registration is incomplete');
      err.code = 'ORGANIZATION_REGISTRATION_INCOMPLETE';
      throw err;
    }

    const endDate = require('./donation-policy').campaignEnd(data.end_date) || null;
    checkCampaignDates({...data, start_date:data.start_date || null, end_date:endDate});
    displayManager.checkLayout(data.layout);
    if (data.layout?.simpleStudio?.management?.managerRevision && !data.display_manager) {
      throw designError(400, 'Manager details required');
    }
    const transaction = data.display_manager !== undefined ? await db.connect() : null;
    try {
      if (transaction) await transaction.query('BEGIN');
      const result =
        await (transaction || db).query(

          `
          INSERT INTO campaigns (

            entity_id,

            status,
            slug,

            title,
            short_description,

            funding_type,
            category,
            manager_name,

            target_amount,
            start_date,
            end_date,

            logo_placement,
            logo_strip_align,
            logo_strip_bg,
            show_entity_name,
            show_logo,
            campaign_logo_url,
            hero_logo_position,
            show_hero_title,
            show_hero_subtitle,

            hero_type,
            hero_layout,
            hero_text_style,
            hero_cta_config,
            hero_custom_html,

            cover_image_url,
            video_url,

            enable_suggested_amounts,
            allow_custom_amount,
            allow_monthly_donation,

            suggested_amounts,
            monthly_amounts,
            recurring_billing_mode,
            recurring_installments_count,

            rewards_enabled,

            rewards,
            sponsors,
            ambassadors,
            updates,

            blocks,
            layout,

            registration_field_label,
            registration_field_icon,

            campaign_lifecycle

          )

          VALUES (

            $1,

            $2,$3,

            $4,$5,

            $6,$7,$8,

            $9,$10,$11,

            $12,$13,$14,$15,$16,$17,$18,$19,$20,

            $21,$22,$23,$24,$25,

            $26,$27,

            $28,$29,$30,

            $31,$32,

            $33,$34,

            $35,

            $36,$37,$38,$39,

            $40,$41,

            $42,$43,

            $44

          )

          RETURNING *
          `,

          [

            data.entity_id,

            // New campaigns are drafts; publication uses the existing guarded update path.
            'draft',
            data.slug,

            data.title,
            data.short_description || null,

            data.funding_type || 'flexible',
            data.category || null,
            data.manager_name || null,

            data.target_amount || 0,
            data.start_date || null,
            endDate,

            data.logo_placement || 'overlay',
            data.logo_strip_align || 'center',
            data.logo_strip_bg || '#ffffff',
            data.show_entity_name ?? true,
            data.show_logo ?? true,
            data.campaign_logo_url || null,
            data.hero_logo_position || 'left',
            data.show_hero_title ?? true,
            data.show_hero_subtitle ?? true,

            data.hero_type || 'image',
            data.hero_layout || 'title-subtitle',

            JSON.stringify(
              data.hero_text_style || {}
            ),

            JSON.stringify(
              data.hero_cta_config || {}
            ),

            data.hero_custom_html || '',

            data.cover_image_url || null,
            data.video_url || '',

            data.enable_suggested_amounts ?? true,
            data.allow_custom_amount ?? true,
            data.allow_monthly_donation ?? true,

            data.suggested_amounts || [
              50,
              100,
              180,
              360,
              500,
              1000
            ],

            data.monthly_amounts || [
              18,
              36,
              54,
              100
            ],

            data.recurring_billing_mode || 'until_cancelled',
            data.recurring_installments_count || 12,

            data.rewards_enabled ?? true,

            JSON.stringify(
              data.rewards || []
            ),

            JSON.stringify(
              data.sponsors || []
            ),

            JSON.stringify(
              data.ambassadors || []
            ),

            JSON.stringify(
              data.updates || []
            ),

            JSON.stringify(
              data.blocks || []
            ),

            JSON.stringify(
              restoreManagedDesign(sanitizeStoryLayout(data.layout) || {}, null)
            ),

            data.registration_field_label || null,
            data.registration_field_icon  || null,

            data.campaign_lifecycle || 'one-time'

          ]

        );

      const campaign = result.rows[0];
      await displayManager.save(transaction, campaign, null, data.display_manager, userId);
      await syncAmbassadors(campaign.id, data.ambassadors, transaction || db);
      await syncRegistrationOptions(campaign.id, data.registration_options, transaction);
      campaign.registration_options = await getRegistrationOptions(campaign.id, transaction);
      if (transaction) await transaction.query('COMMIT');
      require('../dashboard/dashboard.service').invalidateDashboard(campaign.entity_id);
      return campaign;

    } catch (err) {
      if (transaction) await transaction.query('ROLLBACK');
      throw campaignWriteError(err);
    } finally { transaction?.release(); }

  };

/*
|--------------------------------------------------------------------------
| SYNC AMBASSADORS (JSON draft → campaign_ambassadors table)
|--------------------------------------------------------------------------
*/

async function syncAmbassadors(campaignId, ambassadors, client = db) {
  if (!Array.isArray(ambassadors) || ambassadors.length === 0) return;

  // The Builder submits each ambassador's personal link straight from client
  // state, so it is run through the SAME canonical normalizer/validator as
  // every other write path (ambassadors.service.js#update,
  // #create, #selfRegister, updateMyAmbassadorRecord) before anything is
  // persisted or deleted. Without this, a draft save could store a raw
  // client string ("Gad Ivgi") that no other path would ever accept and that
  // would not resolve as a URL.
  //
  // The conflict rule differs only in scope, not in content: here the slug
  // IS the business key the upsert below matches an existing row on, so a
  // slug already held by this same campaign is the ambassador's own row
  // (the self-exclusion case), not a conflict. What must still be rejected
  // is two ambassadors in one submitted list claiming the same link — an
  // explicit choice that cannot be silently deduplicated.
  const seen = new Set();
  ambassadors = ambassadors.map(a => {
    if (!a || !a.slug) return a;
    const slug = normalizeSlugOrThrow(a.slug);
    if (seen.has(slug)) throw new Error('Slug taken');
    seen.add(slug);
    return { ...a, slug };
  });

  const incomingSlugs = ambassadors.map(a => a && a.slug).filter(Boolean);

  // Delete rows whose slugs are no longer in the list
  if (incomingSlugs.length > 0) {
    await client.query(
      `DELETE FROM campaign_ambassadors
       WHERE campaign_id = $1
         AND slug NOT IN (${incomingSlugs.map((_, i) => `$${i + 2}`).join(',')})`,
      [campaignId, ...incomingSlugs]
    );
  } else {
    await client.query('DELETE FROM campaign_ambassadors WHERE campaign_id = $1', [campaignId]);
  }

  for (const a of ambassadors) {
    if (!a.slug || !(a.fullName || a.full_name)) continue;
    await client.query(
      `INSERT INTO campaign_ambassadors
         (campaign_id, full_name, phone, email, goal_amount, personal_message, slug)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (campaign_id, slug) DO UPDATE SET
         full_name        = EXCLUDED.full_name,
         phone            = EXCLUDED.phone,
         email            = EXCLUDED.email,
         goal_amount      = EXCLUDED.goal_amount,
         personal_message = EXCLUDED.personal_message,
         updated_at       = NOW()`,
      [
        campaignId,
        (a.fullName || a.full_name).trim(),
        a.phone        || null,
        a.email        || null,
        a.goalAmount   ?? a.goal_amount ?? null,
        a.personalMessage ?? a.personal_message ?? '',
        a.slug,
      ]
    );
  }
}

/*
|--------------------------------------------------------------------------
| SYNC REGISTRATION OPTIONS (JSON draft array → registration_options table)
|--------------------------------------------------------------------------
| Preserve IDs by campaign-scoped ID/client_uid; update the existing records transactionally.
*/

async function syncRegistrationOptions(campaignId, options, transaction = null) {
  if (options === undefined) return;
  if (!Array.isArray(options)) throw new Error('Registration options must be an array');
  const withUid = await hasOptionUidColumn();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ids = new Set(), uids = new Set();
  for (const option of options) {
    if (!option || !String(option.title || '').trim() || !Number.isFinite(Number(option.price)) || Number(option.price) < 0) throw new Error('Invalid registration option title or price');
    if (option.id && ids.has(option.id)) throw new Error('Duplicate registration option ID');
    if (option.id) ids.add(option.id);
    const uid = cleanOptionUid(option.uid);
    if (uid && uids.has(uid)) throw new Error('Duplicate registration option identity');
    if (uid) uids.add(uid);
  }
  const client = transaction || await db.connect();
  try {
    if (!transaction) await client.query('BEGIN');
    await client.query('SELECT id FROM campaigns WHERE id=$1 FOR UPDATE', [campaignId]);
    const {rows} = await client.query(`SELECT id${withUid ? ', client_uid' : ''} FROM registration_options WHERE campaign_id=$1 FOR UPDATE`, [campaignId]);
    const kept = [];
    for (let i=0;i<options.length;i++) {
      const o=options[i], uid=cleanOptionUid(o.uid);
      const row=rows.find(row=>row.id===o.id || (withUid && uid && row.client_uid===uid));
      if(row && kept.includes(row.id)) throw new Error('Duplicate registration option identity');
      const values=[o.key || null,String(o.title).trim(),o.description || null,Number(o.price),i];
      if(row) {
        const uidSql=withUid ? ', client_uid=COALESCE($6,client_uid)' : '';
        const args=withUid ? [...values,uid,row.id,campaignId] : [...values,row.id,campaignId];
        await client.query(`UPDATE registration_options SET key=$1,title=$2,description=$3,price=$4,sort_order=$5${uidSql} WHERE id=$${args.length-1} AND campaign_id=$${args.length}`,args);
        kept.push(row.id);
      } else {
        const id=uuid.test(String(o.id||'')) ? o.id : require('crypto').randomUUID();
        const args=[id,campaignId,...values,...(withUid?[uid]:[])];
        await client.query(`INSERT INTO registration_options (id,campaign_id,key,title,description,price,sort_order${withUid?',client_uid':''}) VALUES (${args.map((_,i)=>'$'+(i+1)).join(',')})`,args);
        kept.push(id);
      }
    }
    await client.query('DELETE FROM registration_options WHERE campaign_id=$1 AND NOT (id=ANY($2::uuid[]))',[campaignId,kept]);
    if (!transaction) await client.query('COMMIT');
  } catch(error) {
    if (!transaction) await client.query('ROLLBACK');
    throw error;
  } finally { if (!transaction) client.release(); }
}

async function getRegistrationOptions(campaignId, transaction = null) {
  const uid = (await hasOptionUidColumn()) ? ', client_uid' : '';
  const { rows } = await (transaction || db).query(
    `SELECT id, key, title, description, price, sort_order${uid}
     FROM registration_options
     WHERE campaign_id = $1
     ORDER BY sort_order`,
    [campaignId]
  );
  return rows;
}

/*
|--------------------------------------------------------------------------
| GET MY CAMPAIGNS
|--------------------------------------------------------------------------
*/

exports.getMyCampaigns =
  async (userId, entityId) => {

    const params = [userId];
    let entityFilter = '';
    if (entityId) {
      params.push(entityId);
      entityFilter = `AND c.entity_id = $${params.length}`;
    }

    const result =
      await db.query(

        `
        SELECT

          c.*,

          e.display_name AS entity_name,
          e.logo_url AS entity_logo

        FROM campaigns c

        INNER JOIN entities e
          ON e.id = c.entity_id

        INNER JOIN user_entities ue
          ON ue.entity_id = e.id

        WHERE ue.user_id = $1
        AND c.deleted_at IS NULL
        ${entityFilter}

        ORDER BY c.created_at DESC
        `,

        params

      );

    return result.rows;

  };

/*
|--------------------------------------------------------------------------
| GET CAMPAIGN BY ID
|--------------------------------------------------------------------------
*/

exports.getCampaignById =
  async ({
    includeDisplayManager = false,
    userId,
    campaignId
  }) => {

    const result =
      await db.query(

        // e.logo_url/e.display_name added 2026-09-24 — only
        // getCampaignBySlugPublic joined these before, so the Builder (which
        // calls this one while editing, pre-publish) had no way to show the
        // entity's own logo at all; MinimalDonationPageComponent's "logo
        // defaults automatically to the entity's" only ever worked once a
        // campaign was actually published and fetched via the public route.
        `
        SELECT c.*, e.logo_url AS entity_logo, e.display_name AS entity_name,
            CASE WHEN ${HAS_AMBASSADOR_MODULE} THEN ${AMBASSADOR_COUNT} END AS ambassador_count

        FROM campaigns c

        INNER JOIN user_entities ue
          ON ue.entity_id = c.entity_id

        JOIN entities e
          ON e.id = c.entity_id

        WHERE c.id = $1
        AND ue.user_id = $2

        LIMIT 1
        `,

        [
          campaignId,
          userId
        ]

      );

    const campaign = result.rows[0] || null;
    if (campaign) {
      if (includeDisplayManager) campaign.display_manager = await displayManager.editor(db, campaign, userId);
      if (campaign.ambassador_count == null) delete campaign.ambassador_count;
      if (studioDesignEnabled(campaign)) campaign.studio_design_enabled = true;
      campaign.registration_options = await getRegistrationOptions(campaign.id);
    }
    return campaign;

  };

/*
|--------------------------------------------------------------------------
| UPDATE CAMPAIGN
|--------------------------------------------------------------------------
*/


function guidedCampaignId() {
  const id = process.env.HAMONYM_GUIDED_CAMPAIGN_ID;
  return process.env.HAMONYM_ENV === 'sandbox' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id || '')
    ? id : null;
}

function studioDesignEnabled(campaign) {
  return campaign?.id === guidedCampaignId() && !campaign.is_locked && !campaign.deleted_at &&
    studioDesignFields.get('boxPlacement').supports(campaign.layout);
}

function supportsHeroDesign(layout) {
  const doc = layout?.simpleStudio;
  return layout?.pageFormat !== 'minimal' && doc?.template === 'panorama'
    && (doc.management?.campaignKind ?? 'donation') === 'donation'
    && doc.visible?.hero !== false && !doc.content?.hero?.splitEnabled
    && !doc.content?.stats?.archiveMetrics && !doc.content?.donate?.archiveHistorical
    && !doc.management?.heroStatsCard?.enabled && !doc.management?.heroStatsCard?.sidebarStyled;
}

const studioDesignFields = new Map([
  ['openingLayout', {
    path: ['simpleStudio', 'content', 'hero', 'openingLayout'],
    accepts: value => value === 'wide',
    supports: supportsHeroDesign,
  }],
  ['compactOnScroll', {
    path: ['simpleStudio', 'content', 'hero', 'compactOnScroll'],
    accepts: value => typeof value === 'boolean',
    supports: supportsHeroDesign,
  }],
  ['heroActionMode', {
    path: ['simpleStudio', 'content', 'donate', 'heroActionMode'],
    accepts: value => ['cards', 'button', 'none'].includes(value),
    supports: supportsHeroDesign,
  }],
  ['heroFeaturedAmounts', {
    path: ['simpleStudio', 'content', 'donate', 'heroFeaturedAmounts'],
    accepts: value => Array.isArray(value)
      && value.every(amount => typeof amount === 'number' && Number.isFinite(amount) && amount > 0)
      && new Set(value).size === value.length,
    supports: (layout, featured) => {
      if (!supportsHeroDesign(layout)) return false;
      const amounts = layout.simpleStudio.content?.donate?.boxAmounts;
      const available = new Set((Array.isArray(amounts) ? amounts : [])
        .filter(entry => entry?.kind !== 'recurring').map(entry => Number(entry?.amount)));
      return featured.every(amount => available.has(amount));
    },
  }],
  ['boxPlacement', {
    path: ['simpleStudio', 'content', 'donate', 'boxPlacement'],
    accepts: value => value === 'content',
    supports: layout => {
      const doc = layout?.simpleStudio;
      return layout?.pageFormat !== 'minimal' && doc?.template === 'panorama'
        && (doc.management?.campaignKind ?? 'donation') === 'donation'
        && doc.content?.hero?.splitEnabled !== true && !doc.management?.heroStatsCard?.enabled
        && !doc.management?.heroStatsCard?.sidebarStyled && !doc.content?.stats?.archiveMetrics
        && !doc.content?.donate?.archiveHistorical && doc.content?.donate?.boxEnabled !== false;
    },
  }],
]);

function designError(status, message, conflicts) {
  return Object.assign(new Error(message), { status, conflicts });
}

function designParent(layout, path) {
  const parent = path.slice(0, -1).reduce((node, key) => node?.[key], layout);
  return parent && typeof parent === 'object' && !Array.isArray(parent) ? parent : null;
}

function designValue(layout, path) {
  const parent = designParent(layout, path);
  const key = path.at(-1);
  return parent && Object.hasOwn(parent, key) ? { present: true, value: parent[key] } : { present: false };
}

function restoreManagedDesign(incoming, stored) {
  for (const { path } of studioDesignFields.values()) {
    const saved = designValue(stored, path);
    const parent = designParent(incoming, path);
    if (!parent && saved.present) throw designError(409, 'Stored design would be lost by replacing its parent');
    if (!parent) continue;
    const key = path.at(-1);
    if (saved.present) parent[key] = saved.value;
    else delete parent[key];
  }
  return incoming;
}

function checkDesignChanges(stored, incoming, changes) {
  const conflicts = [];
  for (const change of changes) {
    const { path, supports } = studioDesignFields.get(change.field);
    if (!designParent(incoming, path) || (change.next.present && !supports(incoming, change.next.value))) {
      throw designError(409, 'Design is unavailable for this campaign');
    }
    const current = designValue(stored, path);
    if (!isDeepStrictEqual(current, change.base)) conflicts.push({ field: change.field, current });
  }
  if (conflicts.length) throw designError(409, 'Campaign design has changed', conflicts);
}

function studioDocumentFingerprint(document) {
  const canonical = JSON.stringify(document ?? null, (_key, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  return createHash('sha256').update(canonical).digest('hex');
}

const studioSaveColumns = new Set([
  'display_manager',
  'layout', 'slug', 'title', 'target_amount', 'cover_image_url', 'video_url', 'hero_type',
  'start_date', 'end_date', 'campaign_lifecycle', 'rewards', 'registration_options',
]);

exports.updateStudioDesign = async ({ userId, campaignId, data }) => {
  const isValue = (state, accepts) => state && typeof state === 'object' && (
    (state.present === false && Object.keys(state).length === 1) ||
    (state.present === true && Object.keys(state).length === 2 && Object.hasOwn(state, 'value') && accepts(state.value))
  );
  const changes = data?.changes;
  const combined = Object.hasOwn(data ?? {}, 'campaignUpdate');
  if (!Array.isArray(changes) || !changes.length || changes.length > studioDesignFields.size
      || Object.keys(data).length !== (combined ? 3 : 1) || new Set(changes.map(change => change?.field)).size !== changes.length) {
    throw designError(400, 'Invalid design changes');
  }
  for (const change of changes) {
    const field = studioDesignFields.get(change?.field);
    if (!field || Object.keys(change).length !== 3 ||
        !isValue(change.base, () => true) ||
        !isValue(change.next, field.accepts)) throw designError(400, 'Invalid design field or value');
  }
  if (changes.some(({ field }) => field === 'boxPlacement') && campaignId !== guidedCampaignId()) {
    throw designError(404, 'Campaign design is unavailable');
  }
  if (combined) {
    const update = data.campaignUpdate;
    if ((typeof data.baseFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(data.baseFingerprint)) || changes.some(({ field }) => field === 'boxPlacement')
        || !update?.layout?.simpleStudio
        || Object.keys(update).some(key => !studioSaveColumns.has(key))) {
      throw designError(400, 'Invalid combined Studio save');
    }
    return exports.updateCampaign({ userId, campaignId, data: update, studioHeroChanges: changes, studioBaseFingerprint: data.baseFingerprint });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows: [campaign] } = await client.query(
      `SELECT is_locked, layout,
          EXISTS (SELECT 1 FROM user_entities WHERE user_id = $2 AND entity_id = campaigns.entity_id) AS can_update
        FROM campaigns WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [campaignId, userId]);
    if (!campaign) throw designError(404, 'Campaign not found');
    if (!campaign.can_update) throw designError(403, 'Unauthorized');
    if (campaign.is_locked) throw designError(409, 'Campaign is locked');

    if (changes.some(({ field }) => field === 'boxPlacement') && !studioDesignEnabled({ ...campaign, id: campaignId })) {
      throw designError(409, 'Design is unavailable for this campaign');
    }
    checkDesignChanges(campaign.layout, campaign.layout, changes);

    const values = [campaignId];
    let expression = 'layout';
    for (const change of changes) {
      const path = '$' + values.push(studioDesignFields.get(change.field).path);
      expression = change.next.present
        ? `jsonb_set(${expression}, ${path}::text[], $${values.push(JSON.stringify(change.next.value))}::jsonb, true)`
        : `(${expression} #- ${path}::text[])`;
    }
    await client.query(`UPDATE campaigns SET layout = ${expression}, updated_at = NOW() WHERE id = $1`, values);
    await client.query('COMMIT');
    return { changes: changes.map(({ field, next }) => ({ field, next })) };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

exports.updateCampaign =
  async ({
    userId,
    campaignId,
    data,
    studioHeroChanges,
    studioBaseFingerprint
  }) => {

    const campaignResult =
      await db.query(

        `
        SELECT c.entity_id, c.status, c.is_locked, c.title, c.slug, c.cover_image_url, c.video_url,
               c.hero_type, c.target_amount, c.start_date, c.end_date, c.campaign_lifecycle,
               c.published_at, c.layout, e.status AS entity_status
        FROM campaigns c
        JOIN entities e ON e.id = c.entity_id
        WHERE c.id = $1
        LIMIT 1
        `,

        [campaignId]

      );

    if (
      !campaignResult.rows.length
    ) {

      throw new Error(
        'Campaign not found'
      );

    }

    const hasAccess =
      await validateOwnership(

        userId,

        campaignResult
          .rows[0]
          .entity_id

      );

    if (!hasAccess) {

      throw new Error(
        'Unauthorized'
      );

    }

    if (campaignResult.rows[0].is_locked) {

      throw new Error(
        'Campaign is locked'
      );

    }

    // An MVP envelope keeps older servers from accepting a partial layout as a full document.
    const mvpBase = data.mvp_base;
    const updateEdit = mvpBase === undefined ? undefined : data.mvp_updates;
    const rewardEdit = mvpBase === undefined ? undefined : data.mvp_rewards;
    const expectedStatus = data.mvp_expected_status === undefined ? 'draft' : data.mvp_expected_status;
    if (mvpBase !== undefined) {
      const fields = new Set(['layout','title','short_description','cover_image_url','campaign_logo_url','target_amount',
        'end_date','start_date','campaign_lifecycle','slug','category',
        'suggested_amounts','monthly_amounts','enable_suggested_amounts','allow_custom_amount',
        'allow_monthly_donation']);
      if (typeof mvpBase !== 'string' || data.mvp_changes?.layout?.simpleStudio?.mvp?.id !== 'gadi-mvp-v1'
          || Object.keys(data.mvp_changes).some(key => !fields.has(key))) {
        throw designError(400, 'Invalid MVP draft');
      }
      data = data.mvp_changes;
      if (updateEdit !== undefined) {
        if (!Array.isArray(updateEdit?.before) || !Array.isArray(updateEdit.rows) ||
            updateEdit.rows.some(row => !row || typeof row.id !== 'string' ||
              (row.status != null && !['draft','published'].includes(row.status)))) {
          throw designError(400,'Invalid campaign updates');
        }
        data = {...data, updates:updateEdit.rows};
      }
      if (rewardEdit !== undefined) {
        if (!Array.isArray(rewardEdit?.before) || !Array.isArray(rewardEdit.rows) || typeof rewardEdit.enabled !== 'boolean') {
          throw designError(400,'Invalid MVP rewards');
        }
        data = {...data, rewards:rewardEdit.rows, rewards_enabled:rewardEdit.enabled};
      }
      validateMvpFields(data);
    }
    // A stale document save is never a publish action. The publish API sends
    // exactly {status:'published'}. Existing live edits retain their status.
    if (data.status !== undefined && !['draft','published','paused','ended'].includes(data.status)) {
      throw new Error('Invalid campaign status');
    }
    if (data.status === 'published' && Object.keys(data).length > 1) {
      if (campaignResult.rows[0].status !== 'published') throw new Error('Explicit publication required');
      data = { ...data };
      const live = campaignResult.rows[0];
      if (live.entity_status !== 'active') throw new Error('Entity is not approved to fundraise yet');
      const blockers = getPublishBlockers(live, data);
      if (blockers.length) throw new Error(blockers[0]);
      delete data.status;
    }

    if (data.slug !== undefined && data.slug !== campaignResult.rows[0].slug) {
      validateCampaignSlug(data.slug);
      if ((mvpBase !== undefined || data.layout?.simpleStudio?.mvp?.id === 'gadi-mvp-v1') &&
          reservedCampaignPath(data.slug)) throw new Error('Invalid campaign slug');
    }

    // Slug immutability (2026-09-22) — once a campaign has ever been
    // published, its address is live: shared donor/ambassador links, past
    // communications, external listings. Settings' own UI already treats
    // this as a frozen product rule (readonly input with a "will break
    // shared links" warning) — this is that same rule enforced server-side,
    // so it holds regardless of which surface sends the update (the Builder's
    // slug field had no such guard at all until this fix). published_at is
    // the authoritative "has this campaign ever been published" signal
    // (set once via COALESCE, never cleared — see the UPDATE below), not
    // `status !== 'draft'`, which doesn't by itself mean "was published"
    // (e.g. changes_requested/suspended). Sending the SAME slug back
    // unchanged (the normal full-draft autosave shape) is explicitly not
    // a "change" and must keep working.
    if (
      campaignResult.rows[0].published_at &&
      data.slug !== undefined &&
      data.slug !== campaignResult.rows[0].slug
    ) {
      throw new Error('Cannot change slug after publishing');
    }

    // Category canonicalization (2026-09-23) — persistence is always an
    // ENTITY_CATEGORIES id (e.g. "health"), never the Hebrew label or
    // arbitrary free text; the label is presentation-only, looked up at
    // render time. Before this, the Builder/Settings could both write
    // whatever text a manager typed, and the public campaign page displayed
    // it raw -- discovered live when a real published campaign showed the
    // literal English id ("health") to donors instead of "בריאות". Blank/
    // null stays allowed (a campaign may have no category); an actual
    // attempt to set a non-blank value must match a real curated id.
    if (data.category !== undefined && data.category !== null && data.category !== '') {
      if (!isValidCategoryId(data.category)) {
        throw new Error('Invalid campaign category');
      }
    }

    // Bilingual campaign content (migration 088): shape and size checked here;
    // dropped (not failed) while the column does not exist yet, so the rest
    // of the save still goes through.
    if (data.content_i18n !== undefined) {
      if (await hasContentI18nColumn()) {
        data = { ...data, content_i18n: validateContentI18n(data.content_i18n) };
      } else {
        data = { ...data };
        delete data.content_i18n;
      }
    }

    // registration_options isn't a campaigns column — it's synced into its
    // own table separately, below.
    const registrationOptions = data.registration_options;
    const visibility = data.workspace_visibility;
    if (visibility !== undefined && (
      !visibility || typeof visibility !== 'object' || Array.isArray(visibility)
      || data.blocks !== undefined
      || typeof visibility.blockId !== 'string' || !visibility.blockId || visibility.blockId.length > 128
      || typeof visibility.visible !== 'boolean'
      || (visibility.statKey !== undefined && ![
        'target', 'raised', 'percent', 'supporters', 'start_date', 'end_date', 'days_remaining', 'ambassadors',
      ].includes(visibility.statKey))
    )) {
      throw new Error('Invalid component visibility');
    }
    const privacy = data.allow_anonymous_donations;
    if (privacy !== undefined && (typeof privacy !== 'boolean' || data.layout !== undefined)) {
      throw new Error('Invalid anonymous donation setting');
    }
    const location = data.campaign_location;
    if (location !== undefined && (data.layout !== undefined || (
      location !== null && (typeof location !== 'object' || Array.isArray(location)
        || !['nationwide', 'region', 'online', 'international', 'custom'].includes(location.type)
        || typeof location.label !== 'string')
    ))) {
      throw new Error('Invalid campaign location');
    }
    data = { ...data };
    const datesSupplied = ['start_date','end_date','campaign_lifecycle'].some(key => data[key] !== undefined);
    if (data.start_date === '') data.start_date = null;
    if (data.end_date === '' || data.end_date === null) {
      data.end_date = null;
      // An old full-document save may echo an already empty deadline.
      if (mvpBase !== undefined || !data.layout || campaignResult.rows[0].end_date != null) {
        data.campaign_lifecycle = 'ongoing';
      }
    } else if (data.end_date !== undefined) {
      data.end_date = require('./donation-policy').campaignEnd(data.end_date, data.layout ? campaignResult.rows[0].end_date : null);
    }
    const managerUpdate = data.display_manager;
    if (managerUpdate !== undefined && !data.layout?.simpleStudio) throw designError(400, 'Campaign document required');
    delete data.registration_options;

    data =
      sanitizeUpdateData(
        data
      );

    const hasColumns = Object.keys(data).length > 0;
    if (!hasColumns && privacy === undefined && location === undefined && registrationOptions === undefined && visibility === undefined) {
      throw new Error('No fields supplied');
    }
    const replacesLayout = data.layout !== undefined;
    // Lock even when the initial read has no managed fields: the first opt-in
    // may commit between that read and this full-layout replacement.
    const protectLayout = replacesLayout;
    const { updates, values } = hasColumns ? buildUpdateQuery(data) : { updates: '', values: [] };
    const assignments = updates ? [updates] : [];
    if (location !== undefined || privacy !== undefined) {
      let expression = "COALESCE(layout, '{}'::jsonb)";
      if (location === null) expression += " - 'campaignLocation'";
      else if (location !== undefined) {
        expression = `jsonb_set(${expression}, '{campaignLocation}', $${values.push(JSON.stringify(location))}::jsonb, true)`;
      }
      if (privacy !== undefined) {
        expression = `jsonb_set(${expression}, '{allowAnonymousDonations}', to_jsonb($${values.push(privacy)}::boolean), true)`;
      }
      assignments.push('layout = ' + expression);
    }
    if (visibility !== undefined) {
      const id = '$' + values.push(visibility.blockId);
      const state = '$' + values.push(visibility.visible);
      let changed = `jsonb_set(block.value, '{visible}', to_jsonb(${state}::boolean), true)`;
      if (visibility.statKey !== undefined) {
        const key = '$' + values.push(visibility.statKey);
        changed = `CASE WHEN jsonb_typeof(block.value #> '{data,items}') = 'array' THEN
          jsonb_set(block.value, '{data,items}', (
            SELECT COALESCE(jsonb_agg(CASE WHEN item.value->>'key' = ${key}
              THEN jsonb_set(item.value, '{visible}', to_jsonb(${state}::boolean), true)
              ELSE item.value END ORDER BY item.position), '[]'::jsonb)
            FROM jsonb_array_elements(block.value #> '{data,items}') WITH ORDINALITY AS item(value, position)
          )) ELSE block.value END`;
      }
      assignments.push(`blocks = CASE WHEN jsonb_typeof(blocks) = 'array' THEN (
        SELECT COALESCE(jsonb_agg(CASE WHEN block.value->>'id' = ${id}
          THEN ${changed} ELSE block.value END ORDER BY block.position), '[]'::jsonb)
        FROM jsonb_array_elements(blocks) WITH ORDINALITY AS block(value, position)
      ) ELSE blocks END`);
    }

    const transaction = registrationOptions !== undefined || protectLayout || datesSupplied || data.status === 'published' ? await db.connect() : null;
    try {
      if(transaction)await transaction.query('BEGIN');
      if (data.status === 'published') {
        await exports.lockForPublication(transaction, campaignId, { userId, entityId: campaignResult.rows[0].entity_id });
      }
      let previousLayout;
      let latest;
      if (protectLayout || datesSupplied) {
        const { rows } = await transaction.query(
          'SELECT entity_id, is_locked' + (protectLayout ? ', layout' : '') +
          (datesSupplied ? ', start_date, end_date, campaign_lifecycle' : '') +
          (mvpBase === undefined ? '' : ', updated_at, status, published_at') +
          (updateEdit === undefined ? '' : ', updates') +
          (rewardEdit === undefined ? '' : ', rewards') +
          ' FROM campaigns WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [campaignId]);
        latest = rows[0];
        if (!latest) throw new Error('Campaign not found');
        if (latest.is_locked) throw new Error('Campaign is locked');
        if (latest.entity_id !== campaignResult.rows[0].entity_id) throw new Error('Unauthorized');
        if (datesSupplied) checkCampaignDates(data, latest);
      }
      if (protectLayout) {
        previousLayout = latest.layout;
        let incomingLayout = data.layout;
        if (mvpBase !== undefined) {
          if (updateEdit && !require('node:util').isDeepStrictEqual(latest.updates ?? [], updateEdit.before)) {
            throw designError(409,'Campaign updates changed');
          }
          if (rewardEdit && !require('node:util').isDeepStrictEqual(latest.rewards ?? [], rewardEdit.before)) {
            throw designError(409, 'The MVP campaign has changed');
          }
          // The expected status is a precondition only. Never write it to the campaign.
          const eligible = expectedStatus === 'draft' ? !latest.published_at :
            ['published', 'paused', 'ended'].includes(expectedStatus) && !!latest.published_at;
          const regularMvp = doc => doc?.mvp?.id === 'gadi-mvp-v1' && doc.template === 'panorama' &&
            doc.management?.campaignKind === 'donation' && !doc.content?.stats?.archiveMetrics &&
            !doc.content?.donate?.archiveHistorical;
          if (!eligible || latest.status !== expectedStatus || latest.layout?.pageFormat === 'minimal' ||
              !regularMvp(latest.layout?.simpleStudio) || !regularMvp(data.layout.simpleStudio) ||
              new Date(latest.updated_at).getTime() !== Date.parse(mvpBase)) {
            throw designError(409, 'The MVP campaign has changed');
          }
          incomingLayout = { ...latest.layout, simpleStudio: data.layout.simpleStudio };
        }
        if (studioHeroChanges) {
          if (studioDocumentFingerprint(latest.layout?.simpleStudio) !== studioBaseFingerprint) {
            throw designError(409, 'The Studio document has changed');
          }
          incomingLayout = { ...latest.layout, simpleStudio: data.layout.simpleStudio };
          checkDesignChanges(latest.layout, incomingLayout, studioHeroChanges);
        }
        let layout = restoreManagedDesign(incomingLayout, latest.layout);
        // Only a targeted campaign settings patch can change the availability.
        if (layout || latest.layout?.allowAnonymousDonations !== undefined) {
          layout = { ...layout };
          delete layout.allowAnonymousDonations;
          if (typeof latest.layout?.allowAnonymousDonations === 'boolean') {
            layout.allowAnonymousDonations = latest.layout.allowAnonymousDonations;
          }
        }
        for (const { field, next } of studioHeroChanges ?? []) {
          const { path } = studioDesignFields.get(field);
          const parent = designParent(layout, path);
          const key = path.at(-1);
          if (next.present) parent[key] = next.value;
          else delete parent[key];
        }
        values[Object.keys(data).filter(key => data[key] !== undefined).indexOf('layout')] =
          layout !== null && typeof layout === 'object' ? JSON.stringify(layout) : layout;
      }

      const result =
        await (transaction || db).query(

          `
          UPDATE campaigns

          SET

            ${assignments.length ? assignments.join(', ') + ',' : ''}
            ${data.status === 'published' ? 'published_at = COALESCE(published_at, NOW()),' : ''}

            updated_at = NOW()

          WHERE id = $${values.length + 1}

          RETURNING *
          `,

          [

            ...values,

            campaignId

          ]

        );

      const campaign = result.rows[0];
      if (protectLayout) await displayManager.save(transaction, campaign, previousLayout, managerUpdate, userId);
      if (data.ambassadors !== undefined) {
        await syncAmbassadors(campaignId, data.ambassadors, transaction || db);
      }
      await syncRegistrationOptions(campaignId, registrationOptions, transaction);
      campaign.registration_options = await getRegistrationOptions(campaignId, transaction);
      if (studioDesignEnabled(campaign)) campaign.studio_design_enabled = true;
      if(transaction)await transaction.query('COMMIT');
      require('../dashboard/dashboard.service').invalidateDashboard(campaign.entity_id);
      return campaign;

    } catch (err) {
      if(transaction)await transaction.query('ROLLBACK');

      throw campaignWriteError(err);

    } finally { transaction?.release(); }

  };

/*
|--------------------------------------------------------------------------
| GET CAMPAIGN BY SLUG (public preview for manager)
|--------------------------------------------------------------------------
*/

exports.getCampaignBySlug =
  async ({
    userId,
    slug
  }) => {

    const result =
      await db.query(

        `
        SELECT c.*

        FROM campaigns c

        INNER JOIN user_entities ue
          ON ue.entity_id = c.entity_id

        WHERE c.slug = $1
        AND ue.user_id = $2
        AND c.deleted_at IS NULL

        LIMIT 1
        `,

        [
          slug,
          userId
        ]

      );

    const campaign = result.rows[0] || null;
    if (campaign) {
      campaign.registration_options = await getRegistrationOptions(campaign.id);
    }
    return campaign;

  };

/*
|--------------------------------------------------------------------------
| GET CAMPAIGN BY SLUG — PUBLIC (no auth required)
|--------------------------------------------------------------------------
*/

const { getDonationProvider } = require('../payment/donation-provider');

exports.getCampaignBySlugPublic = async (slug) => {
  const result = await db.query(
    `SELECT c.*, e.display_name AS entity_name, e.logo_url AS entity_logo,
            e.ga_measurement_id AS entity_ga_measurement_id,
            CASE WHEN ${SHOW_PUBLIC_AMBASSADOR_COUNT} THEN ${AMBASSADOR_COUNT} END AS ambassador_count
     FROM campaigns c
     JOIN entities e ON e.id = c.entity_id
     WHERE c.slug = $1 AND c.status = 'published' AND e.status = 'active' AND e.deleted_at IS NULL AND c.deleted_at IS NULL
       AND c.is_hidden = false AND e.is_hidden = false
     LIMIT 1`,
    [slug]
  );
  const campaign = result.rows[0] || null;
  if (campaign) {
    const studio = campaign.layout?.simpleStudio;
    if (studio?.management?.managerRevision) {
      // Legacy public consumers also read manager_name. Never change the underlying owner.
      campaign.manager_name = studio.content.campaignInfo.manager;
    }
    const contact = await displayManager.published(db, campaign);
    if (contact) campaign.manager_contact = contact;
    // Published public donation pages use the configured donation rail, independently of transaction availability.
    campaign.donation_provider = getDonationProvider().name;
    const capabilities = await require('../payment/payment-methods').safeStatus(db, campaign.entity_id);
    const available = capabilities.filter(item => item.status === 'available');
    campaign.payment_methods = available.map(item => item.method);
    campaign.payment_method_rules = available.filter(item => item.rule).map(item => item.rule);
    // internal-only fields -- SELECT c.* pulls the whole row for the
    // legitimate reason that the public detail page renders most of it,
    // but these few are never meant to leave the server
    if (studioDesignEnabled(campaign)) campaign.studio_design_enabled = true;
    delete campaign.is_locked;
    delete campaign.is_featured;
    delete campaign.deleted_by;
    delete campaign.hidden_by_entity_cascade;
    if (campaign.layout?.simpleStudio?.mvp?.id === 'gadi-mvp-v1' && Array.isArray(campaign.updates)) {
      campaign.updates = campaign.updates.filter(row => row && (row.status == null || row.status === 'published'));
    }
    // An English version that is not published never leaves the server.
    if ('content_i18n' in campaign) campaign.content_i18n = publicContentI18n(campaign.content_i18n);
    if (campaign.ambassador_count == null) delete campaign.ambassador_count;
    campaign.registration_options = await getRegistrationOptions(campaign.id);
  }
  return campaign;
};

const DISCOVER_SORT_COLUMNS = {
  popular: 'c.supporters_count',
  ending_soon: 'c.end_date',
  newest: 'c.created_at',
};

exports.discoverCampaigns = async ({ search, category, sortBy, page = 0, limit = 12 }) => {
  const where = [`c.status = 'published'`, `e.status = 'active'`, `e.deleted_at IS NULL`, `c.deleted_at IS NULL`, `c.is_hidden = false`, `e.is_hidden = false`];
  const params = [];
  let idx = 1;

  if (search) {
    where.push(`(c.title ILIKE $${idx} OR e.display_name ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx++;
  }
  if (category) {
    where.push(`c.category = $${idx++}`);
    params.push(category);
  }

  const whereStr = `WHERE ${where.join(' AND ')}`;
  const sortCol = DISCOVER_SORT_COLUMNS[sortBy] || 'c.created_at';
  const sortOrd = sortBy === 'ending_soon' ? 'ASC NULLS LAST' : 'DESC';

  // The published English title/description (migration 088), never an unpublished one.
  const english = (await hasContentI18nColumn())
    ? `, CASE WHEN c.content_i18n->'en'->>'published' = 'true' THEN c.content_i18n->'en'->'values'->>'title' END AS title_en,
         CASE WHEN c.content_i18n->'en'->>'published' = 'true' THEN c.content_i18n->'en'->'values'->>'shortDescription' END AS short_description_en`
    : '';

  const [listRes, totalRes] = await Promise.all([
    db.query(
      `SELECT
         c.id, c.entity_id, c.title, c.slug, c.short_description, c.category, c.cover_image_url, c.video_url,
         c.current_amount, c.target_amount, c.supporters_count, c.end_date, c.created_at,
         e.display_name AS entity_name, e.logo_url AS entity_logo${english}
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

/*
|--------------------------------------------------------------------------
| CHECK SLUG AVAILABILITY
|--------------------------------------------------------------------------
*/

exports.checkSlugAvailable =
  async ({
    slug,
    excludeId
  }) => {

    if (reservedCampaignPath(slug)) return false;
    const params = [slug];

    // deleted_at IS NULL (2026-09-24) — a soft-deleted campaign's slug is
    // no longer "taken"; matches the DB's own partial unique index
    // (campaigns_slug_unique_active, migration 069).
    let query =
      `SELECT 1 FROM campaigns WHERE slug = $1 AND deleted_at IS NULL`;

    if (excludeId) {
      query += ` AND id != $2`;
      params.push(excludeId);
    }

    query += ` LIMIT 1`;

    const result =
      await db.query(query, params);

    return result.rows.length === 0;

  };

/*
|--------------------------------------------------------------------------
| DELETE CAMPAIGN
|--------------------------------------------------------------------------
*/

exports.deleteCampaign =
  async ({
    userId,
    userRoleId,
    campaignId
  }) => {

    const campaignResult =
      await db.query(

        `
        SELECT entity_id, status
        FROM campaigns
        WHERE id = $1
        LIMIT 1
        `,

        [campaignId]

      );

    if (
      !campaignResult.rows.length
    ) {

      throw new Error(
        'Campaign not found'
      );

    }

    const { entity_id, status } = campaignResult.rows[0];

    const isSuperAdmin = userRoleId === 99;
    const isDraft      = status === 'draft';

    // מנהל עמותה יכול למחוק רק טיוטות. Super admin יכול למחוק הכל.
    if (!isDraft && !isSuperAdmin) {
      const err = new Error('Only super admin can delete a published campaign');
      err.status = 403;
      throw err;
    }

    const hasAccess =
      await validateOwnership(userId, entity_id);

    // Super admin עוקף ownership check
    if (!hasAccess && !isSuperAdmin) {

      throw new Error(
        'Unauthorized'
      );

    }

    await db.query(

      `
      DELETE
      FROM campaigns
      WHERE id = $1
      `,

      [campaignId]

    );

  };

/*
|--------------------------------------------------------------------------
| HIDE / UNHIDE CAMPAIGN
|--------------------------------------------------------------------------
*/

exports.setCampaignVisibility =
  async ({
    userId,
    campaignId,
    isHidden
  }) => {

    const campaignResult =
      await db.query(

        `
        SELECT entity_id, status
        FROM campaigns
        WHERE id = $1
        LIMIT 1
        `,

        [campaignId]

      );

    if (!campaignResult.rows.length) {
      throw new Error('Campaign not found');
    }

    const { entity_id, status } = campaignResult.rows[0];

    if (status === 'draft') {
      throw new Error('Cannot hide a draft campaign');
    }

    const hasAccess = await validateOwnership(userId, entity_id);
    if (!hasAccess) {
      throw new Error('Unauthorized');
    }

    await db.query(
      `UPDATE campaigns SET is_hidden = $1, hidden_by_entity_cascade = false WHERE id = $2`,
      [isHidden, campaignId]
    );

  };

// Old clients may still request deferred publication. Never enqueue or consume
// an intent, and leave historical publish_requested_at values untouched.
exports.requestPublish = async ({ userId, campaignId }) => {
  const { rows: [row] } = await db.query(
    'SELECT entity_id FROM campaigns WHERE id = $1 AND deleted_at IS NULL', [campaignId]);
  if (!row) throw new Error('Campaign not found');
  if (!await validateOwnership(userId, row.entity_id)) throw new Error('Unauthorized');
  throw new Error('Explicit publication required');
};

// Compatibility entry point: resolve an authenticated membership, never an email match.
async function myAmbassadorId(userId, campaignId) {
  const {rows}=await db.query('SELECT id FROM campaign_ambassadors WHERE campaign_id=$1 AND user_id::text=$2::text AND deleted_at IS NULL',[campaignId,userId]);
  if(rows.length!==1) throw new Error('Ambassador not found');
  return rows[0].id;
}
exports.updateMyAmbassadorRecord = async (userId,campaignId,data) =>
  require('../ambassadors/ambassadors.service').update(userId,await myAmbassadorId(userId,campaignId),data);
exports.myAmbassadorRecord = async (userId,campaignId) =>
  require('../ambassadors/ambassadors.service').getEditable(userId,await myAmbassadorId(userId,campaignId));

exports.myAmbassadorCampaigns = async (userId) => {
  const { rows } = await db.query(
    `SELECT c.id, a.id AS ambassador_id, c.title AS name, c.slug, c.cover_image_url, c.status,
            a.slug AS ambassador_slug, a.status AS ambassador_status,
            a.goal_amount AS personal_goal
     FROM campaign_ambassadors a
     JOIN campaigns c ON c.id = a.campaign_id
     WHERE a.user_id::text = $1::text AND a.deleted_at IS NULL AND c.deleted_at IS NULL
     ORDER BY c.title`,
    [userId]
  );
  return rows.map(r => ({
    id:               r.id,
    name:             r.name             || '',
    slug:             r.slug             || '',
    cover:            r.cover_image_url  ?? null,
    status:           r.status           || 'published',
    ambassadorId:     r.ambassador_id,
    ambassadorSlug:   r.ambassador_slug  || '',
    ambassadorStatus: r.ambassador_status || 'active',
    personalGoal:     r.personal_goal != null ? Number(r.personal_goal) : null,
  }));
};


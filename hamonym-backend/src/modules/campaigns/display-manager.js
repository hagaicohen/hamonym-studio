// Private data never belongs to layout (including its Studio document).
const { isDeepStrictEqual } = require('node:util');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const mail = /^[^\s@<>?&#%:"\\]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const telephone = /^\+?[\d ()-]+$/;
function fail(status = 400) {
  throw Object.assign(new Error(status === 409 ? 'Campaign manager changed. Reload before saving.' :
    status === 403 ? 'Unauthorized' : 'Invalid campaign manager'), {status});
}
function revision(layout) { return layout?.simpleStudio?.management?.managerRevision; }
function identity(layout) {
  const doc = layout?.simpleStudio;
  const info = doc?.content?.campaignInfo;
  return [doc?.management?.managerSource, info?.manager, info?.role || '', info?.photo || ''];
}
function checkLayout(layout) {
  if (typeof layout === 'string') fail();
  const doc = layout?.simpleStudio;
  for (const obj of [layout,doc,doc?.management,doc?.content,doc?.content?.campaignInfo]) {
    if (!obj) continue;
    if (Object.keys(obj).some(key => /^(display_?manager|manager_?contacts?|manager_?private|manager_?email|manager_?phone|manager_?member_?id)$/i.test(key))) fail();
  }
  const info = doc?.content?.campaignInfo;
  if (info && ['email','phone','showEmail','showPhone','memberId'].some(k => Object.hasOwn(info,k))) fail();
}

// Caller owns the campaign row lock or just inserted the campaign.
async function save(client, campaign, previous, input, userId) {
  const layout = campaign.layout;
  checkLayout(layout);
  const before = revision(previous);
  const next = revision(layout);
  if (input === undefined) {
    if (next !== before || (before && !isDeepStrictEqual(identity(previous), identity(layout)))) fail(409);
    return;
  }
  if (!input || typeof input !== 'object' || typeof next !== 'string' || !uuid.test(next)) fail();
  if (input.base !== (before ?? null) || next === before) fail(409);
  const [source,name,role,photo] = identity(layout);
  const {memberId, email, phone, showEmail, showPhone} = input;
  if (typeof name !== 'string' || !name.trim() || typeof role !== 'string' ||
      typeof photo !== 'string' || /^data:/i.test(photo) ||
      typeof showEmail !== 'boolean' || typeof showPhone !== 'boolean' ||
      typeof email !== 'string' || email.length > 254 || (email && !mail.test(email)) ||
      typeof phone !== 'string' || phone.length > 32 || (phone && (!telephone.test(phone) ||
        !/^\d{7,15}$/.test(phone.replace(/\D/g,'')))) || (showEmail && !email) || (showPhone && !phone)) fail();
  if (source === 'member') {
    if (typeof memberId !== 'string' || !/^[1-9]\d{0,18}$/.test(memberId)) fail();
  } else if (source !== 'campaign-profile' || memberId !== null) fail();
  const { rows } = await client.query(
    'SELECT u.id::text AS id, btrim(u.full_name) AS name FROM users u JOIN user_entities ue ON ue.user_id=u.id ' +
    'JOIN entities e ON e.id=ue.entity_id WHERE e.id=$1 AND e.deleted_at IS NULL AND u.is_active AND u.deleted_at IS NULL ' +
    'AND (u.id=$2 OR u.id=$3) FOR SHARE OF u,ue,e', [campaign.entity_id,userId,memberId]);
  if (!rows.some(u => u.id === String(userId))) fail(403);
  if (memberId && !rows.some(u => u.id === memberId && u.name === name)) fail(403);
  await client.query(
    'INSERT INTO campaign_display_manager (campaign_id,revision,member_id,email,phone,show_email,show_phone) ' +
    'VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (campaign_id) DO UPDATE SET ' +
    'revision=excluded.revision,member_id=excluded.member_id,email=excluded.email,phone=excluded.phone,' +
    'show_email=excluded.show_email,show_phone=excluded.show_phone',
    [campaign.id,next,memberId,email || null,phone || null,showEmail,showPhone]);
}

async function editor(db, campaign, userId) {
  const key = revision(campaign.layout);
  if (!key) return;
  const {rows:[row]} = await db.query(
    'SELECT m.member_id::text AS "memberId", m.email, m.phone, m.show_email AS "showEmail", m.show_phone AS "showPhone" ' +
    'FROM campaign_display_manager m JOIN campaigns c ON c.id=m.campaign_id JOIN user_entities ue ON ue.entity_id=c.entity_id ' +
    'JOIN users u ON u.id=ue.user_id WHERE c.id=$1 AND m.revision=$2 AND u.id=$3 AND u.is_active ' +
    'AND u.deleted_at IS NULL AND c.deleted_at IS NULL', [campaign.id,key,userId]);
  if (!row) fail(409);
  return {...row,email:row.email || '',phone:row.phone || ''};
}

async function published(db, campaign) {
  const key = revision(campaign.layout);
  if (!key) return;
  const {rows:[row]} = await db.query(
    'SELECT CASE WHEN show_email THEN email END AS email, CASE WHEN show_phone THEN phone END AS phone ' +
    'FROM campaign_display_manager WHERE campaign_id=$1 AND revision=$2', [campaign.id,key]);
  if (!row?.email && !row?.phone) return;
  return {...(row.email && {email:row.email}), ...(row.phone && {phone:row.phone})};
}
module.exports = {save, editor, published, checkLayout};

'use strict';

const db = require('../../db/db');
const { plain, storyText, renderPage, sitemap } = require('./public-html');

const filter = "c.status = 'published' AND e.status = 'active' AND c.deleted_at IS NULL AND c.is_hidden = false AND e.is_hidden = false";
const standalone = '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title></title></head><body><app-root></app-root></body></html>';
const front = () => new URL(process.env.FRONTEND_URL || 'http://localhost:4200').origin;
const campaignPath = slug => '/campaigns/' + encodeURIComponent(slug);

async function campaign(slug, ambassador) {
  const { rows } = await db.query(
    `SELECT c.slug,c.title,c.short_description,c.cover_image_url,c.layout,c.blocks,
            c.updated_at,e.display_name,e.logo_url,a.slug AS ambassador_slug,a.full_name
     FROM campaigns c JOIN entities e ON e.id=c.entity_id
     LEFT JOIN campaign_ambassadors a ON a.campaign_id=c.id AND a.slug=$2
       AND a.status='active' AND a.deleted_at IS NULL
     WHERE c.slug=$1 AND ${filter} AND ($2::text IS NULL OR a.id IS NOT NULL) LIMIT 1`, [slug, ambassador ?? null]
  );
  const row = rows[0];
  if (!row) return null;
  let body = storyText(row.layout?.simpleStudio?.content?.story);
  if (!body.length && Array.isArray(row.blocks)) {
    body = row.blocks.filter(block => block?.visible !== false).flatMap(block =>
      [block?.data?.title, block?.data?.text, block?.data?.content, block?.data?.html].map(plain)).filter(Boolean);
  }
  const path = campaignPath(row.slug);
  return {
    kind: 'campaign', path, sharePath: row.ambassador_slug ? path + '/' + encodeURIComponent(row.ambassador_slug) : path,
    title: row.full_name ? plain(row.title) + ' — ' + plain(row.full_name) : plain(row.title),
    description: plain(row.short_description) || 'תמכו בקמפיין בפלטפורמת המונים',
    image: /^https?:\/\//i.test(row.cover_image_url ?? '') ? row.cover_image_url : row.logo_url,
    organizer: plain(row.display_name), updated: row.updated_at, donation: true, body,
  };
}

async function campaigns(limit) {
  const { rows } = await db.query(
    `SELECT c.slug,c.title,c.updated_at FROM campaigns c JOIN entities e ON e.id=c.entity_id
     WHERE ${filter} ORDER BY c.updated_at DESC, c.id LIMIT $1`, [limit ?? null]
  );
  return rows.map(row => ({ path: campaignPath(row.slug), title: plain(row.title), updated: row.updated_at }));
}

async function renderCampaignMeta(slug, ambassador) {
  const page = await campaign(slug, ambassador);
  return page ? { status: 200, html: renderPage(standalone, front(), page) }
    : { status: 404, html: '<!doctype html><html lang="he"><head><title>קמפיין לא נמצא</title><meta name="robots" content="noindex"></head><body></body></html>' };
}

async function renderSitemap() {
  return sitemap(front(), [{path: '/'}, ...await campaigns()]);
}

module.exports = { campaign, campaigns, renderCampaignMeta, renderSitemap };

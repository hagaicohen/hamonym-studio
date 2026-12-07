'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createPortalSource } = require('../../hamonym-backend/src/modules/social-meta/portal-source');
const { sanitizeStoryLayout } = require('../../hamonym-backend/src/modules/campaigns/studio-rich-text');

const repository = path.resolve(__dirname, '../..');
const browser = path.join(repository, 'dist/netlify-read-only-final/browser');
const portalPrefix = '/api/local/historical-campaigns/portal';
const publicOrigin = 'https://hamonym-studio.onrender.com';
const allowedSlug = /^[a-z0-9][a-z0-9_-]{0,149}$/i;
const contentMediaRef = /^[a-f0-9]{64}\.(?:jpg|webp|png)$/;
const redirects = [];

function getPublicJson(route) {
  return new Promise((resolve, reject) => {
    const request = https.get(publicOrigin + route, {timeout: 12000}, response => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error('Public endpoint returned ' + response.statusCode));
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 2_000_000) request.destroy(new Error('Public response too large'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (error) { reject(error); }
      });
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('Public API timeout')));
    request.on('error', reject);
  });
}

function write(relative, data) {
  const file = path.join(browser, relative);
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, data);
}

function expose(route, file, data) {
  write('acceptance-data/' + file, data);
  redirects.push(route + ' /acceptance-data/' + file + ' 200');
}

function publicJson(route, file, value) {
  expose(route, file + '.json', JSON.stringify(value));
}

function pick(object, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]));
}

// The old public campaign API returns the full authoring document.
// Keep rendering data and omit contact details, donor lists and working state.
function publicPresentation(value) {
  if (Array.isArray(value)) return value.map(publicPresentation);
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && /https?:\/\/[^\s"'<>]+(?:\/object\/sign\/|\/signed\/|[?&](?:token|signature)=)|-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(value)) return '';
    return value;
  }
  const excluded = /^(?:donors|participants|ambassadors|races|comments|organization|entryWizard|access|donations|management|checkpointPreserved|readiness.*|.*(?:draft|secret|private|credential|password|token|email|phone|receipt|cardcom|signature).*)$/i;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !excluded.test(key))
    .map(([key, child]) => [key, publicPresentation(child)]));
}

const cardKeys = ['id', 'title', 'slug', 'short_description', 'category', 'cover_image_url', 'video_url',
  'current_amount', 'target_amount', 'supporters_count', 'end_date', 'created_at', 'entity_name', 'entity_logo',
  'title_en', 'short_description_en'];

async function captureCampaigns() {
  const catalogue = await getPublicJson('/api/campaigns/discover?limit=100');
  const cards = [];
  for (const row of catalogue.campaigns ?? []) {
    if (!allowedSlug.test(row.slug) || row.slug.toLowerCase().startsWith('hamonym-checkout-test-')) continue;
    const detail = await getPublicJson('/api/campaigns/public/' + encodeURIComponent(row.slug));
    if (detail.slug !== row.slug || detail.id !== row.id || detail.status !== 'published' || detail.is_hidden || detail.deleted_at) continue;
    const card = publicPresentation(pick(row, cardKeys));
    const campaign = publicPresentation(pick(detail, [...cardKeys, 'status', 'entity_id', 'funding_type', 'start_date',
      'hero_type', 'hero_layout', 'hero_text_style', 'show_entity_name', 'show_logo', 'show_hero_title',
      'show_hero_subtitle', 'campaign_logo_url', 'hero_logo_position', 'campaign_lifecycle', 'layout',
      'sponsors', 'updates', 'blocks', 'rewards_enabled', 'rewards']));
    Object.assign(campaign, {
      allow_custom_amount: false, enable_suggested_amounts: false, allow_monthly_donation: false,
      suggested_amounts: [], monthly_amounts: [], registration_options: []
    });
    sanitizeStoryLayout(campaign.layout);
    publicJson('/api/campaigns/public/' + row.slug, 'campaigns/' + row.slug, campaign);
    cards.push(card);
  }
  return cards;
}

function verifyArchive(portal) {
  assert.equal(portal.archiveList().length, 23, 'Expected the 23 approved public campaigns');
  const gitTree = execFileSync('git', ['ls-tree', '-rz', 'HEAD', 'assets/portal-public-angular'], {
    cwd: repository, encoding: 'utf8'
  }).split('\0').filter(Boolean);
  assert.equal(gitTree.length, 391, 'Expected the reviewed 391 public archive files');
  for (const entry of gitTree) {
    const [meta, source] = entry.split('\t');
    const relative = '/portal/' + source.slice('assets/portal-public-angular/'.length);
    assert.ok(portal.archiveAsset(relative), 'Archive asset outside the public release: ' + relative);
    const bytes = fs.readFileSync(path.join(browser, relative.slice(1)));
    const hash = crypto.createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    assert.equal(hash, meta.split(' ')[2], 'Archive asset differs from the reviewed commit: ' + relative);
  }
}

async function pack() {
  const portal = createPortalSource(path.join(__dirname, 'local'));
  verifyArchive(portal);
  const home = portal.home();
  publicJson(portalPrefix + '/home', 'portal/home', home);
  if (contentMediaRef.test(home.hero?.image ?? '')) {
    const hero = portal.hero(home.hero.image);
    assert.ok(hero, 'Published HERO asset missing');
    expose(portalPrefix + '/home/hero/' + home.hero.image, 'portal/hero/' + home.hero.image, hero.bytes);
  }
  const cards = portal.publicNewsCards();
  publicJson(portalPrefix + '/content/public', 'portal/news', cards);
  const docs = [];
  for (const item of portal.newsList()) {
    const slug = decodeURIComponent(item.path.slice('/news/'.length));
    if (slug.startsWith('help-') || !/^[\p{L}\p{N}_-]{1,150}$/u.test(slug)) continue;
    const document = portal.publicNews(slug);
    if (!document) continue;
    const file = crypto.createHash('sha256').update(slug).digest('hex');
    publicJson(portalPrefix + '/content/public/' + encodeURIComponent(slug), 'portal/news/' + file, document);
    docs.push(document);
  }
  const media = new Set(JSON.stringify([cards, docs]).match(/\b[a-f0-9]{64}\.(?:jpg|webp|png)\b/g) ?? []);
  for (const ref of media) {
    const asset = portal.publicNewsAsset(ref);
    if (asset) expose(portalPrefix + '/content/public/media/' + ref, 'portal/media/' + ref, asset.bytes);
  }

  let active = [];
  try { active = await captureCampaigns(); }
  catch (error) { console.warn('Public active campaign snapshot unavailable: ' + error.message); }
  publicJson('/api/campaigns/discover', 'campaigns/index', {campaigns: active, total: active.length, page: 0, limit: 100});

  const shell = fs.readFileSync(path.join(browser, 'index.html'), 'utf8');
  write('index.html', shell.replace(/<script\b[^>]*src="https:\/\/accounts\.google\.com\/gsi\/client"[^>]*><\/script>/i, '')
    .replace('</head>', '<meta name="robots" content="noindex, nofollow, noarchive">\n</head>'));
  write('404.html', '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Not available</title><p>Not available in this read-only preview.</p></html>');
  redirects.push('/api/* /404.html 404!', '/auth/* /404.html 404!', '/portal/archive-pages/* /404.html 404',
    '/portal/archive-covers/* /404.html 404', '/* /index.html 200');
  write('_redirects', redirects.join('\n') + '\n');
  write('_headers', [
    '/*',
    '  X-Robots-Tag: noindex, nofollow, noarchive',
    '  X-Content-Type-Options: nosniff',
    "  Content-Security-Policy: default-src 'self'; script-src 'self'; script-src-attr 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; media-src 'self' https: blob:; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com; connect-src 'self'; form-action 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    ''
  ].join('\n'));
  write('robots.txt', 'User-agent: *\nAllow: /\n');
  console.log('Netlify read-only bundle: 391 verified archive files, 23 historical campaigns, ' + active.length + ' active snapshots.');
}

pack().catch(error => { console.error(error.message); process.exitCode = 1; });

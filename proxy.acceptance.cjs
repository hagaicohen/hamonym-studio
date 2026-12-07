'use strict';

const path = require('node:path');
const {publishedStaticPath,archivePathFromRequest} = require('./tools/hist11a/portal-public-assets.cjs');
const publishedSettings = path.join(__dirname,'tools/hist11a/local/portal-home-settings.json');
const api = 'https://hamonym-studio.onrender.com';
const legalLocal = process.env.HAMONYM_LEGAL_LOCAL_REVIEW === '1';
const localPortalPublish = process.env.HAMONYM_LOCAL_PORTAL_PUBLISH === '1';
const enableReadOnlyReview = process.env.HAMONYM_ACCEPTANCE_READ_ONLY === '1';
const deny = () => false;
const readOnly = request => request.method === 'GET' || request.method === 'HEAD';

const routes = {
  login: /^\/auth\/login$/,
  account: /^\/(?:auth\/me\/picture|api\/entities\/(?:my|my-partners))$/,
  admin: /^\/api\/platform\/(?:dashboard(?:\/overview)?|notifications-count|activity|roles|partners|category-suggestions|(?:organizations|campaigns|users)(?:\/[a-zA-Z0-9-]{1,80})?)$/,
  campaigns: /^\/api\/campaigns\/(?:discover|my|my-ambassador-campaigns|[a-f0-9-]{36}(?:\/my-ambassador-record)?)$/,
  donations: /^\/api\/donations\/my$/,
  finance: /^\/api\/platform\/(?:billing-ops\/(?:periods|runs|statements(?:\/[a-f0-9-]{36})?)|collection-ops\/(?:overview|needs-attention|system-activity|history|report\/preview))$/,
  archive: /^\/api\/platform\/archive\/(?:campaigns(?:\/[a-f0-9-]{36}(?:\/preview(?:\/[a-f0-9-]{36}\/(?:media|v2-media)\/(?:hero|logo|gallery|video|partner_logo)\/\d{1,5})?)?)?|v2\/campaigns\/[a-f0-9-]{36}\/draft)$/,
};

function campaignSlugRead(path) {
  const match = /^\/api\/campaigns\/(?:public|slug)\/([^/]+)$/.exec(path)
    ?? /^\/api\/donations\/campaign\/([^/]+)\/(?:reward-counts|donors|live)$/.exec(path);
  if (!match || match[1].length > 1800) return false;
  try {
    // The persisted slug is case-sensitive. Validate the decoded segment and forward it unchanged.
    return /^[\p{L}\p{N}-]{1,150}$/u.test(decodeURIComponent(match[1]));
  } catch {
    return false;
  }
}

function reviewBypass(request) {
  if (!enableReadOnlyReview || !request.url?.startsWith('/') || request.url.startsWith('//')) return false;
  const path = request.url.split('?', 1)[0];
  if (request.method === 'POST' && routes.login.test(path) && path === request.url) return undefined;
  if (readOnly(request) && (campaignSlugRead(path) ||
      Object.values(routes).some(route => route !== routes.login && route.test(path)))) return undefined;
  return false;
}

module.exports = [
  ...(legalLocal ? [{ context: ['/api/legal-review', '/api/legal-review/**', '/api/donations', '/api/donations/**', '/api/recurring', '/api/recurring/**', '/auth', '/auth/**'], target: 'http://127.0.0.1:3000' }] : []),
  {
    // The loopback catalogue server authorizes private reads and local edits.
    context: ['/api/local/historical-campaigns', '/api/local/historical-campaigns/**'],
    target: 'http://127.0.0.1:4201',
    bypass: request => {
      const path = request.url?.split('?', 1)[0] ?? '';
      const view = /^\/api\/local\/historical-campaigns(?:\/[a-z0-9-]+\/(?:preview|launch-preview|hero|media\/[a-f0-9]{64}\.(?:jpg|png|webp|mp4|webm)))?$/;
      const portal = /^\/api\/local\/historical-campaigns\/portal(?:\/(?:sample|\d+(?:\/cover)?|home(?:\/hero\/[a-f0-9]{64}\.(?:jpg|png|webp))?|private-preview|settings\/(?:history|draft(?:\/(?:bundle|hero\/[a-f0-9]{64}\.(?:jpg|png|webp)))?)))?$/;
      const localPatch = /^\/api\/local\/historical-campaigns(?:\/portal\/settings\/draft|\/local-\d+-(?:batch|template(?:-r2)?)\/preview)?$/;
      const localPost = /^\/api\/local\/historical-campaigns\/portal\/settings\/draft\/(?:hero|restore)$/;
      if (!enableReadOnlyReview) return false;
      const content = /^\/api\/local\/historical-campaigns\/portal\/content\/(?:public|admin)(?:\/(?:media(?:\/[a-f0-9]{64}\.(?:jpg|png|webp))?|[a-zA-Z0-9%-]{1,1200}))?$/;
      if (content.test(path) && path === request.url &&
          (request.method === 'GET' || request.method === 'POST' && /\/admin(?:\/media)?$/.test(path))) return undefined;
      if (readOnly(request) && (view.test(path) || portal.test(path))) return undefined;
      if (path !== request.url) return false;
      if (request.method === 'PATCH' && localPatch.test(path)) return undefined;
      if (request.method === 'POST' && localPortalPublish && path === '/api/local/historical-campaigns/portal/settings/publish') return undefined;
      if (request.method === 'POST' && localPost.test(path)) return undefined;
      return false;
    },
  },
  {
    context: ['/api', '/api/**', '/auth', '/auth/**'],
    target: api,
    changeOrigin: true,
    configure(proxy) {
      proxy.on('proxyRes', (response, request) => {
        const path = (request.url ?? '').split('?', 1)[0];
        if (routes.archive.test(path) && /\/(?:media|v2-media)\//.test(path)) {
          process.stdout.write(`[archive-media] ${request.method} ${path} ${response.statusCode} ${response.headers['content-type'] ?? '-'}\n`);
        }
      });
    },
    bypass: enableReadOnlyReview ? reviewBypass : deny,
  },
  {
    // Gate approved archive files before Vite reads their Angular asset paths.
    context: ['^/'],
    target: 'http://127.0.0.1:4201',
    bypass: request => {
      const url = request.url;
      if (!url) return false;
      let pathname;
      try { pathname = decodeURIComponent(new URL(url,'http://localhost').pathname).replace(/\\/g,'/'); }
      catch { return false; }
      const asset = archivePathFromRequest(path.posix.normalize(pathname));
      if (asset === null) return url;
      return asset && enableReadOnlyReview && readOnly(request) &&
        publishedStaticPath(asset,publishedSettings) ? url : false;
    },
  },
];

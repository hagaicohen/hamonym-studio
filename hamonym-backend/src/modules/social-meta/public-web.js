'use strict';

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { escape, plain, renderPage, sitemap } = require('./public-html');

const portalApi = '/api/local/historical-campaigns/portal';
const segment = /^[\p{L}\p{N}_-]{1,150}$/u;

function createPublicWeb({ root, origin, portal, active, preview = false }) {
  origin = new URL(origin).origin;
  const router = express.Router();
  const shell = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  if (!/<app-root><\/app-root>/i.test(shell)) throw new Error('Public web root must contain the Angular shell');

  const archivePages = () => portal.archiveList().map(card => ({ path: card.storyPath, title: card.title }));
  const noindex = res => res.set('X-Robots-Tag', 'noindex, nofollow');
  const missing = res => noindex(res).sendStatus(404);
  const show = (res, page) => {
    if (!page) return missing(res);
    if (preview) noindex(res);
    res.type('html').send(renderPage(shell, origin, page));
  };
  const asset = (res, file) => file
    ? res.type(file.mime).set('X-Content-Type-Options', 'nosniff').send(file.bytes) : missing(res);

  router.get('/robots.txt', (_req, res) => res.type('text').send(
    'User-agent: *\nAllow: /\n\nSitemap: ' + origin + '/sitemap.xml\n'
  ));
  router.get('/sitemap.xml', async (_req, res) => {
    const pages = [{path: '/'}, {path: '/campaigns/discover'}, ...await active.campaigns(), ...archivePages(), ...portal.newsList()];
    res.type('application/xml').send(sitemap(origin, [...new Map(pages.map(page => [page.path,page])).values()]));
  });
  router.get(portalApi + '/home', (_req, res) => res.json(portal.home()));
  router.get(portalApi + '/home/hero/:ref', (req, res) => asset(res, portal.hero(req.params.ref)));
  router.get(portalApi + '/content/public/media/:ref', (req, res) => asset(res, portal.publicNewsAsset(req.params.ref)));
  router.get(portalApi + '/content/public', (_req, res) => res.json(portal.publicNewsCards()));
  router.get(portalApi + '/content/public/:slug', (req, res) => {
    const doc = portal.publicNews(req.params.slug);
    return doc ? res.json(doc) : missing(res);
  });
  router.get('/campaign/:legacy', (req, res) => {
    const destination = portal.legacy(req.path);
    return destination ? res.redirect(301, origin + destination) : missing(res);
  });
  router.get('/archive/:id', (req, res) => show(res, portal.archiveDetail(req.params.id)));
  router.get('/news/:slug', (req, res) => show(res, portal.newsDetail(req.params.slug)));

  router.get(['/', '/campaigns/discover'], async (req, res) => {
    const home = req.path === '/';
    const settings = home ? portal.home() : null;
    const hero = settings?.hero?.visible === false ? null : settings?.hero;
    const support = settings?.sections?.find(section => section.id === 'support' && section.visible);
    const heading = home ? plain(hero?.title) || 'המונים' : 'גילוי קמפיינים';
    const image = hero?.image && hero.image !== 'default' && hero.image !== 'none' ? portalApi + '/home/hero/' + encodeURIComponent(hero.image) : '';
    return show(res, {
      kind: 'home', path: req.path, title: heading, image,
      description: plain(hero?.description) || 'המונים — קמפיינים לגיוס תרומות ויוזמות חברתיות.',
      body: support ? [plain(support.title), plain(support.description)].filter(Boolean) : [],
      links: [...await active.campaigns(24), ...archivePages(), ...portal.newsList()],
    });
  });

  router.get(['/campaigns/:slug', '/campaigns/:slug/:alias'], async (req, res, next) => {
    const { slug, alias } = req.params;
    const privateSegments = new Set(['dashboard','settings','success','payment','donation','donate','receipt',
      'checkout','preview','edit','classic','studio','simple-studio','create','donations','donors','ambassadors','registration','registrations','reports',
      'updates','rewards','sponsors','visibility','ambassador-studio']);
    if (!segment.test(slug) || privateSegments.has(alias) || privateSegments.has(slug)) return next();
    if (alias && !segment.test(alias)) return next();
    return show(res, await active.campaign(slug, alias === 'view' ? undefined : alias));
  });

  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let normalized;
    try { normalized = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, '/')); }
    catch { return missing(res); }
    if (!/^\/portal\/archive-(?:pages|covers)(?:\/|$)/i.test(normalized)) return next();
    const file = portal.archiveAsset(normalized);
    return file ? res.sendFile(file) : missing(res);
  });
  const serve = express.static(root, { index: false, redirect: false, dotfiles: 'deny', setHeaders(res, file) {
    if (file.endsWith('.html')) noindex(res);
  } });
  router.use((req, res, next) => {
    if (/^\/(?:api|auth)(?:\/|$)/i.test(req.path)) return next();
    return serve(req, res, next);
  });
  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' || /^\/(?:api|auth)(?:\/|$)/i.test(req.path)) return next();
    if (path.extname(req.path) || /^\/portal\/archive-/i.test(req.path)) return missing(res);
    return noindex(res).type('html').send(shell.replace(/<\/head>/i, '<meta name="robots" content="noindex,nofollow"></head>'));
  });
  router.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    return noindex(res).status(err.status === 400 ? 400 : 503).type('html').send('<h1>' + escape('הדף אינו זמין כרגע') + '</h1>');
  });
  return router;
}

module.exports = { createPublicWeb };

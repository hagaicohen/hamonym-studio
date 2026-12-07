const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { gzipSync, gunzipSync } = require('node:zlib');
const { createServer } = require('../../../tools/hist11a/catalog-server.cjs');
const { readyArchiveCards } = require('../../../tools/hist11a/portal-public-assets.cjs');
const { createPortalSettings } = require('../../../tools/hist11a/portal-settings.cjs');
const requireAuth = require('../middleware/require-auth');
const { safeErrorMeta } = require('../middleware/safe-log');
const { permitted, publicRead, enabled } = require('../middleware/sandbox-access');

const storagePrefix = enabled() ? 'sandbox' : 'production';
const storageKey = storagePrefix + '/portal-state-v1.json.gz';
const safePath = /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:json|webp|png|jpg)$/;
const maxBytes = 40 * 1024 * 1024;

async function collect(directory, relative = '') {
  const result = [];
  for (const file of await fs.readdir(path.join(directory, relative), { withFileTypes: true })) {
    const key = relative + file.name;
    if (file.isDirectory()) result.push(...await collect(directory, key + '/'));
    else if (file.isFile() && safePath.test(key)) {
      result.push([key, (await fs.readFile(path.join(directory, key))).toString('base64')]);
    }
  }
  return result;
}

async function restore(bucket, directory) {
  const { data, error } = await bucket.download(storageKey, {}, { signal: AbortSignal.timeout(8000) });
  if (error) {
    const { data: objects, error: listingError } = await bucket.list(storagePrefix, { search: 'portal-state-v1.json.gz' }, { signal: AbortSignal.timeout(8000) });
    if (listingError || objects.some(object => object.name === 'portal-state-v1.json.gz')) throw error;
    const historical = readyArchiveCards().map(({ id }) => ({ id, selected: true, accent: null, includeInBundle: true }));
    const initial = { ...createPortalSettings(directory).read(), historical, historicalHomeCount: historical.length };
    if (enabled()) {
      const { newsStrip, contentRelease } = require('./sandbox-portal-news.json');
      initial.newsStrip = newsStrip;
      initial.contentRelease = contentRelease;
      const rows = Object.entries(contentRelease).map(([id, { revision, document }]) => {
        const { publishedAt, ...draft } = document;
        return { id, revision, publicRevision: revision, public: document, draft,
          createdAt: publishedAt, updatedAt: publishedAt, archived: false };
      });
      const contentDirectory = path.join(directory, 'content');
      await fs.mkdir(contentDirectory, { recursive: true });
      await fs.writeFile(path.join(contentDirectory, 'portal-content.json'), JSON.stringify(rows));
    }
    await fs.writeFile(path.join(directory, 'portal-home-settings.json'), JSON.stringify(initial));
    return;
  }
  const payload = Buffer.from(await data.arrayBuffer());
  for (const [key, value] of JSON.parse(gunzipSync(payload, { maxOutputLength: maxBytes }).toString('utf8'))) {
    if (!safePath.test(key) || typeof value !== 'string') throw new Error('Invalid portal storage snapshot');
    const file = path.join(directory, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, Buffer.from(value, 'base64'), { mode: 0o600 });
  }
}

async function initialize() {
  const bucket = require('../lib/supabase').storage.from('campaign-archive-media');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'hamonym-sandbox-portal-'));
  await restore(bucket, directory);

  const verify = authorization => new Promise(resolve => {
    const request = { headers: { authorization } };
    requireAuth(request, {
      status(status) { return { json: () => resolve(status) }; },
    }, () => {
      // The same live account check is also enforced before entering this router.
      resolve(request.user.isSuperAdmin && (!enabled() || permitted(request.authEmail)) ? 200 : 403);
    });
  });
  const handler = createServer(verify, directory, {
    publicationEnabled: true,
    useApprovedCatalogue: true,
    requestOrigin: process.env.FRONTEND_URL,
  }).listeners('request')[0];

  let pending = Promise.resolve();
  let unavailable = false;
  return (req, res) => {
    pending = pending.then(() => new Promise(resolve => {
      if (res.destroyed || res.writableEnded) return resolve();
      res.once('finish', resolve);
      res.once('close', resolve);
      if (unavailable) return res.sendStatus(503);
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        const writeHead = res.writeHead;
        const end = res.end;
        let pendingHead;
        res.writeHead = function (...args) {
          pendingHead = args;
          return this;
        };
        res.end = function (...args) {
          res.writeHead = writeHead;
          res.end = end;
          void (async () => {
            try {
              if ((pendingHead?.[0] ?? res.statusCode) < 400) {
                const payload = Buffer.from(JSON.stringify(await collect(directory)));
                if (payload.length > maxBytes) throw new Error('Portal snapshot is too large');
                const { error } = await bucket.upload(storageKey, gzipSync(payload), {
                  upsert: true, contentType: 'application/gzip', cacheControl: '0',
                });
                if (error) throw error;
              }
              if (pendingHead) writeHead.apply(res, pendingHead);
              end.apply(res, args);
            } catch (error) {
              console.error('[portal] snapshot write failed', safeErrorMeta(error));
              unavailable = true;
              res.sendStatus(503);
            }
          })();
          return this;
        };
      }
      Promise.resolve(handler(req, res)).catch(() => {
        if (!res.headersSent) res.sendStatus(503);
        else res.end();
      });
    }));
  };
}

let initialized;

function sandboxPortal(req, res, next) {
  if (!req.path.startsWith('/api/local/historical-campaigns')) return next();
  const serve = () => {
    initialized ??= initialize().catch(error => {
      initialized = undefined;
      console.error('[portal] initialization failed', safeErrorMeta(error));
      return null;
    });
    return initialized.then(handler => {
      if (res.destroyed || res.writableEnded) return;
      return handler ? handler(req, res) : res.sendStatus(503);
    });
  };
  if (publicRead(req)) return serve();
  const serveAsAdmin = () => req.user?.isSuperAdmin ? serve() : res.sendStatus(403);
  return req.user ? serveAsAdmin() : requireAuth(req, res, serveAsAdmin);
}

module.exports = { sandboxPortal };

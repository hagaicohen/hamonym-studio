'use strict';

const { readFileSync } = require('node:fs');
const { registerDraftRoutes } = require('./v2/draft-routes.cjs');
const { Router, json } = require('express');
const { Pool } = require('pg');
const requireAuth = require('../../middleware/require-auth');
const requireSuperAdmin = require('../../middleware/require-super-admin');
const { createArchiveService } = require('./service');
const { openArchiveAsset } = require('./media');
const { readHist07Preview } = require('./hist07-preview.cjs');

function createArchivePreviewRouter(env) {
  const storage = new URL(env.SUPABASE_URL);
  if (storage.protocol !== 'https:' || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Archive private storage configuration is incomplete');
  }
  const streamAsset = openArchiveAsset({ baseUrl: storage, key: env.SUPABASE_SERVICE_ROLE_KEY });
  const pool = new Pool({
    host: env.DB_HOST, port: env.DB_PORT, database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD,
    ssl: { ca: readFileSync(env.HAM_ARCHIVE_DB_CA_FILE), rejectUnauthorized: true },
    max: 3, connectionTimeoutMillis: 10000, statement_timeout: 5000,
  });
  const archive = createArchiveService({
    async connect() {
      const client = await pool.connect();
      return {
        query: (sql, values) => client.query(sql === 'BEGIN' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : sql, values),
        release: () => client.release(),
      };
    },
  });
  const router = Router();
  router.use((_request, response, next) => {
    response.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  const protect = (handler) => [requireAuth, requireSuperAdmin, async (request, response, next) => {
    try { await handler(request, response); }
    catch (error) {
      if (error.status >= 400 && error.status < 500 && !response.headersSent) {
        return response.sendStatus(error.status);
      }
      next(error);
    }
  }];
  if (env.HAM_ARCHIVE_V2_DRAFTS_ENABLED === 'true') {
    const {saveV2Draft} = createArchiveService(pool);
    registerDraftRoutes(router, {readV2Draft: archive.readV2Draft, saveV2Draft}, requireAuth, requireSuperAdmin, json);
  }
  router.get('/campaigns/:id/preview', ...protect(async (request, response) => {
    if (request.query.variant === 'hist10a') {
      if (env.HAM_ARCHIVE_V2_DRAFTS_ENABLED !== 'true') return response.sendStatus(404);
      return response.json(await archive.previewV2(request.params.id,request.query.revisionId,request.user));
    }
    if (request.query.variant === 'hist07') {
      return response.json(await readHist07Preview(archive,request.params.id));
    }
    response.json(await archive.preview(request.params.id, undefined, { draftOnly: true }));
  }));
  router.get('/campaigns/:id/preview/:revision/media/:role/:ordinal', ...protect(async (request, response) => {
    const { id, revision, role, ordinal } = request.params;
    const ref = await archive.previewMedia(id, revision, role, ordinal, { draftOnly: true });
    if (!ref.startsWith('archive/' + id.toLowerCase() + '/')) return response.sendStatus(404);
    await streamAsset(ref, request.headers.range, response);
  }));
  return router;
}

module.exports = { createArchivePreviewRouter };

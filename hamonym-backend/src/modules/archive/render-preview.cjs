'use strict';

const { readFileSync } = require('node:fs');
const { registerDraftRoutes } = require('./v2/draft-routes.cjs');
const { Router, json, raw } = require('express');
const { createHash } = require('node:crypto');
const { validateMediaUpdates } = require('./v2/private-media.cjs');
const { Pool } = require('pg');
const requireAuth = require('../../middleware/require-auth');
const requireSuperAdmin = require('../../middleware/require-super-admin');
const { createArchiveService } = require('./service');
const { openArchiveAsset } = require('./media');
const { fail } = require('./model');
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
    const verifyPrivateObject = async (ref) => {
      const path = ref.split('/').map(encodeURIComponent).join('/');
      const url = new URL('/storage/v1/object/authenticated/campaign-archive-media/' + path, storage);
      const key = env.SUPABASE_SERVICE_ROLE_KEY;
      const response = await fetch(url, {method:'HEAD', redirect:'error', signal:AbortSignal.timeout(8000),
        headers:{apikey:key, Authorization:'Bearer '+key}});
      const size = Number(response.headers.get('content-length'));
      const types = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',avif:'image/avif',mp4:'video/mp4',webm:'video/webm'};
      if (!response.ok || !Number.isSafeInteger(size) || size <= 0 || size > 25*1024*1024 ||
          response.headers.get('content-type') !== types[ref.split('.').at(-1)]) fail(422,'Private archive media unavailable');
    };
    const {saveV2Draft, createV2Draft} = createArchiveService(pool,{verifyPrivateObject});
    registerDraftRoutes(router, {readV2Draft: archive.readV2Draft, saveV2Draft, createV2Draft}, requireAuth, requireSuperAdmin, json);
    router.post('/v2/campaigns/:id/draft/media-object', requireAuth, requireSuperAdmin,
      raw({type:'application/octet-stream',limit:25*1024*1024}), ...protect(async (request,response) => {
        const draft=await archive.readV2Draft(request.params.id,request.user);
        if (draft.archiveDocumentFormat!==2 || draft.draftRevisionId!==request.query.revisionId) return response.sendStatus(409);
        const bytes=request.body;
        if (!Buffer.isBuffer(bytes) || bytes.length<12) return response.sendStatus(422);
        const digest=createHash('sha256').update(bytes).digest('hex');
        const format=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? ['png','image/png'] :
          bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')) ? ['jpg','image/jpeg'] :
          bytes.toString('ascii',4,8)==='ftyp' ? ['mp4','video/mp4'] :
          bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' ? ['webp','image/webp'] : null;
        if (!format || request.query.sha256!==digest) return response.sendStatus(422);
        const [extension,mime]=format;
        const ref='archive/'+draft.id+'/'+digest+'.'+extension;
        let evidence;
        try { evidence=decodeURIComponent(request.get('X-Archive-Rights-Evidence') ?? ''); }
        catch { return response.sendStatus(422); }
        validateMediaUpdates([{handle:request.query.handle,source:request.query.source,
          assetRef:ref,decision:'approved',evidence}],draft.id,draft.document,draft.historical?.partners);
        const url=new URL('/storage/v1/object/campaign-archive-media/'+ref,storage);
        const key=env.SUPABASE_SERVICE_ROLE_KEY;
        await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
          headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':mime,'x-upsert':'false'},body:bytes});
        // A retry can encounter the same content-addressed object. The private HEAD validates either outcome.
        await verifyPrivateObject(ref);
        response.status(201).json({assetRef:ref});
      }));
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
  router.get('/campaigns/:id/preview/:revision/v2-media/:role/:ordinal', ...protect(async (request, response) => {
    if (env.HAM_ARCHIVE_V2_DRAFTS_ENABLED !== 'true') return response.sendStatus(404);
    const {id, revision, role, ordinal} = request.params;
    if (!['video','gallery'].includes(role) || !/^99\d{3}$/.test(ordinal)) return response.sendStatus(404);
    const ref = await archive.previewV2(id,revision,request.user,{role,ordinal:Number(ordinal)});
    if (!ref.startsWith('archive/' + id.toLowerCase() + '/')) return response.sendStatus(404);
    await streamAsset(ref,request.headers.range,response);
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

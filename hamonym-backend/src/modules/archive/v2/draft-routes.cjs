'use strict';

const { randomUUID } = require('node:crypto');
const { ArchiveContractError } = require('./errors.cjs');
const { MAX_BYTES } = require('./json-value.cjs');

function registerDraftRoutes(router, archive, requireAuth, requireSuperAdmin, json) {
  const handle = (operation, status) => async (req, res, next) => {
    try {
      const result = await operation(req);
      res.status(typeof status === 'function' ? status(result) : status).json(result);
    }
    catch (error) {
      if (error instanceof ArchiveContractError) {
        return res.status(error.status).json({error:error.message,code:error.code,issues:error.issues});
      }
      if (error.status >= 400 && error.status < 500) return res.status(error.status).json({error:error.message});
      if (error.code === '23505' || error.code === '40001') return res.status(409).json({error:'Archive conflict'});
      next(error);
    }
  };
  const privateResponse = (_req,res,next) => {
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    next();
  };
  const guard = [privateResponse,requireAuth,requireSuperAdmin];
  const parse = json({limit:MAX_BYTES+4096});
  const parseDraft = (req,res,next) => parse(req,res,error => {
    if (error?.status === 413) return res.status(413).json({error:'Archive draft too large'});
    if (error?.status >= 400 && error.status < 500) return res.status(error.status).json({error:'Invalid archive JSON'});
    next(error);
  });
  const path = '/v2/campaigns/:id/draft';
  router.post('/v2/campaigns',...guard,parseDraft,handle(
    req=>archive.createV2Draft(req.body,req.user,randomUUID()),result=>result.created ? 201 : 200));
  router.get(path,...guard,handle(req=>archive.readV2Draft(req.params.id,req.user),200));
  router.put(path,...guard,parseDraft,handle(req=>archive.saveV2Draft(
    req.params.id,req.body,req.user,randomUUID(),req.get('Idempotency-Key')),201));
  router.patch(path+'/media',...guard,parseDraft,handle(req=>archive.saveV2Draft(
    req.params.id,req.body,req.user,randomUUID(),req.get('Idempotency-Key'),true),200));
}

module.exports = { registerDraftRoutes };

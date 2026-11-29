'use strict';

const {archiveId} = require('./hist07-hutim.json');
const write = new Set(['POST','PUT','PATCH','DELETE']);
const business = /^\/(?:donations|registrations|recurring)(?:\/|$)|^\/campaigns\/[^/]+\/ambassadors(?:\/|$)/i;

function archiveIdentity(value) {
  if (typeof value !== 'string') return false;
  const key = value.trim().toLowerCase();
  return key.startsWith('archive:') || key === 'hist07-jerusalem' || key === archiveId;
}

function preventArchiveBusinessActions(req,res,next) {
  if (!write.has(req.method) || !business.test(req.path)) return next();
  let pathId;
  if (/^\/(?:campaigns|recurring)\//i.test(req.path)) {
    try { pathId = decodeURIComponent(req.path.split('/')[2]); }
    catch { return res.status(400).json({error:'Invalid campaign identifier'}); }
  }
  if ([pathId,req.body?.campaignId,req.body?.campaign_id,req.body?.campaignSlug].some(archiveIdentity)) {
    return res.status(403).json({error:'Archive is read only',code:'ARCHIVE_READ_ONLY'});
  }
  next();
}

module.exports = {preventArchiveBusinessActions};

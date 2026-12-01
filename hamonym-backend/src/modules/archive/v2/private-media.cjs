'use strict';

const {createHash} = require('node:crypto');
const {invalid} = require('./errors.cjs');

function sourceHandle(source) {
  return createHash('sha256').update(source.origin + source.pathname).digest('hex').slice(0,24);
}

function approvedEmbed(source) {
  return !source.search && !source.hash && !source.port &&
    ((source.hostname === 'player.vimeo.com' && /^\/video\/\d{1,20}$/.test(source.pathname)) ||
     (['www.youtube.com','www.youtube-nocookie.com'].includes(source.hostname) && /^\/embed\/[\w-]{11}$/.test(source.pathname)));
}

function validateMediaUpdates(value, archiveId, document, partners = []) {
  if (!Array.isArray(value) || value.length > 100) invalid('/media','invalid-media-updates');
  const handles = new Set(JSON.stringify(document).match(/hamonymmedia:[a-z0-9-]+/g) ?? []);
  const partnerHandles = new Set(partners.map(partner=>partner.handle));
  for (const handle of partnerHandles) handles.add(handle);
  const seen = new Set();
  return value.map((item,index) => {
    const path = '/media/' + index;
    const keys = ['handle','source','assetRef','decision','evidence'];
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        Object.keys(item).some(key => !keys.includes(key)) || !handles.has(item.handle) ||
        seen.has(item.handle) || !['approved','denied'].includes(item.decision) ||
        typeof item.evidence !== 'string' || !item.evidence.trim() || item.evidence.length > 500 ||
        typeof item.source !== 'string' || item.source.length > 2048) invalid(path,'invalid-preview-media-decision');
    let source;
    try { source = new URL(item.source); } catch { invalid(path + '/source','invalid-media-source'); }
    if (source.protocol !== 'https:' || source.username || source.password || source.search || source.hash ||
        source.port || !['hero','asset'].some(type => item.handle === 'hamonymmedia:' + type + '-' + sourceHandle(source))) {
      invalid(path + '/source','media-source-handle-mismatch');
    }
    if (item.decision === 'approved') {
      if (partnerHandles.has(item.handle) && !/\.(?:jpe?g|png|webp|avif)$/.test(item.assetRef ?? '')) {
        invalid(path + '/assetRef','partner-logo-must-be-image');
      }
      if (item.assetRef == null) {
        if (!approvedEmbed(source)) invalid(path + '/assetRef','missing-private-object');
      } else if (typeof item.assetRef !== 'string' || !item.assetRef.startsWith('archive/' + archiveId + '/') ||
          !/^[a-f0-9]{64}\.(?:jpe?g|png|webp|avif|mp4|webm)$/.test(item.assetRef.split('/').at(-1)) ||
          item.assetRef.split('/').length !== 3) {
        invalid(path + '/assetRef','invalid-private-object');
      }
    }
    seen.add(item.handle);
    return {handle:item.handle,source:source.href,assetRef:item.decision === 'approved' ? item.assetRef ?? null : null,
      decision:item.decision,evidence:item.evidence.trim()};
  });
}

function mergeMedia(previous, updates) {
  const entries = new Map(previous.map(item => [item.handle,item]));
  for (const item of updates) entries.set(item.handle,item);
  return [...entries.values()].sort((a,b) => a.handle.localeCompare(b.handle,'en'));
}

module.exports = {sourceHandle, approvedEmbed, validateMediaUpdates, mergeMedia};

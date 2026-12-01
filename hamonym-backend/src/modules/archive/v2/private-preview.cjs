'use strict';

const {createHash} = require('node:crypto');

function projectPrivateV2({archiveId, revisionId, design, media, approvedMetrics, decisions = [], mediaLookup, partners = [], donors = []}) {
  const handles = new Set(JSON.stringify(design).match(/hamonymmedia:[a-z0-9-]+/g) ?? []);
  for (const partner of partners) handles.add(partner.handle);
  const bindings = {};
  const approvedEmbeds = {};
  const privateMedia = [];
  const candidates = new Map();
  for (const row of media) {
    if (!row.source_reference || row.rights_status !== 'approved' ||
        !['hero', 'logo', 'gallery', 'video', 'partner_logo'].includes(row.role) ||
        !Number.isSafeInteger(row.ordinal) || row.ordinal < 0) continue;
    let source;
    try { source = new URL(row.source_reference); } catch { continue; }
    if (source.protocol !== 'https:' || source.username || source.password) continue;
    const digest = createHash('sha256').update(source.origin + source.pathname).digest('hex').slice(0, 24);
    for (const handle of [`hamonymmedia:hero-${digest}`, `hamonymmedia:asset-${digest}`]) {
      if (!handles.has(handle)) continue;
      if (candidates.has(handle)) candidates.set(handle, null);
      else candidates.set(handle, row);
    }
  }
  for (const [handle, row] of candidates) {
    if (!row) continue;
    const source = new URL(row.source_reference);
    if (!row.asset_ref && ['hero', 'video'].includes(row.role) &&
        !source.search && !source.hash && !source.port &&
        ((source.hostname === 'player.vimeo.com' && /^\/video\/\d{1,20}$/.test(source.pathname)) ||
          (['www.youtube.com', 'www.youtube-nocookie.com'].includes(source.hostname) &&
            /^\/embed\/[\w-]{11}$/.test(source.pathname)))) {
      approvedEmbeds[handle] = source.href;
      continue;
    }
    if (!row.asset_ref?.startsWith('archive/' + archiveId + '/') ||
        !/^archive\/[a-z0-9/_-]+\.(?:jpe?g|png|webp|avif|mp4|webm)$/i.test(row.asset_ref)) continue;
    const {role, ordinal} = row;
    bindings[handle] = {role, ordinal, reviewStatus: 'approved'};
    if (!privateMedia.some(item => item.role === role && item.ordinal === ordinal)) {
      privateMedia.push({role, ordinal, url: `/api/platform/archive/campaigns/${archiveId}/preview/${revisionId}/media/${role}/${ordinal}`});
    }
  }
  // Separate namespace for new private-only approvals. Existing public approvals retain their original URLs.
  for (const [index, item] of decisions.entries()) {
    if (!handles.has(item.handle)) continue;
    delete bindings[item.handle];
    delete approvedEmbeds[item.handle];
    if (item.decision !== 'approved') continue;
    if (item.assetRef == null) {
      approvedEmbeds[item.handle] = item.source;
      continue;
    }
    const role = /\.(mp4|webm)$/.test(item.assetRef) ? 'video' : 'gallery';
    const ordinal = 99000 + index;
    bindings[item.handle] = {role, ordinal, reviewStatus:'approved', reviewedForPrivatePreview:true};
    privateMedia.push({role, ordinal,
      url:`/api/platform/archive/campaigns/${archiveId}/preview/${revisionId}/v2-media/${role}/${ordinal}`});
    if (mediaLookup && mediaLookup.role === role && mediaLookup.ordinal === ordinal) mediaLookup.assetRef = item.assetRef;
  }
  const allowedAssets = privateMedia.filter(asset => Object.values(bindings).some(binding =>
    binding.role === asset.role && binding.ordinal === asset.ordinal &&
    Boolean(binding.reviewedForPrivatePreview) === asset.url.includes('/v2-media/')));
  return {
    kind: 'archive', id: 'archive:' + archiveId, status: 'ended', canonical: null,
    title: design.content.hero.title, excerpt: null, organizations: [], approvedMetrics,
    presentation: {template: design.template, content: {hero: {subtitle: ''}, story: {blocks: []}}, media: [], privateMedia:allowedAssets},
    convertedPreview: {unified: true, reviewStatus: 'approved', bindings, approvedEmbeds, document: design,
      rewards: design.content.rewards?.items ?? [],
      historicalDonors: mediaLookup ? [] : donors.map(({displayName,amount,currency})=>({displayName,amount,currency})),
      partners:partners.filter(item=>Object.hasOwn(bindings,item.handle))},
  };
}

module.exports = {projectPrivateV2};

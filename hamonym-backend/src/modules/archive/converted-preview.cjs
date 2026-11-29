'use strict';

const pilot = require('./converted-preview-pilot.json');

function convertedPreview(id, media, routes) {
  if (id !== pilot.archiveId) return undefined;
  const bindings = {};
  for (const [handle, binding] of Object.entries(pilot.bindings)) {
    const matches = media.filter(row => row.role === binding.role
      && ['approved','pending'].includes(row.rights_status)
      && new RegExp('^archive/'+id+'/'+binding.sha256+'\\.(?:jpe?g|png|webp|avif)$').test(row.asset_ref));
    if (matches.length !== 1) continue;
    const [row] = matches;
    const route = routes.find(asset => asset.role === row.role && asset.ordinal === row.ordinal);
    if (route) bindings[handle] = {role:route.role,ordinal:route.ordinal,reviewStatus:row.rights_status};
  }
  return { document:pilot.document, bindings, reviewStatus:'pending' };
}

module.exports = { convertedPreview };

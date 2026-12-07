'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const manifest = require('../../src/app/modules/onboarding/pages/portal-home/portal-public-archive.json');

const packageDirectory = path.resolve(__dirname,'../../assets/portal-public-angular');
const safeName = /^[a-z0-9_-]+\.(?:webp|avif|mp4|webm)$/;
const approvedPaths = new Map();

function indexArchive() {
  const ready = [];
  for (const card of manifest.campaigns) {
    const slug = /^\/archive\/(\d+)$/.exec(card.storyPath)?.[1];
    if (slug !== card.id || !card.approvalReference || !safeName.test(card.cover?.file ?? '')) continue;
    const pageDirectory = path.join(packageDirectory,'archive-pages',slug);
    try {
      const page = JSON.parse(fs.readFileSync(path.join(pageDirectory,'page.json'),'utf8'));
      const inventory = JSON.parse(fs.readFileSync(path.join(pageDirectory,'media-manifest.json'),'utf8'));
      if (page.approvalReference !== card.approvalReference || inventory.id !== card.id ||
          !fs.statSync(path.join(packageDirectory,'archive-covers',card.cover.file)).isFile()) continue;
      const names = new Set(inventory.files.map(item=>item.file));
      if (page.media.some(asset=>!names.has(asset.file)) || names.size !== inventory.files.length ||
          !inventory.files.every(item=>{
            if (!safeName.test(item.file)) return false;
            const bytes = fs.readFileSync(path.join(pageDirectory,item.file));
            return bytes.length === item.bytes && createHash('sha256').update(bytes).digest('hex') === item.sha256;
          })) continue;
      ready.push(card);
      for (const name of ['page.json','media-manifest.json',...names]) approvedPaths.set('/portal/archive-pages/'+slug+'/'+name,new Set([card.id]));
      const cover = '/portal/archive-covers/'+card.cover.file;
      const coverIds = approvedPaths.get(cover) ?? new Set();
      coverIds.add(card.id);
      approvedPaths.set(cover,coverIds);
    } catch(error) {
      if (error.code && error.code !== 'ENOENT') throw error;
    }
  }
  return ready;
}
const ready = indexArchive();

function readyArchiveCards() { return ready; }

function publishedStaticPath(url, settingsPath) {
  const pathname = url?.split('?',1)[0];
  const ids = approvedPaths.get(pathname);
  if (!ids) return false;
  try {
    const settings = JSON.parse(fs.readFileSync(settingsPath,'utf8'));
    return settings.historical.some(row=>row.includeInBundle === true && ids.has(row.id)) ? url : false;
  } catch { return false; }
}

function archivePathFromRequest(pathname) {
  if (/^\/portal\/archive-(?:pages|covers)(?:\/|$)/i.test(pathname)) return pathname;
  // Angular's asset middleware runs before the Vite proxy and rewrites asset URLs to /@fs/.
  if (pathname.startsWith('/@fs/')) {
    const relative = path.relative(packageDirectory,pathname.slice('/@fs/'.length));
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
      return '/portal/'+relative.split(path.sep).join('/');
    }
  }
  return /\/(?:portal-public-angular|r\d+-public-release-candidate)(?:\/|$)/i.test(pathname) ? false : null;
}

module.exports = {readyArchiveCards,publishedStaticPath,archivePathFromRequest};

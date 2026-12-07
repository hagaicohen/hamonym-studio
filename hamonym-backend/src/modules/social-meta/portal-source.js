'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readyArchiveCards, publishedStaticPath } = require('../../../../tools/hist11a/portal-public-assets.cjs');
const { createPortalSettings } = require('../../../../tools/hist11a/portal-settings.cjs');
const { createPortalContent } = require('../../../../tools/hist11a/portal-content.cjs');
const { plain, storyText } = require('./public-html');
const catalogue = require('../../../../tools/hist11a/catalog.json');
const archiveDirectory = path.resolve(__dirname, '../../../../assets/portal-public-angular');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

function oldPath(input) {
  try {
    const pathname = decodeURIComponent(input).normalize('NFC').replace(/\/+$/, '');
    return /^\/campaign\/[^/\\?#\u0000-\u001f]+$/.test(pathname) ? pathname : null;
  } catch { return null; }
}

function createPortalSource(directory) {
  const settingsPath = path.join(directory, 'portal-home-settings.json');
  const settings = createPortalSettings(directory);
  const contentDirectory = path.join(directory, 'content');
  const media = createPortalSettings(contentDirectory);
  const content = createPortalContent(contentDirectory, media, () => settings.releaseState().content);
  const archives = readyArchiveCards();
  const old = new Map();
  const readyIds = new Set(archives.map(card => card.id));
  const supplemental = readJson(path.join(directory, 'reviewed-source.json'), []);
  for (const row of [...catalogue.campaigns, ...supplemental]) {
    if (!readyIds.has(row.id)) continue;
    if (!row.originalUrl) continue;
    const url = new URL(row.originalUrl);
    const alias = oldPath(url.pathname);
    if (!alias || !['hamonym.com', 'www.hamonym.com'].includes(url.hostname)) continue;
    old.set(alias, old.has(alias) && old.get(alias) !== row.id ? null : row.id);
  }

  function archiveList() {
    const visible = new Set((readJson(settingsPath, {}).historical ?? [])
      .filter(row => row.includeInBundle === true).map(row => row.id));
    return archives.filter(card => visible.has(card.id));
  }

  function archiveDetail(id) {
    const card = archiveList().find(item => item.id === id);
    if (!card) return null;
    const page = readJson(path.join(archiveDirectory, 'archive-pages', id, 'page.json'), null);
    if (page?.approvalReference !== card.approvalReference) return null;
    return {
      kind: 'archive', path: card.storyPath, title: card.title, organizer: card.organizer,
      description: plain(card.description), image: '/portal/archive-covers/' + card.cover.file,
      body: storyText(page.studio?.document?.content?.story),
    };
  }

  function newsDetail(slug) {
    const doc = content.publicDetail(slug);
    if (!doc) return null;
    return {
      kind: 'news', path: '/news/' + encodeURIComponent(doc.slug), title: plain(doc.title),
      description: plain(doc.summary), updated: doc.publishedAt,
      image: doc.cover ? '/api/local/historical-campaigns/portal/content/public/media/' + encodeURIComponent(doc.cover) : '',
      body: [...storyText(doc.storyNodes), ...(doc.blocks ?? []).flatMap(block => [plain(block.title), plain(block.text)])],
    };
  }

  return {
    archiveList, archiveDetail, newsDetail,
    // Public detail is the authority even for published stories omitted from the home strip.
    newsList: () => content.publicDocuments().map(doc => ({ title: plain(doc.title), path: '/news/' + encodeURIComponent(doc.slug), updated: doc.publishedAt })),
    home: () => settings.publicSettings(archives),
    publicNewsCards: () => content.publicList(),
    publicNews: slug => content.publicDetail(slug),
    publicNewsAsset: ref => content.publicAsset(ref),
    hero: ref => settings.publicSettings(archives).hero?.image === ref ? settings.readHero(ref) : null,
    archiveAsset: pathname => publishedStaticPath(pathname, settingsPath)
      ? path.join(archiveDirectory, pathname.slice('/portal/'.length)) : null,
    legacy: pathname => {
      const id = old.get(oldPath(pathname));
      return id ? archiveDetail(id)?.path ?? null : null;
    },
  };
}

module.exports = { createPortalSource };

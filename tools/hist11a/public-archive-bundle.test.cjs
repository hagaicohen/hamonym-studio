'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const catalog = require('../../src/app/shared/config/category-catalog.json');
const manifest = require('../../src/app/modules/onboarding/pages/portal-home/portal-public-archive.json');

test('public archive bundle contains only approved card fields and compressed local covers', () => {
  const ids = new Set(catalog.map(row=>row.id));
  const color = /^#[0-9a-f]{6}$/i;
  const cardFields = [
    'id','approvalReference','title','organizer','description','category','accent','studioAccent',
    'raised','target','comparable','supporters','storyPath','cover',
  ].sort();
  assert.deepEqual(Object.keys(manifest).sort(), ['campaigns','categoryAccents','defaultAccent','historicalVisible','version']);
  assert.equal(manifest.version,1);
  assert.equal(typeof manifest.historicalVisible,'boolean');
  assert.match(manifest.defaultAccent,color);
  for (const [id,value] of Object.entries(manifest.categoryAccents)) {
    assert.ok(ids.has(id));
    assert.match(value,color);
  }
  assert.equal(new Set(manifest.campaigns.map(card=>card.id)).size,manifest.campaigns.length);
  const assets = path.resolve(__dirname,'../../assets/portal-public-angular/archive-covers');
  for (const card of manifest.campaigns) {
    assert.deepEqual(Object.keys(card).sort(),cardFields);
    assert.match(card.id,/^\d+$/);
    assert.match(card.approvalReference,/^[\w.-]+$/);
    assert.ok(card.title.trim().length > 0);
    assert.ok(card.category === null || ids.has(card.category));
    for (const accent of [card.accent,card.studioAccent]) if (accent !== null) assert.match(accent,color);
    for (const metric of [card.raised,card.target]) {
      if (metric === null) continue;
      assert.deepEqual(Object.keys(metric).sort(),['currency','value']);
      assert.match(metric.value,/^\d+(?:\.\d+)?$/);
      if (metric.currency !== null) assert.match(metric.currency,/^[A-Z]{3}$/);
    }
    if (card.storyPath !== null) assert.match(card.storyPath,/^\/archive\/[a-z0-9-]+$/);
    if (card.cover !== null) {
      assert.deepEqual(Object.keys(card.cover).sort(),['file','height','width']);
      assert.match(card.cover.file,/^[a-z0-9_-]+\.(?:webp|avif)$/);
      for (const size of [card.cover.width,card.cover.height]) assert.ok(Number.isInteger(size) && size > 0);
      const bytes = fs.readFileSync(path.join(assets,card.cover.file));
      assert.ok(bytes.length < 120 * 1024);
      if (card.cover.file.endsWith('.webp')) {
        assert.equal(bytes.toString('ascii',0,4),'RIFF');
        assert.equal(bytes.toString('ascii',8,12),'WEBP');
      } else {
        assert.equal(bytes.toString('ascii',4,8),'ftyp');
        assert.equal(bytes.toString('ascii',8,12),'avif');
      }
    }
  }
  if (fs.existsSync(assets)) {
    assert.deepEqual(fs.readdirSync(assets).sort(), [
      ...new Set(manifest.campaigns.flatMap(card=>card.cover ? [card.cover.file] : [])),
    ].sort());
  }
});

test('local archive pages match a public approval and contain only declared local media', () => {
  const root = path.resolve(__dirname,'../../assets/portal-public-angular/archive-pages');
  const pages = manifest.campaigns.filter(card => card.storyPath);
  const slugs = pages.map(card => card.storyPath.slice('/archive/'.length));
  assert.equal(new Set(slugs).size,slugs.length);
  if (fs.existsSync(root)) assert.deepEqual(fs.readdirSync(root).sort(),[...slugs].sort());
  for (const [index,card] of pages.entries()) {
    const folder = path.join(root,slugs[index]);
    const page = JSON.parse(fs.readFileSync(path.join(folder,'page.json'),'utf8'));
    assert.equal(page.version,1);
    assert.equal(page.approvalReference,card.approvalReference);
    assert.ok(Object.keys(page).every(key => ['version','approvalReference','studio','metrics','media','embeds','attributes'].includes(key)));
    assert.ok(Object.keys(page.studio).every(key => ['document','bindings','rewards','historicalSupportAmounts','partners'].includes(key)));
    const files = new Set(['page.json']);
    for (const asset of page.media) {
      assert.match(asset.file,/^[a-z0-9_-]+\.(?:webp|avif|mp4|webm)$/);
      files.add(asset.file);
    }
    const mediaManifest = path.join(folder,'media-manifest.json');
    if (fs.existsSync(mediaManifest)) {
      const inventory = JSON.parse(fs.readFileSync(mediaManifest,'utf8'));
      assert.equal(inventory.version,1);
      assert.equal(inventory.id,card.id);
      if (card.cover) files.add(card.cover.file);
      assert.deepEqual(inventory.files.map(asset => asset.file).sort(),
        [...files].filter(file => file !== 'page.json').sort());
      files.add('media-manifest.json');
    }
    assert.deepEqual(fs.readdirSync(folder).sort(),[...files].sort());
    for (const binding of Object.values(page.studio.bindings)) {
      assert.equal(binding.reviewStatus,'approved');
      assert.equal(binding.reviewedForPrivatePreview,undefined);
    }
  }
});

test('approved Angular archive assets are served only for campaigns in the published selection', t => {
  const os = require('node:os');
  const {archivePathFromRequest,readyArchiveCards,publishedStaticPath} = require('./portal-public-assets.cjs');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'portal-archive-gate-'));
  const settings = path.join(directory,'published.json');
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  assert.equal(readyArchiveCards().length,23);
  const [chosen,unselected] = readyArchiveCards();
  const page = '/portal/archive-pages/'+chosen.id+'/page.json';
  const cover = '/portal/archive-covers/'+chosen.cover.file;
  assert.equal(publishedStaticPath(page,settings),false);
  fs.writeFileSync(settings,JSON.stringify({historical:[{id:chosen.id,selected:true}]}));
  assert.equal(publishedStaticPath(page,settings),false);
  fs.writeFileSync(settings,JSON.stringify({historical:[{id:chosen.id,includeInBundle:true}]}));
  const rewritten = logicalPath => '/@fs/'+path.resolve(
    __dirname,'../../assets/portal-public-angular',logicalPath.slice('/portal/'.length),
  ).split(path.sep).join('/');
  assert.equal(publishedStaticPath(archivePathFromRequest(rewritten(page)),settings),page);
  assert.equal(publishedStaticPath(archivePathFromRequest(rewritten(cover)),settings),cover);
  const unselectedPage = '/portal/archive-pages/'+unselected.id+'/page.json';
  assert.equal(publishedStaticPath(archivePathFromRequest(rewritten(unselectedPage)),settings),false);
  assert.equal(archivePathFromRequest('/@fs/C:/other/r134-public-release-candidate/public/portal/archive-pages/1018/page.json'),false);
  assert.equal(publishedStaticPath(page,settings),page);
  assert.equal(publishedStaticPath(cover,settings),cover);
  assert.equal(publishedStaticPath('/portal/archive-pages/'+unselected.id+'/page.json',settings),false);
  assert.equal(publishedStaticPath('/portal/archive-pages/'+chosen.id+'/private.json',settings),false);
});

test('the 23 approved campaigns pass the managed publication gate together', t => {
  const os = require('node:os');
  const {createPortalSettings} = require('./portal-settings.cjs');
  const {readyArchiveCards} = require('./portal-public-assets.cjs');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'portal-archive-release-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const portal = createPortalSettings(directory,{previewLimit:192});
  const cards = readyArchiveCards();
  const selected = cards.map(({id})=>({id,selected:true,accent:null}));
  assert.equal(portal.saveDraft({...portal.read(true),historical:selected}).status,200);
  assert.deepEqual(portal.publicSettings(cards).publicArchiveIds,[]);
  const result = portal.publish({expectedDraftRevision:1,expectedPublishedRevision:0,confirmed:true,usePortalSelection:true},
    new Set(cards.map(card=>card.id)));
  assert.equal(result.status,200);
  assert.deepEqual(portal.publicSettings(cards).publicArchiveIds,selected.map(row=>row.id));
});

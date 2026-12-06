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
  const assets = path.resolve(__dirname,'../../public/portal/archive-covers');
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
  const root = path.resolve(__dirname,'../../public/portal/archive-pages');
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

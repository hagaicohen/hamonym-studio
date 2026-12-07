'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createPublicWeb} = require('../../hamonym-backend/src/modules/social-meta/public-web');
const {storyText} = require('../../hamonym-backend/src/modules/social-meta/public-html');

test('HTTP SEO, public content, approved redirects and noindex', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hamonym-seo-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<html><head><title>Shell</title></head><body><app-root></app-root><script src="/main.js"></script></body></html>');
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  const page = (kind, id, title, body) => ({ kind, path: '/' + kind + '/' + id, title, description: 'Summary',
    image: '/cover.webp', body: [body], donation: kind === 'campaign' });
  const campaign = {...page('campaign', 'active', 'Active campaign', 'Published story'), path: '/campaigns/active'};
  const archive = page('archive', '1', 'Historic campaign', 'Historical story');
  const news = page('news', 'update', 'Portal article', 'Article body');
  const origin = 'https://hamonym.example';
  const portal = {
    home: () => ({hero:{title:'Home heading'}}),
    archiveList: () => [{storyPath: archive.path, title: archive.title}],
    archiveDetail: id => id === '1' ? archive : null,
    newsList: () => [news],
    newsDetail: slug => slug === 'update' ? news : null,
    legacy: url => url === '/campaign/approved/' ? archive.path : null,
    archiveAsset: () => null,
  };
  const active = {
    campaigns: async () => [campaign],
    campaign: async (id, ambassador) => id !== 'active' ? null : ambassador === 'ambassador'
      ? {...campaign, title: 'Active ? Ambassador', sharePath: campaign.path + '/ambassador'}
      : ambassador ? null : campaign,
  };
  const app = express();
  app.use(createPublicWeb({root, origin, portal, active}));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening',resolve));
  t.after(() => {server.closeAllConnections();server.close();});
  const get = (route, options = {}) => fetch('http://127.0.0.1:' + server.address().port + route, options);

  const home = await (await get('/')).text();
  assert.match(home, /Home heading/);
  assert.match(home, /<a href="\/archive\/1"/);
  assert.match(home, /<a href="\/news\/update"/);
  for (const agent of ['WhatsApp','Mozilla/5.0']) {
    const response = await get('/campaigns/active/view?utm_source=test', {headers:{'User-Agent':agent}});
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /og:title[^>]+Active campaign/);
    assert.match(html, /og:image[^>]+https:\/\/hamonym.example\/cover.webp/);
    assert.match(html, /canonical" href="https:\/\/hamonym.example\/campaigns\/active"/);
    assert.match(html, /<p>Published story<\/p>/);
    assert.match(html, /DonateAction/);
    assert.match(html, /main\.js/);
  }
  const ambassador = await (await get('/campaigns/active/ambassador')).text();
  assert.match(ambassador, /og:url[^>]+\/active\/ambassador/);
  const history = await (await get('/archive/1')).text();
  assert.match(history, /Historical story/);
  assert.doesNotMatch(history, /DonateAction/);
  const article = await (await get('/news/update')).text();
  assert.match(article, /Article body/);
  assert.match(article, /"@type":"Article"/);
  const xml = await (await get('/sitemap.xml')).text();
  for (const target of [campaign.path, archive.path, news.path]) assert.ok(xml.includes(origin + target));
  assert.doesNotMatch(xml, /preview|receipt|dashboard/);
  assert.match(await (await get('/robots.txt')).text(), /Sitemap: https:\/\/hamonym.example\/sitemap.xml/);
  const redirect = await get('/campaign/approved/', {redirect:'manual'});
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), origin + archive.path);
  for (const route of ['/campaign/unapproved/', '/archive/unknown', '/news/draft', '/campaigns/draft', '/portal/archive-pages/private/page.json']) {
    const response = await get(route);
    assert.equal(response.status, 404);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
  }
  for (const route of ['/platform/campaigns','/archive-preview/example','/campaigns/active/success','/receipts/1','/mock-payment']) {
    const response = await get(route);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
    assert.doesNotMatch(await response.text(), /Published story/);
  }
  assert.deepEqual(storyText({blocks:[{type:'container',children:[{type:'text',value:'<p>Visible</p><script>ignored</script>'}]}]}), ['Visible']);
});

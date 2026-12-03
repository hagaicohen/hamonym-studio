'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { test } = require('node:test');
const { outcome, createServer } = require('./catalog-server.cjs');
const catalog = require('./catalog.json');

const money = (value, currency = 'ILS') => ({value, currency, unit: 'money'});
const subscriptions = value => ({value, currency: null, unit: 'subscriptions'});
const result = (target, raised, extra = {}) => outcome({target, raised, verified: true, ended: true, ...extra});

test('outcomes compare exact values and refuse mixed or unverified evidence', () => {
  assert.equal(result(money('100'), money('99.99999999999999999')), 'failed');
  assert.equal(result(money('100'), money('100.0')), 'success');
  assert.equal(result(money('100'), money('100', 'USD')), 'unknown');
  assert.equal(result(money('100'), subscriptions('100')), 'unknown');
  assert.equal(result(subscriptions('2500'), subscriptions('2554')), 'success');
  assert.equal(result(money('100'), null), 'unknown');
  assert.equal(result(money('100'), money('100'), {conflict: true, sourceOutcome: 'success'}), 'unknown');
  assert.equal(result(money('100'), money('100'), {verified: false}), 'unknown');
  assert.equal(result(null, null, {sourceOutcome: 'success'}), 'success');
});

test('source inventory is accounted for and exact pilot IDs are preserved', () => {
  const all = [...catalog.campaigns, ...catalog.exclusions];
  assert.equal(all.length, catalog.located);
  assert.equal(new Set(all.map(row => row.id)).size, all.length);
  const urls = catalog.campaigns.map(row => decodeURIComponent(new URL(row.originalUrl).pathname).replace(/\/$/, '').toLowerCase());
  assert.equal(new Set(urls).size, urls.length);
  assert.deepEqual(Object.fromEntries(catalog.campaigns.filter(row => row.archiveId).map(row => [row.id, row.archiveId])), {
    608: '119dd4a8-78a2-419e-b0e7-774cdd244f04',
    2144: 'd7bcb559-749c-4f1e-96ce-6098942e3ec1',
    4405: 'd50b10b3-6cc4-4abc-922c-d0ef7a2fefc1',
  });
});

test('only a server-verified Super Admin can read the local manifest', async t => {
  const server = createServer(async token => ({
    'Bearer invalid': 401, 'Bearer regular': 403, 'Bearer admin': 200,
  })[token] ?? 503);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const url = base + '/api/local/historical-campaigns';
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, {headers: {Authorization: 'Bearer invalid'}})).status, 401);
  assert.equal((await fetch(url, {headers: {Authorization: 'Bearer regular'}})).status, 403);
  assert.equal((await fetch(url, {headers: {Authorization: 'Bearer admin', Origin: 'https://other.example'}})).status, 403);
  assert.equal((await fetch(base + '/catalog.json')).status, 404);
  const local = url + '/local-25/preview';
  assert.equal((await fetch(local)).status, 401);
  assert.equal((await fetch(local, {headers: {Authorization: 'Bearer regular'}})).status, 403);
  const preview = await fetch(local, {headers: {Authorization: 'Bearer admin'}});
  if (fs.existsSync(path.join(__dirname, 'local/drafts/25.json'))) {
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).convertedPreview.unified, true);
  } else assert.equal(preview.status, 404);
  assert.equal((await fetch(url, {method:'POST', headers: {Authorization: 'Bearer admin'}})).status, 405);
  const response = await fetch(url, {headers: {Authorization: 'Bearer admin', Origin: 'http://localhost:4200'}});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const catalogResult = await response.json();
  assert.equal(catalogResult.rows.length + Object.values(catalogResult.excluded).reduce((sum, count) => sum + count, 0), catalog.located);
  const hero = url + '/d50b10b3-6cc4-4abc-922c-d0ef7a2fefc1/hero';
  assert.equal((await fetch(hero)).status, 401);
  const facts = await fetch(hero, {headers: {Authorization: 'Bearer admin'}});
  assert.equal(facts.status, 200);
  assert.deepEqual(Object.keys(await facts.json()), ['manager', 'location', 'category', 'title', 'summary', 'organizer', 'hero']);
});

test('decisions, manual metadata and outcomes persist atomically and reject stale writes', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hist11-admin-'));
  const server = createServer(async token => token === 'Bearer admin' ? 200 : 403, directory);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(path.join(directory, 'admin-state.json'), {force: true});
    fs.rmSync(path.join(directory, 'metadata-enrichment.json'), {force: true});
    const recovery = path.join(directory,'recovery');
    if (fs.existsSync(recovery)) {
      for (const name of ['remote-import-checkpoint.json', 'remote-verified-bindings.json',
        'remote-preflight.json', 'card-image-remote-receipts.json']) fs.rmSync(path.join(recovery,name),{force:true});
      fs.rmdirSync(recovery);
    }
    fs.rmdirSync(directory);
  });
  const url = `http://127.0.0.1:${server.address().port}/api/local/historical-campaigns`;
  const headers = {Authorization: 'Bearer admin', 'Content-Type': 'application/json'};
  const list = async () => (await (await fetch(url, {headers})).json()).rows;
  const patch = (commands, auth = headers) => fetch(url, {
    method: 'PATCH', headers: auth, body: JSON.stringify({commands}),
  });
  const [first, second] = await list();
  assert.equal(first.planned, false);
  assert.equal((await patch([{id: first.id, revision: 0, planned: true}], {...headers, Authorization: 'Bearer regular'})).status, 403);
  assert.equal((await patch([
    {id: first.id, revision: 0, planned: true},
    {id: second.id, revision: 1, planned: true},
  ])).status, 409);
  assert.equal((await list())[0].planned, false);
  assert.equal((await patch([{id: first.id, revision: 0, fields: {category: 'fake-category'}}])).status, 422);
  assert.equal((await patch([{id: first.id, revision: 0, planned: true,
    outcome: 'failed', fields: {title: 'כותרת מתוקנת'}}])).status, 200);
  const next = (await list())[0];
  assert.equal(next.metadata.title.sourceValue, first.metadata.title.sourceValue);
  assert.equal(next.metadata.title.manualValue, 'כותרת מתוקנת');
  assert.equal(next.metadata.title.history.length, 1);
  assert.equal(next.outcome, 'failed');
  assert.equal(next.suggestedOutcome, first.outcome);
  assert.equal(next.planned, true);
  fs.writeFileSync(path.join(directory, 'metadata-enrichment.json'), JSON.stringify({
    [first.id]: {title: {proposal: 'הצעת מקור מעודכנת', confidence: 'medium'}},
  }));
  const enriched = (await list())[0];
  assert.equal(enriched.metadata.title.manualValue, 'כותרת מתוקנת');
  assert.equal(enriched.metadata.title.proposal, 'הצעת מקור מעודכנת');
  assert.equal(enriched.planned, true);
  assert.equal(enriched.revision, next.revision);
  assert.equal((await list())[1].planned, false);
  const target = (await list()).find(row=>!row.archiveId);
  const remoteId = '9a81db1e-d027-47d5-81c2-a5553bb963c4';
  const recovery = path.join(directory,'recovery');
  fs.mkdirSync(recovery);
  fs.writeFileSync(path.join(recovery,'remote-import-checkpoint.json'),JSON.stringify({rows:{
    [target.id]:{state:'verified',remoteId},
    [first.id]:{state:'verified',remoteId},
  }}));
  const linked = await list();
  assert.equal(linked.find(row=>row.id===target.id).previewId,remoteId);
  assert.equal(linked[0].archiveId,first.archiveId);
  assert.equal(linked[0].planned,true);
  const images = [1,2].map(id => ({source:'https://hamonym.com/' + id + '.jpg',
    remoteHandle:'hamonymmedia:asset-' + id, role:'story', binaryVerified:true}));
  fs.writeFileSync(path.join(recovery,'remote-preflight.json'), JSON.stringify({batches:[
    {drafts:[{sourceId:target.id, assets:images}]},
  ]}));
  fs.writeFileSync(path.join(recovery,'remote-verified-bindings.json'),JSON.stringify({
    [target.id]:{handles:images.map(image=>image.remoteHandle),cover:false},
  }));
  fs.writeFileSync(path.join(recovery,'card-image-remote-receipts.json'),JSON.stringify({
    [target.id]:{status:'verified',handle:images[0].remoteHandle,source:images[0].source},
  }));
  const chosen = (await list()).find(row=>row.id===target.id);
  assert.equal(chosen.hasCardImage,true);
  assert.equal(chosen.cardHandle,images[0].remoteHandle);
  assert.equal(chosen.imageOptions.length,2);
  assert.equal((await patch([{id:target.id,revision:chosen.revision,fields:{image:images[1].source}}])).status,200);
  const manual = (await list()).find(row=>row.id===target.id);
  assert.equal(manual.cardHandle,images[1].remoteHandle);
  assert.equal(manual.planned,chosen.planned);
  assert.equal((await patch([{id:target.id,revision:manual.revision,fields:{image:''}}])).status,200);
  assert.equal((await list()).find(row=>row.id===target.id).hasCardImage,false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, 'admin-state.json'), 'utf8'))[first.id].fields,
    {title: 'כותרת מתוקנת'});
});

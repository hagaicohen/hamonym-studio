'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { test } = require('node:test');
const { outcome, createServer, privatePortalAccent } = require('./catalog-server.cjs');
const catalogPath = path.join(__dirname,'catalog.json');
const catalog = fs.existsSync(catalogPath) ? JSON.parse(fs.readFileSync(catalogPath,'utf8')) : null;
const catalogTest = catalog ? test : test.skip;

const money = (value, currency = 'ILS') => ({value, currency, unit: 'money'});
const subscriptions = value => ({value, currency: null, unit: 'subscriptions'});
const result = (target, raised, extra = {}) => outcome({target, raised, verified: true, ended: true, ...extra});

test('private portal colors preserve Studio selections and inherit the draft palette for automatic designs', () => {
  const settings = {defaultAccent:'#556677',categories:[{id:'health',accent:'#334455'}]};
  const manual = {convertedPreview:{document:{theme:{primary:'#223344'}}}};
  const automatic = {...manual,portalColorEditable:true};
  assert.equal(privatePortalAccent(manual,{accent:'#112233'},'health',settings),'#223344');
  assert.equal(privatePortalAccent(automatic,{accent:'#112233'},'health',settings),'#112233');
  assert.equal(privatePortalAccent(automatic,{accent:null},'health',settings),'#334455');
  assert.equal(privatePortalAccent(automatic,{accent:null},'unmapped',settings),'#556677');
});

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

catalogTest('source inventory is accounted for and exact pilot IDs are preserved', () => {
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

catalogTest('only a server-verified Super Admin can read the local manifest', async t => {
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

catalogTest('private portal selection is capped, ordered and excluded from the public response', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-private-'));
  const server = createServer(async auth => auth === 'Bearer admin' ? 200 : 403, directory);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(path.join(directory, 'portal-home-draft.json'), {force:true});
    const history = path.join(directory,'portal-home-history');
    if (fs.existsSync(history)) {
      for (const name of fs.readdirSync(history)) fs.unlinkSync(path.join(history,name));
      fs.rmdirSync(history);
    }
    fs.rmdirSync(directory);
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/api/local/historical-campaigns/portal/';
  const headers = {Authorization:'Bearer admin', 'Content-Type':'application/json'};
  assert.equal((await fetch(url + 'private-preview')).status, 401);
  assert.equal((await fetch(url + 'private-preview', {headers:{Authorization:'Bearer regular'}})).status, 403);
  const initial = await (await fetch(url + 'private-preview', {headers})).json();
  assert.deepEqual(initial.rows, []);
  const save = ids => fetch(url + 'settings/draft', {
    method:'PATCH', headers,
    body:JSON.stringify({...initial.settings,historical:ids.map(id=>({id,selected:true,accent:null}))}),
  });
  assert.equal((await save(['2144','608','4405','1','2','3','4'])).status, 422);
  assert.equal((await save(['2144','608','4405'])).status, 200);
  const response = await fetch(url + 'private-preview?draft=1', {headers});
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const {rows} = await response.json();
  assert.deepEqual(rows.map(row=>row.id), ['2144','608','4405']);
  assert.ok(rows.every(row=>row.documentId && row.title && !('document' in row) && !('donors' in row)));
  assert.deepEqual((await (await fetch(url + 'home')).json()).historical, []);
  assert.deepEqual((await (await fetch(url + 'private-preview',{headers})).json()).rows,[]);
});

test('portal drafts persist independently and the public route cannot expose draft HERO or copy', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-draft-'));
  const server = createServer(async auth => auth === 'Bearer admin' ? 200 : 403,directory);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(directory,{recursive:true,force:true});
  });
  const root = 'http://127.0.0.1:' + server.address().port + '/api/local/historical-campaigns/portal';
  const headers = {Authorization:'Bearer admin','Content-Type':'application/json'};
  const bytes = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=','base64');
  const upload = async (auth, body) => fetch(root + '/settings/draft/hero',{
    method:'POST',headers:auth ? {Authorization:auth} : undefined,body,
  });
  assert.equal((await upload(null,bytes)).status,401);
  assert.equal((await upload('Bearer admin',Buffer.from('<svg/>'))).status,422);
  const savedHero = await upload('Bearer admin',bytes);
  assert.equal(savedHero.status,201);
  const {asset} = await savedHero.json();
  const image = root + '/settings/draft/hero/' + asset;
  assert.equal((await fetch(image)).status,401);
  assert.equal((await fetch(image,{headers})).headers.get('Content-Type'),'image/webp');
  const initial = await (await fetch(root + '/settings/draft',{headers})).json();
  const draft = {...initial,hero:{image:asset,title:'Private heading'},sections:initial.sections.map(
    section=>section.id==='active' ? {...section,title:'Private section',visible:false} : section),
    historical:[{id:'608',selected:true,includeInBundle:true,accent:'#334455'}]};
  const patch = endpoint => fetch(root + endpoint,{method:'PATCH',headers,body:JSON.stringify(draft)});
  assert.equal((await patch('/settings')).status,405);
  assert.equal((await patch('/settings/draft')).status,200);
  assert.equal((await patch('/settings/draft')).status,409);
  const preview = await (await fetch(root + '/private-preview?draft=1',{headers})).json();
  assert.equal(preview.settings.hero.image,asset);
  assert.equal(preview.settings.sections.find(row=>row.id==='active').visible,false);
  const reopened = await (await fetch(root + '/settings/draft',{headers})).json();
  assert.equal(reopened.hero.title,'Private heading');
  const publicHome = await (await fetch(root + '/home')).json();
  assert.equal(publicHome.hero,undefined);
  assert.equal(publicHome.sections.find(row=>row.id==='active').visible,true);
  assert.equal((await fetch(root + '/settings/draft/bundle')).status,401);
  const bundle = await (await fetch(root + '/settings/draft/bundle',{headers})).json();
  assert.equal(bundle.hero,undefined);
  assert.equal(bundle.campaigns.some(row=>row.id==='608'),false);
});

test('publication requires confirmation and both revisions, and restore only changes the draft', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'portal-release-fixture-'));
  const server = createServer(async auth=>auth==='Bearer admin' ? 200 : 403,directory,{
    publicationEnabled:true,approvedArchive:[{id:'608'},{id:'2144'}],
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    const history = path.join(directory,'portal-home-history');
    for (const name of fs.readdirSync(history)) fs.unlinkSync(path.join(history,name));
    fs.rmdirSync(history);
    for (const name of ['portal-home-draft.json','portal-home-settings.json']) fs.unlinkSync(path.join(directory,name));
    fs.rmdirSync(directory);
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/local/historical-campaigns/portal';
  const headers = {Authorization:'Bearer admin','Content-Type':'application/json'};
  const get = (url,auth = headers) => fetch(base+url,{headers:auth});
  const write = (url,body,method='POST',auth=headers) => fetch(base+url,{headers:auth,method,body:JSON.stringify(body)});
  const draft = await (await get('/settings/draft')).json();
  const choices = [
    {id:'2144',selected:false,includeInBundle:true,accent:'#123456'},
    {id:'608',selected:false,includeInBundle:true,accent:null},
    {id:'99',selected:true,includeInBundle:true,accent:'#FFFFFF'},
  ];
  const saved = await write('/settings/draft',{...draft,historical:choices},'PATCH');
  assert.equal(saved.status,200);
  const command = {confirmed:true,expectedDraftRevision:1,expectedPublishedRevision:0};
  assert.equal((await write('/settings/publish',command,'POST',{'Content-Type':'application/json'})).status,401);
  assert.equal((await write('/settings/publish',{...command,confirmed:false})).status,422);
  assert.equal((await write('/settings/publish',{...command,expectedDraftRevision:0})).status,409);
  assert.equal((await write('/settings/publish',command)).status,200);
  assert.equal((await write('/settings/publish',command)).status,409);
  const live = await (await get('/home',{})).json();
  assert.deepEqual(live.publicArchiveIds,['2144','608']);
  assert.deepEqual(live.publicArchiveAccents,{2144:'#123456',608:null});
  assert.deepEqual(live.historical,[]);
  const history = await (await get('/settings/history')).json();
  assert.ok(history.versions.some(item=>item.state==='published' && item.revision===0));
  const restored = await write('/settings/draft/restore',{state:'published',revision:0,expectedDraftRevision:1});
  assert.equal(restored.status,200);
  assert.equal((await restored.json()).revision,2);
  assert.deepEqual(await (await get('/home',{})).json(),live);
});

catalogTest('decisions, manual metadata and outcomes persist atomically and reject stale writes', async t => {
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

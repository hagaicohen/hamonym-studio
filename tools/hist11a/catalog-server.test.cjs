'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { test } = require('node:test');
const {parseFragment} = require('parse5');
const cardProjection = require('../../src/app/modules/onboarding/pages/portal-home/portal-content-card.cjs').projectContentCard;
const projectContentCard = doc => cardProjection(doc,parseFragment);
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
  const draft = {...initial,newsStrip:{enabled:true,automatic:false,seconds:5,icon:'megaphone',iconTone:'green'},hero:{image:asset,title:'Private heading'},sections:initial.sections.map(
    section=>section.id==='active' ? {...section,title:'Private section',visible:false} : section.id==='news' ?
      {...section,icon:'bell',iconTone:'green',contentLayout:'list',contentSort:'date',limit:4,contentTypes:['announcement']} : section),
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
  assert.deepEqual(reopened.newsStrip,draft.newsStrip);
  assert.deepEqual(preview.settings.newsStrip,draft.newsStrip);
  assert.deepEqual(reopened.sections.find(row=>row.id==='news'),{
    id:'news',visible:true,limit:4,contentLayout:'list',contentSort:'date',icon:'bell',iconTone:'green',contentTypes:['announcement'],
  });
  assert.deepEqual(preview.settings.sections.find(row=>row.id==='news'),reopened.sections.find(row=>row.id==='news'));
  const publicHome = await (await fetch(root + '/home')).json();
  assert.equal(publicHome.hero,undefined);
  assert.equal(publicHome.newsStrip,undefined);
  assert.notEqual(publicHome.sections.find(row=>row.id==='news').icon,'bell');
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
  assert.equal(draft.viewDefaults,undefined);
  assert.equal((await (await get('/settings/history')).json()).activeMagazineSupported,true);
  assert.equal((await get('/settings/history',{})).status,401);
  for (const mode of ['grid','compact','list']) {
    const stale = {...draft,revision:-1,viewDefaults:{active:mode,archive:mode,catalog:mode}};
    assert.equal((await write('/settings/draft',stale,'PATCH')).status,409);
  }
  for (const region of ['archive','catalog','news']) {
    assert.equal((await write('/settings/draft',{...draft,viewDefaults:{[region]:'magazine'}},'PATCH')).status,422);
  }
  const choices = [
    {id:'2144',selected:false,includeInBundle:true,accent:'#123456'},
    {id:'608',selected:false,includeInBundle:true,accent:null},
    {id:'99',selected:true,includeInBundle:true,accent:'#FFFFFF'},
  ];
  const strip = {enabled:true,automatic:true,mode:'ticker',seconds:7,icon:'megaphone',iconTone:null};
  const invalidStrip = await write('/settings/draft',{...draft,newsStrip:{...strip,seconds:2}},'PATCH');
  assert.equal(invalidStrip.status,422);
  assert.equal((await write('/settings/draft',{...draft,newsStrip:{...strip,mode:'unsupported'}},'PATCH')).status,422);
  const viewDefaults = {active:'magazine',archive:'list',catalog:'compact'};
  const saved = await write('/settings/draft',{...draft,historical:choices,newsStrip:strip,viewDefaults},'PATCH');
  assert.equal(saved.status,200);
  assert.deepEqual((await saved.json()).viewDefaults,viewDefaults);
  assert.deepEqual((await (await get('/private-preview?draft=1')).json()).settings.viewDefaults,viewDefaults);
  assert.equal((await (await get('/home',{})).json()).viewDefaults,undefined);
  const command = {confirmed:true,expectedDraftRevision:1,expectedPublishedRevision:0};
  assert.equal((await write('/settings/publish',command,'POST',{'Content-Type':'application/json'})).status,401);
  assert.equal((await write('/settings/publish',{...command,confirmed:false})).status,422);
  assert.equal((await write('/settings/publish',{...command,expectedDraftRevision:0})).status,409);
  assert.equal((await write('/settings/publish',command)).status,200);
  assert.equal((await write('/settings/publish',command)).status,409);
  const live = await (await get('/home',{})).json();
  assert.deepEqual(live.publicArchiveIds,['2144','608']);
  assert.deepEqual(live.newsStrip,strip);
  assert.deepEqual(live.viewDefaults,viewDefaults);
  assert.deepEqual(live.publicArchiveAccents,{2144:'#123456',608:null});
  assert.deepEqual(live.historical,[]);
  const history = await (await get('/settings/history')).json();
  assert.ok(history.versions.some(item=>item.state==='published' && item.revision===0));
  const restored = await write('/settings/draft/restore',{state:'published',revision:0,expectedDraftRevision:1});
  assert.equal(restored.status,200);
  assert.equal((await restored.json()).revision,2);
  assert.deepEqual(await (await get('/home',{})).json(),live);
  const restoredDraft = await (await get('/settings/draft')).json();
  assert.equal(restoredDraft.newsStrip,undefined);
  assert.equal(restoredDraft.viewDefaults,undefined);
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

test('news cards distinguish extra material from equivalent copy, covers and displayed links', () => {
  const doc = {type:'announcement',title:'<strong>Update</strong>',summary:'Hello&nbsp;there',cover:'the-cover',
    publishedAt:'2026-12-06T12:00:00.000Z',blocks:[]};
  const copy = blocks => projectContentCard({...doc,blocks});
  assert.deepEqual(copy([{type:'text',text:'<h2>Update</h2><p>2026-12-06</p><p>Hello <em>there</em></p><p>&nbsp;</p>'},
    {type:'image',images:['the-cover']}]), {cardTitle:'Update',cardText:'Hello there',cardLinks:[],summaryRepeats:true,hasMore:false});
  assert.equal(copy([{type:'text',text:'<p> </p><script>doNotShow()</script>'},{type:'gallery',images:['other']}]).hasMore,true);
  assert.equal(projectContentCard({...doc,type:'article',blocks:[{type:'text',text:'Hello there. The second paragraph.'}]}).hasMore,true);
  assert.equal(copy([{type:'link',text:'Open site',url:'https://example.test/'}]).hasMore,false);
  assert.deepEqual(copy([{type:'link',text:'Open site',url:'https://example.test/'}]).cardLinks,
    [{label:'Open site',url:'https://example.test/'}]);
  assert.equal(projectContentCard({...doc,summary:'<a href="https://example.test/">Open site</a>',
    blocks:[{type:'link',text:'Open site',url:'https://example.test/'}]}).hasMore,false);
  assert.equal(projectContentCard({...doc,storyNodes:[{type:'container',children:[{type:'text',value:'<p>&nbsp;</p>'}]}]}).hasMore,false);
  assert.equal(projectContentCard({...doc,storyNodes:[{type:'container',children:[{type:'video',value:'https://player.vimeo.com/video/123'}]}]}).hasMore,true);
});

test('publication expiry uses the Jerusalem midnight boundary in summer and winter', () => {
  const {isPortalContentExpired} = require('../../src/app/modules/onboarding/pages/portal-home/portal-content-card.cjs');
  assert.equal(isPortalContentExpired(undefined,Date.parse('2026-12-07T22:00:00Z')),false);
  assert.equal(isPortalContentExpired('2026-12-07',Date.parse('2026-12-07T21:59:59.999Z')),false);
  assert.equal(isPortalContentExpired('2026-12-07',Date.parse('2026-12-07T22:00:00Z')),true);
  assert.equal(isPortalContentExpired('2026-07-07',Date.parse('2026-07-07T20:59:59.999Z')),false);
  assert.equal(isPortalContentExpired('2026-07-07',Date.parse('2026-07-07T21:00:00Z')),true);
});

catalogTest('content API protects drafts and media and keeps the saved public revision isolated', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'hamonym-content-'));
  const server = createServer(async token => token === 'Bearer admin' ? 200 : 403,directory,{publicationEnabled:true});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(directory,{recursive:true,force:true}); });
  const url = 'http://127.0.0.1:' + server.address().port + '/api/local/historical-campaigns/portal/content';
  const headers = {Authorization:'Bearer admin','Content-Type':'application/json'};
  const write = data => fetch(url+'/admin',{method:'POST',headers,body:JSON.stringify(data)});
  const slug = '\u05db\u05ea\u05d1\u05d4-\u05dc\u05e7\u05d1\u05dc\u05d4';
  const detail = () => fetch(url+'/public/'+encodeURIComponent(slug));
  assert.equal((await fetch(url+'/admin')).status,401);
  assert.equal((await fetch(url+'/admin',{headers:{Authorization:'Bearer regular'}})).status,403);
  const image = await fetch(url+'/admin/media',{method:'POST',headers,
    body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRPoAAAAASUVORK5CYII=', 'base64')});
  assert.equal(image.status,201);
  const {asset} = await image.json();
  const doc = {slug,type:'article',title:'Current title',summary:'Excerpt',cover:asset,coverAlt:'',
    campaign:null,showOnHome:true,showInStrip:true,pinned:true,sortOrder:1,icon:'bell',iconTone:'green',intendedDate:'2026-12-25',
    blocks:[{id:'body',type:'text',text:'<p onclick="bad()">Hello <strong>world</strong><script>bad()</script><a href="javascript:bad()">link</a></p>',images:[],url:'',alt:''}]};
  doc.storyNodes = [{id:'two-columns',type:'container',layout:'2',mobileLayout:'stack',
    style:{desktop:{padding:8,background:'#abcabc'},mobile:{padding:4,background:'url(https://example.invalid)'}},
    children:[{id:'image',type:'image',value:asset},
      {id:'text',type:'text',value:doc.blocks[0].text}]}];
  const saved = await write({action:'save',revision:0,document:doc});
  assert.equal(saved.status,200);
  const {id,revision,draft} = await saved.json();
  assert.equal(draft.storyNodes[0].children[1].value,'<p>Hello <strong>world</strong><a>link</a></p>');
  assert.equal(draft.storyNodes[0].children[0].value,asset);
  assert.deepEqual(draft.storyNodes[0].style.mobile,{padding:4});
  assert.deepEqual(await (await fetch(url+'/public')).json(),[]);
  assert.equal((await detail()).status,404);
  assert.equal((await fetch(url+'/public/media/'+asset)).status,404);
  assert.equal((await fetch(url+'/admin/media/'+asset)).status,401);
  assert.equal((await fetch(url+'/admin/media/'+asset,{headers})).status,200);
  assert.equal((await write({action:'publish',id,revision})).status,422);
  assert.equal((await write({action:'publish',id,revision,confirmed:true})).status,200);
  assert.equal((await fetch(url+'/public/media/'+asset)).status,200);
  const cards = await (await fetch(url+'/public')).json();
  assert.equal(cards.length,1);
  assert.equal(cards[0].icon,'bell');
  assert.equal(cards[0].showInStrip,true);
  assert.equal(cards[0].contentId,id);
  assert.equal(cards[0].iconTone,'green');
  assert.equal(cards[0].hasMore,true);
  assert.ok(!('blocks' in cards[0]) && !('intendedDate' in cards[0]) && !('storyNodes' in cards[0]));
  assert.equal((await write({action:'save',id,revision,document:doc})).status,409);
  assert.equal((await write({action:'save',id,revision:revision+1,document:{...doc,title:'New draft'}})).status,200);
  assert.equal((await (await detail()).json()).title,'Current title');
  const visibility = await write({action:'visibility',id,revision:revision+2,showOnHome:false});
  assert.equal(visibility.status,200);
  const hidden = await visibility.json();
  assert.equal(hidden.draft.showOnHome,false);
  assert.equal(hidden.draft.showInStrip,true);
  assert.equal(hidden.draft.title,'New draft');
  assert.equal(hidden.public.showOnHome,true);
  assert.equal((await (await fetch(url+'/public')).json()).length,1);
  assert.equal((await write({action:'unpublish',id,revision:revision+3})).status,200);
  assert.equal((await detail()).status,404);
  assert.equal((await fetch(url+'/public/media/'+asset)).status,404);
});

catalogTest('confirmed soft deletion hides the admin record, retaining the draft, public version, and media', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'portal-content-delete-'));
  const server = createServer(async auth => auth === 'Bearer admin' ? 200 : 403,directory,{publicationEnabled:true});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(directory,{recursive:true,force:true});
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/api/local/historical-campaigns/portal/content';
  const headers = {Authorization:'Bearer admin','Content-Type':'application/json'};
  const post = (input, auth=headers) => fetch(url+'/admin',{method:'POST',headers:auth,body:JSON.stringify(input)});
  const upload = await fetch(url+'/admin/media',{method:'POST',headers,
    body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRPoAAAAASUVORK5CYII=', 'base64')});
  const {asset} = await upload.json();
  const doc = {slug:'kept-public',type:'announcement',title:'Published headline',summary:'Summary',cover:asset,coverAlt:'',
    campaign:null,showOnHome:true,pinned:false,sortOrder:1,intendedDate:'',blocks:[]};
  const created = await (await post({action:'save',document:doc,revision:0})).json();
  const published = await (await post({action:'publish',id:created.id,revision:1,confirmed:true})).json();
  const edit = await (await post({action:'save',id:created.id,revision:2,document:{...doc,title:'Private revision'}})).json();
  const removal = {action:'delete',id:created.id,revision:edit.revision,confirmed:true};
  assert.equal((await post(removal,{'Content-Type':'application/json'})).status,401);
  assert.equal((await post(removal,{...headers,Authorization:'Bearer regular'})).status,403);
  assert.equal((await post({...removal,confirmed:false})).status,422);
  assert.equal((await post({...removal,revision:2})).status,409);
  const prior = await (await fetch(url+'/admin',{headers})).json();
  assert.equal(prior.rows.length,1);
  assert.equal((await post(removal)).status,200);
  assert.deepEqual((await (await fetch(url+'/admin',{headers})).json()).rows,[]);
  assert.equal((await post({action:'save',id:created.id,revision:edit.revision+1,document:doc})).status,404);
  assert.deepEqual((await (await fetch(url+'/public')).json()).map(row=>row.slug),['kept-public']);
  assert.equal((await (await fetch(url+'/public/kept-public')).json()).title,published.public.title);
  assert.equal((await fetch(url+'/public/media/'+asset)).status,200);
  const [stored] = JSON.parse(fs.readFileSync(path.join(directory,'content','portal-content.json'),'utf8'));
  assert.ok(stored.deletedAt);
  assert.equal(stored.revision,edit.revision+1);
  assert.deepEqual(stored.draft,edit.draft);
  assert.deepEqual(stored.public,published.public);
});

catalogTest('local news release commits the approved content and settings together without releasing other portal changes', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'portal-news-release-'));
  const server = createServer(async value=>value==='Bearer admin' ? 200 : 403,directory,{publicationEnabled:true,approvedArchive:[]});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(directory,{recursive:true,force:true});
  });
  const url = 'http://127.0.0.1:'+server.address().port+'/api/local/historical-campaigns/portal';
  const headers = {Authorization:'Bearer admin','Content-Type':'application/json'};
  const get = async (route, options) => (await fetch(url+route,options)).json();
  const write = (route,input,method='POST')=>fetch(url+route,{method,headers,body:JSON.stringify(input)});
  const draft = await get('/settings/draft',{headers});
  const newsStrip = {enabled:true,automatic:true,seconds:7,mode:'slide',icon:'megaphone',iconTone:null};
  const historical = [{id:'2144',selected:true,accent:null}];
  assert.equal((await write('/settings/draft',{...draft,historical,newsStrip},'PATCH')).status,200);
  const doc = {slug:'approved-notice',type:'announcement',title:'Allowed notice',summary:'Summary',cover:'',coverAlt:'',
    campaign:null,showOnHome:true,showInStrip:true,pinned:false,sortOrder:0,intendedDate:'',blocks:[]};
  const saved = await (await write('/content/admin',{action:'save',revision:0,document:doc})).json();
  await write('/content/admin',{action:'save',revision:0,document:{...doc,slug:'private-notice',title:'Private notice',showOnHome:false}});
  const plan = {confirmed:true,newsOnly:true,usePortalSelection:true,expectedDraftRevision:1,expectedPublishedRevision:0,
    publications:[{id:saved.id,revision:saved.revision}]};
  assert.equal((await write('/settings/publish',{...plan,confirmed:false})).status,422);
  assert.equal((await write('/settings/publish',{...plan,newsOnly:false})).status,422);
  assert.equal((await write('/settings/publish',{...plan,publications:[{...plan.publications[0],revision:0}]})).status,409);
  assert.equal((await get('/home')).revision,0);
  assert.deepEqual(await get('/content/public'),[]);
  assert.equal((await write('/settings/publish',plan)).status,200);
  const live = await get('/home');
  assert.deepEqual(live.newsStrip,newsStrip);
  assert.equal(live.layoutConfigured,false);
  assert.equal(live.contentRelease,undefined);
  assert.deepEqual(live.historical,[]);
  assert.deepEqual((await get('/settings/draft',{headers})).historical,historical);
  assert.deepEqual((await get('/content/public')).map(row=>row.slug),[doc.slug]);
  assert.equal((await get('/content/public/'+doc.slug)).title,doc.title);
  assert.equal((await get('/content/admin',{headers})).rows.find(row=>row.id===saved.id).public.title,doc.title);
  assert.equal((await write('/settings/draft',{...draft,historical,revision:1,newsStrip:{...newsStrip,enabled:false}},'PATCH')).status,200);
  assert.equal((await write('/settings/publish',{...plan,expectedDraftRevision:2,expectedPublishedRevision:1,publications:[]})).status,200);
  assert.equal((await get('/home')).newsStrip.enabled,false);
  assert.equal((await write('/content/admin',{action:'unpublish',id:saved.id,revision:saved.revision})).status,200);
  assert.deepEqual(await get('/content/public'),[]);
  const managed = {confirmed:true,managed:true,expectedDraftRevision:2,expectedPublishedRevision:2};
  assert.equal((await write('/settings/publish',managed)).status,422);
  assert.equal((await get('/home')).revision,2);
  assert.deepEqual(await get('/content/public'),[]);
  assert.equal((await write('/settings/draft',{...draft,historical:[],revision:2,newsStrip},'PATCH')).status,200);
  assert.equal((await write('/settings/publish',{...managed,expectedDraftRevision:3})).status,200);
  assert.deepEqual((await get('/content/public')).map(row=>row.slug),[doc.slug]);
  const current = (await get('/content/admin',{headers})).rows.find(row=>row.id===saved.id);
  await write('/content/admin',{action:'save',id:saved.id,revision:current.revision,
    document:{...current.draft,showOnHome:false,title:'Private change after hiding'}});
  assert.equal((await write('/settings/publish',{...managed,expectedDraftRevision:3,expectedPublishedRevision:3})).status,200);
  assert.deepEqual(await get('/content/public'),[]);
  assert.equal((await get('/content/public/'+doc.slug)).title,doc.title);
});

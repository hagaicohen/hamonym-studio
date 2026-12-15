'use strict';

const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const {gzipSync} = require('node:zlib');
const {createHash} = require('node:crypto');
const {createPackagedMedia} = require('./packaged-media.cjs');
const {createPortalContent, slugPattern} = require('./portal-content.cjs');
const {createMetadataReview} = require('./portal-metadata-review.cjs');
const {createAcceptanceCache} = require('./acceptance-media-cache.cjs');
const { createPortalStore, historicalMetrics } = require('./portal-store.cjs');
const { createPortalSettings, privatePreviewLimit, acceptancePreviewLimit } = require('./portal-settings.cjs');
const {readyArchiveCards} = require('./portal-public-assets.cjs');
const catalogFile = path.join(__dirname,'catalog.json');
const catalog = fs.existsSync(catalogFile) ? JSON.parse(fs.readFileSync(catalogFile,'utf8')) :
  {campaigns:[],exclusions:[],located:0,snapshot:null};
const categories = require('../../src/app/shared/config/category-catalog.json');
function privatePortalColor(page,setting,categoryValue,settings) {
  const category = categories.find(row=>row.id === categoryValue) ??
    categories.find(row=>row.campaign?.label === categoryValue);
  const stored = page?.convertedPreview?.document?.theme?.primary;
  if (!page?.portalColorEditable && typeof stored === 'string' && /^#[a-f0-9]{6}$/i.test(stored)) {
    return {accent:stored,accentOrigin:'studio'};
  }
  if (setting.accent) return {accent:setting.accent,accentOrigin:'campaign'};
  const categoryAccent = settings.categories.find(item=>item.id===category?.id)?.accent;
  return categoryAccent ? {accent:categoryAccent,accentOrigin:'category'} :
    {accent:settings.defaultAccent,accentOrigin:'platform'};
}
const privatePortalAccent = (...args) => privatePortalColor(...args).accent;

const origin = 'http://localhost:4200';
const endpoint = '/api/local/historical-campaigns';
// The deployed private Archive V2 router serves existing drafts, without the archive catalog route.
const authorizationUrl = 'https://hamonym-studio.onrender.com/api/platform/archive/v2/campaigns/d50b10b3-6cc4-4abc-922c-d0ef7a2fefc1/draft';

function comparable(target, raised) {
  return target && raised && /^\d+(?:\.\d+)?$/.test(target.value) && Number(target.value) > 0
    && /^\d+(?:\.\d+)?$/.test(raised.value) && target.unit === raised.unit
    && target.currency === raised.currency && (target.unit === 'money' ? /^[A-Z]{3}$/.test(target.currency) :
      ['subscriptions', 'buyers'].includes(target.unit) && target.currency === null);
}

function outcome(row) {
  if (row.conflict) return 'unknown';
  if (row.sourceOutcome === 'success' || row.sourceOutcome === 'failed') return row.sourceOutcome;
  if (!row.verified || !row.ended || !comparable(row.target, row.raised)) return 'unknown';
  const [goal, achieved] = [row.target.value, row.raised.value].map(value => value.split('.'));
  const places = Math.max(goal[1]?.length ?? 0, achieved[1]?.length ?? 0);
  const exact = ([whole, fraction = '']) => BigInt(whole + fraction.padEnd(places, '0'));
  return exact(achieved) >= exact(goal) ? 'success' : 'failed';
}

const presentRow = row => ({
  ...row, outcome: outcome(row), comparable: !!comparable(row.target, row.raised),
  hasMediaCandidate: row.mediaCandidates.some(asset => asset.safe_reference),
});
const json = (res, data, status = 200, compressionLevel) => {
  const payload = Buffer.from(JSON.stringify(data));
  const acceptsGzip = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(res.req.headers['accept-encoding'] ?? '');
  const compressed = acceptsGzip && payload.length > 8192;
  const body = compressed ? gzipSync(payload, {level:compressionLevel}) : payload;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    ...(compressed ? {'Content-Encoding':'gzip'} : {}),
  }).end(body);
};

async function bytes(req) {
  const data = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 512_000) return null;
    data.push(chunk);
  }
  return Buffer.concat(data);
}
async function body(req) {
  const data = await bytes(req);
  try { return data && JSON.parse(data.toString('utf8')); } catch { return null; }
}

async function readArchive(url, authorization, discard = false) {
  // The acceptance launcher supplies Windows trusted roots to Node.
  const result = await fetch(url, {
    headers: { Authorization: authorization },
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (discard) await result.body?.cancel();
  return {status:result.status, body:discard ? '' : await result.text()};
}

async function verifySuperAdmin(authorization) {
  return (await readArchive(authorizationUrl, authorization, true)).status;
}

function createServer(verify = verifySuperAdmin, directory = path.join(__dirname, 'local'), {
  publicationEnabled = process.env.HAMONYM_LOCAL_PORTAL_PUBLISH === '1',
  approvedArchive = readyArchiveCards(),
  requestOrigin = origin,
  useApprovedCatalogue = false,
} = {}) {
  const approvedCoverFiles = new Map(approvedArchive.flatMap(card => {
    const file = card.cover?.file;
    return typeof file === 'string' && /^[a-z0-9_-]+\.(?:webp|avif)$/.test(file) ? [[card.id, file]] : [];
  }));
  const approvedCoverDirectory = path.resolve(__dirname, '../../assets/portal-public-angular/archive-covers');
  function thumbnailUrl(row, packaged) {
    if (packaged) return packaged.asset.url;
    if (row.metadata.image?.manualValue != null || !approvedCoverFiles.has(row.id)) return undefined;
    return `${endpoint}/portal/${row.id}/thumbnail`;
  }
  function coverProjection(row, packaged) {
    return {
      localCoverUrl: packaged?.asset.url,
      localCoverHandle: packaged?.handle,
      thumbnail_url: thumbnailUrl(row, packaged),
    };
  }
  const supplementalPath = path.join(directory, 'reviewed-source.json');
  const additional = fs.existsSync(supplementalPath) ? JSON.parse(fs.readFileSync(supplementalPath, 'utf8')) : [];
  const admitted = new Set(additional.map(row => row.id));
  const reviewPath = path.join(directory, 'recovery', 'unpublished-review.json');
  const reviewed = fs.existsSync(reviewPath) ? JSON.parse(fs.readFileSync(reviewPath, 'utf8')) : [];
  const testRows = new Set(['1199', ...reviewed.filter(row => row.status === 'explicit-test-marker').map(row => row.id)]);
  const knownCampaigns = useApprovedCatalogue ? approvedArchive.map(card => ({
    ...card,
    metadata: Object.fromEntries(Object.entries({
      title: card.title, summary: card.description, category: card.category, organizer: card.organizer,
      tags: null, brand: null, manager: null, location: null, image: null, hero: null,
    }).map(([key, sourceValue]) => [key, {sourceValue:sourceValue ?? null, manualValue:null, proposal:null}])),
    target: card.target?.currency ? {...card.target, unit:'money'} : card.target,
    raised: card.raised?.currency ? {...card.raised, unit:'money'} : card.raised,
    supporters: typeof card.supporters === 'string' ? {value:card.supporters} : card.supporters,
    ended: true, verified: true, mediaCandidates: [],
  })) : catalog.campaigns;
  const catalogueRows = [...knownCampaigns, ...additional].map(presentRow);
  const excluded = catalog.exclusions.reduce((totals, row) => {
    if (admitted.has(row.id)) return totals;
    const reason = testRows.has(row.id) ? 'test' : row.reason;
    totals[reason] = (totals[reason] ?? 0) + 1;
    return totals;
  }, {});
  const store = createPortalStore(directory, catalogueRows, readArchive);
  const previewLimit = useApprovedCatalogue || process.env.HAMONYM_ACCEPTANCE_READ_ONLY === '1'
    ? acceptancePreviewLimit : privatePreviewLimit;
  const home = createPortalSettings(directory, {previewLimit});
  const contentDirectory = path.join(directory, "content");
  const contentMedia = createPortalSettings(contentDirectory);
  const content = createPortalContent(contentDirectory, contentMedia, ()=>home.releaseState().content);
  const lookupOrganization = async(id,authorization)=>{
    const response = await readArchive(new URL('/api/platform/organizations/'+id,authorizationUrl).href,authorization);
    if (response.status !== 200) return null;
    const data = JSON.parse(response.body);
    const entity = data.entity ?? data.organization ?? data;
    return entity.id===id ? entity.display_name : null;
  };
  const metadataReview = createMetadataReview(directory,store,home,lookupOrganization);
  const privateRoot = path.join(directory, 'r9-acceptance');
  const sendPackagedMedia = createPackagedMedia();
  const acceptanceCache = createAcceptanceCache(privateRoot,new URL(authorizationUrl).origin);
  const privateBundle = () => {
    try { return JSON.parse(fs.readFileSync(path.join(privateRoot,'index.json'),'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return {}; }
  };
  const privateIndex = () => privateBundle().campaigns ?? {};
  function stageProjection(sourceId,page,authorization,requestedMedia = page?.presentation?.privateMedia ?? []) {
    if (!page?.convertedPreview?.unified || page.canonical !== null) return;
    const folder = path.join(privateRoot,sourceId);
    const temporary = path.join(folder,`projection-${process.pid}.tmp`);
    const {bindings,document} = page.convertedPreview;
    const hero = document.content.hero ?? {};
    try {
      const bytes = Buffer.from(JSON.stringify({...page,privateAcceptanceMetrics:undefined}));
      fs.writeFileSync(temporary,bytes);
      fs.renameSync(temporary,path.join(folder,'approved-preview.json'));
      fs.writeFileSync(path.join(folder,'approved-preview.sha256'),createHash('sha256').update(bytes).digest('hex'));
      const approved = Object.entries(bindings).filter(([,binding])=>binding.reviewStatus==='approved' || binding.reviewedForPrivatePreview===true);
      const candidates = requestedMedia.flatMap(asset => {
        const matched = approved.find(([,binding])=>binding.role===asset.role && binding.ordinal===asset.ordinal);
        return matched ? [{handle:matched[0],url:asset.url,cover:matched[0]===hero.image || matched[0]===hero.videoPoster}] : [];
      });
      acceptanceCache.schedule(sourceId,candidates,authorization);
    } catch (error) {
      process.stderr.write(`[archive-package] ${sourceId} snapshot unavailable (${error.code ?? 'write-error'})\n`);
    }
  }
  const pendingProjections = new Set();
  let projectionQueue = Promise.resolve();
  function projectionNeedsMedia(id,offline) {
    const snapshot = path.join(privateRoot,id,'approved-preview.json');
    if (!fs.existsSync(snapshot)) return true;
    const page = JSON.parse(fs.readFileSync(snapshot,'utf8'));
    const cached = acceptanceCache.read(id);
    const bindings = Object.entries(page.convertedPreview?.bindings ?? {});
    return (page.presentation?.privateMedia ?? []).some(asset =>
      bindings.some(([handle,binding]) => binding.role===asset.role && binding.ordinal===asset.ordinal &&
        (binding.reviewStatus==='approved' || binding.reviewedForPrivatePreview===true) &&
        !Object.hasOwn(cached,handle) && !Object.hasOwn(offline,handle)));
  }
  function stageMissingProjections(rows,authorization) {
    const packaged = privateIndex();
    for (const {id,documentId} of rows) {
      if (!Object.hasOwn(packaged,id) || pendingProjections.has(id) || !projectionNeedsMedia(id,packaged[id])) continue;
      pendingProjections.add(id);
      projectionQueue = projectionQueue.then(async () => {
        try {
          if (!projectionNeedsMedia(id,packaged[id])) return;
          const local = /^local-(\d+)(-batch|-template|-template-r2)$/.exec(documentId);
          const page = local ? await store.structuralPreview(local[1],authorization,local[2]) :
            /^[a-f0-9-]{36}$/.test(documentId) ? await store.launchPreview(documentId,authorization) : null;
          stageProjection(id,page,authorization);
        } catch (error) {
          process.stderr.write(`[archive-package] ${id} projection unavailable (${error.status ?? error.code ?? 'read-error'})\n`);
        } finally { pendingProjections.delete(id); }
      });
    }
  }
  function packagedCover(id, handle, bundle = privateBundle(), manual = null) {
    const staged = bundle.covers?.[id];
    if (!staged || (staged.handle !== handle && !(staged.originalHero && !handle && manual === null))) return null;
    handle = staged.handle;
    const asset = [bundle.campaigns?.[id]?.[handle], acceptanceCache.read(id)[handle]].find(item => item?.file === staged.file);
    if (!asset || asset.file !== staged.file || !/^[a-f0-9]{64}\.webp$/.test(asset.file)) return null;
    return {archiveId: `local-${id}`, handle, asset: {role: staged.role, ordinal: staged.ordinal,
      url: `${endpoint}/local-${id}-r7/media/${asset.file}`}};
  }
  const authorizations = new Map();
  const mediaChecks = new Map();
  async function verifyMedia(token) {
    const key = createHash('sha256').update(token).digest('hex');
    const now = Date.now();
    for (const [id,expiry] of authorizations) if (expiry <= now) authorizations.delete(id);
    if (authorizations.has(key)) return 200;
    const existing = mediaChecks.get(key);
    if (existing) return existing;
    const check = (async () => {
      const status = await verify(token);
      if (status !== 200) return status;
      try {
        const {exp} = JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
        if (Number.isFinite(exp) && exp * 1000 > now && authorizations.size < 64) {
          authorizations.set(key,Math.min(now + 30_000,exp * 1000));
        }
      } catch { /* Opaque sessions keep the existing per-request verifier. */ }
      return status;
    })();
    mediaChecks.set(key,check);
    try { return await check; }
    finally { mediaChecks.delete(key); }
  }

  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Origin, Accept-Encoding');
    const factsRoute = new RegExp('^' + endpoint + '/(?:([a-f0-9-]{36})|local-([0-9]+)(-r[234567]|-sample)?)/hero$').exec(req.url);
    const request = new URL(req.url,requestOrigin);
    const contentRoute = /^\/portal\/content\/(public|admin)(?:\/(media)(?:\/([a-f0-9]{64}\.(?:webp|jpg|png)))?|\/([a-zA-Z0-9%-]{1,1200}))?$/.exec(request.pathname.slice(endpoint.length));
    if (request.pathname.startsWith(endpoint + '/portal/content/') && contentRoute) {
      const [, access, media, assetId, encodedSlug] = contentRoute;
      let slug;
      if (encodedSlug) {
        try { slug = decodeURIComponent(encodedSlug); } catch { return res.writeHead(404).end(); }
        if (slug.length > 100 || !slugPattern.test(slug)) return res.writeHead(404).end();
      }
      res.setHeader('Cache-Control','no-store');
      if (request.search || (req.headers.origin && req.headers.origin !== requestOrigin)) return res.writeHead(403).end();
      try {
        if (access === 'admin') {
          const token = req.headers.authorization;
          if (!token || !/^Bearer [\w.-]+$/.test(token)) return res.writeHead(401).end();
          const status = await (media && req.method === 'GET' ? verifyMedia(token) : verify(token));
          if (status !== 200) return res.writeHead([401,403].includes(status) ? status : 503).end();
          if (req.method === 'POST' && media && !assetId) {
            const data = await bytes(req);
            const asset = data && contentMedia.saveHero(data);
            return asset ? json(res,{asset},201) : json(res,{error:'invalid-content-image'},422);
          }
          if (req.method === 'POST' && !media && !slug) {
            let author = null;
            try {
              const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString());
              const subject = String(claims.sub ?? claims.userId ?? '');
              if (typeof subject === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(subject)) author = subject;
            } catch { /* The existing verifier also accepts opaque credentials. */ }
            const result = content.write(await body(req),publicationEnabled,author);
            return json(res,result.value ?? {error:result.error},result.status);
          }
          if (req.method === 'GET' && !media && !slug) return json(res,{rows:content.readAdmin(),publicationEnabled});
        }
        if (req.method !== 'GET') return res.writeHead(405).end();
        if (media && assetId) {
          const asset = access === 'public' ? content.publicAsset(assetId) : contentMedia.readHero(assetId);
          if (!asset) return res.writeHead(404).end();
          return res.writeHead(200,{'Content-Type':asset.mime,'Content-Length':asset.bytes.length,
            'X-Content-Type-Options':'nosniff'}).end(asset.bytes);
        }
        if (access === 'public' && !assetId) {
          const publicSlug = slug ?? media;
          if (!publicSlug) return json(res,content.publicList());
          const doc = content.publicDetail(publicSlug);
          return doc ? json(res,doc) : res.writeHead(404).end();
        }
        return res.writeHead(404).end();
      } catch {
        return json(res,{error:'content-unavailable'},503);
      }
    }
    const palette = req.method === 'GET' ? request.searchParams.get('portalPalette') : null;
    const paletteMode = palette === 'draft' || palette === 'saved' ? palette : null;
    const colorOnly = !!paletteMode && request.searchParams.get('colorOnly') === '1';
    if (paletteMode) { request.searchParams.delete('portalPalette'); request.searchParams.delete('colorOnly'); }
    const archiveUrl = paletteMode ? request.pathname + request.search : req.url;
    const previewRoute = new RegExp('^' + endpoint + '/local-([0-9]+)(-r[234567]|-sample|-related|-batch|-template|-template-r2)?/preview$').exec(archiveUrl);
    const launchRoute = new RegExp('^' + endpoint + '/([a-f0-9-]{36})/launch-preview(?:[?]revisionId=([a-f0-9-]{36}))?$').exec(archiveUrl);
    const mediaRoute = new RegExp('^' + endpoint + '/local-([0-9]+)(?:-r[4567]|-sample)/media/([a-f0-9]{64}\\.(?:jpg|png|webp|mp4|webm))$').exec(req.url);
    const coverRoute = new RegExp('^' + endpoint + '/portal/([0-9]+)/cover$').exec(req.url);
    const thumbnailRoute = new RegExp('^' + endpoint + '/portal/([0-9]+)/thumbnail$').exec(req.url);
    const settingsRoute = req.url === endpoint + '/portal/settings';
    const draftRoute = req.url === endpoint + '/portal/settings/draft';
    const historyRoute = req.url === endpoint + '/portal/settings/history';
    const publishRoute = req.url === endpoint + '/portal/settings/publish';
    const restoreRoute = req.url === endpoint + '/portal/settings/draft/restore';
    const bundleRoute = req.url === endpoint + '/portal/settings/draft/bundle';
    const draftHero = new RegExp('^' + endpoint + '/portal/settings/draft/hero/([a-f0-9]{64}\\.(?:webp|png|jpg))$').exec(req.url);
    const uploadHero = req.url === endpoint + '/portal/settings/draft/hero';
    const publicHome = req.url === endpoint + '/portal/home';
    const publicHero = new RegExp('^' + endpoint + '/portal/home/hero/([a-f0-9]{64}\\.(?:webp|png|jpg))$').exec(req.url);
    const draftPreview = req.url === endpoint + '/portal/private-preview?draft=1';
    const privateHome = draftPreview || req.url === endpoint + '/portal/private-preview';
    const compactRoute = new RegExp('^' + endpoint + '/portal(?:/(sample|[0-9]+))?$').exec(req.url);
    const selectedIndex = req.method === 'GET' && req.url === endpoint + '/portal?selection=chosen';
    const reviewRoute = req.method === 'GET' && req.url === endpoint + '/portal?review=1';
    const diagnosticRoute = compactRoute && !compactRoute[1] ? '/portal'
      : draftRoute ? '/portal/settings/draft'
      : historyRoute ? '/portal/settings/history'
      : privateHome ? '/portal/private-preview' : coverRoute ? '/portal/' + coverRoute[1] + '/cover'
      : previewRoute || launchRoute || mediaRoute ? request.pathname : null;
    if (diagnosticRoute) {
      res.once('finish', () => process.stdout.write(
        `[portal] ${req.method} ${diagnosticRoute} ${res.statusCode}\n`,
      ));
    }
    if (req.url !== endpoint && !settingsRoute && !draftRoute && !bundleRoute && !draftHero && !uploadHero && !publicHome && !privateHome && !compactRoute && !selectedIndex && !reviewRoute && !coverRoute && !thumbnailRoute && !factsRoute && !previewRoute && !launchRoute && !mediaRoute && !historyRoute && !publishRoute && !restoreRoute && !publicHero) return res.writeHead(404).end();
    if (req.headers.origin && req.headers.origin !== requestOrigin) return res.writeHead(403).end();
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      return res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, PATCH, POST',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      }).end();
    }
    const mayPatch = draftRoute || req.url === endpoint || ['-batch','-template','-template-r2'].includes(previewRoute?.[2]);
    const postRoute = uploadHero || publishRoute || restoreRoute;
    if (postRoute ? req.method !== 'POST' : req.method !== 'GET' && !(req.method === 'HEAD' && mediaRoute) && !(req.method === 'PATCH' && mayPatch)) {
      return res.writeHead(405, {Allow: postRoute ? 'POST, OPTIONS' : mayPatch ? 'GET, PATCH, OPTIONS' : 'GET, OPTIONS'}).end();
    }
    if (publicHome) {
      try {
        return json(res,home.publicSettings(approvedArchive));
      }
      catch { return json(res, {error:'settings-unavailable'}, 503); }
    }
    if (publicHero) {
      try {
        const asset = home.read().hero?.image === publicHero[1] ? home.readHero(publicHero[1]) : null;
        if (!asset) return res.writeHead(404).end();
        return res.writeHead(200,{'Content-Type':asset.mime,'Content-Length':asset.bytes.length,
          'X-Content-Type-Options':'nosniff'}).end(asset.bytes);
      } catch { return res.writeHead(503).end(); }
    }
    const authorization = req.headers.authorization;
    if (!authorization || !/^Bearer [\w.-]+$/.test(authorization)) return res.writeHead(401).end();
    try {
      if (paletteMode) {
        const status = await verify(authorization);
        if (status !== 200) return res.writeHead([401,403].includes(status) ? status : 503).end();
      }
      function readLocalProjection(row, documentId) {
        const file = path.join(privateRoot,row.id,'approved-preview.json');
        if (store.hasNewerLocalEdit(row.id,documentId,file)) return null;
        try {
          const bytes = fs.readFileSync(file);
          if (createHash('sha256').update(bytes).digest('hex') !== fs.readFileSync(file.replace('.json','.sha256'),'utf8').trim()) return null;
          const page = JSON.parse(bytes);
          return page.canonical === null && (page.id === documentId || page.id === row.id ||
            row.archiveId && page.id === 'archive:' + row.archiveId) && page.convertedPreview?.unified && page.presentation ? page : null;
        } catch { return null; }
      }
      function localDraft(documentId) {
        if (paletteMode !== 'draft') return null;
        const settings = home.read(true);
        const row = store.list().find(item => (item.preferredPreviewId ?? item.batchPreviewId ?? item.archiveId) === documentId);
        if (!row || !settings.historical.some(item => item.id === row.id && item.selected)) return null;
        const page = readLocalProjection(row, documentId);
        if (!page) return null;
        const {manager,location,category,organizer,title,summary,hero} = row.metadata;
        return {...page,historicalHeroFacts:{manager,location,category,organizer,title,summary,hero,
          privatePreview:true,showCatalogStrip:true}};
      }
      const previewResponse = (page, documentId, fromDisk = false) => {
        if (!paletteMode) return json(res,page);
        const settings = home.read(paletteMode === 'draft');
        const row = store.list().find(item => (item.preferredPreviewId ?? item.batchPreviewId ?? item.archiveId) === documentId);
        const choice = settings.historical.find(item => item.id === row?.id && item.selected);
        if (!page?.convertedPreview || !choice) return res.writeHead(404).end();
        const category = row.metadata.category.manualValue ?? row.metadata.category.sourceValue;
        const {accent,accentOrigin} = privatePortalColor(page,choice,category,settings);
        const {document,bindings} = page.convertedPreview;
        const hero = document.content.hero ?? {};
        const approvedCover = packagedCover(row.id,row.cardHandle,privateBundle(),row.metadata.image?.manualValue ?? null);
        if (row.id === '346' && approvedCover && !page.convertedPreview.approvedEmbeds?.[hero.video]) {
          hero.image = approvedCover.handle;
          hero.mediaType = 'image';
          hero.video = '';
        }
        const offline = privateIndex()[row.id];
        const cached = offline ? acceptanceCache.read(row.id) : {};
        const media = (page.presentation.privateMedia ?? []).map(asset => {
          const handle = Object.keys(bindings).find(key => bindings[key].role === asset.role &&
            bindings[key].ordinal === asset.ordinal && (bindings[key].reviewStatus === 'approved' ||
            bindings[key].reviewedForPrivatePreview === true));
          const current = handle && Object.hasOwn(cached,handle) && cached[handle].sourceUrl === asset.url
            ? cached[handle] : null;
          const file = handle && (current?.file ?? offline?.[handle]?.file);
          return file && /^[a-f0-9]{64}\.(?:webp|mp4|webm)$/.test(file) ?
            {...asset,url:`${endpoint}/local-${row.id}-r7/media/${file}`} : asset;
        });
        const summary = Object.fromEntries(['image','video','videoPoster','orgLogo'].map(field => {
          const handle = hero[field];
          const binding = typeof handle === 'string' && Object.hasOwn(bindings,handle) ? bindings[handle] : null;
          const downloadable = !!binding && (binding.reviewStatus === 'approved' || binding.reviewedForPrivatePreview === true) &&
            media.some(asset => asset.role === binding.role && asset.ordinal === binding.ordinal);
          const embed = typeof handle === 'string' && Object.hasOwn(page.convertedPreview.approvedEmbeds ?? {},handle);
          return [field, {handle:typeof handle === 'string' && /^hamonymmedia:[a-z0-9-]+$/i.test(handle) ? handle : null,
            downloadable, embed}];
        }));
        process.stdout.write(`[archive-hero] ${JSON.stringify({
          sourceId:row.id, documentId, purpose:colorOnly ? 'card' : 'full',
          type:hero.mediaType === 'video' ? 'video' : 'image', fields:summary,
        })}\n`);
        const observations = store.sourceMetrics(row);
        const metrics = Object.keys(observations).length ? historicalMetrics(page.approvedMetrics,observations) : page.approvedMetrics;
        const selectedPage = {...page,
          ...(page.historicalHeroFacts ? {historicalHeroFacts:{...page.historicalHeroFacts,privatePreview:paletteMode === 'draft'}} : {}),
          approvedMetrics:metrics,privateAcceptanceMetrics:undefined,portalAccent:accent,
          presentation:{...page.presentation,privateMedia:media}};
        if (!fromDisk && offline && paletteMode === 'draft') stageProjection(row.id,selectedPage,authorization,page.presentation.privateMedia);
        if (!colorOnly) return json(res,selectedPage);
        const cover = approvedCover?.asset ?? [hero.videoPoster,hero.image,...(Array.isArray(hero.slides) ? hero.slides : [])]
          .flatMap(handle => {
            if (typeof handle !== 'string' || !Object.hasOwn(bindings,handle)) return [];
            const binding = bindings[handle];
            if (binding.reviewStatus !== 'approved' && binding.reviewedForPrivatePreview !== true) return [];
            return media.filter(asset =>
              asset.role !== 'video' && asset.role === binding.role && asset.ordinal === binding.ordinal);
          })[0];
        return json(res,{accent,accentOrigin,metrics,cover});

      };
      if (launchRoute) {
        const staged = !launchRoute[2] && localDraft(launchRoute[1]);
        if (staged) return previewResponse(staged,launchRoute[1],true);
        const preview = await store.launchPreview(launchRoute[1], authorization, launchRoute[2]);
        return preview ? previewResponse(preview,launchRoute[1]) : res.writeHead(404).end();
      }
      if (req.method === 'PATCH' && ['-batch','-template','-template-r2'].includes(previewRoute?.[2])) {
        const status = await verify(authorization);
        if (status !== 200) return res.writeHead([401, 403].includes(status) ? status : 503).end();
        return json(res, await store.saveBatch(previewRoute[1], authorization, await body(req), previewRoute[2]));
      }
      if (previewRoute && previewRoute[2]) {
        const documentId = 'local-' + previewRoute[1] + previewRoute[2];
        const staged = localDraft(documentId);
        if (staged) return previewResponse(staged,documentId,true);
        const preview = await store.structuralPreview(previewRoute[1], authorization, previewRoute[2]);
        return preview ? previewResponse(preview,'local-' + previewRoute[1] + previewRoute[2]) : res.writeHead(404).end();
      }
      const status = await (mediaRoute || thumbnailRoute ? verifyMedia(authorization) : verify(authorization));
      if (status !== 200) return res.writeHead([401, 403].includes(status) ? status : 503).end();
      if (thumbnailRoute) {
        const file = approvedCoverFiles.get(thumbnailRoute[1]);
        if (!file) return res.writeHead(404).end();
        const bytes = await fs.promises.readFile(path.join(approvedCoverDirectory, file)).catch(error => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        if (!bytes) return res.writeHead(404).end();
        return res.writeHead(200, {
          'Content-Type': file.endsWith('.avif') ? 'image/avif' : 'image/webp',
          'Content-Length': bytes.length,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        }).end(bytes);
      }
      if (historyRoute) {
        return json(res,{publicationEnabled,publishedRevision:home.read().revision,versions:home.history(),activeMagazineSupported:true});
      }
      if (publishRoute || restoreRoute) {
        if (publishRoute && !publicationEnabled) return json(res,{error:'publication-disabled'},403);
        const input = await body(req);
        if (publishRoute && input?.confirmed !== true) return json(res,{error:'confirmation-required'},422);
        const stage = publishRoute ? (input.managed === true ? content.stageManagedRelease() : content.stageRelease(input.publications)) : null;
        if (stage?.status) return json(res,{error:stage.error},stage.status);
        const result = publishRoute ? home.publish(input.managed === true ? {...input,newsOnly:false,usePortalSelection:true,heroApproved:false} : input,
          new Set(approvedArchive.map(row=>row.id)),stage.state) : home.restore(input);
        return json(res,result.settings ?? {error:result.error},result.status);
      }
      if (settingsRoute || draftRoute) {
        if (req.method === 'GET') return json(res, home.read(draftRoute));
        const result = home.saveDraft(await body(req));
        return json(res, result.settings ?? {error:result.error}, result.status);
      }
      if (uploadHero) {
        const data = await bytes(req);
        const asset = data && home.saveHero(data);
        return asset ? json(res,{asset},201) : json(res,{error:'invalid-hero-file'},422);
      }
      if (draftHero) {
        const asset = home.readHero(draftHero[1]);
        if (!asset) return res.writeHead(404).end();
        return res.writeHead(200,{
          'Content-Type':asset.mime,'Content-Length':asset.bytes.length,'X-Content-Type-Options':'nosniff',
        }).end(asset.bytes);
      }
      if (bundleRoute) {
        const draft = home.read(true);
        const approved = new Map(approvedArchive.map(row=>[row.id,row]));
        const selected = draft.historical.filter(row=>row.includeInBundle);
        return json(res,{
          version:1,
          historicalVisible:draft.sections.some(row=>row.id==='historical' && row.visible),
          defaultAccent:draft.defaultAccent,
          categoryAccents:Object.fromEntries(draft.categories.filter(row=>row.accent).map(row=>[row.id,row.accent])),
          campaigns:selected.flatMap(row=>approved.has(row.id) ? [{...approved.get(row.id),accent:row.accent}] : []),
        });
      }
      if (privateHome) {
        const settings = home.read(draftPreview);
        const selected = settings.historical.filter(row=>row.selected).slice(0,previewLimit);
        const index = selected.length ? new Map(store.list().map(row=>[row.id,row])) : new Map();
        const bundle = privateBundle();
        const rows = selected.flatMap(choice => {
          const {id} = choice;
          const row = index.get(id);
          const documentId = row?.preferredPreviewId ?? row?.batchPreviewId ?? row?.archiveId;
          if (!documentId) return [];
          const value = field => field?.manualValue ?? field?.sourceValue ?? null;
          const {title,summary,category,organizer} = row.metadata;
          const verified = row.verified && !row.conflict;
          const cover = draftPreview ? packagedCover(id,row.cardHandle,bundle,row.metadata.image?.manualValue ?? null) : null;
          const projection = cover ? readLocalProjection(row,documentId) : null;
          let localPresentation;
          if (projection) {
            const observations = store.sourceMetrics(row);
            const metrics = Object.keys(observations).length ? historicalMetrics(projection.approvedMetrics,observations) : projection.approvedMetrics;
            localPresentation = {...privatePortalColor(projection,choice,value(category),settings),
              metrics:{values:metrics?.values ?? []}};
          }
          return [{
            id, documentId, title:value(title) ?? row.title, description:value(summary),
            category:value(category), organizer:value(organizer), hasCover:row.hasCardImage || !!cover,
            ...(cover ? {localCoverHandle:cover.handle,localCoverUrl:cover.asset.url,localPresentation} : {}),
            raised:verified ? row.raised : null, target:verified ? row.target : null,
            comparable:verified && row.comparable,
            supporters:row.supporters?.value ?? null,
          }];
        });
        if (draftPreview) stageMissingProjections(rows,authorization);
        return json(res,{settings,rows});
      }
      if (mediaRoute) {
        const [ , sourceId, name ] = mediaRoute;
        if (home.read(true).historical.some(row=>row.id===sourceId && row.selected) ||
            home.read().historical.some(row=>row.id===sourceId && row.selected)) {
          const packaged = [...Object.values(privateIndex()[sourceId] ?? {}),...Object.values(acceptanceCache.read(sourceId))]
            .find(asset=>asset.file===name);
          if (packaged) return await sendPackagedMedia(req,res,path.join(privateRoot,sourceId,name),packaged);
        }
        const image = store.localReviewImage(mediaRoute[1], mediaRoute[2]);
        if (!image) return res.writeHead(404).end();
        return res.writeHead(200, {'Content-Type':image.mime, 'Content-Length':image.bytes.length,
          'X-Content-Type-Options':'nosniff'}).end(req.method === 'HEAD' ? undefined : image.bytes);
      }
      if (reviewRoute) return json(res,metadataReview.read());
      if (req.method === 'PATCH') {
        const input = await body(req);
        if (Object.hasOwn(input ?? {},'metadataReview')) return json(res,await metadataReview.apply(input.metadataReview,authorization));
        const commands = input?.commands;
        const organizations = new Map();
        if (Array.isArray(commands) && commands.length <= catalogueRows.length) {
          for (const command of commands) {
            if (command?.organizationId === undefined) continue;
            const id = command.organizationId;
            if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
              return json(res, {error:'invalid-organization'}, 422);
            }
            if (!organizations.has(id)) organizations.set(id, await lookupOrganization(id,authorization));
            if (!organizations.get(id)) return json(res, {error:'invalid-organization'}, 422);
            command.fields = {...command.fields, organizer:organizations.get(id)};
          }
        }
        const updated = store.update(commands, false, organizations);
        const selected = new Set(home.read(true).historical.filter(row => row.selected).map(row => row.id));
        const bundle = privateBundle();
        return json(res, {rows:updated.map(row => {
          const cover = selected.has(row.id) ? packagedCover(row.id, row.cardHandle, bundle, row.metadata.image?.manualValue ?? null) : null;
          return {...row, ...coverProjection(row, cover)};
        })});
      }
      if (previewRoute) {
        const preview = await store.structuralPreview(previewRoute[1], authorization, previewRoute[2] ?? '');
        if (!preview && previewRoute[2]) return res.writeHead(404).end();
        return previewResponse(preview ?? store.preview(previewRoute[1]),'local-' + previewRoute[1]);
      }
      if (coverRoute) {
        const sourceId = coverRoute[1];
        const draftSelection = home.read(true).historical.some(row=>row.id===sourceId && row.selected);
        const selection = draftSelection ? store.cardCoverSelection(sourceId) : null;
        const staged = selection ? packagedCover(sourceId,selection.cardHandle,privateBundle(),selection.metadata.image?.manualValue ?? null) : null;
        if (staged) return json(res, staged);
        const cover = await store.cardCover(sourceId, authorization);
        if (!cover) return res.writeHead(404).end();
        if (draftSelection) {
          const cached = Object.values(acceptanceCache.read(sourceId)).find(asset=>asset.sourceUrl===cover.asset.url);
          if (cached && /^[a-f0-9]{64}\.webp$/.test(cached.file)) {
            return json(res,{archiveId:`local-${sourceId}`,asset:{...cover.asset,
              url:`${endpoint}/local-${sourceId}-r7/media/${cached.file}`}});
          }
        }
        return json(res,cover);
      }
      const bundle = privateBundle();
      const {blockerCounts = {}, candidates = []} = bundle;
      const launchCandidates = new Set(candidates);
      const current = store.list().map(row=>({...row,
        ...(Object.hasOwn(blockerCounts,row.id) ? {privateMediaBlockers:blockerCounts[row.id]} : {}),
        ...(launchCandidates.has(row.id) ? {launchCandidate:true} : {}),
      }));
      if (compactRoute?.[1] && compactRoute[1] !== 'sample') {
        const row = current.find(candidate => candidate.id === compactRoute[1]);
        return row ? json(res, {imageOptions:row.imageOptions}) : res.writeHead(404).end();
      }
      if (factsRoute) {
        const row = current.find(item => factsRoute[2] ? item.id === factsRoute[2] : item.archiveId === factsRoute[1]);
        if (!row) return res.writeHead(404).end();
        const {manager, location, category, title, summary, organizer, hero} = row.metadata;
        return json(res, {manager, location, category, title, summary, organizer, hero,
          ...(/^-(?:r[567]|sample)$/.test(factsRoute[3] ?? '') ? {showCatalogStrip:true} : {})});
      }
      const counts = current.reduce((totals, row) => {
        totals[row.outcome]++;
        return totals;
      }, {success: 0, failed: 0, unknown: 0});
      const draft = compactRoute || selectedIndex ? home.read(true) : null;
      const chosen = new Map((draft?.historical ?? []).filter(row => row.selected).map((row,order) => [row.id,{...row,order}]));
      if (selectedIndex) {
        const index = new Map(current.map(row => [row.id,row]));
        const rows = Array.from(chosen, ([id, selection]) => {
          const row = index.get(id);
          if (!row) return null;
          const cover = packagedCover(id, row.cardHandle,bundle,row.metadata.image?.manualValue ?? null);
          const {imageOptions, mediaCandidates, evidence, reviewEvidence, decision, ...compact} = row;
          const metadata = Object.fromEntries(Object.entries(row.metadata).map(([field, value]) => [field,{
            sourceValue:value.sourceValue, manualValue:value.manualValue, proposal:value.proposal, canonicalId:value.canonicalId,
          }]));
          return {...compact, metadata, hasCardImage:!!cover || compact.hasCardImage, imageOptions:[], ...coverProjection(row, cover),
            order:selection.order, accent:privatePortalAccent(null,selection,row.metadata.category.manualValue ?? row.metadata.category.sourceValue,draft), mediaStatus:cover
              ? row.privateMediaBlockers ? 'partial' : 'complete' : 'missing-cover'};
        }).filter(Boolean);
        return json(res,{rows,counts,located:catalog.located,total:current.length,preparation:current.filter(row=>row.preparation).length,planned:current.filter(row=>row.planned).length,draftRevision:draft.revision},200,6);
      }
      const rows = compactRoute ? current.filter(row => compactRoute[1] !== 'sample' || row.templatePreviewId)
        .map(({imageOptions, mediaCandidates, metadata, evidence, reviewEvidence, decision, sourceId, publishedOn, endDate, ...row}) => {
          const cover = chosen.has(row.id) ? packagedCover(row.id,row.cardHandle,bundle,metadata.image?.manualValue ?? null) : null;
          return {...row, hasCardImage:!!cover || row.hasCardImage, imageOptions:[], ...coverProjection({id:row.id, metadata}, cover),
            metadata:Object.fromEntries(Object.entries(metadata).map(([key, {history, ...field}]) => [key,field]))};
        }) : current;
      return compactRoute ? json(res, {rows, counts, located:catalog.located}, 200, 9) :
        json(res, {rows, counts, excluded, located:catalog.located, snapshot:catalog.snapshot});
    } catch (error) {
      if (diagnosticRoute && !error.status) {
        process.stderr.write(`[portal] request failed (${error.cause?.code ?? error.code ?? error.name ?? 'Error'})\n`);
      }
      return json(res, {error: error.status ? error.code : 'local-unavailable'}, error.status ?? 503);
    }
  });
}

if (require.main === module) {
  createServer().listen(4201, '127.0.0.1', () => process.stdout.write('HIST-11A local API listening on 127.0.0.1:4201\n'));
}

module.exports = { createServer, outcome, verifySuperAdmin, privatePortalAccent };

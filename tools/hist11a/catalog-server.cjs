'use strict';

const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const {gzipSync} = require('node:zlib');
const { createPortalStore } = require('./portal-store.cjs');
const catalog = require('./catalog.json');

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

async function body(req) {
  const data = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 512_000) return null;
    data.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(data).toString('utf8')); } catch { return null; }
}

async function readArchive(url, authorization, discard = false) {
  if (process.platform === 'win32') {
    // Schannel uses the Windows trust store, including the local network's CA.
    return new Promise((resolve, reject) => {
      const curl = spawn('curl.exe', ['--disable', '--silent', '--max-time', '20',
        ...(discard ? ['--output', 'NUL'] : []), '--write-out', '\n%{http_code}', '--config', '-', '--url', url],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      const output = [];
      curl.stdout.on('data', data => output.push(data));
      curl.stdin.on('error', reject);
      curl.on('error', reject);
      curl.on('close', code => {
        if (code !== 0) return reject(new Error('Archive request unavailable'));
        const response = Buffer.concat(output).toString('utf8');
        const split = response.lastIndexOf('\n');
        resolve({status:Number(response.slice(split + 1)), body:response.slice(0, split)});
      });
      curl.stdin.end(`header = "Authorization: ${authorization}"\n`);
    });
  }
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

function createServer(verify = verifySuperAdmin, directory = path.join(__dirname, 'local')) {
  const supplementalPath = path.join(directory, 'reviewed-source.json');
  const additional = fs.existsSync(supplementalPath) ? JSON.parse(fs.readFileSync(supplementalPath, 'utf8')) : [];
  const admitted = new Set(additional.map(row => row.id));
  const reviewPath = path.join(directory, 'recovery', 'unpublished-review.json');
  const reviewed = fs.existsSync(reviewPath) ? JSON.parse(fs.readFileSync(reviewPath, 'utf8')) : [];
  const testRows = new Set(['1199', ...reviewed.filter(row => row.status === 'explicit-test-marker').map(row => row.id)]);
  const rows = [...catalog.campaigns, ...additional].map(presentRow);
  const excluded = catalog.exclusions.reduce((totals, row) => {
    if (admitted.has(row.id)) return totals;
    const reason = testRows.has(row.id) ? 'test' : row.reason;
    totals[reason] = (totals[reason] ?? 0) + 1;
    return totals;
  }, {});
  const store = createPortalStore(directory, rows, readArchive);
  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Origin, Accept-Encoding');
    const factsRoute = new RegExp('^' + endpoint + '/(?:([a-f0-9-]{36})|local-([0-9]+)(-r[234567]|-sample)?)/hero$').exec(req.url);
    const previewRoute = new RegExp('^' + endpoint + '/local-([0-9]+)(-r[234567]|-sample|-related|-batch|-template|-template-r2)?/preview$').exec(req.url);
    const launchRoute = new RegExp('^' + endpoint + '/([a-f0-9-]{36})/launch-preview(?:[?]revisionId=([a-f0-9-]{36}))?$').exec(req.url);
    const mediaRoute = new RegExp('^' + endpoint + '/local-([0-9]+)(?:-r[4567]|-sample)/media/([a-f0-9]{64}\\.(?:jpg|png|webp))$').exec(req.url);
    const coverRoute = new RegExp('^' + endpoint + '/portal/([0-9]+)/cover$').exec(req.url);
    const compactRoute = new RegExp('^' + endpoint + '/portal(?:/(sample|[0-9]+))?$').exec(req.url);
    if (req.url !== endpoint && !compactRoute && !coverRoute && !factsRoute && !previewRoute && !launchRoute && !mediaRoute) return res.writeHead(404).end();
    if (req.headers.origin && req.headers.origin !== origin) return res.writeHead(403).end();
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      return res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, PATCH',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      }).end();
    }
    if (req.method !== 'GET' && !(req.method === 'PATCH' && (req.url === endpoint || ['-batch','-template','-template-r2'].includes(previewRoute?.[2])))) {
      return res.writeHead(405, {Allow: 'GET, PATCH, OPTIONS'}).end();
    }
    const authorization = req.headers.authorization;
    if (!authorization || !/^Bearer [\w.-]+$/.test(authorization)) return res.writeHead(401).end();
    try {
      if (launchRoute) {
        const preview = await store.launchPreview(launchRoute[1], authorization, launchRoute[2]);
        return preview ? json(res, preview) : res.writeHead(404).end();
      }
      if (req.method === 'PATCH' && ['-batch','-template','-template-r2'].includes(previewRoute?.[2])) {
        return json(res, await store.saveBatch(previewRoute[1], authorization, await body(req), previewRoute[2]));
      }
      if (previewRoute && previewRoute[2]) {
        const preview = await store.structuralPreview(previewRoute[1], authorization, previewRoute[2]);
        return preview ? json(res, preview) : res.writeHead(404).end();
      }
      const status = await verify(authorization);
      if (status !== 200) return res.writeHead([401, 403].includes(status) ? status : 503).end();
      if (mediaRoute) {
        const image = store.localReviewImage(mediaRoute[1], mediaRoute[2]);
        if (!image) return res.writeHead(404).end();
        return res.writeHead(200, {'Content-Type':image.mime, 'Content-Length':image.bytes.length,
          'X-Content-Type-Options':'nosniff'}).end(image.bytes);
      }
      if (req.method === 'PATCH') return json(res, {rows: store.update((await body(req))?.commands)});
      if (previewRoute) {
        const preview = await store.structuralPreview(previewRoute[1], authorization, previewRoute[2] ?? '');
        if (!preview && previewRoute[2]) return res.writeHead(404).end();
        return json(res, preview ?? store.preview(previewRoute[1]));
      }
      if (coverRoute) {
        const cover = await store.cardCover(coverRoute[1], authorization);
        return cover ? json(res, cover) : res.writeHead(404).end();
      }
      const current = store.list();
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
      const rows = compactRoute ? current.filter(row => compactRoute[1] !== 'sample' || row.templatePreviewId)
        .map(({imageOptions, mediaCandidates, metadata, evidence, reviewEvidence, decision, sourceId, publishedOn, endDate, ...row}) => ({
          ...row, imageOptions:[],
          metadata:Object.fromEntries(Object.entries(metadata).map(([key, {history, ...field}]) => [key,field])),
        })) : current;
      return compactRoute ? json(res, {rows, counts, located:catalog.located}, 200, 9) :
        json(res, {rows, counts, excluded, located:catalog.located, snapshot:catalog.snapshot});
    } catch (error) {
      return json(res, {error: error.status ? error.code : 'local-unavailable'}, error.status ?? 503);
    }
  });
}

if (require.main === module) {
  createServer().listen(4201, '127.0.0.1', () => process.stdout.write('HIST-11A local API listening on 127.0.0.1:4201\n'));
}

module.exports = { createServer, outcome, verifySuperAdmin };

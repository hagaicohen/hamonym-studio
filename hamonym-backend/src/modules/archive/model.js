'use strict';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const fs = require('node:fs');
const catalogPath = process.env.HAM_ARCHIVE_CATEGORY_CATALOG_FILE;
let catalog;
const categories = {
  has(key) {
    if (!catalog) {
      if (!catalogPath) {
        catalog = new Set(require('../campaigns/catalog.generated.json').archive);
        return catalog.has(key);
      }
      const text = fs.readFileSync(catalogPath,'utf8');
      const declaration = /CAMPAIGN_CATEGORY_CATALOG[^=]*=\s*(\[[^\r\n]+\]);/.exec(text);
      if (!declaration) throw new Error('Canonical campaign category catalog is unavailable');
      const rows = JSON.parse(declaration[1]);
      catalog = new Set(rows.map(row=>row.id));
      if(!catalog.size||catalog.size!==rows.length||rows.some(row=>!row.id))throw new Error('Invalid category catalog');
    }
    return catalog.has(key);
  }
};
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const decimal = x => typeof x === 'string' && /^\d{1,24}(?:\.\d{1,10})?$/.test(x);
const clean = (x, max = 2000) => typeof x === 'string' ? x.replace(/[<>]/g, '').trim().slice(0, max) : '';

function slug(value) {
  const s = typeof value === 'string' ? value.normalize('NFC').trim().toLowerCase() : '';
  if (!/^[a-z0-9\u05d0-\u05ea][a-z0-9\u05d0-\u05ea-]{0,119}$/.test(s)) fail(400, 'Invalid archive slug');
  return s;
}
function locale(value) {
  if (!['he','en'].includes(value)) fail(400, 'Invalid archive locale');
  return value;
}
function document(input) {
  const raw = input?.content?.story?.blocks ?? [];
  if (!Array.isArray(raw) || raw.length > 500) fail(422, 'Invalid story blocks');
  const blocks = raw.map((b, i) => {
    if (!object(b) || b.type !== 'text' || typeof b.value !== 'string' || b.value.length > 10000) fail(422, 'Invalid story block');
    return { id: 'archive-story-' + i, type: 'text', value: clean(b.value, 10000) };
  });
  const template = input?.template ?? 'nature';
  if (!['nature','panorama','slider','donation'].includes(template)) fail(422,'Invalid archive template');
  return { template, content: { hero: { subtitle: clean(input?.content?.hero?.subtitle, 250) }, story: { blocks } }, animateApprovedMetrics: input?.animateApprovedMetrics === true };
}
function metric(m) {
  const { metricKey, unit, currency, value, sourceId, reviewState } = m;
  const allowed = { raised: ['money','buyers','subscriptions','supporters'], target: ['money','buyers','subscriptions','supporters'],
    progress_pct: ['percent'], supporters: ['supporters'], buyers: ['buyers'], subscriptions: ['subscriptions'] };
  if (!Object.hasOwn(allowed, metricKey) || !allowed[metricKey].includes(unit)
    || !['pending','approved','rejected'].includes(reviewState)
    || (unit === 'money' ? !/^[A-Z]{3}$/.test(currency || '') : currency != null)
    || (reviewState === 'approved' && (!decimal(value) || !uuid.test(sourceId || '')
      || (!['money','percent'].includes(unit) && !/^\d+$/.test(value))))) fail(422, 'Invalid metric');
  return { metricKey, unit, currency: currency ?? null, sourceId: sourceId ?? null, reviewState,
    value: reviewState === 'approved' ? value : null };
}
function approvedMetrics(rows) {
  const approved = rows.filter(m => m.review_state === 'approved' && decimal(m.approved_value)).map(m => ({
    key: m.metric_key, unit: m.unit, currency: m.currency, value: m.approved_value
  }));
  const raised = approved.find(m => m.key === 'raised') || approved.find(m => m.key === 'buyers' || m.key === 'subscriptions');
  const target = approved.find(m => m.key === 'target');
  const comparable = raised && target && raised.unit === target.unit && raised.currency === target.currency && Number(target.value) > 0;
  const progressExact = comparable ? percent(raised.value,target.value) : null;
  const progress = progressExact === null ? null : Number(progressExact);
  return { values: approved.filter(m => m.key !== 'progress_pct'), progress, progressExact, fill: progress === null ? null : Math.min(progress, 100) };
}
function percent(raised, target) {
  const units = v => {
    const [whole, fraction=''] = v.split('.');
    return BigInt(whole + fraction.padEnd(10,'0'));
  };
  const denominator=units(target);
  const hundredths=(units(raised)*10000n*2n+denominator)/(denominator*2n);
  return (hundredths/100n).toString()+'.'+(hundredths%100n).toString().padStart(2,'0');
}
module.exports = { approvedMetrics, categories, clean, decimal, document, fail, locale, metric, percent, slug, uuid };

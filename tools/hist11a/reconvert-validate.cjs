'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {loadDraft} = require('../hist05b-phase2a/archive/v2/archive-document.cjs');
const local = path.join(__dirname, 'local');
const batch = path.join(local, 'reconverted');
const read = (filename, fallback) => {
  try { return JSON.parse(fs.readFileSync(filename,'utf8')); }
  catch (error) { if (error.code === 'ENOENT' && fallback !== undefined) return fallback; throw error; }
};
const existing = read(path.join(local, 'metadata-enrichment.json'));
const proposed = read(path.join(batch, 'metadata-enrichment.json'));
const manual = read(path.join(local, 'admin-state.json'), {});
const rows = [...read(path.join(__dirname, 'catalog.json')).campaigns, ...read(path.join(local, 'reviewed-source.json'))];
const source = read(path.join(batch, 'conversion.json'));
const verified = read(path.join(local, 'recovery/remote-verified-bindings.json'));
const references = new Map(read(path.join(local, 'recovery/remote-preflight.json')).batches
  .flatMap(group => group.drafts.map(row => [row.sourceId,row.assets])));
const review = {};
for (const row of rows) {
  const id = row.id;
  try {
    if (source[id]?.state !== 'local') throw new Error(source[id]?.error ?? 'conversion-not-produced');
    const bundle = read(path.join(batch, 'drafts', id + '.json'));
    const capture = read(path.join(batch, 'captured-features', id + '.json'), null);
    const validate = document => loadDraft({principal:{isSuperAdmin:true}, storedDocument:{
      archiveDocumentFormat:2,documentFormatVersion:1,document,
    }});
    validate(bundle.document);
    if (capture?.document) {
      try { validate(capture.document); }
      catch {
        // A structural derivative may fail profile validation; the validated SQL draft stays available.
        delete capture.document;
        delete capture.rewards;
        capture.structuralError = 'archive-profile';
        fs.writeFileSync(path.join(batch, 'captured-features', id + '.json'), JSON.stringify(capture));
      }
    }
    const fields = manual[id]?.fields ?? {};
    const known = new Set(verified[id]?.handles ?? []);
    const approvedSources = new Set((references.get(id) ?? []).filter(asset => known.has(asset.remoteHandle))
      .map(asset => asset.source));
    const hasField = key => fields[key] ?? existing[id]?.[key]?.sourceValue ?? row.metadata[key]?.sourceValue ??
      existing[id]?.[key]?.proposal ?? row.metadata[key]?.proposal ?? proposed[id]?.[key]?.proposal;
    const missing = {};
    if (!bundle.document.content.story.blocks.length) missing.story = 1;
    if (!bundle.document.content.title.description && !fields.summary) missing.summary = 1;
    if (!hasField('category')) missing.category = 1;
    if (!hasField('location')) missing.location = 1;
    const metricsMissing = ['target','raised','supporters'].filter(key => row[key]?.value == null).length;
    if (metricsMissing) missing.metrics = metricsMissing;
    if (capture?.structuralError) missing.verifiedLayout = 1;
    if (!row.archiveId) {
      const unavailable = bundle.mediaManifest.filter(asset => !approvedSources.has(asset.sourceUrl)).length;
      if (unavailable) missing.unmatchedMediaReferences = unavailable;
      const hero = bundle.mediaManifest.find(asset => asset.id === bundle.annex.hero.assetId);
      if (!hero || !approvedSources.has(hero.sourceUrl)) missing.unverifiedHero = 1;
    }
    review[id] = {state:'local', missing};
  } catch (error) {
    review[id] = {state:'error', error:error.message};
  }
}
const records = Object.values(review);
const counts = {converted:records.filter(row => row.state === 'local').length,
  failed:records.filter(row => row.state === 'error').length,
  withGaps:records.filter(row => Object.keys(row.missing ?? {}).length).length};
fs.writeFileSync(path.join(batch,'review.json'), JSON.stringify(review,null,2) + '\n');
fs.writeFileSync(path.join(batch,'summary.json'), JSON.stringify(counts,null,2) + '\n');
console.log(counts);

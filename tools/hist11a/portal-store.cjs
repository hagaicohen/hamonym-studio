'use strict';

const fs = require('node:fs');
const {createHash, randomUUID} = require('node:crypto');
const templateDefaults = require('./historical-template-defaults.json');
const path = require('node:path');
const approvedRevisions = read(path.join(__dirname,'approved-preview-revisions.json'),{});
const { loadDraft } = require('../hist05b-phase2a/archive/v2/archive-document.cjs');
const { createPortalSettings } = require('./portal-settings.cjs');

const textFields = {title: 300, summary: 2000, tags: 300, organizer: 300, manager: 200, location: 150};
const editable = [...Object.keys(textFields), 'category', 'hero', 'image'];
const taxonomy = require('../../src/app/shared/config/category-catalog.json');
const categories = new Map(taxonomy.filter(row=>row.campaign).map(row=>[row.id,row.campaign]));

function fail(status, code) {
  throw Object.assign(new Error(code), {status, code});
}

function read(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

function applyRelatedGroup(document, {heading, items}) {
  const story = document.content.story;
  const sections = story.blocks.find(block => block.type === 'sections');
  const blocks = sections?.sections[0]?.blocks ?? story.blocks;
  const primary = /^#[a-f0-9]{6}$/i.test(document.theme?.primary ?? '') ? document.theme.primary : '#246f65';
  const tint = (weight) => '#' + [1, 3, 5].map(offset =>
    Math.round(255 + (parseInt(primary.slice(offset, offset + 2), 16) - 255) * weight)
      .toString(16).padStart(2, '0')).join('');
  const styled = (style) => ({desktop:style, mobile:{...style}});
  const text = (id, value, style = {}, options = {}) => ({
    type:'text', id:'related-' + id, value, style:styled({align:'center', ...style}), ...options,
  });
  const container = (id, layout, children, style = {}) => ({
    type:'container', id:'related-' + id, layout:String(layout), mobileLayout:'stack',
    children, style:styled(style),
  });
  const escapeMarkup = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cards = items.map(({rank, title, amount, url}) => container('card-' + rank, 1, [
    text(rank + '-rank', rank, {}, {presentation:'badge'}),
    text(rank + '-name', escapeMarkup(title), {color:primary}, {linkUrl:url}),
    ...((typeof amount === 'number' || typeof amount === 'string' && amount.trim()) && Number.isFinite(Number(amount))
      ? [text(rank + '-amount', '<strong>' + Number(amount).toLocaleString('he-IL') + '</strong>', {color:primary,fontSize:18})] : []),
  ], {background:tint(.06),borderRadius:12,padding:12}));
  const group = container('group', 1, [
    text('heading', '<h3>' + escapeMarkup(heading) + '</h3>', {color:primary,fontSize:19}),
    container('cards', cards.length, cards),
  ], {background:'#ffffff',borderWidth:1,borderColor:tint(.22),borderRadius:16,padding:14,margin:0});
  const entities = {'&amp;':'&', '&quot;':'"', '&#39;':"'", '&nbsp;':' ', '&lt;':'<', '&gt;':'>'};
  const visible = value => String(value ?? '').replace(/<[^>]+>/g, '')
    .replace(/&(?:amp|quot|nbsp|lt|gt|#39);/g, entity => entities[entity]).replace(/\s+/g, ' ').trim();
  const match = blocks.findIndex(block => block.type === 'text' && visible(block.value) === heading);
  const old = blocks.slice(match + 1, match + 1 + items.length * 3);
  const replacesFlattened = match >= 0 && old.length === items.length * 3 && items.every(({rank,title,amount}, index) => {
    const [rankBlock,titleBlock,amountBlock] = old.slice(index * 3,index * 3 + 3);
    return [rankBlock,titleBlock,amountBlock].every(block => block.type === 'text') &&
      visible(rankBlock.value) === rank && visible(titleBlock.value) === title &&
      visible(amountBlock.value).replace(/[^0-9.]/g, '') === amount;
  });
  if (replacesFlattened) blocks.splice(match, 1 + old.length, group);
  else blocks.unshift(group);
}

const persistedRevision = Symbol('persistedRevision');
const same = (left,right) => JSON.stringify(left) === JSON.stringify(right);
const designFields = [
  ['template'], ['content','hero','splitEnabled'], ['content','hero','splitRatio'],
  ['content','hero','showText'], ['content','hero','showTextMobile'],
  ...Object.keys(templateDefaults.donatePresentation).map(key => ['content','donatePresentation',key]),
];
const designValue = (document, path) => path.reduce((value,key) => value?.[key], document);
const changedDesign = (before, after) => designFields.filter(path =>
  !same(designValue(before,path),designValue(after,path))).map(path => path.join('.'));

function applyHistoricalDefaults(document, overrides, heroLayout) {
  const available = path => !overrides.includes(path);
  if (available('template') && heroLayout !== 'regular') document.template = templateDefaults.template;
  for (const [key,value] of Object.entries(templateDefaults.hero)) {
    if (available('content.hero.' + key)) document.content.hero[key] = value;
  }
  if (['regular','split'].includes(heroLayout) && available('content.hero.splitEnabled')) {
    document.content.hero.splitEnabled = heroLayout === 'split';
  }
  document.content.donatePresentation ??= {};
  for (const [key,value] of Object.entries(templateDefaults.donatePresentation)) {
    if (available('content.donatePresentation.' + key)) document.content.donatePresentation[key] = value;
  }
}

function historicalMetrics(metrics, observations = {}) {
  const keys = ['raised','target','supporters'];
  const sources = {};
  const observed = keys.flatMap(key => {
    const metric = observations[key];
    if (!metric || !/^\d{1,12}(?:\.\d{1,2})?$/.test(metric.value)) return [];
    if (key === 'supporters' && (metric.unit !== 'supporters' || !/^\d+$/.test(metric.value))) return [];
    if (key === 'target' && metric.unit === 'unresolved') return [];
    if (metric.unit === 'money' && !/^[A-Z]{3}$/.test(metric.currency ?? '')) return [];
    sources[key] = 'WordPress catalog observation';
    return [{key, unit:metric.unit, currency:metric.currency, value:metric.value}];
  });
  const byKey = new Map(metrics.values.map(metric => [metric.key,metric]));
  for (const metric of observed) {
    if (byKey.has(metric.key)) delete sources[metric.key];
    else byKey.set(metric.key,metric);
  }
  const raised = byKey.get('raised');
  const target = byKey.get('target');
  const match = !!raised && !!target && Number(target.value) > 0 && raised.unit !== 'unresolved' &&
    raised.unit === target.unit && raised.currency === target.currency;
  if (target && (Number(target.value) <= 0 || (raised && !match))) {
    byKey.delete('target');
    delete sources.target;
  }
  const progress = match ? Math.round(Number(raised.value) / Number(target.value) * 1000) / 10 : null;
  return {animate:false, values:[...byKey.values()], progress, progressExact:progress === null ? null : String(progress),
    fill:progress === null ? null : Math.min(100,progress), sources};
}

function corroboratedHistoricalMetrics(row, extracted) {
  if (row.conflict) return {};
  if (row.verified) return row;
  const kinds = {raised:'raised',target:'goal',supporters:'participants'};
  return Object.fromEntries(Object.entries(kinds).flatMap(([field,kind]) => {
    const source = row[field];
    if (!source || !['money','supporters'].includes(source.unit)) return [];
    const candidates = extracted.filter(metric=>metric.kind===kind && metric.scope==='root' &&
      metric.state==='observed' && metric.evidenceIds?.length);
    return candidates.length && candidates.every(metric=>metric.unit===source.unit &&
      metric.value===source.value && metric.currency===source.currency) ? [[field,source]] : [];
  }));
}

function combineSourceRewards(approved, source) {
  const output = approved.map(reward => ({...reward}));
  const used = new Set();
  const key = reward => String(reward.name).normalize('NFC').replace(/\s+/g,' ').trim() + '|' + (reward.amount ?? '');
  for (const reward of source) {
    const index = output.findIndex((item,i) => !used.has(i) && (item.id === reward.id || key(item) === key(reward)));
    if (index < 0) {
      used.add(output.length);
      output.push(reward);
    } else {
      used.add(index);
      const original = output[index];
      output[index] = {...reward,...original,description:original.description || reward.description,image:original.image || reward.image};
    }
  }
  return output;
}

function mediaCompanionDigest(markup) {
  const entities = {amp:'&',quot:'"',apos:"'",nbsp:' ',lt:'<',gt:'>'};
  const value = markup.replace(/<[^>]*>/g,'').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(entity,key) => {
    if (!key.startsWith('#')) return entities[key.toLowerCase()] ?? entity;
    const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2),16) : Number(key.slice(1));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
  return createHash('sha256').update(value.replace(/\s+/gu,' ').trim().normalize('NFC')).digest('hex');
}

function applySourceStoryMedia(blocks, evidence, allowPair = true) {
  return blocks.flatMap((block,index) => {
    if (block.type === 'container') {
      return [{...block,children:applySourceStoryMedia(block.children ?? [],evidence,String(block.layout) === '1')}];
    }
    if (block.type === 'sections') return [{...block,sections:block.sections.map(section => ({
      ...section,blocks:applySourceStoryMedia(section.blocks,evidence),
    }))}];
    if (block.type === 'text') {
      if (!allowPair) return [block];
      const before = blocks[index-1];
      const next = blocks[index+1];
      if (sourceMediaPair(before,block,evidence) ||
          (sourceMediaPair(next,block,evidence) && !sourceMediaPair(next,blocks[index+2],evidence))) return [];
      return [block];
    }
    if (block.type !== 'image' || block.imageFit !== 'contain') return [block];
    const descriptor = evidence[block.value];
    if (!descriptor) return [block];
    const style = {...block.style};
    for (const device of ['desktop','mobile']) {
      const saved = style[device] ?? {};
      const defaults = {};
      if (Number.isInteger(descriptor.height) && descriptor.height > 0 && descriptor.height <= 1000) defaults.height = descriptor.height;
      if (['left','right','center'].includes(descriptor.align)) defaults.align = descriptor.align;
      if (Object.keys(defaults).length) style[device] = {...defaults,...saved};
    }
    const image = Object.keys(style).length ? {...block,style} : block;
    if (!allowPair) return [image];
    const following = blocks[index+1], preceding = blocks[index-1];
    const text = sourceMediaPair(block,following,evidence) ? following :
      sourceMediaPair(block,preceding,evidence) && !sourceMediaPair(blocks[index-2],preceding,evidence) ? preceding : null;
    if (!text) return [image];
    return [{id:'archive-story-media-' + createHash('sha256').update(block.id).digest('hex').slice(0,24),
      type:'container',layout:'2',mobileLayout:descriptor.mobile === 'columns' ? 'columns' : 'stack',
      children:descriptor.imageFirst ? [image,text] : [text,image]}];
  });
}

function sourceMediaPair(image, text, evidence) {
  return image?.type === 'image' && image.imageFit === 'contain' && text?.type === 'text' &&
    evidence[image.value]?.companion === mediaCompanionDigest(text.value);
}

function applySourceTabs(document, evidence) {
  if (!evidence.tabs.length) return;
  const story = document.content.story;
  const current = story.blocks.find(block => block.type === 'sections');
  const remaining = [...(current?.sections ?? [])];
  const normalized = title => title.normalize('NFC').replace(/\s+/g,' ').trim();
  const isMain = section => /^(?:קמפיין|סיפור(?: הקמפיין)?|מחנה הקיץ|story|campaign)$/iu.test(normalized(section.title));
  const inSourceOrder = evidence.tabs.map(tab => {
    const index = remaining.findIndex(section => normalized(section.title) === normalized(tab.title) ||
      (tab.main && isMain(section)));
    const existing = index < 0 ? null : remaining.splice(index,1)[0];
    const source = evidence.capturedSections.find(section => normalized(section.title) === normalized(tab.title));
    if (existing && !existing.id.startsWith('archive-source-tab-')) return {...existing,title:tab.title};
    if (source?.blocks.length) return source;
    if (tab.main && !current && story.blocks.length) {
      return {id:'archive-r5-main',title:tab.title,blocks:story.blocks};
    }
    return existing ?? {id:'archive-source-tab-' + tab.key,title:tab.title,blocks:[
      {id:'archive-source-tab-' + tab.key + '-unavailable',type:'text',value:'<p>התוכן אינו זמין לתצוגה.</p>'},
    ]};
  });
  if (current) current.sections = [...inSourceOrder,...remaining];
  else {
    const extra = !evidence.tabs.some(tab => tab.main) && story.blocks.length ?
      [{id:'archive-r5-main',title:'סיפור הקמפיין',blocks:story.blocks}] : [];
    story.blocks = [{id:'archive-r5-story-tabs',type:'sections',displayMode:'tabs',mobileDisplayMode:'tabs',
      sections:[...extra,...inSourceOrder]}];
  }
  document.visible.story = true;
}

function addUnavailableSourceTabs(document, sourceTabs) {
  if (!sourceTabs.length) return;
  const story = document.content.story;
  const current = story.blocks.find(block => block.type === 'sections');
  const normalize = title => title.normalize('NFC').trim();
  const sections = sourceTabs.filter(tab =>
    !current?.sections.some(section => normalize(section.title).includes(normalize(tab.title))))
    .map(tab => ({id:'archive-source-tab-' + tab.key,title:tab.title,blocks:[
      {id:'archive-source-tab-' + tab.key + '-unavailable',type:'text',value:'<p>התוכן אינו זמין לתצוגה.</p>'},
    ]}));
  if (!sections.length) return;
  if (current) current.sections.push(...sections);
  else story.blocks = [{id:'archive-r4-story-tabs',type:'sections',displayMode:'tabs',mobileDisplayMode:'tabs',
    sections:[...(story.blocks.length ? [{id:'archive-r4-story-main',title:'סיפור הקמפיין',blocks:story.blocks}] : []),...sections]}];
  document.visible.story = true;
}

function restoreSourceUpdates(document, source, bindings, embeds) {
  const updateTitle = /^(?:עדכונ|updates?)/iu;
  const story = document.content.story;
  const current = story.blocks.find(block => block.type === 'sections');
  if (current?.sections.some(section => updateTitle.test(section.title))) return;
  const sourceSections = source.content.story.blocks.find(block => block.type === 'sections')?.sections ?? [];
  const update = sourceSections.find(section => updateTitle.test(section.title));
  if (!update) return;

  const approved = value => bindings[value]?.reviewStatus === 'approved' || Object.hasOwn(embeds ?? {}, value);
  const filter = nodes => nodes.flatMap(node => {
    if (node.type === 'image' || node.type === 'video') return approved(node.value) ? [node] : [];
    if (node.type === 'gallery') {
      const images = node.images.filter(approved);
      return images.length ? [{...node,images}] : [];
    }
    if (node.type === 'container') {
      const children = filter(node.children);
      return children.length ? [{...node,children}] : [];
    }
    return [node];
  });
  const restored = {...update,blocks:filter(update.blocks)};
  if (!restored.blocks.length) return;
  if (current) current.sections.push(restored);
  else story.blocks = [{id:'archive-story-sections',type:'sections',displayMode:'tabs',mobileDisplayMode:'tabs',
    sections:[...(story.blocks.length ? [{id:'archive-story-main',title:'סיפור הקמפיין',blocks:story.blocks}] : []),restored]}];
  document.visible.story = true;
}

function createPortalStore(directory, sourceRows, readArchive) {
  const ownerMetadata = read(path.join(directory,'r13-2-owner-metadata.json'),
    read(path.join(__dirname,'r13-2-owner-metadata.json'),{}));
  const portal = createPortalSettings(directory);
  const stateFile = path.join(directory, 'admin-state.json');
  const catalog = new Map(sourceRows.map(row => [row.id, row]));
  const state = read(stateFile, {});
  const sourceValue = (field) => field?.manualValue ?? field?.sourceValue ?? field?.proposal ?? null;
  const conversion = () => read(path.join(directory, 'conversion.json'), {});
  const batch = path.join(directory, 'reconverted');
  const templateDir = path.join(directory, 'default-template');
  const r2Dir = path.join(directory, 'default-template-r2');
  const sample = () => read(path.join(templateDir, 'index.json'), {ids:[]});
  const repairs = () => read(path.join(r2Dir, 'repair-index.json'), {});
  let r5Source;
  const r5Evidence = () => r5Source ??= read(path.join(r2Dir, 'r5-source.json'), {});
  let storyMediaEvidence;
  const storyMedia = () => storyMediaEvidence ??= read(path.join(directory,'historical-story-media.json'), {});
  const donorPreviewApprovals = [
    read(path.join(__dirname,'r5-donor-preview-approvals.json'),null),
    read(path.join(__dirname,'r6-donor-preview-approvals.json'),null),
  ].filter(Boolean);
  let donorEvidence;
  function approvedDonorCards(id) {
    const approval = donorPreviewApprovals
      .find(manifest => manifest.scope === 'private-preview-only' && manifest.rows[id])?.rows[id];
    if (!approval) return [];
    donorEvidence ??= read(path.join(r2Dir, 'r5-donor-approval-private.json'), {});
    const cards = donorEvidence[id];
    if (!Array.isArray(cards) || cards.length !== approval.count ||
        createHash('sha256').update(JSON.stringify(cards)).digest('hex') !== approval.sha256) return [];
    const ordinals = approval.ordinals && new Set(approval.ordinals);
    return cards.filter(card => !ordinals || ordinals.has(card.ordinal))
      .map(({displayName,amount,currency}) => ({displayName,amount,currency}));
  }

  const batchIndex = () => read(path.join(batch, 'review.json'), {});
  const enrichment = () => {
    const current = read(path.join(directory, 'metadata-enrichment.json'), {});
    const proposals = read(path.join(batch, 'metadata-enrichment.json'), {});
    return {...current, ...Object.fromEntries(Object.entries(proposals)
      .map(([id, fields]) => [id, {...fields, ...current[id]}]))};
  };
  let batchSources;
  const sourcesById = () => batchSources ??= new Map(read(path.join(directory, 'recovery/remote-preflight.json'), {})
    .batches?.flatMap(group => group.drafts.map(draft => [draft.sourceId,draft.assets])) ?? []);
  const transferred = () => read(path.join(directory, 'recovery/remote-import-checkpoint.json'), {}).rows ?? {};
  function localReviewImage(id, filename) {
    const recovery = path.join(directory, 'recovery');
    const images = read(path.join(recovery, id + '-r4-media.json'), {});
    const image = Object.values(images).find(item => item.file === filename);
    if (!image || !/^image\/(jpeg|png|webp)$/.test(image.mime)) return null;
    const bytes = fs.readFileSync(path.join(recovery, 'r4-media', filename));
    if (require('node:crypto').createHash('sha256').update(bytes).digest('hex') !== image.sha256) return null;
    return {bytes, mime:image.mime};
  }
  async function protectedPreview(id, authorization, revisionId) {
    const remote = await readArchive('https://hamonym-studio.onrender.com/api/platform/archive/campaigns/' +
      encodeURIComponent(id) + '/preview?variant=hist10a' + (revisionId ? '&revisionId=' + encodeURIComponent(revisionId) : ''), authorization);
    if (remote.status !== 200) fail([401,403,404].includes(remote.status) ? remote.status : 503, 'source-preview-unavailable');
    const original = JSON.parse(remote.body);
    if (original.canonical !== null || original.kind !== 'archive' || original.status !== 'ended' ||
        !original.convertedPreview?.unified) fail(503, 'invalid-private-source');
    return original;
  }
  function cardCoverSelection(sourceId) {
    const base = sourceRows.find(row => row.id === sourceId);
    return base ? rowFor(base, {}, {}, {}, transferred(), cardMedia(), null, []) : null;
  }
  async function cardCover(sourceId, authorization) {
    const row = cardCoverSelection(sourceId);
    if (!row?.archiveId || !row.hasCardImage) return null;
    const page = await protectedPreview(row.archiveId, authorization);
    const {document, bindings} = page.convertedPreview;
    const hero = document.content.hero ?? {};
    const handles = row.cardHandle ? [row.cardHandle] : [hero.videoPoster, hero.image];
    const preferred = handles.filter(handle => typeof handle === 'string' && Object.hasOwn(bindings, handle))
      .map(handle => bindings[handle]);
    const candidates = row.cardHandle || preferred.length ? preferred :
      Object.values(bindings).filter(binding => binding.role === 'hero');
    const asset = page.presentation.privateMedia?.find(media => media.role !== 'video' &&
      candidates.some(binding => binding.role === media.role && binding.ordinal === media.ordinal &&
        (binding.reviewStatus === 'approved' || binding.reviewedForPrivatePreview === true)));
    return asset ? {archiveId:row.archiveId, asset} : null;
  }
  function heroFacts(row) {
    const {manager, location, category, organizer} = row.metadata;
    return {manager, location, category, organizer, showCatalogStrip:true};
  }
  async function launchPreview(id, authorization, revisionId) {
    const transfer = transferred();
    const base = sourceRows.find(row => row.archiveId === id || transfer[row.id]?.remoteId === id);
    if (!base) return null;
    const approved = approvedRevisions[base.id];
    if (['pending-server-promotion','local-review'].includes(approved?.state)) {
      const preview = await structuralPreview(base.id, authorization, approved.variant);
      if (!preview) fail(503, 'approved-preview-unavailable');
      return {...preview, localApprovedRevision:approved.approval};
    }
    const original = await protectedPreview(id, authorization, revisionId ?? (approved?.state === 'promoted' ? approved.serverRevision : undefined));
    const row = rowFor(base, conversion(), enrichment(), recoveryExceptions(), transfer);
    const facts = heroFacts(row);
    const design = original.convertedPreview.document.content.campaignInfo ?? {};
    for (const field of ['manager','location','category']) {
      if (typeof design[field] === 'string' && design[field].trim()) {
        facts[field] = {...facts[field],sourceValue:design[field]};
      }
    }
    return {...original, historicalHeroFacts:facts, convertedPreview:{
      ...original.convertedPreview, sharedHistoricalPresentation:true, useSharedRewardsShortcut:true,
      compactHistoricalControls:true, attachCatalogToHero:true,
    }};
  }
  const batchEditPath = (id, variant) => path.join(variant === '-template-r2' ? r2Dir : variant === '-template' ? templateDir : batch, 'edits', id + '.json');
  const revision = document => createHash('sha256').update(JSON.stringify(document)).digest('hex');
  async function batchPreview(base, authorization, variant = '-batch') {
    const r2 = variant === '-template-r2';
    const defaults = (r2 || variant === '-template') ? sample() : null;
    const repair = (r2 || variant === '-batch') ? repairs()[base.id] : null;
    if (defaults && !defaults.ids.includes(base.id) && !repair) return null;
    if (batchIndex()[base.id]?.state !== 'local') return null;
    const bundle = read(path.join(defaults?.ids.includes(base.id) ? (r2 ? r2Dir : templateDir) : path.join(batch, 'drafts'), base.id + '.json'), null);
    if (!bundle) return null;
    const transfer = transferred()[base.id];
    const remoteId = base.archiveId ?? transfer?.remoteId;
    if (!remoteId) fail(503, 'private-archive-reference-unavailable');
    const approval = approvedRevisions[base.id];
    const corrected = r2 || (variant === '-batch' && approval?.state !== 'promoted');
    const related = read(path.join(directory, 'related-preview', base.id + '.json'), null);
    // Accepted designs and pilot data remain available under their original routes.
    const original = related ? await structuralPreview(base.id, authorization, '-related') :
      approval?.serverRevision ? await launchPreview(remoteId, authorization, approval.serverRevision) :
      await launchPreview(remoteId, authorization);
    const preserve = !!related || !!approval || !!base.archiveId ||
      ['edited-v2-preserved','existing-v2-preserved'].includes(transfer?.state);
    const preview = original.convertedPreview;
    const capture = read(path.join(batch, 'captured-features', base.id + '.json'), null);
    let document = preserve ? structuredClone(preview.document) : structuredClone(bundle.document);
    const row = rowFor(base, conversion(), enrichment(), recoveryExceptions(), transferred());
    let rewards = preview.rewards ?? [];
    if (!preserve) {
      const known = sourcesById().get(base.id) ?? [];
      const approved = new Map(known.filter(item => item.remoteHandle &&
        (preview.bindings[item.remoteHandle]?.reviewStatus === 'approved' ||
          Object.hasOwn(preview.approvedEmbeds ?? {}, item.remoteHandle)))
        .map(item => [item.source, item.remoteHandle]));
      if (capture?.document) document = structuredClone(capture.document);
      const aliases = new Map(bundle.mediaManifest.map(asset => [asset.handle, approved.get(asset.sourceUrl)]));
      const bind = value => {
        if (typeof value === 'string' && value.startsWith('hamonymmedia:')) return aliases.get(value) ?? (preview.bindings[value]?.reviewStatus === 'approved' || Object.hasOwn(preview.approvedEmbeds ?? {},value) ? value : '');
        if (Array.isArray(value)) return value.map(bind);
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key,x]) => [key, bind(x)]));
        return value;
      };
      document.content = bind(document.content);
      const hero = document.content.hero;
      const usable = hero.mediaType === 'video' ? hero.video : hero.image;
      if (!usable) {
        const old = preview.document.content.hero ?? {};
        if (old.video || old.image) {
          for (const field of ['mediaType','video','videoPoster','image']) {
            if (Object.hasOwn(old,field)) hero[field] = old[field];
          }
        }
      }
      const sqlRewards = bundle.annex.rewards.map(reward => ({
        id:reward.id, name:reward.title, description:reward.description ?? '',
        ...(reward.price?.currency === 'ILS' ? {amount:Number(reward.price.amount)} : {}),
        ...(aliases.get('hamonymmedia:' + reward.imageAssetId) ? {image:aliases.get('hamonymmedia:' + reward.imageAssetId)} : {}),
      }));
      const capturedRewards = (capture?.rewards ?? []).map(reward => ({...reward, image:bind(reward.image)}));
      if (corrected) rewards = combineSourceRewards(rewards, capturedRewards.length ? capturedRewards : sqlRewards);
      else {
        const names = new Set(rewards.map(reward => reward.name));
        rewards = [...rewards,...sqlRewards.filter(reward => !names.has(reward.name))];
        const imported = new Set(rewards.map(reward => reward.name));
        rewards.push(...capturedRewards.filter(reward => !imported.has(reward.name)));
      }
      document.content.donatePresentation ??= {amountStyle:'soft',rewardsPlacement:'integrated'};
    }
    const hero = document.content.hero;
    const title = row.metadata.title.manualValue;
    const summary = row.metadata.summary.manualValue;
    const organizer = row.metadata.organizer.manualValue;
    const heroLayout = row.metadata.hero.manualValue;
    if (title != null) hero.title = title;
    if (summary != null) document.content.title.description = summary;
    if (organizer != null) hero.subtitle = organizer;
    if (['regular','split'].includes(heroLayout)) hero.splitEnabled = heroLayout === 'split';
    if (!related && capture?.related) applyRelatedGroup(document, capture.related);
    if (defaults) {
      const manual = (r2 ? read(batchEditPath(base.id, '-template'), null) : null) ?? read(batchEditPath(base.id, '-batch'), null);
      if (manual) document = structuredClone(manual.document);
      else {
        document.template = defaults.settings.template;
        Object.assign(document.content.hero, defaults.settings.hero);
        if (['regular','split'].includes(heroLayout)) document.content.hero.splitEnabled = heroLayout === 'split';
        document.content.donatePresentation = {...defaults.settings.donatePresentation, ...document.content.donatePresentation};
      }
    }
    const fresh = corrected ? r5Evidence()[base.id] : null;
    if (fresh?.rewards?.length && transfer?.state !== 'edited-v2-preserved') {
      rewards = combineSourceRewards(rewards, fresh.rewards.map(reward => ({
        ...reward, image:preview.bindings[reward.image]?.reviewStatus === 'approved' ? reward.image : '',
      })));
    }
    if (corrected && !fresh?.rewards?.length && repair?.rewards?.length) {
      rewards = combineSourceRewards(rewards, repair.rewards);
    }
    if (corrected) {
      if (transfer?.state !== 'edited-v2-preserved') {
        restoreSourceUpdates(document, bundle.document, preview.bindings, preview.approvedEmbeds);
      }
      if (repair?.storyMissing && !document.content.story.blocks.length) document.visible.story = false;
      const modes = block => {
        if (block.type === 'text' && typeof block.value === 'string') {
          // SQL conversion can split a shortcode around an independently extracted image.
          block.value = block.value.replace(/\[\/?caption\b[^\]]*\]/gi, '');
        }
        if (block.type === 'sections' && block.sections.length > 1) {
          block.displayMode = 'tabs';
          block.mobileDisplayMode = 'tabs';
        }
        for (const child of block.children ?? []) modes(child);
        for (const section of block.sections ?? []) for (const child of section.blocks) modes(child);
      };
      for (const block of document.content.story.blocks) modes(block);
      document.visible.stats = true;
    }
    const edit = read(batchEditPath(base.id, variant), null);
    const editsBaseline = document;
    if (edit) document = structuredClone(edit.document);
    else if (corrected && transfer?.state !== 'edited-v2-preserved') {
      const knownTabs = read(path.join(r2Dir, 'source-tabs-r4.json'), {})[base.id] ?? [];
      if (fresh?.tabs?.length) applySourceTabs(document, fresh);
      else addUnavailableSourceTabs(document, knownTabs);
    }
    const manuallyEditedRemote = transfer?.state === 'edited-v2-preserved';
    const automaticStoryMedia = corrected && !edit && !manuallyEditedRemote && approval?.state !== 'promoted';
    const portalSettings = automaticStoryMedia ? portal.read() : null;
    const categoryId = row.metadata.category.manualValue ?? row.metadata.category.sourceValue;
    const portalAccent = portalSettings?.revision ? (
      portalSettings.historical.find(item => item.id === base.id)?.accent ??
      portalSettings.categories.find(item => item.id === categoryId)?.accent ??
      portalSettings.defaultAccent
    ) : undefined;
    const mediaEvidence = automaticStoryMedia ? Object.fromEntries(Object.entries(storyMedia()[base.id] ?? {})
      .filter(([handle]) => preview.bindings[handle]?.reviewStatus === 'approved')) : undefined;
    const historicalStoryMedia = mediaEvidence && Object.fromEntries(Object.entries(mediaEvidence)
      .map(([handle,{width,height,align,support,companion}]) => [handle,{width,height,align,support,side:!!companion}]));
    if (mediaEvidence) {
      document.content.story.blocks = applySourceStoryMedia(document.content.story.blocks, mediaEvidence);
    }
    const overrides = [...(edit?.designOverrides ?? (edit ? changedDesign(editsBaseline,document) : [])),
      ...(manuallyEditedRemote ? changedDesign(bundle.document,preview.document) : [])];
    if (variant === '-batch' && approval?.state !== 'promoted') {
      applyHistoricalDefaults(document, overrides, heroLayout);
    }
    const approvedDefault = corrected && !overrides.some(key => key === 'content.hero.showText' || key === 'content.hero.showTextMobile');
    if (corrected) {
      const tag = document.content.hero.tag;
      if (typeof tag === 'string' && /^(?:הקמפיין הסתיים|הקמפיין הסתים|הסתיים|campaign ended|campaign closed)[.!]?$/iu.test(tag.trim())) {
        delete document.content.hero.tag;
      }
    }
    const historicalDonors = [...(preview.historicalDonors ?? [])];
    if (corrected && original.canonical === null) {
      const key = card => JSON.stringify([card.displayName,card.amount,card.currency]);
      const existing = new Map();
      for (const card of historicalDonors) {
        const identity = key(card);
        existing.set(identity, (existing.get(identity) ?? 0) + 1);
      }
      for (const card of approvedDonorCards(base.id)) {
        const identity = key(card);
        const overlaps = existing.get(identity) ?? 0;
        if (overlaps) {
          existing.set(identity, overlaps - 1);
          continue;
        }
        historicalDonors.push(card);
      }
    }
    const boundMedia = new Set(JSON.stringify(document).match(/hamonymmedia:[a-z0-9-]+/g) ?? []);
    for (const reward of rewards) if (reward.image) boundMedia.add(reward.image);
    for (const partner of preview.partners ?? []) if (partner.handle) boundMedia.add(partner.handle);
    // Keep approved binding metadata available to Studio. Only referenced bytes enter the preview queue.
    const required = new Set(Object.entries(preview.bindings).filter(([handle]) => boundMedia.has(handle))
      .map(([,binding]) => binding.role + ':' + binding.ordinal));
    return {...original, ...(corrected ? {privateAcceptanceMetrics:historicalMetrics(original.approvedMetrics, !base.conflict ? base : {})} : {}), title:document.content.hero.title ?? original.title, excerpt:document.content.title.description, localBatchRevision:revision(document),
      localDesignOverrides:[...new Set(overrides)],
      [persistedRevision]:edit ? revision(edit.document) : null,
      historicalHeroFacts:heroFacts(row), historicalStoryMedia, portalAccent, portalColorEditable:automaticStoryMedia,
      presentation:{...original.presentation, template:document.template, privateMedia:(original.presentation.privateMedia ?? [])
        .filter(asset => required.has(asset.role + ':' + asset.ordinal))},
      convertedPreview:{...preview, document, rewards, historicalDonors, ...(corrected ? {historicalR7Defaults:true, summaryTitleOnly:approvedDefault} : {}), historicalSupportAmounts:preview.historicalSupportAmounts ?? capture?.amounts, sharedHistoricalPresentation:true,
        useSharedRewardsShortcut:true, compactHistoricalControls:true, attachCatalogToHero:true}};
  }
  async function saveBatch(id, authorization, request, variant) {
    const base = catalog.get(id);
    if (!base || typeof request?.revision !== 'string' || !request.document) fail(422, 'invalid-local-draft');
    const current = await batchPreview(base, authorization, variant);
    if (!current) fail(404, 'local-draft-unavailable');
    if (current.localBatchRevision !== request.revision) fail(409, 'local-draft-changed');
    const preview = current.convertedPreview;
    const handles = value => new Set(JSON.stringify(value).match(/hamonymmedia:[a-z0-9-]+/g) ?? []);
    const existing = handles(preview.document);
    for (const handle of handles(request.document)) {
      if (!existing.has(handle) && preview.bindings[handle]?.reviewStatus !== 'approved' &&
          !Object.hasOwn(preview.approvedEmbeds ?? {},handle)) fail(422, 'unapproved-local-media');
    }
    let document;
    try {
      ({document} = loadDraft({principal:{isSuperAdmin:true}, storedDocument:{
        archiveDocumentFormat:2, documentFormatVersion:1, document:request.document,
      }}));
    } catch { fail(422, 'invalid-archive-v2-document'); }
    const file = batchEditPath(id, variant);
    const latest = read(file, null);
    if ((latest ? revision(latest.document) : null) !== current[persistedRevision]) fail(409, 'local-draft-changed');
    const result = {revision:revision(document)};
    if (result.revision !== request.revision) {
      fs.mkdirSync(path.dirname(file), {recursive:true});
      const temp = file + '.' + randomUUID() + '.pending';
      const designOverrides = [...new Set([...current.localDesignOverrides, ...changedDesign(preview.document,document)])];
      fs.writeFileSync(temp, JSON.stringify({document, designOverrides}), {encoding:'utf8',mode:0o600,flag:'wx'});
      fs.renameSync(temp,file);
    }
    return result;
  }
  async function structuralPreview(id, authorization, variant = '') {
    const base = catalog.get(id);
    if (base && ['-batch','-template','-template-r2'].includes(variant)) return batchPreview(base, authorization, variant);
    if (base && variant === '-related') {
      const group = read(path.join(directory, 'related-preview', id + '.json'), null);
      if (!group) return null;
      const original = base.archiveId
        ? await launchPreview(base.archiveId, authorization)
        : await structuralPreview(id, authorization, '-sample');
      if (!original) return null;
      const {convertedPreview} = original;
      const document = structuredClone(convertedPreview.document);
      applyRelatedGroup(document, group);
      return {...original, convertedPreview:{...convertedPreview, document}};
    }
    const transfer = transferred()[id];
    if (!base || base.archiveId || transfer?.state !== 'verified') return null;
    const sample = variant === '-sample';
    const r7 = sample || variant === '-r7';
    const r6 = r7 || variant === '-r6';
    const r5 = r6 || variant === '-r5';
    const file = sample ? path.join(directory, 'sample/drafts', id + '.json') :
      path.join(directory, 'recovery', id + '-source-layout' + (r5 ? '-r4' : variant) + '.json');
    const candidate = read(file, null);
    if (!candidate) return null;
    const {document} = loadDraft({principal:{isSuperAdmin:true}, storedDocument:{
      archiveDocumentFormat:2, documentFormatVersion:1, document:candidate.document,
    }});
    const original = await protectedPreview(transfer.remoteId, authorization);
    const wanted = new Set(JSON.stringify(document).match(/hamonymmedia:[a-z0-9-]+/g) ?? []);
    if (sample) {
      const row = rowFor(base, conversion(), enrichment(), recoveryExceptions(), transferred());
      if (row.cardHandle) wanted.add(row.cardHandle);
      for (const partner of original.convertedPreview.partners ?? []) wanted.add(partner.handle);
    }
    for (const reward of candidate.rewards) if (reward.image) wanted.add(reward.image);
    const bindings = Object.fromEntries(Object.entries(original.convertedPreview.bindings).filter(([handle]) => wanted.has(handle)));
    const privateMedia = (original.presentation.privateMedia ?? []).filter(asset => Object.values(bindings)
      .some(binding => binding.role === asset.role && binding.ordinal === asset.ordinal));
    const observations = candidate.evidence.observations;
    const r4 = r5 || variant === '-r4';
    const rewards = candidate.rewards.map(reward => ({...reward}));
    if (r4) {
      const images = read(path.join(directory, 'recovery', id + '-r4-media.json'), {});
      const sources = new Map(candidate.evidence.rewards.map(item => [item.id, item.imageSource]));
      const handles = new Map();
      for (const reward of rewards) {
        if (reward.image && bindings[reward.image]) continue;
        const image = images[sources.get(reward.id)];
        if (!image || !/^[a-f0-9]{64}\.(?:jpg|png|webp)$/.test(image.file)) continue;
        if (!handles.has(image.file)) {
          const handle = 'hamonymmedia:' + image.sha256;
          const ordinal = 10000 + handles.size;
          bindings[handle] = {role:'gallery', ordinal, reviewStatus:'approved'};
          privateMedia.push({role:'gallery', ordinal, url:'/api/local/historical-campaigns/local-' + id + variant + '/media/' + image.file});
          handles.set(image.file,handle);
        }
        reward.image = handles.get(image.file);
      }
    }
    const privateSourceReview = sample && candidate.privateSourceReview === true;
    const values = sample && !privateSourceReview && !candidate.sourceDonors?.length ? (original.approvedMetrics?.values ?? []) : ['target','raised','supporters'].flatMap(key => {
      const raw = !variant || r4 ? observations[key] ?? '' : candidate.metricReview[key]?.approvedDisplayValue ?? '';
      const unit = key === 'supporters' ? 'supporters' : 'money';
      const value = unit === 'money' ? /^₪\s*([\d,]+(?:\.\d+)?)$/.exec(raw)?.[1] : /^\d[\d,]*$/.exec(raw)?.[0];
      return value ? [{key, unit, value:value.replaceAll(',',''), currency:unit === 'money' ? 'ILS' : null}] : [];
    });
    const ratio = r4 && values.find(item => item.key === 'target')?.value;
    const raised = values.find(item => item.key === 'raised')?.value;
    const progress = sample && !privateSourceReview && !candidate.sourceDonors?.length ? (original.approvedMetrics?.progress ?? null) : Number(ratio) > 0 && raised ? Math.round(Number(raised) / Number(ratio) * 1000) / 10 :
      !variant && /^\d+(?:\.\d+)?$/.test(observations.displayedPercent) ? Number(observations.displayedPercent) : null;
    const historicalReview = variant === '-r3' ? {
      target: observations.target ?? null, raised: observations.raised ?? null,
      supporters: observations.supporters ?? null, endDate: observations.endDate ?? null,
      catalogRaised: candidate.metricReview.raised.catalogValue?.value ?? null,
    } : undefined;
    return {
      kind:'archive', status:'ended', canonical:null, title:document.content.hero.title,
      excerpt:document.content.title.description, organizations:sample ? (original.organizations ?? []) : [],
      approvedMetrics:{animate:false,values,progress,
        ...(privateSourceReview && /^\d+(?:\.\d+)?$/.test(observations.displayedPercent ?? '') ?
          {sourceProgress:observations.displayedPercent} : {}),progressExact:progress === null ? null : String(progress),fill:progress === null ? null : Math.min(100,progress)},
      ...(r7 ? {historicalHeroFacts:heroFacts(rowFor(base, conversion(), enrichment(), recoveryExceptions(), transferred()))} : {}),
      presentation:{template:document.template,media:[],privateMedia},
      convertedPreview:{unified:true,reviewStatus:'pending',document,bindings,rewards,
        ...(sample ? {partners:original.convertedPreview.partners ?? [],
          approvedEmbeds:Object.fromEntries(Object.entries(original.convertedPreview.approvedEmbeds ?? {}).filter(([handle]) => wanted.has(handle)))} : {}),
        documentedMetrics:r4 ? false : variant ? Object.values(candidate.metricReview).some(item => item.sourceValue || item.catalogValue) : values.length > 0,
        ...(variant ? {historicalSupportAmounts:candidate.evidence.amountOptions} : {}),
        ...(r4 ? {sharedHistoricalPresentation:true, historicalDonors:candidate.sourceDonors} : {}),
        ...(r5 ? {useSharedRewardsShortcut:true} : {}),
        ...(r6 ? {compactHistoricalControls:true} : {}),
        ...(r7 ? {attachCatalogToHero:true} : {}),
        ...(historicalReview ? {historicalReview, historicalDonors:original.convertedPreview.historicalDonors ?? []} : {})},
    };
  }
  function cardMedia() {
    const recovery = path.join(directory, 'recovery');
    const verified = read(path.join(recovery, 'remote-verified-bindings.json'), {});
    const receipts = read(path.join(recovery, 'card-image-remote-receipts.json'), {});
    const ledger = read(path.join(recovery, 'remote-preflight.json'), {});
    const roles = {card:'תמונת מקור', hero:'תמונת HERO', poster:'פוסטר', story:'תמונת סיפור', logo:'לוגו הקמפיין'};
    const options = new Map();
    for (const batch of ledger.batches ?? []) for (const draft of batch.drafts) {
      const handles = new Set(verified[draft.sourceId]?.handles ?? []);
      const assets = draft.assets.filter(asset => roles[asset.role] && asset.binaryVerified && handles.has(asset.remoteHandle));
      options.set(draft.sourceId, Array.from(new Map(assets.map((asset, index) => [asset.source, {
        id: asset.source, handle: asset.remoteHandle, label: roles[asset.role] + ' · ' + (index + 1),
      }])).values()));
    }
    return {verified, receipts, options};
  }
  function recoveryExceptions() {
    const recovery = path.join(directory, 'recovery');
    const summary = read(path.join(recovery, 'summary.json'), {});
    const report = read(path.join(recovery, 'remote-import-report.json'), null);
    const ledger = read(path.join(recovery, 'remote-preflight.json'), {});
    const verified = read(path.join(recovery, 'remote-verified-bindings.json'), {});
    const planned = new Map((ledger.batches ?? []).flatMap(batch=>batch.drafts.flatMap(draft=>
      draft.assets.map(asset=>[draft.sourceId + ':' + asset.localHandle,asset.remoteHandle]))));
    const bySource = {};
    for (const [key, label] of [['missingSummary', 'תקציר חסר'], ['missingStories', 'סיפור חסר'], ['missingHero', 'מקור HERO חסר']]) {
      for (const id of summary[key] ?? []) (bySource[id] ??= {content:[],pendingRights:0}).content.push(label);
    }
    if (report) {
      for (const item of report.exceptions) {
        const row = bySource[item.sourceId] ??= {content:[],pendingRights:0};
        if (item.reason === 'external-binary-rights-not-established') row.pendingRights++;
        else {
          const label = item.reason === 'media-unavailable-or-format-unverified'
            ? 'מדיה חסרה או לא אומתה' : 'פריטי מדיה טרם שויכו';
          if (!row.content.includes(label)) row.content.push(label);
        }
      }
      return bySource;
    }
    for (const entry of ledger.exceptions ?? []) {
      const handle = planned.get(entry.sourceId + ':' + entry.handle);
      if (entry.reasons.includes('rights-evidence-required') && !verified[entry.sourceId]?.handles?.includes(handle)) {
        (bySource[entry.sourceId] ??= {content:[],pendingRights:0}).pendingRights++;
      }
    }
    return bySource;
  }
  const sourceImages = (base, converted) => Array.from(new Map([
    ...(converted?.imageOptions ?? []),
    ...base.mediaCandidates.filter(asset => asset.safe_reference).map(asset => ({id: asset.safe_reference, label: asset.role})),
  ].map(asset => [asset.id, asset])).values());

  function rowFor(base, index, proposals, exceptions, transfers, cards = cardMedia(), batchEntry = null, sampleIds = sample().ids) {
    const change = state[base.id];
    const metadata = Object.fromEntries(Object.entries(base.metadata).map(([name, entry]) => [name, {
      ...entry, ...proposals?.[base.id]?.[name], manualValue: change?.fields?.[name] ?? entry.manualValue,
      manuallyCleared: change?.fields?.[name] === '',
      canonicalId: (name === 'organizer' && change?.organizationId) || (change?.aiReview?.[name]?.value === change?.fields?.[name]
        ? change?.aiReview?.[name]?.canonicalId ?? null : null),
      history: (change?.history ?? []).filter(event => event.field === name),
    }]));
    const owner = ownerMetadata[base.id];
    if (owner) {
      for (const key of ['organizer','manager','location']) {
        const fact = metadata[key];
        const known = typeof fact.sourceValue === 'string' && fact.sourceValue.trim();
        const invalidLocation = key === 'location' && ['25','293'].includes(base.id);
        if (fact.manualValue == null && owner[key] && (!known || invalidLocation)) {
          fact.sourceValue = owner[key];
          fact.evidence = 'HAMONYM_UNIFIED · owner display metadata';
        }
      }
      const category = metadata.category;
      if (category.manualValue == null && categories.has(owner.approvedCategory)) {
        category.sourceValue = owner.approvedCategory;
        category.evidence = 'HAMONYM_R13_3 ? owner confirmed category';
      } else if (category.manualValue == null && !category.sourceValue && categories.has(owner.categoryProposal)) {
        category.proposal = owner.categoryProposal;
        category.evidence = 'HAMONYM_UNIFIED · proposed category';
      }
    }
    const converted = index[base.id];
    const transfer = transfers?.[base.id];
    const archiveId = base.archiveId ?? (['verified','canary-verified','existing-v2-preserved','edited-v2-preserved'].includes(transfer?.state)
      ? transfer.remoteId : null);
    const baseConversion = archiveId ? 'private' : converted?.state ?? 'pending';
    const approvedImages = cards.options.get(base.id);
    const manualImage = change?.fields?.image;
    const savedCard = cards.receipts[base.id];
    const cardHandle = manualImage !== undefined
      ? approvedImages?.find(asset => asset.id === manualImage)?.handle ?? null
      : savedCard?.status === 'verified' ? savedCard.handle : null;
    const hasCardImage = !!cardHandle || (manualImage !== '' && !!(cards.verified[base.id]?.cover || base.archiveId));
    return {...base, metadata, revision: change?.revision ?? 0, planned: change?.planned ?? false,
      outcome: change?.outcome ?? base.outcome, suggestedOutcome: base.outcome,
      conversion: change?.reviewed ? 'reviewed' : baseConversion, baseConversion, reviewed: change?.reviewed ?? false,
      archiveId, previewId: archiveId ?? (converted?.state === 'local' ? 'local-' + base.id : null),
      imageOptions: approvedImages ?? sourceImages(base, converted),
      cardHandle, hasCardImage, cardImageValue: manualImage ?? savedCard?.source ?? null,
      preparation: change?.preparation ?? false,
      templatePreviewId: sampleIds.includes(base.id) ? 'local-' + base.id + (fs.existsSync(path.join(r2Dir, base.id + '.json')) ? '-template-r2' : '-template') : null,
      batchPreviewId: batchEntry?.state === 'local' ? 'local-' + base.id + '-batch' : null,
      preferredPreviewId: approvedRevisions[base.id]?.state === 'promoted' ? archiveId :
        batchEntry?.state === 'local' ? 'local-' + base.id + '-batch' : archiveId,
      missing: batchEntry?.missing ?? converted?.gaps ?? {},
      conversionError: batchEntry?.error ?? converted?.lastError?.error ?? null,
      archiveExceptions: exceptions?.[base.id] ?? null, aiReview:change?.aiReview ?? {}};
  }

  function commit(changes) {
    const next = {...state, ...changes};
    fs.mkdirSync(directory, {recursive: true});
    const temp = stateFile + '.pending';
    fs.writeFileSync(temp, JSON.stringify(next), {encoding: 'utf8', mode: 0o600});
    fs.renameSync(temp, stateFile);
    Object.assign(state, changes);
    const index = conversion();
    const proposals = enrichment(), exceptions = recoveryExceptions(), transfers = transferred();
    const cards = cardMedia();
    const batchRows = batchIndex();
    const sampleIds = sample().ids;
    return Object.keys(changes).map(id => rowFor(catalog.get(id), index, proposals, exceptions, transfers, cards, batchRows[id], sampleIds));
  }

  function update(commands, trustedReview = false, organizations = new Map()) {
    if (!Array.isArray(commands) || commands.length === 0 || commands.length > catalog.size) fail(422, 'invalid-commands');
    const changes = {};
    const index = conversion();
    const cards = cardMedia();
    for (const command of commands) {
      const {id, revision, planned, preparation, outcome, fields, reviewed} = command ?? {};
      const base = typeof id === 'string' && catalog.get(id);
      if (!base || Object.hasOwn(changes, id)) fail(422, 'invalid-campaign');
      if (!Number.isInteger(revision) || revision !== (state[id]?.revision ?? 0)) fail(409, 'stale-revision');
      const change = structuredClone(state[id] ?? {revision: 0, fields: {}, history: []});
      if (trustedReview) {
        const review = command.aiReview;
        change.aiReview = {...change.aiReview};
        for (const [field,decision] of Object.entries(review)) {
          if (Object.hasOwn(change.fields,field) || base.metadata[field]?.manualValue != null) fail(409,'manual-field');
          change.aiReview[field] = decision;
        }
      }
      const set = (field, previous, value) => {
        if (previous !== value) change.history.push({field, previous, value, at: new Date().toISOString()});
      };
      if (preparation !== undefined) {
        if (typeof preparation !== 'boolean') fail(422, 'invalid-preparation');
        set('preparation', change.preparation ?? false, preparation);
        change.preparation = preparation;
      }
      if (planned !== undefined) {
        if (typeof planned !== 'boolean') fail(422, 'invalid-planned');
        set('planned', change.planned ?? false, planned);
        change.planned = planned;
      }
      if (outcome !== undefined) {
        if (!['success', 'failed', 'unknown'].includes(outcome)) fail(422, 'invalid-outcome');
        set('outcome', change.outcome ?? base.outcome, outcome);
        change.outcome = outcome;
      }
      if (reviewed !== undefined) {
        if (typeof reviewed !== 'boolean' || (reviewed && !base.archiveId && index[id]?.state !== 'local')) {
          fail(422, 'preview-required-for-review');
        }
        set('reviewed', change.reviewed ?? false, reviewed);
        change.reviewed = reviewed;
      }
      if (fields !== undefined) {
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) fail(422, 'invalid-fields');
        for (const [name, raw] of Object.entries(fields)) {
          if (!editable.includes(name) || typeof raw !== 'string') fail(422, 'invalid-field');
          const value = raw.trim();
          if (name === 'organizer') change.organizationId = organizations.get(command.organizationId) === value ? command.organizationId : null;
          if (name === 'title' && !value) fail(422, 'title-required');
          if (name in textFields && (value.length > textFields[name] || /[<>]/.test(value))) fail(422, 'invalid-text');
          if (name === 'category' && value && !categories.has(value)) fail(422, 'invalid-category');
          if (name === 'hero' && !['', 'regular', 'split'].includes(value)) fail(422, 'invalid-hero');
          if (name === 'image' && value &&
              !(cards.options.get(id) ?? sourceImages(base, index[id])).some(asset => asset.id === value)) fail(422, 'invalid-media');
          set(name, change.fields[name] ?? sourceValue(base.metadata[name]), value);
          change.fields[name] = value;
        }
      }
      change.revision++;
      changes[id] = change;
    }
    return commit(changes);
  }

  function preview(id) {
    const base = catalog.get(id);
    const index = conversion();
    if (!base || base.archiveId || index[id]?.state !== 'local') fail(404, 'preview-unavailable');
    const bundle = read(path.join(directory, 'drafts', id + '.json'), null);
    if (!bundle) fail(404, 'preview-unavailable');
    const {archiveDocumentFormat, documentFormatVersion, document: input} = bundle;
    const {document} = loadDraft({principal: {isSuperAdmin: true},
      storedDocument: {archiveDocumentFormat, documentFormatVersion, document: input}});
    const row = rowFor(base, index, enrichment());
    const hero = document.content.hero;
    const title = row.metadata.title.manualValue ?? hero.title;
    const summary = row.metadata.summary.manualValue ?? document.content.title.description ?? sourceValue(row.metadata.summary);
    const explicitHero = row.metadata.hero.manualValue;
    if (explicitHero) {
      hero.splitEnabled = explicitHero === 'split';
      document.template = hero.splitEnabled ? 'panorama' : 'nature';
    }
    hero.title = title;
    hero.subtitle = row.metadata.organizer.manualValue ?? (hero.subtitle || sourceValue(row.metadata.organizer) || '');
    document.content.title.description = summary ?? '';
    document.visible.title = !!summary;
    const manager = sourceValue(row.metadata.manager) || '';
    const location = sourceValue(row.metadata.location) || '';
    const category = categories.get(sourceValue(row.metadata.category));
    const categoryTitle = category ? category.label + (row.metadata.category.manualValue ? '' : ' (מוצעת)') : '';
    if (manager || location || categoryTitle) {
      document.content.campaignInfo = {layout: 'strip', manager, location, category: categoryTitle,
        categoryIcon: category?.icon ?? '', showManager: !!manager, showLocation: !!location,
        showCategory: !!categoryTitle, showCountdown: false};
      document.visible.campaignInfo = true;
    }
    const metrics = base.verified && !base.conflict ? [
      ['target', base.target], ['raised', base.raised], ['supporters', base.supporters],
    ].flatMap(([key, metric]) => metric ? [{key, ...metric}] : []) : [];
    const progress = base.verified && !base.conflict && base.comparable
      ? 100 * Number(base.raised.value) / Number(base.target.value) : null;
    return {
      kind: 'archive', status: 'ended', title, excerpt: summary, canonical: null, organizations: [],
      approvedMetrics: {animate: false, values: metrics, progress, progressExact: progress === null ? null : String(progress),
        fill: progress === null ? null : Math.min(100, progress)},
      presentation: {template: document.template, media: [], privateMedia: []},
      convertedPreview: {unified: true, reviewStatus: 'pending', document, bindings: {},
        rewards: bundle.annex.rewards.map(item => ({
          id: item.id, name: item.title, description: item.description ?? '',
          ...(item.price?.currency === 'ILS' ? {amount: Number(item.price.amount)} : {}),
        })),
        documentedMetrics: !!base.target || !!base.raised},
    };
  }

  return {
    isPlanned(id) { return state[id]?.planned === true; },
    sourceMetrics(row) {
      const document = read(path.join(batch,'drafts',row.id+'.json'),null);
      return corroboratedHistoricalMetrics(row,document?.annex?.metrics ?? []);
    },
    list() {
      const index = conversion(), proposals = enrichment(), exceptions = recoveryExceptions(), transfers = transferred();
      const cards = cardMedia();
      const batchRows = batchIndex();
      const sampleIds = sample().ids;
      return sourceRows.map(row => rowFor(row, index, proposals, exceptions, transfers, cards, batchRows[row.id], sampleIds));
    },
    hasNewerLocalEdit(id, documentId, snapshot) {
      const variant = /-(batch|template(?:-r2)?)$/.exec(documentId)?.[0];
      if (!variant) return false;
      const edit = fs.statSync(batchEditPath(id,variant),{throwIfNoEntry:false});
      const captured = fs.statSync(snapshot,{throwIfNoEntry:false});
      return !!edit && (!captured || edit.mtimeMs > captured.mtimeMs);
    },
    update, preview, structuralPreview, launchPreview, localReviewImage, cardCover, cardCoverSelection, saveBatch,
  };
}

module.exports = { createPortalStore, historicalMetrics, corroboratedHistoricalMetrics };

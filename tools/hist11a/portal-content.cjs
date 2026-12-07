'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {parseFragment, serialize} = require('parse5');
const {projectContentCard,validIcon,validIconTone,isPortalContentExpired} = require('../../src/app/modules/onboarding/pages/portal-home/portal-content-card.cjs');

const helpSlugs = new Set(require('../../src/app/modules/onboarding/pages/portal-home/portal-help-guides.json').map(guide => guide.slug));
const isHelpGuide = slug => helpSlugs.has(slug);

function helpAwaitingAcceptance(document) {
  if (!isHelpGuide(document?.slug)) return false;
  const copy = JSON.stringify(document).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  return /ממתין לבדיקת קבלה|ממתינה לבדיקת קבלה/.test(copy);
}

const contentTypes = ['announcement', 'post', 'article', 'success'];
const blockTypes = ['text', 'heading', 'image', 'gallery', 'video', 'link', 'divider', 'split'];
const assetPattern = /^[a-f0-9]{64}\.(?:webp|png|jpg)$/;
const slugPattern = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;
const richTags = new Set(['p','br','strong','em','s','u','ul','ol','li','blockquote','h1','h2','h3','h4','a','span','hr']);

function webUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function richText(value) {
  const html = parseFragment(value);
  function clean(node) {
    node.childNodes = (node.childNodes ?? []).filter(child =>
      child.nodeName === '#text' || (child.namespaceURI === 'http://www.w3.org/1999/xhtml' && richTags.has(child.tagName)));
    for (const child of node.childNodes) {
      if (child.nodeName === '#text') continue;
      const href = child.tagName === 'a' && webUrl(child.attrs.find(attribute => attribute.name === 'href')?.value);
      child.attrs = href ? [{name:'href', value:href}, {name:'rel', value:'noopener noreferrer'}] : [];
      clean(child);
    }
  }
  clean(html);
  return serialize(html);
}

function video(value) {
  const href = webUrl(value);
  if (!href) return '';
  const url = new URL(href);
  if (url.protocol !== 'https:' || url.port) return '';
  if (['youtube.com','www.youtube.com','www.youtube-nocookie.com','youtu.be'].includes(url.hostname)) {
    const id = url.pathname === '/watch' ? url.searchParams.get('v')
      : /^\/(?:embed\/|shorts\/)?([\w-]{11})$/.exec(url.pathname)?.[1];
    if (/^[\w-]{11}$/.test(id ?? '')) return 'https://www.youtube-nocookie.com/embed/' + id;
  }
  if (['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(url.hostname)) {
    const match = /^\/(?:video\/)?(\d{1,12})$/.exec(url.pathname);
    if (match) return 'https://player.vimeo.com/video/' + match[1];
  }
  return '';
}

const nodeTypes = ['text','image','gallery','video','container','divider','spacer','sections'];
const modes = ['continuous','panels','tabs','accordion'];
const color = /^#[a-f0-9]{6}$/i;
const styleNumbers = {
  margin:[-100,160],padding:[0,160],fontSize:[0,120],lineHeight:[0,6],imageVerticalPosition:[0,100],
  height:[0,1000],width:[0,1000],borderWidth:[0,20],borderRadius:[0,80],dividerWidth:[5,100],dividerThickness:[1,20],
};
function cleanNodeStyle(value) {
  const style = {};
  for (const [key,[min,max]] of Object.entries(styleNumbers)) {
    const number = Number(value?.[key]);
    if (Number.isFinite(number) && number >= min && number <= max) style[key] = number;
  }
  for (const key of ['background','color','borderColor']) {
    if (typeof value?.[key] === 'string' && color.test(value[key])) style[key] = value[key];
  }
  if (['right','left','center','justify'].includes(value?.align)) style.align = value.align;
  if (['yes','no'].includes(value?.equalHeight)) style.equalHeight = value.equalHeight;
  return style;
}

function cleanStory(value, asset) {
  const ids = new Set();
  let count = 0;
  function id(value) {
    if (typeof value !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(value) || ids.has(value)) throw Error('invalid-id');
    ids.add(value);
    return value;
  }
  function nodes(items, depth) {
    if (!Array.isArray(items) || depth > 10) throw Error('invalid-nodes');
    return items.map(node => {
      if (++count > 160 || !node || !nodeTypes.includes(node.type)) throw Error('invalid-node');
      const text = node.value ?? '';
      if (typeof text !== 'string' || text.length > 24000) throw Error('invalid-value');
      const out = {id:id(node.id),type:node.type,style:{
        desktop:cleanNodeStyle(node.style?.desktop),mobile:cleanNodeStyle(node.style?.mobile),
      }};
      if (['cover','contain','fill'].includes(node.imageFit)) out.imageFit = node.imageFit;
      if (node.type === 'text') {
        out.value = text.startsWith('<') ? richText(text) : text;
        if (node.linkUrl) {
          const href = webUrl(node.linkUrl);
          if (!href) throw Error('invalid-link');
          out.linkUrl = href;
        }
        if (node.presentation === 'badge') out.presentation = 'badge';
      }
      if (node.type === 'video') {
        out.value = text ? video(text) : '';
        if (text && !out.value) throw Error('invalid-video');
      }
      if (node.type === 'image') {
        if (text && !asset(text)) throw Error('invalid-image');
        out.value = text;
      }
      if (typeof node.alt === 'string' && node.alt.length <= 200) out.alt = node.alt;
      if (node.type === 'gallery') {
        const images = node.images ?? [];
        if (!Array.isArray(images) || images.length > 24 || !images.every(asset)) throw Error('invalid-gallery');
        out.images = images;
        if (['grid','carousel','slideshow'].includes(node.galleryStyle)) out.galleryStyle = node.galleryStyle;
        if (Number.isFinite(Number(node.slideSeconds))) out.slideSeconds = Math.max(.5,Math.min(30,Number(node.slideSeconds)));
      }
      if (node.type === 'container') {
        out.children = nodes(node.children ?? [],depth+1);
        out.layout = ['1','2','3'].includes(String(node.layout)) ? String(node.layout) : '2';
        out.mobileLayout = node.mobileLayout === 'columns' ? 'columns' : 'stack';
      }
      if (node.type === 'sections') {
        if (!Array.isArray(node.sections) || !node.sections.length || node.sections.length > 20) throw Error('invalid-sections');
        out.sections = node.sections.map(section => {
          if (typeof section?.title !== 'string' || section.title.length > 100) throw Error('invalid-section');
          return {id:id(section.id),title:section.title,blocks:nodes(section.blocks,depth+1)};
        });
        for (const key of ['displayMode','mobileDisplayMode']) if (modes.includes(node[key])) out[key] = node[key];
      }
      return out;
    });
  }
  return nodes(value,0);
}
function storyImages(nodes) {
  return nodes.flatMap(node => [node.type === 'image' ? node.value : '',
    ...(node.images ?? []),...storyImages(node.children ?? []),
    ...(node.sections ?? []).flatMap(section => storyImages(section.blocks))]);
}

function createPortalContent(directory, media, release = () => ({})) {
  const file = path.join(directory, 'portal-content.json');
  function read() {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  }
  function asset(ref) {
    return typeof ref === 'string' && assetPattern.test(ref) && !!media.readHero(ref);
  }
  function sanitize(doc) {
    const bounded = (value, length) => typeof value === 'string' && value.length <= length;
    const flag = (key) => typeof doc[key] === 'boolean';
    const expiry = doc.expiresOn;
    if (expiry != null && expiry !== '' && (typeof expiry !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
        !Number.isFinite(Date.parse(expiry)) || new Date(expiry).toISOString().slice(0,10) !== expiry)) return null;
    if (!validIcon(doc.icon) || !validIconTone(doc.iconTone) || !contentTypes.includes(doc.type) || !bounded(doc.slug, 100) || !slugPattern.test(doc.slug) ||
        !bounded(doc.title, 180) || !doc.title.trim() || !bounded(doc.summary, 400) || !bounded(doc.coverAlt, 200) ||
        (doc.cover && !asset(doc.cover)) || !flag('showOnHome') || !flag('pinned') ||
        (doc.showInStrip !== undefined && !flag('showInStrip')) ||
        !Number.isSafeInteger(doc.sortOrder) || doc.sortOrder < 0 || doc.sortOrder > 100000 ||
        !bounded(doc.intendedDate,10) || (doc.intendedDate && !/^\d{4}-\d{2}-\d{2}$/.test(doc.intendedDate)) ||
        !Array.isArray(doc.blocks) || doc.blocks.length > 60) return null;
    const campaign = doc.campaign;
    if (campaign && (!['active','historical'].includes(campaign.source) ||
        typeof campaign.id !== 'string' || !/^[\p{L}\p{N}-]{1,150}$/u.test(campaign.id))) return null;
    const blocks = [];
    const seen = new Set();
    for (const block of doc.blocks) {
      if (!block || !bounded(block.id,80) || !block.id || seen.has(block.id) || !blockTypes.includes(block.type) ||
          !bounded(block.text,24000) || !bounded(block.url,2048) || !bounded(block.alt,200) ||
          !Array.isArray(block.images) || block.images.length > 12 || !block.images.every(asset)) return null;
      const {id,type,images,alt} = block;
      const url = type === 'video' ? video(block.url) : type === 'link' ? webUrl(block.url) : '';
      if (['video','link'].includes(type) && block.url && !url) return null;
      const text = ['text','split'].includes(type) ? richText(block.text) : block.text.trim();
      seen.add(id);
      blocks.push({id,type,images,alt,text,url});
    }
    let storyNodes;
    try { if (doc.storyNodes !== undefined) storyNodes = cleanStory(doc.storyNodes,asset); }
    catch { return null; }
    const {slug,type,pinned,sortOrder,intendedDate} = doc;
    const showOnHome = !isHelpGuide(slug) && doc.showOnHome;
    return {slug,type,showOnHome,pinned,sortOrder,intendedDate,...(expiry ? {expiresOn:expiry} : {}),...(!isHelpGuide(slug) && doc.showInStrip ? {showInStrip:true} : {}),icon:doc.icon ?? null,iconTone:doc.iconTone ?? null,blocks:storyNodes ? [] : blocks,...(storyNodes ? {storyNodes} : {}),title:doc.title.trim(),
      summary:doc.summary.trim(),cover:doc.cover || '',coverAlt:doc.coverAlt.trim(),
      campaign:campaign ? {source:campaign.source,id:campaign.id} : null};
  }
  function cleanSavedRichText(document) {
    if (!document) return document;
    const clean = structuredClone(document);
    for (const block of clean.blocks ?? []) {
      if (['text', 'split'].includes(block.type) && typeof block.text === 'string') {
        block.text = richText(block.text);
      }
    }
    const pending = [...(clean.storyNodes ?? [])];
    while (pending.length) {
      const node = pending.pop();
      if (node.type === 'text' && typeof node.value === 'string' && node.value.startsWith('<')) {
        node.value = richText(node.value);
      }
      for (const child of node.children ?? []) pending.push(child);
      for (const section of node.sections ?? []) {
        for (const child of section.blocks ?? []) pending.push(child);
      }
    }
    return clean;
  }
  function publicVersion(row, state) {
    const item = state[row.id];
    const document = item && item.revision >= (row.publicRevision ?? 0) ? item.document : row.public;
    if (helpAwaitingAcceptance(document)) return null;
    const clean = cleanSavedRichText(document);
    return isHelpGuide(clean?.slug) ? { ...clean, showOnHome: false, showInStrip: false } : clean;
  }
  const published = () => {
    const state = release();
    return read().flatMap(row => {
      const doc = publicVersion(row,state);
      return doc && !isPortalContentExpired(doc.expiresOn) ? [doc] : [];
    });
  };
  const references = doc => [doc.cover, ...(doc.storyNodes ? storyImages(doc.storyNodes) : doc.blocks.flatMap(block => block.images))];
  function stageRelease(selection) {
    const state = release();
    if (selection === undefined) return {state};
    if (!Array.isArray(selection) || selection.length > 250 ||
        selection.some(item => !item || typeof item.id !== 'string' || !Number.isSafeInteger(item.revision)) ||
        new Set(selection.map(item=>item.id)).size !== selection.length) return {status:422,error:'invalid-content-release'};
    const rows = new Map(read().map(row=>[row.id,row]));
    const next = {...state};
    const publishedAt = new Date().toISOString();
    for (const {id,revision} of selection) {
      const row = rows.get(id);
      if (!row || row.deletedAt || row.revision !== revision) return {status:409,error:'stale-content'};
      if (helpAwaitingAcceptance(row.draft)) return {status:422,error:'help-acceptance-pending'};
      if (row.archived || references(row.draft).some(ref=>ref && !asset(ref))) {
        return {status:422,error:'content-release-blocked'};
      }
      next[id] = {revision,document:{...cleanSavedRichText(row.draft),publishedAt}};
    }
    return {state:next};
  }
  function stageManagedRelease() {
    const state = release();
    const rows = read().filter(row=>!row.archived && !row.deletedAt);
    const chosen = rows.filter(row=>row.draft.showOnHome && !isPortalContentExpired(row.draft.expiresOn) &&
      !samePublicDraft(row.draft,publicVersion(row,state)));
    const staged = stageRelease(chosen.map(({id,revision})=>({id,revision})));
    if (staged.status) return staged;
    for (const row of chosen) {
      const previous = publicVersion(row,state);
      if (previous?.publishedAt) staged.state[row.id].document.publishedAt = previous.publishedAt;
    }
    // Hiding a previously published card changes visibility without copying a private body.
    for (const row of rows) {
      const expired = isPortalContentExpired(row.draft.expiresOn);
      if (row.draft.showOnHome && !expired) continue;
      const document = publicVersion(row,state);
      if (document && (document.showOnHome || expired && document.expiresOn !== row.draft.expiresOn)) {
        staged.state[row.id] = {revision:row.revision,document:{...document,showOnHome:false,
          ...(expired ? {expiresOn:row.draft.expiresOn} : {})}};
      }
    }
    return staged;
  }
  function samePublicDraft(draft, published) {
    if (!published) return false;
    const {publishedAt,...document} = published;
    return JSON.stringify(draft) === JSON.stringify(document);
  }
  function write(input, enabled, author) {
    const {action, id, revision, document, confirmed, showOnHome, showInStrip} = input ?? {};
    if (!['save','publish','unpublish','archive','delete','visibility'].includes(action)) return {status:422,error:'invalid-action'};
    const rows = read();
    const old = rows.find(row => row.id === id);
    if ((id && !old) || old?.deletedAt || (!old && action !== 'save')) return {status:404,error:'content-not-found'};
    const state = release();
    if (['publish','unpublish','archive'].includes(action) && !enabled && (action === 'publish' || (old && publicVersion(old,state)))) {
      return {status:403,error:'publication-disabled'};
    }
    if (['publish','delete'].includes(action) && confirmed !== true) return {status:422,error:'confirmation-required'};
    if ((old?.revision ?? 0) !== revision) return {status:409,error:'stale-content'};
    if (action === 'visibility' && ((showOnHome === undefined && showInStrip === undefined) ||
        (showOnHome !== undefined && typeof showOnHome !== 'boolean') ||
        (showInStrip !== undefined && typeof showInStrip !== 'boolean'))) return {status:422,error:'invalid-visibility'};
    const draft = action === 'save' ? document && sanitize(document) : {...old.draft,
      ...(action === 'visibility' && showOnHome !== undefined ? {showOnHome} : {}),
      ...(action === 'visibility' && showInStrip !== undefined ? {showInStrip} : {})};
    if (isHelpGuide(old?.draft.slug) && draft?.slug !== old.draft.slug) return {status:422,error:'fixed-help-slug'};
    if (isHelpGuide(draft?.slug)) {
      draft.showOnHome = false;
      draft.showInStrip = false;
      if (action === 'publish' && helpAwaitingAcceptance(draft)) return {status:422,error:'help-acceptance-pending'};
    }
    if (!draft || rows.some(row => row !== old && [row.draft.slug,publicVersion(row,state)?.slug].includes(draft.slug))) {
      return {status:422,error:'invalid-content-or-duplicate-slug'};
    }
    const now = new Date().toISOString();
    const next = action === 'delete' ? {...old,revision:revision+1,updatedAt:now,deletedAt:now,deletedBy:author ?? null}
      : {author:old?.author ?? author, id:old?.id ?? randomUUID(), revision:revision+1, draft,
      createdAt:old?.createdAt ?? now, updatedAt:now,
      publicRevision:['publish','unpublish','archive'].includes(action) ? revision+1 : old?.publicRevision, archived:action === 'archive' || (action === 'visibility' && old.archived),
      public:action === 'publish' ? {...cleanSavedRichText(draft),publishedAt:now} :
        ['unpublish','archive'].includes(action) ? null : old?.public ?? null};
    fs.mkdirSync(directory,{recursive:true});
    const temp = file + '.' + randomUUID();
    fs.writeFileSync(temp,JSON.stringify([...rows.filter(row => row !== old),next]),{mode:0o600,flag:'wx'});
    fs.renameSync(temp,file);
    return {status:200,value:{...next,public:publicVersion(next,state)}};
  }
  function publicList() {
    const state = release();
    return read().flatMap(row => {
      const doc = publicVersion(row,state);
      if (!doc?.showOnHome || isPortalContentExpired(doc.expiresOn)) return [];
      const {blocks,storyNodes,campaign,intendedDate,...card} = doc;
      return [{...card,contentId:row.id,...projectContentCard(doc,parseFragment)}];
    });
  }
  return {readAdmin:()=>{
    const state = release();
    return read().filter(row=>!row.deletedAt).map(row=>({...row,draft:cleanSavedRichText(row.draft),public:publicVersion(row,state)}));
  },write,stageRelease,stageManagedRelease,publicList, publicDocuments: published,
    publicDetail:slug => {
      const doc = published().find(doc => doc.slug === slug);
      if (!doc) return null;
      const {intendedDate,...publicDocument} = doc;
      return publicDocument;
    },
    publicAsset:ref => published().some(doc => references(doc).includes(ref)) ? media.readHero(ref) : null};
}

module.exports = {createPortalContent, contentTypes, slugPattern};

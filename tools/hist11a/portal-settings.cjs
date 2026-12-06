'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash,randomUUID} = require('node:crypto');
const taxonomy = require('../../src/app/shared/config/category-catalog.json');
const categoryIds = new Set(taxonomy.map(row => row.id));
const sections = ['categories','active','historical','funding','support','organizations','cta'];
const heroAsset = /^[a-f0-9]{64}\.(?:webp|png|jpg)$/;
const icons = ['heart','building','users','gift','sprout','palette','flag','globe','shield','file','target','handshake','image'];
const privatePreviewLimit = 6;
const acceptancePreviewLimit = 192;
const newSettings = () => ({revision:0, defaultAccent:'#5239ba',
  historicalHomeCount:9,
  sections:sections.map(id => ({id,visible:true})), categories:[], active:[], historical:[]});
const id = value => typeof value === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value);
const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const copy = value => value == null || typeof value === 'string' && value.length <= 300;
const unique = (array, key) => Array.isArray(array) && array.length <= 250 &&
  array.every(item => item && typeof item === 'object') && new Set(array.map(key)).size === array.length;
const clean = value => {
  if (!value || !color(value.defaultAccent) ||
      !unique(value.sections,item=>item.id) || value.sections.length !== sections.length ||
      !value.sections.every(item=>sections.includes(item.id) && typeof item.visible === 'boolean' &&
        copy(item.title) && copy(item.description) && (item.limit == null ||
          (['active','organizations','categories'].includes(item.id) && Number.isInteger(item.limit) && item.limit >= 1 && item.limit <= 192))) ||
      !unique(value.categories,item=>item.id) || !value.categories.every(item=>categoryIds.has(item.id) &&
        typeof item.label === 'string' && item.label.trim().length > 0 && item.label.length <= 120 &&
        icons.includes(item.icon) && typeof item.home === 'boolean' && (item.accent === null || color(item.accent)))) return null;
  const validCampaigns = list => unique(list,item=>item.id) && list.every(item=>id(item.id) &&
    typeof item.selected === 'boolean' && (item.accent === null || color(item.accent)) &&
    (item.includeInBundle === undefined || typeof item.includeInBundle === 'boolean'));
  if (!validCampaigns(value.active) || !validCampaigns(value.historical)) return null;
  const organizations = value.organizations;
  if (organizations !== undefined && (!unique(organizations,item=>item.id) ||
      !organizations.every(item=>id(item.id) && typeof item.name === 'string' && item.name.trim() && copy(item.name)))) return null;
  const historicalHomeCount = value.historicalHomeCount ?? 9;
  if (!Number.isInteger(historicalHomeCount) || historicalHomeCount < 1 || historicalHomeCount > 192) return null;
  const hero = value.hero ?? {image:'default'};
  if (!copy(hero.title) || !copy(hero.description) ||
      (hero.visible !== undefined && typeof hero.visible !== 'boolean') ||
      (hero.position !== undefined && (!Number.isInteger(hero.position) || hero.position < 0 || hero.position > sections.length)) ||
      !['default','none'].includes(hero.image) && !heroAsset.test(hero.image ?? '')) return null;
  const campaigns = list => list.map(({id,selected,accent})=>({id,selected,accent}));
  const text = ({title,description}) => ({
    ...(typeof title === 'string' ? {title:title.trim()} : {}),
    ...(typeof description === 'string' ? {description:description.trim()} : {}),
  });
  return {defaultAccent:value.defaultAccent,historicalHomeCount,sections:value.sections.map(({id,visible,limit,...fields})=>({id,visible,...text(fields),...(limit == null ? {} : {limit})})),
    ...(value.hero ? {hero:{image:hero.image,...text(hero),
       ...(hero.visible === undefined ? {} : {visible:hero.visible}),
       ...(hero.position === undefined ? {} : {position:hero.position})}} : {}),
    categories:value.categories.map(({id,label,icon,home,accent})=>({id,label:label.trim(),icon,home,accent})),
    ...(organizations === undefined ? {} : {organizations:organizations.map(({id,name}) => ({id,name:name.trim()}))}),
    active:campaigns(value.active),historical:campaigns(value.historical).map((row,index) => ({
      ...row,...(value.historical[index].includeInBundle ? {includeInBundle:true} : {}),
    }))};
};

function createPortalSettings(directory, {previewLimit = privatePreviewLimit} = {}) {
  const file = path.join(directory,'portal-home-settings.json');
  const draftFile = path.join(directory,'portal-home-draft.json');
  const mediaDir = path.join(directory,'portal-home-hero');
  const historyDir = path.join(directory,'portal-home-history');
  const issued = new Set(['draft','published']);
  function parse(source) {
    const stored = JSON.parse(fs.readFileSync(source,'utf8'));
    const settings = clean(stored);
    if (!settings || !Number.isSafeInteger(stored.revision)) throw Error('Invalid portal settings');
    return {...settings,revision:stored.revision,
      ...(typeof stored.updatedAt === 'string' ? {updatedAt:stored.updatedAt} : {})};
  }
  function read(draft = false) {
    const source = draft && fs.existsSync(draftFile) ? draftFile : file;
    if (!fs.existsSync(source)) return newSettings();
    return parse(source);
  }
  function snapshot(state,revision) {
    return path.join(historyDir,state + '-' + revision + '.json');
  }
  function commit(state,previous,next) {
    const fileName = state === 'draft' ? draftFile : file;
    fs.mkdirSync(historyDir,{recursive:true});
    const archived = snapshot(state,previous.revision);
    if (!fs.existsSync(archived)) {
      const temporary = archived + '.' + randomUUID();
      fs.writeFileSync(temporary,JSON.stringify(previous),{mode:0o600,flag:'wx'});
      fs.renameSync(temporary,archived);
    }
    const settings = {...next,updatedAt:new Date().toISOString()};
    const temp = fileName + '.' + randomUUID();
    fs.writeFileSync(temp,JSON.stringify(settings),{mode:0o600,flag:'wx'});
    fs.renameSync(temp,fileName);
    return {status:200,settings};
  }
  function saveDraft(value) {
    const existing = read(true), settings = clean(value);
    if (!settings) return {status:422,error:'invalid-settings'};
    if (heroAsset.test(settings.hero?.image ?? '') &&
        !fs.existsSync(path.join(mediaDir,settings.hero.image))) return {status:422,error:'invalid-hero'};
    if (settings.historical.filter(row=>row.selected).length > previewLimit) {
      return {status:422,error:'too-many-historical-previews'};
    }
    if (value.revision !== existing.revision) return {status:409,error:'stale-settings'};
    return commit('draft',existing,{...settings,revision:existing.revision+1});
  }
  function history() {
    const heads = {draft:read(true),published:read()};
    const result = Object.entries(heads).map(([state,{revision,updatedAt}]) => ({state,revision,updatedAt}));
    if (fs.existsSync(historyDir)) for (const name of fs.readdirSync(historyDir)) {
      const match = /^(draft|published)-(\d+)\.json$/.exec(name);
      if (!match || Number(match[2]) >= heads[match[1]].revision) continue;
      const {revision,updatedAt} = parse(path.join(historyDir,name));
      result.push({state:match[1],revision,updatedAt});
    }
    return result.sort((a,b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }
  function restore(value) {
    const draft = read(true);
    if (!value || !issued.has(value.state) || !Number.isSafeInteger(value.revision) || value.revision < 0) {
      return {status:422,error:'invalid-revision'};
    }
    if (value.expectedDraftRevision !== draft.revision) return {status:409,error:'stale-settings'};
    const current = read(value.state === 'draft');
    const source = snapshot(value.state,value.revision);
    const chosen = value.revision === current.revision ? current :
      value.revision < current.revision && fs.existsSync(source) ? parse(source) : null;
    return chosen ? saveDraft({...chosen,revision:draft.revision}) : {status:404,error:'revision-not-found'};
  }
  function publish(value, approvedIds) {
    const draft = read(true), published = read();
    if (value?.confirmed !== true) return {status:422,error:'confirmation-required'};
    if (!fs.existsSync(draftFile)) return {status:422,error:'draft-not-saved'};
    if (value.expectedDraftRevision !== draft.revision || value.expectedPublishedRevision !== published.revision) {
      return {status:409,error:'stale-settings'};
    }
    if (heroAsset.test(draft.hero?.image ?? '') &&
        (value.heroApproved !== true || !readHero(draft.hero.image))) {
      return {status:422,error:'hero-approval-required'};
    }
    const settings = clean(draft);
    if (value.usePortalSelection === true) {
      if (!approvedIds || settings.historical.some(row=>row.selected && !approvedIds.has(row.id))) {
        return {status:422,error:'archive-approval-required'};
      }
      settings.historical = settings.historical.map(({includeInBundle,...row}) =>
        row.selected ? {...row,includeInBundle:true} : row);
    }
    return commit('published',published,{...settings,revision:published.revision+1});
  }
  function saveHero(bytes) {
    const ext = bytes.length >= 12 && bytes.toString('ascii',0,4) === 'RIFF' &&
      bytes.toString('ascii',8,12) === 'WEBP' ? 'webp' :
      bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? 'png' :
      bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217 ? 'jpg' : null;
    if (!ext) return null;
    const id = createHash('sha256').update(bytes).digest('hex') + '.' + ext;
    fs.mkdirSync(mediaDir,{recursive:true});
    try { fs.writeFileSync(path.join(mediaDir,id),bytes,{flag:'wx',mode:0o600}); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    return id;
  }
  function readHero(id) {
    if (!heroAsset.test(id)) return null;
    const source = path.join(mediaDir,id);
    return fs.existsSync(source) ? {
      bytes:fs.readFileSync(source),mime:'image/' + (id.endsWith('.jpg') ? 'jpeg' : id.split('.').at(-1)),
    } : null;
  }
  function publicSettings(approved, legacyVisible) {
    const {revision,defaultAccent,sections,categories,active,hero,historical,updatedAt,historicalHomeCount,organizations} = read();
    const lookup = new Set(approved.map(row=>row.id));
    const result = {revision,defaultAccent,sections,categories,active,historicalHomeCount,...(organizations === undefined ? {} : {organizations}),historical:[],...(hero ? {hero} : {})};
    if (!lookup.size) return result;
    const visible = updatedAt ? historical.filter(row=>row.includeInBundle && lookup.has(row.id)) :
      approved.filter(row=>legacyVisible(row.id));
    return {...result,publicArchiveIds:visible.map(row=>row.id),
      ...(updatedAt ? {publicArchiveAccents:Object.fromEntries(visible.map(row=>[row.id,row.accent]))} : {})};
  }
  return {read,saveDraft,restore,publish,history,publicSettings,saveHero,readHero};
}
module.exports = {createPortalSettings, privatePreviewLimit, acceptancePreviewLimit};

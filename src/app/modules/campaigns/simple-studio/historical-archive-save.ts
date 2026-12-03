import type { ArchiveDetail, ArchiveDraftVersion, ConvertedArchivePreview } from './archive-api.service';

type Doc = ConvertedArchivePreview['document'];
type Row = Record<string, unknown>;
const editable = ['hero','title','story','campaignInfo','header','footer','stats','share','nav'];
const heroMedia = ['image','video','videoPoster','orgLogo'];
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const object = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const owned = (source: Row, keys: string[]) => Object.fromEntries(keys.filter(key => Object.hasOwn(source,key)).map(key => [key,source[key]]));
const titleKeys = ('title subtitle description tag titleColor subtitleColor descriptionColor textColor titleFontSize subtitleFontSize descriptionFontSize titleWeight subtitleWeight descriptionWeight titleLetterSpacing subtitleLetterSpacing titleEffect subtitleEffect descriptionEffect textAlign titleAlign subtitleAlign descriptionAlign').split(' ');
const accepted: Record<string,string[]> = {
  hero:[...titleKeys,...heroMedia,...'slides mediaType position splitEnabled splitRatio height logoWidth logoWidthMobile logoRadius logoBorderWidth showOrgLogo showText showTextMobile logoResponsive logoBelowText logoAnchor textAnchor mobileTextAnchor logoShape logoBorderStyle logoBorderColor subtitleWrap'.split(' ')],
  title:[...titleKeys,'showSubtitleMobile'],
  story:['heading','blocks'],
  campaignInfo:'manager role location category subcategory categoryIcon photo layout desktopAlign showManager showLocation showCategory'.split(' '),
  header:'logo logoImage menuItems mode desktopNavStyle bg textColor fontSize height brandWidth navGap navFontSize desktopMenuAlign'.split(' '),
  footer:'title subtitle brandText footerRightTitle footerRightSubtitle footerRightBody showTopBar showBottomBar barIcons showBrand showLogo showNavigation bg textColor accent barBg barColor barLabelColor barIconColor'.split(' '),
  stats:'showRaised showGoal showProgress showDonors showDays desktopAppearance mobileAppearance desktopAnimate mobileAnimate presentation presetSelections'.split(' '),
  share:'text message mode iconColorMode showWhatsApp showFacebook showTelegram showCopy showNative bg color border radius iconSize'.split(' '),
  nav:'items mobileStyle sticky bg color activeColor borderColor radius fontSize'.split(' '),
};
const storyStyle = 'margin padding fontSize height borderWidth borderRadius lineHeight imageVerticalPosition align background color borderColor equalHeight dividerWidth dividerThickness'.split(' ');

export function archiveSaveDocument(original: Doc, starting: Doc, updated: Doc, page: ArchiveDetail,
  urls: ReadonlyMap<string,string>): Doc {
  const result = structuredClone(original);
  const aliases = new Map<string,string>();
  const bindings = page.convertedPreview?.bindings ?? {};
  for (const [handle,binding] of Object.entries(bindings)) {
    const url = urls.get(binding.role + ':' + binding.ordinal);
    if (url) aliases.set(url,handle);
  }
  for (const [handle,url] of Object.entries(page.convertedPreview?.approvedEmbeds ?? {})) aliases.set(url,handle);
  const media = (value: unknown): string => {
    if (!value) return '';
    if (typeof value === 'string') {
      const handle = aliases.get(value) ?? value;
      if (bindings[handle]?.reviewStatus === 'approved' ||
          Object.hasOwn(page.convertedPreview?.approvedEmbeds ?? {},handle)) return handle;
    }
    throw new Error('Media must be linked and approved in Archive V2 before saving.');
  };
  const markup = (value: unknown): string => typeof value === 'string' ? value
    .replace(/<\/?(?:span|div)\b[^>]*>/gi,'')
    .replace(/<(p|h[2-6]|strong|em|u|ol|ul|li)\b[^>]*>/gi,'<$1>') : '';
  const normalizeBlocks = (value: unknown, prior: unknown, base: unknown): unknown => {
    if (!Array.isArray(value)) return [];
    const startMap = new Map((Array.isArray(prior) ? prior : []).map(row => [row.id,row]));
    const baseMap = new Map((Array.isArray(base) ? base : []).map(row => [row.id,row]));
    const rows = value.map(block => {
      const before = startMap.get(block.id);
      const source = baseMap.get(block.id);
      if (source && same(block,before)) return source;
      const next = {...object(source),...owned(block,['id','type'])};
      if (block.style && !same(block.style,before?.style)) {
        next['style'] = Object.fromEntries(['desktop','mobile'].filter(device => block.style[device])
          .map(device=>[device,owned(object(block.style[device]),storyStyle)]));
      }
      const changed = (field: string) => !source || !same(block[field],before?.[field]);
      switch (block.type) {
        case 'text':
          if (changed('value')) next['value']=markup(block.value);
          for (const key of ['presentation', 'linkUrl']) {
            if (changed(key)) {
              if (block[key]) next[key] = block[key];
              else delete next[key];
            }
          }
          break;
        case 'image':
        case 'video': if (changed('value')) next['value']=media(block.value);
          if (block.type==='image' && changed('imageFit') && ['contain','cover','fill'].includes(block.imageFit)) next['imageFit']=block.imageFit;
          break;
        case 'gallery': if (changed('images')) next['images']=(block.images ?? []).map(media);
          Object.assign(next, owned(block,['galleryStyle','slideSeconds'])); break;
        case 'container':
          Object.assign(next, owned(block,['layout','mobileLayout']));
          next['children']=normalizeBlocks(block.children,before?.children,source?.children); break;
        case 'sections': {
          Object.assign(next, owned(block,['displayMode','mobileDisplayMode']));
          const started = new Map<string,Row>((before?.sections ?? []).map((r:Row)=>[String(r['id']),r]));
          const stored = new Map<string,Row>((source?.sections ?? []).map((r:Row)=>[String(r['id']),r]));
          next['sections']=(block.sections ?? []).map((section:Row)=>({
            ...owned(section,['id','title']),blocks:normalizeBlocks(section['blocks'],
              started.get(String(section['id']))?.['blocks'],stored.get(String(section['id']))?.['blocks']),
          })); break;
        }
        case 'spacer': Object.assign(next,owned(block,['height'])); break;
        case 'divider': break;
        default: throw new Error('This story block is not supported in Archive V2.');
      }
      return next;
    });
    const shown = new Set(startMap.keys());
    for (const [index,old] of (Array.isArray(base) ? base : []).entries()) {
      if (!shown.has(old.id) && !rows.some(row=>row['id']===old.id)) rows.splice(Math.min(index,rows.length),0,old);
    }
    return rows;
  };
  for (const part of editable) {
    const current = object(updated.content[part]);
    const before = object(starting.content[part]);
    const target = {...object(original.content[part])};
    for (const [key,value] of Object.entries(owned(current,accepted[part]))) {
      if (same(value,before[key])) continue;
      target[key] = part === 'story' && key === 'blocks' ? normalizeBlocks(value,before[key],target[key]) :
        (part === 'hero' && heroMedia.includes(key)) || key === 'logoImage' || key === 'photo' ? media(value) :
        part === 'hero' && key === 'slides' && Array.isArray(value) ? value.map(media) : value;
    }
    if (Object.keys(target).length) result.content[part]=target;
    if (!same(updated.visible[part],starting.visible[part]) && typeof updated.visible[part] === 'boolean') {
      result.visible[part]=updated.visible[part];
    }
    const visibility = updated.deviceVisibility?.[part];
    if (visibility && visibility !== starting.deviceVisibility?.[part]) {
      result.deviceVisibility={...result.deviceVisibility,[part]:visibility};
    }
  }
  const validOrder = new Set([...editable,'sponsors','donationBox','rewards','donors','ambassadors','races','updates','comments','donate']);
  for (const device of ['desktop','mobile']) {
    const order = updated.sectionOrder?.[device];
    if (Array.isArray(order) && !same(order,starting.sectionOrder?.[device])) {
      result.sectionOrder={...result.sectionOrder,[device]:order.filter(part=>validOrder.has(part))};
    }
  }
  if (!same(updated.template,starting.template)) result.template=updated.template;
  for (const [key,value] of Object.entries(owned(updated.theme,['primary','secondary','surface','ink','font']))) {
    if (!same(value,starting.theme[key])) result.theme[key]=value;
  }
  const changes = (current:Row,before:Row): Row => Object.fromEntries(
    [['boxAmountStyle','amountStyle'],['boxRewardsPlacement','rewardsPlacement'],['boxAccent','accentColor']]
      .filter(([name])=>current[name]!==undefined&&!same(current[name],before[name]))
      .map(([name,key])=>[key,current[name]]));
  const donate = object(updated.content['donate']);
  const previous = object(starting.content['donate']);
  const appearance = {...object(original.content['donatePresentation']),...changes(donate,previous)};
  for (const device of ['desktop','mobile']) {
    const delta=changes(object(object(donate['boxResponsive'])[device]),object(object(previous['boxResponsive'])[device]));
    if (Object.keys(delta).length) appearance[device]={...object(appearance[device]),...delta};
  }
  if (Object.keys(appearance).length) result.content['donatePresentation']=appearance;
  return result;
}

export function archiveSaveCommand(draft: ArchiveDraftVersion, document: Doc) {
  if (draft.archiveDocumentFormat !== 2 || !draft.version || !draft.draftRevisionId) throw new Error('Archive V2 draft required');
  return {expectedVersion:draft.version,baseRevisionId:draft.draftRevisionId,
    documentFormatVersion:draft.documentFormatVersion ?? 1,reason:'Simple Studio historical draft edit',document};
}

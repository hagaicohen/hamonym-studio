import { endedCampaignMetrics } from './ended-campaign-metrics';
import { SecurityContext } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { EMPTY, auditTime, catchError, defer, endWith, from, map, mergeMap, startWith, switchMap, tap } from 'rxjs';
import { ArchiveApiService, ArchiveDetail } from './archive-api.service';
import { blankCampaign } from './vendor-v462/core/campaign-defaults';
import { resolveVideoSource } from './vendor-v462/media/video-source';
import { applyHistoricalHeroFacts, withLocalHistoricalHeroFacts } from './historical-hero-facts';

export function loadSharedArchivePreview(api: ArchiveApiService, id: string, revisionId: string | undefined,
  sanitizer: DomSanitizer, objectUrl: (blob: Blob) => string, variant: 'hist07' | 'hist10a' = 'hist07') {
  const projection = api.preview(id, revisionId, variant,true).pipe(switchMap(page => {
    const preview = page.convertedPreview;
    if (page.kind !== 'archive' || page.status !== 'ended' || (variant === 'hist10a' && page.canonical !== null) || !preview?.unified) {
      throw new Error('Shared archive preview is unavailable');
    }
    const assets = (page.presentation.privateMedia ?? []).filter(asset =>
      Object.values(preview.bindings).some(binding => binding.role === asset.role && binding.ordinal === asset.ordinal &&
        (binding.reviewStatus === 'approved' || binding.reviewedForPrivatePreview === true)));
    const urls = new Map<string, string>();
    const hero = preview.document.content['hero'];
    const priorities = ['image','videoPoster','video','orgLogo'].map(field => {
      const binding = preview.bindings[String(hero?.[field] ?? '')];
      return binding ? binding.role + ':' + binding.ordinal : '';
    });
    const key = (asset: typeof assets[number]) => asset.role + ':' + asset.ordinal;
    const byKey = new Map(assets.map(asset => [key(asset),asset]));
    const ordered = [...new Set([...priorities,...byKey.keys()])].flatMap(id => {
      const asset = byKey.get(id);
      return asset ? [asset] : [];
    });
    const downloads = from(ordered).pipe(mergeMap(asset => defer(() => api.previewMedia(id,asset)).pipe(
      tap(blob => {
        if (/^(?:image\/(?:png|jpeg|webp|gif|avif)|video\/(?:mp4|webm))$/i.test(blob.type)) {
          urls.set(key(asset),objectUrl(blob));
        }
      }),
      catchError(() => EMPTY),
    ),4), auditTime(32), map(() => false), startWith(false), endWith(true));
    return downloads.pipe(map(mediaSettled => {
      const projection = projectArchiveDocument(page, urls, text => sanitizer.sanitize(SecurityContext.HTML, text) ?? '');
      if (page.historicalHeroFacts) applyHistoricalHeroFacts(projection.document, page.historicalHeroFacts);
      return { page, ...projection, mediaSettled, localAssetUrls: new Map(urls) };
    }));
  }));
  const bundledFacts = /-(?:r7|sample|related|batch|template(?:-r2)?)$/.test(id) || (typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('launch') === '1');
  const withFacts = variant === 'hist10a' && !bundledFacts ? withLocalHistoricalHeroFacts(projection, api, id) : projection;
  return withFacts;
}

export function projectArchiveDocument(page: ArchiveDetail, urls: ReadonlyMap<string, string>, sanitizeHtml: (text: string) => string) {
  const preview = page.convertedPreview!;
  const document = structuredClone(preview.document);
  if (page.canonical === null && typeof page.portalAccent === 'string' && /^#[0-9a-f]{6}$/i.test(page.portalAccent)) {
    document.theme = {...document.theme,primary:page.portalAccent};
  }
  const defaults = blankCampaign().content;
  const content = document.content;
  for (const key of Object.keys(defaults)) {
    content[key] = { ...defaults[key], ...content[key] };
  }
  const storedStats = preview.document.content['stats'] ?? {};
  const savedCard = preview.document.management?.heroStatsCard as Record<string, unknown> | undefined;
  content['stats']['archiveR6Presentation'] =
    !savedCard?.enabled && !savedCard?.sidebarStyled &&
    !['presentation','desktopAppearance','mobileAppearance','presetSelections']
      .some(field => Object.hasOwn(storedStats,field));
  const resolve = (handle: unknown) => {
    if (typeof handle !== 'string' || !Object.hasOwn(preview.bindings, handle)) return '';
    const binding = preview.bindings[handle];
    if (binding.reviewStatus !== 'approved' && binding.reviewedForPrivatePreview !== true) return '';
    return urls.get(binding.role + ':' + binding.ordinal) ?? '';
  };
  let missingMedia = false;
  const image = (handle: unknown) => {
    const url = resolve(handle);
    if (typeof handle === 'string' && handle && !url) missingMedia = true;
    return url;
  };
  const hero = content['hero'];
  if (page.canonical === null) {
    document.visible['header'] = true;
    document.deviceVisibility = {...document.deviceVisibility,header:'both'};
    hero['splitSummaryLines'] = 4;
    hero['splitCta'] = false;
    if (typeof hero['tag'] === 'string' && /^(?:הקמפיין הסתיים|הסתיים)[.!]?$/.test(hero['tag'].trim())) {
      delete hero['tag'];
    }
  }
  const videoConfigured = hero['mediaType'] === 'video';
  const heroImage = hero['image'];
  const videoHandle = hero['video'];
  hero['image'] = videoConfigured ? resolve(heroImage) : image(heroImage);
  for (const field of ['orgLogo', 'video', 'videoPoster']) hero[field] = resolve(hero[field]);
  const approvedEmbeds = preview.approvedEmbeds ?? {};
  if (videoConfigured && !hero['video'] && page.canonical === null &&
      typeof videoHandle === 'string' && Object.hasOwn(approvedEmbeds, videoHandle)) {
    const approvedVideo = resolveVideoSource(approvedEmbeds[videoHandle]);
    if (approvedVideo?.kind === 'youtube' || approvedVideo?.kind === 'vimeo') {
      hero['video'] = approvedVideo.embedUrl;
    }
  }
  const missingHeroVideo = videoConfigured && !hero['video'];
  if (missingHeroVideo) {
    const fallback = hero['videoPoster'] || hero['image'];
    if (fallback) {
      hero['mediaType'] = 'image';
      hero['image'] = fallback;
      hero['position'] = 'center';
    } else {
      missingMedia = true;
    }
  }
  if (Array.isArray(hero['slides'])) hero['slides'] = hero['slides'].map(resolve).filter(Boolean);
  // Keep the campaign identity above the story when its original HERO media cannot be shown.
  if (document.visible['hero'] === false && !hero['image'] && !hero['video'] && page.title.trim()) {
    Object.assign(hero, { title: page.title, showText: true, showTextMobile: true, height: 160 });
    document.visible['hero'] = true;
    document.deviceVisibility = { ...document.deviceVisibility, hero: 'both' };
  }
  content['header']['logoImage'] = resolve(content['header']['logoImage']);

  const covered = new Set(preview.rewards?.length ? preview.replacesStoryBlockIds : []);
  const projectBlocks = (blocks: Record<string, unknown>[]): Record<string, unknown>[] => blocks.flatMap(block => {
    if (covered.has(String(block['id']))) return [];
    if (block['type'] === 'image' || block['type'] === 'video') {
      const value = block['type'] === 'image' ? image(block['value']) : resolve(block['value']);
      if (!value) return [];
      if (block['type'] !== 'image' || block['imageFit'] !== 'contain' || !page.historicalStoryMedia) {
        return [{ ...block, value }];
      }
      const sizing = page.historicalStoryMedia[String(block['value'])];
      const style = (block['style'] ?? {}) as Record<string, Record<string, unknown>>;
      const previous = Object.fromEntries(['desktop','mobile'].map(device => [device, {
        height:style[device]?.['height'], align:style[device]?.['align'] ?? null,
      }]));
      return [{ ...block, value, historicalImageSize: {...sizing, previous} }];
    }
    if (block['type'] === 'gallery' && Array.isArray(block['images'])) {
      const images = block['images'].map(image).filter(Boolean);
      return images.length ? [{ ...block, images }] : [];
    }
    if (block['type'] === 'container' && Array.isArray(block['children'])) {
      return [{ ...block, children: projectBlocks(block['children']) }];
    }
    if (block['type'] === 'sections' && Array.isArray(block['sections'])) {
      const sections = block['sections'].filter(section => section.title?.trim() !== 'נתוני מקור');
      return [{ ...block, sections: sections.map(section => ({
        ...section, blocks: projectBlocks(section.blocks),
      })) }];
    }
    return [typeof block['value'] === 'string' ? { ...block, value: sanitizeHtml(block['value']) } : block];
  });
  const story = content['story'];
  if (Array.isArray(story['blocks'])) story['blocks'] = projectBlocks(story['blocks']);
  const acceptance = page.canonical === null ? page.privateAcceptanceMetrics : undefined;
  const metrics = endedCampaignMetrics(acceptance ?? page.approvedMetrics);
  content['stats']['archiveMetrics'] = metrics;
  content['stats']['archiveAcceptance'] = !!acceptance && Object.keys(acceptance.sources).length > 0;
  if (acceptance) {
    document.visible['stats'] = true;
    document.deviceVisibility = {...document.deviceVisibility, stats:'both'};
  }
  if (preview.sharedHistoricalPresentation && page.approvedMetrics.values.length) {
    document.visible['stats'] = true;
    document.deviceVisibility = {...document.deviceVisibility, stats:'both'};
  }
  if (preview.sharedHistoricalPresentation && hero['splitEnabled'] === true && hero['mediaType'] === 'video') {
    hero['showText'] = false;
    hero['showTextMobile'] = false;
  }

  const r7 = page.canonical === null && preview.historicalR7Defaults === true;
  const summaryTitleOnly = page.canonical === null && hero['splitEnabled'] === true;
  if (summaryTitleOnly) {
    if (!hero['title']) hero['title'] = page.title;
    hero['showText'] = true;
    hero['showTextMobile'] = true;
  }
  content['stats']['archiveSummaryTitleOnly'] = summaryTitleOnly;
  if (r7) {
    const footer = content['footer'];
    content['footer'] = {...footer,
      showTopBar:false, showBottomBar:true, bg:'#171b25', textColor:'#f4f5f7',
      barBg:preview.document.content['footer']?.['barBg'] ?? '#ffffff',
      showBrand:true, showNavigation:true, showNewsletter:true, showContact:true,
    };
    document.visible['footer'] = true;
    document.deviceVisibility = {...document.deviceVisibility, footer:'both'};
    document.visible['title'] = true;
    document.deviceVisibility = {...document.deviceVisibility, title:'both'};
    document.visible['donors'] = !!preview.historicalDonors?.length;
    document.visible['rewards'] = !!preview.rewards?.length;
  }
  content['stats']['archiveMetricsPending'] = !acceptance && preview.documentedMetrics === true;
  content['donate'] = { ...content['donate'], ...preview.donationStyle, boxEnabled: true, boxAmounts: [] };
  if (preview.historicalSupportAmounts) {
    content['donate']['archiveHistorical'] = true;
    content['donate']['boxAmounts'] = preview.historicalSupportAmounts
      .filter(amount => Number.isSafeInteger(amount) && amount > 0)
      .map(amount => ({amount, kind: 'one-time'}));
  }
  if (preview.historicalReview) {
    content['donate']['archiveHistoricalR3'] = true;
  }
  if (preview.sharedHistoricalPresentation) {
    content['donate']['sharedHistoricalPresentation'] = true;
    content['donate']['useSharedRewardsShortcut'] = preview.useSharedRewardsShortcut === true;
    if (preview.compactHistoricalControls) {
      content['donate']['compactHistoricalControls'] = true;
      if (preview.attachCatalogToHero) {
        content['donate']['boxAmountStyle'] = 'soft';
        content['donate']['boxRewardsPlacement'] = 'integrated';
        content['campaignInfo'] = {...content['campaignInfo'],attachToHero:true};
      }
      content['donate']['boxOtherStyle'] = 'card';
      const devices = content['donate']['boxResponsive'] as Record<string, Record<string, unknown>> | undefined;
      if (devices) content['donate']['boxResponsive'] = Object.fromEntries(Object.entries(devices)
        .map(([device, settings]) => [device, {...settings, boxOtherStyle:'card', boxAllowOther:true}]));
      content['footer'] = {...content['footer'],showBrand:true,showNavigation:true,showNewsletter:true,showContact:true};
    }
    content['stats']['sharedHistoricalPresentation'] = true;
    content['donate']['boxAllowOther'] = true;
  }
  const appearance = content['donatePresentation'];
  if (appearance) {
    const donate = content['donate'];
    const projectAppearance = (value: Record<string, unknown>) => ({
      ...(['default', 'soft'].includes(String(value['amountStyle'])) ? {boxAmountStyle:value['amountStyle']} : {}),
      ...(['default', 'integrated'].includes(String(value['rewardsPlacement'])) ? {boxRewardsPlacement:value['rewardsPlacement']} : {}),
      ...(typeof value['accentColor'] === 'string' && /^#[0-9a-f]{6}$/i.test(value['accentColor'])
        ? {boxAccent:value['accentColor']} : {}),
    });
    const shared = projectAppearance(appearance);
    const deviceLooks = Object.fromEntries(['desktop', 'mobile'].map(device => [
      device, projectAppearance((appearance[device] ?? {}) as Record<string, unknown>),
    ]));
    if (Object.keys(shared).length || Object.values(deviceLooks).some(look => Object.keys(look).length)) {
      // The shared archive presentation keeps all donation controls read-only.
      Object.assign(donate, shared, {sharedHistoricalPresentation:true, compactHistoricalControls:true,
        useSharedRewardsShortcut:true});
      const responsive = (donate['boxResponsive'] ?? {}) as Record<string, Record<string, unknown>>;
      donate['boxResponsive'] = {...responsive, ...Object.fromEntries(['desktop', 'mobile'].map(device => [
        device, {...responsive[device], ...shared, ...deviceLooks[device]},
      ]))};
    }
  }
  if (page.canonical === null) {
    content['donate']['archiveHistorical'] = true;
    Object.assign(content['footer'], {bg:'#171b25', textColor:'#f4f5f7'});
    delete content['stats']['historicalReview'];
  }
  document.visible['donationBox'] = true;
  document.deviceVisibility = { ...document.deviceVisibility, donationBox: 'both' };
  for (const order of Object.values(document.sectionOrder ?? {})) {
    if (order.includes('stats') && !order.includes('donationBox')) {
      order.splice(order.indexOf('stats') + 1, 0, 'donationBox');
    }
  }
  if (preview.rewards?.length) {
    content['rewards'] = {
      ...content['rewards'],
      desktopPosition: content['rewards']['desktopPosition'] ?? 'main',
      showImages: content['rewards']['showImages'] ?? preview.rewards.some(reward => !!reward.image),
      items: preview.rewards.map(({ id, name, description, amount, image }) => ({
        id, name, description, amount, image: resolve(image),
      })),
    };
    document.visible['rewards'] = true;
    document.deviceVisibility = { ...document.deviceVisibility, rewards: 'both' };
    for (const device of ['desktop', 'mobile']) {
      const order = document.sectionOrder?.[device];
      if (order?.includes('story') && !order.includes('rewards')) {
        order.splice(order.indexOf('story') + 1, 0, 'rewards');
      }
    }
  }
  const sponsors = (page.presentation.privateMedia ?? []).flatMap(asset => {
    if (asset.role !== 'partner_logo') return [];
    const binding = Object.values(preview.bindings).find(row =>
      row.role === asset.role && row.ordinal === asset.ordinal && row.reviewStatus === 'approved');
    const logo = binding && urls.get(asset.role + ':' + asset.ordinal);
    const org = page.organizations.find(org =>
      org.organization_id === asset.organizationId && ['partner', 'sponsor'].includes(org.role));
    return logo && org ? [{ logo, name: org.display_name_snapshot }] : [];
  });
  if (page.canonical !== null) {
    for (const partner of preview.partners ?? []) {
      const logo = resolve(partner.handle);
      if (logo && partner.name) sponsors.push({ logo, name: partner.name });
    }
  }
  const modules = document.management?.['modules'] as Record<string, unknown> | undefined;
  const historicalDonors = (preview.historicalReview || preview.sharedHistoricalPresentation) ? (preview.historicalDonors ?? []).map(row => ({
    name: row.displayName, amount: row.amount, currency: row.currency, historical: true,
  })) : null;
  if (historicalDonors) {
    document.visible['donors'] = !r7 || !!preview.historicalDonors?.length;
    document.deviceVisibility = { ...document.deviceVisibility, donors: 'both' };
    for (const order of Object.values(document.sectionOrder ?? {})) {
      if (order.includes('story') && !order.includes('donors')) order.splice(order.indexOf('story') + 1, 0, 'donors');
    }
  }
  document.management = { ...document.management, modules: { ...modules, sponsors: { items: sponsors },
    ...(historicalDonors ? {donors: {items: historicalDonors}} : {}) } };
  if (!sponsors.length) document.visible['sponsors'] = false;
  if (document.visible['story'] === true && Array.isArray(story['blocks']) && story['blocks'].length > 0) {
    document.visible['nav'] = true;
    document.deviceVisibility = { ...document.deviceVisibility, nav: 'both' };
  }
  if (page.canonical === null && preview.sharedHistoricalPresentation === true && preview.attachCatalogToHero === true) {
    // These are presentation presets only. ARCHIVE_READ_ONLY still disables every payment action.
    const donate = content['donate'];
    if (!Array.isArray(donate['boxAmounts']) || !donate['boxAmounts'].length) {
      donate['boxAmounts'] = [50, 100, 180, 360, 500, 1000].map(amount => ({amount, kind:'once', months:1}));
    }
    donate['archiveHistorical'] = true;
    donate['archiveHistoricalR3'] = false;
    donate['useSharedRewardsShortcut'] = true;
    content['stats']['archiveAcceptance'] = false;
    content['stats']['archiveMetricsPending'] = false;
    if (preview.historicalR7Defaults === true) {
      const available = metrics.values.length > 0;
      document.visible['stats'] = available;
      content['footer']['showBottomBar'] = available;
    }
  }
  if (!metrics.values.length) {
    document.visible['stats'] = false;
    content['footer']['showBottomBar'] = false;
  }
  content['donate']['boxAllowOther'] = false;
  return { document, missingMedia, missingHeroVideo };
}

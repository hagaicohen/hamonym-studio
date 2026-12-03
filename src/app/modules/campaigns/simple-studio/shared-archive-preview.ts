import { auditTime } from 'rxjs';
import { applyLocalArchiveEdits, canEditHistoricalLocally } from './historical-local-edit';
import { applyHistoricalHeroFacts, withLocalHistoricalHeroFacts } from './historical-hero-facts';
import { SecurityContext } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Observable, Subscription, catchError, filter, from, map, merge, mergeMap, of, startWith, switchMap, timeout } from 'rxjs';
import type { ArchiveMediaDemand } from './archive-capabilities';
import { ArchiveApiService, ArchiveDetail, ArchiveMedia } from './archive-api.service';
import { resolveVideoSource } from './vendor-v462/media/video-source';
import { blankCampaign } from './vendor-v462/core/campaign-defaults';

async function trimTransparentLogoMargins(blob: Blob): Promise<Blob | null> {
  if (blob.type !== 'image/png' || typeof createImageBitmap !== 'function') return null;
  const bitmap = await createImageBitmap(blob);
  try {
    const {width, height} = bitmap;
    if (width * height > 4_000_000) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const {data} = context.getImageData(0, 0, width, height);
    let left = width, right = -1, top = height, bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!data[(y * width + x) * 4 + 3]) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < left || (right - left + 1 >= width * .9 && bottom - top + 1 >= height * .9)) return null;
    canvas.width = right - left + 1;
    canvas.height = bottom - top + 1;
    context.drawImage(bitmap, -left, -top);
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  } finally {
    bitmap.close();
  }
}

function mediaKey(binding: { role: string; ordinal: number }): string {
  return binding.role + ':' + binding.ordinal;
}

function scheduledArchiveMedia(page: ArchiveDetail, assets: ArchiveMedia[], download: (asset: ArchiveMedia) => Observable<boolean>,
  demand: Observable<ArchiveMediaDemand>, mobile?: MediaQueryList): Observable<boolean> {
  return new Observable(output => {
    const preview = page.convertedPreview!;
    const {content, template} = preview.document;
    const assetsByKey = new Map(assets.map(asset => [mediaKey(asset), asset]));
    const keyFor = (handle: unknown) => {
      const binding = typeof handle === 'string' && Object.hasOwn(preview.bindings, handle) ? preview.bindings[handle] : null;
      return binding && assetsByKey.has(mediaKey(binding)) ? mediaKey(binding) : null;
    };
    const selected = new Map<string, string[]>();
    const started = new Set<string>();
    const lifetime = new Subscription();
    let tab = 'story';
    let nearSponsors = false;
    let running = 0;
    type Row = Record<string, unknown>;

    function storyMedia(row: Row, group: string, keys: {key: string; image: boolean}[]) {
      const sections = row['sections'] as Row[] | undefined;
      const sectionMode = (mobile?.matches && row['mobileDisplayMode']) || row['displayMode'];
      if (Array.isArray(sections) && (row['type'] === 'sections' || row['structure'] === 'sections')) {
        const ids = selected.get(group) ?? sections.slice(0, 1).map(section => String(section['id']));
        for (const section of sections) {
          if ((sectionMode === 'tabs' || sectionMode === 'accordion') && !ids.includes(String(section['id']))) continue;
          storyMedia(section, group, keys);
        }
        return;
      }
      for (const block of (row['blocks'] ?? row['children'] ?? []) as Row[]) {
        const type = block['type'];
        if (type === 'sections' || type === 'container') storyMedia(block, String(block['id'] ?? group), keys);
        const handles = type === 'gallery' ? block['images'] : type === 'image' || type === 'video' ? [block['value']] : [];
        if (!Array.isArray(handles)) continue;
        for (const handle of handles) {
          const key = keyFor(handle);
          if (key) keys.push({key, image:type !== 'video'});
        }
      }
    }

    function pump() {
      if (output.closed) return;
      const hero = content['hero'];
      const storyKeys: {key: string; image: boolean}[] = [];
      if (tab === 'story') storyMedia(content['story'] ?? {}, 'story', storyKeys);
      const rewardKeys = tab === 'rewards' || (!mobile?.matches && template !== 'panorama')
        ? (preview.rewards ?? []).map(reward => keyFor(reward.image)) : [];
      const primary = [keyFor(hero?.['videoPoster']), keyFor(hero?.['orgLogo']),
        storyKeys.find(item => item.image)?.key, keyFor(hero?.['image'])];
      if (tab === 'rewards') primary.push(rewardKeys.find(Boolean));
      const slides = Array.isArray(hero?.['slides']) ? hero['slides'].map(keyFor) : [];
      const background = [keyFor(hero?.['video']), ...storyKeys.map(item => item.key), ...rewardKeys, ...slides];
      const partners = nearSponsors ? [
        ...(preview.partners ?? []).map(partner => keyFor(partner.handle)),
        ...assets.filter(asset => asset.role === 'partner_logo').map(mediaKey),
      ] : [];
      for (const [keys, limit] of [[primary, 4], [background, 3], [partners, 2]] as const) {
        for (const key of keys) {
          if (running >= limit || output.closed) break;
          if (!key || started.has(key)) continue;
          started.add(key);
          running++;
          lifetime.add(download(assetsByKey.get(key)!).subscribe({
            next: result => output.next(result),
            complete: () => { running--; queueMicrotask(pump); },
          }));
        }
      }
    }
    lifetime.add(demand.subscribe(event => {
      if (event.kind === 'tab') tab = event.id;
      else if (event.kind === 'section') selected.set(event.group, event.ids);
      else nearSponsors = true;
      pump();
    }));
    mobile?.addEventListener('change', pump);
    pump();
    return () => {
      mobile?.removeEventListener('change', pump);
      lifetime.unsubscribe();
    };
  });
}

export function loadSharedArchivePreview(api: ArchiveApiService, id: string, revisionId: string | undefined,
  sanitizer: DomSanitizer, objectUrl: (blob: Blob) => string, variant: 'hist07' | 'hist10a' = 'hist07',
  demand?: Observable<ArchiveMediaDemand>, mobile?: MediaQueryList) {
  const projection = api.preview(id, revisionId, variant).pipe(switchMap(page => {
    const preview = page.convertedPreview;
    if (page.kind !== 'archive' || page.status !== 'ended' || (variant === 'hist10a' && page.canonical !== null) || !preview?.unified) {
      throw new Error('Shared archive preview is unavailable');
    }
    const assets = (page.presentation.privateMedia ?? []).filter(asset =>
      Object.values(preview.bindings).some(binding => binding.role === asset.role && binding.ordinal === asset.ordinal &&
        (binding.reviewStatus === 'approved' || binding.reviewedForPrivatePreview === true)));
    const urls = new Map<string, string>();
    const hero = preview.document.content['hero'];
    const logoHandle = hero?.['orgLogo'];
    const logo = typeof logoHandle === 'string' ? preview.bindings[logoHandle] : undefined;
    const download = (asset: ArchiveMedia) => api.previewMedia(id, asset).pipe(
      timeout({first: 15000}),
      mergeMap(blob => {
        if (!/^(?:image\/(?:png|jpeg|webp|gif|avif)|video\/(?:mp4|webm))$/i.test(blob.type.split(';')[0].trim())) return of(null);
        if (variant !== 'hist10a' || logo?.role !== asset.role || logo.ordinal !== asset.ordinal) {
          return of({blob, trimmed: null});
        }
        return from(trimTransparentLogoMargins(blob).catch(() => null)).pipe(map(trimmed => ({blob, trimmed})));
      }),
      map(result => {
        if (!result) return false;
        if (result.trimmed) urls.set('summary-logo', objectUrl(result.trimmed));
        urls.set(asset.role + ':' + asset.ordinal, objectUrl(result.blob));
        return true;
      }),
      catchError(() => of(false)),
    );
    const downloads = demand ? scheduledArchiveMedia(page, assets, download, demand, mobile)
      : from(assets).pipe(mergeMap(download, 4));
    const heroHandle = hero?.['video'];
    const approvedHero = typeof heroHandle === 'string' ? preview.approvedEmbeds?.[heroHandle] : undefined;
    const vimeo = typeof approvedHero === 'string' && resolveVideoSource(approvedHero);
    const poster = vimeo && vimeo.kind === 'vimeo' && !hero?.['videoPoster'] ? from(
      fetch('https://vimeo.com/api/oembed.json?url=' + encodeURIComponent('https://vimeo.com/' + vimeo.id) + '&width=960',
        {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(5000)})
        .then(response => response.ok ? response.json() : null)
        .then(metadata => {
          if (typeof metadata?.thumbnail_url !== 'string') return false;
          const thumbnail = new URL(metadata.thumbnail_url);
          if (thumbnail.origin !== 'https://i.vimeocdn.com' || !thumbnail.pathname.startsWith('/video/')) return false;
          urls.set('vimeo-poster', thumbnail.href);
          return true;
        }),
    ).pipe(catchError(() => of(false))) : of(false);
    return merge(downloads, poster).pipe(filter(Boolean), auditTime(32), startWith(true), map(() => {
      const projection = projectArchiveDocument(page, urls, text => sanitizer.sanitize(SecurityContext.HTML, text) ?? '');
      if (page.historicalHeroFacts) applyHistoricalHeroFacts(projection.document, page.historicalHeroFacts);
      return { page, ...projection, localAssetUrls: new Map(urls) };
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
  const sourceAmounts = document.content['donate']?.['boxAmounts'];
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
  const video = (handle: unknown) => {
    const blobUrl = resolve(handle);
    if (blobUrl) return blobUrl;
    const embeds = preview.approvedEmbeds;
    if (typeof handle !== 'string' || !embeds || !Object.hasOwn(embeds, handle)) return '';
    const approved = resolveVideoSource(embeds[handle]);
    return approved && approved.kind !== 'file' ? approved.url : '';
  };
  let missingMedia = false;
  const image = (handle: unknown) => {
    const url = resolve(handle);
    if (typeof handle === 'string' && handle && !url) missingMedia = true;
    return url;
  };
  const hero = content['hero'];
  hero['image'] = image(hero['image']);
  for (const field of ['orgLogo', 'videoPoster']) hero[field] = resolve(hero[field]);
  hero['archiveSummaryLogo'] = urls.get('summary-logo') ?? '';
  hero['video'] = video(hero['video']);
  if (!hero['videoPoster']) hero['videoPoster'] = urls.get('vimeo-poster') ?? '';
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
      const value = block['type'] === 'image' ? image(block['value']) : video(block['value']);
      return value ? [{ ...block, value }] : [];
    }
    if (block['type'] === 'gallery' && Array.isArray(block['images'])) {
      const images = block['images'].map(image).filter(Boolean);
      return images.length ? [{ ...block, images }] : [];
    }
    if (block['type'] === 'container' && Array.isArray(block['children'])) {
      return [{ ...block, children: projectBlocks(block['children']) }];
    }
    if (block['type'] === 'sections' && Array.isArray(block['sections'])) {
      return [{ ...block, sections: block['sections'].map(section => ({
        ...section, blocks: projectBlocks(section.blocks),
      })) }];
    }
    return [typeof block['value'] === 'string' ? { ...block, value: sanitizeHtml(block['value']) } : block];
  });
  // The shared archive host already disables all public share actions.
  content['share']['url'] = '';
  document.visible['share'] = true;
  document.deviceVisibility = {...document.deviceVisibility, share:'both'};
  document.visible['footer'] = true;
  document.deviceVisibility = {...document.deviceVisibility, footer:'both'};
  const story = content['story'];
  if (Array.isArray(story['blocks'])) story['blocks'] = projectBlocks(story['blocks']);
  const acceptance = page.canonical === null ? page.privateAcceptanceMetrics : undefined;
  content['stats']['archiveMetrics'] = acceptance ?? page.approvedMetrics;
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

  if (preview.approvedEmbeds && page.approvedMetrics.values.length) {
    document.visible['stats'] = true;
    document.deviceVisibility = {...document.deviceVisibility, stats:'both'};
    for (const order of Object.values(document.sectionOrder ?? {})) {
      if (order.includes('title') && !order.includes('stats')) order.splice(order.indexOf('title') + 1, 0, 'stats');
    }
  }
  const r7 = page.canonical === null && preview.historicalR7Defaults === true;
  const summaryTitleOnly = r7 && preview.summaryTitleOnly === true && hero['splitEnabled'] === true;
  if (summaryTitleOnly) {
    hero['showText'] = true;
    hero['showTextMobile'] = true;
  }
  content['stats']['archiveSummaryTitleOnly'] = summaryTitleOnly;
  if (r7) {
    const footer = content['footer'];
    content['footer'] = {...footer,
      showTopBar:false, showBottomBar:true,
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
  content['donate'] = { ...content['donate'], ...preview.donationStyle, boxEnabled: true, boxAmounts: Array.isArray(sourceAmounts) ? sourceAmounts.filter(card => typeof card?.amount === 'number' && Number.isFinite(card.amount) && card.amount > 0).map(({amount, kind, months}) => ({amount, kind, months})) : [] };
  if (preview.historicalSupportAmounts) {
    content['donate']['archiveHistorical'] = true;
    content['donate']['boxAmounts'] = preview.historicalSupportAmounts
      .filter(amount => Number.isSafeInteger(amount) && amount > 0)
      .map(amount => ({amount, kind: 'one-time'}));
  }
  if (preview.historicalReview) {
    content['stats']['historicalReview'] = preview.historicalReview;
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
      desktopPosition: 'main', showImages: preview.rewards.some(reward => !!reward.image), showDescriptions: true,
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
  for (const partner of preview.partners ?? []) {
    const logo = resolve(partner.handle);
    if (logo) sponsors.push({logo,name:partner.name});
  }
  if (sponsors.length && preview.partners?.length) {
    document.visible['sponsors'] = true;
    document.deviceVisibility = {...document.deviceVisibility,sponsors:'both'};
  }
  document.visible['donors'] = !r7 || !!preview.historicalDonors?.length;
  document.deviceVisibility = { ...document.deviceVisibility, donors: 'both' };
  for (const order of Object.values(document.sectionOrder ?? {})) {
    if (order.includes('story') && !order.includes('donors')) order.splice(Math.max(order.indexOf('story'), order.indexOf('rewards')) + 1, 0, 'donors');
  }
  const modules = document.management?.['modules'] as Record<string, unknown> | undefined;
  const donors = (preview.historicalDonors ?? []).map(row => ({
    name: row.displayName, amount: row.amount, currency: row.currency, historical: true,
  }));
  content['donors'] = {...content['donors'], defaultSort:'recent', count:Math.max(1, donors.length),
    showAmounts:true, showTime:false, showAvatars:false, showDedications:false};

  const pendingSponsors = !sponsors.length && ((preview.partners?.length ?? 0) > 0 ||
    (page.presentation.privateMedia ?? []).some(asset => asset.role === 'partner_logo'));
  if (pendingSponsors) {

    document.visible['sponsors'] = true;
    document.deviceVisibility = {...document.deviceVisibility,sponsors:'both'};
  } else if (!sponsors.length) document.visible['sponsors'] = false;
  document.management = { ...document.management, modules: { ...modules, donors: { items: donors },
    sponsors: { items: sponsors, pending: pendingSponsors } } };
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
      const metrics = acceptance ?? page.approvedMetrics;
      const available = metrics.values.some(value => ['raised','target','supporters'].includes(value.key) &&
        /^\d+(?:\.\d+)?$/.test(value.value) && (value.key !== 'target' || Number(value.value) > 0));
      document.visible['stats'] = available;
      content['footer']['showBottomBar'] = available;
    }
  }
  return { document, missingMedia };
}

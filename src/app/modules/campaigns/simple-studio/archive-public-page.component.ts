
import { ArchiveApiService, ArchiveDetail, ArchiveMedia } from './archive-api.service';
import { ApplicationRef, Component, ComponentRef, DestroyRef, ElementRef, EnvironmentInjector, ErrorHandler, createComponent, createEnvironmentInjector, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ARCHIVE_READ_ONLY, ARCHIVE_PARTS, archiveCapabilities } from './archive-capabilities';
import { blankCampaign } from './vendor-v462/core/campaign-defaults';
import { CampaignStateService } from './vendor-v462/core/campaign-state.service';
import { PublicPageComponent } from './vendor-v462/public-page/parts/public-page.component';

import { PublicPartsService } from './vendor-v462/public-page/parts/public-parts.service';
import { archiveStoryParagraphs } from './archive-story';
import { STUDIO_SERVICES } from './vendor-v462/core/studio-services';

@Component({
  standalone: true,

  template: `
    <link rel="stylesheet" href="/simple-studio/v462/styles.css">
    <main dir="rtl" class="archive-page">
      @if (failed()) { <p role="alert">הקמפיין אינו זמין.</p> }
      @if (copied()) { <span role="status">הקישור הועתק</span> }
      @if (previewMode && page()?.convertedPreview?.reviewStatus === 'pending') {
        <p role="status">תצוגה פרטית · מסמך ההמרה ונכסי מדיה שסומנו כממתינים דורשים אישור.</p>
      }
      @if (previewMode && page()?.convertedPreview?.documentedMetrics) {
        <p>נתוני הגיוס כפי שהוצגו במקור. מספר התומכים אינו ספירה של תורמים ייחודיים.</p>
      }
      <div #renderer id="preview"></div>
    </main>
  `,
  styles: [`
    :host { display: block; }
    .archive-page > #preview {
      margin: 0;
      width: 100% !important;
      max-width: none !important;
      min-height: 0;
      max-height: none !important;
      height: auto;
      overflow: visible;
      box-shadow: none;
      border: 0;
      border-radius: 0;
    }
  `],
})
export class ArchivePublicPageComponent {
  private readonly route = inject(ActivatedRoute);
  readonly previewMode = this.route.snapshot.data['archivePreview'] === true;
  private readonly archive = inject(ArchiveApiService);
  private readonly parent = inject(EnvironmentInjector);
  private readonly outlet = viewChild<ElementRef<HTMLElement>>('renderer');
  private readonly app = inject(ApplicationRef);
  private readonly errors = inject(ErrorHandler);
  private readonly viewport = matchMedia('(max-width: 767px)');
  private readonly device = signal<'mobile' | 'desktop'>(this.viewport.matches ? 'mobile' : 'desktop');
  readonly page = signal<ArchiveDetail | null>(null);
  readonly failed = signal(false);
  readonly copied = signal(false);
  private readonly previewAssets = signal<{ asset: ArchiveMedia; blob: Blob }[]>([]);

  constructor() {
    const updateDevice = (event: MediaQueryListEvent) => this.device.set(event.matches ? 'mobile' : 'desktop');
    this.viewport.addEventListener('change', updateDevice);
    inject(DestroyRef).onDestroy(() => this.viewport.removeEventListener('change', updateDevice));
    this.route.paramMap.pipe(switchMap(params => {
      this.page.set(null);
      this.previewAssets.set([]);
      this.failed.set(false);
      this.copied.set(false);
      const locale = params.get('locale') ?? '';
      const slug = params.get('slug') ?? '';
      const request = this.previewMode
        ? this.archive.preview(params.get('id') ?? '', this.route.snapshot.queryParamMap.get('revisionId') ?? undefined,
            this.route.snapshot.queryParamMap.get('variant') ?? undefined)
        : this.archive.readPublic(locale, slug);
      const id = params.get('id') ?? '';
      return request.pipe(
        map(page => page.kind === 'archive' && page.status === 'ended' ? page : null),
        switchMap(page => {
          const assets = this.previewMode ? page?.presentation.privateMedia ?? [] : [];
          if (!assets.length) return of({ page, assets: [] });
          return forkJoin(assets.map(asset => of(asset).pipe(
            switchMap(value => this.archive.previewMedia(id, value)),
            map(blob => ({ asset, blob })),
            catchError(() => of(null)),
          ))).pipe(map(results => ({
            page,
            assets: results.filter((item): item is { asset: ArchiveMedia; blob: Blob } => item !== null),
          })));
        }),
        catchError(() => of({ page: null, assets: [] })),
      );
    }), takeUntilDestroyed()).subscribe(({ page, assets }) => {
      this.previewAssets.set(assets);
      this.page.set(page);
      this.failed.set(!page);
    });

    effect(onCleanup => {
      const item = this.page(), outlet = this.outlet(), assets = this.previewAssets(), device = this.device();
      if (!item || !outlet) return;
      // The renderer writes to its own signals while mounting. Keep those writes outside this effect's tracking context.
      untracked(() => {
        try {
          const parts = new Set(['header', 'hero', 'story']);
          const converted = this.previewMode ? item.convertedPreview : undefined;
          const unified = converted?.unified === true;
          const review = this.previewMode && !unified ? item.localReview : undefined;
          const metrics = review?.metrics ?? item.approvedMetrics;
          if (metrics.values.length) parts.add('stats');
          if (item.canonical) parts.add('share');
          const media = item.presentation.media.filter(a => a.url.startsWith('/api/archive/campaigns/'));
          const storageAssets = assets.map(({ asset, blob }) => ({ ...asset, url: URL.createObjectURL(blob) }));
          const reviewImages = review?.media.filter(a => /^data:image\/(png|jpeg|webp|gif);base64,/.test(a.url)) ?? [];
          const src = (role: string) => {
            const a = media.find(m => m.role === role);
            return storageAssets.find(m => m.role === role)?.url ?? reviewImages.find(m => m.role === role)?.url ?? (a ? environment.apiUrl + a.url : '');
          };
          const savedOrder = unified ? converted?.document.sectionOrder?.[device]?.flatMap(part =>
            part === 'story' && converted?.rewards?.length ? [part,'rewards'] : [part]) : undefined;
          const order = savedOrder && !savedOrder.includes('donationBox')
            ? savedOrder.flatMap(part => part === 'stats' ? [part, 'donationBox'] : [part])
            : savedOrder;
          const hero = src('hero'), logo = src('logo');
          const injector = createEnvironmentInjector([...STUDIO_SERVICES, { provide: ARCHIVE_READ_ONLY, useValue: archiveCapabilities(parts, device, () => { if (item.canonical) void this.share(item.canonical); }, order) }], this.parent);
          let view: ComponentRef<PublicPageComponent> | undefined;
          let attached = false;
          onCleanup(() => {
            if (view) {
              if (attached) this.app.detachView(view.hostView);
              view.destroy();
            }
            injector.destroy();
            storageAssets.forEach(asset => URL.revokeObjectURL(asset.url));
          });
          const blocks: Record<string, unknown>[] = converted ? [] : item.presentation.content.story.blocks
            .flatMap(b => archiveStoryParagraphs(b.value))
            .map((value, i) => ({ id: 'archive-text-' + i, type: 'text', value }));
          if (!converted) {
            const gallery = [
              ...media.filter(a => a.role === 'gallery').map(a => environment.apiUrl + a.url),
              ...reviewImages.filter(a => a.role === 'gallery').map(a => a.url),
              ...storageAssets.filter(a => a.role === 'gallery').map(a => a.url),
            ];
            if (gallery.length) blocks.push({ id: 'archive-gallery', type: 'gallery', images: gallery });
            for (const video of media.filter(a => a.role === 'video')) {
              blocks.push({ id: 'archive-video-' + video.ordinal, type: 'video', value: environment.apiUrl + video.url });
            }
            for (const video of storageAssets.filter(a => a.role === 'video')) {
              blocks.push({ id: 'archive-storage-video-' + video.ordinal, type: 'video', value: video.url });
            }
          }
          const reviewVideo = review?.videoUrl && /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(review.videoUrl) ? review.videoUrl : null;
          if (!blocks.length) parts.delete('story');
          const sponsors = media.filter(a => a.role === 'partner_logo').flatMap(a => {
            const org = item.organizations.find(o => o.organization_id === a.organizationId && ['sponsor','partner'].includes(o.role));
            return org ? [{ logo: environment.apiUrl + a.url, name: org.display_name_snapshot, link: org.approved_link_snapshot }] : [];
          });
          const bound = new Map(Object.entries(converted?.bindings ?? {}).flatMap(([handle,binding]) => {
            const asset = storageAssets.find(a => a.role === binding.role && a.ordinal === binding.ordinal);
            return asset ? [[handle, asset] as const] : [];
          }));
          const reviewSponsors = converted ? [...new Set(bound.values())] : [...reviewImages, ...storageAssets];
          for (const asset of reviewSponsors.filter(a => a.role === 'partner_logo' &&
            (!unified || Object.entries(converted?.bindings ?? {}).some(([handle,b]) => bound.get(handle) === a && b.reviewStatus === 'approved')))) {
            sponsors.push({ logo: asset.url, name: asset.alt || 'לוגו שותף מהמקור · טרם אומת', link: null });
          }
          if (sponsors.length) parts.add('sponsors');
          const campaign = unified && converted ? structuredClone(converted.document) : blankCampaign();
          let donationStyle: Record<string, unknown> | null = null;
          if (unified && converted) {
            const approvedMedia = new Map([...bound].filter(([handle]) => {
              const binding = converted.bindings[handle];
              return binding?.reviewStatus === 'approved' || binding?.reviewedForPrivatePreview === true;
            }));
            const resolve = (ref: unknown): string => {
              if (typeof ref !== 'string' || !ref.startsWith('hamonymmedia:')) return '';
              return approvedMedia.get(ref)?.url ?? converted.referenceMedia?.[ref] ?? '';
            };
            const content = campaign.content as Record<string, Record<string, unknown>>;
            const hero = content['hero'];
            for (const field of ['image','orgLogo','video','videoPoster']) {
              if (Object.hasOwn(hero, field)) hero[field] = resolve(hero[field]);
            }
            if (Array.isArray(hero['slides'])) hero['slides'] = hero['slides'].map(resolve).filter(Boolean);
            const resolveBlocks = (items: Record<string, unknown>[]): Record<string, unknown>[] => items.flatMap(block => {
              if (block['type'] === 'image' || block['type'] === 'video') {
                const value = resolve(block['value']);
                return value ? [{...block,value}] : [];
              }
              if (block['type'] === 'gallery' && Array.isArray(block['images'])) {
                const images = block['images'].map(resolve).filter(Boolean);
                return images.length ? [{...block,images}] : [];
              }
              if (block['type'] === 'container' && Array.isArray(block['children'])) {
                return [{...block,children:resolveBlocks(block['children'])}];
              }
              if (block['type'] === 'sections' && Array.isArray(block['sections'])) {
                return [{ ...block, sections: block['sections'].map(section => ({ ...section, blocks: resolveBlocks(section.blocks) })) }];
              }
              return [block];
            });
            const story = content['story'];
            if (story && Array.isArray(story['blocks'])) {
              const replaced = new Set(converted.rewards?.length ? converted.replacesStoryBlockIds : []);
              story['blocks'] = resolveBlocks(story['blocks'].filter(block=>!replaced.has(block.id)));
            }
            const stats = content['stats'] ??= {};
            const presentation = stats['presentation'] as Partial<Record<'desktop'|'mobile'|'shared',{animated?: boolean}>> | undefined;
            stats['archiveMetrics'] = {...metrics, animate:presentation?.[device]?.animated ?? presentation?.shared?.animated ?? metrics.animate};
            stats['archiveMetricsPending'] = false;
            if (converted.rewards?.length) {
              const rewards = content['rewards'] ??= {};
              rewards['items'] = converted.rewards.map(reward=>({...reward,image:resolve(reward.image)}));
              rewards['desktopPosition'] ??= 'main';
              campaign.visible['rewards'] = true;
            }
            campaign.management = {...campaign.management, modules:{sponsors:{items:sponsors}}};
            const box = converted.donationStyle ?? content['donate'] ?? {};
            const responsive = box['boxResponsive'] as Partial<Record<'desktop'|'mobile', Record<string, unknown>>> | undefined;
            donationStyle = {...box, ...responsive?.[device]};
            parts.clear();
            for (const part of ARCHIVE_PARTS) {
              const visibility = campaign.deviceVisibility?.[part];
              if (visibility === 'none' || (visibility && visibility !== 'both' && visibility !== device)) continue;
              if (part === 'share') continue;
              if (part === 'donationBox' || (campaign.visible[part] === true && (
                part === 'stats' ? metrics.values.length > 0 : part === 'sponsors' ? sponsors.length > 0
                : part === 'rewards' ? !!converted.rewards?.length : true))) parts.add(part);
            }
          } else {
            campaign.template = review?.template ?? item.presentation.template;
            campaign.management = { campaignKind: 'donation', modules: { sponsors: { items: sponsors } } };
            const { content } = campaign;
            content.stats.archiveMetrics = metrics;
            content.stats.archiveMetricsPending = review?.metricsPending === true;
            const organizer = review?.organization || item.organizations.find(org => org.role === 'organizer')?.display_name_snapshot;
            const subtitle = [organizer, ...archiveStoryParagraphs(item.presentation.content.hero.subtitle)]
              .filter((value, index, values) => value && value !== item.title && values.indexOf(value) === index)
              .join(' · ');
            Object.assign(content.share, { mode: 'icons', showWhatsApp: false, showFacebook: false, showTelegram: false, showNative: false, showCopy: true });
            Object.assign(content.hero, {
              title: item.title, subtitle, image: hero, tag: 'הקמפיין הסתיים',
              orgLogo: logo, showText: true, showTextMobile: true, subtitleWrap: 'auto', showOrgLogo: !!logo,
            });
            if (reviewVideo) Object.assign(content.hero, { mediaType: 'video', video: reviewVideo, videoPoster: hero });
            if (!converted) content.story.blocks = blocks;
            if (converted) {
              const document = converted.document;
              campaign.template = document.template;
              Object.assign(campaign.theme, document.theme);
              for (const [part, settings] of Object.entries(document.content)) {
                if ((ARCHIVE_PARTS as readonly string[]).includes(part)) Object.assign(content[part], settings);
              }
              const heroUrl = bound.get(String(content.hero.image))?.url ?? '';
              const logoUrl = bound.get(String(content.hero.orgLogo))?.url ?? '';
              Object.assign(content.hero, { image: heroUrl, orgLogo: logoUrl, showOrgLogo: !!logoUrl,
                mediaType: 'image', video: '', videoPoster: '', slides: [] });
              const ordered = content.story.blocks as Record<string, unknown>[];
              content.story.blocks = ordered.flatMap(block => {
                if (block['type'] === 'text') return [block];
                if (block['type'] !== 'image') return [];
                const asset = bound.get(String(block['value']));
                return asset ? [{ ...block, value: asset.url }] : [];
              });
              Object.assign(campaign.deviceVisibility, document.deviceVisibility);
              if (document.sectionOrder) campaign.sectionOrder = document.sectionOrder;
              parts.clear();
              for (const part of ARCHIVE_PARTS) {
                const visibility = document.deviceVisibility?.[part];
                if (visibility === 'none' || (visibility && visibility !== 'both' && visibility !== device)) continue;
                if (part === 'share') continue;
                if (part === 'stats' ? metrics.values.length > 0
                  : part === 'sponsors' ? sponsors.length > 0
                  : part === 'story' ? content.story.blocks.length > 0
                  : document.visible[part] === true) parts.add(part);
              }
            }
            campaign.visible = Object.fromEntries(Object.keys(campaign.visible).map(key => [key, parts.has(key)]));
          }
          injector.get(CampaignStateService).replace(campaign);
          injector.get(PublicPartsService).start({
            editing: false,
            device: () => device,
            selected: () => '',
            highlight: () => false,
            activeNavSection: () => null,
            deviceAllowed: id => parts.has(id),
            contentPartClass: () => '',
            donationBox: () => donationStyle,
            storyMarkup: () => '',
            simpleState: () => null,
            simpleVisual: () => ({}),
            toast: () => {},
            order: () => [...parts],
            panoramaTab: () => 'story',
            setPanoramaTab: () => {},
            cardDesign: () => ({ shapes: [], meters: [] }),
          });
          view = createComponent(PublicPageComponent, { hostElement: outlet.nativeElement, environmentInjector: injector });
          this.app.attachView(view.hostView);
          attached = true;
          view.changeDetectorRef.detectChanges();
        } catch (error) {
          this.failed.set(true);
          this.errors.handleError(error);
        }
      });
    });
  }

  async share(path: string): Promise<void> {
    if (!path.startsWith('/archive/') || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(new URL(path, location.origin).href);
      this.copied.set(true);
    } catch { this.copied.set(false); }
  }
}

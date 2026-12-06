import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, ElementRef, Input, afterNextRender, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EMPTY, catchError, of, switchMap } from 'rxjs';
import { CampaignApiService, DiscoverCampaign } from '../../../campaigns/services/campaign-api.service';
import { PortalHistoricalCard, PortalHistoricalMetric, PortalSettingsService } from './portal-settings.service';
import { PublicArchiveCard } from './portal-public-archive';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { campaignDisplayText } from '../../../../shared/utils/campaign-display-text';

const amountFormatter = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 });

export function isCurrentPortalCampaign(campaign: DiscoverCampaign): boolean {
  if (!campaign.end_date) return true;
  const deadline = new Date(campaign.end_date);
  if (!Number.isFinite(deadline.getTime())) return false;
  deadline.setHours(23,59,59,999);
  return deadline.getTime() >= Date.now();
}

@Component({
  selector:'app-portal-campaign-card', standalone:true, imports:[DecimalPipe,RouterLink,HmIconComponent],
  templateUrl:'./portal-campaign-card.component.html',
  styleUrl:'./portal-campaign-card.component.css',
})
export class PortalCampaignCardComponent {
  private readonly campaignRecord = signal<DiscoverCampaign|undefined>(undefined);
  @Input() set campaign(value: DiscoverCampaign|undefined) { this.campaignRecord.set(value); }
  get campaign(): DiscoverCampaign|undefined { return this.campaignRecord(); }
  @Input() color = '#5239ba';
  readonly liveDraftAccent = input(false);
  @Input() ambassador = false;
  @Input() variant: 'home'|'discovery' = 'home';
  readonly historical = input<PortalHistoricalCard>();
  readonly publishedArchive = input<PublicArchiveCard>();
  readonly privateDraft = input(false);
  readonly priority = input(false);
  readonly resolvedAccent = signal<string|undefined>(undefined);
  private readonly selectedMetrics = signal<(PortalHistoricalMetric & {key:string})[]>([]);
  private readonly portal = inject(PortalSettingsService);
  private readonly campaignApi = inject(CampaignApiService);
  private readonly liveAmbassadorCount = signal<number|null>(null);
  private readonly privateImage = signal<string|null>(null);
  private readonly approachingViewport = signal(false);

  constructor() {
    const host = inject(ElementRef<HTMLElement>);
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      if ((!this.historical() && !this.campaign) || this.priority() || typeof IntersectionObserver === 'undefined') {
        this.approachingViewport.set(true);
        return;
      }
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        this.approachingViewport.set(true);
        observer.disconnect();
      }, {rootMargin:'240px'});
      observer.observe(host.nativeElement);
      destroy.onDestroy(() => observer.disconnect());
    });
    effect(cleanup => {
      const campaign = this.campaign;
      this.liveAmbassadorCount.set(null);
      if (!campaign?.slug || campaign.show_ambassador_count === false || campaign.ambassador_count != null ||
          !this.approachingViewport()) return;
      const request = this.campaignApi.getBySlugPublic(campaign.slug).subscribe({
        next: draft => {
          const studio = draft.layout.simpleStudio as {visible?:Record<string,boolean>;deviceVisibility?:Record<string,string>}|undefined;
          const device = globalThis.matchMedia?.('(max-width: 767px)').matches ? 'mobile' : 'desktop';
          const visibility = studio?.deviceVisibility?.['ambassadors'];
          if (studio?.visible?.['ambassadors'] === true && (!visibility || visibility==='both' || visibility===device)) {
            this.liveAmbassadorCount.set(draft.ambassadorCount ?? null);
          }
        }, error:()=>{},
      });
      cleanup(()=>request.unsubscribe());
    },{allowSignalWrites:true});
    // Reset the previous projection and its Blob when the selected document changes.
    effect(cleanup => {
      const item = this.historical();
      const draft = this.privateDraft();
      const liveDraftAccent = this.liveDraftAccent();
      this.resolvedAccent.set(undefined);
      this.selectedMetrics.set([]);
      this.privateImage.set(null);
      if (!item?.documentId || (!this.priority() && !this.approachingViewport())) return;
      let url: string | undefined;
      const packaged = draft && item.localCoverHandle && item.localCoverUrl
        ? this.portal.packagedCover(item.id,item.localCoverHandle,item.localCoverUrl).subscribe({
          next: value => { if (value) this.privateImage.set(value); },
          error: () => {},
        }) : null;
      const catalogueCover = () => item.hasCover ? this.portal.privateCover(item.id) : EMPTY;
      const presentation: ReturnType<PortalSettingsService['privateArchivePresentation']> = item.localPresentation && packaged ? of({...item.localPresentation,cover:undefined})
        : this.portal.privateArchivePresentation(item.documentId,draft);
      const request = presentation.pipe(
        catchError(() => of({accent:undefined,accentOrigin:undefined,metrics:undefined,cover:undefined})),
        switchMap(({accent,accentOrigin,metrics,cover}) => {
          this.resolvedAccent.set(!liveDraftAccent || accentOrigin === 'studio' ? accent : undefined);
          this.selectedMetrics.set(metrics?.values ?? []);
          if (packaged && (!packaged.closed || this.privateImage())) return EMPTY;
          return cover ? this.portal.privatePreviewCover(item.documentId,item.id,cover)
            .pipe(catchError(catalogueCover)) : catalogueCover();
        }),
      ).subscribe({
        next: blob => {
          if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(blob.type)) return;
          url = URL.createObjectURL(blob);
          this.privateImage.set(url);
        },
        error: () => {},
      });
      cleanup(() => { packaged?.unsubscribe(); request.unsubscribe(); if (url) URL.revokeObjectURL(url); });
    }, { allowSignalWrites: true });
  }

  get isHistorical() { return !!(this.historical() ?? this.publishedArchive()); }
  get path(): string[] | string | null {
    const published = this.publishedArchive();
    if (published) return published.storyPath;
    const id = this.historical()?.documentId;
    return id ? ['/archive-preview',id,'v2'] : ['/campaigns',this.campaign?.slug ?? '','view'];
  }
  get parameters() {
    const id = this.historical()?.documentId;
    return id ? {
      ...(id.startsWith('local-') ? {} : {launch:1}),portalPalette:this.privateDraft() ? 'draft' : 'saved',
    } : (this.ambassador ? {join:'ambassador'} : {});
  }
  private get archive() { return this.publishedArchive() ?? this.historical(); }
  get title() { return campaignDisplayText(this.archive?.title ?? this.campaign?.title); }
  get organizer() { return campaignDisplayText(this.archive?.organizer ?? this.campaign?.entity_name); }
  get excerpt() { return campaignDisplayText(this.archive?.description ?? this.campaign?.short_description); }
  private metric(key: 'raised'|'target'|'supporters'|'ambassadors') {
    return this.selectedMetrics().find(metric => metric.key === key);
  }
  get raised() { return this.amount(this.historical() ? this.metric('raised')?.value : this.publishedArchive()?.raised?.value ?? this.campaign?.current_amount); }
  get goal() { return this.amount(this.historical() ? this.metric('target')?.value : this.publishedArchive()?.target?.value ?? this.campaign?.target_amount); }
  get supporters() { return this.amount(this.historical() ? this.metric('supporters')?.value : this.publishedArchive()?.supporters ?? this.campaign?.supporters_count); }
  get ambassadors(): number | null {
    const value = this.historical() ? this.amount(this.metric('ambassadors')?.value) :
      this.campaign?.ambassador_count ?? this.liveAmbassadorCount();
    return this.campaign?.show_ambassador_count !== false && typeof value === 'number' &&
      Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  displayAmount(side: 'raised' | 'target'): string | null {
    const value = side === 'raised' ? this.raised : this.goal;
    if (value === null) return null;
    if (side === 'target' && this.progress === null) return null;
    const currency = this.historical() ? this.metric(side)?.currency :
      this.publishedArchive() ? this.publishedArchive()?.[side]?.currency : 'ILS';
    const number = amountFormatter.format(value);
    return currency ? `${number}\u00a0${currency === 'ILS' ? '\u20aa' : currency}` : number;
  }

  amount(value: unknown): number | null {
    if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
  }

  get progress(): number | null {
    if (this.historical()) {
      const raised = this.metric('raised'), target = this.metric('target');
      if (!raised || !target || raised.unit === 'unresolved' || raised.unit !== target.unit || raised.currency !== target.currency) return null;
    } else if (this.publishedArchive()?.comparable === false) return null;
    const {raised,goal} = this;
    return raised !== null && goal !== null && goal > 0 ? 100 * raised / goal : null;
  }

  get cover(): string | null {
    if (this.publishedArchive()) {
      const cover = this.publishedArchive()?.cover;
      return cover ? '/portal/archive-covers/' + cover.file : null;
    }
    if (this.historical()) return this.privateImage();
    if (!this.campaign) return null;
    if (this.campaign.cover_image_url) return this.campaign.cover_image_url;
    const video = this.campaign.video_url?.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{11})(?:[?&#/]|$)/);
    return video ? 'https://img.youtube.com/vi/' + video[1] + '/hqdefault.jpg' : null;
  }
}

import { PortalViewPickerComponent } from '../../../onboarding/pages/portal-home/portal-view-picker.component';
import { ChevronDown, LucideAngularModule } from 'lucide-angular';
import { LIVE_PREVIEW_QUERY, receivePortalPreview } from '../../../onboarding/pages/portal-home/portal-live-preview';
import { CAMPAIGN_CATEGORY_CATALOG } from '../../../../shared/config/campaign-categories';
import { CategorySelectorComponent } from '../../../../shared/ui/category-picker/category-selector.component';
import { CategoryLabelComponent } from '../../../../shared/ui/category-picker/category-label.component';
import { Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY, Observable, catchError, finalize, of, switchMap, tap } from 'rxjs';
import { AppLoaderService } from '../../../../core/services/app-loader.service';
import { CampaignApiService, DiscoverCampaign } from '../../services/campaign-api.service';
import { CATEGORY_CATALOG, categoryLabelOverride, campaignCategoryId } from '../../../../shared/config/shared-category-catalog';
import { defaultPortalSettings, portalAccent, portalDisplayCategoryTiles, PortalHistoricalCard, PortalSettingsService } from '../../../onboarding/pages/portal-home/portal-settings.service';
import { PortalCampaignCardComponent, isCurrentPortalCampaign } from '../../../onboarding/pages/portal-home/portal-campaign-card.component';
import { PortalHeroComponent } from '../../../onboarding/pages/portal-home/portal-hero.component';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { PUBLIC_ARCHIVE_CARDS, publicArchiveAccent } from '../../../onboarding/pages/portal-home/portal-public-archive';

type Sort = 'newest' | 'popular' | 'ending_soon';

@Component({
  selector:'app-campaign-discover', standalone:true, imports:[PortalViewPickerComponent, CategorySelectorComponent, CategoryLabelComponent, FormsModule,LucideAngularModule,HmIconComponent,PortalHeroComponent,PortalCampaignCardComponent],
  templateUrl:'./campaign-discover.component.html', styleUrl:'./campaign-discover.component.css',
})
export class CampaignDiscoverComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(CampaignApiService);
  private readonly destroy = inject(DestroyRef);
  private readonly loader = inject(AppLoaderService);
  private readonly portal = inject(PortalSettingsService);
  readonly isPrivate = this.route.snapshot.data['privatePortal'] === true;
  readonly isDraft = this.isPrivate && this.route.snapshot.queryParamMap.get('draft') === '1';
  readonly liveId = this.isDraft ? this.route.snapshot.queryParamMap.get(LIVE_PREVIEW_QUERY) : null;
  private readonly liveSession = this.liveId ? receivePortalPreview(this.liveId,this.destroy) : undefined;
  private readonly savedPreview = toSignal(this.isPrivate && !this.liveId ? this.portal.privatePreview(this.isDraft).pipe(
    catchError(() => of(null)),
  ) : of(null));
  readonly privatePreview = computed(() => this.liveSession ? this.liveSession.snapshot() : this.savedPreview());
  private readonly settings = toSignal(this.portal.publicSettings().pipe(
    catchError(() => of(defaultPortalSettings())),
  ), {initialValue:defaultPortalSettings()});
  readonly catalogDefault = computed(() => (this.privatePreview()?.settings ?? this.settings()).viewDefaults?.catalog);
  readonly categories = CATEGORY_CATALOG;
  readonly featuredCategories = computed(() =>
    portalDisplayCategoryTiles(this.privatePreview()?.settings ?? this.settings()).slice(0,6));
  readonly labelOverride = categoryLabelOverride;
  readonly ChevronDown = ChevronDown;
  readonly statuses = [['all','הכול'],['active','פעילים'],['ended','הסתיימו']] as const;
  readonly sorts = [['newest','החדשים ביותר'],['popular','הפופולריים ביותר'],['ending_soon','מסתיימים בקרוב']] as const;
  campaigns: DiscoverCampaign[] = [];
  search = '';
  readonly pickerCategories = CAMPAIGN_CATEGORY_CATALOG;
  category = '';
  organizer = '';
  status = 'all';
  sort: Sort = 'newest';
  page = 1;
  total = 0;
  limit = 12;
  loading = false;
  error = false;
  ambassador = false;
  get pages() { return Math.max(1,Math.ceil(this.total/this.limit)); }
  get historicalRows(): PortalHistoricalCard[] {
    return this.page === 1 ? this.matchingHistoricalRows : [];
  }
  get hasFilters(): boolean {
    return !!this.search.trim() || !!this.category || !!this.organizer || this.status !== 'all' || this.sort !== 'newest';
  }
  get resultCount(): number {
    return this.isPrivate ? this.total + this.matchingHistoricalRows.length
      : this.campaigns.length + this.historicalRows.length + this.publishedRows.length;
  }
  get publishedRows() {
    if (this.isPrivate || this.ambassador || this.status === 'active' || this.page > 1) return [];
    const visible = this.settings().publicArchiveIds ?? [];
    const rows = visible.flatMap(id=>PUBLIC_ARCHIVE_CARDS.find(card=>card.id===id) ?? []);
    const query = this.search.trim().toLocaleLowerCase('he');
    return rows.filter(row => (!this.category || row.category === this.category) &&
      (!this.organizer || row.organizer?.trim().toLocaleLowerCase('he') === this.organizer) &&
      (!query || [row.title,row.organizer].some(value=>value?.toLocaleLowerCase('he').includes(query))));
  }
  archiveAccent(row: (typeof PUBLIC_ARCHIVE_CARDS)[number]): string {
    return publicArchiveAccent(row,this.settings());
  }
  private get matchingHistoricalRows(): PortalHistoricalCard[] {
    if (!this.isPrivate || this.status === 'active') return [];
    const query = this.search.trim().toLocaleLowerCase('he');
    const rows = (this.privatePreview()?.rows ?? []).filter(row =>
      (!this.category || campaignCategoryId(row.category) === this.category) &&
      (!this.organizer || row.organizer?.trim().toLocaleLowerCase('he') === this.organizer) &&
      (!query || [row.title,row.organizer].some(value => value?.toLocaleLowerCase('he').includes(query))));
    return this.sort === 'popular' ? [...rows].sort((a,b)=>Number(b.supporters ?? 0)-Number(a.supporters ?? 0)) : rows;
  }

  constructor() {
    this.route.queryParamMap.pipe(
      tap(params => {
        this.search = params.get('search') ?? '';
        this.organizer = params.get('organizer')?.trim().toLocaleLowerCase('he') ?? '';
        this.category = campaignCategoryId(params.get('category')) ?? '';
        const status = params.get('status');
        this.status = status === 'ended' || status === 'active' ? status : 'all';
        const sort = params.get('sort');
        this.sort = sort === 'popular' || sort === 'ending_soon' ? sort : 'newest';
        this.page = Math.max(1,parseInt(params.get('page') ?? '',10) || 1);
        this.ambassador = params.get('mode') === 'ambassador';
      }),
      switchMap(() => this.request()),
      takeUntilDestroyed(this.destroy),
    ).subscribe();
  }

  private request() {
    this.error = false;
    this.loading = true;
    // Historical cards require a publicly approved archive projection.
    const cards: Observable<{campaigns:DiscoverCampaign[];total:number}> = this.status === 'ended'
      ? of({campaigns:[],total:0}) : this.api.discover({
      search:this.search.trim() || undefined, category:this.category || undefined,
      sortBy:this.sort, page:this.page-1, limit:this.limit,
    });
    return cards.pipe(
      tap(result => {
        this.campaigns = result.campaigns.filter(isCurrentPortalCampaign);
        this.total = result.total;
        this.loading = false;
      }),
      catchError(() => { this.error = true; this.loading = false; return EMPTY; }),
      finalize(() => this.loader.hide()),
    );
  }

  retry() { this.request().pipe(takeUntilDestroyed(this.destroy)).subscribe(); }
  color(campaign: DiscoverCampaign) {
    return portalAccent(this.settings(),campaignCategoryId(campaign.category),campaign.id);
  }
  historicalColor(campaign: PortalHistoricalCard) {
    return portalAccent(this.privatePreview()?.settings ?? this.settings(),campaignCategoryId(campaign.category),campaign.id,null,true);
  }
  update(changes: Record<string,string | number | null> = {}) {
    void this.router.navigate([], {relativeTo:this.route, queryParams:{
      search:this.search.trim() || null,category:this.category || null,organizer:this.organizer || null,
      status:this.status === 'all' ? null : this.status,sort:this.sort === 'newest' ? null : this.sort,
      mode:this.ambassador ? 'ambassador' : null,draft:this.isDraft ? 1 : null,live:this.liveId,page:null,...changes,
    }});
  }
  clear() {
    this.search = '';
    this.update({search:null,category:null,organizer:null,status:null,sort:null});
  }
}

import { DataLoad } from '../../../../shared/ui/data-load';
import { DataLoadStatusComponent } from '../../../../shared/ui/data-load-status.component';
import { PortalViewPickerComponent, PortalViewPreferences } from './portal-view-picker.component';
import { PortalContentRenderComponent } from './portal-content-render.component';
import { PortalNewsStripComponent } from './portal-news-strip.component';
import type { ContentCardCopy } from './portal-content-card.cjs';
import { ContentCard, ContentDocument, orderPortalContent, PortalContentService } from './portal-content.service';
import { PortalContentHomeComponent } from './portal-content-home.component';
import { LIVE_PREVIEW_QUERY, receivePortalPreview } from './portal-live-preview';
import { CategoryLabelComponent } from '../../../../shared/ui/category-picker/category-label.component';
import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import type { DiscoverCampaign } from '../../../campaigns/services/campaign-api.service';
import { campaignCategoryId } from '../../../../shared/config/shared-category-catalog';
import { DEFAULT_NEWS_STRIP, usesCustomPortalLayout, defaultPortalSettings, HomeSection, PortalHistoricalCard, PortalSettings, portalAccent, portalCategoryIconOverride, portalCategoryTiles, PortalSettingsService } from './portal-settings.service';
import { isCurrentPortalCampaign, PortalCampaignCardComponent } from './portal-campaign-card.component';
import { PortalHeroComponent } from './portal-hero.component';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { PortalActivityService } from './portal-activity.service';
import {
  PUBLIC_ARCHIVE_CARDS, PUBLIC_ARCHIVE_VISIBLE, publicArchiveAccent,
} from './portal-public-archive';

@Component({
  selector: 'app-portal-home',
  standalone: true,
  imports: [DataLoadStatusComponent, PortalViewPickerComponent, PortalNewsStripComponent, PortalContentRenderComponent, PortalContentHomeComponent, CategoryLabelComponent, PortalCampaignCardComponent, PortalHeroComponent, RouterLink, HmIconComponent, NgTemplateOutlet],
  templateUrl: './portal-home.component.html',
  styleUrl: './portal-home.component.css',
})
export class PortalHomeComponent {
  private readonly router = inject(Router);
  private readonly views = inject(PortalViewPreferences);
  private readonly portal = inject(PortalSettingsService);
  private readonly route = inject(ActivatedRoute);
  private readonly privateRoute = this.route.snapshot.data['privatePortal'] === true;
  readonly isPrivate = this.privateRoute;
  readonly isDraft = this.isPrivate && this.route.snapshot.queryParamMap.get('draft') === '1';
  readonly liveId = this.isDraft ? this.route.snapshot.queryParamMap.get(LIVE_PREVIEW_QUERY) : null;
  readonly live = !!this.liveId;
  private readonly liveSession = this.live ? receivePortalPreview(this.liveId,inject(DestroyRef)) : undefined;
  readonly editedContent = computed(() => this.liveSession?.snapshot()?.editingContent);
  private readonly content = inject(PortalContentService);
  readonly draftContent = computed(() => this.live
    ? this.liveSession?.snapshot()?.content
    : this.content.rows().filter(row => !row.archived).map(row => ({...row.draft,contentId:row.id,publishedAt:row.public?.publishedAt,createdAt:row.createdAt,updatedAt:row.updatedAt})));
  readonly liveClosed = computed(() => this.liveSession?.closed() ?? false);
  readonly liveUnavailable = computed(() => this.liveSession?.unavailable() ?? false);
  get discoveryPath() { return this.isPrivate ? '/platform/portal/preview/campaigns' : '/campaigns/discover'; }
  private readonly activity = inject(PortalActivityService);
  private readonly activeLoad = new DataLoad<DiscoverCampaign[]>();
  private readonly settingsLoad = new DataLoad<PortalSettings>();
  private readonly previewLoad = new DataLoad<{settings: PortalSettings; rows: PortalHistoricalCard[]}>();
  readonly privatePreview = computed(() => this.live ? this.liveSession?.snapshot() : this.previewLoad.state().value);
  private readonly publicSettings = computed(() => this.settingsLoad.state().value);
  readonly settings = computed(() => this.privatePreview()?.settings ?? this.publicSettings() ?? defaultPortalSettings());
  readonly magazineDraft = computed(() => this.isDraft && this.settings().viewDefaults?.active === 'magazine');
  readonly activeView = computed(() => this.magazineDraft() ? 'magazine' : this.views.currentActive(this.settings().viewDefaults?.active));
  readonly archiveView = computed(() => this.views.current('archive', this.settings().viewDefaults?.archive));
  readonly historicalHomeRows = computed(() => (this.privatePreview()?.rows ?? []).slice(0,this.settings().historicalHomeCount ?? 9));
  private readonly draftPhoto = signal<string|undefined>(undefined);
  readonly heroImage = computed(() => {
    const image = this.settings().hero?.image;
    if (image === 'none') return null;
    if (this.isDraft) return this.draftPhoto();
    return image ? this.portal.publicHero(image) : undefined;
  });
  readonly sections = computed(() => {
    const settings = this.settings();
    const sections = usesCustomPortalLayout(settings) || this.isDraft ? settings.sections :
      ['categories','active','historical','news','funding','support','organizations','cta']
      .flatMap(id => settings.sections.find(section => section.id === id) ?? []);
    if (!this.isPrivate) return sections.map(section => !usesCustomPortalLayout(settings) && section.id === 'historical'
      ? {...section,visible:PUBLIC_ARCHIVE_VISIBLE} : section);
    if (this.isDraft) return sections;
    return sections.filter(section => section.id !== 'historical').flatMap(section => section.id === 'active'
      ? [section,{id:'historical' as const,visible:true}] : [section]);
  });
  readonly newsTarget = signal<{key:string}|undefined>(undefined);
  readonly newsSection = computed(() => this.isPrivate || this.publicSettings()
    ? this.sections().find(section=>section.id==='news' && section.visible) : undefined);
  private readonly publishedNews = toSignal(toObservable(this.newsSection).pipe(
    map(section => !!section && !this.isPrivate),distinctUntilChanged(),
    switchMap(enabled => enabled ? this.content.publicList().pipe(catchError(() => of([]))) : of([])),
  ),{initialValue:[]});
  readonly newsRows = computed(() => {
    const section = this.newsSection();
    return section ? orderPortalContent<ContentDocument | (ContentCard & ContentCardCopy)>(this.isPrivate ? this.draftContent() ?? [] : this.publishedNews(),section) : [];
  });
  readonly newsStrip = computed(() => this.settings().newsStrip ?? DEFAULT_NEWS_STRIP);
  readonly stripRows = computed(() => this.newsStrip().enabled ? this.newsRows().filter(row=>row.showInStrip) : []);
  readonly categories = computed(() => portalCategoryTiles(this.settings()).slice(0,this.sectionLimit('categories')));
  readonly publicArchiveRows = computed(() => {
    if (this.isPrivate) return [];
    const visible = this.settings().publicArchiveIds ?? [];
    const cards = new Map(PUBLIC_ARCHIVE_CARDS.map(card=>[card.id,card]));
    return visible.flatMap(id=>cards.get(id) ?? []).slice(0,this.settings().historicalHomeCount ?? 9);
  });
  readonly activeRows = computed(() => {
    const rows = this.activeLoad.state().value ?? [];
    const settings = this.settings();
    if (!settings.active.length) return rows.slice(0,this.sectionLimit('active',3));
    const index = new Map(rows.map(row=>[row.id,row]));
    return settings.active.filter(row=>row.selected).flatMap(row=>index.get(row.id) ?? []).slice(0,this.sectionLimit('active'));
  });
  readonly organizations = computed(() => {
    const cards = new Map((this.activeLoad.state().value ?? []).filter(row=>row.entity_name)
      .map(row=>[row.entity_name,{name:row.entity_name,logo:row.entity_logo}]));
    const configured = this.settings().organizations;
    const rows = configured ? configured.map(row => cards.get(row.name) ?? {name:row.name,logo:null}) : Array.from(cards.values());
    return rows.slice(0,this.sectionLimit('organizations'));
  });
  private sectionLimit(section: HomeSection, fallback = 192): number {
    return this.settings().sections.find(row => row.id === section)?.limit ?? fallback;
  }
  accent = portalAccent;
  readonly categoryIconOverride = portalCategoryIconOverride;
  categoryId = campaignCategoryId;
  readonly activePhase = computed(() => {
    const phase = this.activeLoad.state().phase;
    return phase === 'success' && !this.activeRows().length ? 'empty' : phase;
  });
  readonly archivePhase = computed(() => {
    const phase = this.isPrivate ? this.previewLoad.state().phase : this.settingsLoad.state().phase;
    return phase === 'success' && !(this.isPrivate ? this.historicalHomeRows() : this.publicArchiveRows()).length ? 'empty' : phase;
  });

  loadActive(): void {
    this.activeLoad.load('public', () => this.activity.discover().pipe(
      map(result => result.campaigns.filter(isCurrentPortalCampaign)),
    ), rows => !rows.length);
  }

  loadArchive(refresh = true): void {
    if (this.isPrivate) {
      if (!this.live) this.previewLoad.load('preview', () => this.portal.privatePreview(this.isDraft));
    } else {
      this.settingsLoad.load('public', () => this.portal.publicSettings(refresh));
    }
  }
  query = '';
  category = '';

  constructor() {
    this.loadActive();
    this.loadArchive(false);
    if (this.isDraft && !this.live) void this.content.load().catch(() => {});
    effect(cleanup => {
      if (!this.isDraft) return;
      const id = this.privatePreview()?.settings.hero?.image;
      this.draftPhoto.set(undefined);
      if (!id || id === 'none' || id === 'default') return;
      let url: string|undefined;
      const request = this.portal.draftHero(id).subscribe({
        next: image => { url = URL.createObjectURL(image); this.draftPhoto.set(url); },
        error: () => {},
      });
      cleanup(() => { request.unsubscribe(); if (url) URL.revokeObjectURL(url); });
    }, { allowSignalWrites: true });
  }

  sectionText(section: HomeSection, field: 'title'|'description', fallback = ''): string {
    return this.settings().sections.find(row => row.id===section)?.[field] ?? fallback;
  }

  readonly publicArchiveColor = publicArchiveAccent;

  searchCategory(category: string): void { this.category=category; this.search(); }

  search(): void {
    const search = this.query.trim();
    void this.router.navigate([this.discoveryPath], {
      queryParams:{search:search || null,category:this.category || null,draft:this.isDraft ? 1 : null,live:this.liveId},
    });
  }
}

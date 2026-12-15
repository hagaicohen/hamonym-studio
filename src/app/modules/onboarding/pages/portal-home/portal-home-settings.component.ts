import { AdminMobileFiltersComponent } from '../../../../shared/components/admin-mobile/admin-mobile-filters.component';
import { DropdownComponent, DropdownOptionComponent } from '../../../../shared/ui/dropdown/dropdown.component';
import type { ActivePortalView } from './portal-view-picker.component';
import { formatPortalAmount } from './portal-amount';
import { HmIconComponent, HmIconName } from '../../../../shared/ui/design-system/icon.component';
import { isCurrentPortalCampaign } from './portal-campaign-card.component';
import { CategorySelectorComponent } from '../../../../shared/ui/category-picker/category-selector.component';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { LIVE_PREVIEW_QUERY, PortalPreviewMessage, PortalPreviewSnapshot, portalPreviewChannel } from './portal-live-preview';
import { CategoryLabelComponent } from '../../../../shared/ui/category-picker/category-label.component';
import { HistoricalCatalogCache } from '../../../platform/pages/platform-campaigns-page/historical-catalog-cache.service';
import { Component, ElementRef, Input, effect, inject, signal, viewChild, viewChildren } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DestroyRef } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { distinctUntilChanged, firstValueFrom, map, timeout } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../../../core/services/auth.service';
import { CAMPAIGN_CATEGORY_CATALOG } from '../../../../shared/config/campaign-categories';
import { PlatformService } from '../../../platform/services/platform.service';
import { CATEGORY_CATALOG, campaignCategoryId } from '../../../../shared/config/shared-category-catalog';
import { CampaignApiService, DiscoverCampaign } from '../../../campaigns/services/campaign-api.service';
import { PUBLIC_ARCHIVE_CARDS } from './portal-public-archive';
import { campaignDisplayText } from '../../../../shared/utils/campaign-display-text';
import { historicalSourceOrganizer } from '../../../platform/pages/platform-campaigns-page/historical-campaign-source';
import { PortalContentIconSettingsComponent } from './portal-content-icon-settings.component';
import { PortalContentAdminComponent } from './portal-content-admin.component';
import { CONTENT_TYPES, ContentRow, ContentType, PortalContentService } from './portal-content.service';
import { DEFAULT_NEWS_STRIP, newsStripMode, PortalNewsStripMode, PortalNewsStripSettings, HOME_SECTIONS, PORTAL_ICONS, PORTAL_PALETTE, PortalCampaignSetting, PortalHistoricalCard, PortalHistory, PortalSettings, PortalSettingsService, PortalVersion, defaultPortalCategoryIcon, portalCategoryIconOverride, portalCategoryTiles } from './portal-settings.service';


@Component({
  host: { 'class': 'admin-mobile-optin' },
  selector:'app-portal-home-settings', standalone:true,
  imports:[AdminMobileFiltersComponent, DropdownComponent, DropdownOptionComponent, PortalContentIconSettingsComponent, PortalContentAdminComponent, DecimalPipe, HmIconComponent, CategorySelectorComponent, CategoryLabelComponent, FormsModule, NgTemplateOutlet, RouterLink],
  templateUrl:'./portal-home-settings.component.html',
  styleUrls: ['./portal-home-settings.component.css','./portal-content-select.css', '../../../platform/styles/admin-mobile.css', '../../../platform/styles/admin-mobile-foundation.css'],
})
export class PortalHomeSettingsComponent {
  private cataloguePage = false;
  @Input() set catalogue(value: boolean) {
    if (value !== this.cataloguePage) this.closeWorkspaceDialog();
    this.cataloguePage = value;
  }
  get catalogue(): boolean { return this.cataloguePage; }
  private readonly cache = inject(HistoricalCatalogCache);
  private readonly api = inject(PortalSettingsService);
  private readonly campaigns = inject(CampaignApiService);
  private readonly platform = inject(PlatformService);
  organizationQuery = '';
  organizationResults: {id:string;display_name:string}[] = [];
  organizationError = false;
  async searchOrganizations(): Promise<void> {
    this.organizationError = false;
    try {
      const result = await firstValueFrom(this.platform.getOrganizations({search:this.organizationQuery.trim(),status:'active',limit:25}).pipe(timeout(15000)));
      this.organizationResults = result.organizations ?? [];
    } catch { this.organizationError = true; }
  }

  findOrganization(id:string) { return (row: {id:string}) => row.id===id; }

  get orderedOrganizations() {
    const acquired = this.draft?.organizations ?? [];
    const search = this.organizationQuery.trim();
    const selected = acquired.filter(row=>!search || row.name.includes(search))
      .map(row=>({id:row.id,display_name:row.name}));
    return [...selected,...this.organizationResults.filter(row=>!selected.some(item=>item.id===row.id))];
  }

  organizationChanging = false;
  get automaticOrganizationNames(): string[] {
    return [...new Set(Array.from(this.activeCards.values(),row=>row.entity_name).filter(Boolean))];
  }

  async toggleOrganization(row: {id:string;display_name:string}): Promise<void> {
    const draft = this.draft;
    if (!draft || this.organizationChanging) return;
    const selected = this.organizationSelected(row);
    this.organizationChanging = true;
    this.organizationError = false;
    try {
      if (!draft.organizations) {
        const resolved = await Promise.all(this.automaticOrganizationNames.map(async name => {
          const known = this.organizationResults.find(item=>item.display_name===name);
          if (known) return {id:known.id,name};
          const result = await firstValueFrom(this.platform.getOrganizations({search:name,status:'active',limit:25}).pipe(timeout(15000)));
          const match = (result.organizations as typeof this.organizationResults).find(item=>item.display_name===name);
          if (!match) throw new Error('Existing portal organization was not found');
          return {id:match.id,name};
        }));
        if (this.draft !== draft) return;
        draft.organizations = resolved;
      }
      if (selected) draft.organizations = draft.organizations.filter(item=>item.id!==row.id);
      else if (!draft.organizations.some(item=>item.id===row.id)) draft.organizations.push({id:row.id,name:row.display_name});
      this.queuePreview();
    } catch {
      this.organizationError = true;
    } finally {
      this.organizationChanging = false;
    }
  }

  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  setViewDefault(settings: PortalSettings, region: 'active' | 'archive' | 'catalog', view: ActivePortalView): void {
    if (view === 'magazine') {
      if (region !== 'active' || !this.release?.activeMagazineSupported) return;
      settings.viewDefaults = {...settings.viewDefaults, active:view};
    } else {
      settings.viewDefaults = {...settings.viewDefaults, [region]:view};
    }
    this.queuePreview();
  }

  readonly labels = HOME_SECTIONS;
  readonly content = inject(PortalContentService);
  readonly newsSectionMatch = (section:PortalSettings['sections'][number]) => section.id === 'news' && section.visible;
  get newsStripSettings() { return this.draft?.newsStrip ?? DEFAULT_NEWS_STRIP; }
  get stripMotion() { return newsStripMode(this.newsStripSettings); }
  setStripMotion(mode:PortalNewsStripMode) { this.updateNewsStrip({mode,automatic:mode!=='static'}); }
  updateNewsStrip(change: Partial<PortalNewsStripSettings>) {
    if (!this.draft) return;
    this.draft.newsStrip = {...this.newsStripSettings,...change};
    this.queuePreview();
  }

  readonly contentTypes = Object.entries(CONTENT_TYPES) as [ContentType,string][];

  updateContentType(row: PortalSettings['sections'][number], type: ContentType, checked: boolean) {
    const types = row.contentTypes ?? this.contentTypes.map(entry=>entry[0]);
    row.contentTypes = checked ? [...new Set([...types,type])] : types.filter(item=>item !== type);
    this.queuePreview();
  }
  openContentPreview() {
    this.openFullPreview(true);
    this.queuePreview();
  }
  readonly categoryIconOverride = portalCategoryIconOverride;
  readonly defaultCategoryIcon = defaultPortalCategoryIcon;
  readonly icons = PORTAL_ICONS;
  readonly palette = PORTAL_PALETTE;
  readonly tiles = [
    {tab:'overview',label:'סקירה',icon:'list'},
    {tab:'home',label:'דף הבית',icon:'house'},
    {tab:'campaigns',label:'קמפיינים',icon:'flag'},
    {tab:'organizations',label:'עמותות וארגונים',icon:'building'},
    {tab:'content',label:'תוכן ופרסומים',icon:'file'},
    {tab:'categories',label:'עיצוב והגדרות',icon:'settings'},
  ] as const;
  tab: 'overview'|'home'|'campaigns'|'categories'|'organizations'|'content'|'versions' = 'overview';
  draft?: PortalSettings;
  names = new Map<string,string>();
  private readonly campaignCategories = new Map<string,string>();
  status = '';
  loadWarning = '';
  loading = false;
  archiveCount: number | null = null;
  activeCount: number | null = null;
  publishedArchiveCount: number | null = null;
  saving = false;
  uploading = false;
  release?: PortalHistory;
  publishing = false;
  private savedDraftSignature = '';
  restoring?: PortalVersion;
  readonly bulk = new Set<string>();
  bulkColor = '#5239ba';
  query = '';
  campaignType: 'active'|'historical'|'all' = 'all';
  campaignFilter = 'selected';
  campaignOrder = 'order';
  organizationFilter = '';
  categoryQuery = '';
  editingHero = false;
  orgPreview = false;
  campaignFailed = false;
  editingCategory?: PortalSettings['categories'][number];
  dialogMode: 'preview'|'versions'|null = null;
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('workspaceDialog');
  private readonly workspace = viewChild<ElementRef<HTMLElement>>('workspace');
  private readonly wideWorkspace = signal(false);
  private readonly editorViewport = viewChild<ElementRef<HTMLElement>>('editorViewport');
  readonly sourceUrls = new Map<string,string>();
  readonly liveIconLabels: Record<string,string> = {
    heart:'לב', building:'בניין', users:'אנשים', gift:'מתנה', sprout:'נבט', palette:'צבעים',
    flag:'דגל', globe:'גלובוס', shield:'מגן', file:'מסמך', target:'מטרה', handshake:'לחיצת יד', image:'תמונה',
  };
  readonly sectionIcons: Record<string,HmIconName> = {
    hero:'image',categories:'list',active:'flag',historical:'clock',funding:'target',
    news:'file',support:'info',organizations:'building',cta:'sparkles',
  };

  showActiveCampaigns(): void {
    if (this.campaignType !== 'active') this.campaignFilter = 'all';
    this.campaignType = 'active';
    this.bulk.clear();
  }

  resetCampaignFilters(): void {
    this.query = this.categoryFilter = this.organizationFilter = '';
    this.campaignFilter = 'selected';
    this.campaignOrder = 'order';
    this.campaignType = 'all';
    this.bulk.clear();
  }

  openFullPreview(content = false): void {
    this.ensurePreviewChannel();
    this.contentPreview = content;
    if (this.previewFrameUrl) this.dialogMode = 'preview';
    this.queuePreview();
  }

  openVersions(): void { this.dialogMode = 'versions'; }

  closeWorkspaceDialog(): void {
    if (this.publishing) return;
    this.dialog()?.nativeElement.close();
    this.dialogMode = null;
    this.contentPreview = false;
    this.queuePreview();
  }

  formatAmount(value: string | number | null | undefined, currency?: string | null): string {
    return formatPortalAmount(value,currency);
  }

  campaignName(kind: 'active'|'historical', id: string): string {
    return (kind === 'historical' ? this.names.get(id) : this.activeCards.get(id)?.title) || 'שם קמפיין חסר במקור';
  }

  metadataLocationFor(id: string): string {
    return this.metadataRows.get(id)?.location || 'כל הארץ';
  }

  organizationSelected(row: {id:string;display_name:string}): boolean {
    return this.draft?.organizations
      ? this.draft.organizations.some(item=>item.id===row.id)
      : this.automaticOrganizationNames.includes(row.display_name);
  }

  get coverCount(): number {
    return this.draft?.historical.filter(row=>row.selected && this.historicalCards.get(row.id)?.hasCover).length ?? 0;
  }

  get historicalHomeCount(): number {
    return this.draft?.sections.find(row=>row.id==='historical')?.visible
      ? Math.min(this.historicalCount,this.draft.historicalHomeCount ?? 9) : 0;
  }
  get mediaGapCount(): number {
    return this.draft?.historical.filter(row=>row.selected && (!this.historicalCards.get(row.id)?.hasCover ||
      !!this.archiveInfo.get(row.id)?.blockers)).length ?? 0;
  }
  get campaignOrganizations(): string[] {
    return [...new Set([...Array.from(this.activeCards.values(),row=>row.entity_name),
      ...Array.from(this.archiveInfo.values(),row=>row.organizer)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'he'));
  }

  get displayCategories() {
    const query = this.categoryQuery.trim();
    return (this.draft?.categories ?? []).filter(row=>row.label.includes(query));
  }

  categoryFilter = '';
  readonly taxonomy = CAMPAIGN_CATEGORY_CATALOG;
  readonly activeCards = new Map<string,DiscoverCampaign>();
  readonly historicalCards = new Map<string,PortalHistoricalCard>();
  readonly previewDevices = [
    {label:'דסקטופ',width:1280}, {label:'טאבלט',width:820}, {label:'מובייל',width:390},
  ];
  previewWidth = this.previewDevices[0].width;
  private readonly previewViewport = viewChild<ElementRef<HTMLElement>>('previewViewport');
  private readonly previewAvailable = signal(0);
  private readonly previewHeight = signal(0);
  get hasInlinePreviewSpace(): boolean {
    return this.tab === 'home' && !this.catalogue && this.wideWorkspace();
  }
  get isInlinePreview(): boolean {
    return this.hasInlinePreviewSpace && this.dialogMode !== 'preview';
  }
  get previewRenderWidth(): number {
    if (!this.isInlinePreview || this.previewWidth !== this.previewDevices[0].width) return this.previewWidth;
    return Math.min(this.previewWidth, Math.max(1024, this.previewAvailable()));
  }
  get inlinePreviewHeight(): number | null {
    if (!this.isInlinePreview) return null;
    return this.previewHeight() / this.previewScale;
  }
  get previewScale(): number {
    const width = this.previewRenderWidth;
    return Math.min(1,(this.previewAvailable() || width) / width);
  }
  contentPreview = false;
  reloadContentView(): void { globalThis.location.reload(); }
  previewUrl?: string;
  previewFrameUrl?: SafeResourceUrl;
  private previewChannel?: BroadcastChannel;
  private lastPreview = '';
  private readonly router = inject(Router);

  openMobilePortalArea(tab: string): void {
    if (this.tiles.some(item => item.tab === tab)) {
      void this.router.navigate(['/platform/portal'], { queryParams: { tab } });
    }
  }
  private readonly sanitizer = inject(DomSanitizer);
  private previewQueued = false;
  editingRow?: { kind: 'active'|'historical'; row:PortalCampaignSetting };
  editingSection?: PortalSettings['sections'][number];
  metadataCategory = '';
  metadataLocation = '';
  metadataManager = '';
  metadataTitle = '';
  metadataImage = '';
  metadataImageOptions: {id:string;label:string}[] = [];
  metadataImageLoading = false;
  metadataImageError = false;
  private readonly metadataRows = new Map<string,{revision:number; category:string; location:string; manager:string}>();
  readonly allChecked = (item: {key:string}) => this.bulk.has(item.key);

  markVisible(checked: boolean): void {
    for (const item of this.unifiedRows) this.setBulk(item.key,checked);
  }

  editRow(item: NonNullable<PortalHomeSettingsComponent['editingRow']>): void {
    this.editingRow = item;
    const metadata = this.metadataRows.get(item.row.id);
    this.metadataCategory = metadata?.category ?? '';
    this.metadataLocation = metadata?.location ?? '';
    this.metadataManager = metadata?.manager ?? '';
    this.metadataTitle = this.names.get(item.row.id) ?? '';
    this.metadataOrganization = '';
    this.metadataImage = '';
    this.metadataImageOptions = [];
    this.metadataImageError = false;
    if (item.kind === 'historical') void this.loadImageOptions(item.row.id);
  }

  private sourceImage = '';
  async loadImageOptions(id: string): Promise<void> {
    this.metadataImageLoading = true;
    this.metadataImageError = false;
    try {
      const result = await firstValueFrom(this.cache.load<{rows:{id:string; imageOptions?:{id:string;label:string}[]; cardImageValue?:string|null}[]}>(
        '/api/local/historical-campaigns').pipe(timeout(15000)));
      if (this.editingRow?.row.id !== id) return;
      const row = result.rows.find(row=>row.id===id);
      this.metadataImageOptions = row?.imageOptions ?? [];
      this.metadataImage = this.sourceImage = row?.cardImageValue ?? '';
    } catch {
      if (this.editingRow?.row.id === id) this.metadataImageError = true;
    } finally {
      if (this.editingRow?.row.id === id) this.metadataImageLoading = false;
    }
  }

  private draggedRegion?: string;
  get homeEditorRows(): ('hero'|PortalSettings['sections'][number])[] {
    const rows: ('hero'|PortalSettings['sections'][number])[] = [...(this.draft?.sections ?? [])];
    rows.splice(this.draft?.hero?.position ?? 0,0,'hero');
    return rows;
  }
  startRegionDrag(event: DragEvent, id: string): void {
    this.draggedRegion = id;
    event.dataTransfer?.setData('text/plain',id);
  }
  dropRegion(event: DragEvent, id: string): void {
    event.preventDefault();
    const source = this.draggedRegion;
    this.draggedRegion = undefined;
    if (!source || source === id) return;
    this.reorderRegions(source,id);
  }
  moveRegion(id: string, offset: number): void {
    const ids: string[] = this.homeEditorRows.map(row=>row === 'hero' ? row : row.id);
    const target = ids[ids.indexOf(id) + offset];
    if (target) this.reorderRegions(id,target);
  }
  private reorderRegions(source: string, target: string): void {
    if (!this.draft?.hero) return;
    const rows = this.homeEditorRows;
    const index = (id: string) => rows.findIndex(row=>(row === 'hero' ? row : row.id) === id);
    const from = index(source), to = index(target);
    if (from < 0 || to < 0) return;
    const [row] = rows.splice(from,1);
    rows.splice(to,0,row);
    this.draft.hero.position = rows.indexOf('hero');
    this.draft.sections = rows.flatMap(row=>row === 'hero' ? [] : [row]);
    this.queuePreview();
  }

  bulkMetadataOpen = false;
  bulkSetCategory = false;
  bulkSetOrganization = false;
  bulkCategory = '';
  bulkLocation = '';
  metadataOrganization = '';

  get hasBulkHistorical(): boolean {
    return this.unifiedRows.some(item => item.kind === 'historical' && this.bulk.has(item.key));
  }

  openBulkMetadata(): void {
    this.bulkMetadataOpen = true;
    this.bulkSetCategory = this.bulkSetOrganization = false;
    this.bulkCategory = this.metadataOrganization = this.bulkLocation = '';
  }

  async saveBulkMetadata(): Promise<void> {
    const token = this.auth.getToken();
    if (!token || this.saving || (this.bulkSetOrganization && !this.metadataOrganization)) return;
    const commands = this.unifiedRows.flatMap(({kind,key,row}) => {
      const metadata = this.metadataRows.get(row.id);
      return kind === 'historical' && this.bulk.has(key) && metadata ? [{
        id:row.id, revision:metadata.revision,
        fields:{...(this.bulkSetCategory ? {category:this.bulkCategory} : {}),
          ...(this.bulkLocation.trim() ? {location:this.bulkLocation.trim()} : {})},
        ...(this.bulkSetOrganization ? {organizationId:this.metadataOrganization} : {}),
      }] : [];
    });
    if (!commands.length) return;
    this.saving = true;
    try {
      const {rows} = await firstValueFrom(this.api.editArchiveMetadata(token,commands));
      for (const updated of rows) {
        const previous = this.metadataRows.get(updated.id);
        const card = this.historicalCards.get(updated.id);
        if (previous) this.metadataRows.set(updated.id,{...previous,revision:updated.revision,
          category:this.bulkSetCategory ? this.bulkCategory : previous.category,location:this.bulkLocation.trim() || previous.location});
        if (this.bulkSetCategory) this.campaignCategories.set('historical:' + updated.id,this.bulkCategory);
        const organizer = updated.metadata?.organizer;
        if (card) this.historicalCards.set(updated.id,{...card,category:this.bulkSetCategory ? this.bulkCategory : card.category,
          organizer:organizer?.manualValue ?? organizer?.sourceValue ?? card.organizer});
        const info = this.archiveInfo.get(updated.id);
        if (info && organizer) info.organizer = organizer.manualValue ?? organizer.sourceValue ?? info.organizer;
      }
      this.cache.invalidateCatalogue();
      this.bulkMetadataOpen = false;
      this.bulk.clear();
      this.queuePreview();
    } catch {
      this.status = 'שמירת המאפיינים נכשלה. טענו מחדש את הנתונים לפני ניסיון נוסף.';
    } finally { this.saving = false; }
  }

  async saveMetadata(): Promise<void> {
    const item = this.editingRow;
    const token = this.auth.getToken();
    if (!item || item.kind !== 'historical' || !token || this.saving) return;
    const previous = this.metadataRows.get(item.row.id);
    if (!previous) return;
    const fields = Object.fromEntries(Object.entries({category:this.metadataCategory, location:this.metadataLocation, manager:this.metadataManager})
      .filter(([key,value]) => previous[key as 'category'|'location'|'manager'] !== value));
    if (this.metadataTitle.trim() && this.metadataTitle !== this.names.get(item.row.id)) fields['title'] = this.metadataTitle.trim();
    if (!this.metadataImageLoading && !this.metadataImageError && this.metadataImage !== this.sourceImage) fields['image'] = this.metadataImage;
    if (!Object.keys(fields).length && !this.metadataOrganization) return;
    this.saving = true;
    try {
      const result = await firstValueFrom(this.api.editArchiveMetadata(token,[{id:item.row.id,revision:previous.revision,fields,...(this.metadataOrganization ? {organizationId:this.metadataOrganization} : {})}]));
      const updated = result.rows.find(row => row.id === item.row.id);
      if (!updated) return;
      this.metadataRows.set(item.row.id,{revision:updated.revision, category:this.metadataCategory,
        location:this.metadataLocation, manager:this.metadataManager});
      this.campaignCategories.set('historical:' + item.row.id,this.metadataCategory);
      const card = this.historicalCards.get(item.row.id);
      const organizer = updated.metadata?.organizer?.manualValue ?? updated.metadata?.organizer?.sourceValue;
      if (fields['title']) this.names.set(item.row.id,fields['title']);
      if (card) this.historicalCards.set(item.row.id,{...card,
        title:this.campaignName('historical',item.row.id),category:this.metadataCategory,
        organizer:organizer ?? card.organizer,
        ...(fields['image'] !== undefined ? {localCoverUrl:undefined,localCoverHandle:undefined,
          hasCover:updated.hasCardImage ?? card.hasCover} : {}),
      });
      const info = this.archiveInfo.get(item.row.id);
      if (info && organizer) info.organizer = organizer;
      if (fields['image'] !== undefined) {
        this.coverUrls.delete(item.row.id);
        this.coverRequests.delete(item.row.id);
        this.cache.invalidateCover('portal:' + item.row.id);
        this.loadVisibleCover(item.row.id);
      }
      this.cache.invalidateCatalogue();
      this.editingRow = undefined;
      this.queuePreview();
    } catch {
      this.status = 'שמירת המאפיינים נכשלה. טענו מחדש את הנתונים לפני ניסיון נוסף.';
    } finally { this.saving = false; }
  }

  private campaignSourceReady(kind: 'active' | 'historical'): boolean {
    return (kind === 'active' ? this.activeCount : this.archiveCount) !== null;
  }

  get selectedCampaignSourceReady(): boolean {
    return this.campaignType === 'all'
      ? this.campaignSourceReady('active') || this.campaignSourceReady('historical')
      : this.campaignSourceReady(this.campaignType);
  }

  get unifiedRows() {
    if (!this.draft) return [];
    const kinds = ['active','historical'] as const;
    const search = this.query.trim().toLocaleLowerCase('he');
    const rows = kinds.filter(kind => this.campaignSourceReady(kind) &&
      (this.campaignType === 'all' || kind === this.campaignType)).flatMap(kind =>
      this.draft![kind].filter(row => {
        const card = this.historicalCards.get(row.id);
        const known = kind === 'historical' ? this.archiveInfo.has(row.id) : this.activeCards.has(row.id);
        const organization = kind === 'historical' ? this.archiveInfo.get(row.id)?.organizer : this.activeCards.get(row.id)?.entity_name;
        return known && (!this.organizationFilter || organization === this.organizationFilter) &&
          (!search || [row.id,this.campaignName(kind,row.id),organization]
          .some(value => value?.toLocaleLowerCase('he').includes(search))) &&
          (!this.categoryFilter || this.campaignCategories.get(kind + ':' + row.id) === this.categoryFilter) &&
          (this.campaignFilter === 'selected' ? row.selected :
            this.campaignFilter === 'not' ? !row.selected :
            this.campaignFilter === 'published' ? this.isPublished(kind,row) :
            this.campaignFilter === 'missing' ? kind === 'historical' &&
              (!card?.hasCover || !!this.archiveInfo.get(row.id)?.blockers) : true);
      }).map(row => ({kind,row,key:kind + ':' + row.id}))
    );
    return this.campaignOrder === 'name' ? rows.sort((a,b)=>this.campaignName(a.kind,a.row.id).localeCompare(this.campaignName(b.kind,b.row.id),'he')) : rows;
  }

  activePublic?: PortalSettings;
  isPublished(kind: 'active'|'historical', row: PortalCampaignSetting): boolean {
    if (!this.activePublic) return false;
    return kind === 'historical' ? this.publishedIds.has(row.id) :
      this.activePublic.sections.some(section => section.id === 'active' && section.visible) &&
      (this.activePublic.active.length
        ? this.activePublic.active.some(item => item.id === row.id && item.selected)
        : Array.from(this.activeCards.keys()).slice(0,3).includes(row.id));
  }

  applySelection(selected: boolean): void {
    for (const item of this.unifiedRows) if (this.bulk.has(item.key)) this.setPortalSelection(item.kind,item.row,selected);
    this.bulk.clear();
    this.queuePreview();
  }

  setPortalSelection(kind: 'active'|'historical', row: PortalCampaignSetting, selected: boolean): void {
    if (kind === 'historical' && selected && !row.selected &&
        (!this.historicalAvailable.has(row.id) || this.historicalCount >= this.historicalLimit)) {
      this.status = 'לא ניתן להוסיף את הקמפיין לתצוגה המקדימה.';
      return;
    }
    if (kind === 'active') this.manualActive = true;
    row.selected = selected;
    this.queuePreview();
  }

  private ensurePreviewChannel(): void {
    if (!this.previewChannel) {
      const id = globalThis.crypto.randomUUID();
      void this.content.load().then(() => this.queuePreview()).catch(() => {});
      const channel = portalPreviewChannel(id);
      if (!channel) {
        this.status = 'הדפדפן אינו תומך בתצוגת טיוטה חיה.';
        return;
      }
      this.previewChannel = channel;
      channel.onmessage = (event: MessageEvent<PortalPreviewMessage>) => {
        if (event.data?.type === 'request') this.syncPreview(true);
      };
      this.destroy.onDestroy(() => {
        channel.postMessage({type:'closed'} satisfies PortalPreviewMessage);
        channel.close();
      });
      this.previewUrl = this.router.serializeUrl(this.router.createUrlTree(['/platform/portal/preview'], {
        queryParams:{draft:1,[LIVE_PREVIEW_QUERY]:id},
      }));
      this.previewFrameUrl = this.sanitizer.bypassSecurityTrustResourceUrl(this.previewUrl);
    }
    this.syncPreview();
  }

  queuePreview(): void {
    if (!this.previewChannel || this.previewQueued) return;
    this.previewQueued = true;
    queueMicrotask(() => { this.previewQueued = false; this.syncPreview(); });
  }

  private syncPreview(force = false): void {
    if (!this.previewChannel || !this.auth.getToken()) return;
    if (!this.draft) {
      if (!this.loading && this.campaignFailed) {
        this.previewChannel.postMessage({type:'unavailable'} satisfies PortalPreviewMessage);
      }
      return;
    }
    const settings = structuredClone(this.draft);
    if (!this.manualActive && !this.draft.active.some(row => row.selected)) settings.active = [];
    const rows = this.draft.historical.filter(row => row.selected).flatMap(row => this.historicalCards.get(row.id) ?? []);
    const editing = this.content.editing();
    const content = this.content.rows().filter(row=>!row.archived && row.id !== this.content.editingId())
      .map(row=>({...row.draft,contentId:row.id,publishedAt:row.public?.publishedAt,createdAt:row.createdAt,updatedAt:row.updatedAt}));
    const snapshot: PortalPreviewSnapshot = {settings,rows,content:editing ? [...content,editing] : content,editingContent:this.contentPreview ? editing : null};
    const signature = JSON.stringify(snapshot);
    if (!force && signature === this.lastPreview) return;
    this.lastPreview = signature;
    this.previewChannel.postMessage({type:'snapshot',snapshot} satisfies PortalPreviewMessage);
  }

  private dragged?: PortalCampaignSetting;
  private readonly destroy = inject(DestroyRef);
  private readonly coverTargets = viewChildren<ElementRef<HTMLElement>>('coverTarget');
  private readonly coverRequests = new Set<string>();

  private loadVisibleCover(id: string): void {
    const token = this.auth.getToken();
    if (!token || this.coverUrls.has(id) || this.coverRequests.has(id)) return;
    const card = this.historicalCards.get(id);
    if (!card?.hasCover) return;
    this.coverRequests.add(id);
    const cover = card.localCoverHandle && card.localCoverUrl
      ? this.api.packagedCover(id,card.localCoverHandle,card.localCoverUrl)
      : this.cache.cover('portal:' + id, () => this.api.privateCover(id).pipe(
        map(blob => this.cache.addCover('portal:' + id,blob,token)),
      ));
    cover.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:url => { if (url) this.coverUrls.set(id,url); },
      error:() => this.coverRequests.delete(id),
    });
  }

  readonly coverUrls = new Map<string,string>();
  readonly publishedIds = new Set<string>();
  readonly bundledIds = new Set(PUBLIC_ARCHIVE_CARDS.map(row=>row.id));
  readonly archiveInfo = new Map<string,{organizer:string; documentId?:string|null; prepared:boolean; hasCover:boolean;
    candidate:boolean; blockers?:number; reachedGoal:boolean}>();
  private manualActive = false;
  readonly historicalLimit = this.api.privatePreviewLimit;
  readonly historicalAvailable = new Set<string>();
  get historicalCount(): number {
    return this.draft?.historical.filter(row => row.selected).length ?? 0;
  }

  constructor() {
    effect(cleanup => {
      const workspace = this.workspace()?.nativeElement;
      if (!workspace) return;
      const observer = new ResizeObserver(() => {
        const wide = workspace.clientWidth >= 1100;
        this.wideWorkspace.set(wide);
        if (wide && this.tab === 'home') this.ensurePreviewChannel();
      });
      observer.observe(workspace);
      cleanup(() => observer.disconnect());
    });
    effect(() => {
      const dialog = this.dialog()?.nativeElement;
      if (dialog && !dialog.open) dialog.showModal();
    });
    effect(cleanup => {
      const viewport = this.previewViewport()?.nativeElement;
      if (!viewport) return;
      const observer = new ResizeObserver(() => {
        this.previewAvailable.set(viewport.clientWidth);
        this.previewHeight.set(viewport.clientHeight);
      });
      observer.observe(viewport);
      cleanup(()=>observer.disconnect());
    });
    effect(cleanup => {
      const targets = this.coverTargets();
      if (!targets.length) return;
      const observer = new IntersectionObserver(entries => {
        for (const entry of entries) if (entry.isIntersecting) {
          const id = (entry.target as HTMLElement).dataset['coverId'];
          if (id) this.loadVisibleCover(id);
          observer.unobserve(entry.target);
        }
      },{rootMargin:'120px'});
      targets.forEach(target=>observer.observe(target.nativeElement));
      cleanup(()=>observer.disconnect());
    });
    this.route.queryParamMap.pipe(
      distinctUntilChanged((previous,current) => previous.get('tab') === current.get('tab') &&
        previous.get('selection') === current.get('selection')),
      takeUntilDestroyed(),
    ).subscribe(params => {
      const tab = params.get('tab');
      const selection = params.get('selection');
      this.campaignFilter = selection === '' ? 'all' : selection ?? (this.campaignType === 'active' ? 'all' : 'selected');
      if (tab === 'organizations') void this.searchOrganizations();
      const next = tab === 'home' || tab === 'categories' || tab === 'campaigns' || tab === 'organizations' || tab === 'content' ? tab : 'overview';
      if (next !== this.tab) {
        this.closeWorkspaceDialog();
        this.editorViewport()?.nativeElement.scrollTo({top:0});
        requestAnimationFrame(() => globalThis.scrollTo({top:0}));
      }
      this.tab = next;
      if (tab === 'versions') this.openVersions();
      if (next === 'home' && this.wideWorkspace()) this.ensurePreviewChannel();
    });
    this.api.draftChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.catalogue) void this.load();
    });
    void this.load();
  }

  private describeLoadFailure(source: string, error: unknown): string {
    const failure = error as {status?: number; name?: string} | null;
    const status = failure?.status;
    const detail = failure?.name === 'TimeoutError' ? 'תם הזמן להמתנה' :
      status === 401 ? 'יש להתחבר מחדש' : status === 403 ? 'נדרשת הרשאת Super Admin' :
      status === 0 ? 'החיבור לשרת לא זמין' : status ? 'HTTP ' + status : 'תגובה לא תקינה';
    return source + ' — ' + detail;
  }

  async load(): Promise<void> {
    const token = this.auth.getToken();
    if (this.loading) return;
    if (!token) {
      this.loadWarning = this.describeLoadFailure('טעינת טיוטת הפורטל נכשלה',{status:401});
      this.campaignFailed = true;
      return;
    }
    this.loading = true;
    this.activeCount = null;
    this.archiveCount = null;
    this.campaignFailed = false;
    void this.content.load().catch(() => {});
    this.status = '';
    this.loadWarning = '';
    try {
      this.draft = await firstValueFrom(this.api.read(token).pipe(timeout(15000)));
      this.draft.hero ??= {image:'default'};
      this.manualActive = this.draft.active.length > 0;
    } catch (error) {
      this.loadWarning = this.describeLoadFailure('טעינת טיוטת הפורטל נכשלה',error);
      this.loading = false;
      this.campaignFailed = true;
      this.queuePreview();
      return;
    }
    try {
      if (!this.draft.revision && !this.draft.categories.length) this.draft.categories = portalCategoryTiles(this.draft);
      const known = new Set(this.draft.categories.map(row=>row.id));
      for (const category of CATEGORY_CATALOG) {
        if (known.has(category.id)) continue;
        this.draft.categories.push({id:category.id,label:(category.campaign?.label || category.entityLabel || category.id),
          icon:defaultPortalCategoryIcon(category.id),home:false,accent:null});
      }
      const lists = await Promise.allSettled([
        this.loadActiveCampaigns(), firstValueFrom(this.api.archiveCatalog(token).pipe(timeout(15000))),
        firstValueFrom(this.api.history(token).pipe(timeout(15000))),
        firstValueFrom(this.api.publicSettings().pipe(timeout(15000))),
      ]);
      const active = lists[0], historical = lists[1];
      const sourceLabels = ['קמפיינים פעילים','קטלוג היסטורי','היסטוריית גרסאות','הגדרות ציבוריות'];
      this.loadWarning = lists.flatMap((result,index) => result.status === 'rejected'
        ? [this.describeLoadFailure(sourceLabels[index],result.reason)] : []).join(' · ');
      this.release = lists[2].status === 'fulfilled' ? lists[2].value : undefined;
      this.publishedArchiveCount = null;
      this.campaignFailed = active.status === 'rejected' || historical.status === 'rejected';
      this.activeCards.clear();
      this.names.clear();
      this.archiveInfo.clear();
      this.historicalCards.clear();
      this.sourceUrls.clear();
      this.campaignCategories.clear();
      if (active.status === 'fulfilled') {
        const campaigns = active.value;
        for (const row of campaigns) this.activeCards.set(row.id,row);
        this.addCampaigns(this.draft.active,campaigns,'active');
        this.activeCount = campaigns.length;
      }
      if (lists[3].status === 'fulfilled') {
        this.activePublic = lists[3].value;
        this.publishedIds.clear();
        for (const id of lists[3].value.publicArchiveIds ?? this.bundledIds) this.publishedIds.add(id);
        this.publishedArchiveCount = this.publishedIds.size;
      }
      if (historical.status === 'fulfilled') {
        this.historicalAvailable.clear();
        for (const row of historical.value.rows) {
          const field = (key: 'category'|'location'|'manager') => row.metadata[key]?.manualValue ?? row.metadata[key]?.sourceValue ?? '';
          this.metadataRows.set(row.id,{revision:row.revision,category:campaignCategoryId(field('category')) ?? '',
            location:field('location'),manager:field('manager')});
          if (row.preferredPreviewId ?? row.batchPreviewId ?? row.archiveId) this.historicalAvailable.add(row.id);
          this.archiveInfo.set(row.id,{organizer:campaignDisplayText(row.metadata.organizer?.manualValue ?? row.metadata.organizer?.sourceValue) ||
              historicalSourceOrganizer(row.id) || '',
            documentId:row.preferredPreviewId ?? row.batchPreviewId ?? row.archiveId,
            prepared:row.preparation === true,hasCover:row.hasCardImage === true,candidate:row.launchCandidate === true,
            reachedGoal:!!row.verified && !row.conflict && row.raised?.unit === 'money' && row.target?.unit === 'money' &&
              !!row.raised.currency && row.raised.currency === row.target.currency &&
              Number(row.target.value) > 0 && Number(row.raised.value) >= Number(row.target.value),
            blockers:row.privateMediaBlockers});
        }
        this.addCampaigns(this.draft.historical,historical.value.rows.map(row=>({
        id:row.id,title:campaignDisplayText(row.metadata.title.manualValue ?? row.metadata.title.sourceValue),
        category:row.metadata.category?.manualValue ?? row.metadata.category?.sourceValue,
        })),'historical');
      }
      if (historical.status === 'fulfilled') {
        for (const row of historical.value.rows) {
          if (row.originalUrl) {
            try {
              const url = new URL(row.originalUrl);
              if (url.protocol === 'https:' && !url.username && !url.password) this.sourceUrls.set(row.id,url.href);
            } catch { /* Source link remains unavailable. */ }
          }
          const documentId = row.preferredPreviewId ?? row.batchPreviewId ?? row.archiveId;
          if (!documentId) continue;
          const value = (key: keyof typeof row.metadata) =>
            row.metadata[key]?.manualValue ?? row.metadata[key]?.sourceValue ?? null;
          this.historicalCards.set(row.id,{
            id:row.id, documentId, title:this.campaignName('historical',row.id),
            description:value('summary'), category:value('category'), organizer:this.archiveInfo.get(row.id)?.organizer ?? null,
            hasCover:!!row.hasCardImage || !!row.localCoverUrl, localCoverHandle:row.localCoverHandle, localCoverUrl:row.localCoverUrl, raised:row.verified && !row.conflict ? row.raised ?? null : null,
            target:row.verified && !row.conflict ? row.target ?? null : null, supporters:row.verified && !row.conflict ? row.supporters?.value ?? null : null,
            comparable:!!row.verified && !row.conflict,
          });
        }
        this.archiveCount = historical.value.rows.length;
      }
      this.savedDraftSignature = this.draftSignature();
      this.api.privatePreview(true).pipe(timeout(15000),takeUntilDestroyed(this.destroy)).subscribe({
        next: ({rows}) => {
          for (const row of rows) {
            this.historicalCards.set(row.id,row);

          }
          this.coverTargets().forEach(target => {
            const id = target.nativeElement.dataset['coverId'];
            if (id && this.historicalCards.get(id)?.localCoverUrl && !this.coverUrls.has(id)) {
              this.coverUrls.delete(id);
              this.coverRequests.delete(id);
              this.loadVisibleCover(id);
            }
          });
          this.queuePreview();
        },
        error: () => {},
      });

    } catch (error) {
      this.campaignFailed = true;
      this.loadWarning = this.describeLoadFailure('הכנת נתוני הפורטל נכשלה',error);
    } finally {
      this.loading = false;
      if (this.isInlinePreview) this.ensurePreviewChannel();
      this.queuePreview();
    }
  }

  private async loadActiveCampaigns(): Promise<DiscoverCampaign[]> {
    const limit = 50;
    const page = (page: number) => firstValueFrom(this.campaigns.discover({page,limit}).pipe(timeout(15000)));
    const first = await page(0);
    const remaining = Math.max(0,Math.ceil(first.total / limit) - 1);
    const rest = await Promise.all(Array.from({length:remaining},(_,index)=>page(index + 1)));
    const rows = [first,...rest].flatMap(result=>result.campaigns).filter(isCurrentPortalCampaign);
    return [...new Map(rows.map(row=>[row.id,row])).values()];
  }

  private async refreshHistory(token: string) {
    try { this.release = await firstValueFrom(this.api.history(token).pipe(timeout(15000))); }
    catch { this.release = undefined; }
  }

  get releaseBlockers(): PortalCampaignSetting[] {
    return this.draft?.historical.filter(row=>row.selected && !this.bundledIds.has(row.id)) ?? [];
  }

  private draftSignature() {
    return JSON.stringify(this.draft);
  }
  get unsavedPortalChanges() {
    return !!this.savedDraftSignature && this.draftSignature() !== this.savedDraftSignature;
  }
  get unpublishedContent() {
    return this.content.rows().filter(row => {
      if (row.archived) return false;
      if (!row.public) return true;
      const {publishedAt,...publicDocument} = row.public;
      return JSON.stringify(row.draft) !== JSON.stringify(publicDocument);
    });
  }
  get pendingPublication() {
    return this.unsavedPortalChanges || this.releaseChanges.length > 0 ||
      (!!this.activePublic && this.newsChanges.length > 0) || this.unpublishedContent.length > 0;
  }
  get newsChanges() {
    if (!this.draft || !this.activePublic) return [];
    const fields = (value:PortalSettings,id:string) => value.sections.find(section=>section.id===id);
    const changed = (a:unknown,b:unknown) => JSON.stringify(a) !== JSON.stringify(b);
    return [
      ...(changed(fields(this.draft,'news'),fields(this.activePublic,'news')) ? ['הגדרות אזור ההודעות'] : []),
      ...(changed(this.draft.newsStrip,this.activePublic.newsStrip) ? ['הגדרות פס ההודעות'] : []),
    ];
  }
  get releaseChanges() {
    const draft = this.draft, published = this.activePublic;
    if (!draft || !published) return [];
    const changed = (a:unknown,b:unknown) => JSON.stringify(a) !== JSON.stringify(b);
    const selection = (rows:PortalCampaignSetting[]) => rows.filter(row=>row.selected || row.accent)
      .map(({id,selected,accent})=>({id,selected,accent}));
    return [
      ...(changed(draft.hero,published.hero) ? ['HERO וחיפוש'] : []),
      ...(draft.defaultAccent !== published.defaultAccent ? ['צבע הפורטל'] : []),
      ...((draft.viewDefaults?.active === 'magazine') !== (published.viewDefaults?.active === 'magazine')
        ? ['פריסת הקמפיינים הפעילים'] : []),
      ...(changed(draft.sections.map(row=>row.id),published.sections.map(row=>row.id)) ||
          changed(draft.sections.filter(row=>row.id!=='news'),published.sections.filter(row=>row.id!=='news')) ? ['פריסה, סדר ונראות אזורים'] : []),
      ...(changed(draft.categories,published.categories) ? ['קטגוריות וצבעים'] : []),
      ...(changed(selection(draft.active),selection(published.active)) ? ['בחירה וסדר קמפיינים פעילים'] : []),
      ...(draft.historicalHomeCount !== published.historicalHomeCount ||
          changed(draft.historical.filter(row=>row.selected).map(row=>row.id),[...(published.publicArchiveIds ?? this.bundledIds)]) ||
          draft.historical.some(row=>row.selected && row.accent !== (published.publicArchiveAccents?.[row.id] ?? null))
          ? ['בחירה, סדר או מכסה של קמפיינים היסטוריים'] : []),
      ...(changed(draft.organizations,published.organizations) ? ['עמותות וארגונים'] : []),
    ];
  }
  async publishSaved() {
    if (this.publishing || this.saving || this.loading || this.uploading) return;
    const token = this.auth.getToken();
    if (!token || !this.draft || !this.release?.publicationEnabled) {
      this.status = 'הפרסום אינו זמין. בדקו שהתחברתם ושסביבת הפרסום פעילה.';
      return;
    }
    const expectedRelease = this.release;
    this.publishing = true;
    this.status = '';
    try {
      if (this.content.editorDirty() && !await this.content.saveOpenEditor?.()) {
        this.status = 'לא ניתן לשמור את הפרסום הפתוח. בדקו את השדות ואת הודעת השגיאה בעורך.';
        return;
      }
      if (this.unsavedPortalChanges || !this.draft.revision) {
        if (!await this.save(true)) return;
      } else if (!await this.checkMagazineSupport(token)) return;
      const published = await firstValueFrom(this.api.publish(this.draft.revision,expectedRelease.publishedRevision,token));
      this.release = {...expectedRelease,publishedRevision:published.revision};
      this.status = 'השינויים פורסמו בהצלחה באתר';
      void Promise.allSettled([this.refreshHistory(token),this.content.load(),firstValueFrom(this.api.publicSettings()).then(settings => {
        this.activePublic = settings;
        this.publishedIds.clear();
        for (const id of settings.publicArchiveIds ?? this.bundledIds) this.publishedIds.add(id);
        this.publishedArchiveCount = this.publishedIds.size;
      })]);
    } catch (error) {
      const {status,error:response} = error as {status?:number;error?:{error?:string}};
      switch (response?.error) {
        case 'archive-approval-required':
          this.status = this.releaseBlockers.length
            ? 'הפרסום נעצר: '+this.releaseBlockers.length+' קמפיינים היסטוריים שנבחרו חסומים לפרסום. בדקו את אישורי המדיה והמוכנות בקטלוג.'
            : 'הפרסום נעצר: אחד הקמפיינים ההיסטוריים שנבחרו אינו מאושר לפרסום.';
          break;
        case 'hero-approval-required':
          this.status = 'הפרסום נעצר: יש לאשר את תמונת ה־HERO לשימוש באתר או לבחור תמונה מאושרת.';
          break;
        case 'content-release-blocked':
          this.status = 'הפרסום נעצר: מדיה הנדרשת לאחד הפרסומים שנבחרו חסרה. בדקו את המדיה בפרסומים.';
          break;
        case 'publication-disabled':
          this.status = 'הפרסום מושבת בסביבת העבודה הנוכחית.';
          break;
        case 'draft-not-saved':
          this.status = 'הפרסום נעצר: לא נמצאה גרסה שמורה של הפורטל.';
          break;
        default:
          this.status = status === 409 ? 'הגרסה השתנתה בשרת. רעננו את הנתונים ונסו לפרסם שוב.'
            : status === 401 || status === 403 ? 'הפרסום נדחה. בדקו את ההתחברות ואת הרשאת מנהל הפלטפורמה.'
            : 'שרת הפרסום לא השלים את הפעולה. בדקו את החיבור ונסו שוב.';
      }
    } finally { this.publishing = false; }
  }

  async restoreVersion() {
    const token = this.auth.getToken();
    if (!token || !this.draft || !this.restoring || this.saving) return;
    this.saving = true;
    try {
      await firstValueFrom(this.api.restore(this.restoring,this.draft.revision,token));
      this.restoring = undefined;
      await this.load();
      this.status = 'הגרסה הקודמת שוחזרה לטיוטה חדשה. הגרסה הציבורית לא השתנתה.';
    } catch (error) {
      this.status = (error as {status?:number}).status === 409
        ? 'הטיוטה השתנתה מאז הפתיחה. טענו אותה מחדש.' : 'שחזור הגרסה נכשל.';
    } finally { this.saving = false; }
  }

  private addCampaigns(settings: PortalCampaignSetting[], rows: {id:string;title:string;category?:string|null}[], kind:'active'|'historical'): void {
    const known = new Set(settings.map(row=>row.id));
    for (const row of rows) {
      if (kind === 'historical') this.names.set(row.id,campaignDisplayText(row.title));
      const category = campaignCategoryId(row.category ?? null);
      if (category) this.campaignCategories.set(kind + ':' + row.id,category);
      if (!known.has(row.id)) settings.push({id:row.id,selected:false,accent:null});
    }
  }

  inheritedAccent(id: string, settings: PortalSettings, kind:'active'|'historical' = 'historical'): string {
    return settings.categories.find(row=>row.id===this.campaignCategories.get(kind + ':' + id))?.accent ?? settings.defaultAccent;
  }

  campaignCategory(kind:'historical'|'active', id:string): string | undefined {
    return this.campaignCategories.get(kind + ':' + id);
  }
  campaignCategoryLabel(id: string, settings: PortalSettings): string | undefined {
    return settings.categories.find(row=>row.id===this.campaignCategory('historical',id))?.label;
  }

  historicalColor(row: PortalCampaignSetting, settings: PortalSettings): {value:string;label:string} {
    if (row.accent) return {value:row.accent,label:'הקמפיין'};
    const category = settings.categories.find(item=>item.id===this.campaignCategories.get('historical:' + row.id))?.accent;
    return category ? {value:category,label:'הקטגוריה'} : {value:settings.defaultAccent,label:'ברירת המחדל של הפורטל'};
  }

  beginDrag(event: DragEvent, row: PortalCampaignSetting): void {
    this.dragged = row;
    event.dataTransfer?.setData('text/plain',row.id);
  }

  dropCampaign(event: DragEvent, rows: PortalCampaignSetting[], target: PortalCampaignSetting): void {
    event.preventDefault();
    const source = this.dragged;
    this.dragged = undefined;
    if (!source || source === target || !rows.includes(source)) return;
    const to = rows.indexOf(target);
    rows.splice(rows.indexOf(source),1);
    rows.splice(to,0,source);
  }

  endDrag(): void { this.dragged = undefined; }

  move<T>(rows: T[], row: T, offset: number): void {
    const index = rows.indexOf(row), target = index + offset;
    if (index < 0 || target < 0 || target >= rows.length) return;
    [rows[index],rows[target]] = [rows[target],rows[index]];
  }

  moveChosen(rows: PortalCampaignSetting[], row: PortalCampaignSetting, offset: number): void {
    const chosen = rows.filter(item=>item.selected);
    const neighbor = chosen[chosen.indexOf(row)+offset];
    if (!neighbor) return;
    const from = rows.indexOf(row), to = rows.indexOf(neighbor);
    [rows[from],rows[to]] = [rows[to],rows[from]];
  }

  recommendOrder(): void {
    const rows = this.draft?.historical;
    if (!rows) return;
    const pending = rows.filter(row=>row.selected);
    const ordered: PortalCampaignSetting[] = [];
    while (pending.length) {
      const recent = ordered.slice(-2);
      const previousOrganizer = this.archiveInfo.get(ordered.at(-1)?.id ?? '')?.organizer;
      const score = (candidate: PortalCampaignSetting): number => {
        const info = this.archiveInfo.get(candidate.id);
        const category = this.campaignCategories.get('historical:' + candidate.id);
        return (info?.organizer && info.organizer !== previousOrganizer ? 8 : 0) +
          (category && !recent.some(row=>this.campaignCategories.get('historical:' + row.id)===category) ? 4 : 0) +
          (info?.hasCover ? 2 : 0) + (info?.reachedGoal ? 1 : 0);
      };
      const best = pending.reduce((current,row,index)=>score(row)>score(pending[current]) ? index : current,0);
      const [row] = pending.splice(best,1);
      ordered.push(row);
    }
    let next = 0;
    rows.forEach((row,index)=>{if(row.selected)rows[index]=ordered[next++];});
  }

  setBulk(id: string, selected: boolean) {
    if (selected) this.bulk.add(id);
    else this.bulk.delete(id);
  }

  applyBulk(accent: string|null) {
    for (const item of this.unifiedRows) {
      if (this.bulk.has(item.key)) item.row.accent = accent;
    }
    this.queuePreview();
    this.status = 'הצבעים עודכנו בטיוטה שבעריכה.';
  }

  async chooseHero(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const token = this.auth.getToken();
    if (!file || !this.draft?.hero || !token || this.uploading) return;
    if (file.size > 512_000) {
      this.status = 'יש לבחור תמונה עד 500KB.';
      input.value = '';
      return;
    }
    this.uploading = true;
    try {
      const {asset} = await firstValueFrom(this.api.uploadHero(file,token));
      this.draft.hero.image = asset;
      this.queuePreview();
      this.status = 'התמונה זמינה לטיוטה. שמרו כדי לראות אותה בתצוגה המקדימה.';
    } catch { this.status = 'טעינת התמונה נכשלה. יש לבחור WebP, PNG או JPEG.'; }
    finally { this.uploading = false; input.value = ''; }
  }

  async exportBundle() {
    const token = this.auth.getToken();
    if (!token) return;
    try {
      const blob = await firstValueFrom(this.api.downloadBundle(token));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'portal-public-archive.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
      this.status = 'הופק מניפסט מהטיוטה השמורה ומהחומרים שכבר אושרו לפרסום.';
    } catch { this.status = 'הפקת המניפסט נכשלה.'; }
  }

  savingPortalChanges = false;

  private async checkMagazineSupport(token: string): Promise<boolean> {
    if (this.draft?.viewDefaults?.active !== 'magazine') return true;
    await this.refreshHistory(token);
    if (this.release?.activeMagazineSupported === true) return true;
    this.status = 'תמיכת השרת בפריסת מגזין לא אומתה. טענו את ההגדרות מחדש או בחרו מבט אחר.';
    return false;
  }

  async save(forPublish = false): Promise<boolean> {
    const token = this.auth.getToken();
    if (!token || !this.draft || this.saving) return false;
    this.saving = true;
    this.savingPortalChanges = !forPublish;
    try {
      if (!await this.checkMagazineSupport(token) || !this.draft) return false;
      const configured = this.manualActive || this.draft.active.some(row => row.selected || row.accent);
      const next = {...this.draft, active:configured ? this.draft.active : []};
      const saved = await firstValueFrom(this.api.save(next,token)).finally(() => { this.savingPortalChanges = false; });
      this.cache.invalidateCatalogue();
      this.manualActive = saved.active.length > 0;
      this.draft = {...saved, active:configured ? saved.active : this.draft.active};
      this.savedDraftSignature = this.draftSignature();
      if (!forPublish) this.status = 'השינויים נשמרו.';
      await this.refreshHistory(token);
      this.queuePreview();
      return true;
    } catch (error) {
      this.status = (error as {status?:number}).status === 409
        ? 'ההגדרות השתנו מאז הפתיחה. טענו אותן מחדש.' : 'שמירת ההגדרות נכשלה.';
      return false;
    } finally { this.savingPortalChanges = false; this.saving = false; }
  }
}

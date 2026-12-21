import type { PortalView } from './portal-view-picker.component';
import { HistoricalCatalogCache } from '../../../platform/pages/platform-campaigns-page/historical-catalog-cache.service';
import { HttpClient } from '@angular/common/http';
import { Injectable, Injector, inject } from '@angular/core';
import { HmIconName } from '../../../../shared/ui/design-system/icon.component';
import { CATEGORY_CATALOG, setCategoryPresentation } from '../../../../shared/config/shared-category-catalog';
import { Observable, Subject, defer, of, shareReplay, switchMap, tap } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { AuthService } from '../../../../core/services/auth.service';
import type { ArchiveMedia } from '../../../campaigns/simple-studio/archive-api.service';

import type { ContentIconSettings, ContentType } from './portal-content.service';

export const HOME_SECTIONS = {
  categories:'קטגוריות', active:'קמפיינים פעילים', historical:'קמפיינים שעשו שינוי',
  news:'הודעות ועדכונים', funding:'אפשרויות גיוס', organizations:'עמותות וארגונים', support:'מידע ותמיכה', cta:'הקמת קמפיין',
} as const;
export type HomeSection = keyof typeof HOME_SECTIONS;
export const PORTAL_ICONS = ['heart','building','users','gift','sprout','palette','flag','globe','shield','file','target','handshake','image'] as const satisfies readonly HmIconName[];
export const PORTAL_PALETTE = ['#5239ba','#246f65','#315679','#8a4461','#82420f','#374151'];

export interface PortalCategory {
  id: string; label: string; icon: typeof PORTAL_ICONS[number]; home: boolean; accent: string | null;
}
export interface PortalCampaignSetting { id: string; selected: boolean; accent: string | null; includeInBundle?: boolean; }
export interface PortalCopy extends ContentIconSettings { limit?: number; title?: string; description?: string; contentTypes?: ContentType[]; contentLayout?: 'grid'|'carousel'|'list'|'compact'; contentSort?: 'manual'|'date'|'pinned'; }
export interface PortalHeroSettings extends PortalCopy { image: string; approvedImage?:string; visible?: boolean; position?: number; }
export type PortalNewsStripMode = 'slide'|'ticker'|'static';
export interface PortalNewsStripSettings extends ContentIconSettings {
  enabled: boolean;
  automatic: boolean;
  mode?: PortalNewsStripMode;
  seconds: 5|7|10;
}
export const DEFAULT_NEWS_STRIP: PortalNewsStripSettings = {
  enabled:false,automatic:true,mode:'slide',seconds:7,icon:'megaphone',iconTone:null,
};
export const newsStripMode = (settings:PortalNewsStripSettings): PortalNewsStripMode =>
  settings.mode ?? (settings.automatic ? 'slide' : 'static');
export interface PortalSettings {
  viewDefaults?: Partial<Record<'active' | 'archive' | 'catalog', PortalView>>;
  newsStrip?: PortalNewsStripSettings;
  layoutConfigured?: boolean;
  revision: number; defaultAccent: string; sections: ({id: HomeSection; visible: boolean} & PortalCopy)[];
  historicalHomeCount?: number;
  hero?: PortalHeroSettings;
  categories: PortalCategory[]; active: PortalCampaignSetting[]; historical: PortalCampaignSetting[];
  organizations?: {id:string; name:string}[];
  publicArchiveIds?: string[];
  publicArchiveAccents?: Record<string,string|null>;
}
export interface PortalVersion { state:'draft'|'published'; revision:number; updatedAt?:string; }
export interface PortalHistory { publicationEnabled:boolean; publishedRevision:number; versions:PortalVersion[]; }
export interface PortalHistoricalMetric {value:string; unit:string; currency:string|null;}
export type PortalAccentOrigin = 'studio'|'campaign'|'category'|'platform';
export interface PortalHistoricalCard {
  localCoverHandle?: string;
  localPresentation?: {accent:string; accentOrigin?:PortalAccentOrigin; metrics:{values: (PortalHistoricalMetric & {key:string})[]}};
  localCoverUrl?: string;
  id:string; documentId:string; title:string; description:string|null;
  category:string|null; organizer:string|null; hasCover:boolean;
  raised:PortalHistoricalMetric|null; target:PortalHistoricalMetric|null; supporters:string|null; comparable:boolean;
}

export const defaultPortalSettings = (): PortalSettings => ({
  revision:0, defaultAccent:PORTAL_PALETTE[0],
  sections:(Object.keys(HOME_SECTIONS) as HomeSection[]).map(id=>({id,visible:true,...(id === 'news' ? {icon:'megaphone' as const} : {})})),
  categories:[], active:[], historical:[],
});

const defaultCategoryIcons: Record<string, PortalCategory['icon']> = {
  'hand-holding-heart': 'handshake', 'bowl-food': 'heart', 'heart-pulse': 'heart',
  brain: 'heart', wheelchair: 'users', 'graduation-cap': 'file',
};

const displayCategoryIcons: Record<string, HmIconName> = {
  'bowl-food': 'soup', 'heart-pulse': 'heart-pulse', brain: 'brain',
  wheelchair: 'accessibility', 'graduation-cap': 'graduation-cap',
};

export function defaultPortalCategoryIcon(id: string): PortalCategory['icon'] {
  const row = CATEGORY_CATALOG.find(category=>category.id===id);
  return row?.campaign ? defaultCategoryIcons[row.campaign.icon] ?? 'target' : 'building';
}

export function portalCategoryIconOverride(row: PortalCategory): PortalCategory['icon'] | null {
  return row.icon === defaultPortalCategoryIcon(row.id) ? null : row.icon;
}

export const usesCustomPortalLayout = (settings:PortalSettings) => settings.layoutConfigured ?? !!settings.revision;

export function portalCategoryTiles(settings: PortalSettings): PortalCategory[] {
  if (usesCustomPortalLayout(settings)) return settings.categories.filter(item => item.home);
  return CATEGORY_CATALOG.filter(item => item.campaign).slice(0,6).map(item => ({
    id:item.id,label:item.campaign!.label,icon:defaultPortalCategoryIcon(item.id),home:true,accent:null,
  }));
}

export function portalDisplayCategoryTiles(settings: PortalSettings) {
  return portalCategoryTiles(settings).map(item => {
    const catalogIcon = CATEGORY_CATALOG.find(category => category.id === item.id)?.campaign?.icon;
    if (!catalogIcon || item.icon !== defaultCategoryIcons[catalogIcon]) return item;
    return { ...item, icon: displayCategoryIcons[catalogIcon] ?? item.icon };
  });
}

function validAccent(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function portalAccent(settings: PortalSettings, categoryId: string | null, campaignId: string,
  explicit?: string | null, historic = false): string {
  const campaign = (historic ? settings.historical : settings.active).find(item=>item.id===campaignId)?.accent;
  const category = settings.categories.find(item=>item.id===categoryId)?.accent;
  return [explicit,campaign,category,settings.defaultAccent].find(validAccent) ?? PORTAL_PALETTE[0];
}

const usesPortalApi = Reflect.get(environment, 'portalApi') === true;

export const isLocalPortalAcceptance = (): boolean =>
  usesPortalApi || (!environment.production && environment.apiUrl === '' &&
  ['http://localhost:4200', 'http://127.0.0.1:4200'].includes(globalThis.location?.origin ?? ''));

@Injectable({providedIn:'root'})
export class PortalSettingsService {
  readonly privatePreviewLimit = isLocalPortalAcceptance() ? 192 : 6;
  readonly draftChanges = new Subject<PortalSettings>();
  private readonly historicalCache = inject(HistoricalCatalogCache);
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly endpoint = '/api/local/historical-campaigns/portal';
  private publicRead?: Observable<PortalSettings>;
  private publicReadAt = 0;
  private readonly local = usesPortalApi || (!environment.production && globalThis.location?.origin === 'http://localhost:4200');
  publicSettings(refresh = false) {
    if (!this.local) return of(defaultPortalSettings());
    if (refresh || Date.now() - this.publicReadAt > 30_000) {
      this.publicRead = undefined;
      this.publicReadAt = Date.now();
    }
    if (!this.publicRead) {
      const request = this.http.get<PortalSettings>(this.endpoint + '/home').pipe(
        tap(settings => {
          if (this.publicRead === request) setCategoryPresentation(settings.categories.map(row => ({
            ...row, customIcon: portalCategoryIconOverride(row) ?? undefined,
          })));
        }),
        shareReplay({bufferSize:1,refCount:false}),
      );
      this.publicRead = request;
    }
    return this.publicRead;
  }
  read(token: string) { return this.http.get<PortalSettings>(this.endpoint + '/settings/draft', this.auth(token)); }
  history(token: string) {
    return this.http.get<PortalHistory>(this.endpoint + '/settings/history',this.auth(token));
  }
  publish(expectedDraftRevision:number, expectedPublishedRevision:number, token:string) {
    return this.http.post<PortalSettings>(this.endpoint + '/settings/publish',{
      expectedDraftRevision,expectedPublishedRevision,confirmed:true,managed:true,
    },this.auth(token)).pipe(tap(() => { this.publicRead = undefined; }));
  }
  restore(source: PortalVersion, expectedDraftRevision: number, token: string) {
    return this.http.post<PortalSettings>(this.endpoint + '/settings/draft/restore',{
      state:source.state, revision:source.revision, expectedDraftRevision,
    },this.auth(token));
  }
  privatePreview(draft = false) {
    if (draft) this.historicalCache.warmSelected();
    return this.http.get<{settings:PortalSettings;rows:PortalHistoricalCard[]}>(
      this.endpoint + '/private-preview' + (draft ? '?draft=1' : ''),this.auth(this.session.getToken() ?? ''));
  }
  uploadHero(file: File, token: string) {
    return this.http.post<{asset:string}>(this.endpoint + '/settings/draft/hero',file,this.auth(token));
  }
  draftHero(id: string) {
    return this.http.get(this.endpoint + '/settings/draft/hero/' + encodeURIComponent(id), {
      ...this.auth(this.session.getToken() ?? ''), responseType:'blob',
    });
  }
  publicHero(id: string): string|undefined {
    return this.local && /^[a-f0-9]{64}\.(?:webp|png|jpg)$/.test(id)
      ? this.endpoint + '/home/hero/' + id : undefined;
  }
  downloadBundle(token: string) {
    return this.http.get(this.endpoint + '/settings/draft/bundle', {...this.auth(token),responseType:'blob'});
  }
  packagedCover(id: string, handle: string, url: string) {
    return this.historicalCache.localCover(id + ':' + handle, url, this.session.getToken() ?? '');
  }
  privateCover(id: string) {
    return this.http.get<{archiveId:string;asset:ArchiveMedia}>(
      this.endpoint + '/' + encodeURIComponent(id) + '/cover',this.auth(this.session.getToken() ?? ''),
    ).pipe(switchMap(({archiveId,asset}) => defer(() => import('../../../campaigns/simple-studio/archive-api.service')).pipe(
      switchMap(({ArchiveApiService}) => this.injector.get(ArchiveApiService).previewMedia(archiveId,asset)),
    )));
  }
  privatePreviewCover(documentId: string, sourceId: string, asset: ArchiveMedia) {
    return defer(() => import('../../../campaigns/simple-studio/archive-api.service')).pipe(
      switchMap(({ArchiveApiService}) => this.injector.get(ArchiveApiService).previewMedia(
        asset.url.startsWith('/api/local/') ? 'local-' + sourceId : documentId, asset)),
    );
  }
  privateArchivePresentation(documentId: string, draft: boolean) {
    const path = encodeURIComponent(documentId) + (documentId.startsWith('local-') ? '/preview' : '/launch-preview');
    return this.http.get<{accent:string; accentOrigin?:PortalAccentOrigin; metrics?: {values: (PortalHistoricalMetric & {key:string})[]}; cover?: ArchiveMedia}>('/api/local/historical-campaigns/' + path,{
      ...this.auth(this.session.getToken() ?? ''),params:{portalPalette:draft ? 'draft' : 'saved',colorOnly:'1'},
    });
  }
  save(value: PortalSettings, token: string) {
    return this.http.patch<PortalSettings>(this.endpoint + '/settings/draft',value,this.auth(token))
      .pipe(tap(settings => this.draftChanges.next(settings)));
  }
  editArchiveMetadata(token: string, commands: {id:string;revision:number;fields?:Record<string,string>;organizationId?:string}[]) {
    return this.http.patch<{rows:{id:string;revision:number;hasCardImage?:boolean;metadata?:{organizer?:{manualValue?:string;sourceValue?:string}}}[]}>(
      '/api/local/historical-campaigns',{commands},this.auth(token));
  }
  archiveCatalog(token: string) {
    type CatalogValue = {manualValue?: string; sourceValue?: string};
    return this.http.get<{rows:Array<{
      id:string; revision:number; preferredPreviewId?:string|null; batchPreviewId?:string|null; archiveId?:string|null;
      originalUrl?:string; localCoverHandle?:string; localCoverUrl?:string; supporters?:PortalHistoricalMetric|null;
      preparation?:boolean; hasCardImage?:boolean; privateMediaBlockers?:number; launchCandidate?:boolean;
      raised?:PortalHistoricalMetric|null; target?:PortalHistoricalMetric|null; verified?:boolean; conflict?:boolean;
      metadata:{title:CatalogValue; summary?:CatalogValue; manager?:CatalogValue; location?:CatalogValue; category?:CatalogValue; organizer?:CatalogValue};
    }>}>(
      this.endpoint, this.auth(token));
  }
  private auth(token: string) { return {headers:{Authorization:'Bearer ' + token}}; }
}

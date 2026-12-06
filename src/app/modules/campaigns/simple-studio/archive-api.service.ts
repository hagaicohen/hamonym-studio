import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import type { HistoricalHeroFacts } from './historical-hero-facts';
import { of, tap } from 'rxjs';
import { HistoricalCatalogCache } from '../../platform/pages/platform-campaigns-page/historical-catalog-cache.service';

export type ArchiveStatus = 'draft' | 'published' | 'hidden';
export interface ArchiveOrganization { role: string; display_name_snapshot: string; organization_id: string; approved_link_snapshot: string | null; }
export interface ArchiveMedia { role: string; ordinal: number; url: string; organizationId?: string | null; alt?: string | null; }
export interface ConvertedArchivePreview {
  reviewStatus: 'pending' | 'approved';
  partners?: {handle: string; name: string}[];
  historicalDonors?: { displayName: string; amount: string | null; currency: string | null }[];
  historicalSupportAmounts?: number[];
  sharedHistoricalPresentation?: boolean;
  historicalR7Defaults?: boolean;
  summaryTitleOnly?: boolean;
  useSharedRewardsShortcut?: boolean;
  compactHistoricalControls?: boolean;
  attachCatalogToHero?: boolean;
  historicalReview?: { target: string | null; raised: string | null; supporters: string | null; endDate: string | null; catalogRaised: string | null };
  approvedEmbeds?: Record<string, string>;
  unified?: true;
  referenceMedia?: Record<string, string>;
  rewards?: { id: string; name: string; description?: string; amount?: number; image?: string }[];
  replacesStoryBlockIds?: string[];
  documentedMetrics?: boolean;
  donationStyle?: Record<string, unknown>;
  bindings: Record<string, { role: string; ordinal: number; reviewStatus: 'approved' | 'pending'; reviewedForPrivatePreview?: boolean }>;
  document: {
    management?: Record<string, unknown>;
    template: ArchiveDetail['presentation']['template'];
    theme: Record<string, unknown>;
    visible: Record<string, boolean>;
    deviceVisibility?: Record<string, string>;
    sectionOrder?: Record<string, string[]>;
    content: Record<string, Record<string, unknown>>;
  };
}
export interface ArchiveDetail {
  portalAccent?: string;
  historicalStoryMedia?: Record<string, {
    width?: number | null; height?: number | null; align?: string | null; support?: boolean; side?: boolean;
  }>;
  kind: 'archive';
  status: 'ended';
  title: string;
  excerpt: string | null;
  canonical: string | null;
  approvedMetrics: {
    animate: boolean;
    values: { key: string; unit: string; currency: string | null; value: string }[];
    progress: number | null; progressExact: string | null;
    sourceProgress?: string | number | null;
    fill: number | null;
  };
  privateAcceptanceMetrics?: ArchiveDetail['approvedMetrics'] & { sources: Record<string,string> };
  historicalHeroFacts?: HistoricalHeroFacts;
  localApprovedRevision?: string;
  localReview?: {
    organization: string;
    template: ArchiveDetail['presentation']['template'];
    metrics: ArchiveDetail['approvedMetrics'];
    metricsPending?: boolean;
    metricNotes: string;
    media: ArchiveMedia[];
    videoUrl: string | null;
  };
  organizations: ArchiveOrganization[];
  convertedPreview?: ConvertedArchivePreview;
  presentation: {
    template: 'nature' | 'panorama' | 'slider' | 'donation'; content: { hero: { subtitle: string }; story: { blocks: { value: string }[] } };
    media: ArchiveMedia[]; privateMedia?: ArchiveMedia[];
  };
}

export interface ArchiveAdminRow {
  id: string; locale: string; slug: string; status: ArchiveStatus;
  featured_rank: number | null; title: string; excerpt: string | null;
}
export interface ArchiveAdminDetail {
  campaign: ArchiveAdminRow & { version: string; draft_revision_id: string; published_revision_id: string | null };
  draft: { id: string; title: string; excerpt: string | null; document: Record<string, unknown> };
  sources?: { id: string; fingerprint: string; evidence: Record<string, unknown> }[];
}
export interface ArchiveMutationResult {
  id: string; status?: ArchiveStatus; version: string;
  draftRevisionId: string; publishedRevisionId?: string | null;
}
export interface ArchiveMediaDecision {
  handle: string; source: string; assetRef: string | null; decision: 'approved' | 'denied'; evidence: string;
}
export interface ArchiveDraftVersion {
  id: string; title?: string; version: string; draftRevisionId: string; archiveDocumentFormat: 1 | 2;
  documentFormatVersion?: number; document?: unknown; privateMedia?: ArchiveMediaDecision[];
}
interface Command { expectedVersion: string; reason: string; }
interface ArchiveCommands {
  content: { title?: string; excerpt?: string; document?: Record<string, unknown>; seo?: { title?: string; description?: string }; startsOn?: string | null; endsOn?: string | null };
  categories: { categoryKeys: string[]; primaryKey?: string | null };
  organization: { organizationId?: string | null; organizationName?: string; role?: string; items?: { organizationId?: string | null; organizationName?: string; approvedLink?: string }[] };
  media: { items: { role: string; assetRef?: string; organizationId?: string; alt?: string; rightsStatus: 'pending' | 'approved' | 'rejected' }[] };
  'metrics/review': { metricKey: string; unit: string; currency?: string | null; value?: string; sourceId?: string; reviewState: string };
  restore: { revisionId: string }; publish: { revisionId: string }; hide: object; featured: { rank: number | null };
}

@Injectable({ providedIn: 'root' })
export class ArchiveApiService {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(HistoricalCatalogCache);
  private readonly admin = environment.apiUrl + '/api/platform/archive/campaigns';
  private readonly drafts = environment.apiUrl + '/api/platform/archive/v2/campaigns';
  private readonly public = environment.apiUrl + '/api/archive/campaigns';

  readPublic(locale: string, slug: string) {
    return this.http.get<ArchiveDetail>(this.public + '/' + encodeURIComponent(locale) + '/' + encodeURIComponent(slug));
  }
  list(filters: Record<string, string> = {}) {
    return this.http.get<{ items: ArchiveAdminRow[]; page: number; hasMore: boolean }>(this.admin, { params: new HttpParams({ fromObject: filters }) });
  }
  detail(id: string, includeSources = false) {
    return this.http.get<ArchiveAdminDetail>(this.admin + '/' + encodeURIComponent(id) + (includeSources ? '/sources' : ''));
  }
  readV2Draft(id: string) {
    return this.http.get<ArchiveDraftVersion>(this.drafts + '/' + encodeURIComponent(id) + '/draft', {
      headers: { Authorization: 'Bearer ' + localStorage.getItem('token') },
    });
  }
  writeV2Draft(id: string, body: unknown, key: string, mediaOnly: boolean) {
    return this.http.request<ArchiveDraftVersion>(mediaOnly ? 'PATCH' : 'PUT',
      this.drafts + '/' + encodeURIComponent(id) + '/draft' + (mediaOnly ? '/media' : ''), {
        body, headers: { Authorization: 'Bearer ' + localStorage.getItem('token'), 'Idempotency-Key': key },
      });
  }
  uploadPrivateDraftMedia(id: string, revisionId: string, row: ArchiveMediaDecision, sha256: string, file: File) {
    return this.http.post<{assetRef:string}>(this.drafts + '/' + encodeURIComponent(id) + '/draft/media-object', file, {
      params: {revisionId, handle:row.handle, source:row.source, sha256},
      headers: { Authorization: 'Bearer ' + localStorage.getItem('token'),
        'Content-Type':'application/octet-stream', 'X-Archive-Rights-Evidence':encodeURIComponent(row.evidence) },
    });
  }
  preview(id: string, revisionId?: string, variant?: string, reusePrivateDraft = false) {
    const token = localStorage.getItem('token');
    const headers = token ? { Authorization: 'Bearer ' + token } : undefined;
    const query = new URLSearchParams(location.search);
    const palette = query.get('portalPalette');
    let localParams = new HttpParams();
    if (palette === 'draft' || palette === 'saved') localParams = localParams.set('portalPalette',palette);
    const readLocal = (path: string, params: HttpParams) => {
      if (reusePrivateDraft && token && palette === 'draft' && !revisionId) {
        return this.cache.load<ArchiveDetail>(path + '?' + params.toString());
      }
      return this.http.get<ArchiveDetail>(path,{headers,params});
    };
    if (variant === 'hist10a' && !environment.production && location.origin === 'http://localhost:4200' &&
        /^[a-f0-9-]{36}$/.test(id) && query.get('launch') === '1') {
      return readLocal('/api/local/historical-campaigns/' + id + '/launch-preview',
        revisionId ? localParams.set('revisionId',revisionId) : localParams);
    }
    if (variant === 'hist10a' && !environment.production && location.origin === 'http://localhost:4200' && /^local-\d+(?:-r[234567]|-sample|-related|-batch|-template|-template-r2)?$/.test(id)) {
      return readLocal('/api/local/historical-campaigns/' + id + '/preview',localParams);
    }
    let params = revisionId ? new HttpParams().set('revisionId', revisionId) : new HttpParams();
    if (variant === 'hist07' || variant === 'hist10a') params = params.set('variant', variant);
    return this.http.get<ArchiveDetail>(this.admin + '/' + encodeURIComponent(id) + '/preview', { headers, params });
  }
  saveLocalBatch(id: string, revision: string, document: ConvertedArchivePreview['document']) {
    if (environment.production || location.origin !== 'http://localhost:4200' || !/^local-\d+-(?:batch|template(?:-r2)?)$/.test(id)) {
      throw new Error('Local Archive V2 draft required');
    }
    const token = localStorage.getItem('token');
    return this.http.patch<{revision: string}>('/api/local/historical-campaigns/' + id + '/preview',
      {revision, document}, {headers:token ? {Authorization:'Bearer ' + token} : undefined}).pipe(
      tap(() => this.cache.invalidateCatalogue()),
    );
  }
  localHistoricalHeroFacts(id: string) {
    const token = localStorage.getItem('token');
    if (environment.production || location.origin !== 'http://localhost:4200' || !token || (id.startsWith('local-') && !/^local-\d+-(?:r[567]|sample)$/.test(id))) return of(null);
    return this.http.get<HistoricalHeroFacts>(
      '/api/local/historical-campaigns/' + encodeURIComponent(id) + '/hero',
      { headers: { Authorization: 'Bearer ' + token } },
    );
  }
  previewMedia(id: string, asset: ArchiveMedia) {
    const onLocalReview = !environment.production && location.origin === 'http://localhost:4200';
    const local = onLocalReview && /^local-(\d+)(?:-r[234567]|-sample|-related|-batch|-template|-template-r2)?$/.exec(id);
    const localAsset = /^\/api\/local\/historical-campaigns\/local-(\d+)-(r[4567]|sample)\/media\/[a-f0-9]{64}\.(?:jpg|png|webp|mp4|webm)$/.exec(asset.url);
    const approvedLaunchAsset = onLocalReview && localAsset?.[2] === 'r7' &&
      /^[a-f0-9-]{36}$/.test(id) && new URLSearchParams(location.search).get('launch') === '1' &&
      localAsset !== null;
    if (approvedLaunchAsset || (local && localAsset && local[1] === localAsset[1])) {
      const token = localStorage.getItem('token');
      return this.http.get(asset.url, { headers: token ? { Authorization: 'Bearer ' + token } : undefined, responseType: 'blob' });
    }
    const mediaId = local ? /^\/api\/platform\/archive\/campaigns\/([a-f0-9-]{36})\/preview\//.exec(asset.url)?.[1] : id;
    const prefix = '/api/platform/archive/campaigns/' + encodeURIComponent(mediaId ?? '') + '/preview/';
    if (!asset.url.startsWith(prefix) ||
      !/^[a-f0-9-]{36}\/(?:media|v2-media)\/(hero|logo|gallery|video|partner_logo)\/\d{1,5}$/.test(asset.url.slice(prefix.length))) {
      throw new Error('Invalid archive media path');
    }
    const token = localStorage.getItem('token');
    return this.http.get(environment.apiUrl + asset.url, {
      headers: token ? { Authorization: 'Bearer ' + token } : undefined,
      responseType: 'blob',
    });
  }

  create(data: { locale: string; slug: string; title: string; reason: string }) {
    return this.http.post<ArchiveMutationResult>(this.admin, data);
  }
  change<K extends keyof ArchiveCommands>(id: string, action: K, data: Command & ArchiveCommands[K]) {
    const url = this.admin + '/' + encodeURIComponent(id) + '/' + action;
    if (action === 'featured') return this.http.put<ArchiveMutationResult>(url, data);
    if (action === 'content' || action === 'categories' || action === 'organization' || action === 'media') {
      return this.http.patch<ArchiveMutationResult>(url, data);
    }
    return this.http.post<ArchiveMutationResult>(url, data);
  }
}

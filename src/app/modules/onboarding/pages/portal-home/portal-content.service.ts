import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ImageProcessorService } from '../../../campaigns/simple-studio/vendor-v462/media/image-processor.service';
import type { StoryNode } from '../../../campaigns/simple-studio/vendor-v462/public-page/parts/story-node';
import { AuthService } from '../../../../core/services/auth.service';

import { isPortalContentExpired } from './portal-content-card.cjs';
import type { ContentCardCopy } from './portal-content-card.cjs';

export const CONTENT_ICONS = {
  megaphone:'מגפון',volume:'רמקול',bell:'פעמון',newspaper:'עיתון',message:'הודעה',info:'מידע',
} as const;
export type ContentIcon = keyof typeof CONTENT_ICONS;
export interface ContentIconSettings { icon?:ContentIcon|null; iconTone?:string|null; }
export const CONTENT_ICON_TONES = [
  {value:null,label:'צבע הפורטל'}, {value:'dark',label:'אפור כהה'}, {value:'green',label:'ירוק כהה'},
  {value:'#5239ba',label:'סגול'}, {value:'#246f65',label:'טורקיז כהה'}, {value:'#315679',label:'כחול'},
  {value:'#8a4461',label:'יין'}, {value:'#82420f',label:'חום'}, {value:'#374151',label:'אפור פחם'},
] as const;
export function contentIconColor(tone:string|null|undefined, accent:string) {
  return tone === 'dark' ? '#374151' : tone === 'green' ? '#23624e' :
    CONTENT_ICON_TONES.some(item=>item.value===tone) && tone ? tone : accent;
}

export const CONTENT_TYPES = {announcement:'הודעה',post:'פוסט',article:'מאמר',success:'סיפור הצלחה'} as const;
export const BLOCK_TYPES = {text:'טקסט עשיר',heading:'כותרת',image:'תמונה',gallery:'גלריה',video:'וידאו',link:'קישור / כפתור',divider:'מפריד',split:'תמונה לצד טקסט'} as const;
export type ContentType = keyof typeof CONTENT_TYPES;
export interface ContentBlock {
  id:string; type:keyof typeof BLOCK_TYPES; text:string; url:string; alt:string; images:string[];
}
export interface ContentCard extends ContentIconSettings {
  contentId?:string; showInStrip?:boolean; expiresOn?:string;
  slug:string; type:ContentType; title:string; summary:string; cover:string; coverAlt:string;
  showOnHome:boolean; pinned:boolean; sortOrder:number; intendedDate:string; publishedAt?:string; createdAt?:string; updatedAt?:string;
}
export function portalContentKey(card: ContentCard): string { return card.contentId ?? card.slug; }

export function orderPortalContent<T extends ContentCard>(
  rows: readonly T[], section: {contentTypes?:ContentType[];contentSort?:'manual'|'date'|'pinned'}, now = Date.now(),
): T[] {
  const unique = [...new Map(rows.map(row=>[row.slug,row])).values()];
  const order = section.contentSort ?? 'pinned';
  const date = (card:ContentCard) => card.publishedAt ?? card.createdAt ?? card.updatedAt ?? '';
  return unique.filter(card => card.title.trim() && card.showOnHome && !isPortalContentExpired(card.expiresOn,now) &&
    (!section.contentTypes || section.contentTypes.includes(card.type))).sort((a,b) => {
    const pinned = order === 'pinned' ? Number(b.pinned)-Number(a.pinned) : 0;
    const chronological = date(a).localeCompare(date(b));
    const primary = order === 'date' ? -chronological : order === 'manual' ? a.sortOrder-b.sortOrder : chronological;
    return pinned || primary || chronological || a.slug.localeCompare(b.slug);
  });
}
export interface ContentDocument extends ContentCard {
  blocks:ContentBlock[]; storyNodes?:StoryNode[]; campaign:{source:'active'|'historical'; id:string}|null;
}
export interface ContentRow {
  id:string; revision:number; draft:ContentDocument; public:ContentDocument|null; archived:boolean; createdAt?:string; updatedAt:string;
}

export const CONTENT_API = '/api/local/historical-campaigns/portal/content';

@Injectable({providedIn:'root'})
export class PortalContentService {
  private readonly http = inject(HttpClient);
  private readonly processor = inject(ImageProcessorService);
  private readonly auth = inject(AuthService);
  readonly rows = signal<ContentRow[]>([]);
  readonly editorDirty = signal(false);
  saveOpenEditor?: () => Promise<boolean>;
  readonly preventEditorExit = signal(false);
  readonly editing = signal<ContentDocument|null>(null);
  readonly editingId = signal<string|undefined>(undefined);
  readonly publicationEnabled = signal(false);
  private pending?: Promise<void>;
  private owner?: string;
  private readonly removedIds = new Set<string>();
  private readonly images = new Map<string, Promise<string>>();

  private headers() {
    const token = this.auth.getToken() ?? '';
    if (this.owner !== token) {
      this.owner = token;
      this.images.forEach(result => void result.then(url => URL.revokeObjectURL(url)).catch(() => {}));
      this.images.clear();
      this.removedIds.clear();
      this.rows.set([]);
      this.editing.set(null);
      this.editingId.set(undefined);
      this.publicationEnabled.set(false);
    }
    return new HttpHeaders({Authorization:'Bearer ' + token});
  }

  load() {
    const headers = this.headers();
    const owner = this.owner;
    return this.pending ??= firstValueFrom(this.http.get<{rows:ContentRow[];publicationEnabled:boolean}>(CONTENT_API+'/admin',{headers}))
      .then(data => {
        if (this.auth.getToken() !== owner) return;
        if (!Array.isArray(data?.rows)) throw new Error("Invalid portal content response");
        this.rows.set(data.rows.filter(row=>!this.removedIds.has(row.id)));
        this.publicationEnabled.set(data.publicationEnabled);
      }).finally(() => { this.pending = undefined; });
  }
  async save(action:string, row:ContentRow|undefined, document:ContentDocument, confirmed = false) {
    const headers = this.headers();
    const result = await firstValueFrom(this.http.post<ContentRow>(CONTENT_API+'/admin',{
      action,id:row?.id,revision:row?.revision ?? 0,document,confirmed,
    },{headers}));
    this.rows.update(rows => [...rows.filter(item => item.id !== result.id),result]);
    return result;
  }
  async updateVisibility(row:ContentRow, change: {showOnHome?:boolean;showInStrip?:boolean}) {
    const headers = this.headers();
    const result = await firstValueFrom(this.http.post<ContentRow>(CONTENT_API+'/admin',{
      action:'visibility',id:row.id,revision:row.revision,...change,
    },{headers}));
    this.rows.update(rows=>rows.map(item=>item.id === result.id ? result : item));
  }
  async remove(row:ContentRow) {
    const headers = this.headers();
    const owner = this.owner;
    await firstValueFrom(this.http.post(CONTENT_API+'/admin',{
      action:'delete',id:row.id,revision:row.revision,confirmed:true,
    },{headers}));
    if (owner !== this.owner) return;
    this.removedIds.add(row.id);
    this.rows.update(rows=>rows.filter(item=>item.id !== row.id));
  }
  async upload(file:File, kind:'story'|'card'='story') {
    const headers = this.headers();
    const image = await this.processor.process(file,kind);
    return firstValueFrom(this.http.post<{asset:string}>(CONTENT_API+'/admin/media',image,{headers}));
  }
  adminImage(ref:string) {
    const headers = this.headers();
    const cached = this.images.get(ref);
    if (cached) return cached;
    const request = firstValueFrom(this.http.get(CONTENT_API+'/admin/media/'+ref,{headers,responseType:'blob'}))
      .then(blob => URL.createObjectURL(blob)).catch(error => { this.images.delete(ref); throw error; });
    this.images.set(ref,request);
    return request;
  }
  publicList() { return this.http.get<(ContentCard & ContentCardCopy)[]>(CONTENT_API+'/public'); }
  publicDetail(slug:string) { return this.http.get<ContentDocument>(CONTENT_API+'/public/'+encodeURIComponent(slug)); }
}

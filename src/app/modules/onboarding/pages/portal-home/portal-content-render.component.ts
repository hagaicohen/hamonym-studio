import { parseFragment } from 'parse5';
import { AsyncPipe } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { PortalSettingsService, PORTAL_PALETTE } from './portal-settings.service';
import { projectContentCard } from './portal-content-card.cjs';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { resolveVideoSource } from '../../../campaigns/simple-studio/vendor-v462/media/video-source';
import { PortalStoryViewComponent } from './portal-story-view.component';
import { PUBLIC_ARCHIVE_CARDS } from './portal-public-archive';
import { CONTENT_API, CONTENT_TYPES, ContentDocument, PortalContentService, contentIconColor } from './portal-content.service';

@Component({
  selector:'app-portal-content-image',standalone:true,imports:[AsyncPipe],
  template:`@if (source() | async; as url) { <img [src]="url" [alt]="alt()" loading="lazy" decoding="async"> }`,
  styles:[':host{display:block;aspect-ratio:16/9} img{display:block;width:100%;height:100%;object-fit:contain}'],
})
export class PortalContentImageComponent {
  private readonly store = inject(PortalContentService);
  readonly ref = input.required<string>();
  readonly alt = input('');
  readonly preview = input(false);
  readonly source = computed(() => {
    const ref = this.ref();
    return Promise.resolve(!ref ? '' : this.preview() ? this.store.adminImage(ref) : CONTENT_API+'/public/media/'+ref).catch(()=>'');
  });
}

@Component({
  selector:'app-portal-content-render', standalone:true, imports:[PortalContentImageComponent,PortalStoryViewComponent,HmIconComponent,RouterLink],
  templateUrl:'./portal-content-render.component.html',styleUrl:'./portal-content.css',
})
export class PortalContentRenderComponent {
  private readonly sanitizer = inject(DomSanitizer);
  readonly document = input.required<ContentDocument>();
  readonly preview = input(false);
  readonly types = CONTENT_TYPES;
  readonly accent = input<string>(PORTAL_PALETTE[0]);
  readonly iconColor = contentIconColor;
  readonly copy = computed(() => projectContentCard(this.document(),parseFragment));
  readonly shareStatus = signal('');
  async share() {
    if (this.preview()) return;
    const url = new URL('/news/'+encodeURIComponent(this.document().slug),globalThis.location.origin).href;
    try {
      if (navigator.share) await navigator.share({title:this.copy().cardTitle,url});
      else {
        await navigator.clipboard.writeText(url);
        this.shareStatus.set('הקישור הועתק');
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) this.shareStatus.set(url);
    }
  }
  readonly players = signal<Record<string,{source:string;url:SafeResourceUrl}>>({});
  player(id:string,source:string) {
    const player = this.players()[id];
    return player?.source === source ? player.url : undefined;
  }
  play(id:string,source:string) {
    const video = resolveVideoSource(source);
    if (!video || video.kind === 'file') return;
    this.players.update(players => ({...players,[id]:{source,url:this.sanitizer.bypassSecurityTrustResourceUrl(video.embedUrl)}}));
  }
  archivePath(id:string) { return PUBLIC_ARCHIVE_CARDS.find(row => row.id === id)?.storyPath ?? null; }
  link(source:string) {
    try {
      const url = new URL(source);
      return ['http:','https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  }
}

@Component({
  standalone:true,imports:[PortalContentRenderComponent,RouterLink],
  template:`@if (doc(); as selected) { <app-portal-content-render [document]="selected" [accent]="accent()" /> }
    @else { <section dir="rtl"><a routerLink="/">לדף הבית</a><p role="status">{{failed() ? 'הפרסום אינו זמין.' : 'טוען פרסום…'}}</p></section> }`,
})
export class PortalContentPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly store = inject(PortalContentService);
  private readonly portal = inject(PortalSettingsService);
  readonly accent = signal<string>(PORTAL_PALETTE[0]);
  readonly doc = signal<ContentDocument|null>(null);
  readonly failed = signal(false);
  ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('slug');
    if (!slug) return;
    this.portal.publicSettings().subscribe({next:settings=>this.accent.set(settings.defaultAccent),error:()=>{}});
    this.store.publicDetail(slug).subscribe({next:doc => this.doc.set(doc),error:() => this.failed.set(true)});
  }
}

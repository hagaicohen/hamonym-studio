import { AfterViewInit, Component, DestroyRef, ElementRef, SecurityContext, ViewEncapsulation, computed, effect, forwardRef, inject, input, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ARCHIVE_READ_ONLY, archiveCapabilities } from '../../../campaigns/simple-studio/archive-capabilities';
import { PublicPartsService } from '../../../campaigns/simple-studio/vendor-v462/public-page/parts/public-parts.service';
import { STORY_SLIDES_ROOT, StorySlidesService } from '../../../campaigns/simple-studio/vendor-v462/public-page/parts/story-slides.service';
import { StoryPartComponent } from '../../../campaigns/simple-studio/vendor-v462/public-page/parts/story-part.component';
import { StoryNode } from '../../../campaigns/simple-studio/vendor-v462/public-page/parts/story-node';
import { resolveVideoSource } from '../../../campaigns/simple-studio/vendor-v462/media/video-source';
import { CONTENT_API, PortalContentService } from './portal-content.service';
import { isContentAsset, storyAssetRefs } from './portal-story-editor.component';

@Component({
  selector:'app-portal-story-view',
  standalone:true,imports:[StoryPartComponent],
  encapsulation:ViewEncapsulation.ShadowDom,
  providers:[
    {provide:PublicPartsService,useExisting:forwardRef(()=>PortalStoryViewComponent)},
    {provide:ARCHIVE_READ_ONLY,useValue:archiveCapabilities(new Set(['story']),'desktop',()=>{})},
    StorySlidesService,
    {provide:STORY_SLIDES_ROOT,useFactory:()=>{
      const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
      return ()=>host.shadowRoot ?? host;
    }},
  ],
  template:`<link rel="stylesheet" href="/simple-studio/v462/assets/legacy/original-styles.css">
    @if (ready()) { <section ham-story-part (click)="onClick($event)"></section> }`,
  styles:[`:host{display:block;min-width:0} section{padding:0!important;margin:0!important}`],
})
export class PortalStoryViewComponent implements AfterViewInit {
  readonly nodes = input.required<StoryNode[]>();
  readonly preview = input(false);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroy = inject(DestroyRef);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly media = inject(PortalContentService);
  private readonly slides = inject(StorySlidesService);
  private readonly assets = signal<Record<string,string>>({});
  private readonly mobile = signal(false);
  readonly ready = signal(false);
  readonly layout = {storyArticle:false};
  readonly page = null;
  private readonly render = computed(()=>({blocks:this.nodes(),assets:this.assets(),device:this.mobile()}));
  private sequence = 0;
  private last?: ReturnType<typeof this.render>;
  get revision() {
    const render = this.render();
    if (render !== this.last) { this.last = render; this.sequence++; }
    return this.sequence;
  }
  get campaign() { return {content:{story:{blocks:this.nodes()}},theme:{primary:'var(--primary,#5239ba)'}}; }
  get hooks() { return undefined; }
  device() { return this.mobile() ? 'mobile' : 'desktop'; }
  partClass(_id:string,cls:string) { return cls; }
  safe(html:unknown) { return this.sanitizer.sanitize(SecurityContext.HTML,String(html ?? '')) ?? ''; }
  storyUrl(value:unknown) {
    if (isContentAsset(value)) return this.preview() ? this.assets()[value] ?? '' : CONTENT_API+'/public/media/'+value;
    const source = resolveVideoSource(value);
    return source && source.kind !== 'file' ? source.url : '';
  }
  constructor() {
    effect(onCleanup=>{
      const nodes = this.nodes();
      const isPrivate = this.preview();
      let current = true;
      onCleanup(()=>{current=false;});
      if (isPrivate) void Promise.allSettled(storyAssetRefs(nodes).map(async ref=>[ref,await this.media.adminImage(ref)] as const))
        .then(entries => {
          if (current) this.assets.set(Object.fromEntries(entries.flatMap(entry=>entry.status==='fulfilled' ? [entry.value] : [])));
        });
    });
    effect(onCleanup=>{
      this.render();
      const frame = requestAnimationFrame(()=>this.slides.init());
      onCleanup(()=>cancelAnimationFrame(frame));
    });
  }
  ngAfterViewInit() {
    const host = this.el.nativeElement;
    const observer = new ResizeObserver(entries=>this.mobile.set(entries[0].contentRect.width < 650));
    observer.observe(host);
    this.destroy.onDestroy(()=>observer.disconnect());
    queueMicrotask(()=>this.ready.set(true));
  }
  onClick(event:Event) {
    const button = (event.target as Element).closest<HTMLElement>('[data-sb-slide]');
    const gallery = button?.closest<HTMLElement>('[data-sb-slideshow]');
    if (gallery) this.slides.step(gallery,button?.dataset['sbSlide']==='prev' ? -1 : 1);
  }
}

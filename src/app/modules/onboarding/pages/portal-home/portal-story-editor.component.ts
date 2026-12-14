import { AfterViewInit, Component, ElementRef, Injector, SecurityContext, ViewEncapsulation, forwardRef, inject, input, output } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { StoryBuilderComponent } from '../../../campaigns/simple-studio/vendor-v462/story-builder/story-builder.component';
import { STORY_BUILDER_DOCUMENT, StoryBuilderDocumentAdapter, StoryBuilderService } from '../../../campaigns/simple-studio/vendor-v462/story-builder/story-builder.service';
import { sbFind, sbNew, sbId } from '../../../campaigns/simple-studio/vendor-v462/story-builder/story-render';
import { storyInline, StoryNode } from '../../../campaigns/simple-studio/vendor-v462/public-page/parts/story-node';
import { STORY_SLIDES_ROOT, StorySlidesService } from '../../../campaigns/simple-studio/vendor-v462/public-page/parts/story-slides.service';
import { ContentBlock, PortalContentService } from './portal-content.service';

export const isContentAsset = (ref: unknown): ref is string => typeof ref === 'string' && /^[a-f0-9]{64}\.(?:png|webp|jpg)$/.test(ref);

export function contentStory(blocks: ContentBlock[]): StoryNode[] {
  const escapeText = (value:string) => value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return blocks.map(block => {
    const {id,type,text,url,images,alt} = block;
    switch (type) {
      case 'heading': return {id,type:'text',value:'<h2>'+escapeText(text)+'</h2>'};
      case 'link': return {id,type:'text',value:'<p><a href="'+escapeText(url).replace(/"/g,'&quot;')+'">'+escapeText(text || url)+'</a></p>'};
      case 'image': return {id,type,value:images[0] ?? '',alt};
      case 'gallery': return {id,type,images,alt,galleryStyle:'grid'};
      case 'video': return {id,type,value:url};
      case 'split': return {id,type:'container',layout:'2',mobileLayout:'stack',children:[
        {id:sbId(),type:'image',value:images[0] ?? '',alt},{id:sbId(),type:'text',value:text},
      ]};
      case 'divider': return {id,type};
      case 'text': return {id,type,value:text};
    }
  });
}

export function storyAssetRefs(nodes: StoryNode[]): string[] {
  return [...new Set(nodes.flatMap(node => [
    ...(node['type'] === 'image' ? [node['value']] : []),
    ...(node['images'] ?? []),
    ...storyAssetRefs(node['children'] ?? []),
    ...(node['sections'] ?? []).flatMap((section: {blocks?:StoryNode[]}) => storyAssetRefs(section.blocks ?? [])),
  ]).filter(isContentAsset))];
}

export function resolveStoryAssets(nodes: StoryNode[], resolve: (ref:string)=>string, sanitize:(html:string)=>string): StoryNode[] {
  return nodes.map(node => ({
    ...node,
    ...(node['type'] === 'text' && typeof node['value'] === 'string' && node['value'].startsWith('<') ? {value:sanitize(node['value'])} : {}),
    ...(isContentAsset(node['value']) ? {value:resolve(node['value'])} : {}),
    ...(node['images'] ? {images:node['images'].map((ref:unknown) => isContentAsset(ref) ? resolve(ref) : '')} : {}),
    ...(node['children'] ? {children:resolveStoryAssets(node['children'],resolve,sanitize)} : {}),
    ...(node['sections'] ? {sections:node['sections'].map((section:{blocks:StoryNode[]}) => ({
      ...section,blocks:resolveStoryAssets(section.blocks ?? [],resolve,sanitize),
    }))} : {}),
  }));
}

@Component({
  host: { 'class': 'admin-mobile-optin' },
  styleUrls: ['../../../platform/styles/admin-mobile.css'],
  selector:'app-portal-story-editor',
  standalone:true,
  imports:[StoryBuilderComponent],
  encapsulation:ViewEncapsulation.ShadowDom,
  providers:[
    StoryBuilderService,StorySlidesService,
    {provide:STORY_SLIDES_ROOT,useFactory:()=>{
      const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
      return ()=>host.shadowRoot ?? host;
    }},
    {provide:STORY_BUILDER_DOCUMENT,useExisting:forwardRef(()=>PortalStoryEditorComponent)},
  ],
  template:`<link rel="stylesheet" href="/simple-studio/v462/assets/legacy/original-styles.css">
    <div ham-story-builder id="storyBuilder" class="sb-overlay" backLabel="חזרה לעריכת הפרסום" (click)="galleryClick($event)"></div>`,
  styles:[`:host{display:block;min-width:0} #storyBuilder.sb-overlay.open{
    position:relative!important;inset:auto!important;z-index:auto!important;min-height:620px;height:min(78vh,900px);border-radius:8px;overflow:hidden
  }@media (max-width:768px){:host #storyBuilder.sb-overlay.open{min-height:min(52dvh,420px);height:74dvh}} `],
})
export class PortalStoryEditorComponent implements StoryBuilderDocumentAdapter, AfterViewInit {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly slides = inject(StorySlidesService);
  private readonly media = inject(PortalContentService);
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly nodes = input.required<StoryNode[]>();
  readonly updated = output<StoryNode[]>();
  readonly closed = output<void>();
  readonly message = output<string>();
  current:StoryBuilderDocumentAdapter['current'] = {content:{story:{blocks:[]}},theme:{font:'Heebo'}};
  private engine?: StoryBuilderService;
  private readonly images = new Map<string,string>();
  private undo:string[] = [];
  private redo:string[] = [];

  ngAfterViewInit() {
    queueMicrotask(() => this.connect(this.injector.get(StoryBuilderService)));
  }

  connect(engine: StoryBuilderService) {
    if (this.engine) return;
    this.engine = engine;
    this.current.content.story.blocks = structuredClone(this.nodes());
    engine.attachHost({
      create:sbNew,newId:sbId,find:sbFind,inline:storyInline,migrateLead:()=>{},select:()=>{},
      render:()=>{ if (!engine.isOpen) this.closed.emit(); },renderPreview:()=>{},renderInspector:()=>{},
      toast:message=>this.message.emit(message),
    });
    engine.editDevice = 'desktop';
    engine.openEditor();
    this.syncUndo();
    const refs = storyAssetRefs(this.current.content.story.blocks ?? []);
    void Promise.allSettled(refs.map(async ref => this.images.set(ref,await this.media.adminImage(ref))))
      .then(()=>{ if (engine.isOpen) engine.redraw(); });
  }
  galleryClick(event:Event) {
    const button = (event.target as Element).closest<HTMLElement>('[data-sb-slide]');
    const gallery = button?.closest<HTMLElement>('[data-sb-slideshow]');
    if (gallery) this.slides.step(gallery,button?.dataset['sbSlide']==='prev' ? -1 : 1);
  }
  element(id:string) { return this.elementRef.nativeElement.shadowRoot?.getElementById(id) ?? null; }
  viewNodes(nodes:StoryNode[]) { return resolveStoryAssets(nodes,ref=>this.images.get(ref) ?? '', html=>this.sanitizer.sanitize(SecurityContext.HTML,html) ?? ''); }
  persist() { this.updated.emit(structuredClone(this.current.content.story.blocks ?? [])); }
  snapshot() { this.recordStoryEdit(JSON.stringify(this.current)); }
  recordStoryEdit(before:string) {
    this.undo = [...this.undo.slice(-49),before];
    this.redo = [];
    this.syncUndo();
  }
  restore(direction:'undo'|'redo') {
    const source = direction === 'undo' ? this.undo : this.redo;
    const destination = direction === 'undo' ? this.redo : this.undo;
    const previous = source.pop();
    if (!previous) return false;
    destination.push(JSON.stringify(this.current));
    this.current = JSON.parse(previous);
    return true;
  }
  syncUndo() { this.engine?.availability(this.undo.length > 0,this.redo.length > 0); }
  async upload(files:File[]) {
    const uploaded = await Promise.all(files.map(file=>this.media.upload(file)));
    return Promise.all(uploaded.map(async ({asset}) => {
      this.images.set(asset,await this.media.adminImage(asset));
      return asset;
    }));
  }
}

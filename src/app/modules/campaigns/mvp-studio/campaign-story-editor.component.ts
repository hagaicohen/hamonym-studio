import { AfterViewInit, Component, ElementRef, Injector, ViewEncapsulation, forwardRef, inject, input, output } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { UploadService } from '../../../core/services/upload.service';
import { StoryContent } from '../simple-studio/vendor-v462/story-builder/story-sections';
import { StoryBuilderComponent } from '../simple-studio/vendor-v462/story-builder/story-builder.component';
import { STORY_BUILDER_DOCUMENT, StoryBuilderDocumentAdapter, StoryBuilderService } from '../simple-studio/vendor-v462/story-builder/story-builder.service';
import { sbFind, sbNew, sbId } from '../simple-studio/vendor-v462/story-builder/story-render';
import { storyInline, StoryNode } from '../simple-studio/vendor-v462/public-page/parts/story-node';
import { STORY_SLIDES_ROOT, StorySlidesService } from '../simple-studio/vendor-v462/public-page/parts/story-slides.service';
@Component({
  selector:'ham-campaign-story-editor',
  standalone:true,
  imports:[StoryBuilderComponent],
  host:{'(document:keydown.escape)':'dismiss()'},
  encapsulation:ViewEncapsulation.ShadowDom,
  providers:[
    StoryBuilderService,StorySlidesService,
    {provide:STORY_SLIDES_ROOT,useFactory:()=>{
      const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
      return ()=>host.shadowRoot ?? host;
    }},
    {provide:STORY_BUILDER_DOCUMENT,useExisting:forwardRef(()=>CampaignStoryEditorComponent)},
  ],
  template:`@if (notice) {<div role="status">{{notice}}</div>}<link rel="stylesheet" href="/simple-studio/v462/assets/legacy/original-styles.css">
    <button type="button" class="exit" aria-label="סגירת עורך הסיפור" (click)="dismiss()">×</button>
    <div ham-story-builder id="storyBuilder" class="sb-overlay" backLabel="חזרה לעריכת הקמפיין" (click)="galleryClick($event)"></div>`,
  styles:[`:host{display:block;min-width:0}.exit{display:block;margin-inline-start:auto;width:34px;height:34px;border-radius:50%;border:0;font:24px Arial;cursor:pointer} #storyBuilder.sb-overlay.open{
    position:relative!important;inset:auto!important;z-index:auto!important;min-height:0;height:84dvh;border-radius:8px;overflow:hidden
  }@media (max-width:768px){:host #storyBuilder.sb-overlay.open{min-height:min(52dvh,420px);height:74dvh}} `],
})
export class CampaignStoryEditorComponent implements StoryBuilderDocumentAdapter, AfterViewInit {
  private readonly uploads = inject(UploadService);
  readonly story = input.required<StoryContent>();
  readonly font = input.required<string>();
  readonly updated = output<StoryContent>();
  readonly closed = output<void>();
  notice = '';
  private pending = 0;
  private closing = false;
  private readonly slides = inject(StorySlidesService);
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  current:StoryBuilderDocumentAdapter['current'] = {content:{story:{blocks:[]}},theme:{font:'Heebo'}};
  private engine?: StoryBuilderService;

  private undo:string[] = [];
  private redo:string[] = [];

  ngAfterViewInit() {
    queueMicrotask(() => this.connect(this.injector.get(StoryBuilderService)));
  }

  connect(engine: StoryBuilderService) {
    if (this.engine) return;
    this.engine = engine;
    this.current.content.story = this.story();
    this.current.theme.font = this.font();
    engine.attachHost({
      create:sbNew,newId:sbId,find:sbFind,inline:storyInline,migrateLead:()=>{},select:()=>{},
      render:()=>{ if (!engine.isOpen) this.finish(); },renderPreview:()=>{},renderInspector:()=>{},
      toast:message=>this.notice = message,
    });
    engine.editDevice = 'desktop';
    engine.openEditor();
    this.syncUndo();
  }
  dismiss() { if(this.engine?.isOpen) this.engine.close(); }
  private finish() {
    if (this.pending) { this.closing = true; this.notice = 'ממתינים לסיום ההעלאה'; }
    else this.closed.emit();
  }
  galleryClick(event:Event) {
    const button = (event.target as Element).closest<HTMLElement>('[data-sb-slide]');
    const gallery = button?.closest<HTMLElement>('[data-sb-slideshow]');
    if (gallery) this.slides.step(gallery,button?.dataset['sbSlide']==='prev' ? -1 : 1);
  }
  element(id:string) { return this.elementRef.nativeElement.shadowRoot?.getElementById(id) ?? null; }
  viewNodes(nodes: StoryNode[]) { return structuredClone(nodes); }
  persist() { this.updated.emit(this.current.content.story); }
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
  async upload(files: File[]) {
    this.pending++;
    try {
      return await Promise.all(files.map(file => firstValueFrom(this.uploads.upload(file,'campaigns'))));
    } finally {
      // The builder applies the uploaded URLs in its promise handler.
      setTimeout(() => { if (!--this.pending && this.closing) this.closed.emit(); });
    }
  }
}

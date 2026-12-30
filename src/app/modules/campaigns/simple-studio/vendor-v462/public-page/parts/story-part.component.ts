import { CanvasTextComponent } from '../../preview/canvas-text.component';
import { CANVAS_TEXT_TARGETS, STUDIO_DIRECT_EDIT } from '../../preview/canvas-edit-targets';
import { STUDIO_CANVAS_SELECTION } from '../../preview/canvas-edit-targets';
import { sanitizeStudioRichHtml } from '../../../../../../shared/utils/sanitize-rich-html';
import { ARCHIVE_READ_ONLY } from '../../../archive-capabilities';
import { STUDIO_PUBLIC_ACTIONS } from '../../../studio-public-actions';
import {StoryVideoComponent} from '../../media/story-video.component';
import { activeSections, displayStoryMode, StoryContent, StoryMode, StorySection } from '../../story-builder/story-sections';
import { ChangeDetectionStrategy, Component, Directive, ElementRef, Input, OnChanges, OnDestroy, Output, EventEmitter, TemplateRef, ViewEncapsulation, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { CardData } from '../cards/card-format';
import { PagePart } from './page-part';
import { StorySlidesService } from './story-slides.service';
import { clamp, storyLink, storyColumns, storyDivider, storyEqual, storyFit, storyInline, storyImageSizing, storyRich, storyMarkup, storySpacer, storyVpos } from './story-node';

type Node = CardData;
const fit = storyFit;

/**
 * A text block's own markup (the Story Builder's rich text: the manager's HTML, media refs resolved). It is
 * content, written as the old page markup wrote it (not through Angular's sanitizer, which would change it).
 */
@Directive({ selector: '[hamStoryHtml]', standalone: true })
export class StoryHtmlDirective implements OnChanges {
  private readonly el = inject(ElementRef<HTMLElement>);
  @Input({ required: true }) hamStoryHtml = '';
  ngOnChanges(): void { this.el.nativeElement.innerHTML = sanitizeStudioRichHtml(this.hamStoryHtml); } // legacy-dom-ok: a text block's own HTML (content)
}

/**
 * A gallery of the story (old `sbRenderNode`, type `gallery`): grid, slideshow or carousel. A slideshow and a
 * carousel show one image at a time and its count; the slide is StorySlidesService's (by the block's id), which
 * asks the gallery to show it (`show`) instead of changing its DOM (v4.51).
 */
@Component({
  selector: 'div[ham-story-gallery]',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.class]': '"sb-gallery " + (n["galleryStyle"] || "grid")', '[attr.style]': '"--sb-image-fit:" + fit', '[attr.data-sb-seconds]': 'seconds', '[attr.data-sb-slideshow]': 'slides ? n["id"] : null' },
  template: `@for (u of images; track $index) {<img [attr.class]="slides && $index === index ? 'sb-gallery-active' : ''" [attr.src]="u" [attr.loading]="deferImages ? 'lazy' : null" [attr.alt]="'תמונת גלריה ' + ($index + 1)">} @empty {<div class="sb-empty">הוסיפו תמונות לגלריה</div>}@if (slides && images.length > 1) {<button type="button" class="sb-gallery-nav sb-gallery-prev" data-sb-slide="prev" aria-label="תמונה קודמת">❮</button><button type="button" class="sb-gallery-nav sb-gallery-next" data-sb-slide="next" aria-label="תמונה הבאה">❯</button><span class="sb-gallery-count">{{ index + 1 }} / {{ images.length }}</span>}`
})
export class StoryGalleryComponent extends PagePart implements OnChanges, OnDestroy {
  readonly archive = inject(ARCHIVE_READ_ONLY, { optional: true });
  readonly deferImages = !!this.archive || !!inject(STUDIO_PUBLIC_ACTIONS, { optional: true });
  private readonly slidesService = inject(StorySlidesService);
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
  @Input({ required: true }) n!: Node;
  images: string[] = [];
  fit = 'cover';
  seconds = 3.5;
  slides = false;
  /** The image shown (the markup showed the first; the service shows the gallery's slide). */
  index = 0;

  constructor() { super(); this.slidesService.register(this.host, this); }
  /**
   * v4.53: a page render shows the first image again (a new gallery did); the slideshows' service then shows the
   * slide it keeps (`sbInitSlides`), the carousels' too since v4.55 (known bug 7).
   */
  protected render(): void { this.index = 0; this.ngOnChanges(); }
  ngOnChanges(): void {
    const n = this.n;
    this.images = (n['images'] || []).map((u: unknown) => this.parts.storyUrl(u)).filter((u: string) => u);
    this.fit = fit(n);
    this.seconds = clamp(Number(n['slideSeconds']) || 3.5, 0.5, 30);
    this.slides = n['galleryStyle'] === 'slideshow' || n['galleryStyle'] === 'carousel';
  }
  show(index: number): void { if (this.index === index) return; this.index = index; this.cdr.detectChanges(); }
  ngOnDestroy(): void { this.slidesService.unregister(this.host); }
}

/**
 * The campaign story (old core `renderPreview`, part `story`): its heading and the Story Builder's blocks. On a
 * phone a "menu-only" story gets the core's `menu-only-*` classes (`cls`).
 *
 * v4.51: the blocks are this template's (old `storyRenderPublic` / `sbRenderNode` without editing, written as
 * markup after the heading): text, image, gallery, video, divider, spacer and containers (nested), each with
 * the device's style. Media refs are resolved as the page markup had them (`safe`, `storyUrl`).
 */
@Component({
  selector: 'ham-story-sections-view',
  standalone: true,
  imports: [NgTemplateOutlet],
  encapsulation: ViewEncapsulation.None,
  host: { style: 'display:block; min-width:0' },
  styles: [`
.sb-text-badge{display:inline-grid;place-items:center;width:32px;height:32px;border-radius:50%;background:var(--primary,#246f65);color:#fff;font-weight:700;line-height:1}
.sb-block-link{color:var(--primary,#246f65);text-decoration:underline;text-underline-offset:.18em;overflow-wrap:anywhere}.sb-block-link:focus-visible{outline:2px solid currentColor;outline-offset:3px}
    .ham-story-sections { --story-accent: var(--primary, #287451); min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
    .ham-story-sections :is(h2,h3,button) { overflow-wrap: anywhere; }
    .ham-story-sections h3 { margin: 0 0 8px; }
    .ham-story-sections > .ham-story-continuous { margin-block-end: 14px; }
    .ham-story-panel, .ham-story-fold { border: 1px solid color-mix(in srgb, currentColor 16%, transparent); min-width: 0; }
    .ham-story-panel { border-radius: 10px; padding: 20px; }
    .ham-story-fold { border-radius: 8px; overflow: hidden; }
    .ham-story-fold h3 { margin: 0; }
    .ham-story-fold-content { padding: 4px 16px 16px; }
    .ham-story-tabs { display: flex; gap: 23px; overflow-x: auto; scrollbar-width: thin; margin-block-end: 10px; border-bottom: 1px solid color-mix(in srgb, currentColor 16%, transparent); }
    .ham-story-mobile .ham-story-tabs { gap: 18px; }
    @media (max-width: 600px) { .ham-story-tabs { gap: 18px; } }
    .ham-story-tabs button, .ham-story-fold button { background: transparent; border: 0; color: inherit; font: inherit; text-align: start; cursor: pointer; padding: 8px; }
    .ham-story-tabs button { flex: 0 0 auto; max-inline-size: min(32ch, 85%); padding: 11px 2px 13px; border-bottom: 3px solid transparent; }
    .ham-story-tabs button[aria-selected="true"] { color: var(--story-accent); border-bottom-color: currentColor; font-weight: bold; }
    .ham-story-fold button { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 15px; font-weight: bold; }
    .ham-story-sections :is(button,[role="tabpanel"]):focus-visible { outline: 2px solid var(--story-accent); outline-offset: -2px; }
    .ham-story-sections [hidden] { display: none !important; }
  `],
  template: `@if (sections; as items) {
  <div class="ham-story-sections" dir="rtl" [class.ham-story-mobile]="device === 'mobile'" [attr.data-sections-mode]="mode">
    @if (mode === "tabs" && items.length) {
      <div class="ham-story-tabs" role="tablist" aria-label="מקטעי סיפור" (keydown)="tabKey($event)">
        @for (section of items; track section.id; let index = $index) {
          <button type="button" role="tab" [id]="controlId(index)" [attr.aria-controls]="panelId(index)"
            [attr.aria-selected]="selected === section.id" [tabIndex]="selected === section.id ? 0 : -1"
            (click)="choose(section.id, $event)">{{ section.title }}</button>
        }
      </div>
    }
    @for (section of items; track section.id; let index = $index) {
      @switch (mode) {
        @case ("tabs") {
          <section role="tabpanel" [id]="panelId(index)" [attr.aria-labelledby]="controlId(index)" [hidden]="selected !== section.id" tabindex="0">
            <ng-container *ngTemplateOutlet="content; context: { $implicit: section.blocks }" />
          </section>
        }
        @case ("accordion") {
          <section class="ham-story-fold">
            <h3><button type="button" [id]="controlId(index)" [attr.aria-controls]="panelId(index)"
              [attr.aria-expanded]="expanded.has(section.id)" (click)="toggle(section.id, $event)">
              {{ section.title }} <span aria-hidden="true">{{ expanded.has(section.id) ? "−" : "+" }}</span>
            </button></h3>
            <div class="ham-story-fold-content" [id]="panelId(index)" [hidden]="!expanded.has(section.id)">
              <ng-container *ngTemplateOutlet="content; context: { $implicit: section.blocks }" />
            </div>
          </section>
        }
        @default {
          <section [class.ham-story-panel]="mode === 'panels'" [class.ham-story-continuous]="mode === 'continuous'">
            <h3>@if (editable) {<button type="button" [attr.aria-pressed]="selected === section.id" (click)="choose(section.id, $event)">{{ section.title }}</button>} @else { {{ section.title }} }</h3>
            <ng-container *ngTemplateOutlet="content; context: { $implicit: section.blocks }" />
          </section>
        }
      }
    }
  </div>
}`
})
export class StorySectionsViewComponent implements OnChanges {
  private static nextId = 0;
  private readonly instanceId = ++StorySectionsViewComponent.nextId;
  @Input() sections: StorySection[] | null = null;
  @Input() config: StoryContent = {};
  @Input() content: TemplateRef<unknown> | null = null;
  @Input() device = 'desktop';
  @Input() editable = false;
  @Input() selectedSection?: string;
  @Output() sectionSelected = new EventEmitter<string>();
  private initialized = false;
  mode: StoryMode = 'continuous';
  selected: string | null = null;
  readonly expanded = new Set<string>();

  controlId(index: number): string { return 'story-control-' + this.instanceId + '-' + index; }
  panelId(index: number): string { return 'story-panel-' + this.instanceId + '-' + index; }

  choose(id: string, event?: Event): void {
    event?.stopPropagation();
    this.selected = id;
    this.sectionSelected.emit(id);
  }

  toggle(id: string, event: Event): void {
    this.choose(id, event);
    if (this.expanded.has(id)) this.expanded.delete(id);
    else this.expanded.add(id);
  }

  tabKey(event: KeyboardEvent): void {
    const sections = this.sections;
    if (!sections?.length) return;
    const current = sections.findIndex(section => section.id === this.selected);
    let next: number;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = sections.length - 1; break;
      case 'ArrowLeft': next = (current + 1) % sections.length; break;
      case 'ArrowRight': next = (current + sections.length - 1) % sections.length; break;
      default: return;
    }
    event.preventDefault();
    this.choose(sections[next].id);
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  }

  ngOnChanges(): void {
    const sections = this.sections;
    const mode = displayStoryMode(this.config, this.device);
    const first = sections?.[0]?.id ?? null;
    if (mode !== this.mode || !this.initialized) {
      this.selected = first;
      this.expanded.clear();
      if (first) this.expanded.add(first);
    } else if (!sections?.some(section => section.id === this.selected)) {
      this.selected = first;
    }
    if (this.editable && sections?.some(section => section.id === this.selectedSection)) this.selected = this.selectedSection!;
    for (const id of this.expanded) {
      if (!sections?.some(section => section.id === id)) this.expanded.delete(id);
    }
    this.initialized = !!first;
    this.mode = mode;
  }
}

@Component({
  selector: 'section[ham-story-part]',
  standalone: true,
  imports: [StoryVideoComponent, NgTemplateOutlet, StoryGalleryComponent, StoryHtmlDirective, StorySectionsViewComponent, CanvasTextComponent],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.class]': 'parts.partClass("story", cls)', 'data-part': 'story', '[attr.tabindex]': 'canvasTabIndex' },
  template: `<ng-template #nodes let-list>@for (n of list; track n.type === "sections" ? n.id : $index) {<div [attr.data-studio-item]="directText?.canvasEnabled ? n.id : null" [attr.class]="'story-block ' + (!archiveMedia && n.type === 'image' && n.imageFit === 'fill' ? 'sb-image-stretch' : '')" [attr.data-sb-story-id]="n.id" [attr.style]="inline(n)">@switch (n.type || 'text') {
  @case ('text') {@let html = markup(n.value); @if (link(n.linkUrl); as href) {<a class="sb-block-link" [href]="href">{{ linkLabel(n) }}</a>} @else if (n.presentation === 'badge') {<span class="sb-text-badge" [style.background-color]="parts.campaign.theme?.primary">{{ linkLabel(n) }}</span>} @else if (html) {<div class="sb-rich" [hamStoryHtml]="parts.safe(html)"></div>} @else {<div class="sb-rich">{{ n.value || '' }}</div>}}
  @case ('image') {@if (url(n.value); as src) {<div class="sb-image-frame" [attr.style]="'--image-fit:' + fit(n) + imageSizing(n, true)"><img class="sb-image" [attr.loading]="deferImages ? 'lazy' : null" [attr.style]="'object-fit:' + fit(n) + ';object-position:center ' + vpos(n) + '%' + imageSizing(n, false)" [attr.src]="src" alt="תמונת סיפור"></div>} @else {<div class="sb-empty">בחרו תמונה במאפיינים</div>}}
  @case ('sections') {<ham-story-sections-view [sections]="sectionList(n)" [config]="n" [content]="nodes" [device]="device" />}
  @case ('gallery') {<div ham-story-gallery [n]="n"></div>}
  @case ('video') {<ham-story-video [source]="url(n.value)" [deferFile]="deferImages"
    [archiveMedia]="archiveMedia" [poster]="archiveMedia ? url(n.poster) : ''" />}
  @case ('divider') {<hr class="sb-divider" [attr.style]="divider(n)">}
  @case ('spacer') {<div class="sb-spacer" [attr.style]="'height:' + spacer(n) + 'px'"></div>}
  @case ('container') {<div [attr.class]="'sb-grid cols-' + (n.layout || '2') + ' ' + (equal(n) ? 'sb-equal-height' : '')" [attr.style]="columns(n)">@if (n.children?.length) {<ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" />} @else {<div class="sb-empty">בחרו את הקונטיינר והוסיפו אליו רכיב</div>}</div>}
}</div>}</ng-template>@if (article) {<div class="ham-story-current-tab"><span class="ham-story-tab-label" aria-current="page">הסיפור</span></div>}<div class="story">@if (!sections && s['heading']) {@if (directText?.canEditCanvasText(textTargets.storyHeading)) {<ham-canvas-text tag="h2" textClass="block-heading" [target]="textTargets.storyHeading" [value]="text(s['heading'])" />} @else {<h2 class="block-heading">{{ text(s['heading']) }}</h2>}}@if (sections) {<ham-story-sections-view [sections]="sections" [config]="s" [content]="nodes" [device]="device" />} @else {<ng-container *ngTemplateOutlet="nodes; context: { $implicit: blocks }" />}</div>`
})
export class StoryPartComponent extends PagePart {
  readonly textTargets = CANVAS_TEXT_TARGETS;
  readonly directText = inject(STUDIO_DIRECT_EDIT, { optional: true }) ? inject(STUDIO_CANVAS_SELECTION) : null;
  readonly archive = inject(ARCHIVE_READ_ONLY, { optional: true });
  readonly deferImages = !!this.archive || !!inject(STUDIO_PUBLIC_ACTIONS, { optional: true });
  @Input() cls = '';

  s!: CardData;
  blocks: Node[] = [];
  device = '';
  sections: StorySection[] | null = null;
  sectionList(node: Node): StorySection[] { return node['sections']; }
  /** On a desktop panorama the story is the article card under the tabs, with its tab label (v4.47). */
  article = false;

  constructor() { super(); this.render(); }

  protected render(): void {
    this.s = this.parts.campaign['content'].story;
    this.blocks = this.s['blocks'] || [];
    this.device = this.parts.device();
    this.article = this.parts.layout.storyArticle;
    this.sections = activeSections(this.s as StoryContent);
  }

  // v4.54: the node's presentation is story-node.ts, shared with the Story Builder's canvas.
  readonly markup = storyMarkup;
  url(u: unknown): string { return this.parts.storyUrl(u); }
  fit(n: Node): string { return this.archiveMedia ? 'contain' : storyFit(n); }
  vpos(n: Node): number { return storyVpos(n, this.device); }
  spacer(n: Node): number { return storySpacer(n, this.device); }
  divider(n: Node): string { return storyDivider(n, this.device); }
  get archiveMedia(): boolean { return !!this.archive && this.s['archiveMedia'] === true; }
  equal(n: Node): boolean { return !this.archiveMedia && storyEqual(n, this.device); }
  readonly link = storyLink;
  linkLabel(n: Node): string {
    const value = typeof n.value === 'string' ? n.value : '';
    if ((!storyRich(n) && !value.includes('&')) || typeof document === 'undefined') return value;
    const template = document.createElement('template');
    template.innerHTML = sanitizeStudioRichHtml(storyMarkup(value) ?? value);
    return template.content.textContent?.trim() ?? '';
  }
  columns(n: Node): string | null { return storyColumns(n, this.device); }
  /** Old `sbInline` (the block's style on this device), media refs resolved as in the page markup. */
  imageSizing(n: Node, frame: boolean): string {
    const sizing = storyImageSizing(n, this.device, frame);
    if (!this.archiveMedia) return sizing;
    // Preserve any source size limit and alignment, without the default 4:3 viewport.
    return sizing + (frame
      ? ';aspect-ratio:auto!important;height:auto!important;min-height:0;background:transparent'
      : ';height:auto!important' + (sizing ? '' : ';max-height:none;max-width:100%'));
  }
  inline(n: Node): string { return this.parts.safe(storyInline(n, this.device)); }
  text(v: unknown): string { return String(v ?? ''); }
}

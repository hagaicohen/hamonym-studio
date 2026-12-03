import { ARCHIVE_READ_ONLY } from '../../../archive-capabilities';
import {StoryVideoComponent} from '../../media/story-video.component';
import { STORY_TEXT_ALIGNMENT_CSS } from './story-node';
import { activeSections, displayStoryMode, StoryContent, StoryMode, StorySection } from '../../story-builder/story-sections';
import { ChangeDetectorRef, ChangeDetectionStrategy, Component, Directive, ElementRef, Input, OnChanges, OnDestroy, SimpleChanges, Output, EventEmitter, TemplateRef, ViewEncapsulation, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { CardData } from '../cards/card-format';
import { PagePart } from './page-part';
import { StorySlidesService } from './story-slides.service';
import { clamp, storyLink, storyColumns, storyDivider, storyEqual, storyFit, storyInline, storyImageSizing, storyRich, storySpacer, storyVpos } from './story-node';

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
  ngOnChanges(): void { this.el.nativeElement.innerHTML = this.hamStoryHtml; } // legacy-dom-ok: a text block's own HTML (content)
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
  template: `@for (u of images; track $index) {<img [attr.class]="slides && $index === index ? 'sb-gallery-active' : ''" [attr.src]="u" [attr.alt]="'תמונת גלריה ' + ($index + 1)">} @empty {<div class="sb-empty">הוסיפו תמונות לגלריה</div>}@if (slides && images.length > 1) {<button type="button" class="sb-gallery-nav sb-gallery-prev" data-sb-slide="prev" aria-label="תמונה קודמת">❮</button><button type="button" class="sb-gallery-nav sb-gallery-next" data-sb-slide="next" aria-label="תמונה הבאה">❯</button><span class="sb-gallery-count">{{ index + 1 }} / {{ images.length }}</span>}`
})
export class StoryGalleryComponent extends PagePart implements OnChanges, OnDestroy {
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
    .ham-story-sections.ham-story-compact-tabs > .ham-story-tabs {
      gap: 6px; border-bottom: 0; margin-block-end: 0; padding-block: 2px;
    }
    .ham-story-sections.ham-story-compact-tabs > .ham-story-tabs [role="tab"] {
      border: 0; border-radius: 8px; text-decoration: none; padding: 6px 10px; font-size: .875em;
    }
    .ham-story-sections.ham-story-compact-tabs > .ham-story-tabs [role="tab"][aria-selected="true"] {
      background: color-mix(in srgb, var(--story-accent) 13%, white);
    }
    .ham-story-fold button { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 15px; font-weight: bold; }
    .ham-story-sections :is(button,[role="tabpanel"]):focus-visible { outline: 2px solid var(--story-accent); outline-offset: -2px; }
    .ham-story-edit-tab { display:flex; align-items:center; flex:0 0 auto; min-width:0; max-width:min(32ch,85%); }
    .ham-story-edit-tab.is-selected { background:#edf6f0; border-radius:6px 6px 0 0; }
    .ham-story-edit-tab [role=tab] { flex:1 1 auto; max-inline-size:100%; padding-inline:7px; }
    .ham-story-tabs .ham-story-remove-tab { flex:none; display:grid; place-items:center; padding:4px; margin-inline-end:4px; color:#617168; opacity:0; border:0; }
    .ham-story-edit-tab:is(:hover,.is-selected,:focus-within) .ham-story-remove-tab { opacity:1; }
    .ham-story-tabs .ham-story-remove-tab:not(:disabled):is(:hover,:focus-visible) { color:#a62832; }
    .ham-story-tabs .ham-story-remove-tab:disabled { opacity:.35; cursor:default; }
    @media(hover:none){.ham-story-edit-tab:not(.is-selected) .ham-story-remove-tab:not(:focus-visible){opacity:0}}
    .ham-story-edit-actions { display:flex; align-items:center; }
    .ham-story-section-head:has(.ham-story-remove-tab) { display:flex; align-items:center; gap:6px; }
    .ham-story-section-head > button:not(.ham-story-remove-tab) { flex:1; text-align:start; }
    .ham-story-section-head .ham-story-remove-tab { width:auto; padding:4px; color:#617168; opacity:0; }
    .ham-story-section-head:is(:hover,:focus-within,.ham-story-section-selected) .ham-story-remove-tab { opacity:1; }
    .ham-story-section-selected > button:not(.ham-story-remove-tab) { color:var(--story-accent); }
    .ham-story-section-head .ham-story-remove-tab:not(:disabled):hover { color:#a62832; opacity:1; }
    .ham-story-inline-title { min-width:0; max-width:100%; font:inherit; color:inherit; outline:2px solid #287451; }
    .ham-story-sections [hidden] { display: none !important; }
  `],
  template: `@if (sections; as items) {
  <ng-template #renameField let-section>
    <input class="ham-story-inline-title" #title [value]="section.title" aria-label="שם המקטע" maxlength="100"
      (click)="$event.stopPropagation()" (keydown)="renameKey($event, section.id, title)" (blur)="finishRename(section.id, title.value)" />
  </ng-template>
  <ng-template #removeTab let-section>
    <button type="button" class="ham-story-remove-tab" title="הסרת רכיב" [attr.aria-label]="'הסרת מקטע: ' + section.title"
      [disabled]="items.length === 1" (click)="$event.stopPropagation(); sectionRemoved.emit(section.id)">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6" />
      </svg>
    </button>
  </ng-template>
  <div class="ham-story-sections" dir="rtl" [class.ham-story-mobile]="device === 'mobile'" [class.ham-story-compact-tabs]="tabStyle === 'compact'" [attr.data-sections-mode]="mode">
    @if (mode === "tabs" && items.length) {
      <div class="ham-story-tabs" role="tablist" aria-label="מקטעי סיפור" (keydown)="tabKey($event)">
        @for (section of items; track section.id; let index = $index) {
          <ng-template #tabButton>
          <button type="button" role="tab" [id]="controlId(index)" [attr.aria-controls]="panelId(index)"
            [attr.aria-selected]="selected === section.id" [tabIndex]="selected === section.id ? 0 : -1"
            (click)="choose(section.id, $event)" (dragenter)="hoverSection(section.id)" (dblclick)="startRename(section.id, $event)" (keydown.f2)="startRename(section.id, $event)">{{ section.title }}</button>
          </ng-template>
          @if (editable) {
            <div class="ham-story-edit-tab" [class.is-selected]="selected === section.id">
              @if (renaming === section.id) {<ng-container *ngTemplateOutlet="renameField; context: { $implicit: section }" />}
              @else {<ng-container *ngTemplateOutlet="tabButton" />}
              <ng-container *ngTemplateOutlet="removeTab; context: { $implicit: section }" />
            </div>
          } @else {<ng-container *ngTemplateOutlet="tabButton" />}
        }
      </div>
    }
    @if (editable) {<div class="ham-story-edit-actions"><ng-content select="[hamStorySectionAction]" /></div>}
    @for (section of items; track section.id; let index = $index) {
      @switch (mode) {
        @case ("tabs") {
          <section role="tabpanel" [id]="panelId(index)" [attr.aria-labelledby]="controlId(index)" [hidden]="selected !== section.id" tabindex="0">
            <ng-container *ngTemplateOutlet="content; context: { $implicit: section.blocks, sectionId: section.id }" />
          </section>
        }
        @case ("accordion") {
          <section class="ham-story-fold">
            <h3 class="ham-story-section-head" [class.ham-story-section-selected]="editable && selected === section.id">
              @if (editable && renaming === section.id) {<ng-container *ngTemplateOutlet="renameField; context: { $implicit: section }" />}
              @else {<button type="button" [id]="controlId(index)" [attr.aria-controls]="panelId(index)"
                [attr.aria-expanded]="expanded.has(section.id)" (click)="toggle(section.id, $event)"
                (dragenter)="hoverSection(section.id)" (dblclick)="startRename(section.id, $event)" (keydown.f2)="startRename(section.id, $event)">
                {{ section.title }} <span aria-hidden="true">{{ expanded.has(section.id) ? "−" : "+" }}</span>
              </button>}
              @if (editable) {<ng-container *ngTemplateOutlet="removeTab; context: { $implicit: section }" />}
            </h3>
            <div class="ham-story-fold-content" [id]="panelId(index)" [hidden]="!expanded.has(section.id)">
              <ng-container *ngTemplateOutlet="content; context: { $implicit: section.blocks, sectionId: section.id }" />
            </div>
          </section>
        }
        @default {
          <section [class.ham-story-panel]="mode === 'panels'" [class.ham-story-continuous]="mode === 'continuous'">
            <h3 class="ham-story-section-head" [class.ham-story-section-selected]="editable && selected === section.id">
              @if (editable && renaming === section.id) {<ng-container *ngTemplateOutlet="renameField; context: { $implicit: section }" />}
              @else if (editable) {<button type="button" [attr.aria-pressed]="selected === section.id" (click)="choose(section.id, $event)"
                (dblclick)="startRename(section.id, $event)" (keydown.f2)="startRename(section.id, $event)">{{ section.title }}</button>}
              @else { {{ section.title }} }
              @if (editable) {<ng-container *ngTemplateOutlet="removeTab; context: { $implicit: section }" />}
            </h3>
            <ng-container *ngTemplateOutlet="content; context: { $implicit: section.blocks, sectionId: section.id }" />
          </section>
        }
      }
    }
  </div>
}`
})
export class StorySectionsViewComponent implements OnChanges {
  private readonly archiveMedia = inject(ARCHIVE_READ_ONLY, {optional: true});
  private static nextId = 0;
  private readonly instanceId = ++StorySectionsViewComponent.nextId;
  @Input() sections: StorySection[] | null = null;
  @Input() config: StoryContent = {};
  @Input() content: TemplateRef<unknown> | null = null;
  @Input() device = 'desktop';
  @Input() tabStyle: 'default' | 'compact' = 'default';
  @Input() editable = false;
  @Input() selectedSection?: string;
  @Input() revealRequest?: { id: string };
  @Output() sectionSelected = new EventEmitter<string>();
  @Output() sectionHovered = new EventEmitter<string>();
  @Output() sectionRemoved = new EventEmitter<string>();
  @Output() sectionRenamed = new EventEmitter<{ id: string; title: string }>();
  renaming: string | null = null;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cdr = inject(ChangeDetectorRef);
  private initialized = false;
  mode: StoryMode = 'continuous';
  selected: string | null = null;
  readonly expanded = new Set<string>();

  controlId(index: number): string { return 'story-control-' + this.instanceId + '-' + index; }
  panelId(index: number): string { return 'story-panel-' + this.instanceId + '-' + index; }

  startRename(id: string, event: Event): void {
    if (!this.editable) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.mode === 'accordion') this.expanded.add(id);
    this.choose(id);
    this.renaming = id;
    this.cdr.detectChanges();
    const title = this.host.nativeElement.querySelector<HTMLInputElement>('.ham-story-inline-title');
    title?.focus();
    title?.select();
  }

  renameKey(event: KeyboardEvent, id: string, input: HTMLInputElement): void {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') this.renaming = null;
    else this.finishRename(id, input.value);
  }

  finishRename(id: string, title: string): void {
    if (this.renaming !== id) return;
    this.renaming = null;
    this.sectionRenamed.emit({ id, title });
  }

  hoverSection(id: string): void { if (this.editable) this.sectionHovered.emit(id); }

  choose(id: string, event?: Event): void {
    event?.stopPropagation();
    this.selected = id;
    this.sectionSelected.emit(id);
    if (this.mode === 'tabs' || this.mode === 'accordion') {
      const ids = this.mode === 'accordion' ? [...this.expanded] : [id];
      this.archiveMedia?.requestMedia?.({kind:'section', group:String((this.config as Node)['id'] ?? 'story'), ids});
    }
    if (!this.editable) this.cdr.detectChanges();
  }

  toggle(id: string, event: Event): void {
    if (this.expanded.has(id)) this.expanded.delete(id);
    else this.expanded.add(id);
    this.choose(id, event);
  }

  tabKey(event: KeyboardEvent): void {
    if (!(event.target instanceof HTMLElement) || event.target.getAttribute('role') !== 'tab') return;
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
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();
  }

  ngOnChanges(changes: SimpleChanges): void {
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
    if (this.editable && mode === 'accordion') {
      const target = (changes['revealRequest'] && this.revealRequest?.id) || (mode !== this.mode ? this.selected : null);
      if (target && sections?.some(section => section.id === target)) this.expanded.add(target);
    }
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
  imports: [StoryVideoComponent, NgTemplateOutlet, StoryGalleryComponent, StoryHtmlDirective, StorySectionsViewComponent],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [STORY_TEXT_ALIGNMENT_CSS],
  host: { '[attr.class]': 'parts.partClass("story", cls)', 'data-part': 'story' },
  template: `<ng-template #nodes let-list>@for (n of list; track n.type === "sections" ? n.id : $index) {<div [attr.class]="'story-block ' + (n.type === 'image' && n.imageFit === 'fill' ? 'sb-image-stretch' : '')" [attr.data-sb-story-id]="n.id" [attr.style]="inline(n)">@switch (n.type || 'text') {
  @case ('text') {@if (link(n.linkUrl); as href) {<a class="sb-block-link" [href]="href">{{ linkLabel(n) }}</a>} @else if (n.presentation === 'badge') {<span class="sb-text-badge" [style.background-color]="parts.campaign.theme?.primary">{{ linkLabel(n) }}</span>} @else if (rich(n)) {<div class="sb-rich" [hamStoryHtml]="parts.safe(n.value)"></div>} @else {<div class="sb-rich">{{ n.value || '' }}</div>}}
  @case ('image') {@if (url(n.value); as src) {<div class="sb-image-frame" [attr.style]="'--image-fit:' + fit(n) + imageSizing(n, true)"><img class="sb-image" [attr.style]="'object-fit:' + fit(n) + ';object-position:center ' + vpos(n) + '%' + imageSizing(n, false)" [attr.src]="src" alt="תמונת סיפור"></div>} @else {<div class="sb-empty">בחרו תמונה במאפיינים</div>}}
  @case ('sections') {<ham-story-sections-view [sections]="sectionList(n)" [config]="n" [content]="nodes" [device]="device" [tabStyle]="archive?.sharedPublicHost ? 'compact' : 'default'" />}
  @case ('gallery') {<div ham-story-gallery [n]="n"></div>}
  @case ('video') {<ham-story-video [source]="url(n.value)" />}
  @case ('divider') {<hr class="sb-divider" [attr.style]="divider(n)">}
  @case ('spacer') {<div class="sb-spacer" [attr.style]="'height:' + spacer(n) + 'px'"></div>}
  @case ('container') {<div [attr.class]="'sb-grid cols-' + (n.layout || '2') + ' ' + (equal(n) ? 'sb-equal-height' : '')" [attr.style]="columns(n)">@if (n.children?.length) {<ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" />} @else {<div class="sb-empty">בחרו את הקונטיינר והוסיפו אליו רכיב</div>}</div>}
}</div>}</ng-template>@if (article) {<div class="ham-story-current-tab"><span class="ham-story-tab-label" aria-current="page">הסיפור</span></div>}<div class="story">@if (!sections && s['heading']) {<h2 class="block-heading">{{ text(s['heading']) }}</h2>}@if (sections) {<ham-story-sections-view [sections]="sections" [config]="s" [content]="nodes" [device]="device" />} @else {<ng-container *ngTemplateOutlet="nodes; context: { $implicit: blocks }" />}</div>`
})
export class StoryPartComponent extends PagePart {
  @Input() cls = '';

  s!: CardData;
  blocks: Node[] = [];
  device = '';
  readonly archive = inject(ARCHIVE_READ_ONLY, {optional: true});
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
  rich(n: Node): boolean { return storyRich(n); }
  url(u: unknown): string { return this.parts.storyUrl(u); }
  fit(n: Node): string { return storyFit(n); }
  vpos(n: Node): number { return storyVpos(n, this.device); }
  spacer(n: Node): number { return storySpacer(n, this.device); }
  divider(n: Node): string { return storyDivider(n, this.device); }
  equal(n: Node): boolean { return storyEqual(n, this.device); }
  readonly link = storyLink;
  linkLabel(n: Node): string {
    const value = typeof n.value === 'string' ? n.value : '';
    if ((!storyRich(n) && !value.includes('&')) || typeof document === 'undefined') return value;
    const template = document.createElement('template');
    template.innerHTML = value;
    return template.content.textContent?.trim() ?? '';
  }
  columns(n: Node): string | null { return storyColumns(n, this.device); }
  /** Old `sbInline` (the block's style on this device), media refs resolved as in the page markup. */
  imageSizing(n: Node, frame: boolean): string { return storyImageSizing(n, this.device, frame); }
  inline(n: Node): string { return this.parts.safe(storyInline(n, this.device)); }
  text(v: unknown): string { return String(v ?? ''); }
}

import { storyLink } from '../public-page/parts/story-node';
import { canMoveStoryNode, findStoryLocation, moveStoryNode, sameStoryTarget, storyInsertionIndex, storyTargetList, StoryEditTarget, StoryInsertion } from './story-sections';
import { ChangeDetectorRef, Injectable, OnDestroy, Renderer2, RendererFactory2, inject } from '@angular/core';
import { canInsertStoryNode, hasLegacyStorySections, copyStoryNode, isSectionsNode, moveStorySection, newStorySection, removeStorySection, sectionNodes, SectionsNode, STORY_MODES, StoryContent, StorySectionContext, storySectionAt, storyMode, storySectionTitle } from './story-sections';
import type { StoryNode } from '../public-page/parts/story-node';
import { CampaignStateService } from '../core/campaign-state.service';
import { StorySlidesService } from '../public-page/parts/story-slides.service';

/** What the Story Builder's edits need from the editor (the core registers it once). */
export interface StoryBuilderHost {
  /** A new node of a type (ids and defaults: the core's `sbNew`, shared with the wizard). */
  create(type: string): any;
  /** A new node id (`sbId`). */
  newId(): string;
  /** A node by id in the live story: the node, its list, its index and its parent container. */
  find(id: string | null, blocks: StoryNode[]): { n: any; items: any[]; i: number; parent: any } | null;
  /** A node's inline style on a device (`sbInline`). */
  inline(node: any, device: string): string;
  /** The one-time wizard story migration (`sbMigrateLegacyWizardLead`). */
  migrateLead(): void;
  select(id: string): void;
  render(): void;
  renderPreview(): void;
  renderInspector(): void;
  toast(message: string): void;
}
/* eslint-disable @typescript-eslint/no-explicit-any */

/** What the core passes on each `sbRender`: a copy of the blocks, the selection and the device. */
export interface StoryBuilderView { nodes: StoryNode[]; selected: string | null; device: 'mobile' | 'desktop'; font: string }
export const SB_TYPES: Record<string, [string, string]> = { text: ['טקסט', 'T'], image: ['תמונה', '▧'], gallery: ['גלריה', '▦'], sections: ['מקטעי תוכן', '☰'], video: ['וידאו', '▷'], container: ['קונטיינר', '▤'], divider: ['קו מפריד', '—'], spacer: ['מרווח', '↕'] };

/**
 * The Story Builder editor (`#storyBuilder`) since v4.54: its view and its state between two renders.
 *
 * Until v4.53 the core wrote the canvas, the tree and the properties panel as markup (`sbRender`, `sbProps`), and its
 * handlers changed them (a node's style while a slider moves, the outputs, the drop marks of drag and drop, the
 * "add inside" picker, the open overlay, the device buttons). Now the core passes a copy of the blocks to `render`
 * and reports those changes here; StoryBuilderComponent shows them. As before, a render resets what new elements
 * started without: the controls' values, the picker, the marks, a node's live style, the galleries' first image.
 * The rich text of a text node is the manager's content: it is written as HTML on each render (as the markup did),
 * and while it is edited (contenteditable, `execCommand`) the browser changes it, as before.
 */
@Injectable({ providedIn: 'root' })
export class StoryBuilderService implements OnDestroy {
  readonly renderer: Renderer2 = inject(RendererFactory2).createRenderer(null, null);
  private ref: ChangeDetectorRef | null = null;

  view: StoryBuilderView | null = null;
  revision = 0;
  isOpen = false;
  /** The undo / redo availability (CampaignStateService); null until it is first set. */
  canUndo: boolean | null = null;
  canRedo: boolean | null = null;
  /** The "add inside the container" picker: filled once opened, hidden or shown (reset by a render). */
  picker = { filled: false, hidden: true };
  private styles = new Map<string, string>();
  private seconds = new Map<string, number>();
  private texts = new Map<Element, string>();
  private marks = new Map<Element, Set<string>>();
  readonly values = new Map<HTMLElement, string>();

  /** StoryBuilderComponent (in AppComponent's template) registers its view. */
  register(view: ChangeDetectorRef): void { this.ref = view; }
  /** v4.56: the Studio session ends (AppComponent destroyed). */
  ngOnDestroy(): void { this.ref = null; }
  refresh(): void { this.ref?.detectChanges(); }

  render(view: StoryBuilderView): void {
    this.view = view;
    this.revision++;
    this.picker = { filled: false, hidden: true };
    this.styles.clear(); this.seconds.clear(); this.texts.clear(); this.marks.clear();
    this.refresh();
    for (const [el, value] of this.values) if ((el as HTMLInputElement).value !== value) this.renderer.setProperty(el, 'value', value);
  }
  open(on: boolean): void { this.isOpen = on; this.refresh(); }
  availability(canUndo: boolean, canRedo: boolean): void { this.canUndo = canUndo; this.canRedo = canRedo; this.refresh(); }

  /** A node's style while a control moves (`node.style.cssText = sbInline(…)`). */
  restyle(id: string, css: string): void { this.styles.set(id, css); this.refresh(); }
  style(id: string, css: string): string { return this.styles.get(id) ?? css; }
  /** A gallery's seconds (`data-sb-seconds`) while the slider moves. */
  setSeconds(id: string, value: number): void { this.seconds.set(id, value); this.refresh(); }
  secondsOf(id: string, fallback: number): number { return this.seconds.get(id) ?? fallback; }
  text(el: Element | null | undefined, value: string): void { if (!el) return; this.texts.set(el, value); this.refresh(); }
  t(el: Element, fallback: unknown): string { return this.texts.has(el) ? this.texts.get(el)! : String(fallback ?? ''); }
  togglePicker(): boolean { this.picker = { filled: this.picker.filled || this.picker.hidden, hidden: !this.picker.hidden }; this.refresh(); return !this.picker.hidden; }

  /** Drag and drop marks (`sb-dragging`, `sb-drop-before|after|inside`) on a row, a node, the palette or an area. */
  mark(el: Element | null | undefined, cls: string): void {
    if (!el) return;
    const set = this.marks.get(el) || new Set<string>(); set.add(cls); this.marks.set(el, set); this.refresh();
  }
  clearMarks(): void { if (!this.marks.size) return; this.marks.clear(); this.refresh(); }
  has(el: Element, cls: string): boolean { return !!this.marks.get(el)?.has(cls); }

  // ---- editing (formerly the core engine's #storyBuilder listeners) ----------------------------------------------
  private readonly state = inject(CampaignStateService);
  private readonly slides = inject(StorySlidesService);
  host: StoryBuilderHost | null = null;
  /** The selected node and the editing device (UI only). */
  selectedId: string | null = null;
  editDevice: 'mobile' | 'desktop' = 'desktop';
  private dragging: { kind: 'new'; type: string } | { kind: 'existing'; id: string } | null = null;
  private transaction: { el: EventTarget; before: string } | null = null;
  attachHost(host: StoryBuilderHost): void { this.host = host; }
  private get h(): StoryBuilderHost { if (!this.host) throw new Error('The Story Builder has no editor host'); return this.host; }
  private target: StoryEditTarget = {};
  insertionPicker: string | null = null;
  get context(): StorySectionContext | null { return this.target.section ?? null; }
  private locate(id: string | null) { return id ? findStoryLocation(this.nodes(), id) : undefined; }
  private list(target: StoryEditTarget) { return storyTargetList(this.nodes(), target); }
  get destinationLabel(): string {
    // The hidden builder is checked before the editor loads the campaign in ngAfterViewInit.
    if (!this.context && !this.target.containerId) return 'הסיפור הראשי';
    if (!this.list(this.target)) return 'יעד ההוספה הוסר. בחרו יעד חדש';
    const block = this.contextBlock;
    const section = this.section;
    const sections = sectionNodes(this.nodes()).filter(isSectionsNode);
    const ordinal = block ? sections.findIndex(item => item.id === block.id) + 1 : 0;
    const scope = section && block ? 'מקטעי תוכן ' + ordinal + ' / ' + section.title : 'הסיפור הראשי';
    const trail: string[] = [];
    let container = this.locate(this.target.containerId ?? null);
    while (container) {
      trail.unshift('קונטיינר ' + (container.index + 1));
      container = this.locate(container.target.containerId ?? null);
    }
    return [scope, ...trail].join(' / ');
  }
  rootTarget(): void {
    this.target = {};
    this.selectedId = null;
    this.insertionPicker = null;
    this.redraw();
  }
  scopeFor(block: SectionsNode, sectionId: string): StoryEditTarget {
    return { section: { blockId: block.id, sectionId } };
  }
  containerTarget(id: string): StoryEditTarget {
    return { ...this.locate(id)?.target, containerId: id };
  }
  insertion(target: StoryEditTarget, beforeId?: string): string {
    return JSON.stringify({ target, beforeId });
  }
  isTarget(target: StoryEditTarget): boolean { return sameStoryTarget(this.target, target); }
  toggleInsertionPicker(key: string): void {
    if (this.insertionPicker === key) { this.insertionPicker = null; return; }
    const insertion = this.decodeInsertion(key);
    const items = this.list(insertion.target);
    if (!items || storyInsertionIndex(items, insertion.beforeId) < 0) return;
    this.target = insertion.target;
    this.insertionPicker = key;
  }
  mayAdd(type: string, key: string): boolean {
    return type !== 'sections' || !this.decodeInsertion(key).target.section;
  }
  private decodeInsertion(key: string): StoryInsertion { return JSON.parse(key) as StoryInsertion; }
  addAt(type: string, key: string): void { this.insert(type, this.decodeInsertion(key)); }
  readonly modes = STORY_MODES;
  private readonly sectionSelections = new Map<string, string>();
  private readonly revealRequests = new Map<string, { id: string }>();
  revealRequest(id: string) { return this.revealRequests.get(id); }
  private requestReveal(scope: StorySectionContext): void { this.revealRequests.set(scope.blockId, { id: scope.sectionId }); }
  private get story(): StoryContent { return this.state.current.content.story; }
  private sectionsBlock(id: string | null): SectionsNode | undefined {
    const node = this.h.find(id, this.story.blocks ?? [])?.n;
    return isSectionsNode(node) ? node : undefined;
  }
  get contextBlock() { return this.context && this.sectionsBlock(this.context.blockId); }
  get section() { return this.context ? storySectionAt(this.contextBlock ?? undefined, this.context) : undefined; }
  private nodes(): StoryNode[] { return this.story.blocks ?? []; }
  private find(id: string | null) {
    const found = this.locate(id);
    return found && { n: found.node, items: found.items, i: found.index, parent: found.parent };
  }

  selectedMediaTarget(): string | null {
    if (!this.selectedId) return null;
    const found = this.locate(this.selectedId);
    return found ? JSON.stringify([found.target.section ?? null, this.selectedId]) : null;
  }

  findMediaTarget(target: string) {
    const [context, nodeId] = JSON.parse(target) as [typeof this.context, string];
    const blocks = context
      ? storySectionAt(this.sectionsBlock(context.blockId), context)?.blocks
      : this.story.blocks;
    return blocks ? this.h.find(nodeId, blocks) : null;
  }

  selectedSection(block: SectionsNode): string | undefined {
    const selected = this.sectionSelections.get(block.id);
    return block.sections.find(section => section.id === selected)?.id ?? block.sections[0]?.id;
  }

  revealDropSection(block: SectionsNode, id: string): void {
    if (!this.dragging || (this.selectedSection(block) === id && this.revealRequest(block.id)?.id === id)) return;
    if (this.dragging.kind === 'new' && this.dragging.type === 'sections') return;
    const source = this.dragging.kind === 'existing' && this.locate(this.dragging.id);
    if (source && !canInsertStoryNode(source.node, true)) return;
    this.sectionSelections.set(block.id, id);
    this.requestReveal({ blockId: block.id, sectionId: id });
    this.redraw();
  }

  selectSection(block: SectionsNode, id: string): void {
    this.sectionSelections.set(block.id, id);
    this.target = this.scopeFor(block, id);
    this.selectedId = block.id;
    this.insertionPicker = null;
    this.redraw();
  }

  private selectNode(id: string): void {
    const found = this.locate(id);
    if (!found) return;
    if (isSectionsNode(found.node)) {
      const section = this.selectedSection(found.node);
      if (section) { this.selectSection(found.node, section); return; }
    }
    if (found.target.section) {
      this.sectionSelections.set(found.target.section.blockId, found.target.section.sectionId);
      this.requestReveal(found.target.section);
    }
    this.target = found.node.type === 'container' ? this.containerTarget(id) : found.target;
    this.selectedId = id;
    this.insertionPicker = null;
    this.redraw();
  }
  setSectionMode(id: string, mobile: boolean, value: string): void {
    const block = this.sectionsBlock(id);
    const mode = storyMode(value);
    if (!block || (!mode && !(mobile && value === 'inherit'))) return;
    this.update(() => {
      if (mobile) { if (mode) block.mobileDisplayMode = mode; else delete block.mobileDisplayMode; }
      else if (mode) block.displayMode = mode;
    });
  }

  addSection(id: string): void {
    const block = this.sectionsBlock(id);
    if (!block) return;
    const section = newStorySection('מקטע ' + (block.sections.length + 1));
    this.update(() => {
      block.sections.push(section);
      this.sectionSelections.set(id, section.id);
      this.target = this.scopeFor(block, section.id);
      this.requestReveal({ blockId: block.id, sectionId: section.id });
      this.selectedId = id;
    });
  }

  renameSection(id: string, sectionId: string, input: HTMLInputElement): void {
    this.renameSectionValue(id, sectionId, input.value);
    const section = this.sectionsBlock(id)?.sections.find(item => item.id === sectionId);
    if (section) input.value = section.title;
  }

  renameSectionValue(id: string, sectionId: string, value: string): void {
    const section = this.sectionsBlock(id)?.sections.find(item => item.id === sectionId);
    if (!section) return;
    const title = storySectionTitle(value);
    if (!title) this.h.toast('יש להזין כותרת למקטע');
    else if (title !== section.title) this.update(() => { section.title = title; });
  }

  moveSection(id: string, index: number, delta: number): void {
    const block = this.sectionsBlock(id);
    if (block) this.update(() => moveStorySection(block.sections, index, delta));
  }

  deleteSection(id: string, sectionId: string): void {
    const block = this.sectionsBlock(id);
    const section = block?.sections.find(section => section.id === sectionId);
    if (block && section && block.sections.length > 1) {
      this.update(() => {
        removeStorySection(block, sectionId);
        if (this.context?.sectionId === sectionId) {
          const selected = this.selectedSection(block);
          this.target = selected ? this.scopeFor(block, selected) : {};
          this.selectedId = block.id;
        }
      });
    }
  }

  deleteNode(id: string): void {
    const found = this.locate(id);
    if (!found) return;
    this.update(() => {
      found.items.splice(found.index, 1);
      if (!this.list(this.target)) this.target = found.target;
      this.insertionPicker = null;
    });
  }

  selectSectionFromTree(block: SectionsNode, id: string): void {
    this.requestReveal({ blockId: block.id, sectionId: id });
    this.selectSection(block, id);
    this.revealInCanvas(block.id);
  }

  private revealInCanvas(id: string): void {
    requestAnimationFrame(() => {
      if (!this.isOpen || this.selectedId !== id) return;
      this.canvas()?.querySelector<HTMLElement>('[data-sb-node="' + CSS.escape(id) + '"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }
  private persist(): void { this.state.persist(); }
  private props(): HTMLElement | null { return document.getElementById('sbProps'); }
  private canvas(): HTMLElement | null { return document.getElementById('sbCanvas'); }

  /** `sbRender`: a copy of the story, the selection and the device; then the canvas's slideshows. */
  redraw(): void {
    if (this.selectedId && !this.locate(this.selectedId)) this.selectedId = null;
    this.render({ nodes: structuredClone(this.nodes()), selected: this.selectedId, device: this.editDevice, font: this.state.current.theme.font || 'Heebo' });
    this.slides.init();
  }
  /** `sbUpdate`: one undo step, the change, save and both renders. */
  private update(fn: () => void): void { this.state.snapshot(); fn(); this.persist(); this.redraw(); this.h.renderPreview(); }
  openEditor(): void {
    if (hasLegacyStorySections(this.story)) {
      this.h.toast('סיפור זה נשמר במבנה V2. תוכנו נשמר ומוצג בתצוגה המקדימה; עריכת הסיפור ממתינה לטיפול ממוקד.');
      return;
    }
    this.editDevice = 'desktop';
    this.h.migrateLead();
    this.h.select('story');
    this.target = {};
    this.insertionPicker = null;
    this.sectionSelections.clear();
    this.revealRequests.clear();
    this.open(true);
    this.selectedId = this.nodes()[0]?.id ?? null;
    this.redraw();
  }
  close(): void { this.open(false); this.h.render(); }
  setDevice(device: 'mobile' | 'desktop'): void { this.editDevice = device; this.redraw(); }
  restore(direction: 'undo' | 'redo'): void {
    if (!this.state.restore(direction)) return;
    if (hasLegacyStorySections(this.story)) { this.close(); this.persist(); return; }
    if (!this.list(this.target)) { this.target = {}; this.insertionPicker = null; }
    if (this.selectedId && this.locate(this.selectedId)?.target.section) {
      const section = this.locate(this.selectedId)!.target.section!;
      this.sectionSelections.set(section.blockId, section.sectionId);
    }
    if (this.selectedId && !this.find(this.selectedId)) this.selectedId = null;
    this.persist(); this.h.render(); this.redraw(); this.state.syncUndo();
  }
  clearStory(e: Event): void {
    e.preventDefault(); e.stopPropagation();
    // Clear the live state (not a stale reference), including every nested child.
    const section = this.section;
    if (section) {
      if (section.blocks.length) {
        this.update(() => { section.blocks = []; this.selectedId = null; });
      }
      return;
    }
    const story = this.state.current.content.story;
    if (hasLegacyStorySections(story)) return;
    if (!Array.isArray(story.blocks)) story.blocks = [];
    if (story.blocks.length === 0 && !story.heading) { this.h.toast('הסיפור כבר ריק'); return; }
    this.state.snapshot();
    this.state.current.content.story = { ...story, blocks: [], heading: '' };
    this.selectedId = null;
    this.persist(); this.redraw(); this.h.renderPreview(); this.h.renderInspector();
    this.h.toast('כל הסיפור נמחק. אפשר לשחזר באמצעות ביטול פעולה');
  }
  /** Ctrl+Z / Ctrl+Y outside the text fields. */
  keydown(e: KeyboardEvent): void {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase(); if (key !== 'z' && key !== 'y') return;
    if ((e.target as Element).closest('[contenteditable],input,textarea')) return;
    e.preventDefault(); this.restore(key === 'y' || e.shiftKey ? 'redo' : 'undo');
  }

  /** One undo step for a continuous edit (a slider, a field, the rich text): from focus in to focus out. */
  focusIn(e: FocusEvent, selector: string): void { const t = e.target as Element; if (t.matches(selector)) { const id = (t as HTMLElement).dataset['sbEdit']; if (id && id !== this.selectedId) this.selectNode(id); this.transaction = { el: t, before: JSON.stringify(this.state.current) }; } }
  focusOut(e: FocusEvent): void {
    if (this.transaction?.el !== e.target) return;
    if (this.transaction.before !== JSON.stringify(this.state.current)) this.state.recordStoryEdit(this.transaction.before);
    this.transaction = null;
  }

  paletteClick(e: Event): void {
    const button = (e.target as Element).closest<HTMLElement>('[data-sb-add]');
    if (button) this.insert(button.dataset['sbAdd']!, { target: this.target });
  }

  private insert(type: string, insertion: StoryInsertion): void {
    if (insertion.target.section && type === 'sections') return;
    const items = this.list(insertion.target);
    const index = items ? storyInsertionIndex(items, insertion.beforeId) : -1;
    if (!items || index < 0) return;
    const node = this.h.create(type);
    if (type === 'text') node.value = '<p><br></p>';
    this.update(() => {
      items.splice(index, 0, node);
      this.target = insertion.target;
      if (insertion.target.section) this.requestReveal(insertion.target.section);
      if (isSectionsNode(node)) {
        this.sectionSelections.set(node.id, node.sections[0].id);
        this.target = this.scopeFor(node, node.sections[0].id);
      } else if (node.type === 'container') {
        this.target = { ...insertion.target, containerId: node.id };
      }
      this.selectedId = node.id;
      this.insertionPicker = null;
    });
    if (type === 'text' || ['image', 'video', 'gallery'].includes(type)) requestAnimationFrame(() => {
      if (!this.isOpen || this.selectedId !== node.id || !this.locate(node.id)) return;
      if (type === 'text') {
        const edit = this.canvas()?.querySelector<HTMLElement>('[data-sb-edit="' + CSS.escape(node.id) + '"]');
        edit?.focus();
      } else {
        const upload = type === 'gallery' ? '[data-sb-gallery-upload]' : '[data-sb-upload]';
        this.props()?.querySelector<HTMLInputElement>(upload)?.click();
      }
    });
  }
  treeClick(e: Event): void {
    const t = e.target as Element;
    const del = t.closest<HTMLElement>('[data-sb-tree-delete]');
    if (del) { this.deleteNode(del.dataset['sbTreeDelete']!); return; }
    const nest = t.closest<HTMLElement>('[data-sb-nest]');
    if (nest) {
      const f = this.find(nest.dataset['sbNest']!); if (!f || f.i === 0) return;
      const prev = f.items[f.i - 1]; if (prev.type !== 'container') { this.h.toast('כדי להכניס רכיב, מקמו אותו מתחת לקונטיינר'); return; }
      this.update(() => { f.items.splice(f.i, 1); prev.children ??= []; prev.children.push(f.n); this.selectedId = f.n.id; }); return;
    }
    const out = t.closest<HTMLElement>('[data-sb-out]');
    if (out) {
      const f = this.find(out.dataset['sbOut']!); if (!f || !f.parent) { this.h.toast('הרכיב כבר ברמה הראשית'); return; }
      const parent = this.find(f.parent.id); if (!parent) return;
      this.update(() => { f.items.splice(f.i, 1); parent.items.splice(parent.i + 1, 0, f.n); this.selectedId = f.n.id; }); return;
    }
    const move = t.closest<HTMLElement>('[data-sb-move]');
    if (move) { const f = this.find(move.dataset['id']!)!, next = f.i + (move.dataset['sbMove'] === 'up' ? -1 : 1); if (next < 0 || next >= f.items.length) return; this.update(() => { [f.items[f.i], f.items[next]] = [f.items[next], f.items[f.i]]; }); return; }
    const pick = t.closest<HTMLElement>('[data-sb-pick]'); if (pick) { const id = pick.dataset['sbPick']!; this.selectNode(id); this.revealInCanvas(id); }
  }
  canvasClick(e: Event): void {
    const el = (e.target as Element).closest<HTMLElement>('[data-sb-node]'); if (el && this.selectedId !== el.dataset['sbNode']) this.selectNode(el.dataset['sbNode']!);
    // A gallery's arrows step its slideshow.
    const b = (e.target as Element).closest<HTMLElement>('[data-sb-slide]');
    if (b) { e.preventDefault(); e.stopPropagation(); const g = b.closest<HTMLElement>('.sb-gallery'); if (g) this.slides.step(g, b.dataset['sbSlide'] === 'prev' ? -1 : 1); }
  }
  /** The rich text of a text node, as the browser edits it. */
  canvasInput(e: Event): void { const el = (e.target as Element).closest<HTMLElement>('[data-sb-edit]'); if (!el) return; const f = this.find(el.dataset['sbEdit']!); if (!f) return; f.n.value = el.innerHTML; this.persist(); this.h.renderPreview(); }

  propsInput(e: Event): void {
    if (e.target instanceof HTMLInputElement && e.target.hasAttribute('data-sb-story-link')) {
      e.target.setCustomValidity('');
      return;
    }
    const el = e.target as any, props = this.props();
    if (el.dataset.sbPropertyRange) {
      const f = this.find(this.selectedId); if (!f) return;
      f.n[el.dataset.sbPropertyRange] = Number(el.value); this.text(props?.querySelector('[data-sb-output="' + el.dataset.sbPropertyRange + '"]'), el.value + ' שניות'); this.persist();
      if (el.dataset.sbPropertyRange === 'slideSeconds') { const id = f.n.id, seconds = Number(el.value); this.setSeconds(id, seconds); this.slides.setSeconds(id, seconds); }
      this.h.renderPreview(); this.slides.init(); return;
    }
    if (el.dataset.sbStyle) {
      const id = this.selectedId, key = el.dataset.sbStyle, value = el.value, f = this.find(id); if (!f) return;
      f.n.style ??= {}; f.n.style[this.editDevice] ??= {}; f.n.style[this.editDevice][key] = f.n.type === 'image' && key === 'height' ? Number(value) : value; this.persist();
      this.restyle(id!, this.h.inline(f.n, this.editDevice));
      this.text(props?.querySelector('[data-sb-output="' + key + '"]'), key === 'lineHeight' ? Number(value).toFixed(2) : (key === 'imageVerticalPosition' || key === 'dividerWidth') ? value + '%' : value + ' px');
      if (key === 'equalHeight' || key === 'imageVerticalPosition' || key === 'dividerWidth' || key === 'dividerThickness' || (key === 'height' && f.n.type === 'image')) this.redraw();
      this.h.renderPreview();
    } else if (el.hasAttribute('data-sb-value')) { const f = this.find(this.selectedId); if (f) { f.n.value = el.value; this.persist(); this.h.renderPreview(); } }
  }
  propsChange(e: Event): void {
    const el = e.target as any;
    if (el.hasAttribute('data-sb-story-link')) {
      const value = el.value.trim();
      if (value && !storyLink(value)) {
        el.setCustomValidity('יש להזין כתובת HTTPS תקינה');
        el.reportValidity();
        return;
      }
      el.setCustomValidity('');
      this.update(() => {
        const node = this.find(this.selectedId)?.n;
        if (node?.type !== 'text') return;
        if (value) node.linkUrl = value;
        else delete node.linkUrl;
      });
      return;
    }
    if (el.dataset.sbProperty) { this.update(() => { this.find(this.selectedId)!.n[el.dataset.sbProperty] = el.value; }); return; }
    if (el.hasAttribute('data-sb-value')) { this.redraw(); return; }
    if (!el.hasAttribute('data-sb-upload') && !el.hasAttribute('data-sb-gallery-upload')) return;
    // Images are MediaUploadService's (it handles them first); a video reaches this.
    const files: File[] = [...(el.files || [])]; if (!files.length) return;
    if (files.some(f => f.size > 2500000)) { this.h.toast('הקובץ גדול מדי. גודל מרבי: 2.5MB.'); return; }
    const targetId = this.selectedMediaTarget(), isGallery = el.hasAttribute('data-sb-gallery-upload');
    Promise.all(files.map(async f => {
      if (f.type.startsWith('image/')) {
        const bitmap = await createImageBitmap(f); const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
        const c = document.createElement('canvas'); c.width = Math.round(bitmap.width * scale); c.height = Math.round(bitmap.height * scale);
        c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height); bitmap.close(); return c.toDataURL('image/jpeg', 0.76);
      }
      return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(f); });
    })).then(urls => {
      const target = targetId && this.findMediaTarget(targetId);
      if (!target) return;
      this.update(() => {
        if (isGallery) { target.n.images ??= []; target.n.images.push(...urls); }
        else target.n.value = urls[0];
      });
    }).catch(err => { console.error(err); this.h.toast('העלאת הקובץ נכשלה'); });
  }
  /** Keeps the rich text's selection when a heading / format button is pressed. */
  propsMouseDown(e: Event): void { if ((e.target as Element).closest('[data-sb-heading],[data-sb-format]')) e.preventDefault(); }
  propsClick(e: Event): void {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    const f = this.find(this.selectedId); if (!f) return;
    const ds = b.dataset, edit = () => this.canvas()?.querySelector<HTMLElement>('[data-sb-edit="' + this.selectedId + '"]');
    if (ds['sbChoice']) { const key = ds['sbChoice'], val = ds['sbChoiceValue']; this.update(() => { if (b.hasAttribute('data-sb-choice-style')) { f.n.style ??= {}; f.n.style[this.editDevice] ??= {}; f.n.style[this.editDevice][key] = val; } else f.n[key] = val; }); return; }
    if (ds['sbHeading']) { const ed = edit(); if (ed) { ed.focus(); document.execCommand('formatBlock', false, ds['sbHeading'].toUpperCase()); f.n.value = ed.innerHTML; this.persist(); this.h.renderPreview(); } return; }
    if (ds['sbFormat']) {
      const ed = edit(); if (ed) { ed.focus(); const cmd = ds['sbFormat']; if (cmd === 'createLink') { const url = prompt('כתובת קישור'); if (url) document.execCommand('createLink', false, url); } else document.execCommand(cmd, false, undefined); f.n.value = ed.innerHTML; this.persist(); this.h.renderPreview(); }
      return;
    }
    if (b.hasAttribute('data-sb-wrap-image')) { if (f.n.type !== 'image' || f.parent?.type !== 'container') return; const wrapper = this.h.create('container'); wrapper.layout = '1'; wrapper.children = [f.n, this.h.create('image')]; this.update(() => { f.items.splice(f.i, 1, wrapper); this.selectedId = wrapper.id; }); return; }
    if (b.hasAttribute('data-sb-swap-columns')) { if (f.n.type !== 'container' || (f.n.children || []).length < 2) return; this.update(() => { [f.n.children[0], f.n.children[1]] = [f.n.children[1], f.n.children[0]]; }); return; }
    if (b.hasAttribute('data-sb-add-inside')) { if (!document.getElementById('sbInsidePicker')) return; this.togglePicker(); return; }
    if (ds['sbInsertType']) { if (f.n.type !== 'container') return; const n = this.h.create(ds['sbInsertType']); this.update(() => { f.n.children ??= []; f.n.children.push(n); this.selectedId = n.id; }); return; }
    if (b.hasAttribute('data-sb-clear-gallery')) { this.update(() => f.n.images = []); return; }
    if (b.hasAttribute('data-sb-duplicate') && canInsertStoryNode(f.n, !!this.locate(f.n.id)?.target.section)) { const n = copyStoryNode(f.n, () => this.h.newId()); this.update(() => { f.items.splice(f.i + 1, 0, n); this.selectedId = n.id; }); return; }
    if (b.hasAttribute('data-sb-delete')) this.deleteNode(f.n.id);
  }

  // ---- drag and drop: palette -> canvas / tree, tree / canvas -> containers or siblings ------------------------
  dragStart(e: DragEvent, area: 'palette' | 'tree' | 'canvas'): void {
    const t = e.target as Element;
    if (area === 'palette') {
      const el = t.closest<HTMLElement>('[data-sb-add]'); if (!el) return;
      this.dragging = { kind: 'new', type: el.dataset['sbAdd']! }; e.dataTransfer!.effectAllowed = 'copy';
      e.dataTransfer!.setData('text/plain', 'hamonym-story-new:' + el.dataset['sbAdd']); this.mark(el, 'sb-dragging'); return;
    }
    if (area === 'canvas' && t.closest('[contenteditable],video')) return;
    const el = t.closest<HTMLElement>(area === 'tree' ? '[data-sb-pick]' : '[data-sb-node]'); if (!el || (area === 'tree' && t.closest('button'))) return;
    const id = (area === 'tree' ? el.dataset['sbPick'] : el.dataset['sbNode'])!;
    this.dragging = { kind: 'existing', id }; e.dataTransfer!.effectAllowed = 'move';
    e.dataTransfer!.setData('text/plain', 'hamonym-story-move:' + id); this.mark(el, 'sb-dragging');
  }
  private dropLocation(target: Element, event: DragEvent): { insertion: StoryInsertion; row: HTMLElement } | undefined {
    const zone = target.closest<HTMLElement>('[data-sb-drop]');
    if (zone) return { insertion: this.decodeInsertion(zone.dataset['sbDrop']!), row: zone };
    const row = target.closest<HTMLElement>('[data-sb-pick], [data-sb-node]');
    const found = this.locate(row?.dataset['sbPick'] ?? row?.dataset['sbNode'] ?? null);
    if (!row || !found) return undefined;
    const rect = row.getBoundingClientRect();
    const fraction = (event.clientY - rect.top) / Math.max(1, rect.height);
    if (found.node.type === 'container' && fraction > .2 && fraction < .8) {
      return { insertion: { target: this.containerTarget(found.node.id) }, row };
    }
    return { insertion: { target: found.target, beforeId: fraction < .5 ? found.node.id : found.items[found.index + 1]?.id }, row };
  }

  private allowed(destination: StoryInsertion): boolean {
    const items = this.list(destination.target);
    const source = this.dragging;
    if (!source || !items || storyInsertionIndex(items, destination.beforeId) < 0) return false;
    if (source.kind === 'new') return source.type !== 'sections' || !destination.target.section;
    const from = this.locate(source.id);
    return !!from && canMoveStoryNode(from, destination, items);
  }

  dragOver(event: DragEvent): void {
    if (!this.dragging || !this.isOpen) return;
    const destination = this.dropLocation(event.target as Element, event);
    this.clearMarks();
    if (!destination || !this.allowed(destination.insertion)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = this.dragging.kind === 'new' ? 'copy' : 'move';
    this.mark(destination.row, 'sb-drop-inside');
  }

  drop(event: DragEvent): void {
    const source = this.dragging;
    if (!source || !this.isOpen) return;
    const drop = this.dropLocation(event.target as Element, event);
    try {
      if (!drop || !this.allowed(drop.insertion)) return;
      event.preventDefault();
      event.stopPropagation();
      const destination = drop.insertion;
      if (source.kind === 'new') { this.insert(source.type, destination); return; }
      const from = this.locate(source.id)!;
      const to = this.list(destination.target)!;
      this.update(() => {
        if (!moveStoryNode(from, destination, to)) return;
        this.target = destination.target;
        const section = destination.target.section;
        if (section) this.sectionSelections.set(section.blockId, section.sectionId);
        this.selectedId = from.node.id;
      });
    } finally { this.dragEnd(); }
  }

  dragEnd(): void { this.dragging = null; this.clearMarks(); }
}

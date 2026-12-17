import type { HeroStage } from './campaign-hero-preview';
import { canResetPanoramaHeadingAlignment, heroTitleFont, isHeroHeadingAlignment, panoramaHeadingAlignment, setPanoramaHeadingColor, storedPanoramaHeadingColor, setPanoramaHeadingAlignment } from './campaign-hero-preview';
import { CANVAS_SECTIONS, CanvasSectionTarget } from './canvas-section-targets';
import { CanvasTextStyle, CanvasTextTarget } from './canvas-edit-targets';
import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { CampaignStateService } from '../core/campaign-state.service';
import { PublicPartsService } from '../public-page/parts/public-parts.service';
import { DonationBoxComponent } from '../public-page/cards/donation-box.component';
import { CampaignShareComponent } from '../public-page/cards/campaign-share.component';
import { WideEditorService } from '../inspector/wide-editor';
import { StorySlidesService } from '../public-page/parts/story-slides.service';
import { blankCampaign, CAMPAIGN_SECTIONS } from '../core/campaign-defaults';
import { studioAdopt } from '../core/studio-session';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** What the preview's interactions need from the editor (the core registers it once). */
export interface PreviewHost {
  device(): 'mobile' | 'desktop';
  select(id: string): void;
  selectCanvasText(id: string): void;
  refreshCanvasHeading(): void;
  /** The large editor for a block (`hamOpenLargeEditorFor`). */
  openEditor(id: string): void;
  /** A block a simple donation page cannot design. */
  locked(id: string): boolean;
  canvasEditEnabled(): boolean;
  renameCanvasCampaign(value: string): void;
  canvasStatic(): boolean;
  canvasDesignControls(): boolean;
  openCanvasField(target: Pick<CanvasTextTarget, 'part' | 'field'>): boolean;
  openCanvasStory(blockId?: string): void;
  setCanvasColor(target: CanvasSectionTarget, field: string, value: string | null, preview: boolean): void;
  /** A mobile block shown only from the navigation menu (or null). */
  setActiveNav(id: string | null): void;
  panoramaSelectTab(id: string, preview: HTMLElement | null, scroll: boolean): void;
  renderPreview(): void;
  toast(message: string): void;
}
export interface Pencil { id: string; name: string; style: string }

/**
 * The live preview's editor interactions (v4.60), bound on `#preview` in AppComponent's template: a click selects the
 * block (and handles the page's navigation, share and donation demo actions, as the core's `#preview` listener did),
 * and the contextual edit pencil (EditPencilComponent) follows the hovered or focused block.
 */
@Injectable({ providedIn: 'root' })
export class PreviewSelectionService implements OnDestroy {
  private readonly state = inject(CampaignStateService);
  private readonly parts = inject(PublicPartsService);
  private readonly wide = inject(WideEditorService);
  private readonly slides = inject(StorySlidesService);
  host: PreviewHost | null = null;
  /** Before a click is handled (the management screen switches to design on a block click). */
  private readonly watchers: ((e: MouseEvent) => void)[] = [];
  attachHost(host: PreviewHost): void { this.host = host; }
  watch(fn: (e: MouseEvent) => void): void { this.watchers.push(fn); }
  private get h(): PreviewHost { if (!this.host) throw new Error('The preview has no editor host'); return this.host; }
  ngOnDestroy(): void { this.pencil.set(null); }

  private finishCanvasText?: () => boolean;

  readonly canvasSection = signal<{ target: CanvasSectionTarget; anchor: HTMLElement; field: string; itemId?: string } | null>(null);

  closeCanvasSection(restoreFocus = false): void {
    const current = this.canvasSection();
    this.canvasSection.set(null);
    if (restoreFocus && current?.anchor.isConnected) current.anchor.focus({ preventScroll: true });
  }

  openSectionSettings(target: CanvasSectionTarget, field = target.field): void {
    this.closeCanvasSection();
    if (this.h.openCanvasField({ part: target.part, field })) this.canvasPanel.set('inspector');
  }

  canvasSectionColor(target: CanvasSectionTarget, field: string): unknown {
    const doc = this.state.current;
    if (target.part === 'theme') return doc.theme[field];
    return doc.content[target.part === 'donationBox' ? 'donate' : target.part]?.[field];
  }

  setCanvasSectionColor(target: CanvasSectionTarget, field: string, value: string | null, preview: boolean): void {
    if (!this.canvasEnabled || this.h.locked(target.part) || !target.colors?.some(color => color.field === field)) return;
    this.h.setCanvasColor(target, field, value, preview);
  }

  openCanvasStory(blockId?: string): void {
    this.closeCanvasSection();
    this.h.openCanvasStory(blockId);
  }

  selectCanvasSection(origin: EventTarget | null): boolean {
    if (!this.canvasEnabled || this.wide.isOpen || !(origin instanceof Element)
      || origin.closest('ham-canvas-text,[contenteditable],input,textarea,select')) return false;
    const section = origin.closest<HTMLElement>('[data-part]');
    const id = section?.dataset['part'];
    const target = id && CANVAS_SECTIONS[id];
    if (!section || !target || this.h.locked(target.part)) return false;
    if (this.finishCanvasText?.() === false) return true;
    const item = origin.closest<HTMLElement>('[data-studio-item]');
    const concrete = origin.closest<HTMLElement>('[data-studio-field]');
    const field = concrete && section.contains(concrete) ? concrete.dataset['studioField'] || target.field : target.field;
    const anchor = concrete ?? origin.closest<HTMLElement>('button,a,img,video,h1,h2,h3') ?? item ?? section;
    this.hide();
    this.h.selectCanvasText(target.part);
    if (!anchor.hasAttribute('tabindex') && !anchor.matches('button,a[href]')) anchor.tabIndex = -1;
    this.canvasSection.set({ target, anchor, field, itemId: item?.dataset['studioItem'] });
    return true;
  }

  canvasKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.canvasSection()) {
      this.closeCanvasSection(true);
      event.stopPropagation();
    } else if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof HTMLElement
      && event.target.matches('[data-part][tabindex]') && this.selectCanvasSection(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  readonly canvasPanel = signal<'tree' | 'inspector' | null>(null);

  get activeSections() {
    const section = this.canvasSection();
    return section ? [section] : [];
  }

  readonly heroStage = signal<HeroStage | null>(null);

  showHeroStage(stage: HeroStage | null): void {
    if (!this.host?.canvasEditEnabled() || this.heroStage() === stage || this.finishCanvasText?.() === false) return;
    this.closeCanvasSection();
    this.hide();
    this.heroStage.set(stage);
    this.canvasPanel.set(null);
    this.h.renderPreview();
  }

  get canvasEnabled(): boolean { return this.host?.canvasEditEnabled() === true && this.heroStage() === null; }

  get designCanvasEnabled(): boolean { return this.host?.canvasEditEnabled() === true && this.host?.canvasDesignControls() === true; }

  get canvasHeroDesign() { return this.state.current.content.hero; }

  get staticCanvas(): boolean { return this.host?.canvasStatic() === true && this.heroStage() === null; }

  toggleCanvasPanel(panel: 'tree' | 'inspector'): void {
    this.canvasPanel.update(current => current === panel ? null : panel);
  }

  canEditCanvasText(target: CanvasTextTarget): boolean {
    if (!this.canvasEnabled || this.h.locked(target.part)) return false;
    const campaign = this.state.current;
    return campaign.management?.campaignKind !== 'simple' && typeof campaign.content?.[target.part]?.[target.field] === 'string';
  }

  beginCanvasText(target: CanvasTextTarget, finish: () => boolean): boolean {
    if (this.wide.isOpen || !this.canEditCanvasText(target)) return false;
    if (this.finishCanvasText?.() === false) return false;
    this.closeCanvasSection();
    this.hide();
    this.h.selectCanvasText(target.part);
    this.finishCanvasText = finish;
    return true;
  }

  endCanvasText(finish: () => boolean): void {
    if (this.finishCanvasText === finish) this.finishCanvasText = undefined;
  }

  canvasSourceText(target: CanvasTextTarget): string {
    return this.state.current.content[target.part]?.[target.field] ?? '';
  }

  commitCanvasText(target: CanvasTextTarget, baseline: string, value: string): void {
    if (!this.canEditCanvasText(target)) return;
    const part = this.state.current.content[target.part];
    if (part[target.field] !== baseline || value === baseline) return;
    if (target.businessName) {
      if (value.trim()) this.h.renameCanvasCampaign(value.trim());
      return;
    }
    this.state.change(() => { part[target.field] = value; });
  }

  storedCanvasColor(target: CanvasTextTarget, control: CanvasTextStyle): string | undefined {
    if (!this.canEditCanvasText(target) || control.kind !== 'color') return undefined;
    const part = this.state.current.content[target.part];
    if (this.canResetCanvasAlignment(target)) return storedPanoramaHeadingColor(part, control.field === 'subtitleColor' ? 'subtitle' : 'title');
    const value = part[control.field];
    return typeof value === 'string' ? value : undefined;
  }

  canResetCanvasAlignment(target: CanvasTextTarget): boolean {
    return this.canEditCanvasText(target) && target.part === 'hero'
      && this.state.current.template === 'panorama';
  }

  warnCanvasContrast(target: CanvasTextTarget): boolean {
    return target.part === 'hero' && this.state.current.content.hero?.openingLayout === 'wide';
  }

  canvasAlignmentChoice(target: CanvasTextTarget, control: CanvasTextStyle, effective: string): string {
    if (!this.canResetCanvasAlignment(target)) return effective;
    return panoramaHeadingAlignment(this.state.current.content.hero, control.field === 'subtitleAlign' ? 'subtitle' : 'title');
  }

  setCanvasStyle(target: CanvasTextTarget, control: CanvasTextStyle, raw: string): void {
    if (!this.canEditCanvasText(target) || !target.styles?.includes(control)) return;
    const part = this.state.current.content[target.part];
    const value = control.kind === 'font' ? heroTitleFont(raw) : control.kind === 'color' || control.kind === 'align' ? raw : Number(raw);
    if (control.kind === 'color' && !/^#[0-9a-f]{6}$/i.test(raw)) return;
    if (control.kind === 'color' && this.canResetCanvasAlignment(target)) {
      this.state.change(() => setPanoramaHeadingColor(part, control.field === 'subtitleColor' ? 'subtitle' : 'title', raw));
      return;
    }
    if (control.kind === 'size' && (!Number.isInteger(value) || Number(value) < (control.min ?? 10) || Number(value) > (control.max ?? 100))) return;
    if (control.kind === 'align') {
      if (!isHeroHeadingAlignment(raw)) return;
      if (this.canResetCanvasAlignment(target)) {
        const line = control.field === 'subtitleAlign' ? 'subtitle' : 'title';
        const refresh = part.openingLayout === 'wide' ? () => this.h.refreshCanvasHeading() : true;
        this.state.change(() => setPanoramaHeadingAlignment(part, line, raw), refresh);
        return;
      }
    }
    if (control.kind === 'weight' && ![400, 500, 600, 700, 800, 900].includes(Number(value))) return;
    if ((part[control.field] ?? '') === value) return;
    this.state.change(() => {
      if (control.kind === 'font' && !value) delete part[control.field];
      else part[control.field] = value;
    });
  }

  resetCanvasStyles(target: CanvasTextTarget, controls: readonly CanvasTextStyle[]): void {
    if (!this.canEditCanvasText(target)) return;
    const overrides = this.state.current.content[target.part];
    const defaults = blankCampaign().content[target.part];
    const wide = target.part === 'hero' && overrides.openingLayout === 'wide';
    const resetAlignment = this.canResetCanvasAlignment(target);
    const changes = controls.filter(control => {
      if (!target.styles?.includes(control)) return false;
      if (resetAlignment && control.kind === 'color') {
        return storedPanoramaHeadingColor(overrides, control.field === 'subtitleColor' ? 'subtitle' : 'title') !== undefined;
      }
      if (resetAlignment && control.kind === 'align') {
        return canResetPanoramaHeadingAlignment(overrides, control.field === 'subtitleAlign' ? 'subtitle' : 'title');
      }
      return wide ? Object.hasOwn(overrides, control.field) : overrides[control.field] !== defaults?.[control.field];
    });
    if (!changes.length) return;
    this.state.change(() => {
      for (const { field, kind } of changes) {
        if (resetAlignment && kind === 'color') {
          setPanoramaHeadingColor(overrides, field === 'subtitleColor' ? 'subtitle' : 'title', null);
        } else if (resetAlignment && kind === 'align') {
          setPanoramaHeadingAlignment(overrides, field === 'subtitleAlign' ? 'subtitle' : 'title', 'default');
        } else if (wide || defaults?.[field] === undefined) delete overrides[field];
        else overrides[field] = defaults[field];
      }
    });
  }

  openCanvasSettings(target: CanvasTextTarget): void {
    if (!this.canEditCanvasText(target)) return;
    if (this.h.openCanvasField({ part: target.settingsPart ?? target.part, field: target.field })) this.canvasPanel.set('inspector');
  }

  private shareData(): { url: string; title: string; text: string } {
    const c = (this.state.current as any).content, sh = c.share || {}; const url = String(sh.url || '').trim() || location.href;
    return { url, title: c.hero.title, text: String(sh.message || '').trim() || c.hero.title };
  }

  /** A click in the preview. */
  onClick(e: any): void {
    if (this.canvasEnabled && e.target instanceof Element && e.target.closest('ham-canvas-text')) return;
    const nativeControl = e.target instanceof Element && e.target.closest(
      'input,textarea,select,[data-donation-choice],[data-donation-other],[data-hc-view],[data-nav-target],[data-nav-dropdown],[data-nav-more],[data-menu-toggle],[data-ham-panorama-tab],[data-ham-view],[data-sb-slide],[data-ham-slide-nav],[data-ham-slide-dot],[data-hcc-search],.hc-carousel-nav,.donors-sort-wrap'
    );
    if (!nativeControl && this.selectCanvasSection(e.target)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    this.closeCanvasSection();
    // A panorama panel's view buttons (grid / list) change the panel only.
    const modeButton = e.target.closest('.ham-panorama-tab-panel [data-ham-view]');
    if (modeButton) {
      const panel = modeButton.closest('.ham-panorama-tab-panel');
      if (panel) {
        panel.dataset['hamViewMode'] = modeButton.dataset['hamView'] || 'grid';
        panel.querySelectorAll('[data-ham-view]').forEach((el: HTMLElement) => { const on = el === modeButton; el.classList.toggle('ham-view-active', on); el.setAttribute('aria-pressed', String(on)); });
        e.preventDefault(); e.stopPropagation(); return;
      }
    }
    for (const w of this.watchers) w(e);
    // An ambassador's profile link is followed, not handled by the editor.
    if (e.target.closest('.ambassador-profile-link')) e.stopPropagation();
    this.act(e);
    // A story gallery's arrows step its slideshow.
    const b = e.target.closest('[data-sb-slide]');
    if (b) { e.preventDefault(); e.stopPropagation(); const g = b.closest('.sb-gallery'); if (g) this.slides.step(g, b.dataset.sbSlide === 'prev' ? -1 : 1); }
  }
  /** The page's own actions, then the block's selection (the core's former `#preview` click handler). */
  private act(e: any): void {
    const h = this.h, doc = this.state.current as any, q = (s: string): any => document.querySelector(s);
    if(e.target.closest('[data-nav-dropdown],[data-nav-more]'))return;const navLink=e.target.closest('[data-nav-target]');if(navLink){const target=navLink.dataset.navTarget;
 if(h.device()==='desktop'&&doc.template==='panorama'&&['story','donors','ambassadors','comments','updates','sponsors'].includes(target)){
   const wrap=q('#preview .ham-panorama-tabs');const tabButton=wrap?.querySelector('[data-ham-panorama-tab="'+target+'"]');
   if(tabButton){h.panoramaSelectTab(target,q('#preview'),true);return;}
 }
 if(h.device()==='mobile'){h.setActiveNav(doc.content.nav.placement?.[target]==='menu'?target:null);h.renderPreview();}const section=q('#preview [data-part="'+target+'"]');if(section){section.scrollIntoView({behavior:'smooth',block:'start'});/* v4.53: the navigation renders the chosen link */if(q('#preview .nav-component'))this.parts.nav?.choose(target,navLink.textContent)}return}if(e.target.closest('[data-menu-toggle]'))return;if(e.target.closest('[data-ambassador]')){h.toast('הצטרפות לשגרירים תחובר לתהליך הקיים ב־HAMONYM');return}if(e.target.closest('[data-menu-item]')){h.toast('ניווט לעמוד הקמפיין יחובר במימוש Angular');return}// v4.53: the donation box renders its choice and its "other amount" field (DonationBoxComponent).
if(e.target.closest('[data-donation-other]')){
 const box=DonationBoxComponent.of(e.target.closest('.donation-box'));
 if(box&&box.hasEntry){box.showEntry(true);e.target.closest('.donation-box').querySelector('.donation-custom-entry input')?.focus()}
 box?.choose('other');return;
}
if(e.target.closest('[data-donation-choice]')){
 const btn=e.target.closest('[data-donation-choice]'),box=DonationBoxComponent.of(btn.closest('.donation-box'));
 box?.choose(btn.dataset.donationChoice);box?.showEntry(false);return;
}
if(e.target.closest('[data-donation-continue]')){h.toast('המשך התרומה יחובר למנוע התרומות הקיים ב־HAMONYM');return}if(e.target.closest('[data-donate]')){h.toast('כפתור התרומה יחובר לתהליך התרומה הקיים ב־HAMONYM');return}if(e.target.closest('[data-share]')){/* v4.53: the share block renders its options (CampaignShareComponent) */const share=CampaignShareComponent.of(q('#preview .share-options')?.closest('.campaign-share'));share?.toggle();return}if(e.target.closest('[data-copy]')){const link=this.shareData().url;const fallback=()=>{const input=document.createElement('textarea');input.value=link;input.style.position='fixed';input.style.opacity='0';document.body.appendChild(studioAdopt(input));input.select();try{document.execCommand('copy');h.toast('הקישור הועתק')}catch{h.toast('לא ניתן להעתיק קישור')}input.remove()};if(navigator.clipboard?.writeText)navigator.clipboard.writeText(link).then(()=>h.toast('הקישור הועתק')).catch(fallback);else fallback();return}if(e.target.closest('[data-share-whatsapp]')){const link=this.shareData().url;window.open('https://wa.me/?text='+encodeURIComponent(this.shareData().text+'\n'+link),'_blank','noopener,noreferrer');return}if(e.target.closest('[data-share-facebook]')){window.open('https://www.facebook.com/sharer/sharer.php?u='+encodeURIComponent(this.shareData().url),'_blank','noopener,noreferrer');return}if(e.target.closest('[data-share-telegram]')){const d=this.shareData();window.open('https://t.me/share/url?url='+encodeURIComponent(d.url)+'&text='+encodeURIComponent(d.text),'_blank','noopener,noreferrer');return}if(e.target.closest('[data-share-native]')){const link=this.shareData().url;if(navigator.share)navigator.share(this.shareData()).catch(()=>{});else h.toast('שיתוף מערכת אינו זמין בדפדפן זה');return}if(e.target.closest('[data-load],[data-donors-search],[data-hcc-search],.donors-sort-wrap,.hc-carousel-nav,.ambassador-profile-link,[data-ham-slide-nav],[data-ham-slide-dot],.ham-footer-news-form'))return;const el=e.target.closest('[data-part]');if(el)h.select(el.dataset.part)
  }

  // ---- the contextual edit pencil ----
  readonly pencil = signal<Pencil | null>(null);
  private hoverPart: HTMLElement | null = null;
  private hoverRevision = -1;
  private lastPointer: { x: number; y: number; type: string } | null = null;
  private ignoredClickUntil = 0;
  private resolvePart(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element) || target.closest('ham-canvas-text')) return null;
    const part = target.closest<HTMLElement>('#preview [data-part].editable');
    return part && document.getElementById('preview')?.contains(part) ? part : null;
  }
  hide(): void {
    this.pencil.set(null);
    if (this.hoverPart && this.hoverRevision === this.parts.revision) this.parts.setHover(null);
    this.hoverPart = null;
  }
  private show(part: HTMLElement): void {
    const id = part.dataset['part'];
    if (!id || this.wide.isOpen || this.h.locked(id)) { this.hide(); return; }
    if (this.hoverPart === part && this.hoverRevision === this.parts.revision) return;
    this.hide();
    this.hoverPart = part; this.hoverRevision = this.parts.revision;
    this.parts.setHover(id);
    if (this.canvasEnabled) return;
    // The pencil lives outside the rendered campaign: a render may replace `part` before the click ends.
    const name = CAMPAIGN_SECTIONS.find((item: string[]) => item[0] === id)?.[1] || 'הרכיב';
    const rect = part.getBoundingClientRect();
    this.pencil.set({ id, name, style: `position: fixed !important; z-index: 2147483000 !important; inset: ${Math.max(8, rect.top + 10)}px auto auto ${Math.max(8, rect.left + 10)}px !important;` });
  }
  /** `#preview` pointerover / pointermove: the hovered block gets the pencil. */
  hover(e: PointerEvent): void {
    if (e.target instanceof Element && e.target.closest('ham-canvas-text')) { this.lastPointer = null; this.hide(); return; }
    if (e.type === 'pointermove') this.lastPointer = { x: e.clientX, y: e.clientY, type: e.pointerType };
    if (e.pointerType === 'touch' || this.wide.isOpen) return;
    const part = this.resolvePart(e.target); if (part) this.show(part);
  }
  /** The pointer left the preview: a render no longer re-hovers under it. */
  leave(): void { this.lastPointer = null; this.hide(); }
  /** A touch on a block (not on its own controls) shows the pencil. */
  pointerDown(e: PointerEvent): void {
    if (e.target instanceof Element && e.target.closest('ham-canvas-text')) { this.hide(); return; }
    if (e.pointerType !== 'touch') return;
    const part = this.resolvePart(e.target);
    if (part && !(e.target instanceof Element && e.target.closest('button,a,input,textarea,select,[role="button"]'))) this.show(part);
  }
  focusIn(e: FocusEvent): void {
    if (e.target instanceof Element && e.target.closest('ham-canvas-text')) { this.hide(); return; }
    const part = this.resolvePart(e.target); if (part) this.show(part);
  }
  /** After a render the page is new: the block under a pointer that did not move is hovered again. */
  afterRender(): void {
    if (this.canvasSection() && !this.canvasSection()?.anchor.isConnected) this.closeCanvasSection();
    const at = this.lastPointer;
    if (!at || at.type === 'touch') return;
    requestAnimationFrame(() => {
      if (this.wide.isOpen) return;
      const target = document.elementFromPoint(at.x, at.y);
      if (target instanceof Element && target.closest('[data-ham-preview-edit]')) return;
      const part = this.resolvePart(target);
      if (part) this.show(part);
    });
  }
  /** The pencil opens the large editor on the first press; a later click (keyboard, assistive tech) also does. */
  pencilDown(e: PointerEvent, id: string): void { e.preventDefault(); e.stopPropagation(); this.h.openEditor(id); this.ignoredClickUntil = performance.now() + 450; }
  pencilClick(e: MouseEvent, id: string): void { e.preventDefault(); e.stopPropagation(); if (performance.now() < this.ignoredClickUntil) return; this.h.openEditor(id); }
}

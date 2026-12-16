import { StudioColorComponent } from './studio-color.component';
import { CanvasToolbarDirective } from './canvas-toolbar.directive';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, HostListener, Input, NgZone, OnDestroy, ViewChild, inject } from '@angular/core';
import { HERO_TITLE_FONTS } from './campaign-hero-preview';
import { CanvasTextStyle, CanvasTextTarget, normalizeCanvasText } from './canvas-edit-targets';
import { STUDIO_CANVAS_SELECTION } from './canvas-edit-targets';

@Component({
  selector: 'ham-canvas-text',
  standalone: true,
  imports: [NgTemplateOutlet, CanvasToolbarDirective, StudioColorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (tag) {
      @case ('h1') { <h1 [class]="textClass" [attr.style]="activeHeadingStyle"><ng-container *ngTemplateOutlet="textEditor" /></h1> }
      @case ('span') { <span [attr.style]="activeHeadingStyle"><ng-container *ngTemplateOutlet="textEditor" /></span> }
      @case ('h3') { <h3 [class]="textClass" [attr.style]="activeHeadingStyle"><ng-container *ngTemplateOutlet="textEditor" /></h3> }
      @case ('p') { <p [class]="textClass" [attr.style]="activeHeadingStyle"><ng-container *ngTemplateOutlet="textEditor" /></p> }
      @default { <h2 [class]="textClass" [attr.style]="activeHeadingStyle"><ng-container *ngTemplateOutlet="textEditor" /></h2> }
    }
    <ng-template #textEditor>
      <span #entry class="canvas-text-entry" tabindex="0"
        [attr.contenteditable]="editing ? 'plaintext-only' : null"
        [attr.role]="editing ? 'textbox' : 'button'" [attr.aria-invalid]="invalid || null"
        [attr.aria-label]="target.label" enterkeyhint="done" dir="auto"
        [textContent]="editing ? baseline : value" (click)="begin($event)" (keydown)="editKey($event)"></span>
    </ng-template>
    @if (editing && toolbarOrigin; as origin) {
      <div class="canvas-text-actions" [hamCanvasToolbar]="origin" role="toolbar" [attr.aria-label]="target.label" (click)="$event.stopPropagation()">
          @for (control of quickStyles; track control.field) {
            @let value = effective[control.kind];
            @switch (control.kind) {
              @case ('font') { <select class="canvas-font" aria-label="גופן" [attr.title]="value" [value]="value" (change)="setStyle(control, $any($event.target).value)">
                @if (effectiveFont) { <option [selected]="value === effectiveFont" [value]="effectiveFont" disabled>{{ effectiveFont }}</option> }
                <option value="">ברירת מחדל</option>
                @for (font of fonts; track font) { <option [selected]="value === font" [value]="font">{{ font }}</option> }
              </select> }
              @case ('weight') { <select class="canvas-weight" aria-label="משקל" [value]="value" (change)="setStyle(control, $any($event.target).value)">
                <option [selected]="!weights.includes(+value)" [value]="value" disabled>{{ value }}</option>
                @for (weight of weights; track weight) { <option [selected]="+value === weight" [value]="weight">{{ weightLabels[weight] }}</option> }
              </select> }
              @case ('size') { <input type="number" [min]="control.min ?? 10" [max]="control.max ?? 100" aria-label="גודל בפיקסלים" title="px" [value]="value" (change)="setStyle(control, $any($event.target).value)" /> }
              @case ('color') { <ham-studio-color [value]="selection.storedCanvasColor(target, control)" [effectiveValue]="value" [resettable]="true" [checkContrast]="contrastRequired" (colorPreview)="previewColor($event)" (colorCommit)="commitColor(control, $event)" /> }
              @case ('align') {
                @let alignment = selection.canvasAlignmentChoice(target, control, value);
                <div class="canvas-align" role="group" aria-label="יישור">
                  @for (choice of alignments; track choice.value) {
                    <button type="button" [attr.aria-pressed]="activeAlignment(alignment) === choice.value"
                      (click)="setStyle(control, choice.value)">
                      <svg aria-hidden="true" viewBox="0 0 16 14" width="13" height="12"><path [attr.d]="choice.icon" /></svg>
                      {{ choice.label }}
                    </button>
                  }
                </div>
              }
            }
          }
        <button type="button" title="איפוס עיצוב האלמנט" aria-label="איפוס עיצוב האלמנט" (click)="resetStyles()">&#8634;</button>
        <button type="button" title="כל הגדרות האלמנט" aria-label="כל הגדרות האלמנט" (click)="settings()">&#9881;</button>
        <button type="button" title="סיום עריכה" aria-label="סיום עריכה" (click)="finish(true)">&#10003;</button>
      </div>
      @if (invalid) { <span class="canvas-title-error" role="alert">יש להזין שם לקמפיין</span> }
    }
  `,
  host: { '[class.canvas-inline-text]': 'tag === "span"' },
  styles: [`
    :host { display: block; position: relative; min-inline-size: 0; }
    :host(.canvas-inline-text) { display: inline; }
    .canvas-text-entry {
      display: inline-block; min-inline-size: 1ch; min-block-size: 1lh; max-inline-size: 100%;
      color: inherit; font: inherit; cursor: text; overflow-wrap: anywhere;
      border-radius: 3px; outline-offset: 3px;
    }
    .canvas-text-entry:is(:hover,:focus-visible,[contenteditable]) { outline: 1px solid #9876bf; }
    .canvas-text-actions {
      position: fixed; inset: auto; margin: 0; visibility: hidden; overflow: auto;
      align-items: center; justify-content: center; flex-wrap: wrap; gap: 5px;
      width: max-content; min-block-size: 40px;
      box-sizing: border-box; padding: 6px 8px; border: 1px solid #ded5e8; border-radius: 8px;
      background: #fff; color: #313746; box-shadow: 0 4px 15px #4d3e6420;
      direction: rtl; font: 600 12px/1.4 Heebo, Arial, sans-serif;
    }
    .canvas-text-actions:popover-open { display: flex; }
    .canvas-text-actions :is(input,select,button) {
      min-inline-size: 0; flex: none; block-size: 30px; box-sizing: border-box;
      padding: 2px 5px; border: 1px solid #e2e3e6; border-radius: 5px; background: #fff; color: inherit; font: inherit;
    }
    .canvas-text-actions > button { inline-size: 30px; cursor: pointer; }
    .canvas-font { inline-size: 142px; white-space: nowrap; }
    .canvas-weight { inline-size: 94px; }
    .canvas-align {
      display: flex; flex: none; gap: 2px; padding: 1px;
      border: 1px solid #e0e5e2; border-radius: 6px; background: #f5f7f6;
    }
    .canvas-align button { display: flex; align-items: center; gap: 3px; white-space: nowrap; cursor: pointer; }
    .canvas-align svg { fill: none; stroke: currentColor; stroke-width: 1.4; }
    .canvas-align button[aria-pressed="true"] { background: #e2eeeb; border-color: #95bbae; color: #21695f; }
    .canvas-text-actions[data-compact-toolbar] { gap: 4px; padding: 4px; }
    .canvas-text-actions[data-compact-toolbar] .canvas-align svg { display: none; }
    .canvas-text-actions[data-compact-toolbar] .canvas-font { inline-size: 118px; }
    .canvas-text-actions[data-compact-toolbar] .canvas-weight { inline-size: 71px; }
    .canvas-text-actions input[type="number"] { inline-size: 54px; }
    .canvas-title-error { position: absolute; z-index: 13; inset-block-start: 100%; inset-inline-start: 0; background: #fff; color: #991b1b; font: 600 12px/1.5 Heebo, Arial, sans-serif; }
  `],
})
export class CanvasTextComponent implements OnDestroy {
  @Input({ required: true }) target!: CanvasTextTarget;
  @Input() value = '';
  @Input() tag: 'h1' | 'h2' | 'h3' | 'p' | 'span' = 'h2';
  @Input() textClass = '';
  @Input() headingStyle = '';
  @ViewChild(StudioColorComponent) private colorPicker?: StudioColorComponent;
  private draftColor: string | null = null;
  private readonly zone = inject(NgZone);
  private outsidePointer?: AbortController;
  get contrastRequired(): boolean { return this.selection.warnCanvasContrast(this.target); }
  get activeHeadingStyle(): string {
    return this.draftColor ? this.headingStyle + ';color:' + this.draftColor : this.headingStyle;
  }
  previewColor(value: string | null): void {
    this.draftColor = value;
    this.cdr.detectChanges();
  }
  commitColor(control: CanvasTextStyle, value: string | null): void {
    if (value === null) {
      this.selection.resetCanvasStyles(this.target, [control]);
      this.refreshEffectiveStyle();
    } else this.setStyle(control, value);
  }
  @ViewChild('entry') private entry?: ElementRef<HTMLSpanElement>;
  get quickStyles() {
    if (!this.selection.canEditCanvasText(this.target)) return [];
    return this.target.styles ?? [];
  }
  readonly fonts = HERO_TITLE_FONTS;
  readonly weights = [400, 500, 600, 700, 800, 900];
  readonly weightLabels: Record<number, string> = { 400: 'רגיל', 500: 'בינוני', 600: 'חצי מודגש', 700: 'מודגש', 800: 'כבד', 900: 'שמן מאוד' };
  readonly alignments = [
    { value: 'right', label: 'ימין', icon: 'M1 2h14M6 5h9M1 8h14M6 11h9' },
    { value: 'center', label: 'מרכז', icon: 'M1 2h14M4 5h8M1 8h14M4 11h8' },
    { value: 'left', label: 'שמאל', icon: 'M1 2h14M1 5h9M1 8h14M1 11h9' },
  ];

  activeAlignment(value: string): string {
    if (value === 'start') return 'right';
    if (value === 'end') return 'left';
    return value || 'center';
  }
  readonly selection = inject(STUDIO_CANVAS_SELECTION);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly element = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly switchTarget = () => this.finish(true, false);
  editing = false;
  baseline = '';
  private sourceBaseline = '';
  invalid = false;
  get toolbarOrigin(): HTMLElement | undefined { return this.entry?.nativeElement; }
  effective = { font: '', size: '', weight: '', color: '', align: 'center' };
  effectiveFont = '';


  begin(event: MouseEvent | KeyboardEvent): void {
    event.stopPropagation();
    const entry = this.entry?.nativeElement;
    if (!entry || this.editing || !this.selection.beginCanvasText(this.target, this.switchTarget)) return;
    this.baseline = this.value;
    this.sourceBaseline = this.selection.canvasSourceText(this.target);
    this.editing = true;
    const listener = this.outsidePointer = new AbortController();
    this.zone.runOutsideAngular(() => {
      entry.ownerDocument.addEventListener('pointerdown', event => {
        if (event.target instanceof Node && !this.element.contains(event.target)) {
          this.zone.run(() => this.finish(true, false));
        }
      }, { signal: listener.signal });
    });
    const win = entry.ownerDocument.defaultView;
    this.readEffectiveStyle(entry);
    this.cdr.detectChanges();
    entry.focus({ preventScroll: true });
    const caretDocument = entry.ownerDocument as Document & {
      caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
    };
    const selection = win?.getSelection();
    if (!selection) return;
    const caret = 'clientX' in event ? caretDocument.caretPositionFromPoint?.(event.clientX, event.clientY) : null;
    const fallback = 'clientX' in event && !caret ? caretDocument.caretRangeFromPoint?.(event.clientX, event.clientY) : null;
    const node = caret?.offsetNode ?? fallback?.startContainer;
    if (node && entry.contains(node)) selection.collapse(node, caret?.offset ?? fallback?.startOffset ?? 0);
    else selection.collapse(entry, entry.childNodes.length);
  }

  private readEffectiveStyle(entry: HTMLElement): void {
    const style = entry.ownerDocument.defaultView?.getComputedStyle(entry);
    if (!style) return;
    const family = style.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const firstFont = family === 'CEX Noto Hebrew' ? 'Noto Sans Hebrew' : family;
    const components = style.color.match(/\d+(?:\.\d+)?/g);
    const color = components && components.length >= 3
      ? '#' + components.slice(0, 3).map(value => Math.round(Number(value)).toString(16).padStart(2, '0')).join('')
      : '#332d43';
    const font = this.fonts.find(name => name.toLowerCase() === firstFont.toLowerCase());
    this.effective = { font: font ?? firstFont, size: String(Math.round(parseFloat(style.fontSize))), weight: style.fontWeight, color, align: style.textAlign };
    this.effectiveFont = font ? '' : firstFont;
  }

  setStyle(control: CanvasTextStyle, value: string): void {
    this.selection.setCanvasStyle(this.target, control, value);
    this.refreshEffectiveStyle();
  }

  resetStyles(): void {
    this.selection.resetCanvasStyles(this.target, this.quickStyles);
    this.refreshEffectiveStyle();
  }

  private refreshEffectiveStyle(): void {
    requestAnimationFrame(() => {
      const entry = this.entry?.nativeElement;
      if (this.editing && entry?.isConnected) {
        this.readEffectiveStyle(entry);
        this.cdr.detectChanges();
      }
    });
  }

  editKey(event: KeyboardEvent): void {
    if (!this.editing && event.key === " ") { event.preventDefault(); this.begin(event); return; }
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    if (!this.editing && event.key === 'Enter') { this.begin(event); return; }
    event.stopPropagation();
    this.finish(event.key === 'Enter');
  }

  @HostListener('focusout', ['$event'])
  outsideFocus(event: FocusEvent): void {
    if (this.editing && event.relatedTarget instanceof Node && !this.element.contains(event.relatedTarget)) this.finish(true, false);
  }

  @HostListener('keydown.escape', ['$event'])
  cancelFromToolbar(event: KeyboardEvent): void {
    if (!this.editing || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    this.finish(false);
  }

  settings(): void {
    if (this.finish(true, false)) this.selection.openCanvasSettings(this.target);
  }

  finish(commit: boolean, focus = true): boolean {
    if (!this.editing) return true;
    const entry = this.entry?.nativeElement;
    const value = normalizeCanvasText(entry?.innerText ?? this.baseline);
    if (commit && this.target.businessName && !value.trim()) {
      this.invalid = true;
      entry?.focus({ preventScroll: true });
      this.cdr.markForCheck();
      return false;
    }
    this.colorPicker?.close(commit);
    this.outsidePointer?.abort();
    this.outsidePointer = undefined;
    this.editing = false;
    this.invalid = false;
    this.selection.endCanvasText(this.switchTarget);
    if (entry) entry.textContent = commit ? value : this.baseline;
    if (commit && value !== this.baseline) this.selection.commitCanvasText(this.target, this.sourceBaseline, value);
    if (this.element.isConnected) {
      this.cdr.detectChanges();
      if (focus) entry?.focus({ preventScroll: true });
    }
    return true;
  }

  ngOnDestroy(): void {
    this.outsidePointer?.abort();
    this.selection.endCanvasText(this.switchTarget);
  }
}

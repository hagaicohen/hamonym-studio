import { CanvasToolbarDirective } from './canvas-toolbar.directive';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, HostListener, Input, OnDestroy, ViewChild, inject } from '@angular/core';
import { HERO_TITLE_FONTS } from './campaign-hero-preview';
import { CanvasTextStyle, CanvasTextTarget, normalizeCanvasText } from './canvas-edit-targets';
import { PreviewSelectionService } from './preview-selection.service';

@Component({
  selector: 'ham-canvas-text',
  standalone: true,
  imports: [NgTemplateOutlet, CanvasToolbarDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (tag) {
      @case ('h1') { <h1 [attr.style]="headingStyle"><ng-container *ngTemplateOutlet="textEditor" /></h1> }
      @case ('p') { <p [attr.style]="headingStyle"><ng-container *ngTemplateOutlet="textEditor" /></p> }
      @default { <h2 [attr.style]="headingStyle"><ng-container *ngTemplateOutlet="textEditor" /></h2> }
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
              @case ('font') { <select aria-label="גופן" [value]="value" (change)="setStyle(control, $any($event.target).value)">
                @if (effectiveFont) { <option [selected]="value === effectiveFont" [value]="effectiveFont" disabled>{{ effectiveFont }}</option> }
                <option value="">ברירת מחדל</option>
                @for (font of fonts; track font) { <option [selected]="value === font" [value]="font">{{ font }}</option> }
              </select> }
              @case ('weight') { <select aria-label="משקל" [value]="value" (change)="setStyle(control, $any($event.target).value)">
                <option [selected]="!weights.includes(+value)" [value]="value" disabled>{{ value }}</option>
                @for (weight of weights; track weight) { <option [selected]="+value === weight" [value]="weight">{{ weight }}</option> }
              </select> }
              @case ('size') { <input type="number" [min]="control.min ?? 10" [max]="control.max ?? 100" aria-label="גודל בפיקסלים" title="px" [value]="value" (change)="setStyle(control, $any($event.target).value)" /> }
              @case ('align') {
                @let alignment = selection.canvasAlignmentChoice(target, control, value);
                <select aria-label="יישור" (change)="setStyle(control, $any($event.target).value)">
                  @if (selection.canResetCanvasAlignment(target)) {
                    <option value="" [selected]="alignment === ''">ברירת מחדל (מרכז)</option>
                  }
                  <option value="right" [selected]="alignment === 'right' || alignment === 'start'">ימין</option>
                  <option value="center" [selected]="alignment === 'center'">מרכז</option>
                  <option value="left" [selected]="alignment === 'left' || alignment === 'end'">שמאל</option>
                </select>
              }
              @case ('color') { <input type="color" aria-label="צבע" [value]="value || '#332d43'" (change)="setStyle(control, $any($event.target).value)" /> }
            }
          }
        <button type="button" title="איפוס עיצוב האלמנט" aria-label="איפוס עיצוב האלמנט" (click)="resetStyles()">&#8634;</button>
        <button type="button" title="כל הגדרות האלמנט" aria-label="כל הגדרות האלמנט" (click)="settings()">&#9881;</button>
        <button type="button" title="סיום עריכה" aria-label="סיום עריכה" (click)="finish(true)">&#10003;</button>
      </div>
      @if (invalid) { <span class="canvas-title-error" role="alert">יש להזין שם לקמפיין</span> }
    }
  `,
  styles: [`
    :host { display: block; position: relative; min-inline-size: 0; }
    .canvas-text-entry {
      display: inline-block; min-inline-size: 1ch; min-block-size: 1lh; max-inline-size: 100%;
      color: inherit; font: inherit; cursor: text; overflow-wrap: anywhere;
      border-radius: 3px; outline-offset: 3px;
    }
    .canvas-text-entry:is(:hover,:focus-visible,[contenteditable]) { outline: 1px solid #9876bf; }
    .canvas-text-actions {
      position: fixed; inset: auto; margin: 0; visibility: hidden; overflow: auto;
      align-items: center; justify-content: center; flex-wrap: wrap; gap: 5px;
      inline-size: max-content; min-block-size: 40px;
      box-sizing: border-box; padding: 4px 6px; border: 1px solid #ded5e8; border-radius: 8px;
      background: #fff; color: #313746; box-shadow: 0 4px 15px #4d3e6420;
      direction: rtl; font: 600 12px/1.4 Heebo, Arial, sans-serif;
    }
    .canvas-text-actions:popover-open { display: flex; }
    .canvas-text-actions :is(input,select,button) {
      min-inline-size: 0; max-inline-size: 105px; block-size: 30px; box-sizing: border-box;
      padding: 2px 5px; border: 1px solid #e2e3e6; border-radius: 5px; background: #fff; color: inherit; font: inherit;
    }
    .canvas-text-actions button { inline-size: 30px; cursor: pointer; }
    .canvas-text-actions input[type="number"] { inline-size: 54px; }
    .canvas-text-actions input[type="color"] { inline-size: 34px; }
    .canvas-title-error { position: absolute; z-index: 13; inset-block-start: 100%; inset-inline-start: 0; background: #fff; color: #991b1b; font: 600 12px/1.5 Heebo, Arial, sans-serif; }
  `],
})
export class CanvasTextComponent implements OnDestroy {
  @Input({ required: true }) target!: CanvasTextTarget;
  @Input() value = '';
  @Input() tag: 'h1' | 'h2' | 'p' = 'h2';
  @Input() headingStyle = '';
  @ViewChild('entry') private entry?: ElementRef<HTMLSpanElement>;
  get quickStyles() {
    if (!this.selection.canEditCanvasText(this.target)) return [];
    return this.target.styles ?? [];
  }
  readonly fonts = HERO_TITLE_FONTS;
  readonly weights = [400, 500, 600, 700, 800, 900];
  readonly selection = inject(PreviewSelectionService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly element = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly switchTarget = () => this.finish(true, false);
  editing = false;
  baseline = '';
  invalid = false;
  get toolbarOrigin(): HTMLElement | undefined { return this.entry?.nativeElement; }
  effective = { font: '', size: '', weight: '', color: '', align: 'center' };
  effectiveFont = '';


  begin(event: MouseEvent | KeyboardEvent): void {
    event.stopPropagation();
    const entry = this.entry?.nativeElement;
    if (!entry || this.editing || !this.selection.beginCanvasText(this.target, this.switchTarget)) return;
    this.baseline = this.value;
    this.editing = true;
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
        this.cdr.markForCheck();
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

  @HostListener('document:pointerdown', ['$event'])
  outsidePress(event: PointerEvent): void {
    if (this.editing && event.target instanceof Node && !this.element.contains(event.target)) this.finish(true, false);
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
    this.editing = false;
    this.invalid = false;
    this.selection.endCanvasText(this.switchTarget);
    if (entry) entry.textContent = commit ? value : this.baseline;
    if (commit && value !== this.baseline) this.selection.commitCanvasText(this.target, this.baseline, value);
    if (this.element.isConnected) {
      this.cdr.detectChanges();
      if (focus) entry?.focus({ preventScroll: true });
    }
    return true;
  }

  ngOnDestroy(): void { this.selection.endCanvasText(this.switchTarget); }
}

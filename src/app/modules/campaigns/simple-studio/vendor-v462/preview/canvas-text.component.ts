import { ManagementViewService } from '../management/management-view.service';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, HostListener, Input, OnDestroy, ViewChild, inject } from '@angular/core';
import { HERO_TITLE_FONTS } from './campaign-hero-preview';
import { CanvasTextTarget, normalizeCanvasText } from './canvas-edit-targets';
import { PreviewSelectionService } from './preview-selection.service';

@Component({
  selector: 'ham-canvas-text',
  standalone: true,
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (tag) {
      @case ('h1') { <h1 [attr.style]="headingStyle"><ng-container *ngTemplateOutlet="textEditor" /></h1> }
      @case ('p') { <p [attr.style]="headingStyle"><ng-container *ngTemplateOutlet="textEditor" /></p> }
      @default { <h2 [attr.style]="headingStyle"><ng-container *ngTemplateOutlet="textEditor" /></h2> }
    }
    <ng-template #textEditor>
      @if (editing && !target.businessName) {
        <span #entry class="canvas-text-entry" contenteditable="plaintext-only" role="textbox" aria-multiline="false" enterkeyhint="done"
          [attr.aria-label]="target.label" [textContent]="baseline" (keydown)="editKey($event)" (click)="$event.stopPropagation()"></span>
      } @else {
        <button #trigger class="canvas-text-trigger" type="button" [attr.aria-label]="'עריכת ' + target.label"
          (click)="begin($event)">{{ value || 'עריכת ' + target.label }}</button>
      }
    </ng-template>
    @if (editing) {
      <div class="canvas-text-actions" role="group" [attr.aria-label]="target.label" (click)="$event.stopPropagation()">
        <strong>{{ target.label }}</strong>
        @if (target.businessName) { <button #renameControl type="button" (click)="renameCampaign()">שינוי שם הקמפיין</button> }
        <div class="canvas-text-style">
          @for (control of quickStyles; track control.field) {
            @let value = selection.canvasStyleValue(target, control);
            @switch (control.kind) {
              @case ('font') { <select aria-label="גופן" [value]="value" (change)="selection.setCanvasStyle(target, control, $any($event.target).value)">
                <option value="">ברירת מחדל</option>
                @for (font of fonts; track font) { <option [value]="font">{{ font }}</option> }
              </select> }
              @case ('weight') { <select aria-label="משקל" [value]="value" (change)="selection.setCanvasStyle(target, control, $any($event.target).value)">
                <option value="" disabled>משקל</option>
                @for (weight of weights; track weight) { <option [value]="weight">{{ weight }}</option> }
              </select> }
              @case ('size') { <input type="number" min="10" [max]="control.max ?? 100" aria-label="גודל" [value]="value" (change)="selection.setCanvasStyle(target, control, $any($event.target).value)" /> }
              @case ('color') { <input type="color" aria-label="צבע" [value]="value || '#332d43'" (change)="selection.setCanvasStyle(target, control, $any($event.target).value)" /> }
            }
          }
        </div>
        <div>
          @if (!target.businessName) { <button type="button" (click)="finish(true)">סיום</button>
          <button type="button" (click)="finish(false)">ביטול</button> }
          <button type="button" (click)="settings()">כל הגדרות האלמנט</button>
        </div>
      </div>
    }
  `,
  styles: [`
    :host { display: block; position: relative; min-inline-size: 0; }
    .canvas-text-trigger, .canvas-text-entry {
      font: inherit; color: inherit; letter-spacing: inherit; text-align: inherit;
      min-inline-size: 1em; padding: 0; border: 0; border-radius: 5px;
      background: transparent; overflow-wrap: anywhere; display: inline; max-inline-size: 100%;
      outline-offset: 3px;
    }
    .canvas-text-trigger { cursor: pointer; }
    .canvas-text-trigger:is(:hover,:focus-visible) { outline: 1px solid #906cbd; }
    .canvas-text-entry { display: inline-block; min-block-size: 1lh; cursor: text; outline: 2px solid #906cbd; background: #fcfaff; }
    .canvas-text-actions {
      position: absolute; inset-block-start: 100%; inset-inline-start: 0; z-index: 5; margin-block-start: 5px; text-align: start; direction: rtl;
      display: grid; gap: 5px; inline-size: fit-content; max-inline-size: 100%;
      box-sizing: border-box; padding: 6px 8px; border: 1px solid #e6dcef; border-radius: 8px;
      background: #fff; color: #6b5485; font: 600 12px/1.4 Heebo, Arial, sans-serif;
    }
    .canvas-text-actions strong { padding-block-end: 5px; border-block-end: 1px solid #ede7f3; }
    .canvas-text-actions div { display: flex; flex-wrap: wrap; gap: 5px; }
    .canvas-text-actions button {
      min-block-size: 36px; padding: 4px 8px; border: 1px solid #e6dcef; border-radius: 6px;
      background: #fff; color: inherit; font: inherit; cursor: pointer;
    }
    .canvas-text-style :is(input,select) { max-inline-size: 100%; min-block-size: 32px; font: inherit; color: inherit; }
    .canvas-text-style input[type="number"] { inline-size: 54px; }
    .canvas-text-style input[type="color"] { inline-size: 36px; }
    .canvas-text-actions button:focus-visible { outline: 2px solid #906cbd; outline-offset: 2px; }
  `],
})
export class CanvasTextComponent implements OnDestroy {
  @Input({ required: true }) target!: CanvasTextTarget;
  @Input() value = '';
  @Input() showFont = true;
  @Input() tag: 'h1' | 'h2' | 'p' = 'h2';
  @Input() headingStyle = '';
  @ViewChild('renameControl') private renameButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('entry') private entry?: ElementRef<HTMLSpanElement>;
  @ViewChild('trigger') private trigger?: ElementRef<HTMLButtonElement>;
  get quickStyles() { return (this.target.styles ?? []).filter(control => this.showFont || control.kind !== 'font'); }
  readonly fonts = HERO_TITLE_FONTS;
  readonly weights = [400, 500, 600, 700, 800, 900];
  readonly selection = inject(PreviewSelectionService);
  private readonly management = inject(ManagementViewService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly element = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly switchTarget = () => this.finish(true, false);
  editing = false;
  baseline = '';

  begin(event: MouseEvent): void {
    event.stopPropagation();
    if (!this.selection.beginCanvasText(this.target, this.switchTarget)) return;
    this.baseline = this.value;
    this.editing = true;
    this.cdr.detectChanges();
    if (this.target.businessName) this.renameButton?.nativeElement.focus();
    else this.entry?.nativeElement.focus();
  }

  editKey(event: KeyboardEvent): void {
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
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

  renameCampaign(): void {
    if (!this.target.businessName || !this.selection.canEditCanvasText(this.target)) return;
    this.finish(false, false);
    this.management.goPage('identity');
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#huPage input[data-hu-path="meta.name"]')?.focus());
  }

  settings(): void {
    this.finish(true, false);
    this.selection.openCanvasSettings(this.target);
  }

  finish(commit: boolean, focus = true): void {
    if (!this.editing) return;
    const value = normalizeCanvasText(this.entry?.nativeElement.innerText ?? this.baseline);
    this.editing = false;
    this.selection.endCanvasText(this.switchTarget);
    if (commit && value !== this.baseline) this.selection.commitCanvasText(this.target, this.baseline, value);
    if (!this.element.isConnected) return;
    this.cdr.detectChanges();
    if (focus) this.trigger?.nativeElement.focus({ preventScroll: true });
  }

  ngOnDestroy(): void { this.selection.endCanvasText(this.switchTarget); }
}

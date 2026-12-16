
import { ChangeDetectorRef, Component, ElementRef, Input, NgZone, OnDestroy, Output, EventEmitter, inject } from '@angular/core';
import { CampaignStateService } from '../core/campaign-state.service';
import { CanvasToolbarDirective } from './canvas-toolbar.directive';
import { readableHeroTitleColor } from './campaign-hero-preview';

export const STUDIO_COLORS = [
  ['שחור','black','#000000'], ['לבן','white','#FFFFFF'], ['אדום','red','#FF0000'],
  ['כחול','blue','#0000FF'], ['ירוק','green','#008000'], ['צהוב','yellow','#FFFF00'],
  ['אפור','gray grey','#808080'], ['כתום','orange','#FFA500'], ['סגול','purple','#800080'],
  ['ורוד','pink','#FFC0CB'], ['טורקיז','turquoise','#40E0D0'], ['חום','brown','#A52A2A'],
  ["בז'",'beige','#F5F5DC'], ['זהב','gold','#FFD700'],
] as const;

export function normalizeStudioColor(raw: string): string | null {
  const value = raw.trim().toLowerCase().replace(/[׳’]/g, "'");
  const named = STUDIO_COLORS.find(([he, en]) => he === value || en.split(' ').includes(value));
  if (named) return named[2];
  if (/^#[0-9a-f]{6}$/.test(value)) return value.toUpperCase();
  if (/^#[0-9a-f]{3}$/.test(value)) return '#' + [...value.slice(1)].map(c => c + c).join('').toUpperCase();
  if (/^[a-z]+$/.test(value) && typeof document !== 'undefined'
      && !['transparent', 'inherit', 'initial', 'unset', 'revert', 'currentcolor'].includes(value)
      && CSS.supports('color', value)) {
    const context = document.createElement('canvas').getContext('2d');
    if (context) {
      context.fillStyle = value;
      if (/^#[0-9a-f]{6}$/i.test(context.fillStyle)) return context.fillStyle.toUpperCase();
    }
  }
  return null;
}

@Component({
  selector: 'ham-studio-color',
  standalone: true,
  imports: [CanvasToolbarDirective],
  template: `
    <button #trigger type="button" class="swatch" [style.background]="shown" [attr.aria-label]="label"
      [attr.aria-expanded]="open" [attr.title]="label + ' · ' + shown" (click)="toggle($event)">◉</button>
    @if (open) {
      <section class="picker" dir="rtl" role="dialog" [attr.aria-label]="label" [hamCanvasToolbar]="trigger" [toolbarProtectText]="true"
        (click)="$event.stopPropagation()" (keydown.escape)="cancel($event)">
        <header><strong>{{ label }}</strong><button type="button" aria-label="סגירה" (click)="close(false)">×</button></header>
        <div class="picker-body">
        <div class="summary"><span class="sample" [style.background]="draft"></span>
          <div><strong>{{ draftName }}</strong><code dir="ltr">{{ draft }}</code></div>
        </div>
        <div class="color-fields"><label>בחירת צבע <input type="text" dir="auto" [value]="query" placeholder="שם צבע או HEX"
          (input)="search($any($event.target).value)" (keydown.enter)="apply($event)" /></label>
        <label>גוון חופשי <input type="color" [value]="draft" (input)="choose($any($event.target).value)" /></label></div>
        @if (palette.length) {
          <strong>צבעי הקמפיין</strong><div class="colors">
            @for (color of palette; track color) {
              <button type="button" [style.background]="color" [title]="color" [attr.aria-label]="color"
                [attr.aria-pressed]="draft === color" (click)="choose(color)"></button>
            }
          </div>
        }
        <strong>צבעים נפוצים</strong><div class="colors">
          @for (color of commonColors; track color[2]) {
            <button type="button" [style.background]="color[2]" [title]="color[0] + ' · ' + color[2]"
              [attr.aria-label]="color[0]" [attr.aria-pressed]="draft === color[2]" (click)="choose(color[2])"></button>
          }
        </div>
        @if (query.trim() && !query.startsWith('#') && filteredColors.length) {
          <strong>תוצאות חיפוש</strong><div class="named-colors">
            @for (color of filteredColors; track color[2]) {
              <button type="button" [attr.aria-pressed]="draft === color[2]" (click)="choose(color[2])">
                <span [style.background]="color[2]"></span>{{ color[0] }} / {{ color[1] }}
              </button>
            }
          </div>
        }
        @if (contrastWarning) {
          <p role="status">ניגודיות נמוכה. אפשר לאשר את הצבע שנבחר או לבחור צבע קריא יותר.</p>
          <button type="button" (click)="choose(contrastWarning)">בחירת צבע עם ניגודיות מתאימה</button>
        }
        @if (query && !validQuery && !filteredColors.length) { <small role="status">צבע לא מזוהה</small> }
        </div>
        <div class="actions">
          @if (resettable) { <button type="button" (click)="reset()">איפוס צבע</button> }
          <button type="button" (click)="close(true, true)">{{ contrastWarning && changed ? 'שמירת הצבע בכל זאת' : 'סיום' }}</button>
          <button type="button" (click)="close(false)">ביטול</button>
        </div>
      </section>
    }
  `,
  styles: [`
    :host { display:inline-flex; vertical-align:middle; }
    .swatch { width:34px; height:30px; border:1px solid #999; border-radius:5px; font-size:0; cursor:pointer; }
    .picker { position:fixed; inset:auto; margin:0; width:340px; max-width:calc(100vw - 16px); max-height: min(430px, 100dvh - 16px);
      overflow:auto; overscroll-behavior:contain; visibility:hidden; padding:14px; border:1px solid #dce5e0; border-radius:14px;
      box-sizing:border-box; background:#fff; color:#313746; box-shadow:0 10px 32px #263c4529;
      font:500 13px/1.45 Heebo, Arial, sans-serif; }
    .picker:popover-open { display:flex; flex-direction:column; gap:8px; overflow:hidden; }
    .picker > header, .picker > .actions { flex:none; }
    .picker-body { display:grid; align-content:start; gap:8px; min-height:0; overflow:auto; overscroll-behavior:contain; padding:2px; }
    header, .summary { display:flex; align-items:center; gap:8px; }
    header { justify-content:space-between; }
    header strong { font-size:16px; }
    header button { width:28px; height:28px; }
    .summary { background:#f6f8f7; padding:8px; border:1px solid #e1e7e3; border-radius:9px; }
    .summary div { display:grid; }
    .sample { width:40px; height:40px; border:1px solid #ddd; border-radius:7px; }
    label, .actions { display:flex; align-items:center; gap:6px; }
    .actions { border-top:1px solid #e3e9e5; padding-top:10px; }
    .actions button:first-child:nth-last-child(3) { margin-inline-end:auto; border-color:transparent; }
    input[type="text"] { min-width:0; flex:1; font:inherit; padding:6px; border:1px solid #ccd5d1; border-radius:6px; }
    .actions button, header button, .picker-body > button { background:#fff; color:#21695f; border:1px solid #cedad4; border-radius:6px; padding:4px 8px; font:inherit; }
    .actions button:nth-last-child(2) { color:#fff; background:#21695f; border-color:#21695f; }
    .color-fields { display:grid; grid-template-columns:minmax(0, 1fr) auto; gap:6px; align-items:end; }
    .color-fields label:first-child { text-align:start; font-weight:700; }
    .color-fields input[type="text"] { width:100%; box-sizing:border-box; }
    .color-fields label:last-child { font-size:0; gap:0; }
    .color-fields label { display:grid; min-width:0; }
    .color-fields input[type="color"] { width:42px; height:32px; }
    .colors { display:grid; grid-template-columns:repeat(8, minmax(0, 1fr)); gap:6px; }
    .named-colors { display:flex; flex-wrap:wrap; gap:5px; }
    .named-colors button { display:flex; align-items:center; gap:5px; background:#fff; border:1px solid #cedad4; border-radius:6px; }
    .named-colors span { width:15px; height:15px; border:1px solid #aaa; border-radius:3px; }
    .colors button { position:relative; height:27px; border:1px solid #888; border-radius:6px; }
    .colors button[aria-pressed="true"] { outline:2px solid #21695f; outline-offset:1px; }
    .colors button[aria-pressed="true"]::after { content:"\\2713"; position:absolute; inset:0; display:grid; place-items:center; color:white; text-shadow:0 0 3px #000,0 0 2px #000; font-weight:bold; }
    button { cursor:pointer; }
    p { margin:0; padding:6px; border-radius:6px; background:#fff5e5; }
  `],
})
export class StudioColorComponent implements OnDestroy {
  @Input() value: unknown;
  @Input() effectiveValue: string | null = null;
  @Input() label = 'צבע';
  @Input() resettable = false;
  @Input() checkContrast = false;
  @Output() colorCommit = new EventEmitter<string | null>();
  @Output() colorPreview = new EventEmitter<string | null>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly state = inject(CampaignStateService);
  private readonly zone = inject(NgZone);
  private outsidePointer?: AbortController;
  private initialColor = '#000000';
  validQuery = false;
  open = false;
  query = '';
  draft = '#000000';
  changed = false;
  palette: string[] = [];
  readonly commonColors = STUDIO_COLORS;
  get draftName(): string { return STUDIO_COLORS.find(color => color[2] === this.draft)?.[0] ?? 'גוון מותאם'; }
  get shown(): string { return this.open ? this.draft : this.effectiveValue ?? normalizeStudioColor(String(this.value ?? '')) ?? String(this.value || '#000000'); }

  get contrastWarning(): string | null {
    if (!this.checkContrast) return null;
    const effective = readableHeroTitleColor(this.draft);
    return effective.toUpperCase() === this.draft.toUpperCase() ? null : effective;
  }
  get filteredColors() {
    const query = this.query.trim().toLowerCase();
    return query.startsWith('#') ? STUDIO_COLORS : STUDIO_COLORS.filter(color => color.some(part => part.toLowerCase().includes(query)));
  }
  private campaignPalette(): string[] {
    const doc = this.state.peek();
    if (!doc) return [];
    const values = [...Object.values(doc.theme ?? {}), ...['hero','title','donate','footer'].flatMap(key => Object.values(doc.content?.[key] ?? {}))];
    return [...new Set(values.filter(value => typeof value === 'string' && /^#[0-9a-f]{3,6}$/i.test(value))
      .map(value => normalizeStudioColor(String(value))).filter((value): value is string => value !== null))].slice(0, 14);
  }
  toggle(event: MouseEvent): void {
    event.stopPropagation();
    if (this.open) { this.close(true); return; }
    this.draft = this.initialColor = normalizeStudioColor(this.effectiveValue ?? String(this.value ?? '')) ?? '#000000';
    this.query = '';
    this.validQuery = false;
    this.changed = false;
    this.palette = this.campaignPalette();
    this.open = true;
    // The canvas page is created outside ApplicationRef; render this interactive subtree explicitly.
    this.cdr.detectChanges();
    const listener = this.outsidePointer = new AbortController();
    this.zone.runOutsideAngular(() => {
      this.host.ownerDocument.addEventListener('pointerdown', event => {
        if (event.target instanceof Node && !this.host.contains(event.target)) {
          this.zone.run(() => this.close(true, false, false));
        }
      }, { signal: listener.signal });
    });
  }
  search(value: string): void {
    this.query = value;
    this.changed = false;
    const color = normalizeStudioColor(value);
    this.validQuery = color !== null;
    if (color) this.update(color);
    else {
      this.draft = this.initialColor;
      this.cdr.detectChanges();
      this.colorPreview.emit(null);
    }
  }
  choose(value: string): void {
    const color = normalizeStudioColor(value);
    if (!color) return;
    this.query = color;
    this.validQuery = true;
    this.update(color);
  }
  private update(color: string): void {
    this.draft = color;
    this.changed = true;
    this.cdr.detectChanges();
    this.colorPreview.emit(color);
  }
  apply(event: Event): void {
    event.preventDefault();
    if (this.validQuery && !this.contrastWarning) this.close(true);
  }
  cancel(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    this.close(false);
    this.host.querySelector('button')?.focus();
  }
  reset(): void {
    this.close(false);
    this.colorCommit.emit(null);
  }
  close(commit: boolean, confirmed = false, restoreFocus = true): void {
    if (!this.open) return;
    const active = this.host.ownerDocument.activeElement;
    if (restoreFocus && active && this.host.contains(active)) this.host.querySelector('button')?.focus({ preventScroll: true });
    this.open = false;
    this.outsidePointer?.abort();
    this.outsidePointer = undefined;
    this.cdr.detectChanges();
    this.colorPreview.emit(null);
    if (commit && this.changed && (confirmed || !this.contrastWarning)) this.colorCommit.emit(this.draft);
  }
  ngOnDestroy(): void { this.outsidePointer?.abort(); }
}

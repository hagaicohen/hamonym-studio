
import { Component, ElementRef, HostListener, Input, Output, EventEmitter, inject } from '@angular/core';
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
        <div class="summary"><span class="sample" [style.background]="draft"></span>
          <div><strong>{{ draftName }}</strong><code dir="ltr">{{ draft }}</code></div>
        </div>
        <label>בחירת צבע <input type="text" dir="auto" [value]="query" placeholder="שם צבע או HEX"
          (input)="search($any($event.target).value)" (keydown.enter)="apply($event)" /></label>
        <label>גוון חופשי <input type="color" [value]="draft" (input)="choose($any($event.target).value)" /></label>
        @if (palette.length) {
          <strong>צבעי הקמפיין</strong><div class="colors">
            @for (color of palette; track color) {
              <button type="button" [style.background]="color" [title]="color" [attr.aria-label]="color"
                [attr.aria-pressed]="draft === color" (click)="choose(color)"></button>
            }
          </div>
        }
        <strong>צבעים נפוצים</strong><div class="colors">
          @for (color of filteredColors; track color[2]) {
            <button type="button" [style.background]="color[2]" [title]="color[0] + ' · ' + color[2]"
              [attr.aria-label]="color[0]" [attr.aria-pressed]="draft === color[2]" (click)="choose(color[2])"></button>
          }
        </div>
        @if (contrastWarning) {
          <p role="status">ניגודיות נמוכה. אפשר לאשר את הצבע שנבחר או לבחור צבע קריא יותר.</p>
          <button type="button" (click)="choose(contrastWarning)">בחירת צבע עם ניגודיות מתאימה</button>
        }
        @if (query && !validQuery && !filteredColors.length) { <small role="status">צבע לא מזוהה</small> }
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
    .picker { position:fixed; inset:auto; margin:0; width:340px; max-width:calc(100vw - 16px);
      overflow:auto; visibility:hidden; padding:12px; border:1px solid #ded5e8; border-radius:13px;
      box-sizing:border-box; background:#fff; color:#313746; box-shadow:0 8px 24px #2222;
      font:500 13px/1.45 Heebo, Arial, sans-serif; }
    .picker:popover-open { display:grid; gap:8px; }
    header, .summary { display:flex; align-items:center; gap:8px; }
    header { justify-content:space-between; }
    .summary { background:#f6f8f7; padding:6px; border-radius:8px; }
    .summary div { display:grid; }
    .sample { width:40px; height:40px; border:1px solid #ddd; border-radius:7px; }
    label, .actions { display:flex; align-items:center; justify-content:space-between; gap:6px; }
    input[type="text"] { min-width:0; flex:1; font:inherit; padding:6px; border:1px solid #ccd5d1; border-radius:6px; }
    .actions button, header button, .picker > button { background:#fff; color:#21695f; border:1px solid #cedad4; border-radius:6px; padding:4px 8px; font:inherit; }
    .actions button:nth-last-child(2) { color:#fff; background:#21695f; border-color:#21695f; }
    .colors { display:flex; flex-wrap:wrap; gap:5px; }
    .colors button { width:27px; height:27px; border:1px solid #888; border-radius:5px; }
    .colors button[aria-pressed="true"] { outline:2px solid #21695f; outline-offset:2px; }
    button { cursor:pointer; }
    p { margin:0; padding:6px; border-radius:6px; background:#fff5e5; }
  `],
})
export class StudioColorComponent {
  @Input() value: unknown;
  @Input() effectiveValue: string | null = null;
  @Input() label = 'צבע';
  @Input() resettable = false;
  @Input() checkContrast = false;
  @Output() colorCommit = new EventEmitter<string | null>();
  @Output() colorPreview = new EventEmitter<string | null>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly state = inject(CampaignStateService);
  open = false;
  query = '';
  draft = '#000000';
  changed = false;
  palette: string[] = [];
  get draftName(): string { return STUDIO_COLORS.find(color => color[2] === this.draft)?.[0] ?? 'גוון מותאם'; }
  get shown(): string { return this.open ? this.draft : this.effectiveValue ?? normalizeStudioColor(String(this.value ?? '')) ?? String(this.value || '#000000'); }
  get validQuery(): boolean { return !!normalizeStudioColor(this.query); }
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
    this.draft = normalizeStudioColor(String(this.value ?? '')) ?? '#000000';
    this.query = '';
    this.changed = false;
    this.palette = this.campaignPalette();
    this.open = true;
  }
  search(value: string): void {
    this.query = value;
    this.changed = false;
    const color = normalizeStudioColor(value);
    if (color) this.update(color);
    else this.colorPreview.emit(null);
  }
  choose(value: string): void {
    const color = normalizeStudioColor(value);
    if (!color) return;
    this.query = color;
    this.update(color);
  }
  private update(color: string): void {
    this.draft = color;
    this.changed = true;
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
  close(commit: boolean, confirmed = false): void {
    if (!this.open) return;
    this.open = false;
    this.colorPreview.emit(null);
    if (commit && this.changed && (confirmed || !this.contrastWarning)) this.colorCommit.emit(this.draft);
  }
  @HostListener('document:pointerdown', ['$event'])
  outside(event: PointerEvent): void {
    if (this.open && event.target instanceof Node && !this.host.contains(event.target)) this.close(true);
  }
}

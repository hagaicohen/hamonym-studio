import { Component, Injectable, computed, inject, input, signal } from '@angular/core';
import { Grid3X3, LayoutGrid, List, LucideAngularModule, PanelsTopLeft, Rows3 } from 'lucide-angular';

export type PortalViewRegion = 'news' | 'active' | 'archive' | 'catalog' | 'my-organizations';
export type PortalView = 'grid' | 'compact' | 'list';
export type ActivePortalView = PortalView | 'magazine';

const regions = ['news', 'active', 'archive', 'catalog', 'my-organizations'] as const;
const key = (region: PortalViewRegion) => 'hamonym.portal.views.v1.' + region;
const isView = (value: unknown): value is PortalView => value === 'grid' || value === 'compact' || value === 'list';

@Injectable({ providedIn:'root' })
export class PortalViewPreferences {
  private readonly choices = signal(this.restore());

  private restore(): Partial<Record<PortalViewRegion, PortalView>> {
    const restored: Partial<Record<PortalViewRegion, PortalView>> = {};
    for (const region of regions) {
      try {
        const value = localStorage.getItem(key(region));
        if (isView(value)) restored[region] = value;
      } catch { /* Browser storage may be unavailable. */ }
    }
    return restored;
  }

  current(region: PortalViewRegion, fallback: unknown): PortalView {
    return this.choices()[region] ?? (isView(fallback) ? fallback : 'grid');
  }

  currentActive(fallback: unknown): ActivePortalView {
    return fallback === 'magazine' ? this.choices().active ?? fallback : this.current('active', fallback);
  }

  useActiveDefault(): void {
    this.choices.update(({active, ...views}) => views);
    try { localStorage.removeItem(key('active')); } catch { /* Keep the in-memory choice. */ }
  }

  choose(region: PortalViewRegion, view: PortalView): void {
    this.choices.update(views => ({...views, [region]:view}));
    try { localStorage.setItem(key(region), view); } catch { /* Keep the in-memory choice. */ }
  }
}

@Component({
  selector:'app-portal-view-picker',
  standalone:true,
  exportAs:'portalViewPicker',
  imports:[LucideAngularModule],
  template:`
    <div class="switch" [class.compact]="compactControl()" role="group" [attr.aria-label]="label()">
      @for (option of options(); track option.value) {
        <button type="button" [title]="option.label" [attr.aria-label]="option.label"
          [attr.aria-pressed]="selected() === option.value" (click)="choose(option.value)">
          <lucide-icon [img]="option.icon" [size]="19" [strokeWidth]="1.7" aria-hidden="true" />
        </button>
      }
    </div>
  `,
  styles:`
    :host { display:inline-flex; flex-shrink:0; }
    .switch { display:inline-flex; gap:3px; padding:3px; border:1px solid #dce0e5; background:#f8f9fa; border-radius:9px; direction:rtl; }
    .switch button { display:grid; place-items:center; box-sizing:border-box; width:36px; height:32px; padding:0; background:transparent; border:1px solid transparent; border-radius:6px; color:#65717e; cursor:pointer; }
    .switch button[aria-pressed=true] { background:#efecf9; border-color:#d4cce9; color:#51419a; }
    .switch.compact button { width:30px; height:28px; }
    .switch button:focus-visible { outline:2px solid #51419a; outline-offset:2px; }
    @media(max-width:650px) { .switch button { width:29px; height:29px; } }
  `,
})
export class PortalViewPickerComponent {
  readonly region = input.required<PortalViewRegion>();
  readonly label = input.required<string>();
  readonly compactControl = input(false);
  readonly defaultView = input<unknown>('grid');
  private readonly preferences = inject(PortalViewPreferences);
  readonly selected = computed(() => this.region() === 'active'
    ? this.preferences.currentActive(this.defaultView())
    : this.preferences.current(this.region(), this.defaultView()));
  readonly options = computed(() => {
    const news = this.region() === 'news';
    const grid = {value:'grid' as const, label:news ? 'כרטיסים' : 'כרטיסים גדולים', icon:LayoutGrid};
    const compact = {value:'compact' as const, label:'קומפקטי', icon:news ? Rows3 : Grid3X3};
    const list = {value:'list' as const, label:'רשימה', icon:List};
    if (this.region() === 'active' && this.defaultView() === 'magazine') {
      return [grid, compact, list, {value:'magazine' as const, label:'מגזין', icon:PanelsTopLeft}];
    }
    return news ? [grid, list, compact] : [grid, compact, list];
  });

  choose(view: ActivePortalView): void {
    if (view === 'magazine') {
      if (this.region() === 'active' && this.defaultView() === view) this.preferences.useActiveDefault();
      return;
    }
    this.preferences.choose(this.region(), view);
  }
}

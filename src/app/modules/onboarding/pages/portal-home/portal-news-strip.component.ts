import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, output, signal } from '@angular/core';
import { HmIconComponent } from '../../../../shared/ui/design-system/icon.component';
import { contentIconColor, portalContentKey } from './portal-content.service';
import type { ContentCard } from './portal-content.service';
import { newsStripMode } from './portal-settings.service';
import type { PortalNewsStripSettings } from './portal-settings.service';

@Component({
  selector:'app-portal-news-strip', standalone:true, imports:[HmIconComponent],
  templateUrl:'./portal-news-strip.component.html',styleUrl:'./portal-news-strip.component.css',
})
export class PortalNewsStripComponent {
  readonly rows = input.required<readonly ContentCard[]>();
  readonly config = input.required<PortalNewsStripSettings>();
  readonly accent = input.required<string>();
  readonly reveal = output<string>();
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroy = inject(DestroyRef);
  private readonly key = signal<string|undefined>(undefined);
  readonly hovering = signal(false);
  readonly focused = signal(false);
  readonly paused = signal(false);
  readonly reduced = signal(true);
  readonly hidden = signal(false);
  readonly mode = computed(() => newsStripMode(this.config()));
  readonly selected = computed(() => this.mode() === 'static' ? this.rows()[0] :
    this.rows().find(row=>portalContentKey(row)===this.key()) ?? this.rows()[0]);
  readonly iconColor = contentIconColor;
  readonly keyFor = portalContentKey;
  readonly motion = computed(() => !this.reduced() &&
    (this.mode() === 'ticker' || (this.mode() === 'slide' && this.rows().length > 1)));
  readonly stopped = computed(() => this.paused() || this.hovering() || this.focused() || this.hidden());
  private readonly rotating = computed(() => this.mode() === 'slide' && this.motion() && !this.stopped());

  constructor() {
    afterNextRender(() => {
      const preference = this.document.defaultView?.matchMedia('(prefers-reduced-motion: reduce)');
      const motion = () => this.reduced.set(preference?.matches ?? false);
      const visibility = () => this.hidden.set(this.document.hidden);
      motion();
      visibility();
      preference?.addEventListener('change',motion);
      this.document.addEventListener('visibilitychange',visibility);
      this.destroy.onDestroy(() => {
        preference?.removeEventListener('change',motion);
        this.document.removeEventListener('visibilitychange',visibility);
      });
    });
    effect(onCleanup => {
      if (!this.rotating()) return;
      const timer = setInterval(() => this.next(),this.config().seconds * 1000);
      onCleanup(() => clearInterval(timer));
    });
  }
  private next() {
    const rows = this.rows();
    const current = this.selected();
    if (!current || rows.length < 2) return;
    this.key.set(portalContentKey(rows[(rows.indexOf(current)+1)%rows.length]));
  }
  tickerCycle() {
    if (this.mode() === 'ticker' && this.motion() && !this.stopped()) this.next();
  }
  focusOut(event:FocusEvent) {
    this.focused.set(event.relatedTarget instanceof Node && this.host.nativeElement.contains(event.relatedTarget));
  }
  open(row:ContentCard) { this.reveal.emit(portalContentKey(row)); }
}

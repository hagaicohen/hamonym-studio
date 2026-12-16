import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

const URGENT_SECONDS = 72 * 3600;

export function heroDeadlineState(deadline: number, now: number) {
  if (!Number.isFinite(deadline)) return null;
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return {
    expired: seconds === 0,
    urgent: seconds > 0 && seconds <= URGENT_SECONDS,
    days: Math.ceil(seconds / 86400),
    units: [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60],
  };
}

@Component({
  selector: 'ham-hero-countdown',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state(); as time) {
      <div class="cex-timebox" [class.cex-time-expired]="time.expired">
        <span>{{ time.expired ? 'מועד הסיום' : 'נותרו לסיום הקמפיין' }}</span>
        @if (time.urgent) {
          <div class="cex-time-units">
            @for (label of labels; track label; let i = $index) {
              @if (i > 0) { <i aria-hidden="true">:</i> }
              <div><b>{{ twoDigits(time.units[i]) }}</b><small>{{ label }}</small></div>
            }
          </div>
        } @else {
          <strong>{{ time.expired ? 'מועד הסיום חלף' : time.days + ' ימים' }}</strong>
        }
      </div>
    }
  `,
})
export class HeroCountdownComponent implements OnChanges, OnDestroy {
  @Input() endAt: string | null = null;
  readonly labels = ['ימים', 'שעות', 'דקות', 'שניות'];
  readonly state = signal<ReturnType<typeof heroDeadlineState>>(null);
  private readonly doc = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private timer?: number;
  private deadline = NaN;

  ngOnChanges(): void {
    this.stop();
    this.deadline = this.endAt ? Date.parse(this.endAt) : NaN;
    this.state.set(heroDeadlineState(this.deadline, Date.now()));
    if (!this.state() || this.state()?.expired) return;
    this.doc.addEventListener('visibilitychange', this.tick);
    this.timer = this.doc.defaultView?.setInterval(this.tick, 1000);
  }

  ngOnDestroy(): void { this.stop(); }
  twoDigits(value: number): string { return String(value).padStart(2, '0'); }

  private readonly tick = () => {
    const state = heroDeadlineState(this.deadline, Date.now());
    this.state.set(state);
    this.cdr.detectChanges();
    if (state?.expired) this.stop();
  };

  private stop(): void {
    if (this.timer !== undefined) this.doc.defaultView?.clearInterval(this.timer);
    this.timer = undefined;
    this.doc.removeEventListener('visibilitychange', this.tick);
  }
}

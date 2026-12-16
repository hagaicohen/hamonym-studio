import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, NgZone, OnChanges, OnDestroy, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

const SECONDS_PER_DAY = 24 * 3600;

const JERUSALEM_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function heroDeadlineDisplay(value: string | null) {
  const source = value?.trim();
  if (!source) return null;
  const instant = Date.parse(source);
  if (!Number.isFinite(instant)) return null;

  const calendar = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(source);
  if (!calendar) return null;
  const [, year, month, day] = calendar;
  const date = `${year}-${month}-${day}`;
  const dateInstant = Date.parse(date);
  if (!Number.isFinite(dateInstant) || new Date(dateInstant).toISOString().slice(0, 10) !== date) return null;

  // Preserve the wall-clock notation for older unzoned inputs, and never invent a time for a date-only value.
  const localTime = /^[T ](\d{2}:\d{2})/.exec(source.slice(date.length));
  if (!localTime || !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(source)) {
    const label = `${day}.${month}.${year}` + (localTime ? ' · ' + localTime[1] : '');
    return { instant, label, dateTime: localTime ? new Date(instant).toISOString() : date };
  }

  const parts = JERUSALEM_TIME.formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
  const label = `${get('day')}.${get('month')}.${get('year')} · ${get('hour')}:${get('minute')}`;
  return { instant, label, dateTime: new Date(instant).toISOString() };
}

export function heroDeadlineState(deadline: number, now: number, hasExactTime = true) {
  if (!Number.isFinite(deadline)) return null;
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return {
    expired: seconds === 0,
    showClock: hasExactTime && seconds > 0,
    days: hasExactTime ? Math.floor(seconds / SECONDS_PER_DAY) : Math.ceil(seconds / SECONDS_PER_DAY),
    units: [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60],
  };
}

@Component({
  selector: 'ham-hero-countdown',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state(); as time) {
      @if (display; as end) {
        <div class="cex-deadline">
          <span class="cex-deadline-status">
            <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3">
              <circle cx="8" cy="8" r="6.5" />
              <path d="M8 4.1V8l2.9 1.8" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            @if (time.expired) {
              <span>הקמפיין הסתיים</span>
            } @else {
              <span>נותרו</span>
              @if (time.showClock) {
                @if (time.days > 0) {
                  <bdi>{{ time.days }} ימים</bdi>
                  <span class="cex-deadline-separator" aria-hidden="true">·</span>
                }
                <bdi class="cex-deadline-clock" dir="ltr" role="timer" aria-live="off">{{ twoDigits(time.units[0]) }}:{{ twoDigits(time.units[1]) }}:{{ twoDigits(time.units[2]) }}</bdi>
              } @else {
                <bdi>{{ time.days }} ימים</bdi>
              }
            }
          </span>
          <span class="cex-deadline-date">
            <span class="cex-deadline-separator" aria-hidden="true">·</span>
            <span>{{ time.expired ? 'מועד הסיום:' : 'סיום:' }}</span>
            <time dir="ltr" [attr.datetime]="end.dateTime">{{ end.label.replace(' · ', ' | ') }}</time>
          </span>
        </div>
      }
    }
  `,
  styles: [`
    .cex-deadline {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 2px 7px;
      min-block-size: 26px;
      margin: 8px auto 9px;
      color: color-mix(in srgb, var(--accent, #246f65) 65%, #192d28);
      font-size: 14px;
      font-weight: 700;
      line-height: 1.35;
    }
    .cex-deadline-status, .cex-deadline-date {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    .cex-deadline-status svg { flex: none; }
    .cex-deadline-clock { min-inline-size: 8ch; font-variant-numeric: tabular-nums; }
    .cex-deadline-date { color: #655f58; font-size: 12px; font-weight: 400; }
    .cex-deadline-date time { unicode-bidi: isolate; }
    .cex-deadline-separator { color: #9ba39d; }
  `],
})
export class HeroCountdownComponent implements OnChanges, OnDestroy {
  @Input() endAt: string | null = null;
  @Input() staticDisplay = false;
  readonly state = signal<ReturnType<typeof heroDeadlineState>>(null);
  private readonly doc = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);
  private timer?: number;
  display: ReturnType<typeof heroDeadlineDisplay> = null;

  ngOnChanges(): void {
    this.stop();
    this.display = heroDeadlineDisplay(this.endAt);
    this.state.set(heroDeadlineState(this.display?.instant ?? NaN, Date.now(), (this.display?.dateTime.length ?? 0) > 10));
    if (this.staticDisplay || !this.state() || this.state()?.expired) return;
    this.zone.runOutsideAngular(() => {
      this.doc.addEventListener('visibilitychange', this.tick);
      this.timer = this.doc.defaultView?.setInterval(this.tick, 1000);
    });
  }

  ngOnDestroy(): void { this.stop(); }
  twoDigits(value: number): string { return String(value).padStart(2, '0'); }

  private readonly tick = () => {
    const state = heroDeadlineState(this.display?.instant ?? NaN, Date.now(), (this.display?.dateTime.length ?? 0) > 10);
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

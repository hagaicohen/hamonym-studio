import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

const URGENT_SECONDS = 72 * 3600;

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
    urgent: hasExactTime && seconds > 0 && seconds <= URGENT_SECONDS,
    days: Math.ceil(seconds / 86400),
    units: [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60],
  };
}

@Component({
  selector: 'ham-hero-countdown',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state(); as time) {
      <div class="cex-timebox" [class.cex-time-expired]="time.expired">
        <div class="cex-time-info">
          <span>{{ time.expired ? 'מועד הסיום' : 'נותרו לסיום הקמפיין' }}</span>
          @if (display; as end) {
            <div class="cex-end-date">מועד סיום: <time dir="ltr" [attr.datetime]="end.dateTime">{{ end.label }}</time></div>
          }
        </div>
        @if (time.urgent) {
          <div class="cex-time-units" role="timer" aria-live="off">
            @for (label of labels; track label; let i = $index) {
              @if (i > 0) { <i aria-hidden="true">:</i> }
              <div><b>{{ twoDigits(time.units[i]) }}</b><small>{{ label }}</small></div>
            }
          </div>
        } @else {
          <strong>{{ time.expired ? 'הקמפיין הסתיים' : time.days + ' ימים' }}</strong>
        }
      </div>
    }
  `,
})
export class HeroCountdownComponent implements OnChanges, OnDestroy {
  @Input() endAt: string | null = null;
  @Input() staticDisplay = false;
  readonly labels = ['שעות', 'דקות', 'שניות'];
  readonly state = signal<ReturnType<typeof heroDeadlineState>>(null);
  private readonly doc = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private timer?: number;
  display: ReturnType<typeof heroDeadlineDisplay> = null;

  ngOnChanges(): void {
    this.stop();
    this.display = heroDeadlineDisplay(this.endAt);
    this.state.set(heroDeadlineState(this.display?.instant ?? NaN, Date.now(), (this.display?.dateTime.length ?? 0) > 10));
    if (this.staticDisplay || !this.state() || this.state()?.expired) return;
    this.doc.addEventListener('visibilitychange', this.tick);
    this.timer = this.doc.defaultView?.setInterval(this.tick, 1000);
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

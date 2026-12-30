import { FUNDRAISING_DURATION, FundraisingFrameLoop, FundraisingAnimationSession, fundraisingFrame, fundraisingProgress } from './fundraising-animation';
import { AfterViewInit, ChangeDetectorRef, ElementRef, Component, NgZone, TemplateRef, Input, OnChanges, OnDestroy, inject, signal, booleanAttribute } from '@angular/core';
import { CurrencyPipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';

@Component({
  selector: 'app-fundraising-meter',
  standalone: true,
  imports: [CurrencyPipe, DecimalPipe, NgTemplateOutlet],
  template: `
    @if (presentation) {
      <ng-container [ngTemplateOutlet]="presentation" [ngTemplateOutletContext]="{ $implicit: this }" />
    } @else if (personal) {
      <div class="personal-summary">
        <div><small>גויסו עד כה</small><strong class="raised"><bdi aria-hidden="true">{{ displayed() | currency:'ILS':'symbol':'1.0-2' }}</bdi><span class="meter-accessible">{{ raised | currency:'ILS':'symbol':'1.0-2' }}</span></strong></div>
        <div><small>יעד אישי</small><b>@if (goal > 0) { <bdi>{{ goal | currency:'ILS':'symbol':'1.0-2' }}</bdi> } @else { לא הוגדר יעד }</b></div>
      </div>
      @if (goal > 0) {
        <div class="track personal-track" role="progressbar" aria-label="התקדמות בגיוס" [attr.aria-valuenow]="finalFill" [attr.aria-valuetext]="finalPercent + '%'"><span [style.width.%]="fill"></span></div>
      }
      <div class="personal-summary personal-footer">
        @if (goal > 0) { <b><bdi aria-hidden="true">{{ percent | number:'1.0-1' }}%</bdi> מהיעד</b> }
        @if (personalDonorCount != null) { <small>{{ personalDonorCount | number }} תורמים</small> }
      </div>
    } @else {
    @if (showRaised) { <strong class="raised"><bdi aria-hidden="true">{{ displayed() | currency:'ILS':'symbol':'1.0-2' }}</bdi><span class="meter-accessible">{{ raised | currency:'ILS':'symbol':'1.0-2' }}</span></strong> }
    @if (showGoal && goal > 0) { <span>{{ goalLabel }} <bdi>{{ goal | currency:'ILS':'symbol':'1.0-2' }}</bdi></span> }
    @if (showProgress && showRaised && showGoal && goal > 0) {
      <div class="track" role="progressbar" aria-label="התקדמות בגיוס"
        [attr.aria-valuenow]="finalFill" [attr.aria-valuetext]="finalPercent.toFixed(1) + '%'">
        <span [style.width.%]="fill"></span>
      </div>
      <b><bdi aria-hidden="true">{{ percent.toFixed(1) }}%</bdi> מהיעד</b>
    }
    }
  `,
  styles: [`
    .meter-accessible { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
    .personal-summary { display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px; align-items:end; }
    .personal-summary > div { display:grid; gap:3px; }
    .personal-summary small { color:#526761; font-size:12px; }
    .personal-summary .raised { display:grid; font-size:26px; color:var(--fundraising-accent,currentColor); }
    .track.personal-track { height:7px; }
    .personal-footer { font-size:12px; color:var(--fundraising-accent,currentColor); }
    :host { display:grid; gap:var(--fundraising-meter-gap, 8px); direction:rtl; }
    .raised { display:grid; font-size:var(--fundraising-amount-size, clamp(34px, 5vw, 40px)); line-height:1.12; font-variant-numeric:tabular-nums; }
    .raised > * { grid-area:1 / 1; }
    .raised .meter-accessible { position:static; width:auto; height:auto; overflow:visible; clip-path:none; opacity:0; pointer-events:none; }
    .track { background:color-mix(in srgb, var(--fundraising-accent, currentColor) 15%, transparent); height:var(--fundraising-track-size, 9px); border-radius:20px; overflow:hidden; }
    .track span { display:block; height:100%; background:var(--fundraising-accent,currentColor); border-radius:inherit; }
  `],
})
export class FundraisingMeterComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() presentation?: TemplateRef<{ $implicit: FundraisingMeterComponent }>;
  @Input() raised = 0;
  @Input() goal = 0;
  @Input() goalLabel = 'מתוך יעד של';
  @Input() animated = true;
  @Input() entryOnly = false;
  @Input() startOnLoad = false;
  @Input() progressSnapshot?: {percent: number; fill: number};
  @Input() animationKey = 'meter';
  @Input() replay = 0;
  @Input({transform: booleanAttribute}) personal = false;
  @Input() personalDonorCount?: number;
  @Input() showRaised = true;
  @Input() showGoal = true;
  @Input() showProgress = true;
  readonly displayed = signal(0);
  private readonly host = inject(ElementRef<HTMLElement>);
  private observer?: IntersectionObserver;
  private visible = typeof IntersectionObserver === "undefined";
  private readonly view = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);
  private readonly session = inject(FundraisingAnimationSession, { optional: true }) ?? new FundraisingAnimationSession();
  private readonly frames = new FundraisingFrameLoop(request => requestAnimationFrame(request), id => cancelAnimationFrame(id));
  private activeKey?: string;
  private lastReplay?: number;

  // Published percentages can be rounded independently of the amounts.
  // Use the same eased frame for all three values, including campaigns above goal.
  private get fraction(): number {
    return this.raised > 0 ? Math.min(1, Math.max(0, this.displayed() / this.raised)) : 0;
  }
  get percent(): number {
    return this.progressSnapshot ? this.finalPercent * this.fraction : fundraisingProgress(this.displayed(), this.goal).percent;
  }
  get fill(): number {
    return this.progressSnapshot ? this.finalFill * this.fraction : fundraisingProgress(this.displayed(), this.goal).fill;
  }
  get finalPercent(): number { return this.progressSnapshot?.percent ?? fundraisingProgress(this.raised, this.goal).percent; }
  get finalFill(): number { return this.progressSnapshot?.fill ?? fundraisingProgress(this.raised, this.goal).fill; }

  ngAfterViewInit(): void {
    if (this.visible) return;
    this.observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      this.visible = true;
      this.observer?.disconnect();
      this.ngOnChanges();
    });
    this.observer.observe(this.host.nativeElement);
  }

  ngOnChanges(): void {
    if (this.startOnLoad) this.visible = true;
    if (!this.visible) return;
    const actualAmount = Number.isFinite(this.raised) ? this.raised : 0;
    const now = performance.now();
    const key = this.animationKey;
    const replayed = this.lastReplay !== undefined && this.replay !== this.lastReplay;
    const continuing = this.activeKey === key && !replayed;
    if (replayed) this.session.reset(key);
    this.lastReplay = this.replay;
    this.activeKey = key;

    const prior=this.session.get(key);
    if ((this.entryOnly && prior && prior.to!==actualAmount) || !this.animated || typeof requestAnimationFrame === 'undefined'
        || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      this.frames.stop();
      this.session.settle(key, actualAmount, now);
      this.displayed.set(actualAmount);
      return;
    }

    const transition = this.session.retarget(key, actualAmount, now, continuing ? this.displayed() : undefined, this.entryOnly ? 1450 : undefined);
    if (transition.from === transition.to || now - transition.startedAt >= (transition.duration ?? FUNDRAISING_DURATION)) {
      this.frames.stop();
      this.displayed.set(transition.to);
      return;
    }
    if (!continuing) this.displayed.set(fundraisingFrame(transition, now));
    if (replayed) this.displayed.set(0);
    this.zone.runOutsideAngular(() => {
      this.frames.play(transition, now, displayedAmount => {
        this.displayed.set(displayedAmount);
        // Flush the meter and its projected presentation in this frame.
        this.view.detectChanges();
      });
    });
  }

  ngOnDestroy(): void { this.observer?.disconnect(); this.frames.stop(); }
}

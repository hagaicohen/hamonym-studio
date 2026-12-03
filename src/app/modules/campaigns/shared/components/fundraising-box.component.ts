import { Component, Input } from '@angular/core';
import { CurrencyPipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FundraisingMeterComponent } from './fundraising-meter.component';
import { StatsDesign, orderStatsMetrics, statsProgressVisible } from './fundraising-design';

@Component({
  selector: 'app-fundraising-box',
  standalone: true,
  imports: [FundraisingMeterComponent, CurrencyPipe, DecimalPipe, NgTemplateOutlet],
  template: `
    @if (!design.balanced || showRaised || showGoal || metrics.length) {
    <article dir="rtl" [style]="styles" [class.balanced]="design.balanced" [class.glass]="design.glass" [class.shadow]="design.shadow">
      <app-fundraising-meter [raised]="raised" [goal]="goal" [animated]="design.animated"
        [animationKey]="animationKey" [replay]="replay" [presentation]="body" />
      <ng-content />
    </article>
    }

    <ng-template #body let-meter>
      <div class="summary" [class.side]="progress && design.meter === 'circular' && design.meterPosition === 'side'"
        [class.above]="design.meterPosition === 'above'" [hidden]="design.balanced && !showRaised && !showGoal">
        <div class="amount">
          @if (showRaised) {
            <small>@if (design.balanced && design.icons) {
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v11c0 4 14 4 14 0V6M5 11c0 4 14 4 14 0"/></svg>
            }גויסו עד כה</small>
            <strong [class.bold]="design.bold"><bdi aria-hidden="true">@if (currency) { {{ meter.displayed() | currency:currency:'symbol':'1.0-2' }} } @else { {{ meter.displayed() | number:'1.0-2' }} }</bdi>
              <span class="accessible">@if (currency) { {{ raised | currency:currency:'symbol':'1.0-2' }} } @else { {{ raised | number:'1.0-2' }} }</span></strong>
          }
          @if (showGoal) {
            <small>@if (design.balanced && design.icons) {
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="m12 12 5-5"/></svg>
            }{{ goalLabel }} <bdi>@if (goalCurrency) { {{ goal | currency:goalCurrency:'symbol':'1.0-2' }} } @else { {{ goal | number:'1.0-2' }} }</bdi></small>
          }
          @if (progress && design.meter === 'none' && design.percentPosition === 'meter') {
            <small aria-hidden="true"><bdi>{{ (sourcePercent ?? meter.percent) | number:'1.0-1' }}%</bdi> מהיעד</small>
            <span class="accessible">{{ (sourcePercent ?? meter.finalPercent) | number:'1.0-1' }}% מהיעד</span>
          }
        </div>
        @if (progress && design.meter !== 'none') {
          <div class="progress-area">
            @if (design.meter === 'horizontal') {
              <div class="track" role="progressbar" aria-label="התקדמות בגיוס" [attr.aria-valuenow]="meter.finalFill"
                [attr.aria-valuetext]="(sourcePercent ?? meter.finalPercent) + '%'"><span [style.inline-size.%]="meter.fill"></span></div>
            } @else if (design.meter === 'circular') {
              <svg viewBox="0 0 100 100" class="ring" role="progressbar" aria-label="התקדמות בגיוס"
                [attr.aria-valuenow]="meter.finalFill" [attr.aria-valuetext]="(sourcePercent ?? meter.finalPercent) + '%'">
                <circle cx="50" cy="50" r="42" [attr.stroke-width]="design.meterSize"/>
                <circle cx="50" cy="50" r="42" pathLength="100" [attr.stroke-width]="design.meterSize"
                  [attr.stroke-dasharray]="meter.fill + ' 100'" transform="rotate(-90 50 50)"/>
              </svg>
            }
            @if (design.percentPosition === 'meter') {
              <span aria-hidden="true"><bdi>{{ (sourcePercent ?? meter.percent) | number:'1.0-1' }}%</bdi> מהיעד</span>
            }
          </div>
        }
      </div>
      @if (metrics.length) {
        <div class="metrics" [class.divided]="design.balanced && (showRaised || showGoal)" [class.vertical]="design.metricLayout === 'vertical'">
          @for (metric of metrics; track metric.id) {
            <div class="metric" [class.tile]="design.tiles" [class.icon-above]="design.iconPosition === 'above'"
              [class.icon-after]="design.iconPosition === 'after'">
              @if (design.icons) {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  @switch (metric.id) {
                    @case ('ambassadors') {<path d="M4 22V3m0 1c6-5 10 5 16 0v12c-6 5-10-5-16 0" stroke-linecap="round" stroke-linejoin="round"/>}
                    @case ('donors') {<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>}
                    @case ('days') {<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/>}
                    @default {<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>}
                  }
                </svg>
              }
              <span>
                @if (metric.id === 'percent') {
                  <bdi aria-hidden="true">{{ (sourcePercent ?? meter.percent) | number:'1.0-1' }}%</bdi>
                  <span class="accessible">{{ (sourcePercent ?? meter.finalPercent) | number:'1.0-1' }}%</span>
                } @else { <bdi>{{ metric.value | number }}</bdi> }
                <span class="metric-label">{{ metric.label }}</span>
              </span>
            </div>
          }
        </div>
      }
    </ng-template>
  `,
  styles: [`
    :host { display:block; min-inline-size:0; container-type:inline-size; }
    article { box-sizing:border-box; display:grid; gap:var(--gap); padding:var(--pad); min-inline-size:0;
      background:color-mix(in srgb,var(--bg) var(--opacity),transparent); color:var(--text);
      border:var(--border-size) solid var(--border); border-radius:var(--radius); text-align:var(--align); }
    .glass { backdrop-filter:blur(12px) saturate(1.2); }
    .shadow { box-shadow:0 12px 35px rgb(12 37 30 / 16%); }
    .summary,.amount,.progress-area { display:grid; gap:var(--gap); min-inline-size:0; }
    .amount strong { display:grid; color:var(--accent); font-size:min(var(--amount-size),15cqi); font-weight:500; line-height:1.15;
      font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
    .amount strong > * { grid-area:1 / 1; }
    .amount strong .accessible { position:static; inline-size:auto; block-size:auto; overflow:visible; clip-path:none; opacity:0; pointer-events:none; }
    .amount strong.bold { font-weight:800; }
    .above .progress-area { order:-1; }
    .progress-area { color:var(--accent); font-size:var(--metric-size); }
    .track { block-size:var(--meter-size); border-radius:20px; overflow:hidden; background:var(--track); }
    .track span { display:block; block-size:100%; background:var(--accent); border-radius:inherit; }
    .ring { inline-size:74px; justify-self:center; fill:none; stroke:var(--track); }
    .ring circle + circle { stroke:var(--accent); }
    .metrics { display:flex; flex-wrap:wrap; gap:var(--gap); font-size:var(--metric-size); }
    .metrics.vertical { flex-direction:column; }
    .metric { flex:1; display:flex; align-items:center; justify-content:var(--align); gap:5px; overflow-wrap:anywhere; }
    .metric.tile { color:var(--tile-text); background:var(--tile-bg); border-radius:var(--tile-radius); padding:8px; }
    .metric svg { inline-size:16px; block-size:16px; flex-shrink:0; color:var(--accent); }
    .balanced { color: var(--accent); }
    .balanced .summary[hidden] { display:none; }
    .balanced .amount small, .balanced .progress-area, .balanced .metric-label { font-size:13px; }
    .balanced .amount small { display:flex; align-items:center; flex-wrap:wrap; gap:4px; }
    .balanced svg:not(.ring) { inline-size:18px; block-size:18px; flex-shrink:0; }
    .balanced .metrics.divided { border-block-start:1px solid var(--border); padding-block-start:8px; }
    .balanced .metric bdi { font-weight:700; font-variant-numeric:tabular-nums; }
    .metric.icon-after svg { order:1; }
    .metric.icon-above { flex-direction:column; }
    .accessible { position:absolute; inline-size:1px; block-size:1px; overflow:hidden; clip-path:inset(50%); }
    @container (min-width: 340px) { .summary.side { grid-template-columns:minmax(0,1fr) auto; align-items:center; } }
  `],
})
export class FundraisingBoxComponent {
  @Input() ambassadorCount?: number;
  @Input({ required: true }) design!: StatsDesign;
  @Input({ required: true }) stats!: Record<string, unknown>;
  @Input() animationKey = 'campaign';
  @Input() currency: string | null = 'ILS';
  @Input() targetCurrency?: string | null;
  get goalCurrency(): string | null { return this.targetCurrency === undefined ? this.currency : this.targetCurrency; }
  @Input() replay = 0;
  @Input() goalLabel = 'מתוך יעד של';
  @Input() sourcePercent: number | null = null;
  @Input() supporterLabel = 'תורמים';
  get raised(): number { return Number(this.stats['raised']) || 0; }
  get goal(): number { return Number(this.stats['goal']) || 0; }
  get showRaised(): boolean {
    const value = this.stats['raised'];
    return this.stats['showRaised'] !== false &&
      (!this.design.balanced || ((typeof value === 'number' || typeof value === 'string' && value.trim() !== '') &&
        Number.isFinite(Number(value)) && Number(value) >= 0));
  }
  get showGoal(): boolean { return this.stats['showGoal'] !== false && this.goal > 0; }
  get progress(): boolean { return this.showRaised && statsProgressVisible(this.stats, this.goal); }

  get metrics(): { id: string; label: string; value?: number }[] {
    const metrics = [];
    if (this.stats['showDonors'] !== false && this.stats['donors'] != null)
      metrics.push({ id: 'donors', label: this.supporterLabel, value: Number(this.stats['donors']) });
    if (this.stats['showDays'] !== false && this.stats['days'] != null)
      metrics.push({ id: 'days', label: 'ימים נותרו', value: Number(this.stats['days']) });
    if (this.progress && this.design.percentPosition === 'metric') metrics.push({ id: 'percent', label: 'מהיעד' });
    const ordered = orderStatsMetrics(metrics, this.design);
    if (this.ambassadorCount !== undefined && (!this.design.balanced || this.ambassadorCount > 0)) {
      const donorIndex = ordered.findIndex(metric => metric.id === 'donors');
      ordered.splice(donorIndex < 0 ? ordered.length : donorIndex + 1, 0,
        { id: 'ambassadors', label: 'שגרירים', value: this.ambassadorCount });
    }
    return ordered;
  }

  get styles(): Record<string, string> {
    const d = this.design;
    const accent = d.accent || 'var(--fundraising-accent,currentColor)';
    return {
      '--accent': accent, '--track': 'color-mix(in srgb,var(--accent) 15%,transparent)',
      '--bg': d.bg || '#fff', '--text': d.text || 'inherit', '--opacity': d.opacity + '%',
      '--border': d.border || 'var(--track)', '--border-size': (d.borderEnabled ? d.borderWidth : 0) + 'px', '--radius': d.radius + 'px',
      '--tile-bg': d.tileBg || 'var(--track)', '--tile-text': d.tileText || 'inherit', '--tile-radius': d.tileRadius + 'px',
      '--align': d.align, '--gap': d.gap + 'px', '--pad': d.padding + 'px',
      '--meter-size': d.meterSize + 'px', '--amount-size': d.amountSize + 'px', '--metric-size': d.metricSize + 'px',
    };
  }
}

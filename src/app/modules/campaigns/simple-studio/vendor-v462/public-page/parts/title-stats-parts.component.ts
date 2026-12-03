import { BALANCED_STATS_PRESET, statsPreset } from '../../../../shared/components/fundraising-design';
import { NgTemplateOutlet } from '@angular/common';
import { ChevronDown, ChevronUp, LucideAngularModule } from 'lucide-angular';
import {showCampaignSummary, summaryDesign, summaryTextStyle, summaryBoxStyle, SummaryTarget} from './summary-design';
import { ARCHIVE_READ_ONLY } from '../../../archive-capabilities';
import type { ArchiveDetail } from '../../../archive-api.service';
import { FundraisingBoxComponent } from '../../../../shared/components/fundraising-box.component';
import { hasStatsPresentation, resolveStatsDesign, resolveStatsVisibility } from '../../../../shared/components/fundraising-design';
import { FundraisingAnimationSession, fundraisingStyle } from '../../../../shared/components/fundraising-animation';
import { FundraisingMeterComponent } from '../../../../shared/components/fundraising-meter.component';
import { STUDIO_PUBLIC_ACTIONS } from '../../../studio-public-actions';
import { ChangeDetectionStrategy, Component, ElementRef, Input, OnDestroy, ViewChild, ViewEncapsulation, inject, ChangeDetectorRef } from '@angular/core';
import { STUDIO_AMBASSADOR_COUNT, visibleStudioAmbassadorCount } from '../../../../utils/ambassador-count';
import { CardData, asText, money } from '../cards/card-format';
import { StatsCard } from './page-layout';
import { titleDescriptionStyle, titleStyle, titleSubtitleStyle } from './part-format';
import { PagePart } from './page-part';

/**
 * The campaign's title block below the Hero (old core `renderPreview`, part `title`): the title, the
 * short subtitle (hidden on a phone when the manager says so), the manager in the "story" details
 * layout, and the short description.
 */
@Component({
  selector: 'section[ham-title-part]',
  imports: [NgTemplateOutlet, LucideAngularModule],
  styles: [`
    #preview.preview .ham-campaign-summary {
      white-space:pre-wrap; overflow-wrap:anywhere; display:block!important;
      -webkit-line-clamp:unset!important; max-height:none!important; overflow:visible!important;
    }
    #preview.preview .ham-campaign-summary.ham-summary-clamped:not([contenteditable]) {
      display:-webkit-box!important; -webkit-box-orient:vertical;
      -webkit-line-clamp:var(--ham-summary-lines)!important; overflow:hidden!important;
    }
    #preview.preview .ham-summary-toggle {
      display:inline-flex; align-items:center; gap:5px; color:var(--primary,#246f65); background:transparent;
      border:0; padding:4px 0; min-height:32px; font:inherit; font-weight:700;
    }
    #preview.preview .ham-summary-toggle lucide-icon {display:inline-flex;pointer-events:none}
    #preview.preview .ham-summary-toggle:focus-visible {outline:2px solid currentColor;outline-offset:3px}
    dialog.ham-split-summary-dialog {
      box-sizing:border-box;position:fixed;inset:0;margin:auto;width:min(560px,calc(100% - 32px));
      max-height:min(78dvh,680px);padding:0;overflow:hidden;color:var(--ink,#203a36);
      background:#fff;border:1px solid #d5e2df;border-radius:16px;box-shadow:0 16px 64px #102d2940;
    }
    dialog.ham-split-summary-dialog[open] {display:flex;flex-direction:column}
    dialog.ham-split-summary-dialog::backdrop {background:#122b2866}
    .ham-split-summary-dialog header {display:flex;align-items:flex-start;gap:12px;padding:16px 20px;border-bottom:1px solid #e4eeea}
    .ham-split-summary-dialog h2 {margin:0;flex:1;min-width:0;font-size:1.25rem;overflow-wrap:anywhere}
    .ham-split-summary-dialog .ham-summary-close {
      flex:none;border:1px solid #d5e2df;border-radius:8px;background:#fff;color:inherit;
      padding:5px 10px;min-height:36px;font:inherit;cursor:pointer;
    }
    .ham-split-summary-dialog .ham-summary-scroll {min-height:0;overflow:auto;overscroll-behavior:contain;padding:16px 20px 20px}
    .ham-split-summary-dialog .ham-summary-scroll p {margin:0;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
    dialog.ham-split-summary-dialog.ham-summary-sheet {
      inset:auto 0 0;margin:0;width:100%;max-width:none;max-height:85dvh;border-radius:18px 18px 0 0;
    }
    .ham-summary-sheet .ham-summary-scroll {padding-bottom:max(20px,env(safe-area-inset-bottom))}
    #preview.preview.mobile [data-part="title"] .ham-mobile-summary-card {
      box-sizing:border-box; margin:12px 14px; padding:15px!important; min-width:0;
      background:white; border:1px solid #d5e2df; border-radius:13px; box-shadow:none;
    }
    #preview.preview.mobile .ham-mobile-summary-card .title-block-inner {padding:0!important}
    #preview.preview.mobile .ham-mobile-summary-card :is(h2,.campaign-intro-details) {padding-inline:0!important}
    #preview.preview.mobile .ham-mobile-summary-card h2 {overflow-wrap:anywhere}
  `],
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.class]': 'parts.partClass("title", cls)', 'data-part': 'title' },
  template: `@if (parts.layout.splitHero) {
    @if (parts.layout.splitIdentity) {
      <div class="ham-split-identity">
        @if (splitLogo) {<img class="ham-split-logo" [attr.src]="splitLogo" alt="לוגו הקמפיין">}
        <div>
          @if (parts.campaign['content'].hero.showText !== false || parts.campaign['content'].hero.showTextMobile !== false) {<h1 class="ham-split-heading" [style]="summaryStyle('title')">{{ parts.campaign['content'].hero.title || t['title'] }}</h1>}
          @if (parts.campaign['content'].hero.subtitle) {<p [style]="summaryStyle('subtitle')">{{ parts.campaign['content'].hero.subtitle }}</p>}
        </div>
      </div>
    }
    @if (summaryVisible) {<ng-container *ngTemplateOutlet="summary; context: { $implicit: 'ham-split-summary', style: summaryStyle('summary') }"/>}
    } @else if (cls.includes('ham-regular-summary')) {
    @if (summaryVisible) {<ng-container *ngTemplateOutlet="summary; context: { $implicit: 'ham-split-summary', style: regularSummaryStyle }"/>}
  } @else if (parts.device() !== 'mobile' || hasMobileSummaryContent) {<div class="title-block" [class.ham-mobile-summary-card]="parts.device() === 'mobile'" [attr.style]="'text-align:' + text(t['textAlign'] || 'right')"><div class="title-block-inner">@if (showTitleHeading) {<h2 [attr.style]="headingStyle + ';text-align:' + text(t['titleAlign'] || t['textAlign'] || 'right') + '!important'">{{ text(t['title']) }}</h2>}@if (showSubtitle) {<p class="campaign-short-subtitle" [attr.style]="subtitleStyle + ';text-align:' + text(t['subtitleAlign'] || t['textAlign'] || 'right') + '!important'">{{ text(t['subtitle']) }}</p>}<div class="campaign-intro-details">@if (showManager) {<div class="intro-manager">@if (ci['photo']) {<img class="info-avatar" [attr.src]="photo" alt="תמונת מנהל הקמפיין">} @else {<span class="info-avatar info-placeholder" aria-hidden="true">👤</span>}<div><small>מנהל הקמפיין</small><strong>{{ text(ci['manager']) }}</strong></div></div>}@if (summaryVisible) {<ng-container *ngTemplateOutlet="summary; context: { $implicit: 'campaign-short-description', style: regularDescriptionStyle }"/>}</div></div></div>}
  <ng-template #summary let-variant let-style="style">
    <p #clampedSummary [id]="summaryId" class="ham-campaign-summary" [class]="variant" [attr.style]="style + ';--ham-summary-lines:' + summaryLines"
      [class.ham-summary-clamped]="(parts.layout.splitHero || !expanded) && summaryLines > 0">{{ text(t['description']) }}</p>
    @if (summaryLines > 0 && (expanded || overflows)) {
      @if (parts.layout.splitHero) {
        <button type="button" class="ham-summary-toggle" aria-haspopup="dialog" [attr.aria-controls]="summaryId + '-dialog'"
          (click)="openSplitSummary($event)">קראו עוד
          <lucide-icon [img]="chevronDown" [size]="14" [strokeWidth]="1.75" aria-hidden="true" />
        </button>
      } @else {
        <button type="button" class="ham-summary-toggle" [attr.aria-controls]="summaryId" [attr.aria-expanded]="expanded"
          (click)="toggleSummary($event)">{{ expanded ? 'הצג פחות' : 'קראו עוד' }}
          <lucide-icon [img]="expanded ? chevronUp : chevronDown" [size]="14" [strokeWidth]="1.75" aria-hidden="true" />
        </button>
      }
    }
  </ng-template>
  @if (parts.layout.splitHero && summaryVisible) {
    <dialog #splitSummaryDialog class="ham-split-summary-dialog" dir="rtl" [id]="summaryId + '-dialog'"
      [class.ham-summary-sheet]="parts.device() === 'mobile'" [attr.aria-labelledby]="summaryId + '-dialog-heading'"
      (close)="restoreSummaryPosition()">
      <header>
        <h2 [id]="summaryId + '-dialog-heading'">{{ parts.campaign['content'].hero.title || t['title'] }}</h2>
        <button type="button" class="ham-summary-close" autofocus (click)="splitSummaryDialog.close()">סגירה</button>
      </header>
      <div class="ham-summary-scroll" tabindex="0" aria-label="תקציר הקמפיין"><p>{{ text(t['description']) }}</p></div>
    </dialog>
  }`
})
export class TitlePartComponent extends PagePart implements OnDestroy {
  readonly chevronDown = ChevronDown;
  readonly chevronUp = ChevronUp;
  private static summarySequence = 0;
  readonly summaryId = 'ham-campaign-summary-' + ++TitlePartComponent.summarySequence;
  private readonly summaryChanges = inject(ChangeDetectorRef);

  @ViewChild('splitSummaryDialog') private splitSummaryDialog?: ElementRef<HTMLDialogElement>;
  private summaryReturn?: {button: HTMLElement; x: number; y: number};

  openSplitSummary(event: Event): void {
    event.stopPropagation();
    const dialog = this.splitSummaryDialog?.nativeElement;
    if (!this.overflows || !dialog || dialog.open || !(event.currentTarget instanceof HTMLElement)) return;
    this.summaryReturn = {button: event.currentTarget, x: window.scrollX, y: window.scrollY};
    dialog.showModal();
  }

  restoreSummaryPosition(): void {
    const previous = this.summaryReturn;
    this.summaryReturn = undefined;
    if (!previous) return;
    if (previous.button.isConnected) previous.button.focus({preventScroll:true});
    if (window.scrollX !== previous.x || window.scrollY !== previous.y) {
      window.scrollTo({left:previous.x, top:previous.y, behavior:'instant'});
    }
  }

  toggleSummary(event: Event): void {
    event.stopPropagation();
    if (!this.expanded && !this.overflows) return;
    this.expanded = !this.expanded;
    // The shared page is created dynamically and is checked explicitly by Studio.
    this.summaryChanges.detectChanges();
    this.measureSummary();
  }
  private summaryElement?: HTMLElement;
  private summaryResize?: ResizeObserver;
  private summaryMutation?: MutationObserver;
  private measurement = 0;
  overflows = false;

  @ViewChild('clampedSummary') set clampedSummary(ref: ElementRef<HTMLElement> | undefined) {
    this.stopMeasurement();
    this.summaryElement = ref?.nativeElement;
    if (!this.summaryElement) return;
    this.summaryResize = new ResizeObserver(() => this.measureSummary());
    this.summaryResize.observe(this.summaryElement);
    this.summaryMutation = new MutationObserver(() => this.measureSummary());
    this.summaryMutation.observe(this.summaryElement, {characterData:true, childList:true, subtree:true, attributes:true, attributeFilter:['style', 'class', 'contenteditable']});
    void document.fonts.ready.then(() => this.measureSummary());
    this.measureSummary();
  }

  private measureSummary(): void {
    cancelAnimationFrame(this.measurement);
    this.measurement = requestAnimationFrame(() => {
      const element = this.summaryElement;
      if (!element || this.expanded || element.isContentEditable || !element.clientWidth) return;
      const overflow = this.summaryLines > 0 && element.scrollHeight > element.clientHeight + 1;
      if (overflow !== this.overflows) {
        this.overflows = overflow;
        this.summaryChanges.detectChanges();
      }
    });
  }

  private stopMeasurement(): void {
    cancelAnimationFrame(this.measurement);
    this.summaryResize?.disconnect();
    this.summaryMutation?.disconnect();
  }

  ngOnDestroy(): void {
    this.stopMeasurement();
    this.summaryElement = undefined;
  }

  @Input() cls = '';

  t!: CardData;
  ci!: CardData;
  headingStyle = '';
  subtitleStyle = '';
  descriptionStyle = '';
  descriptionAlign = '';
  showSubtitle = false;
  showManager = false;
  photo = '';
  expanded = false;
  get showTitleHeading(): boolean {
    const title = this.text(this.t['title']).trim();
    return this.parts.device() !== 'mobile' || (!!title && title !== this.text(this.parts.campaign['content'].hero.title).trim());
  }
  get hasMobileSummaryContent(): boolean {
    return this.showTitleHeading || this.showSubtitle || this.showManager || this.summaryVisible;
  }
  get summaryLines(): number {
    const styles = summaryDesign(this.parts.campaign, this.parts.device());
    if (styles['readMore'] === 'off') return 0;
    const fallback = this.parts.layout.splitHero
      ? this.parts.campaign['content'].hero.splitSummaryLines ?? 5
      : this.parts.device() === 'mobile' && !this.cls.includes('ham-regular-summary') ? 2 : 0;
    return Number(styles['lines'] ?? (styles['readMore'] === 'on' && !fallback ? 5 : fallback));
  }
  get regularDescriptionStyle(): string {
    return this.descriptionStyle + ';text-align:' + this.descriptionAlign + '!important;text-align-last:' +
      this.descriptionAlign + '!important;' + this.regularSummaryStyle;
  }
  private readonly readOnly = inject(ARCHIVE_READ_ONLY, {optional: true});
  get splitLogo(): string {
    const hero = this.parts.campaign['content'].hero;
    const styles = summaryDesign(this.parts.campaign, this.parts.device());
    if (this.readOnly?.sharedPublicHost) return this.parts.safe(hero.archiveSummaryLogo || hero.orgLogo);
    return hero.showOrgLogo === false || styles['logoPosition'] === 'hidden' || (styles['logoPosition'] === 'overlay' && hero.mediaType !== 'video' && this.parts.device() !== 'mobile')
      ? '' : this.parts.safe(hero.orgLogo);
  }
  summaryStyle(target: SummaryTarget): string {
    return summaryTextStyle(summaryDesign(this.parts.campaign, this.parts.device()), target);
  }
  get regularSummaryStyle(): string {
    const styles = summaryDesign(this.parts.campaign, this.parts.device());
    const align = (styles['summary'] as Record<string, unknown> | undefined)?.['align'];
    const alignment = align === 'right' || align === 'left' || align === 'center' || align === 'justify'
      ? ';text-align:' + align + '!important;text-align-last:' + align + '!important' : '';
    return summaryBoxStyle(styles) + ';' + this.summaryStyle('summary') + alignment;
  }
  get summaryVisible(): boolean {
    return showCampaignSummary(this.parts.campaign, this.parts.device());
  }

  constructor() { super(); this.render(); }

  protected render(): void {
    const campaign = this.parts.campaign;
    this.t = campaign['content'].title;
    this.ci = campaign['content'].campaignInfo;
    this.headingStyle = titleStyle(this.t);
    this.subtitleStyle = titleSubtitleStyle(this.t);
    this.descriptionStyle = titleDescriptionStyle(this.t);
    this.descriptionAlign = this.text(this.t['descriptionAlign'] || this.t['textAlign'] || 'right');
    this.showSubtitle = !!this.t['subtitle'] && (this.parts.device() !== 'mobile' || this.t['showSubtitleMobile'] !== false);
    this.showManager = this.ci['layout'] === 'story' && !!this.ci['showManager'] && !!campaign['visible'].campaignInfo;
    this.photo = this.parts.safe(this.ci['photo']);
  }

  text(v: unknown): string { return String(v ?? ''); }
}

/**
 * The funding summary (old core `renderPreview`, part `stats`): raised, goal, the progress bar and
 * its percentage, donors and days left, each behind its switch. In the panorama's Hero stats card
 * (the page layout puts this section in the card) it shows the card's content instead.
 */
@Component({
  selector: 'section[ham-stats-part]',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.class]': 'parts.partClass("stats", cls)', 'data-part': 'stats' },
  imports: [FundraisingMeterComponent, FundraisingBoxComponent],
  styles: [`
    .public-archive-metric-review { margin: 0 0 8px; padding: 8px 12px; background: #fff4d6; color: #493913; border-radius: 8px; }
    .public-meter-stats { --fundraising-track-size:14px; display:grid; gap:10px; text-align:center; }
    .public-meter-stats .donate-btn { width:100%; }
    #preview.preview [data-part="stats"]:has(> app-fundraising-box),
    #preview.preview.desktop.layout-panorama .ham-desktop-donation-column > [data-part="stats"]:has(> app-fundraising-box),
    #preview.preview.desktop.ham-sidebar-card-enabled .ham-desktop-donation-column > .ham-sidebar-stats-mount.ham-stats-v3-mount > [data-part="stats"],
    #preview.preview.desktop.ham-hero-stats-enabled .ham-hero-stats-mount.ham-stats-v3-mount > [data-part="stats"] {
      background:transparent!important; border:0!important; box-shadow:none!important;
      padding:0!important; min-height:0; overflow:visible!important; backdrop-filter:none;
    }
    #preview.preview.mobile [data-part="stats"]:has(> app-fundraising-box):not(.ham-split-intro *) {
      box-sizing:border-box;
      padding-inline:14px!important;
    }
  `],
  template: `@if (archiveReview; as review) {
    <div class="stats public-meter-stats" [style.--fundraising-accent]="accent">
      <p class="public-archive-metric-review" role="status">נתוני ארכיון · סכום הגיוס ממתין לאימות</p>
      @if (review.target) {<div class="stats-head"><span>יעד בדף המקור</span><strong>{{ review.target }}</strong></div>}
      @if (review.supporters) {<div class="stats-head"><span>תומכים בדף המקור</span><strong>{{ review.supporters }}</strong></div>}
      @if (review.raised) {<div class="stats-head"><span>גיוס לפי דף המקור</span><strong>{{ review.raised }}</strong></div>}
      @if (review.catalogRaised) {<div class="stats-head"><span>גיוס לפי הקטלוג</span><strong>{{ archiveValue(review.catalogRaised, 'ILS') }}</strong></div>}
      @if (review.endDate) {<div class="stats-head"><span>תאריך סיום</span><strong>{{ review.endDate }}</strong></div>}
    </div>
  } @else {@if (archiveMetrics && !s['archiveR6Presentation'] && !s['sharedHistoricalPresentation'] && s['archiveMetricsPending']) {
    <p class="public-archive-metric-review" role="status">תצוגה מקדימה · מדדים מוצעים ממתינים לאישור</p>
  }
  @if (archiveMetrics && !s['archiveR6Presentation'] && !s['sharedHistoricalPresentation'] && s['archiveAcceptance']) {
    <p class="public-archive-metric-review">נתוני מקור לצורך קבלה פרטית</p>
  }
  @if (archiveFundraising; as historical) {
    <app-fundraising-box [stats]="historical.stats" [design]="historical.design"
      [currency]="historical.currency" [targetCurrency]="historical.targetCurrency" [sourcePercent]="historical.sourcePercent" supporterLabel="תומכים" [style.--fundraising-accent]="accent" />
  } @else if (archiveMetrics) {
    @let approved = archiveMetrics;
    <div class="stats public-meter-stats" [class.public-archive-stat-r6]="s['archiveR6Presentation'] === true" [style.--fundraising-accent]="accent">
      @let values = archiveVisibleMetrics;
      @if (!values.length) {
        <p class="public-archive-metric-review" role="status">נתוני גיוס אינם זמינים</p>
      }
      @for (m of values; track m.key) {
        <div class="stats-head" [attr.data-archive-metric]="m.key">
          <span class="public-archive-stat-label">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              @switch (m.key) {
                @case ('supporters') {<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>}
                @case ('target') {<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l5-5"/>}
                @default {<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v11c0 4 14 4 14 0V6M5 11c0 4 14 4 14 0"/>}
              }
            </svg>{{ archiveLabel(m.key) }}
          </span>
          @if (approved.animate && m.key === 'raised' && m.unit === 'money' && archiveCanAnimate(m.value)) {
            <app-fundraising-meter [raised]="+m.value" [animated]="true" [presentation]="archivedAmount" />
            <ng-template #archivedAmount let-meter><strong class="stats-amount">{{ archiveValue(meter.displayed().toFixed(2), m.currency) }}</strong></ng-template>
          } @else { <strong [class.stats-amount]="m.key === 'raised'" [class.public-archive-secondary-value]="m.key !== 'raised'">{{ archiveValue(m.value, m.unit === 'money' ? m.currency : null) }}</strong> }
          @if (m.unit !== 'money' && m.unit !== 'unresolved' && m.unit !== m.key) { <small>{{ archiveLabel(m.unit) }}</small> }
        </div>
      }
      @if (archiveHasComparableGoal && approved.progressExact !== null) {
        <div class="progress"><div class="progress-fill" [style.width.%]="approved.fill"></div></div>
        <div class="stats-bottom"><b>{{ approved.sourceProgress ?? approved.progressExact }}% מהיעד</b></div>
      }
    </div>
  } @else if (usesPresentation) {
    <app-fundraising-box [stats]="visibleStats" [ambassadorCount]="ambassadors" [design]="design" [replay]="animation.previewReplay()" [style.--fundraising-accent]="accent">
      @if (actions && parts.deviceAllowed('donate') && meter) {
        <button type="button" class="donate-btn" (click)="actions.donate()">{{ donateLabel }}</button>
      }
    </app-fundraising-box>
  } @else if (meter) {
    <div class="stats public-meter-stats" [style.--fundraising-accent]="accent">
      @if (s['showRaised'] !== false) { <div class="stats-caption">סך התרומות שגויסו</div> }
      <app-fundraising-meter [raised]="s['raised']" [goal]="s['goal']" [animated]="animate" animationKey="campaign"
        [showRaised]="s['showRaised'] !== false" [showGoal]="s['showGoal'] !== false"
        [showProgress]="s['showProgress'] !== false" [replay]="animation.previewReplay()" />
      @if (meterDonors || meterDays || ambassadors !== undefined) { <div class="stats-bottom"><span>{{ meterDonors }}@if (ambassadors !== undefined) {@if (meterDonors) { &middot; }<span style="white-space:nowrap"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" width="1em" height="1em"><path d="M4 22V3m0 1c6-5 10 5 16 0v12c-6 5-10-5-16 0" stroke-linecap="round" stroke-linejoin="round"/></svg> {{ ambassadors }} שגרירים</span>}@if (meterDays) {@if (meterDonors || ambassadors !== undefined) { &middot; }{{ meterDays }}}</span></div> }
      @if (actions && parts.deviceAllowed('donate')) {
        <button type="button" class="donate-btn" (click)="actions.donate()">{{ donateLabel }}</button>
      }
    </div>
  } @else if (card) {@let k = card;@if (k.textOnly) {<div class="ham-cdl-text-stats">@for (m of k.text; track $index) {<div class="ham-cdl-text-item">@if (k.textIcons) {<span class="ham-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">@switch (m.icon) {@case ('days') {<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/>}@case ('percent') {<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/><path d="m12 12 7-7"/>}@case ('ambassadors') {<path d="M4 22V3m0 1c6-5 10 5 16 0v12c-6 5-10-5-16 0" stroke-linecap="round" stroke-linejoin="round"/>}@case ('donors') {<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2"/><circle cx="18" cy="9" r="2"/><path d="M18 14a5 5 0 0 1 4 5"/>}@default {<ellipse cx="12" cy="6" rx="7.5" ry="3"/><path d="M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6"/>}}</svg></span>}<strong>{{ m.value }}</strong><small>{{ m.label }}</small></div>}</div>} @else {<div class="ham-cdl-main"><div class="ham-cdl-copy">@if (k.caption) {<span class="ham-cdl-kicker">{{ k.caption }}</span>}@if (k.raised) {<strong class="ham-cdl-raised">{{ k.raised }}</strong>}@if (k.goal) {<span class="ham-cdl-target">{{ k.goal }}</span>}</div>@if (k.meter) {<div class="ham-cdl-ring" role="img" [attr.aria-label]="'התקדמות ' + k.meter"><span><b>{{ k.meter }}</b><small>מהיעד</small></span></div>}</div>@if (k.meter) {<div class="ham-cdl-horizontal"><div class="ham-cdl-track"><span [attr.style]="'width:' + k.barWidth"></span></div><b>{{ k.barLabel }}</b></div>}@if (k.donors !== null || k.days !== null || ambassadors !== undefined) {<div class="ham-cdl-kpis">@if (k.donors !== null) {<div class="ham-cdl-kpi"><span><strong>{{ k.donors }}</strong><small>תורמים</small></span><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2"/><circle cx="18" cy="9" r="2"/><path d="M18 14a5 5 0 0 1 4 5"/></svg></div>}@if (ambassadors !== undefined) {<div class="ham-cdl-kpi"><span><strong>{{ ambassadors }}</strong><small>שגרירים</small></span><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" width="1em" height="1em"><path d="M4 22V3m0 1c6-5 10 5 16 0v12c-6 5-10-5-16 0" stroke-linecap="round" stroke-linejoin="round"/></svg></div>}@if (k.days !== null) {<div class="ham-cdl-kpi"><span><strong>{{ k.days }}</strong><small>ימים נותרו</small></span><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/></svg></div>}</div>}}} @else {<div class="stats"><div class="stats-head"><div>@if (s['showRaised']) {<div class="stats-caption">גויסו עד כה</div><div class="stats-amount">{{ money(s['raised']) }}</div>}</div>@if (s['showGoal']) {<div class="stats-goal">{{ 'מתוך יעד של ' }}<b>{{ money(s['goal']) }}</b></div>}</div>@if (progress) {<div class="progress"><div class="progress-fill" [attr.style]="'width:' + fill + '%'"></div></div>}<div class="stats-bottom">@if (progress) {<b>{{ percent }}% מהיעד</b>}<span>{{ classicDonors }}@if (ambassadors !== undefined) {@if (classicDonors) { &middot; }<span style="white-space:nowrap"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" width="1em" height="1em"><path d="M4 22V3m0 1c6-5 10 5 16 0v12c-6 5-10-5-16 0" stroke-linecap="round" stroke-linejoin="round"/></svg> {{ ambassadors }} שגרירים</span>}@if (classicDays) {@if (classicDonors || ambassadors !== undefined) { &middot; }{{ classicDays }}}</span></div></div>}}`
})
export class StatsPartComponent extends PagePart {
  @Input() cls = '';

  private readonly archive = inject(ARCHIVE_READ_ONLY, { optional: true });
  private readonly ambassadorCount = inject(STUDIO_AMBASSADOR_COUNT, { optional: true });
  get ambassadors(): number | undefined {
    if (this.archive) return undefined;
    const module = this.parts.campaign['management']?.modules?.ambassadors;
    return visibleStudioAmbassadorCount(this.ambassadorCount?.(), this.parts.deviceAllowed('ambassadors'), module);
  }
  get archiveReview(): {target?:string; raised?:string; supporters?:string; endDate?:string; catalogRaised?:string} | null {
    return this.archive ? this.s['historicalReview'] ?? null : null;
  }
  archiveMetrics: ArchiveDetail['approvedMetrics'] | null = null;
  archiveLabel(key: string): string {
    return ({raised:'גויסו',target:'יעד',supporters:'תומכים',buyers:'רוכשים',subscriptions:'מנויים',annual_buyers:'רוכשים במסלול השנתי',digital_buyers:'רוכשים במסלול הדיגיטלי'} as Record<string,string>)[key] ?? '';
  }
  archiveValue(value: string, currency: string | null): string {
    const [whole, fraction] = value.split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return grouped + (fraction ? '.' + fraction : '') + (currency ? ' ' + (currency === 'ILS' ? '₪' : currency) : '');
  }
  archiveCanAnimate(value: string): boolean {
    return /^\d{1,12}(?:\.\d{1,2})?$/.test(value);
  }
  get archiveHasComparableGoal(): boolean {
    const values = this.archiveMetrics?.values ?? [];
    const raised = values.find(metric => metric.key === 'raised');
    const goal = values.find(metric => metric.key === 'target');
    return !!raised && !!goal && Number(goal.value) > 0 && raised.unit !== 'unresolved' &&
      raised.unit === goal.unit && raised.currency === goal.currency;
  }

  get archiveVisibleMetrics() {
    const values = this.archiveMetrics?.values ?? [];
    const hasRaised = values.some(metric => metric.key === 'raised');
    return values.filter(metric => metric.key !== 'target' ||
      (Number(metric.value) > 0 && (!hasRaised || this.archiveHasComparableGoal)));
  }

  get archiveFundraising() {
    const metrics = this.archiveMetrics;
    if (this.s['archiveR6Presentation'] === true && metrics &&
        metrics.values.every(value => ['raised','target','supporters'].includes(value.key))) {
      const raised = metrics.values.find(value => value.key === 'raised');
      const target = metrics.values.find(value => value.key === 'target' && Number(value.value) > 0);
      const supporters = metrics.values.find(value => value.key === 'supporters');
      if (raised || target || supporters) {
        const comparable = this.archiveHasComparableGoal;
        return {
          currency: raised?.unit === 'money' ? raised.currency : null,
          targetCurrency: target?.unit === 'money' ? target.currency : null,
          sourcePercent: comparable && metrics.sourceProgress != null ? Number(metrics.sourceProgress) : null,
          design: resolveStatsDesign({
            presetSelections: {shared:BALANCED_STATS_PRESET},
            presentation: {shared:{...statsPreset(BALANCED_STATS_PRESET), animated:metrics.animate}},
          }, this.parts.device() === 'desktop' ? 'desktop' : 'mobile'),
          stats: {raised:raised?.value ?? null, goal:target?.value ?? null,
            donors:supporters?.value ?? null, showDays:false, showProgress:comparable},
        };
      }
      return null;
    }
    const raised = metrics?.values.find(value => value.key === 'raised');
    if (!metrics || raised?.unit !== 'money' || !raised.currency || !this.archiveCanAnimate(raised.value) ||
        metrics.values.some(value => !['raised', 'target', 'supporters'].includes(value.key))) return null;

    const target = metrics.values.find(value => value.key === 'target');
    const supporters = metrics.values.find(value => value.key === 'supporters');
    if (target && (Number(target.value) <= 0 || target.unit !== 'money' || target.currency !== raised.currency || !this.archiveCanAnimate(target.value))) return null;
    if (supporters && (supporters.unit !== 'supporters' || !/^\d{1,12}$/.test(supporters.value))) return null;

    return {
      currency: raised.currency,
      targetCurrency: undefined,
      sourcePercent: metrics.sourceProgress != null ? Number(metrics.sourceProgress) : null,
      design: { ...this.design, icons: this.s['sharedHistoricalPresentation'] === true || this.design.icons, animated: metrics.animate },
      stats: { raised: Number(raised.value), goal: target ? Number(target.value) : null,
        donors: supporters ? Number(supporters.value) : null, showDays: false,
        showProgress: !!target && metrics.progressExact !== null },
    };
  }
  s!: CardData;
  readonly actions = inject(STUDIO_PUBLIC_ACTIONS, { optional: true });
  readonly animation = inject(FundraisingAnimationSession);
  get meter(): boolean { return this.animate || this.s[this.device + 'Appearance'] === 'meter'; }
  get animate(): boolean { return fundraisingStyle(this.s, this.device) === 'animated'; }
  get accent(): string { return this.parts.campaign['theme']?.primary || 'currentColor'; }
  get meterDonors(): string { return this.s['showDonors'] !== false ? (this.s['donors'] ?? 0) + ' תורמים' : ''; }
  get meterDays(): string {
    const days = this.s['meterDays'] === undefined ? this.s['days'] : this.s['meterDays'];
    return this.s['showDays'] !== false && days != null ? days + ' ימים נותרו' : '';
  }
  get donateLabel(): string { return this.parts.campaign['content'].donate?.text || 'תרמו עכשיו'; }
  get usesPresentation() { return hasStatsPresentation(this.s, this.device); }
  get visibleStats() { return resolveStatsVisibility(this.s, this.device); }
  get design() { return resolveStatsDesign(this.s, this.device, this.parts.campaign['management']?.heroStatsCard); }
  private get device(): 'desktop' | 'mobile' { return this.parts.device() === 'desktop' ? 'desktop' : 'mobile'; }
  /** In the panorama's Hero stats card (v4.47; old `hamApplyHeroStatsCard` rewrote this section): the card's content. */
  card: StatsCard | null = null;
  readonly money = money;
  /** Percent of the goal raised (core `pct`). */
  percent = 0;
  fill = 0;
  progress = false;
  /** "12 תורמים · 30 ימים נותרו" (the values printed as stored). */
  classicDonors = '';
  classicDays = '';

  constructor() { super(); this.render(); }

  protected render(): void {
    const s: CardData = this.s = this.parts.campaign['content'].stats;
    this.archiveMetrics = this.archive ? s['archiveMetrics'] ?? null : null;
    if (this.archiveMetrics) return;
    this.card = this.parts.layout.statsCard;
    const ambassadors = this.ambassadors;
    if (this.card?.textOnly && ambassadors !== undefined) {
      const text = [...this.card.text];
      const donorIndex = text.findIndex(metric => metric.icon === 'donors');
      text.splice(donorIndex < 0 ? text.length : donorIndex + 1, 0,
        { icon: 'ambassadors', label: 'שגרירים', value: String(ambassadors) });
      this.card = { ...this.card, text };
    }
    if (!this.usesPresentation && !this.meter) this.animation.settle('campaign', Number(s['raised']) || 0, performance.now());
    this.percent = s['goal'] ? Math.round(100 * s['raised'] / s['goal']) : 0;
    this.fill = Math.min(100, Math.max(0, this.percent));
    this.progress = Number(s['goal']) > 0 && s['showGoal'] !== false && s['showRaised'] !== false && s['showProgress'] !== false;
    [this.classicDonors, this.classicDays] = [
      s['showDonors'] ? `${asText(s['donors'] ?? 0)} תורמים` : '',
      s['showDays'] && s['days'] != null ? `${asText(s['days'])} ימים נותרו` : '',
    ];
  }
}

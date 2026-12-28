import { ManagerLinksComponent } from '../../wizard/manager-links.component';
import { AdminMobileDetailsComponent } from '../../../../../../shared/components/admin-mobile/admin-mobile-presentation';
import { StoryHtmlDirective } from './story-part.component';
import { storyMarkup } from './story-node';
import { StoryContent, activeStoryBlocks, sectionNodes } from '../../story-builder/story-sections';
import { sanitizeStudioRichHtml } from '../../../../../../shared/utils/sanitize-rich-html';
import { DISPLAY_MANAGER } from '../../wizard/manager-profile';
import { CanvasTextComponent } from '../../preview/canvas-text.component';
import { CanvasTextTarget, CANVAS_TEXT_TARGETS, STUDIO_DIRECT_EDIT } from '../../preview/canvas-edit-targets';
import { STUDIO_CANVAS_SELECTION } from '../../preview/canvas-edit-targets';
import { isClippedText } from '../cards/text-overflow';
import { FundraisingMeterComponent } from '../../../../shared/components/fundraising-meter.component';
import { STUDIO_PUBLIC_ACTIONS } from '../../../studio-public-actions';
import { BALANCED_STATS_PRESET, statsPreset } from '../../../../shared/components/fundraising-design';
import { ARCHIVE_READ_ONLY } from '../../../archive-capabilities';
import type { ArchiveDetail } from '../../../archive-api.service';
import { FundraisingBoxComponent } from '../../../../shared/components/fundraising-box.component';
import { resolveStatsDesign } from '../../../../shared/components/fundraising-design';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Input, ViewChild, ViewEncapsulation, inject } from '@angular/core';
import { campaignHeroMetrics, studioHeadingFontFamily } from '../../preview/campaign-hero-preview';
import { CardData, asText, money } from '../cards/card-format';
import { StatsCard } from './page-layout';
import { titleDescriptionStyle, titleStyle, titleSubtitleStyle } from './part-format';
import { PagePart } from './page-part';
import { NgTemplateOutlet } from '@angular/common';
import { HmIconComponent } from '../../../../../../shared/ui/design-system/icon.component';
import { STUDIO_AMBASSADOR_COUNT, visibleStudioAmbassadorCount } from '../../../../utils/ambassador-count';



/**
 * The campaign's title block below the Hero (old core `renderPreview`, part `title`): the title, the
 * short subtitle (hidden on a phone when the manager says so), the manager in the "story" details
 * layout, and the short description.
 */
@Component({
  selector: 'section[ham-title-part]',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ManagerLinksComponent,CanvasTextComponent, AdminMobileDetailsComponent, StoryHtmlDirective],
  host: { '[attr.class]': 'parts.partClass("title", cls)', 'data-part': 'title', '[attr.tabindex]': 'canvasTabIndex' },
  template: `@if (parts.layout.splitHero) {
    @if (parts.campaign['content'].hero.contentLogo; as slot) {
      @if (slot.visible && slot.logo && !besideLogo) {
        <div [style.text-align]="slot.position === 'beside-left' ? 'left' : slot.position === 'left' || slot.position === 'center' ? slot.position : 'right'">
          <img class="ham-split-logo" [src]="parts.safe(slot.logo)" alt="לוגו הקמפיין">
        </div>
      }
    }
    @if (parts.layout.splitIdentity || splitDescription) {
      <div class="ham-split-identity" [class.ham-archive-summary-logo]="archiveDefaultSummaryLogo">
        @if (besideLogo) {
          <img class="ham-split-logo" [style.order]="besideLogo.position === 'beside-left' ? 1 : 0"
               [src]="parts.safe(besideLogo.logo)" alt="לוגו הקמפיין">
        }
        @if (splitLogo) {<img class="ham-split-logo" [src]="splitLogo" alt="לוגו הקמפיין">}
        <div>
          @if (splitDescription) {
            @if (t['title'] && t['title'] !== parts.campaign['content'].hero.title) {
              @if (directTitleEnabled) {
                <ham-canvas-text tag="h2" textClass="ham-split-heading" [target]="bodyTitleTarget" [headingStyle]="headingStyle" [value]="text(t['title'])" />
              } @else {
                <h2 class="ham-split-heading" [attr.style]="headingStyle">{{ text(t['title']) }}</h2>
              }
            }
            @if (showSubtitle) {
              @if (canEditBodyText('subtitle')) {
                <ham-canvas-text tag="p" [target]="textTargets.subtitle" [headingStyle]="subtitleStyle" [value]="text(t['subtitle'])" />
              } @else {
                <p [attr.style]="subtitleStyle">{{ text(t['subtitle']) }}</p>
              }
            }
          } @else {
          @if (parts.campaign['content'].hero.showText !== false || parts.campaign['content'].hero.showTextMobile !== false) {@if (canEditBodyText(splitTitleTarget)) {<ham-canvas-text tag="h1" textClass="ham-split-heading" [target]="splitTitleTarget" [headingStyle]="splitHeadingFont ? 'font-family:' + splitHeadingFont : ''" [value]="text(parts.campaign['content'].hero.title || t['title'])" />} @else {<h1 class="ham-split-heading" [style.font-family]="splitHeadingFont">{{ parts.campaign['content'].hero.title || t['title'] }}</h1>}}
          @if (parts.campaign['content'].hero.subtitle) {@if (canEditBodyText(textTargets.heroSubtitle)) {<ham-canvas-text tag="p" [target]="textTargets.heroSubtitle" [headingStyle]="splitSubtitleFont ? 'font-family:' + splitSubtitleFont : ''" [value]="text(parts.campaign['content'].hero.subtitle)" />} @else {<p [style.font-family]="splitSubtitleFont">{{ parts.campaign['content'].hero.subtitle }}</p>}}
          }
        </div>
      </div>
    }
    @if (summaryVisible) {
      @if (canEditBodyText('description')) {
        <ham-canvas-text #summary tag="p" [textClass]="summaryLines>0 ? 'ham-split-summary ham-text-clamped' : 'ham-split-summary'"
          [style.--ham-summary-lines]="summaryLines" [target]="textTargets.description" [headingStyle]="descriptionStyle" [value]="editableSummary" />
      } @else if (richSummary) {
        <div #summary class="ham-split-summary" [class.ham-text-clamped]="summaryLines>0"
          [style.--ham-summary-lines]="summaryLines" [style]="summaryAlignment" [hamStoryHtml]="richSummary"></div>
      } @else {
        <p #summary class="ham-split-summary" [class.ham-text-clamped]="summaryLines>0"
          [style.--ham-summary-lines]="summaryLines" [style]="summaryAlignment" data-reward-clamp>{{description}}</p>
      }
      @if (summaryTruncated && summaryLines>0) {
        <hm-admin-mobile-details #details [centered]="true" triggerLabel="קראו עוד" heading="על הקמפיין">
          @if (richSummary) {<div class="ham-summary-copy" [hamStoryHtml]="richSummary"></div>}
          @else {<div class="ham-summary-copy">{{description}}</div>}
          @if (hasFullStory) {
            <button type="button" class="ham-full-story" (click)="details.close(); goToStory()">לסיפור הקמפיין המלא</button>
          }
        </hm-admin-mobile-details>
      }
    }
  } @else {<div class="title-block" [attr.style]="'text-align:' + text(t['textAlign'] || 'right')"><div class="title-block-inner">@if (directTitleEnabled) {<ham-canvas-text [target]="bodyTitleTarget" [headingStyle]="canvasHeadingStyle" [value]="text(t['title'])" />} @else {<h2 [attr.style]="canvasHeadingStyle">{{ text(t['title']) }}</h2>}@if (showSubtitle) {@if (canEditBodyText('subtitle')) {<ham-canvas-text tag="p" textClass="campaign-short-subtitle" [target]="textTargets.subtitle" [headingStyle]="subtitleStyle + ';text-align:' + text(t['subtitleAlign'] || t['textAlign'] || 'right') + '!important'" [value]="text(t['subtitle'])" />} @else {<p class="campaign-short-subtitle" [attr.style]="subtitleStyle + ';text-align:' + text(t['subtitleAlign'] || t['textAlign'] || 'right') + '!important'">{{ text(t['subtitle']) }}</p>}}<div class="campaign-intro-details">@if (showManager) {<div class="intro-manager">@if (ci['photo']) {<img class="info-avatar" [attr.src]="photo" alt="תמונת מנהל הקמפיין">} @else {<span class="info-avatar info-placeholder" aria-hidden="true">👤</span>}<div><small>מנהל הקמפיין</small><strong>{{ text(ci['manager']) }}</strong>@if (displayProfile && ci['role']) {<small>{{ci['role']}}</small>}<ham-manager-links [revision]="managerRevision" /></div></div>}@if (summaryVisible) {@if (canEditBodyText('description')) {<ham-canvas-text tag="p" textClass="campaign-short-description" [target]="textTargets.description" [headingStyle]="descriptionStyle + ';text-align:' + descriptionAlign + '!important;text-align-last:' + descriptionAlign + '!important'" [value]="text(t['description'])" />} @else {<p class="campaign-short-description" [attr.style]="descriptionStyle + ';' + (summaryAlignment || 'text-align:' + descriptionAlign + '!important;text-align-last:' + descriptionAlign + '!important')">{{ text(t['description']) }}</p>}}</div></div></div>}`
})
export class TitlePartComponent extends PagePart {
  readonly textTargets = CANVAS_TEXT_TARGETS;
  canEditBodyText(field: CanvasTextTarget | 'subtitle' | 'description'): boolean {
    return this.selection?.canEditCanvasText(typeof field === 'string' ? this.textTargets[field] : field) === true;
  }

  get splitTitleTarget(): CanvasTextTarget {
    return this.parts.campaign['content'].hero.title ? this.textTargets.heroTitle : this.textTargets.bodyTitle;
  }

  readonly bodyTitleTarget = CANVAS_TEXT_TARGETS.bodyTitle;
  private readonly canvasEdit = inject(STUDIO_DIRECT_EDIT, { optional: true });
  private readonly selection = this.canvasEdit ? inject(STUDIO_CANVAS_SELECTION) : null;

  get splitHeadingFont(): string | null {
    const hero = this.parts.campaign['content'].hero;
    return studioHeadingFontFamily(hero.title ? hero.titleFontFamily : this.t['titleFontFamily']);
  }

  get splitSubtitleFont(): string | null {
    return studioHeadingFontFamily(this.parts.campaign['content'].hero.subtitleFontFamily);
  }

  get directTitleEnabled(): boolean {
    return this.selection?.canEditCanvasText(this.bodyTitleTarget) === true;
  }

  private readonly publicActions = inject(STUDIO_PUBLIC_ACTIONS, { optional: true });
  summaryAlignment = '';

  get canvasHeadingStyle(): string {
    if (this.summaryAlignment) return this.headingStyle;
    return this.headingStyle + ';text-align:' + this.text(this.t['titleAlign'] || 'center') + '!important';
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
  managerRevision = '';
  displayProfile = false;
  photo = '';
  summaryTruncated = false;
  richSummary:string|null=null;
  hasFullStory=false;
  private readonly titleHost = inject(ElementRef<HTMLElement>);
  private summaryElement?: HTMLElement;
  private summaryObserver?: ResizeObserver;
  private summaryFrame?: number;
  private measuredWidth = 0;
  private measuredHeight = 0;
  description = '';
  editableSummary = '';
  private readonly destroyRef = inject(DestroyRef);
  private readonly fontsChanged = () => this.scheduleSummaryMeasurement();

  @ViewChild('summary',{read:ElementRef}) set summary(element: ElementRef<HTMLElement> | undefined) {
    this.summaryObserver?.disconnect();
    const node=element?.nativeElement;
    this.summaryElement=node?.matches('ham-canvas-text') ? node.querySelector('p') ?? undefined : node;
    this.measuredWidth = 0;
    if (!this.summaryElement) return;
    if (typeof ResizeObserver !== 'undefined') {
      this.summaryObserver = new ResizeObserver(([entry]) => {
        const width = entry.contentRect.width;
        if (width !== this.measuredWidth || entry.contentRect.height !== this.measuredHeight) {
          this.measuredHeight=entry.contentRect.height;
          this.measuredWidth = width;
          this.scheduleSummaryMeasurement();
        }
      });
      this.summaryObserver.observe(this.summaryElement);
    }
    this.scheduleSummaryMeasurement();
  }

  private scheduleSummaryMeasurement(): void {
    if (!this.summaryElement || this.summaryFrame !== undefined) return;
    this.summaryFrame = requestAnimationFrame(() => {
      this.summaryFrame = undefined;

      const truncated = !!this.summaryElement && this.summaryLines > 0 && isClippedText(this.summaryElement);
      if (this.summaryTruncated !== truncated) {
        this.summaryTruncated = truncated;
        this.update();
      }
    });
  }
  goToStory():void {
    const root:Element|null=this.titleHost.nativeElement.closest('#preview');
    const story=root?.querySelector<HTMLElement>('[data-part="story"]');
    if (!story || !this.hasFullStory) return;
    if (this.parts.layout.mobileTabs?.some(t=>t.id==='story')) {
      this.parts.setMobileTab('story');
      this.parts.selectMobileTab('story');
    } else if (this.parts.layout.tabs?.some(t=>t.id==='story')) {
      this.parts.setPanoramaTab('story');
      this.parts.selectPanoramaTab('story');
    }
    requestAnimationFrame(()=>{ if (story.isConnected) story.scrollIntoView({block:'start'}); });
  }
  get summaryLines(): number { return Number(this.parts.campaign['content'].hero.splitSummaryLines ?? 5); }
  private readonly archiveSummary = inject(ARCHIVE_READ_ONLY, {optional:true});
  private get summaryLogoPosition(): string | undefined {
    return this.parts.campaign['content'].title.summaryDesign?.split?.[this.parts.device()]?.logoPosition;
  }
  get archiveDefaultSummaryLogo(): boolean {
    return !!this.archiveSummary && !this.summaryLogoPosition;
  }
  get splitDescription(): boolean {
    return !this.parts.layout.splitIdentity && this.parts.campaign['content'].hero.splitDescription === true
      && (!!this.t['title'] || this.showSubtitle);
  }
  get besideLogo() {
    const slot = this.parts.campaign['content'].hero.contentLogo;
    return (this.parts.layout.splitIdentity || this.splitDescription) && slot?.visible && slot.logo &&
      ['beside-left','beside-right'].includes(slot.position) ? slot : null;
  }
  get splitLogo(): string {
    const hero = this.parts.campaign['content'].hero;
    if (hero.contentLogo) return '';
    const position = this.summaryLogoPosition;
    if (hero.showOrgLogo === false || (this.archiveSummary && (position === 'hidden' ||
        (position === 'overlay' && hero.mediaType !== 'video' && this.parts.device() !== 'mobile')))) return '';
    return this.parts.safe(hero.orgLogo);
  }
  get summaryVisible(): boolean {
    const hero = this.parts.campaign['content'].hero;
    if (!this.t['description'] || (this.parts.layout.splitHero && !this.editableSummary.trim())) return false;
    if (this.parts.device() === 'mobile') return true;
    if (this.parts.layout.splitHero) return hero.splitSummaryDesktop !== 'hidden';
    return hero.splitEnabled === undefined || hero.splitRegularSummaryDesktop === true;
  }


  constructor() {
    super();
    this.render();
    document.fonts?.addEventListener('loadingdone',this.fontsChanged);
    window.addEventListener('resize',this.fontsChanged);
    this.destroyRef.onDestroy(() => {
      this.summaryObserver?.disconnect();
      if (this.summaryFrame !== undefined) cancelAnimationFrame(this.summaryFrame);
      document.fonts?.removeEventListener('loadingdone',this.fontsChanged);
      window.removeEventListener('resize',this.fontsChanged);
    });
  }

  protected render(): void {
    const campaign = this.parts.campaign;
    this.t = campaign['content'].title;
    const description = this.text(this.t['description']);
    if (description !== this.description) {
      this.description = description;
      this.richSummary = storyMarkup(description);
      this.editableSummary = this.richSummary ? summaryText(description) : description;
      this.summaryTruncated = false;
    }
    const layout=this.parts.layout;
    this.hasFullStory=layout.splitHero && layout.top.some(n=>(n.t==='part' && n.id==='story') || !!n.find('story'))
      && hasSeparateStory(campaign['content'].story,description);
    this.scheduleSummaryMeasurement();
    this.ci = campaign['content'].campaignInfo;
    this.headingStyle = titleStyle(this.t);
    this.subtitleStyle = titleSubtitleStyle(this.t);
    this.descriptionStyle = titleDescriptionStyle(this.t);
    this.descriptionAlign = this.text(this.t['descriptionAlign'] || this.t['textAlign'] || 'right');
    const intro = !this.archiveSummary && this.parts.device() === 'mobile'
      ? this.publicActions?.savedIntroAlignment?.() : undefined;
    this.summaryAlignment = '';
    if (intro) {
      this.headingStyle += ';direction:rtl;text-align:' + intro.title + '!important';
      this.summaryAlignment = 'direction:rtl;text-align:' + intro.description + '!important;text-align-last:'
        + (intro.description === 'justify' ? 'right' : intro.description) + '!important';
    }
    this.showSubtitle = !!this.t['subtitle'] && (this.parts.device() !== 'mobile' || this.t['showSubtitleMobile'] !== false);
    this.managerRevision = campaign['management']?.managerRevision || '';
    this.displayProfile = !!this.managerRevision || campaign['management']?.managerSource===DISPLAY_MANAGER;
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
  imports: [NgTemplateOutlet, HmIconComponent, FundraisingBoxComponent, FundraisingMeterComponent],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`.public-meter-stats{--fundraising-track-size:14px;display:grid;gap:10px;text-align:center}.public-meter-stats .donate-btn{width:100%}
    .ham-ambassador-stat{display:inline-flex;align-items:center;gap:.3em;white-space:nowrap}.ham-cdl-kpi > app-icon{width:23px;height:23px}
    #preview .public-archive-stat-label{display:inline-flex;align-items:center;gap:.4rem}
    #preview .public-archive-stat-r6{padding:16px;box-shadow:none;color:var(--fundraising-accent)}
    #preview .public-archive-stat-r6 .stats-head{display:grid;justify-items:start;gap:4px;font-size:13px}
    #preview .public-archive-stat-r6 .stats-amount{font-size:32px;line-height:1.15}
    #preview .public-archive-stat-r6 [data-archive-metric="supporters"] strong{font-size:24px;line-height:1.2}
    #preview .public-archive-stat-r6 [data-archive-metric="supporters"]:not(:first-child){border-block-start:1px solid #d7e2de;margin-block-start:8px;padding-block-start:8px}
    #preview.preview.mobile .public-archive-stat-r6 .stats-amount{font-size:28px}
    #preview.preview.mobile .public-archive-stat-r6 [data-archive-metric="supporters"] strong{font-size:22px}
    #preview .public-archive-stat-label svg{flex:none;width:1rem;height:1rem}
    #preview .public-archive-secondary-value{font-size:inherit}
    #preview.preview.desktop .ham-hero-stats-mount[data-shape="tall"] .ham-cdl-kpi > app-icon{width:19px;height:19px}
    #preview.preview.desktop .ham-hero-stats-mount.ham-cdl-icons-variant:not(.ham-sidebar-stats-mount) .ham-cdl-text-stats.ham-with-five-metrics{grid-template-columns:repeat(5,minmax(0,1fr))!important}`],
  host: { '[attr.class]': 'cexSecondary ? cls : parts.partClass("stats", cls)', '[attr.data-part]': 'cexSecondary ? null : "stats"', '[attr.tabindex]': 'cexSecondary ? null : canvasTabIndex' },
  template: `@let review = archiveReview; @if (parts.layout.wideHeroPreview) {
    @let metrics = cexMetrics;
    @if (cexOpeningV3) {
      @let shown = cexOpeningMetrics;
      <div class="cex-raised-summary cex-raised-summary-v3">
        @if (metrics.raised; as finalAmount) {
          <div class="cex-raised-label">עד כה גויסו</div>
          @if (shown.raised; as amount) {
            <bdi dir="ltr" aria-hidden="true" class="cex-money cex-raised" [style.--cex-money-length]="finalAmount.length">
              <span class="cex-currency">{{ amount.symbol }}</span><span>{{ amount.number }}</span>
            </bdi>
          }
          <bdi dir="ltr" class="cex-v3-accessible">{{ finalAmount.symbol }} {{ finalAmount.number }}</bdi>
        }
        @if (metrics.goal; as goal) {
          <p class="cex-goal">מתוך יעד <bdi dir="ltr" class="cex-money cex-goal-money"><span>{{ goal.symbol }}</span><span>{{ goal.number }}</span></bdi></p>
        }
        @if (metrics.progress != null) {
          <div class="cex-thermometer-label" aria-hidden="true"><strong>{{ shown.progress }}%</strong><span>מהיעד</span></div>
          <progress aria-hidden="true" [value]="cexOpeningFill" max="100"></progress>
          <div class="cex-v3-accessible" role="progressbar" aria-label="התקדמות הגיוס"
               [attr.aria-valuenow]="boundedPercent(metrics.progress)" [attr.aria-valuetext]="metrics.progress + '%'"></div>
        }
        @if (metrics.donors != null || ambassadors != null) {
          <div class="cex-indicators">
            @if (metrics.donors != null) { <div><strong>{{ metrics.donors }}</strong><span>{{ metrics.donors === 1 ? 'תומך' : 'תומכים' }}</span></div> }
            @if (ambassadors != null) { <div><strong>{{ ambassadors }}</strong><span>{{ ambassadors === 1 ? 'שגריר' : 'שגרירים' }}</span></div> }
          </div>
        }
      </div>
    } @else if (metrics.raised || metrics.goal || metrics.donors != null || ambassadors != null) {
      <div class="cex-raised-summary">
        @if (metrics.raised) {
          <div class="cex-raised-label" [class.cex-campaign-total]="cexCampaignTotal">{{ cexCampaignTotal ? 'סך גיוס הקמפיין' : 'עד כה גויסו' }}</div>
          <bdi dir="ltr" class="cex-money cex-raised" [style.--cex-money-length]="metrics.raised.length"><span class="cex-currency">{{ metrics.raised.symbol }}</span><span>{{ metrics.raised.number }}</span></bdi>
        }
        @if (metrics.goal) { <p class="cex-goal">מתוך יעד <bdi dir="ltr" class="cex-money cex-goal-money" [style.--cex-money-length]="metrics.goal.length"><span class="cex-currency">{{ metrics.goal.symbol }}</span><span>{{ metrics.goal.number }}</span></bdi></p> }
        @if (metrics.progress != null) {
          <progress [value]="metrics.progress" max="100" aria-label="התקדמות הגיוס"></progress>
        }
        @if (metrics.progress != null || metrics.donors != null || ambassadors != null) {
          <div class="cex-indicators">
            @if (metrics.progress != null) { <div><strong>{{ metrics.progress }}%</strong><span>מהיעד</span></div> }
            @if (metrics.donors != null) { <div><strong>{{ metrics.donors }}</strong><span>{{ metrics.donors === 1 ? 'תומך' : 'תומכים' }}</span></div> }
            @if (ambassadors != null) { <div><strong>{{ ambassadors }}</strong><span>{{ ambassadors === 1 ? 'שגריר' : 'שגרירים' }}</span></div> }
          </div>
        }
      </div>
    }
  } @else if (!archive && meter) {
    <div class="stats public-meter-stats" [style.--fundraising-accent]="accent">
      @if (s['showRaised'] !== false) { <div class="stats-caption">סך התרומות שגויסו</div> }
      <app-fundraising-meter [raised]="s['raised']" [goal]="s['goal']" [animated]="animate"
        [showRaised]="s['showRaised'] !== false" [showGoal]="s['showGoal'] !== false"
        [showProgress]="s['showProgress'] !== false" />
      @if (meterDetails) { <div class="stats-bottom">{{ meterDetails }}</div> }
      @if (actions && parts.deviceAllowed('donate')) {
        <button type="button" class="donate-btn" (click)="actions.donate()">{{ donateLabel }}</button>
      }
    </div>
  } @else if (review) {
    <div class="stats public-meter-stats" [style.--fundraising-accent]="accent">
      <p class="public-archive-metric-review" role="status">נתוני ארכיון · סכום הגיוס ממתין לאימות</p>
      @if (review.target) {<div class="stats-head"><span>יעד בדף המקור</span><strong>{{ review.target }}</strong></div>}
      @if (review.supporters) {<div class="stats-head"><span>תומכים בדף המקור</span><strong>{{ review.supporters }}</strong></div>}
      @if (review.raised) {<div class="stats-head"><span>גיוס לפי דף המקור</span><strong>{{ review.raised }}</strong></div>}
      @if (review.catalogRaised) {<div class="stats-head"><span>גיוס לפי הקטלוג</span><strong>{{ archiveValue(review.catalogRaised, 'ILS') }}</strong></div>}
      @if (review.endDate) {<div class="stats-head"><span>תאריך סיום</span><strong>{{ review.endDate }}</strong></div>}
    </div>
  } @else {
    <ng-template #ambassadorText>@if (ambassadors !== undefined) {<div class="ham-cdl-text-item">@if (card?.textIcons) {<span class="ham-stat-icon" aria-hidden="true"><app-icon name="flag" [stroke]="1.8" /></span>}<strong>{{ ambassadors }}</strong><small>שגרירים</small></div>}</ng-template>

      @if (archiveMetrics && !s['archiveR6Presentation'] && !s['sharedHistoricalPresentation'] && s['archiveMetricsPending']) {
    <p class="public-archive-metric-review" role="status">תצוגה מקדימה · מדדים מוצעים ממתינים לאישור</p>
  }
  @if (archiveMetrics && !s['archiveR6Presentation'] && !s['sharedHistoricalPresentation'] && s['archiveAcceptance']) {
    <p class="public-archive-metric-review">נתוני מקור לצורך קבלה פרטית</p>
  }
  @if (archiveFundraising; as historical) {
    <app-fundraising-box [stats]="historical.stats" [design]="historical.design"
      [currency]="historical.currency" [targetCurrency]="historical.targetCurrency" supporterLabel="תומכים" [style.--fundraising-accent]="accent" />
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
        <div class="stats-bottom"><b>{{ approved.progressExact }}% מהיעד</b></div>
      }
    </div>
  } @else if (!archive && design.balanced) {
    <app-fundraising-box [stats]="s" [design]="design" [ambassadorCount]="ambassadors"
      [currency]="s['currency'] || 'ILS'" [style.--fundraising-accent]="accent" />
  } @else { @if (card; as k) {@if (k.textOnly) {<div class="ham-cdl-text-stats" [class.ham-with-five-metrics]="ambassadors !== undefined && k.text.length === 4">@if (k.donors === null) {<ng-container *ngTemplateOutlet="ambassadorText" />}
      @for (m of k.text; track $index) {<div class="ham-cdl-text-item">@if (k.textIcons) {<span class="ham-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">@switch (m.icon) {@case ('days') {<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/>}@case ('percent') {<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/><path d="m12 12 7-7"/>}@case ('donors') {<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2"/><circle cx="18" cy="9" r="2"/><path d="M18 14a5 5 0 0 1 4 5"/>}@default {<ellipse cx="12" cy="6" rx="7.5" ry="3"/><path d="M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6"/>}}</svg></span>}<strong>{{ m.value }}</strong><small>{{ m.label }}</small></div>
      @if (m.icon === "donors") {<ng-container *ngTemplateOutlet="ambassadorText" />}}</div>} @else {
      <div class="ham-cdl-main"><div class="ham-cdl-copy">@if (k.caption) {<span class="ham-cdl-kicker">{{ k.caption }}</span>}@if (k.raised) {<strong class="ham-cdl-raised">{{ k.raised }}</strong>}@if (k.goal) {<span class="ham-cdl-target">{{ k.goal }}</span>}</div>@if (k.meter) {<div class="ham-cdl-ring" role="img" [attr.aria-label]="'התקדמות ' + k.meter"><span><b>{{ k.meter }}</b><small>מהיעד</small></span></div>}</div>@if (k.meter) {
      <div class="ham-cdl-horizontal"><div class="ham-cdl-track"><span [attr.style]="'width:' + k.barWidth"></span></div><b>{{ k.barLabel }}</b></div>}@if (k.donors !== null || k.days !== null || ambassadors !== undefined) {
      <div class="ham-cdl-kpis">@if (k.donors !== null) {<div class="ham-cdl-kpi"><span><strong>{{ k.donors }}</strong><small>תורמים</small></span><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2"/><circle cx="18" cy="9" r="2"/><path d="M18 14a5 5 0 0 1 4 5"/></svg></div>}@if (ambassadors !== undefined) {<div class="ham-cdl-kpi"><span><strong>{{ ambassadors }}</strong><small>שגרירים</small></span><app-icon name="flag" [stroke]="1.8" /></div>}
      @if (k.days !== null) {<div class="ham-cdl-kpi"><span><strong>{{ k.days }}</strong><small>ימים נותרו</small></span><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/></svg></div>}</div>}}} @else {
      <div class="stats"><div class="stats-head"><div>@if (s['showRaised']) {<div class="stats-caption">גויסו עד כה</div><div class="stats-amount">{{ money(s['raised']) }}</div>}</div>@if (s['showGoal']) {<div class="stats-goal">{{ 'מתוך יעד של ' }}<b>{{ money(s['goal']) }}</b></div>}</div>@if (progress) {<div class="progress"><div class="progress-fill" [attr.style]="'width:' + fill + '%'"></div></div>}
      <div class="stats-bottom">@if (progress) {<b>{{ percent }}% מהיעד</b>}<span>{{ donorDetails }}@if (ambassadors !== undefined) {@if (donorDetails) { &middot; }<span class="ham-ambassador-stat"><app-icon name="flag" [stroke]="1.8" />{{ ambassadors }} שגרירים</span>}@if (dayDetails) {@if (donorDetails || ambassadors !== undefined) { &middot; }{{ dayDetails }}}</span></div></div>} }}`
})
export class StatsPartComponent extends PagePart {
  readonly archive = inject(ARCHIVE_READ_ONLY, {optional:true});
  get accent() { return this.parts.campaign['theme']?.primary || 'currentColor'; }
  get design() { return resolveStatsDesign(this.s, this.parts.device() === 'desktop' ? 'desktop' : 'mobile',
    this.parts.campaign['management']?.heroStatsCard); }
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
      design: { ...this.design, icons: this.s['sharedHistoricalPresentation'] === true || this.design.icons, animated: metrics.animate },
      stats: { raised: Number(raised.value), goal: target ? Number(target.value) : null,
        donors: supporters ? Number(supporters.value) : null, showDays: false,
        showProgress: !!target && metrics.progressExact !== null },
    };
  }

  @Input() cls = '';

  s!: CardData;
  @Input() cexSecondary = false;
  @Input() cexOpeningV3 = false;
  @Input() cexAnimatedRaised: number | null = null;

  get cexOpeningMetrics() {
    return this.cexAnimatedRaised === null ? this.cexMetrics
      : campaignHeroMetrics({ ...this.s, raised: this.cexAnimatedRaised });
  }

  get cexOpeningFill(): number {
    return this.boundedPercent(Number(this.cexAnimatedRaised ?? this.s['raised']) / Number(this.s['goal']) * 100);
  }

  boundedPercent(percent: number): number {
    return Math.min(100, Math.max(0, percent));
  }

  @Input() cexCampaignTotal = false;
  get cexMetrics() { return campaignHeroMetrics(this.s); }
  readonly actions = inject(STUDIO_PUBLIC_ACTIONS, { optional: true });
  get meter(): boolean { return this.s[this.device + 'Appearance'] === 'meter'; }
  get animate(): boolean { return this.s[this.device + 'Animate'] !== false; }
  get meterDetails(): string {
    const days = this.s['meterDays'] === undefined ? this.s['days'] : this.s['meterDays'];
    return [
      this.s['showDonors'] !== false ? (this.s['donors'] ?? 0) + ' תורמים' : '',
      this.s['showDays'] !== false && days != null ? days + ' ימים נותרו' : '',
    ].filter(Boolean).join(' · ');
  }
  get donateLabel(): string { return this.parts.campaign['content'].donate?.text || 'תרמו עכשיו'; }
  private get device(): string { return this.parts.device() === 'desktop' ? 'desktop' : 'mobile'; }
  /** In the panorama's Hero stats card (v4.47; old `hamApplyHeroStatsCard` rewrote this section): the card's content. */
  card: StatsCard | null = null;
  readonly money = money;
  /** Percent of the goal raised (core `pct`). */
  percent = 0;
  fill = 0;
  progress = false;
  /** "12 תורמים · 30 ימים נותרו" (the values printed as stored). */
  donorDetails = '';
  dayDetails = '';
  ambassadors?: number;
  private readonly ambassadorCount = inject(STUDIO_AMBASSADOR_COUNT, { optional: true });

  constructor() { super(); this.render(); }

  protected render(): void {
    const s: CardData = this.s = this.parts.campaign['content'].stats;
    this.archiveMetrics = this.archive ? s['archiveMetrics'] ?? null : null;
    if (this.archiveMetrics) return;
    this.card = this.parts.layout.statsCard;
    const campaign = this.parts.campaign;
    const module = campaign['management']?.modules?.ambassadors;
    this.ambassadors = visibleStudioAmbassadorCount(this.ambassadorCount?.(), this.parts.deviceAllowed('ambassadors'), module);
    this.percent = s['goal'] ? Math.round(100 * s['raised'] / s['goal']) : 0;
    this.fill = Math.min(100, Math.max(0, this.percent));
    this.progress = s['showGoal'] !== false && s['showRaised'] !== false && s['showProgress'] !== false;
    this.donorDetails = (s['showDonors'] ? `${asText(s['donors'] ?? 0)} תורמים` : '');
    const missingMobileDays = this.actions && this.device === 'mobile' && s['days'] == null;
    this.dayDetails = (s['showDays'] && !missingMobileDays ? `${asText(s['days'])} ימים נותרו` : '');
  }
}

function summaryText(raw:unknown):string {
  const text=String(raw??'');
  const markup=storyMarkup(text);
  if (!markup && !text.includes('&')) return text.replace(/\s+/g,' ').trim();
  const template=document.createElement('template');
  template.innerHTML=sanitizeStudioRichHtml(markup??text);
  return (template.content.textContent??'').replace(/\s+/g,' ').trim();
}

export function hasSeparateStory(story:StoryContent|undefined,description:string):boolean {
  if (!story) return false;
  const nodes=sectionNodes(activeStoryBlocks(story));
  const body=nodes.filter(n=>n.type==='text').map(n=>summaryText(n.value)).filter(Boolean).join(' ');
  return (!!body && body!==summaryText(description)) || nodes.some(n=>
    ((n.type==='image'||n.type==='video') && !!String(n.value??'').trim()) ||
    (n.type==='gallery' && Array.isArray(n['images']) && n['images'].some(Boolean)));
}

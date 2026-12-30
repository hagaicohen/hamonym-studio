import { HmIconComponent } from '../../../../../../shared/ui/design-system/icon.component';
import { logoStyle } from '../../core/hero-options';
import { mediaRadius, openingHeight } from '../../core/hero-options';
import { canvasRecordId } from '../../preview/canvas-section-targets';
import { CanvasTextComponent } from '../../preview/canvas-text.component';
import { CANVAS_TEXT_TARGETS, STUDIO_DIRECT_EDIT } from '../../preview/canvas-edit-targets';
import { STUDIO_CANVAS_SELECTION } from '../../preview/canvas-edit-targets';
import { PublicAmbassadorPanelComponent } from '../../../../shared/components/public-ambassador-panel.component';
import { HeroCountdownComponent } from './hero-countdown.component';
import { HeroOpeningAnimation, publicHeroSessionKey } from './hero-opening-animation';
import { fundraisingProgress } from '../../../../shared/components/fundraising-animation';
import { STUDIO_PUBLIC_ACTIONS } from '../../../studio-public-actions';
import { ARCHIVE_READ_ONLY, ARCHIVE_PARTS } from '../../../archive-capabilities';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, InjectionToken, TemplateRef, Input, OnDestroy, QueryList, ViewChild, ViewChildren, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { campaignHeroDesign, heroOpeningOrder, campaignHeroMetrics, collapsingHeroFrame, featuredHeroAmounts, heroActionMode, studioHeadingFontFamily, panoramaHeadingAlignment, panoramaHeadingColor, supportsCampaignHeroPreview } from '../../preview/campaign-hero-preview';
import { CardData, money } from '../cards/card-format';
import { CartStoreService } from '../../cart/cart-store.service';
import { lineQty, lineTotal } from '../../cart/cart.types';
import { CampaignShareComponent } from '../cards/campaign-share.component';
import { DonationBoxComponent } from '../cards/donation-box.component';
import { RaceCardComponent } from '../cards/race-card.component';
import { RewardTileComponent } from '../cards/reward-tile.component';
import { SponsorsComponent, sponsorsShown } from '../cards/sponsors.component';
import { CollectionBlocksService, ContentKind } from '../collections/collection-blocks.service';
import { ContentCollectionComponent, contentMatches } from '../collections/content-collection.component';
import { DonorsCollectionComponent } from '../collections/donors-collection.component';
import { headingStyle, raw } from '../collections/collection-style';
import { CampaignInfoPartComponent } from './campaign-info-part.component';
import { CampaignNavPartComponent } from './campaign-nav-part.component';
import { DonatePartComponent, StickyCtaComponent } from './donate-parts.component';
import { FooterPartComponent } from './footer-part.component';
import { HeaderPartComponent } from './header-part.component';
import { HeroPartComponent } from './hero-part.component';
import { MobileTab, PageLayout, PageNode, pageLayout } from './page-layout';
import { PreviewHost, previewHost } from './preview-host';
import { PublicPartsService } from './public-parts.service';
import { StoryPartComponent } from './story-part.component';
import { StatsPartComponent, TitlePartComponent } from './title-stats-parts.component';
import { RaceParticipantsComponent } from '../../races/race-participants.component';
import { CampaignMobileActionsComponent } from '../../public-header/campaign-mobile-actions.component';
import { SimpleDonationComponent } from './simple-donation.component';

@Component({
  selector: 'ham-guided-reward-summary',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', 'aria-atomic': 'true' },
  styles: [`
    :host{display:flex;direction:rtl;justify-content:space-between;align-items:center;gap:9px;
      border-top:1px solid #dce3e7;padding-top:10px;margin-bottom:12px;color:#52616b;font-size:12px}
    strong{color:#142c40;font-size:14px;font-weight:600;font-variant-numeric:tabular-nums}
  `],
  template: `
    @let count = summary().count;
    <span>{{ count === 0 ? 'אין תשורות בסל' : count === 1 ? 'תשורה אחת בסל' : count + ' תשורות בסל' }}</span>
    <strong dir="ltr">{{ summary().value }}</strong>
  `,
})
class GuidedRewardSummaryComponent implements OnDestroy {
  private readonly cart = inject(CartStoreService);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly summary = computed(() => {
    let count = 0, amount = 0;
    for (const entry of this.cart.entries()) {
      if (entry.kind !== 'reward') continue;
      count += lineQty(entry);
      amount += lineTotal(entry);
    }
    return { count, value: money(amount) };
  });

  // The manually mounted page refreshes its live tiles through the cart.
  ngOnInit(): void { this.cart.addTile(this); }
  ngOnDestroy(): void { this.cart.removeTile(this); }
  refresh(): void { this.cdr.detectChanges(); }
}

/**
 * The section of a block that is its own component inside (old core `part()`): `<section
 * class="editable …" data-part="…">` around the share block, the donation box, the collection
 * blocks, the race block and the sponsors.
 */
@Component({
  selector: 'section[ham-block-part]',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.class]': 'parts.partClass(part, cls)', '[attr.data-part]': 'part', '[attr.tabindex]': 'canvasTabIndex' },
  template: `<ng-content />`
})
export class BlockPartComponent {
  readonly parts = inject(PublicPartsService);
  private readonly canvasEdit = inject(STUDIO_DIRECT_EDIT, { optional: true });
  private readonly selection = this.canvasEdit ? inject(STUDIO_CANVAS_SELECTION) : null;
  get canvasTabIndex(): number | null { return this.selection?.canvasEnabled ? 0 : null; }
  @Input({ required: true }) part!: string;
  @Input() cls = '';
}

/**
 * The public page (v4.46; old core `renderPreview` markup, and since v4.47 its layout): the header, the
 * Hero and the campaign info, `.campaign-body` with the blocks in the device's order, the sponsors,
 * the footer and the sticky donate button. A block hidden on this device is left out (old
 * `deviceAllowed`).
 *
 * The structure comes from `pageLayout` (page-layout.ts): on a desktop the panorama and slider columns,
 * the panorama's sidebar (stats, donation box, rewards and race registration), its tabs and panels,
 * the share strip and the Hero stats card, and the "donation" template's focus group. They were DOM
 * moves after the page was written (old `hamApplyCampaignLayout`, `hamApplyHeroStatsCard`, the race
 * card move); the page is now rendered in place, each section with the `order` the core gave it.
 * The template renders that tree (`nodes`); a part's own changes (share strip, tabs, story article,
 * stats card, Hero logo, manager fact, header links) are flags of the layout that the part reads.
 *
 * v4.53: the page is created once (in the Studio with `#preview` as its host) and rendered again in place on
 * every `renderPreview` (`CampaignCardsService.renderPage`): `render()` computes the layout again, and each part
 * computes itself again when the page is checked (PagePart). The core then runs what it ran on the page before
 * (subtitle fit, the container's layout classes, the race card, the cart sync, the amounts, the CTAs). The
 * blocks are this template's own child components (no slot).
 *
 * v4.49: what the render hook added after the page was written is in the tree too: a race's participants
 * (old RaceFlowService) and the mobile action bar, last on the page (old CampaignHeaderService; the header's
 * own controls are the header part's).
 *
 * As the markup did, every collection block syncs its toolbar with the inspector's layout when the
 * page is built, shown or not (`CollectionBlocksService.prepareContent` / `prepareDonors`).
 */
export const GADI_SLOTS = new InjectionToken<{
  active: () => boolean;
  opening: TemplateRef<unknown>;
  manager: TemplateRef<unknown>;
  frequency: TemplateRef<unknown>;
  faq: TemplateRef<unknown>;

}>('Gadi MVP public sections');

export const STUDIO_DONATION_FOCUS = new InjectionToken<() => boolean>('Studio donation focus');

@Component({
  selector: 'div[ham-public-page]',
  styles: [`
    #preview.preview .reward-tile.ham-reward-is-selected {box-shadow:inset 0 0 0 2px var(--reward-accent,#216c60)}
    #preview.preview .reward-chosen {color:var(--reward-accent,#216c60);font-weight:700}
    @media (hover:hover) {
      #preview.preview :is(.reward-tile,.ham-donor-card-v3,.ambassador-card):hover {
        background-color:color-mix(in srgb,var(--primary,#216c60) 5%,white);
        box-shadow:inset 0 0 0 1px #216c6040,0 3px 8px #163e3020;
      }
    }
    #preview.preview :is(.reward-tile,.ham-donor-card-v3,.ambassador-card):focus-within {outline:2px solid var(--primary,#216c60)}
    /* The strip is a sibling so the sticky opening keeps its existing scroll geometry. */
    #preview.preview > .ham-logo-strip {
      display:flex; direction:rtl; align-items:center; grid-column:1/-1;
      box-sizing:border-box; min-inline-size:0; max-inline-size:100%;
      flex:none; block-size:fit-content; padding-block:12px;
    }
    #preview.preview.mobile > .ham-logo-strip {padding-block:10px}
    #preview.preview > .ham-logo-strip img {display:block;flex:0 1 auto;min-inline-size:0;margin:0}
    /* Match the existing panorama frame and remove only its extra top margin. */
    #preview.preview.desktop.layout-panorama > .ham-logo-strip:has(+ [data-part="hero"]) {
      width:calc(100% - clamp(20px,4cqw,48px)); margin-inline:auto;
    }
    #preview.preview.desktop.layout-panorama > .ham-logo-strip + [data-part="hero"] {
      margin-top:0!important;
    }
    #preview.preview > .ham-logo-strip + .ham-split-opening {margin-block-start:0}
    #preview.preview > .ham-logo-strip:has(+ .cex-anchor) {
      margin-inline:var(--logo-frame-margin, 14px);
    }
    #preview.preview > .ham-logo-strip:has(+ .cex-opening) {
      width:100%; max-width:1190px; margin-inline:auto; padding-inline:clamp(16px,3.2%,40px);
    }
    #preview.preview.mobile > .ham-logo-strip:has(+ .cex-opening) {padding-inline:14px}
    #preview.preview > .ham-logo-strip + .cex-opening {padding-block-start:0}
    #preview .ham-logo-strip img,
    #preview.preview .hero .hero-logo .hero-logo-frame.custom-logo,
    #preview.preview.desktop.layout-panorama .hero .hero-logo .hero-logo-frame.custom-logo {
      width:var(--logo-size)!important;max-width:100%!important;height:auto!important;max-height:var(--logo-size)!important;
      border:var(--logo-border-width) var(--logo-border-style) var(--logo-border-color)!important;
      border-radius:var(--logo-radius)!important;box-sizing:border-box;object-fit:contain;
    }
    #preview.preview .hero .hero-logo .hero-logo-frame.custom-logo img {height:auto!important;object-fit:contain!important;max-height:var(--logo-size)!important}
    #preview.preview [data-part="title"] .ham-split-identity.ham-archive-summary-logo {
      display:grid;grid-template-columns:minmax(0,1fr);gap:0;
    }
    #preview.preview [data-part="title"] .ham-split-identity.ham-archive-summary-logo > div {
      inline-size:100%;min-inline-size:0;
    }
    #preview.preview [data-part="title"] .ham-archive-summary-logo > .ham-split-logo {
      display:block;justify-self:center;inline-size:auto!important;block-size:auto!important;
      max-inline-size:min(140px,100%)!important;max-block-size:44px!important;
      margin:0 auto 10px;padding:0;background:transparent;border:0;border-radius:0;object-fit:contain;
    }
    #preview.preview.mobile [data-part="title"] .ham-archive-summary-logo > .ham-split-logo {
      max-inline-size:min(120px,100%)!important;max-block-size:38px!important;
    }
    @media (max-width:767px) {
      #preview.preview [data-part="title"] .ham-archive-summary-logo > .ham-split-logo {
        max-inline-size:min(120px,100%)!important;max-block-size:38px!important;
      }
    }
    #preview.preview .ham-hero-catalog-frame {border:1px solid #d2e0db;border-radius:14px;overflow:hidden;background:#fff}
    #preview.preview .ham-hero-catalog-frame > [data-part="hero"][data-hero-media="image"] {
      box-sizing:border-box;background:#fff;
      --hero-frame-gap:6px;
      padding:var(--hero-frame-gap)!important;
    }
    #preview.preview .ham-hero-catalog-frame > [data-part="campaignInfo"] {margin:0!important;border:0!important;border-radius:0!important;border-top:1px solid #e4ebe7!important}
    #preview.preview .ham-hero-catalog-frame .catalog-info-strip {border:0!important;border-radius:0!important;margin:0!important}

    /* The legacy desktop panorama clips the image at both levels. Only an
       explicit campaign radius takes precedence over that frame. */
    #preview.preview.desktop.layout-panorama > [data-part="hero"][data-media-radius],
    #preview.preview.desktop.layout-panorama > [data-part="hero"][data-media-radius] > .hero,
    #preview.preview [data-part="hero"][data-media-radius],
    #preview.preview [data-part="hero"][data-media-radius] > .hero,
    #preview.preview .cex-panel-media:has([data-media-radius]) {
      border-radius:var(--hm-media-radius)!important; overflow:hidden;
    }
    #preview.preview [data-opening-height] { --hm-display-height:var(--hm-opening-height) }
    #preview.preview.mobile [data-opening-height] { --hm-display-height:clamp(180px,calc(var(--hm-opening-height) * .56),340px) }
    @media (max-width:767px) {
      #preview.preview [data-opening-height] { --hm-display-height:clamp(180px,calc(var(--hm-opening-height) * .56),340px) }
    }
    #preview.preview [data-part="hero"][data-opening-height]:not(.cex-panel-media > *, .ham-split-panels > *) > .hero {
      height:var(--hm-display-height)!important; max-height:none!important; min-height:0!important; aspect-ratio:auto;
    }
    #preview.preview .ham-split-panels > [data-part="hero"][data-opening-height]::before {
      height:var(--hm-display-height); aspect-ratio:auto;
    }
    /* The visible media fills its panel; both panels are sized by one grid row. */
    #preview.preview .ham-split-opening {
      display:grid; box-sizing:border-box; min-inline-size:0; padding:6px; gap:6px;
    }
    #preview.preview .ham-split-panels {
      display:grid; grid-template-columns:var(--ham-split-tracks,minmax(0,2fr) minmax(0,1fr));
      align-items:stretch; gap:6px; min-inline-size:0;
    }
    #preview.preview .ham-split-panels > :is([data-part="hero"],.ham-split-intro) {
      box-sizing:border-box; min-inline-size:0; margin:0;
    }
    #preview.preview .ham-split-panels > [data-part="hero"] {
      position:relative; overflow:hidden; padding:0; border-radius:12px;
    }
    #preview.preview .ham-split-panels > [data-part="hero"]::before {
      content:''; display:block; aspect-ratio:var(--ham-hero-media-ratio,16/9); pointer-events:none;
    }
    #preview.preview .ham-split-panels > [data-part="hero"] > .hero {
      position:absolute; inset:0; box-sizing:border-box; inline-size:auto; block-size:auto!important;
      min-inline-size:0; min-block-size:0!important; margin:0; aspect-ratio:auto;
    }
    #preview.preview .ham-split-panels > .ham-split-intro {align-content:start}
    #preview.preview .ham-split-opening > [data-part="campaignInfo"] {position:static;min-inline-size:0;margin:0!important}
    #preview.preview .ham-archive-split-opening .hero-video-poster {
      inline-size:100%;block-size:100%;object-fit:var(--ham-hero-poster-fit,cover)!important;
    }
    #preview.preview .ham-archive-split-opening [data-hero-media="video"] > .hero::before {display:none}
    #preview.preview .ham-archive-split-opening .hero-embed {
      inset:0;width:100%;height:100%;transform:none;
    }
    #preview.preview .ham-archive-split-opening .ham-split-intro > [data-part="stats"]:has(> app-fundraising-box) {
      padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;
    }
    @media (max-width:767px) {
      #preview.preview .ham-split-panels {grid-template-columns:minmax(0,1fr)}
    }
    #preview.preview.mobile .ham-split-panels {grid-template-columns:minmax(0,1fr)}

    #preview.preview .ham-rewards-discovery-link.ham-archive-rewards-compact,
    #preview.preview.desktop.layout-panorama .ham-desktop-donation-column .ham-rewards-discovery-link.ham-archive-rewards-compact {
      width:fit-content;min-height:0;margin:4px 0 10px;padding:4px 6px;
      align-self:flex-start;border:0;background:transparent;border-radius:4px;
      gap:5px;font-size:13px;line-height:1.5;
    }

    #preview .ham-split-opening [data-historical-layout="r2"] .ham-split-cover{object-fit:contain}
    #preview .ham-split-opening [data-historical-layout="r3"] .ham-split-cover{object-fit:cover;object-position:center;display:block;width:100%;height:100%}
    #preview .ham-split-opening {margin-block:14px 10px}
    #preview .ham-split-opening,
    #preview > .ham-logo-strip:has(+ .ham-split-opening) {margin-inline:20px}
    #preview.desktop .ham-split-body .ham-desktop-content-columns{grid-template-columns:var(--ham-split-tracks)}
    #preview .ham-split-opening .hero{height:auto!important;min-height:0!important;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background-size:contain;background-repeat:no-repeat}
    #preview.preview .ham-split-panels > [data-split-image] > .hero {
      background-size: cover;
    }
    #preview .ham-split-opening .hero-video{object-fit:contain}
    #preview .ham-split-intro{min-width:0;padding:16px;border:1px solid #d8e4df;border-radius:12px;background:white;display:grid;gap:9px}
    #preview .ham-split-intro .title-block{padding:0}
    #preview .ham-split-identity{display:flex;align-items:flex-start;gap:10px}
    #preview .ham-split-identity p{margin:0;color:#60736e}
    #preview .ham-split-intro [data-part]{min-width:0}
    #preview .ham-split-heading{margin:0;font-size:19px}
    #preview .ham-split-logo{width:70px;max-height:47px;object-fit:contain;flex:none}
    #preview .ham-split-summary{white-space:pre-line;overflow-wrap:anywhere}
    #preview .ham-split-summary.ham-text-clamped{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:var(--ham-summary-lines);overflow:hidden}
    #preview .ham-summary-expand {
      display:inline-flex;align-items:center;gap:4px;inline-size:fit-content;
      border:0;padding:2px 0;background:transparent;cursor:pointer;
      color:var(--ham-campaign-accent,var(--primary,#246f65));font:inherit;font-size:13px;text-decoration:underline;
    }
    #preview .ham-summary-expand[hidden]{display:none}
    #preview .ham-summary-expand::after{content:'⌄'}
    #preview .ham-split-summary .canvas-text-entry:not([contenteditable]) {display:inline}
    #preview .ham-split-summary:has([contenteditable]) {display:block;overflow:visible}
    #preview .ham-summary-copy {white-space:pre-line;line-height:1.65;text-align:start;overflow-wrap:anywhere}
    #preview .ham-summary-copy a {text-decoration:underline}
    #preview .ham-full-story {margin-top:16px;padding:9px 14px;font:inherit;cursor:pointer;border:0;
      border-radius:8px;background:var(--ham-campaign-accent,var(--primary,#246f65));color:white}
    #preview .ham-split-cta{width:100%;background:var(--primary);color:white;border:0;border-radius:8px;padding:9px}
    #preview.mobile .ham-split-opening {margin-block:12px}
    #preview.mobile .ham-split-opening,
    #preview.mobile > .ham-logo-strip:has(+ .ham-split-opening) {margin-inline:12px}
    #preview .ham-donation-focus {
      min-width: 0; width: 100%; margin-block-end: 16px;
    }
    #preview .ham-donation-focus > [data-part="donationBox"] {
      box-sizing: border-box; width: 100%; max-width: none; scroll-margin-top: 80px;
    }
    #preview.preview.desktop.layout-panorama .ham-donation-focus-single-column {
      grid-template-columns: minmax(0, 1fr) !important;
    }
    #preview .ham-donation-focus-single-column > .ham-desktop-story-column { grid-column: 1 !important; }
    #preview .ham-donation-focus-empty-side { display: none !important; }
    #preview:has(.ham-split-opening) [data-part="donationBox"]{scroll-margin-top:90px}
  `],
  standalone: true,
  styleUrl: './campaign-hero-preview.css',
  host: { '[attr.class]': 'hostClass', '[attr.data-studio-canvas]': 'staticCanvas ? true : null', '[attr.data-hero-subtitle-wrap]': 'hostWrap', '[style]': 'hostStyle', '[style.--cex-header-offset.px]': 'cexHeaderOffset() || null', '[style.--hm-media-radius]': 'heroRadius', '[style.--cex-current-height.px]': 'cexFrame()?.height ?? null' },
  imports: [HmIconComponent, CanvasTextComponent, HeroCountdownComponent, PublicAmbassadorPanelComponent, DecimalPipe, NgTemplateOutlet, BlockPartComponent, HeaderPartComponent, HeroPartComponent, CampaignInfoPartComponent, TitlePartComponent, StatsPartComponent, DonatePartComponent,
    CampaignNavPartComponent, StoryPartComponent, FooterPartComponent, StickyCtaComponent, CampaignShareComponent, DonationBoxComponent, RaceCardComponent,
    SponsorsComponent, ContentCollectionComponent, DonorsCollectionComponent, RewardTileComponent, GuidedRewardSummaryComponent, RaceParticipantsComponent, CampaignMobileActionsComponent, SimpleDonationComponent],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-template #nodes let-list>@for (n of list; track n.t + ':' + n.id) {@switch (n.t) {
  @case ('cexPanel') {
    <div class="cex-anchor" [class.cex-v3]="cexOpeningV3" [class.cex-media-first]="mediaFirst" [class.cex-ambassador-anchor]="!!dynamicAmbassador" [style]="cexFrameStyle()" [attr.data-cex-mode]="cexMode()">
      <section class="cex-panel" [style.--cex-panel-dock.px]="cexPanelDock()" [class.cex-panel-settled]="cexCompactVisible()" [class.cex-compact-intermediate]="cexFrame()?.compactIntermediate">
        <ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" />
      </section>
    </div>
  }
  @case ('cexRow') {
    <div class="cex-fluid-row">
      <ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" />
      <div class="cex-fluid-data">
        @for (tight of cexSplitDensities; track tight) {
          @let visible = cexMode() === 'split' && (cexFrame()?.splitTight ?? false) === tight;
          <div class="cex-split" [attr.inert]="visible ? null : ''" [attr.aria-hidden]="!visible"
               [class.cex-split-active]="visible" [class.cex-split-tight]="tight">
            <ng-container *ngTemplateOutlet="cexIdentity; context: { split: true }" />
            @if (dynamicAmbassador) {
              <ng-container *ngTemplateOutlet="cexAmbassadorSummary" />
            } @else {
              @if (cexMetrics) { <section ham-stats-part [cexSecondary]="true" cls="cex-split-stats"></section> }
              @if (cexDonationAvailable) {
                <button type="button" class="cex-donate" (click)="focusSplitDonation()">{{ cexDonateLabel }}</button>
              }
            }
          </div>
        }
        <ng-container *ngTemplateOutlet="cexCompactContents" />
      </div>
    </div>
  }
  @case ('part') {<ng-container *ngTemplateOutlet="part; context: { $implicit: n }" />}
  @case ('panel') {<div class="ham-panorama-tab-panel" [attr.data-ham-panorama-panel]="n.id" data-ham-view-mode="grid" [hidden]="panelHidden(n)">@if (n.view) {<div class="ham-view-switcher" [attr.data-ham-view-controls]="n.id"><strong>{{ tabName(n.id) }}</strong><div class="ham-view-buttons" role="group" aria-label="בחירת תצוגה"><button type="button" class="ham-view-active" data-ham-view="grid" aria-label="גריד" title="גריד" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg></button><button type="button" data-ham-view="list" aria-label="רשימה" title="רשימה" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 6h12M9 12h12M9 18h12"/><path d="M3 6h2M3 12h2M3 18h2"/></svg></button><button type="button" data-ham-view="carousel" aria-label="קרוסלה" title="קרוסלה" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="4" width="12" height="16" rx="2"/><path d="M2 7v10M22 7v10"/></svg></button></div></div>}@if (n.empty) {<p class="ham-panorama-empty">{{ n.empty }}</p>}<ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  @case ('mount') {<div [attr.class]="n.cls" [attr.style]="mountStyle(n)" [attr.data-shape]="n.data.shape" [attr.data-preset]="n.data.preset" [attr.data-text-tiles]="n.data.textTiles" [attr.data-text-icons]="n.data.textIcons" [attr.data-bold]="n.data.bold" [attr.data-glass]="n.data.glass" [attr.data-meter]="n.data.meter"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  @case ('mtabs') {<nav class="ham-mobile-tabs" role="tablist" [attr.style]="'--ham-tab-count: ' + layout.mobileTabs!.length + ';'">@for (t of layout.mobileTabs; track t.id) {<button type="button" [attr.data-ham-mobile-tab]="t.id" role="tab" [attr.aria-selected]="mobileCurrent(t) ? 'true' : 'false'">{{ t.name }}</button>}</nav>}
  @case ('mpanel') {<div class="ham-mobile-tab-panel" [attr.data-ham-mobile-panel]="n.id" [hidden]="mobileHidden(n)"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  @case ('participants') {<ham-race-participants />}
  @case ('ppanel') {<div class="ham-panorama-tab-panel" [attr.data-ham-panorama-panel]="n.id" [hidden]="panelHidden(n)"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  @case ('psection') {<section id="ham-race-public-participants"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></section>}
  @case ('actionbar') {@if (!archiveParts && !actions) {<div ham-campaign-mobile-actions [preview]="true" [accent]="campaign['theme']?.primary || c['donate']?.bg" aria-label="פעולות הקמפיין"></div>}}
  @case ('simple') {@if (!simpleMoved) {<section ham-simple-donation [moved]="simpleEnd ? moveSimple : undefined"></section>}}
  @case ('simpleEnd') {@if (simpleMoved) {<section ham-simple-donation></section>}}
  @case ('shortcut') {<button type="button" class="ham-rewards-discovery-link" [class.ham-archive-rewards-compact]="n.data['compactArchive'] === 'true'" [attr.style]="(n.style ?? '') + 'display:flex!important;'" data-ham-jump-rewards="1" aria-label="לצפייה בתשורות"><span aria-hidden="true">🎁</span><span>לצפייה בתשורות</span><span aria-hidden="true">←</span></button>}
  @default {@switch (n.tag) {
    @case ('aside') {<aside [attr.class]="n.cls"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></aside>}
    @case ('section') {<section [attr.class]="n.cls" [attr.style]="n.style" [attr.aria-label]="n.label"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></section>}
    @default {<div [attr.class]="n.cls" [attr.style]="n.style"
      [attr.inert]="(n.id === 'cex-summary' && cexMode() !== 'immersive') || (n.id === 'cex-panel-media' && cexMode() === 'compact') ? '' : null"
      [attr.aria-hidden]="n.id === 'cex-summary' && cexMode() !== 'immersive' ? 'true' : null"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" />
      @if (n.id === 'cex-summary' && dynamicAmbassador) {
        <ng-container *ngTemplateOutlet="cexAmbassadorSummary" />
      } @else if (n.id === 'cex-summary' && cexOpeningV3) {
        @if (cexCountdownDeadline; as endAt) { <ham-hero-countdown [endAt]="endAt" [staticDisplay]="staticCanvas" /> }
      }
    </div>}
  }}
}}</ng-template><ng-template #cexIdentity let-split="split">
  @if (cexHeadingVisible) {
    <div class="cex-headline">
      @if (!split && c['hero']?.tag) { <span class="cex-tag">@if (canvasSelection?.canEditCanvasText(canvasTargets.heroTag)) {<ham-canvas-text tag="span" [target]="canvasTargets.heroTag" [value]="c['hero'].tag" />} @else {{{ c['hero'].tag }}}</span> }
      @if (cexTitle) {
        @if (split) { <h2 [style.font-family]="cexExplicitTitleFamily">{{ cexTitle }}</h2> }
        @else if (canvasSelection?.canEditCanvasText(canvasTargets.heroTitle)) {
          <ham-canvas-text tag="h1" [target]="canvasTargets.heroTitle" [headingStyle]="canvasHeroHeadingStyle" [value]="cexTitle" />
        }
        @else { <h1 [style.color]="cexTitleColor"
          [style.font-weight]="cexOpeningV3 ? cexTitleWeight : null"
          [style.text-align]="cexHeadingAlignment('title')"
          [style.--cex-title-family]="cexOpeningV3 ? cexTitleFamily : cexExplicitTitleFamily"
          [style.font-family]="cexExplicitTitleFamily"
          [style.--cex-title-stroke]="cexOpeningV3 && cexTitleWeight != null && cexTitleWeight < 700 ? '0px' : null"
          [style.--cex-title-size]="cexOpeningV3 ? cexTitleSize : null">{{ cexTitle }}</h1> }
      }
      @if (!split && canvasSelection?.canEditCanvasText(canvasTargets.heroSubtitle)) {
        <ham-canvas-text tag="p" [target]="canvasTargets.heroSubtitle" [headingStyle]="canvasHeroSubtitleStyle" [value]="c['hero'].subtitle" />
      } @else if (c['hero']?.subtitle) { <p [attr.style]="split ? cexSubtitleFontStyle : canvasHeroSubtitleStyle">{{ c['hero'].subtitle }}</p> }
    </div>
  }
</ng-template>
<ng-template #cexAmbassadorSummary>
  <ng-container *ngTemplateOutlet="ambassadorPanel" />
  @if (cexMetrics; as metrics) {
    @if (metrics.raised || metrics.goal || metrics.progress != null) {
      <div class="cex-ambassador-campaign-total" aria-label="נתוני הקמפיין הכלליים">
        @if (metrics.raised; as raised) {
          <div>סך גיוס הקמפיין <bdi dir="ltr">{{ raised.symbol }}{{ raised.number }}</bdi></div>
        }
        @if (metrics.goal; as goal) {
          <div>יעד הקמפיין <bdi dir="ltr">{{ goal.symbol }}{{ goal.number }}</bdi></div>
        }
        @if (metrics.progress != null) {
          <div class="cex-ambassador-campaign-progress">
            {{ metrics.progress }}% מיעד הקמפיין
            <progress [value]="metrics.progress" max="100" aria-label="התקדמות גיוס הקמפיין"></progress>
          </div>
        }
      </div>
    }
  }
</ng-template>
<ng-template #cexCompactContents>
    @let metrics = cexMetrics;
    @let panel = dynamicAmbassador;
    <div class="cex-compact" [attr.inert]="cexCompactVisible() ? null : ''"
         [attr.aria-hidden]="!cexCompactVisible()" [class.cex-compact-visible]="cexCompactVisible()">
      <div class="cex-compact-inner" [class.cex-ambassador-compact]="!!panel">
        @if (panel) {
          <div class="cex-ambassador-identity">
            @if (panel.ambassador.photoUrl || panel.ambassador.accountPhotoUrl; as photo) { <img [src]="photo" alt="" /> }
            @else { <span class="cex-ambassador-avatar" aria-hidden="true">{{ ambassadorInitials(panel.ambassador.fullName) }}</span> }
            <div class="cex-ambassador-name">
              <strong>{{ panel.ambassador.fullName }} · שגריר הקמפיין</strong>
              <small>{{ panel.campaignTitle }}</small>
            </div>
          </div>
          @if (compactPersonalFunding; as personal) {
            <div class="cex-ambassador-raised">
              <bdi dir="ltr" class="cex-money" [style.--cex-money-length]="personal.raised.length"><span class="cex-currency">{{ personal.raised.symbol }}</span><span>{{ personal.raised.number }}</span></bdi>
              <small>גיוס אישי @if (personal.progress) { · {{ personal.progress.percent | number:'1.0-0' }}% }</small>
              @if (personal.progress) {
                <progress [value]="personal.progress.fill" max="100" aria-label="התקדמות בגיוס האישי"></progress>
              }
            </div>
          }
        } @else {
          @if (cexTitle) { <strong class="cex-compact-title" [style.font-family]="cexExplicitTitleFamily" [title]="cexTitle">{{ cexTitle }}</strong> }
          @if (metrics?.raised; as raised) { <bdi dir="ltr" class="cex-money cex-compact-amount" [style.--cex-money-length]="raised.length"><span class="cex-currency">{{ raised.symbol }}</span><span>{{ raised.number }}</span></bdi> }
          <div class="cex-compact-progress">
            @if (metrics?.progress != null) {
              <small>{{ metrics!.progress }}% מהיעד</small>
              <progress [value]="metrics!.progress!" max="100" aria-label="התקדמות הגיוס"></progress>
            }
          </div>
        }
        @if (cexDonationAvailable) {
          <button type="button" class="cex-donate" (click)="focusSplitDonation()">{{ panel ? 'תרמו דרכי' : 'לתרומה' }}</button>
        }
      </div>
    </div>
</ng-template><ng-template #part let-n>@switch (n.id) {
  @case ('aboveLogo') {
    @let h = c['hero'];
    @if (aboveLogoSrc; as src) {
      <div class="ham-logo-strip" [attr.style]="n.style"
           [style.--logo-frame-margin.px]="cexFrame()?.margin"
           [style.justify-content]="h.logoAnchor==='above-center'?'center':h.logoAnchor==='above-left'?'end':'start'">
        <img [src]="src" [attr.style]="logoStyle(h,device==='mobile')" alt="לוגו הקמפיין">
      </div>
    }
  }
  @case ('gadiOpening') {
    <ng-container [ngTemplateOutlet]="gadiSlots?.opening ?? null" [ngTemplateOutletContext]="{ $implicit: campaignTools }" />
  }
  @case ('gadiFrequency') {<ng-container [ngTemplateOutlet]="gadiSlots?.frequency ?? null" />}
  @case ('gadiFaq') {<ng-container [ngTemplateOutlet]="gadiSlots?.faq ?? null" />}
  @case ('header') {<section ham-header-part [gadi]="n.data.gadi === 'true'" [shareMenu]="n.data.shareMenu"></section>@if (ambassadorPanelAnchor === 'header') {<ng-container *ngTemplateOutlet="ambassadorPanel" />}}
  @case ('hero') {<section ham-hero-part [style.--hm-media-radius]="heroRadius" [attr.data-media-radius]="heroRadius" [style.--hm-opening-height]="presetHeight" [attr.data-opening-height]="presetHeight" [attr.data-split-image]="layout.splitHero && !archiveParts && !c['stats']?.archiveMetrics && c['hero']?.mediaType !== 'video' ? '' : null" [attr.data-historical-layout]="archiveParts && c['donate']?.['archiveHistorical'] === true ? ((c['donate']?.['archiveHistoricalR3'] === true || c['donate']?.['sharedHistoricalPresentation'] === true) ? 'r3' : 'r2') : null">@if (archiveParts && c['donate']?.['archiveHistorical'] === true) {<span class="ham-archive-ended" style="position:absolute;inset-block-start:10px;inset-inline-start:10px;z-index:2;padding:4px 10px;border-radius:16px;background:#fff;color:#234e46">הקמפיין הסתיים</span>}<ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></section>@if (ambassadorPanelAnchor === 'hero') {<ng-container *ngTemplateOutlet="ambassadorPanel" />}}
  @case ('cexIntro') { <ng-container *ngTemplateOutlet="cexIdentity; context: { split: false }" /> }
  @case ('cexAction') {
    @if (layout.dynamicHero && cexActionMode === 'cards' && cexDonationAvailable && cexDonationCards.length) {
      <div class="cex-give-section">
        <h2>בחרו סכום לתרומה</h2>
        <div class="cex-give-cards">
          @for (card of cexDonationCards; track card.index) {
            <button type="button" [attr.aria-pressed]="cexSelectedAmount === card.index" (click)="chooseCexAmount(card.index)">
              <bdi dir="ltr" class="cex-money" [style.--cex-money-length]="card.money.length"><span class="cex-currency">{{ card.money.symbol }}</span><span>{{ card.money.number }}</span></bdi>
              <small>לתרומה</small>
            </button>
          }
          @if (c['donate']?.boxAllowOther !== false) {
            <button class="cex-give-other" type="button" [attr.aria-pressed]="cexSelectedAmount === 'other'" (click)="chooseCexAmount('other')">סכום אחר</button>
          }
        </div>
      </div>
    } @else if (layout.dynamicHero) {
      @if (cexActionMode !== 'none' && cexDonationAvailable) {
        <div class="cex-actions"><button type="button" class="cex-donate" (click)="focusSplitDonation()">{{ cexDonateLabel }}</button></div>
      }
    } @else {
    @if (cexDonationAvailable || cexShareAvailable) {
      <div class="cex-actions">
        @if (cexDonationAvailable) {
          <button type="button" class="cex-donate" (click)="focusSplitDonation()">{{ cexDonateLabel }}</button>
        }
        @if (cexShareAvailable) {
          <button type="button" class="cex-share" (click)="focusCexShare()">שיתוף הקמפיין</button>
        }
      </div>
    }
    }
  }
  @case ('cexPoster') {
    @if (cexPoster; as poster) {
      <img class="cex-panel-poster" [src]="poster" alt="">
    }
  }
  @case ('cexReserve') { <div class="cex-reserve" [style.height.px]="cexFrame()?.expanded" aria-hidden="true"></div> }
  @case ('cexCompact') { <ng-container *ngTemplateOutlet="cexCompactContents" /> }
  @case ('campaignInfo') {<section ham-campaign-info-part></section>
    @if (device === 'mobile' && !gadiSlots?.active() && !cexShareAvailable) { <ng-container *ngTemplateOutlet="joinCampaign" /> }
  }
  @case ('title') {<section ham-title-part [cls]="n.cls" [attr.style]="n.style" [hidden]="!layout.splitHero && storyHidden(n)"></section>}
  @case ('stats') { @if (!dynamicAmbassador || !n.cls.includes('cex-opening-stats')) {<section ham-stats-part [cexOpeningV3]="cexOpeningV3 && n.cls.includes('cex-opening-stats')"
      [cexAnimatedRaised]="cexOpeningAnimation.amount()" [cexCampaignTotal]="!!dynamicAmbassador" [cls]="n.cls" [attr.style]="n.style"></section>} }
  @case ('donationBox') {<section ham-block-part [part]="'donationBox'" [cls]="n.cls" [attr.style]="n.style">@if (donationBox) {<div ham-donation-box [donate]="donationBox"></div>}</section>}
  @case ('splitCta') {@if (archiveParts) {<p role="status">הקמפיין הסתיים</p>} @else if (splitDonationAvailable) {<button class="ham-split-cta" type="button" (click)="focusSplitDonation()">תרמו עכשיו</button>}}
  @case ('donate') {<section ham-donate-part [cls]="n.cls" [attr.style]="n.style"></section>}
  @case ('share') {<section ham-block-part [part]="'share'" [cls]="n.cls" [attr.style]="n.style"><div ham-campaign-share [attr.id]="n.data.shareMenu || null" [attr.popover]="n.data.shareMenu ? 'auto' : null" [cfg]="c['share']" [strip]="!!n.data.shareMenu || !publicMobile && (layout.shareStrip || !!dynamicAmbassador)" [inlineIcons]="publicMobile || !!dynamicAmbassador" [class.cex-ambassador-share]="!!dynamicAmbassador"></div>@if (device === 'mobile' && !gadiSlots?.active() && cexShareAvailable) { <ng-container *ngTemplateOutlet="joinCampaign" /> }</section>@if (ambassadorPanelAnchor === 'share') {<ng-container *ngTemplateOutlet="ambassadorPanel" />}}
  @case ('nav') {<section ham-campaign-nav-part [cls]="n.cls" [attr.style]="n.style"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></section>}
  @case ('story') {
    @if (n.data.gadi === 'true' && !storyHidden(n)) {<ng-container [ngTemplateOutlet]="gadiSlots?.manager ?? null" />}
    <section ham-story-part [cls]="cls('story') + ' ' + n.cls" [attr.style]="n.style" [hidden]="storyHidden(n)"></section>}
  @case ('races') {<section ham-block-part [part]="'races'" [cls]="cls('races') + ' ' + n.cls" [attr.style]="n.style"><section ham-race-card></section></section>}
  @case ('donors') {<section ham-block-part [part]="'donors'" [cls]="cls('donors') + ' ' + n.cls" [attr.style]="n.style">@if (archiveParts && (c['donate']?.['archiveHistoricalR3'] === true || c['donate']?.['sharedHistoricalPresentation'] === true) && !donors.length) {<p class="ham-panorama-empty">רשימת תורמים מאושרת אינה זמינה.</p>} @else {<div ham-donors-collection [items]="donors"></div>}</section>}
  @case ('rewards') {<section ham-block-part [part]="'rewards'" [cls]="cls('rewards') + ' ' + n.cls" [attr.style]="n.style">@if (gadiSlots?.active() && !archiveParts) {
  <section class="guided-list">
    <h2><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 8h20v4H2zM4 12v9h16v-9M12 8v13M12 8C2 8 5-2 12 8C19-2 22 8 12 8Z"/></svg>תמיכה עם תשורה</h2>
    <div class="guided-reward-grid">
      @for(r of rewardItems;track r['businessId']){
        <article ham-reward-tile [item]="r" [cfg]="c['rewards']" [device]="device" [index]="$index" [live]="true"></article>
      }
    </div>
    @if (rewardItems.length) { <ham-guided-reward-summary /> }
    <button type="button" data-donate class="plain-donation">לתרומה ללא תשורה</button>
  </section>
} @else if (layout.sidebarRewards) {<section class="ham-sidebar-rewards-list" dir="rtl"><h2 class="ham-sidebar-rewards-title" [attr.style]="rewardsHeading">תשורות</h2><div class="ham-sidebar-reward-items">@for (r of rewardItems; track $index) {<article ham-reward-tile [attr.data-studio-item]="canvasRewardId(r)" [item]="r" [cfg]="c['rewards']" placement="sidebar" [device]="device" [index]="$index" [live]="!archiveParts"></article>} @empty {<p class="ham-sidebar-rewards-empty">אין תשורות להצגה</p>}</div></section>} @else {<section ham-content-collection [kind]="'rewards'" [device]="device"></section>}</section>}
  @case ('sponsors') {<section ham-block-part [part]="'sponsors'" [cls]="cls('sponsors')">@if (sponsors) {<section ham-sponsors></section>}</section>}
  @case ('footer') {<section ham-footer-part></section>}
  @case ('sticky') {<div ham-sticky-cta></div>}
  @default {<section ham-block-part [part]="n.id" [cls]="cls(n.id) + ' ' + n.cls" [attr.style]="n.style">@if (device === 'mobile' && n.id === 'ambassadors') { <ng-container *ngTemplateOutlet="joinCampaign" /> }<section ham-content-collection [kind]="n.id" [device]="device"></section></section>}
}</ng-template>
<ng-template #campaignTools>
  @if (archiveParts?.pilotLayout) {
    <span role="status">הקמפיין הסתיים</span>
  } @else if (actions?.isAmbassadorPage?.()) {
    <ng-container *ngTemplateOutlet="ambassadorPanel" />
  } @else {
    <ng-container *ngTemplateOutlet="joinCampaign" />
  }
</ng-template>
<ng-template #joinCampaign>
  @if (!archiveParts && campaign['management']?.campaignKind !== 'simple' && actions?.ambassadorActionLabel?.(); as label) {
    <button type="button" class="join-campaign" (click)="actions?.join()">
      @if (publicMobile) { <app-icon name="users" [size]="17" aria-hidden="true" /> }
      {{ label }}
      @if (publicMobile) { <app-icon name="arrow-left" [size]="15" aria-hidden="true" /> }
    </button>
  }
</ng-template>
<ng-template #ambassadorPanel>@if (actions?.ambassadorPanel?.(); as panel) {
    <app-public-ambassador-panel [ambassador]="panel.ambassador" [campaignUrl]="panel.campaignUrl" [showAmounts]="panel.showAmounts" [editAction]="panel.edit" [dynamicHero]="!!dynamicAmbassador" [style.--cex-personal-length]="compactPersonalFunding?.raised?.length" [style.--fundraising-accent]="panel.accent" />
  }</ng-template>
@if (device === 'mobile' && !gadiSlots?.active() && !cexShareAvailable && !parts.deviceAllowed('campaignInfo') && !parts.deviceAllowed('ambassadors')) {
  <ng-container *ngTemplateOutlet="joinCampaign" />
}
@if (ambassadorPanelAnchor === 'top') {<ng-container *ngTemplateOutlet="ambassadorPanel" />}
<ng-container *ngTemplateOutlet="nodes; context: { $implicit: layout.top }" />`
})
export class PublicPageComponent implements OnDestroy {
  get ambassadorPanelAnchor(): 'share' | 'hero' | 'header' | 'top' | null {
    if (this.gadiSlots?.active() || this.dynamicAmbassador || !this.actions?.ambassadorPanel?.()) return null;
    const has = (nodes: PageNode[], id: string): boolean =>
      nodes.some(node => (node.t === 'part' && node.id === id) || has(node.children ?? [], id));
    // Keep personal details with the regular mobile hero, before the metadata and share strip.
    if (this.publicMobile && this.layout.top.some(n => n.t === 'part' && n.id === 'hero')) return 'hero';
    return has(this.layout.top, 'share') ? 'share'
      : has(this.layout.top, 'hero') ? 'hero'
      : has(this.layout.top, 'header') ? 'header' : 'top';
  }

  get publicMobile(): boolean {
    return this.device === 'mobile' && !!this.actions && !this.archiveParts;
  }

  readonly gadiSlots = inject(GADI_SLOTS, { optional: true });
  readonly actions = inject(STUDIO_PUBLIC_ACTIONS, { optional: true });
  get dynamicAmbassador() {
    return this.layout.dynamicHero ? this.actions?.ambassadorPanel?.() ?? null : null;
  }

  ambassadorInitials(name: string): string {
    return name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0] ?? '').join('');
  }

  get compactPersonalFunding() {
    const panel = this.dynamicAmbassador;
    if (!panel?.showAmounts) return null;
    const { raisedTotal, goalAmount } = panel.ambassador;
    const raised = campaignHeroMetrics({ raised: raisedTotal, currency: 'ILS' }).raised;
    return raised ? { raised, progress: goalAmount && goalAmount > 0 ? fundraisingProgress(raisedTotal, goalAmount) : null } : null;
  }

  readonly cexSplitDensities = [false, true];
  readonly cexFrame = signal<ReturnType<typeof collapsingHeroFrame> | null>(null);
  readonly cexMode = computed(() => this.cexFrame()?.mode ?? 'immersive');
  readonly cexCompactVisible = computed(() => this.cexMode() === 'compact');
  readonly cexFrameStyle = computed(() => {
    const frame = this.cexFrame();
    if (!frame) return null;
    return {
      '--cex-height': frame.height + 'px',
      '--cex-media-top': frame.mediaTop + 'px',
      '--cex-media-width': frame.mediaWidth + 'px',
      '--cex-media-height': frame.mediaHeight + 'px',
      '--cex-media-radius': frame.radius + 'px',
      '--cex-row-margin': frame.margin + 'px',
      '--cex-ambassador-bar-width': frame.contentWidth + 'px',
      '--cex-row-gap': frame.gap + 'px',
      '--cex-progress': frame.progress,
      '--cex-split-padding': frame.splitPadding + 'px',
      '--cex-split-data-width': frame.splitDataWidth + 'px',
      '--cex-logo-scale': frame.logoScale,
      '--cex-logo-opacity': frame.logoOpacity,
    };
  });
  readonly cexHeaderOffset = signal(0);
  readonly cexPanelDock = signal(0);
  private stopCexScroll?: () => void;
  private cexBarElement: HTMLElement | null = null;
  private refreshCexScroll?: () => void;
  cexMetrics: ReturnType<typeof campaignHeroMetrics> | null = null;
  protected readonly parts = inject(PublicPartsService);
  private readonly blocks = inject(CollectionBlocksService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  protected campaign!: CardData;
  c!: CardData;
  get heroRadius(): string | null {
    const value = mediaRadius(this.c?.['hero'] ?? {});
    return value === undefined ? null : value + 'px';
  }
  get presetHeight(): string | null {
    const value = openingHeight(this.c?.['hero'] ?? {});
    return value === undefined ? null : value + 'px';
  }
  device = '';
  race = false;
  /** The blocks after the donors, in the markup's order. */
  readonly lastKinds: ContentKind[] = ['updates', 'rewards', 'comments'];
  donors: CardData[] = [];
  /** The donation box's settings for this device, or null when the box is off (an empty section, as before). */
  private readonly donationFocus = inject(STUDIO_DONATION_FOCUS, { optional: true });
  readonly archiveParts = inject(ARCHIVE_READ_ONLY, { optional: true });
  donationBox: CardData | null = null;
  sponsorsBlock = false;
  sponsors = false;
  sticky = false;
  /** The page's structure; the parts read it while they are created or rendered again (below, in this view). */
  layout!: PageLayout;
  /** The panorama sidebar's reward list (`content.rewards.items`) and its heading. */
  rewardItems: CardData[] = [];
  rewardsHeading: string | null = null;
  /**
   * v4.51: the simple donation page's form follows the action bar once a step was taken (old: each step wrote the
   * form again at the end of #preview). Only on a phone with the header (the action bar); elsewhere it is last.
   */
  simpleMoved = false;
  /** v4.52 (old core): a race's Hero stats card at the middle of the Hero image; v4.53: rendered in the card's style. */
  private raceCardTop: string | null = null;

  /**
   * v4.53: the container's classes, data attribute and CSS variables (preview-host.ts; v4.52 wrote them to the
   * Studio's `#preview`, which is this page's host since v4.53). As before: the class name and the theme's variables
   * when the render starts, the panorama's variables and the toggled classes once the Hero's subtitle is fitted
   * (`layoutHost`); a variable set once is kept from render to render.
   */
  hostClass: string | null = null;
  hostWrap: string | null = null;
  hostStyle: Record<string, string> = {};
  private host_: PreviewHost | null = null;

  readonly canvasTargets = CANVAS_TEXT_TARGETS;
  private readonly canvasPolicy = inject(STUDIO_DIRECT_EDIT, { optional: true });
  readonly canvasSelection = this.canvasPolicy ? inject(STUDIO_CANVAS_SELECTION) : null;
  canvasRewardId(record: CardData): string | null {
    return this.canvasSelection?.canvasEnabled ? canvasRecordId(record) : null;
  }

  get staticCanvas(): boolean { return this.canvasSelection?.staticCanvas === true; }

  get canvasHeroHeadingStyle(): string {
    const align = this.cexHeadingAlignment('title');
    const style = [
      'text-align:' + align,
      this.cexExplicitTitleFamily && 'font-family:' + this.cexExplicitTitleFamily,
      this.cexTitleColor && 'color:' + this.cexTitleColor,
      this.cexTitleWeight && 'font-weight:' + this.cexTitleWeight,
      this.cexTitleFamily && '--cex-title-family:' + this.cexTitleFamily,
      this.cexTitleSize && '--cex-title-size:' + this.cexTitleSize,
      this.cexTitleWeight != null && this.cexTitleWeight < 700 && '--cex-title-stroke:0px',
    ];
    return style.filter(Boolean).join(';');
  }

  cexHeadingAlignment(line: 'title' | 'subtitle'): string {
    // The static editor uses a layout snapshot. Read live heading overrides without rebuilding that layout.
    const hero = this.staticCanvas ? this.canvasSelection?.canvasHeroDesign : this.c['hero'];
    return panoramaHeadingAlignment(hero ?? this.c['hero'], line);
  }

  get cexSubtitleFontStyle(): string {
    const font = studioHeadingFontFamily(this.c['hero']?.subtitleFontFamily);
    return font ? 'font-family:' + font : '';
  }

  get canvasHeroSubtitleStyle(): string {
    const subtitle = this.c['hero'];
    const size = Number(subtitle.subtitleFontSize);
    const weight = Number(subtitle.subtitleWeight);
    const color = panoramaHeadingColor(subtitle, 'subtitle');
    const align = this.cexHeadingAlignment('subtitle');
    return [
      'text-align:' + align,
      this.cexSubtitleFontStyle,
      size >= 10 && size <= 60 && 'font-size:' + size + 'px',
      weight >= 400 && weight <= 900 && 'font-weight:' + weight,
      typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) && 'color:' + color,
    ].filter(Boolean).join(';');
  }

  readonly cexOpeningAnimation = new HeroOpeningAnimation(() => this.cdr.detectChanges());

  get mediaFirst(): boolean { return heroOpeningOrder(this.c['hero']?.openingOrder) === 'media'; }

  get cexOpeningV3(): boolean {
    return !!this.layout.dynamicHero && !this.dynamicAmbassador && !this.actions?.isAmbassadorPage?.();
  }

  get cexCountdownDeadline(): string | null {
    if (!this.parts.deviceAllowed('campaignInfo') || this.c['campaignInfo']?.showCountdown !== true) return null;
    if (!this.actions?.campaignDeadline && this.campaign['management']?.funding?.duration === 'ongoing') return null;
    return this.actions?.campaignDeadline ? this.actions.campaignDeadline() : this.c['campaignInfo']?.endAt || null;
  }

  get cexTitleColor(): string | null {
    return panoramaHeadingColor(this.c['hero'], 'title');
  }

  get cexTitleWeight(): number | null {
    const weight = Number(this.c['hero']?.titleWeight);
    return weight >= 400 && weight <= 900 ? weight : null;
  }

  get cexExplicitTitleFamily(): string | null {
    return studioHeadingFontFamily(this.c['hero']?.titleFontFamily);
  }

  get cexTitleFamily(): string | null {
    const weight = this.cexTitleWeight;
    if (this.cexExplicitTitleFamily) return this.cexExplicitTitleFamily;
    return weight != null && weight !== 700 ? '"Noto Sans Hebrew", var(--campaign-font)' : null;
  }

  get cexTitleSize(): string | null {
    const size = Number(this.c['hero']?.titleFontSize);
    return size >= 12 && size <= 100 ? size + 'px' : null;
  }

  get cexTitle(): string {
    return this.parts.heroNameHidden || this.c['hero']?.showText === false ? '' : this.c['hero']?.title || '';
  }

  get cexHeadingVisible(): boolean {
    return this.c['hero']?.showText !== false;
  }

  get cexDonationAvailable(): boolean {
    return !!this.donationBox && this.parts.deviceAllowed('donate') && this.splitDonationAvailable;
  }

  get cexShareAvailable(): boolean {
    return this.parts.deviceAllowed('share')
      && this.layout.top.some(function hasShare(node: PageNode): boolean {
        return (node.t === 'part' && node.id === 'share') || node.children.some(hasShare);
      });
  }

  focusCexShare(): void {
    const share = this.host.querySelector<HTMLElement>('[data-part="share"]');
    if (!share) return;
    const target = share.querySelector<HTMLElement>('button, a[href]') ?? share;
    if (target === share) share.tabIndex = -1;
    share.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  }

  get cexActionMode() {
    // Keep the configured hero action when the full donation card is absent.
    if (this.publicMobile && this.layout.dynamicHero && this.donationBox &&
        this.layout.top.some(node => node.id === 'donationBox' || node.find('donationBox'))) return 'none';
    return heroActionMode(this.c['donate']);
  }

  get cexDonationCards() {
    return featuredHeroAmounts(this.c['donate']).flatMap(({ index, amount }) => {
      const money = campaignHeroMetrics({ raised: amount, currency: this.c['stats']?.currency }).raised;
      return money ? [{ index, money }] : [];
    });
  }

  get cexSelectedAmount(): string | null { return this.boxes?.first?.selected ?? null; }

  chooseCexAmount(key: string): void {
    if (this.actions?.blockEndedDonation?.()) return;
    if (!this.cexDonationAvailable) return;
    const box = this.boxes?.first;
    if (!box || (key === 'other' && !box.allowOther)) return;
    if (box.linked) {
      box.toggleAmount(key);
      if (box.selected === key || box.entryOpen) this.focusSplitDonation();
      return;
    }
    if (this.actions?.selectHeroAmount && box.selected === key) {
      box.clear();
      this.actions.selectHeroAmount(null);
      return;
    }
    box.choose(key);
    box.showEntry(key === 'other');
    if (key !== 'other') this.actions?.selectHeroAmount?.(key);
    this.focusSplitDonation();
    if (key === 'other') this.host.querySelector<HTMLElement>('[data-part="donationBox"] [data-donation-custom-input]')?.focus({ preventScroll: true });
  }

  readonly logoStyle = logoStyle;
  get aboveLogoSrc(): string { return this.parts.safe(this.c['hero'].orgLogo); }
  get cexPoster(): string { return this.parts.safe(this.c['hero']?.videoPoster || this.c['hero']?.image); }

  get cexDonateLabel(): string { return this.c['donate']?.text || 'תרמו עכשיו'; }

  private attachCexScroll(): void {
    const element = this.staticCanvas ? null : this.host.querySelector<HTMLElement>(':scope > .cex-anchor');
    if (element === this.cexBarElement) {
      this.refreshCexScroll?.();
      return;
    }
    this.stopCexScroll?.();
    this.stopCexScroll = undefined;
    this.refreshCexScroll = undefined;
    this.cexBarElement = element;
    this.cexFrame.set(null);
    this.cexHeaderOffset.set(0);
    this.cexPanelDock.set(0);
    const doc = this.host.ownerDocument;
    const win = doc.defaultView;
    if (!element || !win) {
      this.cexOpeningAnimation.destroy();
      return;
    }
    let frame: number | null = null;
    let scrollTarget: HTMLElement | Window | undefined;
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => schedule());
    observer?.observe(this.host);
    let observedHeader: HTMLElement | null = null;
    let observedSummary: HTMLElement | null = null;
    let observedCompact: HTMLElement | null = null;
    let observedSplit: HTMLElement[] = [];
    const measure = () => {
      frame = null;
      if (!element.isConnected) return;
      // Studio scrolls the canvas; the standalone campaign scrolls the document.
      let root = element.parentElement;
      while (root && root !== doc.scrollingElement && root !== doc.documentElement
        && (!/^(auto|scroll|overlay)$/.test(win.getComputedStyle(root).overflowY)
          || root.scrollHeight <= root.clientHeight)) root = root.parentElement;
      const nested = root && root !== doc.scrollingElement && root !== doc.documentElement ? root : null;
      const nextScrollTarget = nested ?? win;
      if (nextScrollTarget !== scrollTarget) {
        scrollTarget?.removeEventListener('scroll', onScroll);
        if (scrollTarget && scrollTarget !== win && scrollTarget !== this.host) observer?.unobserve(scrollTarget as HTMLElement);
        scrollTarget = nextScrollTarget;
        scrollTarget.addEventListener('scroll', onScroll, { passive: true });
        if (nested && nested !== this.host) observer?.observe(nested);
      }
      const viewportTop = nested ? nested.getBoundingClientRect().top + nested.clientTop : 0;
      const header = this.host.querySelector<HTMLElement>(':scope > [data-part="header"]');
      if (header !== observedHeader) {
        if (observedHeader) observer?.unobserve(observedHeader);
        if (header) observer?.observe(header);
        observedHeader = header;
      }
      const headerBottom = header && /^(sticky|fixed)$/.test(win.getComputedStyle(header).position)
        ? header.getBoundingClientRect().bottom : null;
      const headerOffset = headerBottom === null ? 0 : Math.max(0, headerBottom - viewportTop);
      const reserve = this.host.querySelector<HTMLElement>(':scope > .cex-reserve');
      const scrollTop = reserve
        ? Math.max(0, viewportTop + headerOffset - reserve.getBoundingClientRect().top)
        : nested && nested === this.host
          ? nested.scrollTop
          : Math.max(0, viewportTop - this.host.getBoundingClientRect().top);
      const summary = element.querySelector<HTMLElement>('.cex-summary');
      const compact = element.querySelector<HTMLElement>('.cex-compact-inner');
      if (summary !== observedSummary) {
        if (observedSummary) observer?.unobserve(observedSummary);
        if (summary) observer?.observe(summary);
        observedSummary = summary;
      }
      if (compact !== observedCompact) {
        if (observedCompact) observer?.unobserve(observedCompact);
        if (compact) observer?.observe(compact);
        observedCompact = compact;
      }
      const splitVariants = Array.from(element.querySelectorAll<HTMLElement>('.cex-split'));
      if (splitVariants.some((variant, index) => variant !== observedSplit[index]) || splitVariants.length !== observedSplit.length) {
        observedSplit.forEach(variant => observer?.unobserve(variant));
        splitVariants.forEach(variant => observer?.observe(variant));
        observedSplit = splitVariants;
      }
      const split = element.querySelector<HTMLElement>('.cex-split-active');
      if (!element.clientWidth || !compact?.offsetHeight) return;
      const [normal, tight] = splitVariants;
      const ambassador = !!this.dynamicAmbassador;
      const collapsedHeight = ambassador ? compact.offsetHeight
        : Number.parseFloat(win.getComputedStyle(compact).minHeight) || compact.offsetHeight;
      const nextFrame = collapsingHeroFrame(scrollTop, element.clientWidth,
        summary?.offsetHeight ?? 0, collapsedHeight,
        !!element.querySelector('.cex-panel-media'), !!element.querySelector('.cex-panel-poster'),
        normal?.offsetHeight, tight?.offsetHeight, ambassador, openingHeight(this.c['hero'] ?? {}),
        this.publicMobile && this.layout.dynamicHero);
      if (this.actions && this.cexOpeningV3) {
        const key = publicHeroSessionKey(win.location);
        const raised = this.c['stats']?.['raised'];
        if (key && this.cexMetrics?.raised && Number.isFinite(Number(raised))) {
          const atTop = (nested?.scrollTop ?? win.scrollY) <= 0 && nextFrame.mode === 'immersive';
          this.cexOpeningAnimation.start(win, key, Number(raised), atTop);
        }
      } else {
        this.cexOpeningAnimation.finish();
      }
      const previousMode = this.cexMode();
      const densityChanged = previousMode === 'split' && nextFrame.mode === 'split'
        && this.cexFrame()?.splitTight !== nextFrame.splitTight;
      const nextMode = nextFrame.mode;
      const active = doc.activeElement;
      const previousSummary = previousMode === 'compact' ? compact : previousMode === 'split' ? split : summary;
      const focusedHeaderDonation = active === header?.querySelector('.ham-header-donate');
      const moveFocus = (previousMode !== nextMode || densityChanged) && (previousSummary?.contains(active) || focusedHeaderDonation);
      this.cexHeaderOffset.set(headerOffset);
      this.cexFrame.set(nextFrame);
      if (previousMode !== nextMode) this.syncCtas();
      this.cdr.detectChanges();
      // The sticky inset is expressed in the scroller's coordinate space.
      // The final correction uses the actual header/anchor edges in the same viewport.
      const anchorTop = element.getBoundingClientRect().top;
      const dock = headerBottom !== null && (summary || nextMode === 'compact')
        && (!ambassador || nextMode === 'compact' || headerBottom >= anchorTop)
        ? headerBottom - anchorTop : 0;
      if (dock !== this.cexPanelDock()) {
        this.cexPanelDock.set(dock);
        this.cdr.detectChanges();
      }
      if (moveFocus) {
        const destination = nextMode === 'compact' ? compact : nextMode === 'split' ? element.querySelector<HTMLElement>('.cex-split-active') : nextMode === 'immersive' ? summary : header;
        const target = destination?.querySelector<HTMLElement>('.cex-donate, h1, h2, .cex-compact-title') ?? header;
        if (target) {
          if (!target.matches('button')) target.tabIndex = -1;
          target.focus({ preventScroll: true });
        }
      }
    };
    const schedule = () => {
      if (frame === null) frame = win.requestAnimationFrame(measure);
    };
    const onScroll = () => {
      this.cexOpeningAnimation.finish();
      schedule();
    };
    win.addEventListener('resize', schedule, { passive: true });
    this.refreshCexScroll = schedule;
    measure();
    this.stopCexScroll = () => {
      scrollTarget?.removeEventListener('scroll', onScroll);
      win.removeEventListener('resize', schedule);
      observer?.disconnect();
      if (frame !== null) win.cancelAnimationFrame(frame);
    };
  }

  get splitDonationAvailable(): boolean {
    if (this.actions?.blockEndedDonation) return true;
    const end = this.parts.campaign['content'].campaignInfo?.endAt;
    return !end || !Number.isFinite(Date.parse(end)) || Date.parse(end) > Date.now();
  }

  focusSplitDonation(): void {
    if (this.actions?.blockEndedDonation?.()) return;
    const target = this.host.querySelector<HTMLElement>('[data-part="donationBox"]');
    if (!target) return;
    target.tabIndex = -1;
    target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    target.focus({preventScroll: true});
  }

  constructor() {
    this.parts.page = this;
    this.render();
  }

  /** The container's layout classes and variables (the core calls it after the subtitle fit). */
  layoutHost(): void {
    const host = this.host_;
    if (!host) return;
    const style = { ...this.hostStyle };
    for (const [k, v] of host.vars.slice(5)) style[k] = v;
    this.hostStyle = style;
    const classes = this.hostClass ? this.hostClass.split(' ').filter(Boolean) : [];
    for (const [cls, on] of host.toggles) {
      const at = classes.indexOf(cls);
      if (on && at < 0) classes.push(cls); else if (!on && at >= 0) classes.splice(at, 1);
    }
    this.hostClass = classes.join(' ');
    this.cdr.markForCheck();
  }

  ngOnDestroy(): void {
    this.stopCexScroll?.();
    this.cexOpeningAnimation.destroy();
    if (this.parts.page === this) this.parts.page = null;
  }

  /**
   * v4.53: a render (the core's `renderPreview`, through `CampaignCardsService.renderPage`) computes the page again
   * in place; the caller then checks the page, and every part renders itself again (PagePart).
   */
  render(): void {
    const parts = this.parts;
    const campaign = this.campaign = parts.campaign;
    this.c = campaign['content'];
    this.device = parts.device();
    if (this.archiveParts && !this.archiveParts.sharedPublicHost) {
      const archive = this.archiveParts;
      this.device = archive.device;
      this.donationBox = parts.donationBox();
      this.rewardItems = this.c['rewards']?.items || [];
      this.rewardsHeading = headingStyle(this.c['rewards'] || {}, 'rewards', raw);
      this.sponsors = archive.viewParts.has('sponsors');
      const allowed = (id: string) => (ARCHIVE_PARTS as readonly string[]).includes(id) && archive.viewParts.has(id);
      this.layout = parts.layout = pageLayout({
        campaign, device:this.device, allowed, order:[...(archive.order ?? ARCHIVE_PARTS)],
        tab:()=>'story', setTab:()=>{}, design:()=>({shapes:[],meters:[]}),
        mobileTab:()=>'story', setMobileTab:()=>{}, rewardTiles:false, sponsors:this.sponsors, sticky:false, readOnly:true,
      });
      const clean = (nodes: PageNode[]) => {
        for(let i=nodes.length-1;i>=0;i--){
          const n=nodes[i];
          const permitted = (n.t==='part' && allowed(n.id)) || n.t==='box' || n.t==='mount';
          if(!permitted){
            if(n.t==='panel'||n.t==='mpanel') { clean(n.children); nodes.splice(i,1,...n.children); }
            else nodes.splice(i,1);
            continue;
          }
          clean(n.children);
          if(n.t!=='part'&&!n.children.length)nodes.splice(i,1);
        }
      };
      clean(this.layout.top);
      this.layout.tabs=null;
      this.layout.mobileTabs=null;
      const host = this.host_ = previewHost(campaign, this.device);
      this.hostClass = host.className;
      this.hostWrap = host.subtitleWrap;
      this.hostStyle = Object.fromEntries(host.vars);
      this.layoutHost();
      return;
    }
    this.race = campaign['management']?.campaignKind === 'race';
    this.donors = Array.isArray(campaign['management']?.modules?.donors?.items) ? campaign['management'].modules.donors.items : [];
    this.donationBox = parts.donationBox();
    this.sponsorsBlock = campaign['visible'].sponsors !== false && !!this.c['sponsors'] && !!campaign['management']?.modules?.sponsors?.items?.length;
    this.sponsors = this.sponsorsBlock && sponsorsShown(campaign as never);
    this.sticky = !this.actions && !!campaign['visible'].donate && !!this.c['donate'].sticky && this.device === 'mobile';
    this.rewardItems = this.c['rewards']?.items || [];
    this.rewardsHeading = headingStyle(this.c['rewards'] || {}, 'rewards', raw);
    this.simpleMoved = false;
    this.raceCardTop = null;
    const host = this.host_ = previewHost(campaign, this.device);
    this.hostClass = host.className;
    this.hostWrap = host.subtitleWrap;
    const style = { ...this.hostStyle };
    for (const [k, v] of host.vars.slice(0, 5)) style[k] = v;
    this.hostStyle = style;
    const heroPreview = !this.archiveParts && supportsCampaignHeroPreview(campaign)
      && parts.deviceAllowed('hero') ? campaignHeroDesign(campaign) : undefined;
    this.cexMetrics = heroPreview?.compact && parts.deviceAllowed('stats') ? campaignHeroMetrics(this.c['stats']) : null;
    this.layout = parts.layout = pageLayout({
      gadi: this.gadiSlots?.active() && (!this.archiveParts || this.archiveParts.pilotLayout === true),
      archivePilot: this.archiveParts?.sharedPublicHost && this.archiveParts.pilotLayout === true,
      heroPreview, campaign, device: this.device, publicMobile: this.publicMobile, allowed: id => parts.deviceAllowed(id) && (!this.archiveParts?.sharedPublicHost ||
        !['donate','sticky','races'].includes(id)), order: parts.order(),
      tab: () => parts.panoramaTab(), setTab: id => parts.setPanoramaTab(id), design: () => parts.cardDesign(),
      mobileTab: () => parts.mobileTab(), setMobileTab: id => parts.setMobileTab(id), rewardTiles: this.rewardTiles(),
      sponsors: this.sponsorsBlock, sticky: this.sticky, readOnly: !!this.archiveParts || this.donationFocus?.() !== true
    });
    // The markup built each collection block (and synced its toolbar) in this order, shown or not.
    this.blocks.prepareContent('ambassadors');
    this.blocks.prepareDonors();
    for (const kind of this.lastKinds) this.blocks.prepareContent(kind);
    // Every collection is a new one for its carousel nav (old: the preview's observer saw them inserted).
    this.blocks.rendered();
    // The page is OnPush: its view is checked again by the caller's check of the page.
    this.cdr.markForCheck();
  }

  /** The page after a change of its state (a tab): its template, and the parts that read that state. */
  check(): void { this.cdr.detectChanges(); }

  get simpleEnd(): boolean { return this.layout.top.some(n => n.t === 'simpleEnd'); }
  readonly moveSimple = (): void => { this.simpleMoved = true; this.cdr.detectChanges(); };

  /** A panorama panel: hidden unless its tab is the current one (the layout's, or the one chosen since the render). */
  panelHidden(n: PageNode): boolean { const sel = this.parts.panoramaSelected(); return sel === null || !this.layout.tabs ? n.hidden : n.id !== sel; }
  /** The panorama's title and story article follow the chosen tab too. */
  storyHidden(n: PageNode): boolean { const sel = this.parts.panoramaSelected(); return sel === null || !this.layout.tabs ? n.hidden : sel !== 'story'; }
  mobileCurrent(t: MobileTab): boolean { const sel = this.parts.mobileSelected(); return sel === null ? t.current : t.id === sel; }
  mobileHidden(n: PageNode): boolean { const sel = this.parts.mobileSelected(); return sel === null ? n.hidden : n.id !== sel; }
  mountStyle(n: PageNode): string | null {
    if (!this.raceCardTop || !n.classes.includes('ham-hero-stats-mount')) return n.style;
    return (n.style ? n.style + ' ' : '') + `top: ${this.raceCardTop} !important; transform: translateY(-50%) !important;`;
  }

  /** The donation boxes of the page (one, or none when the box is off). */
  @ViewChildren(DonationBoxComponent) private readonly boxes?: QueryList<DonationBoxComponent>;

  @ViewChild(HeroPartComponent) private readonly hero?: HeroPartComponent;
  @ViewChildren(DonatePartComponent) private readonly donates?: QueryList<DonatePartComponent>;
  @ViewChild(StickyCtaComponent) private readonly sticky_?: StickyCtaComponent;

  /** v4.52 (old core, after the page was written): the Hero's subtitle on one line. */
  fitHeroSubtitle(): void { this.hero?.fitSubtitle(); }
  /** v4.52 (old core): a race's Hero stats card at the middle of the Hero image (desktop panorama, the card on the Hero). */
  placeRaceCard(): void {
    if (!(this.race && this.device === 'desktop' && this.campaign['template'] === 'panorama')) return;
    const heroPart = this.host.querySelector<HTMLElement>('[data-part="hero"]');
    const hero = heroPart?.querySelector<HTMLElement>('.hero'), card = heroPart?.querySelector<HTMLElement>('.ham-hero-stats-mount');
    if (!hero || !card) return;
    this.raceCardTop = (hero.offsetTop + hero.offsetHeight / 2) + 'px';
    this.cdr.detectChanges();
  }
  /**
   * v4.52 (old core `syncDonationCtas`, also on the preview's scroll and resize): the donate button is a duplicate
   * when it follows the donation box among the shown blocks; the sticky button hides while a donate action is in view.
   */
  syncCtas(): void {
    const p = document.querySelector<HTMLElement>('#preview');
    const body = p?.querySelector<HTMLElement>('.campaign-body');
    if (!p || !body) return;
    const focusBox = body.querySelector<HTMLElement>(':scope > .ham-donation-focus > [data-part="donationBox"]');
    const box = focusBox ?? body.querySelector<HTMLElement>(':scope > [data-part="donationBox"]');
    const regular = body.querySelector<HTMLElement>(':scope > [data-part="donate"]');
    if (regular) {
      const shown = Array.from(body.children).filter(el => (el as HTMLElement).dataset['part'] && (el === regular || getComputedStyle(el).display !== 'none'));
      const adjacent = !!box && shown.indexOf(box) >= 0 && shown.indexOf(regular) === shown.indexOf(box) + 1;
      this.donates?.find(d => d.element === regular)?.setDuplicate(adjacent || !!focusBox?.querySelector('.donation-continue'));
    }
    const sticky = this.sticky_;
    const hasSticky = !!sticky?.element.isConnected && p.contains(sticky.element);
    if (hasSticky) {
      const viewport = p.getBoundingClientRect();
      const regularButton = regular && !regular.classList.contains('donate-duplicate') ? regular.querySelector('.donate-button') : null;
      const visible = [box?.querySelector('.donation-continue'), regularButton].some(btn => {
        if (!btn || !btn.getClientRects().length) return false;
        const rect = btn.getBoundingClientRect();
        return rect.bottom > viewport.top + 8 && rect.top < viewport.bottom - 8;
      });
      sticky.setHidden(visible || (((this.cexMode() === 'split' && !this.dynamicAmbassador) || this.cexCompactVisible()) && this.cexDonationAvailable));
    }
  }

  /** The page's nodes are in `#preview` (the core, after its subtitle fit and the cart): what measures the page. */
  attached(): void {
    this.boxes?.forEach(box => box.attached());
    this.attachCexScroll();
  }

  /** The rewards block shows a tile: a reward that its toolbar's search keeps (old finalizer: `.hc-content-collection .reward-tile`). */
  private rewardTiles(): boolean {
    const query = this.blocks.content.rewards.search.trim().toLocaleLowerCase('he');
    return this.rewardItems.some(item => contentMatches(item, query));
  }

  /** A block's extra classes (a menu-only block on a phone). */
  cls(id: string): string { return this.parts.contentPartClass(id); }
  tabName(id: string): string { return id === 'sponsors' ? 'נותני חסות' : id; }
}

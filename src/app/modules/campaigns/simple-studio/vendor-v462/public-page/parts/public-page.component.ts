import { ARCHIVE_READ_ONLY, ARCHIVE_PARTS } from '../../../archive-capabilities';
import { hasStatsPresentation, resolveStatsDesign, resolveStatsVisibility } from '../../../../shared/components/fundraising-design';
import { fundraisingStyle } from '../../../../shared/components/fundraising-animation';
import { PublicAmbassadorPanelComponent } from '../../../../shared/components/public-ambassador-panel.component';
import { STUDIO_PUBLIC_ACTIONS } from '../../../studio-public-actions';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, OnDestroy, QueryList, ViewChild, ViewChildren, ViewEncapsulation, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { CardData } from '../cards/card-format';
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
  host: { '[attr.class]': 'parts.partClass(part, cls)', '[attr.data-part]': 'part' },
  template: `<ng-content />`
})
export class BlockPartComponent {
  readonly parts = inject(PublicPartsService);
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
@Component({
  selector: 'div[ham-public-page]',
  styles: [`
    #preview.preview .ham-hero-catalog-frame {border:1px solid #d2e0db;border-radius:14px;overflow:hidden;background:#fff}
    #preview.preview .ham-hero-catalog-frame > [data-part="hero"][data-hero-media="image"] {
      box-sizing:border-box;background:#fff;
      --hero-frame-gap:6px;
      padding:var(--hero-frame-gap)!important;
    }
    /* The desktop split media wrapper is absolute, so the host padding alone does not inset it. */
    @media (min-width:768px) {
      #preview.preview.desktop .ham-hero-catalog-frame.ham-split-opening > [data-part="hero"][data-hero-media="image"] > .hero {
        inset:var(--hero-frame-gap)!important;
        inline-size:calc(100% - 2 * var(--hero-frame-gap))!important;
        height:calc(100% - 2 * var(--hero-frame-gap))!important;
      }
    }
    #preview.preview .ham-hero-catalog-frame.ham-split-opening {column-gap:0!important;row-gap:0!important}
    #preview.preview .ham-hero-catalog-frame.ham-split-opening .ham-split-intro {padding:12px!important;gap:10px!important;box-sizing:border-box}
    #preview.preview .ham-hero-catalog-frame > [data-part="campaignInfo"] {grid-column:1/-1;margin:0!important;border:0!important;border-radius:0!important;border-top:1px solid #e4ebe7!important}
    #preview.preview .ham-hero-catalog-frame .catalog-info-strip {border:0!important;border-radius:0!important;margin:0!important}
    /* The summary track sets the height; neither the poster nor the player participates in track sizing. */
    #preview.preview .ham-archive-split-opening > [data-part="hero"]:is([data-hero-media="image"],[data-hero-media="video"]) {
      box-sizing:border-box;background:#fff;--hero-frame-gap:6px;padding:var(--hero-frame-gap)!important;
    }
    #preview.preview .ham-archive-split-opening .hero-video-poster {
      inline-size:100%;block-size:100%;object-fit:var(--ham-hero-poster-fit,cover)!important;
    }
    @media (min-width:768px) {
      #preview.preview.desktop .ham-archive-split-opening:has(> .ham-split-intro:not(:empty)) {
        direction:rtl;align-items:stretch;min-block-size:0!important;
      }
      #preview.preview.desktop .ham-archive-split-opening:has(> .ham-split-intro:not(:empty)) > [data-part="hero"] {
        position:relative!important;grid-column:1;grid-row:1;align-self:stretch;
        margin:0!important;min-block-size:0!important;block-size:auto!important;max-block-size:none!important;
      }
      #preview.preview.desktop .ham-archive-split-opening:has(> .ham-split-intro:not(:empty)) > .ham-split-intro {
        grid-column:2;grid-row:1;align-self:start;display:grid;align-content:start;direction:rtl;
      }
      #preview.preview.desktop .ham-archive-split-opening:has(> .ham-split-intro:not(:empty)) > [data-part="hero"] > .hero {
        position:absolute!important;inset:var(--hero-frame-gap,6px)!important;
        inline-size:calc(100% - 2 * var(--hero-frame-gap,6px))!important;
        block-size:calc(100% - 2 * var(--hero-frame-gap,6px))!important;
        min-block-size:0!important;max-block-size:none!important;aspect-ratio:auto;
      }
    }
    #preview.preview .ham-archive-split-opening > .ham-split-intro > [data-part="stats"]:has(> app-fundraising-box) {
      padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;
    }
    @media (max-width:767px) {
      #preview.preview.desktop .ham-archive-split-opening {
        grid-template-columns:minmax(0,1fr)!important;
      }
      #preview.preview.desktop .ham-archive-split-opening > .ham-split-intro {
        grid-column:1;grid-row:2;
      }
      #preview.preview.desktop .ham-archive-split-opening > [data-part="hero"] > .hero {
        position:relative!important;inset:auto!important;inline-size:100%!important;
        block-size:auto!important;aspect-ratio:var(--ham-hero-media-ratio,16/9);
      }
    }
    #preview.preview.mobile .ham-hero-catalog-frame.ham-split-opening .ham-split-intro{padding:10px!important}
    @media(max-width:767px){#preview.preview .ham-hero-catalog-frame.ham-split-opening .ham-split-intro{padding:10px!important}}

    #preview.preview .ham-rewards-discovery-link.ham-archive-rewards-compact,
    #preview.preview.desktop.layout-panorama .ham-desktop-donation-column .ham-rewards-discovery-link.ham-archive-rewards-compact {
      width:fit-content;min-height:0;margin:4px 0 10px;padding:4px 6px;
      align-self:flex-start;border:0;background:transparent;border-radius:4px;
      gap:5px;font-size:13px;line-height:1.5;
    }

    #preview.preview.mobile > [data-part="header"],
    .workspace .canvas > #preview.preview.mobile > [data-part="header"] {
      position:sticky!important; top:0!important; z-index:1200!important;
      padding-block-start:env(safe-area-inset-top,0px);
    }
    .workspace .canvas:has(> #preview.preview.mobile),
    html:has(body.hamonym-simple-public #preview.preview.mobile) {
      scroll-padding-block:calc(66px + env(safe-area-inset-top,0px)) calc(70px + env(safe-area-inset-bottom,0px));
    }
    body.hamonym-simple-public #preview.preview.mobile:has(.ham-mobile-actionbar) {
      padding-bottom:calc(70px + env(safe-area-inset-bottom,0px))!important;
    }
    #preview.preview > .ham-archive-content {--archive-page-inset:12px;--ham-split-tracks:minmax(0,2fr) minmax(0,1fr);box-sizing:border-box;min-width:0;margin-block-start:12px;margin-inline:var(--archive-page-inset);display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
    #preview.preview.desktop > .ham-archive-content {--archive-page-inset:20px}
    #preview.preview > .ham-archive-content > :is(.ham-split-opening,.ham-split-body,[data-part="share"],[data-part="sponsors"],[data-part="donationBox"]) {box-sizing:border-box;width:100%!important;max-width:none!important;min-width:0!important;margin:0!important;padding-inline:0!important}
    #preview.preview > .ham-archive-content :is(.ham-desktop-content-columns,.ham-desktop-story-column,.ham-desktop-donation-column) {min-width:0!important;width:100%!important;max-width:none!important;margin-inline:0!important;padding-inline:0!important;box-sizing:border-box}
    #preview.preview.desktop > .ham-archive-content .ham-split-opening,
    #preview.preview.desktop.layout-panorama > .ham-archive-content .ham-desktop-content-columns {grid-template-columns:var(--ham-split-tracks)!important;gap:14px!important}
    #preview.preview > .ham-archive-content [data-part="nav"] {box-sizing:border-box;margin-inline:0!important;width:100%!important;max-width:none!important}
    #preview.preview > .ham-archive-content .ham-split-intro {padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;gap:12px}
    #preview.preview > .ham-archive-content .ham-split-intro > [data-part="title"] {padding:16px!important;border:1px solid #cfddd8!important;border-radius:12px;background:#fff!important;box-sizing:border-box}
    #preview.preview > .ham-archive-content .ham-split-intro > [data-part="stats"] {margin:0!important;box-sizing:border-box}
    #preview.preview > .ham-archive-content .ham-split-intro > [data-part="stats"]:not(:has(> app-fundraising-box)) {border:1px solid #cfddd8!important;background:#fff!important;border-radius:12px}
    #preview.preview > .ham-archive-content .ham-split-identity .ham-split-heading {font-size:27px!important;font-weight:700!important;line-height:1.2}
    #preview.preview > .ham-archive-content .ham-archive-other-amount {width:100%;box-sizing:border-box;padding:8px;margin-block:8px;border:1px solid #d7e4df;border-radius:8px}
    #preview.preview > .ham-archive-content .ham-archive-rewards-link {display:block;margin:10px auto 0;border:0;background:transparent;color:#246f65;text-decoration:underline;cursor:pointer}
    #preview.preview > .ham-archive-content .hc-content-rewards .hc-items {display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important}
    #preview.preview > .ham-archive-content > [data-part="sponsors"] {background:#fff;border:1px solid #dce8e2;border-radius:12px;padding:16px!important}
    #preview.preview > .ham-archive-content > [data-part="sponsors"]:not(:has(.ham-sponsor-logo)) {visibility:hidden}
    #preview.preview > .ham-archive-content [data-part="sponsors"] .ham-sponsors-track.is-moving {animation-duration:48s!important}
    #preview.preview > .ham-archive-content [data-part="sponsors"] .ham-sponsor-logo img {object-fit:contain!important}
    #preview.preview.mobile > .ham-archive-content .hc-content-rewards .hc-items {grid-template-columns:minmax(0,1fr)!important}
    @media (max-width:720px) {
      body.hamonym-simple-public #preview.preview > .ham-archive-content {--archive-page-inset:12px}
      body.hamonym-simple-public #preview.preview > .ham-archive-content .hc-content-rewards .hc-items,
      body.hamonym-simple-public #preview.preview.desktop.layout-panorama > .ham-archive-content .ham-desktop-content-columns,
      body.hamonym-simple-public #preview.preview.desktop > .ham-archive-content .ham-split-opening {grid-template-columns:minmax(0,1fr)!important}
    }
    #preview.preview:has(.ham-archive-hero) .ham-split-body :is(.ham-desktop-content-columns,.ham-desktop-story-column,.ham-desktop-donation-column) {
      padding-inline:0!important; margin-inline:0!important; max-width:none!important;
    }
    #preview.preview:has(.ham-archive-hero) .ham-split-body .ham-desktop-content-columns {width:100%;box-sizing:border-box}
    #preview.preview:has(.ham-archive-hero) .story-block:has(> :is(.sb-image-frame,.sb-gallery,ham-story-video)) {padding-inline:0}
    #preview.preview:has(.ham-archive-hero) .story-block > .sb-image-frame {margin-inline:0;padding:0}
    #preview.preview:has(.ham-archive-hero) .ham-split-heading {font-size:27px!important;font-weight:800!important;line-height:1.2;color:#173d36!important}
    #preview.preview:has(.ham-archive-hero) .ham-split-logo {box-sizing:border-box;width:80px;height:64px;max-width:none;max-height:none;padding:4px;background:#fff;border-radius:8px;object-fit:contain}
    #preview.preview:has(.ham-archive-hero) .story-block:has(> .sb-image-frame):not(.sb-image-stretch) {min-height:0!important}
    #preview.preview:has(.ham-archive-hero) .story-block:has(> .sb-image-frame):not(.sb-image-stretch)::before,
    #preview.preview:has(.ham-archive-hero) .story-block:has(> .sb-image-frame):not(.sb-image-stretch)::after {display:none}
    #preview.preview:has(.ham-archive-hero) .story-block:not(.sb-image-stretch) > .sb-image-frame {position:static!important;aspect-ratio:auto!important;height:auto!important;min-height:0!important}
    #preview.preview:has(.ham-archive-hero) .story-block:not(.sb-image-stretch) > .sb-image-frame > .sb-image {display:block;width:100%;height:auto!important;min-height:0!important;max-height:none!important;position:static!important;aspect-ratio:auto}
    #preview.preview.mobile:has(.ham-archive-hero) .ham-split-heading {font-size:23px!important}
    #preview.preview.mobile:has(.ham-archive-hero) .ham-split-logo {width:64px;height:52px}
    @media (max-width:720px) {
      body.hamonym-simple-public #preview.preview:has(.ham-archive-hero) .ham-split-heading {font-size:23px!important}
      body.hamonym-simple-public #preview.preview:has(.ham-archive-hero) .ham-split-logo {width:64px;height:52px}
    }
    #preview .ham-archive-hero{position:relative}
    #preview .ham-archive-ended{position:absolute;inset-block-start:10px;inset-inline-start:10px;z-index:2;padding:4px 10px;border-radius:16px;background:#fff;color:#234e46;font-weight:600;pointer-events:none}
    #preview.preview.desktop:has(.ham-archive-hero) {--ham-split-tracks:minmax(0,2fr) minmax(0,1fr)!important}
    #preview.preview.desktop .ham-split-opening:has(.ham-archive-hero),
    #preview.preview.desktop.layout-panorama:has(.ham-archive-hero) .ham-split-body .ham-desktop-content-columns{gap:14px!important}
    #preview .ham-split-opening{box-sizing:border-box;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-items:start;margin:12px}
    #preview.preview.desktop .ham-split-opening{width:auto!important;max-width:none!important;padding-inline:0!important;direction:rtl;grid-template-columns:var(--ham-split-tracks);gap:16px;align-items:stretch;margin:14px 20px 10px}
    #preview.preview.desktop .ham-split-opening > [data-hero-media="image"]{display:block;min-height:0;align-self:stretch}
    #preview.preview.desktop .ham-split-opening > [data-hero-media="image"] > .hero{position:absolute!important;inset:0!important;height:100%!important;min-height:0!important;aspect-ratio:auto}
    #preview.preview.desktop .ham-split-opening > [data-hero-media="video"] > .hero {
      position:absolute!important; inset:0!important; height:100%!important;
      aspect-ratio:auto; container-type:size;
    }
    #preview.preview.desktop .ham-split-opening [data-hero-media="video"] .hero-embed {
      inset:50% auto auto 50%; transform:translate(-50%,-50%);
      width:min(100cqw,calc(100cqh * (var(--ham-hero-media-ratio,16/9))));
      height:auto; aspect-ratio:var(--ham-hero-media-ratio,16/9);
    }
    #preview .ham-split-opening [data-historical-layout="r2"] .ham-split-cover{object-fit:contain}
    #preview .ham-split-opening [data-historical-layout="r3"] .ham-split-cover{object-fit:cover;object-position:center;display:block;width:100%;height:100%}
    #preview .ham-split-opening .ham-split-cover{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1}
    #preview .ham-split-opening :is(.ham-split-identity,.ham-split-heading,.ham-split-identity p){min-width:0;overflow-wrap:anywhere}
    @media (max-width:767px){
      body.hamonym-simple-public #preview.preview .ham-split-opening{grid-template-columns:minmax(0,1fr);margin:12px;gap:12px}
      body.hamonym-simple-public #preview.preview .ham-split-opening > [data-part="hero"] > .hero{position:relative!important;height:auto!important;aspect-ratio:var(--ham-hero-media-ratio,16/9)}
      body.hamonym-simple-public #preview.preview .ham-split-opening [data-hero-media="video"] .hero-embed{inset:0;width:100%;height:100%;transform:none}
      body.hamonym-simple-public #preview.preview.layout-panorama .ham-split-body .ham-desktop-content-columns{grid-template-columns:minmax(0,1fr)!important}
      body.hamonym-simple-public #preview.preview.layout-panorama .ham-split-body :is(.ham-desktop-story-column,.ham-desktop-donation-column){grid-column:1;grid-row:auto}
      body.hamonym-simple-public #preview:has(.ham-split-opening) :is(.ham-split-intro,.ham-split-body,[data-part="donationBox"]){box-sizing:border-box;min-width:0;max-width:100%}
    }
    #preview .ham-split-opening > *,#preview .ham-split-body .ham-desktop-content-columns > *{min-inline-size:0;max-inline-size:100%;box-sizing:border-box}
    #preview .ham-split-opening > [data-part="hero"]{position:relative;inline-size:auto!important;max-inline-size:100%!important;min-inline-size:0!important;inset:auto!important;transform:none!important;grid-column:1;grid-row:1}
    #preview .ham-split-opening > [data-part="hero"] > .hero{box-sizing:border-box;inline-size:100%!important;max-inline-size:100%!important;min-inline-size:0;inset:auto;transform:none}
    #preview .ham-split-intro{grid-template-columns:minmax(0,1fr)}
    #preview .ham-split-identity > div{flex:1;min-inline-size:0}
    #preview .ham-split-identity > img{max-inline-size:25%;position:static;transform:none}
    #preview .ham-split-cta{box-sizing:border-box;max-inline-size:100%;white-space:normal}
    #preview.desktop .ham-split-body{box-sizing:border-box;width:100%;padding-inline:20px!important}
    #preview.preview.desktop.layout-panorama .ham-split-body .ham-desktop-content-columns{direction:rtl;grid-template-columns:var(--ham-split-tracks)!important;gap:16px!important;padding-inline:0!important}
    /* The sidebar comes first in DOM order. Explicit rows prevent sparse placement from
       moving the following, right-hand story below the full height of the sidebar. */
    #preview.desktop .ham-split-body .ham-desktop-story-column{grid-column:1;grid-row:1}
    #preview.desktop .ham-split-body .ham-desktop-donation-column{grid-column:2;grid-row:1}
    #preview .ham-split-opening [data-part="hero"]{width:100%;min-width:0;margin:0!important;padding:0!important}
    #preview .ham-split-opening .hero{height:auto!important;min-height:0!important;aspect-ratio:var(--ham-hero-media-ratio,16/9);border-radius:12px;overflow:hidden;background-size:cover!important;background-repeat:no-repeat}
    #preview .ham-split-opening [data-hero-media="video"] .hero{background-size:contain!important}
    #preview .ham-split-opening .hero-video{object-fit:contain!important}
    #preview .ham-regular-summary{margin:10px 20px}
    #preview .ham-split-intro{min-width:0;padding:14px;border-radius:12px;background:#f5f9f7;display:grid;align-content:start;gap:10px}
    #preview .ham-split-intro .title-block{padding:0}
    #preview .ham-split-identity{display:flex;align-items:flex-start;gap:10px}
    #preview .ham-split-identity p{margin:0;color:#60736e}
    #preview .ham-split-intro [data-part]{min-width:0}
    #preview .ham-split-heading{margin:0;font-size:19px}
    #preview .ham-split-logo{width:70px;max-height:47px;object-fit:contain;flex:none}
    #preview .ham-split-summary{white-space:pre-line;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
    #preview .ham-split-cta{width:100%;min-width:0;overflow-wrap:anywhere;background:var(--primary);color:white;border:0;border-radius:8px;padding:9px}
     #preview.preview.mobile .ham-split-opening{grid-template-columns:minmax(0,1fr);margin:12px;gap:12px}
    #preview.desktop:has(.ham-split-opening) [data-part="donationBox"]{scroll-margin-top:90px}
  `],
  standalone: true,
  host: { '[attr.class]': 'hostClass', '[attr.data-hero-subtitle-wrap]': 'hostWrap', '[style]': 'hostStyle' },
  imports: [PublicAmbassadorPanelComponent, NgTemplateOutlet, BlockPartComponent, HeaderPartComponent, HeroPartComponent, CampaignInfoPartComponent, TitlePartComponent, StatsPartComponent, DonatePartComponent,
    CampaignNavPartComponent, StoryPartComponent, FooterPartComponent, StickyCtaComponent, CampaignShareComponent, DonationBoxComponent, RaceCardComponent,
    SponsorsComponent, ContentCollectionComponent, DonorsCollectionComponent, RewardTileComponent, RaceParticipantsComponent, CampaignMobileActionsComponent, SimpleDonationComponent],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-template #nodes let-list>@for (n of list; track n.t + ':' + n.id) {@switch (n.t) {
  @case ('part') {<ng-container *ngTemplateOutlet="part; context: { $implicit: n }" />}
  @case ('panel') {<div class="ham-panorama-tab-panel" [attr.data-ham-panorama-panel]="n.id" data-ham-view-mode="grid" [hidden]="panelHidden(n)">@if (n.view) {<div class="ham-view-switcher" [attr.data-ham-view-controls]="n.id"><strong>{{ tabName(n.id) }}</strong><div class="ham-view-buttons" role="group" aria-label="בחירת תצוגה"><button type="button" class="ham-view-active" data-ham-view="grid" aria-label="גריד" title="גריד" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg></button><button type="button" data-ham-view="list" aria-label="רשימה" title="רשימה" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 6h12M9 12h12M9 18h12"/><path d="M3 6h2M3 12h2M3 18h2"/></svg></button><button type="button" data-ham-view="carousel" aria-label="קרוסלה" title="קרוסלה" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="4" width="12" height="16" rx="2"/><path d="M2 7v10M22 7v10"/></svg></button></div></div>}@if (n.empty) {<p class="ham-panorama-empty">{{ n.empty }}</p>}<ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  @case ('mount') {<div [attr.class]="n.cls" [attr.style]="mountStyle(n)" [attr.data-shape]="n.data.shape" [attr.data-preset]="n.data.preset" [attr.data-text-tiles]="n.data.textTiles" [attr.data-text-icons]="n.data.textIcons" [attr.data-bold]="n.data.bold" [attr.data-glass]="n.data.glass" [attr.data-meter]="n.data.meter"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  @case ('mtabs') {<nav class="ham-mobile-tabs" role="tablist" [attr.style]="'--ham-tab-count: ' + layout.mobileTabs!.length + ';'">@for (t of layout.mobileTabs; track t.id) {<button type="button" [attr.data-ham-mobile-tab]="t.id" role="tab" [attr.aria-selected]="mobileCurrent(t) ? 'true' : 'false'">{{ t.name }}</button>}</nav>}
  @case ('mpanel') {<div class="ham-mobile-tab-panel" [attr.data-ham-mobile-panel]="n.id" [hidden]="mobileHidden(n)"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  @case ('participants') {<ham-race-participants />}
  @case ('ppanel') {<div class="ham-panorama-tab-panel" [attr.data-ham-panorama-panel]="n.id" [hidden]="panelHidden(n)"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  @case ('psection') {<section id="ham-race-public-participants"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></section>}
  @case ('actionbar') {@if (!archiveParts) {<div ham-campaign-mobile-actions class="ham-mobile-actionbar" aria-label="פעולות הקמפיין"></div>}}
  @case ('simple') {@if (!simpleMoved) {<section ham-simple-donation [moved]="simpleEnd ? moveSimple : undefined"></section>}}
  @case ('simpleEnd') {@if (simpleMoved) {<section ham-simple-donation></section>}}
  @case ('shortcut') {<button type="button" class="ham-rewards-discovery-link" [class.ham-archive-rewards-compact]="n.data['compactArchive'] === 'true'" [attr.style]="(n.style ?? '') + 'display:flex!important;'" data-ham-jump-rewards="1" aria-label="לצפייה בתשורות"><span aria-hidden="true">🎁</span><span>לצפייה בתשורות</span><span aria-hidden="true">←</span></button>}
  @default {@switch (n.tag) {
    @case ('aside') {<aside [attr.class]="n.cls"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></aside>}
    @case ('section') {<section [attr.class]="n.cls" [attr.style]="n.style" [attr.aria-label]="n.label"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></section>}
    @default {<div [attr.class]="n.cls" [attr.style]="n.style"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></div>}
  }}
}}</ng-template><ng-template #part let-n>@switch (n.id) {
  @case ('header') {<section ham-header-part></section>@if (ambassadorPanelAnchor === 'header') {<ng-container *ngTemplateOutlet="ambassadorPanel" />}}
  @case ('hero') {<section ham-hero-part [attr.data-historical-layout]="archiveParts && c['donate']?.['archiveHistorical'] === true ? ((c['donate']?.['archiveHistoricalR3'] === true || c['donate']?.['sharedHistoricalPresentation'] === true) ? 'r3' : 'r2') : null" [class.ham-archive-hero]="archiveParts">@if (archiveParts) {<span class="ham-archive-ended">הקמפיין הסתיים</span>}<ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></section>@if (ambassadorPanelAnchor === 'hero') {<ng-container *ngTemplateOutlet="ambassadorPanel" />}}
  @case ('campaignInfo') {<section ham-campaign-info-part></section>}
  @case ('title') {<section ham-title-part [cls]="n.cls" [attr.style]="n.style" [hidden]="!layout.splitHero && !n.cls.includes('ham-regular-summary') && storyHidden(n)"></section>}
  @case ('stats') {<section ham-stats-part [cls]="n.cls" [attr.style]="n.style"></section>}
  @case ('donationBox') {<section ham-block-part [part]="'donationBox'" [cls]="n.cls" [attr.style]="n.style">@if (donationBox) {<div ham-donation-box [donate]="donationBox"></div>}</section>}
  @case ('splitCta') {@if (!archiveParts && splitDonationAvailable) {<button class="ham-split-cta" type="button" (click)="focusSplitDonation()">תרמו עכשיו</button>}}
  @case ('donate') {<section ham-donate-part [cls]="n.cls" [attr.style]="n.style"></section>}
  @case ('share') {<section ham-block-part [part]="'share'" [cls]="n.cls" [attr.style]="n.style"><div ham-campaign-share [cfg]="c['share']" [strip]="layout.shareStrip"></div></section><ng-container *ngTemplateOutlet="ambassadorPanel" />}
  @case ('nav') {<section ham-campaign-nav-part [cls]="n.cls" [attr.style]="n.style"><ng-container *ngTemplateOutlet="nodes; context: { $implicit: n.children }" /></section>}
  @case ('story') {<section ham-story-part [attr.id]="archiveParts ? 'campaign-story' : null" [cls]="cls('story') + ' ' + n.cls" [attr.style]="n.style" [hidden]="storyHidden(n)"></section>}
  @case ('races') {<section ham-block-part [part]="'races'" [cls]="cls('races') + ' ' + n.cls" [attr.style]="n.style"><section ham-race-card></section></section>}
  @case ('donors') {<section ham-block-part [part]="'donors'" [cls]="cls('donors') + ' ' + n.cls" [attr.style]="n.style">@if (archiveParts && !donors.length) {<p class="ham-panorama-empty">רשימת התורמים אינה זמינה להצגה בתצוגה זו.</p>} @else {<div ham-donors-collection [items]="donors"></div>}@if (archiveParts) {@if (archiveSupporters; as supporters) {<p class="ham-panorama-empty">{{ supporters }} תומכים · מדד מצרפי מהמקור</p>}@if (donors.length) {<p class="ham-panorama-empty">{{ donors.length }} רשומות מהאתר המקורי</p>}}</section>}
  @case ('rewards') {<section ham-block-part [part]="'rewards'" [cls]="cls('rewards') + ' ' + n.cls" [attr.style]="n.style">@if (layout.sidebarRewards) {<section class="ham-sidebar-rewards-list" dir="rtl"><h2 class="ham-sidebar-rewards-title" [attr.style]="rewardsHeading">תשורות</h2><div class="ham-sidebar-reward-items">@for (r of rewardItems; track $index) {<article ham-reward-tile [item]="r" [cfg]="c['rewards']" [index]="$index" [live]="!archiveParts"></article>} @empty {<p class="ham-sidebar-rewards-empty">אין תשורות להצגה</p>}</div></section>} @else {<section ham-content-collection [kind]="'rewards'" [device]="device"></section>}</section>}
  @case ('sponsors') {<section ham-block-part [attr.id]="archiveParts ? 'campaign-sponsors' : null" [part]="'sponsors'" [cls]="cls('sponsors')">@if (sponsors) {<section ham-sponsors></section>}</section>}
  @case ('footer') {<section ham-footer-part></section>}
  @case ('sticky') {<div ham-sticky-cta></div>}
  @default {<section ham-block-part [part]="n.id" [cls]="cls(n.id) + ' ' + n.cls" [attr.style]="n.style"><section ham-content-collection [kind]="n.id" [device]="device"></section></section>}
}</ng-template>
<ng-template #ambassadorPanel>@if (actions?.ambassadorPanel?.(); as panel) {
    <app-public-ambassador-panel [ambassador]="panel.ambassador" [campaignUrl]="panel.campaignUrl" [showAmounts]="panel.showAmounts" [animated]="animateAmbassadorMeter" [design]="ambassadorStatsDesign" [campaignStats]="ambassadorStatsVisibility" [editAction]="panel.edit" [style.--fundraising-accent]="panel.accent" />
  }</ng-template>
@if (ambassadorPanelAnchor === 'top') {<ng-container *ngTemplateOutlet="ambassadorPanel" />}
<ng-container *ngTemplateOutlet="nodes; context: { $implicit: layout.top }" />`
})
export class PublicPageComponent implements OnDestroy {
  get ambassadorPanelAnchor(): 'share' | 'hero' | 'header' | 'top' | null {
    if (!this.actions?.ambassadorPanel?.()) return null;
    const has = (nodes: PageNode[], id: string): boolean =>
      nodes.some(node => (node.t === 'part' && node.id === id) || has(node.children ?? [], id));
    return has(this.layout.top, 'share') ? 'share'
      : has(this.layout.top, 'hero') ? 'hero'
      : has(this.layout.top, 'header') ? 'header' : 'top';
  }

  readonly archiveParts = inject(ARCHIVE_READ_ONLY, { optional: true });
  readonly actions = this.archiveParts ? null : inject(STUDIO_PUBLIC_ACTIONS, { optional: true });
  private readonly parts = inject(PublicPartsService);
  private readonly blocks = inject(CollectionBlocksService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private campaign!: CardData;
  c!: CardData;
  device = '';
  get ambassadorStatsVisibility() {
    return resolveStatsVisibility(this.c['stats'] ?? {}, this.device === 'desktop' ? 'desktop' : 'mobile');
  }
  get ambassadorStatsDesign() {
    const stats = this.c['stats'] ?? {};
    const device = this.device === 'desktop' ? 'desktop' : 'mobile';
    return hasStatsPresentation(stats, device) ? resolveStatsDesign(stats, device, this.campaign['management']?.heroStatsCard) : undefined;
  }
  get animateAmbassadorMeter(): boolean {
    return fundraisingStyle(this.c['stats'] ?? {}, this.device === 'desktop' ? 'desktop' : 'mobile') === 'animated';
  }
  race = false;
  /** The blocks after the donors, in the markup's order. */
  readonly lastKinds: ContentKind[] = ['updates', 'rewards', 'comments'];
  donors: CardData[] = [];
  get archiveSupporters(): string | null {
    const supporters = this.c['stats']?.['archiveMetrics']?.values?.find((metric: {key: string}) => metric.key === 'supporters');
    return supporters && /^\d{1,12}$/.test(supporters.value) ? Number(supporters.value).toLocaleString('he-IL') : null;
  }
  /** The donation box's settings for this device, or null when the box is off (an empty section, as before). */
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

  get splitDonationAvailable(): boolean {
    const end = this.parts.campaign['content'].campaignInfo?.endAt;
    return !end || !Number.isFinite(Date.parse(end)) || Date.parse(end) > Date.now();
  }

  focusSplitDonation(): void {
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

  ngOnDestroy(): void { if (this.parts.page === this) this.parts.page = null; }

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
        mobileTab:()=>'story', setMobileTab:()=>{}, rewardTiles:false, sponsors:this.sponsors, sticky:false,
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
    this.sponsorsBlock = sponsorsShown(campaign as never) && (!!this.c['sponsors'] || !!this.archiveParts?.sharedPublicHost);
    const pendingSponsors = this.archiveParts?.sharedPublicHost &&
      campaign['management']?.modules?.sponsors?.['pending'] === true;
    this.sponsorsBlock = this.sponsorsBlock || !!pendingSponsors;
    this.sponsors = this.sponsorsBlock;
    this.sticky = !!campaign['visible'].donate && !!this.c['donate'].sticky && this.device === 'mobile';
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
    this.layout = parts.layout = pageLayout({
      campaign, device: this.device, privateArchive: !!this.archiveParts?.sharedPublicHost, allowed: id => parts.deviceAllowed(id) && (!this.archiveParts?.sharedPublicHost ||
        !['donate','sticky','races'].includes(id)), order: parts.order(),
      tab: () => parts.panoramaTab(), setTab: id => parts.setPanoramaTab(id), design: () => parts.cardDesign(),
      mobileTab: () => parts.mobileTab(), setMobileTab: id => parts.setMobileTab(id), rewardTiles: this.rewardTiles(),
      sponsors: this.sponsorsBlock, sticky: this.sticky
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
    const box = body.querySelector<HTMLElement>(':scope > [data-part="donationBox"]');
    const regular = body.querySelector<HTMLElement>(':scope > [data-part="donate"]');
    if (regular) {
      const shown = Array.from(body.children).filter(el => (el as HTMLElement).dataset['part'] && (el === regular || getComputedStyle(el).display !== 'none'));
      const adjacent = !!box && shown.indexOf(box) >= 0 && shown.indexOf(regular) === shown.indexOf(box) + 1;
      this.donates?.find(d => d.element === regular)?.setDuplicate(adjacent);
    }
    const sticky = this.sticky_;
    if (sticky?.element.isConnected && p.contains(sticky.element)) {
      const viewport = p.getBoundingClientRect();
      const regularButton = regular && !regular.classList.contains('donate-duplicate') ? regular.querySelector('.donate-button') : null;
      const candidates = [box?.querySelector('.donation-continue'), regularButton];
      const visible = candidates.some(btn => {
        if (!btn || !btn.getClientRects().length) return false;
        const rect = btn.getBoundingClientRect();
        return rect.bottom > viewport.top + 8 && rect.top < viewport.bottom - 8;
      });
      sticky.setHidden(visible);
    }
  }

  /** The page's nodes are in `#preview` (the core, after its subtitle fit and the cart): what measures the page. */
  attached(): void { this.boxes?.forEach(box => box.attached()); }

  /** The rewards block shows a tile: a reward that its toolbar's search keeps (old finalizer: `.hc-content-collection .reward-tile`). */
  private rewardTiles(): boolean {
    const query = this.blocks.content.rewards.search.trim().toLocaleLowerCase('he');
    return this.rewardItems.some(item => contentMatches(item, query));
  }

  /** A block's extra classes (a menu-only block on a phone). */
  cls(id: string): string { return this.parts.contentPartClass(id); }
  tabName(id: string): string { return id === 'sponsors' ? 'נותני חסות' : id; }
}

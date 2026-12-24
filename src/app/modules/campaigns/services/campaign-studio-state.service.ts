import {campaignBodyRoot,withCampaignBodyRoot} from '../utils/campaign-body-root';
import type { StatsVisualLayout } from '../utils/stats-visual-layout';
import { Injectable, signal } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { TextStyle, CtaConfig } from '../../../shared/models/text-style.model';
export { TextStyle, CtaConfig, TextAlign, TextFontSize, TextPosition } from '../../../shared/models/text-style.model';
import { SurfaceStyle, ButtonStyle, ProgressStyle } from '../../../shared/models/style-role.model';
export { SurfaceStyle, ButtonStyle, ProgressStyle } from '../../../shared/models/style-role.model';
import { DonationAmountButtonPreset } from '../utils/donation-amount-button-presets';
export { DonationAmountButtonPreset } from '../utils/donation-amount-button-presets';
import { CampaignStyleId, StyleColorField, OpeningComposition, SectionPresentation, PresentableSection, resolveTheme } from '../builder/styles/campaign-styles';
import type { CampaignTemplate, TemplatePalette } from '../builder/templates/campaign-templates';
import { isUntouchedStarter, mergePaletteTheme, reorderForTemplate } from '../builder/templates/template-switch';
import type { CampaignTypography } from '../utils/campaign-fonts';
import type { AmountButtonsStyle } from '../utils/amount-buttons';
import { CampaignContentI18n, ContentLang, ContentView, canonicalDraft, contentLanguageOf, copyBlockTranslations, keepHebrewAsEnglish, projectToLanguage, syncContentView, withEnglishPublished } from '../utils/content-i18n';
export { CampaignStyleId, StyleColorField, OpeningComposition, SectionPresentation, PresentableSection, CAMPAIGN_STYLES, CampaignStyleDefinition } from '../builder/styles/campaign-styles';

export type CampaignFundingType =
  | 'all-or-nothing'
  | 'flexible'
  | 'recurring'
  | 'matching';

export type CampaignLifecycle = 'one-time' | 'ongoing';

// Single source of truth for funding-type display text — was independently
// duplicated in campaign-type-step, campaign-preview, campaigns-page and
// campaign-publish-step, and had already drifted (campaign-preview showed
// 'recurring' as "מנוי חוזר" while everywhere else said "הוראות קבע").
export const FUNDING_TYPE_LABELS: Record<CampaignFundingType, string> = {
  'all-or-nothing': 'הכל או כלום',
  'flexible':       'גיוס גמיש',
  'recurring':      'הוראות קבע',
  'matching':       "מאצ'ינג",
};

// See CAMPAIGN_PRESETS_VISION.md §5 — a fixed, deliberately short list.
// A new value is added only for a recurring workflow that configuring
// 'general' can't already deliver, not per customer request.
export type PresetId = 'general' | 'donation' | 'race';

export type HeroType = 'image' | 'video';
export type HeroLayout = 'title-subtitle' | 'title-only' | 'title-cta' | 'custom';


export type BlockType =
  | 'rich-text'
  | 'image'
  | 'video'
  | 'gallery'
  | 'split'
  | 'cta'
  | 'divider'
  | 'container'
  | 'stats'
  | 'donation-widget'
  // Positional marker only — Hero's actual content (title/subtitle/cover
  // image/CTA/logo/...) still lives on CampaignDraft, edited in the "פרטי
  // בסיס" step. A 'hero' block just says "render Hero at this tree
  // position," giving it full access to ordinary block ordering/containers.
  // Nothing adds one automatically — its absence means Hero keeps rendering
  // via the older fixed-slot outlets. See DECISIONS.md (2026-07-17).
  | 'hero'
  // Each tab IS a regular 'container' block — TabsBlockData.childBlockIds
  // points at N container blocks (same shape ContainerBlockData already
  // uses), rendered as a clickable header bar + only-the-active-one's
  // content instead of a container's "show everything." This reuses the
  // entire existing child-management surface (add/remove/reorder/edit-any-
  // block-type-inside) — see TabsBlockData below and DECISIONS.md
  // (2026-07-17).
  | 'tabs'
  // Same architecture as 'tabs' — each panel IS a regular 'container' block
  // (AccordionBlockData shares TabsBlockData's exact shape on purpose), just
  // rendered as a vertically-stacked, independently expand/collapse list
  // instead of a header-bar-plus-one-active-child. Because the shapes are
  // identical, converting a block between 'tabs' and 'accordion' is just
  // swapping its `type` — no data migration. See DECISIONS.md (2026-07-19).
  | 'accordion'
  // 'rewards' = the Page Builder block that renders the Offerings section.
  // Legacy persisted value — do NOT rename to 'offerings' without a data
  // migration. It's already stored literally as JSON in every existing
  // campaign's `blocks` column; renaming here alone would silently stop
  // that section rendering on every already-published campaign.
  // See DECISIONS.md (2026-07-15).
  | 'rewards'
  | 'sponsors'
  | 'ambassadors'
  | 'donors'
  | 'updates'
  // Social-share buttons (copy link/email/X/Facebook/WhatsApp) — content is
  // always derived from the campaign's own title/slug, nothing to store per
  // instance. Opt-in only: nothing adds one automatically, the manager adds
  // it (and positions it) like any other block. See DECISIONS.md (2026-07-19).
  | 'share'
  // Public comment thread — any site visitor can post (name + email, no
  // login required) and read chronologically, with a simple content search.
  // Comments themselves live in the backend `campaign_comments` table, keyed
  // by campaign slug, not in this block's own `data` — same reasoning as
  // Sponsors/Ambassadors ("view config only").
  | 'comments'
  // Partner-only block types (Phase 3 — Page Builder Owner Context). See
  // owner-registry.ts's SECTION_REGISTRY — these are never available for
  // ownerType 'campaign', so their existence has zero effect on any
  // existing campaign.
  | 'coupons'
  | 'map'
  | 'opening-hours'
  // Display-only blocks (Phase 1, 2026-11-09): a countdown to an absolute
  // moment, and a promotional badge. Neither touches amounts or charges.
  | 'countdown'
  | 'badge'
  | 'progress'
  | 'contact'
  | 'navigation';

export type StatKey =
  | 'target' | 'raised' | 'percent' | 'supporters'
  | 'start_date' | 'end_date' | 'days_remaining' | 'ambassadors';

export interface StatItem {
  // Absent keeps the existing label; false hides only its visual text.
  showLabel?: boolean;
  // The manager's own label (e.g. "נמכרו", "מנויים"); unset = the default for the key.
  label?: string;
  textStyles?: Partial<Record<StatsTextRole, Partial<TextStyle>>>;
  size?: import('../utils/stats-visual-layout').StatCardSize;
  key:     StatKey;
  visible: boolean;
  order:   number;
}

// Typography Phase A (2026-10) -- per-block Text Roles (Option A: a
// Partial<TextStyle> keyed by role name, living on the block's own data,
// NOT a centralized layout.textStyles map -- rich-text/cta/stats/
// donation-widget are genuinely repeatable block types, so a type-keyed
// map would collide across multiple instances of the same type). Every
// property resolves independently (color/fontSize/fontWeight/fontFamily/
// align) via resolveTextRole()/resolveRoleColor() (text-role-resolver.ts):
// Section override (here) > Theme (gated) > Style/legacy default. Absent
// key = today's exact behavior, unchanged -- see each role's own resolver
// call site in campaign-preview.component.ts for its legacy defaults.
export type StatsTextRole = 'sectionTitle' | 'value' | 'label';
export type DonorsTextRole = 'sectionTitle' | 'donorName' | 'donorAmount' | 'donorMeta';
export type AmbassadorsTextRole = 'sectionTitle' | 'ambassadorName' | 'raisedAmount' | 'donorCount' | 'secondaryMeta';

// Universal Local Styling Phase B1 (2026-10) -- the non-text sibling role
// families, same Partial<...>-keyed-by-role-name shape as the TextRole
// families above. See text-role-resolver.ts's own doc comment for the
// resolution chain (color properties reuse resolveRoleColor() as-is;
// borderRadius resolves against the Campaign Style's existing generic
// cards.radius/buttons.radius tokens, never a new per-component token).
// amountLabel / frequencyLabel / ctaText (2026-11-08): the amount buttons, the
// one-time/monthly toggle and the donate button's own text.
export type DonationTextRole    = 'sectionTitle' | 'subtitle' | 'secondaryMeta' | 'totalSum' | 'amountLabel' | 'frequencyLabel' | 'ctaText';
export type DonationButtonRole  = 'amountButton' | 'amountButtonSelected' | 'cta';
export type DonationSurfaceRole = 'container';
export type AmbassadorsSurfaceRole = 'card';
export type AmbassadorsButtonRole  = 'viewButton';
export type StatsProgressRole = 'ring';
export type CtaButtonRole = 'main';

export interface StatsBlockData {
  visualLayout?: StatsVisualLayout;
  items:           StatItem[];
  style:           'cards' | 'inline';
  size:            'sm' | 'md' | 'lg';
  iconColor:       string;
  backgroundColor: string;
  borderColor:     string;
  borderRadius:    number;
  // Section text override (2026-10-06, "Style → Theme → Section override"
  // model) -- the block's own heading ("גויס עד כה"), falling back to
  // theme.secondaryColor. Undefined = today's behavior, unchanged. See
  // sectionTitleColor()'s own doc comment in campaign-preview.component.ts
  // for why this one specifically needs a legacy-equality guard that
  // Donate/Donors' own titleColor fallback doesn't.
  // Kept as a permanent read-side alias once textStyles.sectionTitle
  // exists (Phase A) -- never migrated/rewritten, just superseded by the
  // new key when both are present.
  titleColor?:     string;
  textStyles?:     Partial<Record<StatsTextRole, Partial<TextStyle>>>;
  // Phase B1 (2026-10) -- the fundraising ring's track/fill. The ring was
  // pure hardcoded CSS before this (zero theme connection); fillColor is
  // gated against secondaryColor like every other "amount-adjacent" role,
  // trackColor stays a pure legacy literal (no sensible theme mapping).
  progressStyles?: Partial<Record<StatsProgressRole, Partial<ProgressStyle>>>;
}

export interface DonorFieldsConfig {
  showAddress:    boolean;
  showPostalCode: boolean;
  showIdNumber:   boolean;
}

export const DEFAULT_DONOR_FIELDS: DonorFieldsConfig = {
  showAddress:    true,
  showPostalCode: false,
  showIdNumber:   false,
};

export interface DonationWidgetBlockData {
  progress?:import('../utils/campaign-composition').ProgressConfig & {visible?:boolean};
  presentation?: { padding?: number; gap?: number; align?: 'start' | 'center' | 'end'; subtitlePosition?: 'top' | 'bottom' };

  title:            string;
  subtitle:         string;
  ctaLabel:         string;
  ctaIcon:          string;
  ctaColor:         string;
  showSecurityBadge: boolean;
  showPaymentLogos: boolean;
  paymentLogos:     string[];
  // Section text override (2026-10-06, "Style → Theme → Section override"
  // model) -- the card's own title, falling back to theme.secondaryColor
  // (the same value its CSS already defaulted to via var(--hm-secondary),
  // so this is a pure additive override with no legacy-preservation gate
  // needed -- unlike StatsBlockData.titleColor).
  titleColor?:      string;
  // Phase B1 (2026-10) -- Universal Local Styling, Donation proof. Roles
  // map onto the REAL elements in .hm-donate's own markup (not the Stats
  // ring/numbers, a separate block -- see the Phase B1 report for why
  // "Donation progress" was implemented on Stats instead of invented
  // here). buttonStyles.cta.background aliases the existing ctaColor
  // field above rather than duplicating it.
  textStyles?:    Partial<Record<DonationTextRole, Partial<TextStyle>>>;
  surfaceStyles?: Partial<Record<DonationSurfaceRole, Partial<SurfaceStyle>>>;
  buttonStyles?:  Partial<Record<DonationButtonRole, Partial<ButtonStyle>>>;
  // Donation Amount Button Presets (2026-10) -- a closed set of visual
  // personalities for the amount-preset buttons specifically (NOT the main
  // donate CTA, see buttonStyles.cta above -- that stays independent).
  // undefined = "לפי הסגנון" = today's exact legacy/composition-driven
  // rendering, never silently migrated. The preset NAME is the only thing
  // persisted -- see donation-amount-button-presets.ts for the resolved
  // token catalog, looked up at render/edit time so refining a preset's
  // pixel values never needs a data migration. Sits BELOW buttonStyles.
  // amountButton/amountButtonSelected in precedence -- an explicit B1
  // property override still wins per-property over the preset.
  amountButtonPreset?: DonationAmountButtonPreset;
}

export interface RichTextBlockData {
  paragraphSpacing?:number;
  showTitle?: boolean; // Absent preserves existing headings; hiding retains label.
  content:     string;
  lineHeight?: number; // default 1.6
  // Style for the block's own `label`, when rendered on the page as
  // .section-heading (rich-text/video/gallery — see campaign-preview
  // .component.html). Undefined = today's fixed look (primaryColor, fixed
  // size/weight) — unchanged for existing blocks. See DECISIONS.md
  // (2026-07-31).
  headingStyle?: TextStyle;
  bodyStyle?: Partial<TextStyle>;
}

export interface DividerBlockData {
  height:    number;  // spacer height in px, default 24
  showLine:  boolean; // show visible divider line
  lineColor: string;  // line color, default '#e2e8f0'
}

export interface DonorsBlockData {
  design?:import('../utils/listing-design').ListingDesign;
  viewMode: 'grid' | 'list';
  // Section text override (2026-10-06, "Style → Theme → Section override"
  // model) -- the section's own "התורמים שלנו" title, falling back to
  // theme.secondaryColor (same value its existing [style.color]="primaryColor
  // (draft)" binding already resolves to, so this is additive, no
  // legacy-preservation gate needed -- unlike StatsBlockData.titleColor).
  // Permanent read-side alias, same as StatsBlockData.titleColor above.
  titleColor?: string;
  textStyles?: Partial<Record<DonorsTextRole, Partial<TextStyle>>>;
}

export interface ShareBlockData {
  platforms: {
    link:     boolean;
    email:    boolean;
    x:        boolean;
    facebook: boolean;
    whatsapp: boolean;
  };
}

// Block-level view configs — content lives at draft root level
export interface SponsorsBlockData    { /* view config only */ }
export interface AmbassadorsBlockData {
  design?:import('../utils/listing-design').ListingDesign;
  joinCta?:import('../utils/listing-design').JoinCtaDesign;
  // Typography Phase A (2026-10) -- no pre-existing titleColor field here
  // (this interface was previously completely empty), so there is no
  // legacy alias to preserve -- a fresh textStyles-only role set.
  textStyles?: Partial<Record<AmbassadorsTextRole, Partial<TextStyle>>>;
  // Phase B1 (2026-10) -- Universal Local Styling, Ambassadors proof. Fixes
  // the real non-text Cards/List divergence the audit found: both
  // presentations' card/row surface and "view ambassador" button now
  // resolve through the SAME role instead of each hardcoding its own
  // (different) literal. Avatar SIZE stays presentation-local CSS --
  // that's a legitimate layout difference, not a style identity.
  surfaceStyles?: Partial<Record<AmbassadorsSurfaceRole, Partial<SurfaceStyle>>>;
  buttonStyles?:  Partial<Record<AmbassadorsButtonRole, Partial<ButtonStyle>>>;
}
// View config only: the comments themselves belong to the campaign (backend
// campaign_comments), never to this block. Every field is optional; unset =
// the default look (utils/comments-design.ts). title/description are campaign
// content (translatable per language).
export type CommentsTextRole = 'sectionTitle' | 'subtitle' | 'commentAuthor' | 'commentBody';
export interface CommentsBlockData {
  title?: string;
  description?: string;
  style?: 'cards' | 'list' | 'carousel';
  columns?: 1 | 2;
  initialCount?: number;
  showAvatar?: boolean;
  showDates?: boolean;
  showSearch?: boolean;
  align?: 'start' | 'center';
  formPosition?: 'top' | 'bottom';
  accentColor?: string;
  gap?: number;
  padding?: number;
  surfaceStyles?: { section?: SurfaceStyle; card?: SurfaceStyle };
  textStyles?: Partial<Record<CommentsTextRole, Partial<TextStyle>>>;
}
export interface UpdatesBlockData {
  viewMode: 'slider' | 'list';
}

export interface ImageBlockData {
  url: string;
  caption?: string;
  // Undefined/100 = full-bleed across the whole block (today's only
  // behavior, unchanged for existing images). Below 100, the image shrinks
  // and `align` decides where it sits in the remaining space.
  widthPercent?: number;
  align?: 'right' | 'center' | 'left';
  // Independent of widthPercent — undefined/0 means natural height (the
  // image's own aspect ratio, today's only behavior). Once set, the image
  // is cropped (object-fit: cover) to this exact height regardless of
  // widthPercent, so width and height become two independently-adjustable
  // dimensions instead of widthPercent always scaling both together via
  // the browser's default aspect-ratio preservation. See DECISIONS.md
  // (2026-07-31).
  heightPx?: number;
}

export interface VideoBlockData {
  url: string;
  caption?: string;
}

export interface GalleryBlockData {
  items:       { url: string; caption?: string }[];
  // 'slider' = the scrolling strip, 'grid'; 'slideshow' = one image at a time
  // (autoPlay, intervalSeconds, transition apply to it only).
  style:       'slider' | 'grid' | 'slideshow';
  aspectRatio: '16:9' | '4:3' | '1:1' | '3:2';
  showCaptions: boolean;
  showDots:    boolean;
  showArrows:  boolean;
  autoPlay:    boolean;
  intervalSeconds?: number;
  transition?: 'slide' | 'fade';
}

// A countdown to an absolute moment (ISO 8601 UTC, e.g. 2026-12-31T22:00:00.000Z),
// so every visitor counts to the same instant whatever their time zone.
export interface CountdownBlockData {
  targetAt: string | null;
  title?: string;
  expiredText?: string;
  hideWhenExpired?: boolean;
  showSeconds?: boolean;
  style?: 'boxes' | 'inline';
  align?: 'start' | 'center';
  accentColor?: string;
  surfaceStyles?: { section?: SurfaceStyle; unit?: SurfaceStyle };
  textStyles?: Partial<Record<'sectionTitle' | 'value' | 'label', Partial<TextStyle>>>;
}

// A promotional badge ("כל תרומה מוכפלת ×2"). Display only: it never changes
// an amount, a charge or a report.
export interface BadgeBlockData {
  text: string;
  subtext?: string;
  imageUrl?: string | null;
  shape?: 'pill' | 'ribbon' | 'card';
  size?: 'sm' | 'md' | 'lg';
  align?: 'start' | 'center' | 'end';
  background?: string;
  textColor?: string;
  borderColor?: string;
}

export interface SplitBlockData {
  leftBlockId:  string | null;
  rightBlockId: string | null;
  leftPercent:  number; // 20–80, default 50
}

export interface ContainerBlockData {
  bodyRole?: 'root'|'columns'|'main'|'rail'|'magazine';
  childBlockIds:       string[];
  backgroundColor:     string;
  borderColor:         string;
  // Undefined = 1.5 (today's old hardcoded value, unchanged for existing
  // containers). 0 = no border regardless of borderColor.
  borderWidth?:        number;
  borderRadius?:       number; // px, default 0 — square corners unchanged
  backgroundImageUrl:  string;
  padding:             number;
  gap:                 number;
  direction?:          'row' | 'column';
  splitPercent?:       number; // 20–80, only used when direction='row'
  // A line drawn BETWEEN children (not around the whole frame) — e.g. a
  // table-style cell divider. Empty/undefined = none. Independent of
  // borderColor/borderWidth (the frame's own outer border).
  childDividerColor?:  string;
  childDividerWidth?:  number; // default 1
  // Only meaningful for a TOP-LEVEL container when layoutMode is
  // 'sidebar-right'/'sidebar-left' — designates this container's children as
  // the sticky full-height rail ('sidebar') or as the entire main column,
  // Hero included via a 'hero' block among its children ('main'), instead of
  // rendering inline in the normal block flow. See
  // campaign-preview.component.ts sidebarBlocks()/mainColumnBlocks() and
  // DECISIONS.md (2026-07-17).
  railZone?:           'sidebar' | 'main';
  // Only meaningful when this container is a child of an 'accordion' block
  // (i.e. IS a panel) — whether the panel starts expanded, and an optional
  // icon shown in its header. The panel's header TEXT is just the block's
  // own `label`, same as a tab's title — no separate field needed for that.
  panelDefaultOpen?:   boolean;
  panelIcon?:          string;
}

export interface CtaBlockData {
  title: string;
  text: string;
  backgroundColor: string;
  textStyle: TextStyle;
  ctaConfig: CtaConfig;
  // 'register' only relevant when the campaign has Registration Options (a
  // race/event campaign). 'link' opens an arbitrary external URL — the only
  // option that makes sense for a Partner page (no donation/registration
  // flow of its own), also usable on a campaign CTA that should point
  // off-site (e.g. the partner's own website). Defaults to 'donate' so
  // existing campaigns are unaffected.
  ctaAction: 'donate' | 'register' | 'link';
  // Only used when ctaAction === 'link'.
  linkUrl?: string;
  // Vertical padding (px) — controls how much height the whole block takes.
  // Gap between title/text/button scales proportionally with it in the
  // renderer, so there's one simple control instead of two technical ones.
  // Undefined on older blocks falls back to 32 (the original fixed value).
  blockHeight?: number;
  // Phase B1 (2026-10) -- Universal Local Styling, CTA proof (repeatable-
  // block instance isolation). Button chrome only -- `textStyle` above
  // already covers typography and is left untouched (still edited via the
  // existing TextStyleEditorComponent, not migrated to the role-map shape
  // in this phase). `buttonStyles.main.background` aliases `ctaConfig.
  // color` rather than duplicating it; textColor/borderRadius are new
  // (previously pure hardcoded CSS).
  buttonStyles?: Partial<Record<CtaButtonRole, Partial<ButtonStyle>>>;
}

// childBlockIds — same shape as ContainerBlockData on purpose: each entry is
// a real 'container' block (one per tab), so the entire existing child-
// management surface (add/remove/reorder/edit-any-block-type-inside) works
// unchanged. accentColor: '' = fall back to the campaign's theme color at
// render time. See DECISIONS.md (2026-07-17).
export interface TabsBlockData {
  childBlockIds: string[];
  styleVariant:  'underline' | 'pills' | 'boxed';
  accentColor:   string;
  // 'same' (or undefined) = render as this block's own `type` on every
  // device. 'tabs'/'accordion' overrides the layout on mobile only — e.g. a
  // block whose type is 'tabs' can still show as panels on small screens.
  // Desktop always renders as `type`, regardless of this field.
  mobileLayout?: 'same' | 'tabs' | 'accordion';
  // Advanced design (2026-08-04) — all optional, each falls back to the
  // chosen styleVariant's own built-in look when unset. Scoped to 'tabs'
  // only (not threaded into AccordionBlockData) — panels render every child
  // expanded/stacked, so a per-tab label/background color and a border
  // around "the content" don't map onto that layout the same way.
  labelColor?:         string;  // tab label text color (inactive state; active still follows accentColor)
  tabBgColor?:         string;  // background color of each tab button itself
  contentBorder?:      boolean; // show a border around the active tab's content panel
  contentBorderStyle?: 'solid' | 'dashed';
  contentBorderColor?: string;
}

// Deliberately the exact same shape as TabsBlockData (see BlockType's
// 'accordion' doc comment) — converting a block between the two types is
// just swapping `type`, no data transformation needed.
export interface AccordionBlockData {
  childBlockIds: string[];
  styleVariant:  'underline' | 'pills' | 'boxed';
  accentColor:   string;
  mobileLayout?: 'same' | 'tabs' | 'accordion';
}

export interface CouponsBlockData {
  code:           string;
  discountLabel:  string;   // free text, e.g. "10% הנחה" — no fixed discount model imposed
  description:    string;
  expiresAt:      string | null; // ISO date, null = no expiry
}

export interface MapBlockData {
  address: string;
  lat:     number | null;
  lng:     number | null;
  zoom:    number; // default 14
}

export interface OpeningHoursBlockData {
  days: { label: string; hours: string; closed: boolean }[];
}

export type BlockData =
  | import('../utils/campaign-composition').NavigationConfig
  | import('../utils/campaign-composition').ProgressConfig
  | import('../utils/campaign-composition').ContactConfig
  | RichTextBlockData
  | ImageBlockData
  | VideoBlockData
  | GalleryBlockData
  | SplitBlockData
  | ContainerBlockData
  | TabsBlockData
  | AccordionBlockData
  | StatsBlockData
  | DonationWidgetBlockData
  | CtaBlockData
  | DividerBlockData
  | DonorsBlockData
  | SponsorsBlockData
  | AmbassadorsBlockData
  | UpdatesBlockData
  | ShareBlockData
  | CommentsBlockData
  | CountdownBlockData
  | BadgeBlockData
  | CouponsBlockData
  | MapBlockData
  | OpeningHoursBlockData
  | Record<string, never>;

export interface CampaignBlock {
  sectionStyle?:Partial<SurfaceStyle>; cardStyle?:Partial<SurfaceStyle>;
  effect?:import('../utils/studio-section-style').SectionEffect;

  placement?: 'below-header';
  responsive?: Partial<Record<'desktop' | 'mobile', import('../utils/campaign-composition').DeviceComposition>>;
  id: string;
  type: BlockType;
  order: number;
  visible: boolean;
  label: string;
  spacingTop:    number;
  spacingBottom: number;
  data: BlockData;
  // AI Website Import (2026-07-31) — set only on medium-confidence blocks
  // created by the partner-import-mapper; absent everywhere else (every
  // other block-creation path is unaffected). Cleared by the "סמן כנבדק"
  // action once the manager has looked at it — see
  // campaign-page-builder-step's block-list header.
  importReview?: { needsReview: boolean; confidence: number; sourceId: string };
  // Component removal policy (2026-11-09): set only on blocks the manager added
  // (add, drop from the catalog, duplicate). Template, import and every block
  // saved before this have none and are show/hide only — see canRemoveBlock().
  userAdded?: true;
}

// Offering = a donation perk/gift (formerly "Reward"). Race/event participant
// categories used to live here too (`type: 'registration'`) but were pulled
// out into their own first-class model — see RegistrationOption below and
// DECISIONS.md (2026-07-16). Offering is a pure gift concept again.
export interface Offering {
  id: string;
  title: string;
  description: string;
  minimumAmount: number;
  stock: number | null;
  imageUrl: string | null;
  featured?: boolean;
}

// Registration Option = an admin-defined participant category/price tier for
// a race/event campaign (e.g. "10 ק"מ VIP", "תורם כבוד - מבוגר"). Not an
// Offering — a race category is not a gift a donor receives, it's who's
// participating and what they're paying. What the concept is CALLED is
// itself configurable per campaign (see CampaignDraft.registrationFieldLabel)
// since "route"/"tier"/"ticket" all fit different customers. Lives in its
// own `registration_options` table server-side, not an opaque JSON blob —
// see DECISIONS.md (2026-07-16).
export interface RegistrationOption {
  id: string;
  // Stable identity across saves (the server re-creates options, so `id` changes);
  // English translations attach to it (D-45).
  uid?: string;
  key: string;
  title: string;
  description: string;
  price: number;
}

export interface CampaignSponsor {
  id: string;
  name: string;
  logoUrl: string | null;
  link: string | null;
}

export interface CampaignAmbassador {
  id:              string;
  fullName:        string;
  phone:           string | null;
  email:           string | null;
  goalAmount:      number | null;
  personalMessage: string;
  slug:            string;
}

export interface CampaignUpdate {
  id:          string;
  title:       string;
  date:        string;  // ISO yyyy-mm-dd
  description: string;
  mediaType:   'image' | 'video' | 'none';
  mediaUrl:    string;
  linkUrl:     string;
  linkLabel:   string;
  // Optional — added for the Campaign Management Dashboard's Updates area
  // (docs/CAMPAIGN_UPDATES_UX_SPEC.md §5). Absent/undefined on any update
  // created via the Builder's own updates step (which has no draft concept)
  // — always treat a missing status as 'published' for backward
  // compatibility, never as a reason to hide an existing real update.
  status?: 'draft' | 'published';
}

// rewardsBg/rewardCardBorder/rewardCardBorderActive: legacy persisted keys
// (stored as-is inside every campaign's `layout` JSON) — do NOT rename
// without a data migration. See DECISIONS.md (2026-07-15).
export interface CampaignTheme {
  primaryColor:          string;  // --hm-primary
  secondaryColor:        string;  // --hm-secondary
  accentColor:           string;  // --hm-accent
  bodyTextColor:         string;  // --hm-body
  logoBg:                string;  // --hm-logo-bg
  logoBorderColor?:      string;  // --hm-logo-border-color
  logoBorderStyle?:      'solid' | 'dashed'; // --hm-logo-border-style
  logoBorderWidth?:      number;  // --hm-logo-border-width (px)
  topStripBg:            string;  // --hm-top-strip-bg
  rewardsBg:             string;  // --hm-rewards-bg
  rewardCardBorder:      string;  // --hm-reward-border
  rewardCardBorderActive:string;  // --hm-reward-border-active
  rewardTitleColor?:     string;  // --hm-reward-title — optional; falls back to each card layout's own default color in CSS when unset
  rewardDescColor?:      string;  // --hm-reward-desc — optional; same fallback behavior
  rewardButtonColor?:    string;  // --hm-reward-button — optional; the "לבחירה" button's background
  lineColor:             string;  // --line
}

export type LayoutMode =
  | 'standard'
  | 'sidebar-right'
  | 'sidebar-left'
  | 'magazine';

// Campaign Location (2026-09-29) — see CampaignLayout.campaignLocation's own
// doc comment. `type` is the structured axis a future Discover filter can
// group by directly (nationwide/region/online/international/custom)
// without parsing arbitrary text. `label` is always the exact text shown in
// the Hero chip; for 'nationwide'/'online'/'international' it's a fixed
// canned string the UI sets automatically, for 'region'/'custom' the
// manager types it. `city` exists ONLY for 'region', kept separate from
// `label` (which may carry extra words like "והסביבה") specifically so a
// future filter can match on it without parsing the display label — plain
// text, not a picklist, since no Israeli city/region dataset exists
// anywhere in this codebase (confirmed by audit, 2026-09-29).
export type CampaignLocationType = 'nationwide' | 'region' | 'online' | 'international' | 'custom';

export interface CampaignLocation {
  type:   CampaignLocationType;
  label:  string;
  city?:  string;
}

export type StudioCanvasArea = 'opening' | 'nav' | 'footer' | 'title' | 'subtitle' | 'logo' | 'hero-cta';

// Mobile/desktop sticky donate bar (Phase 1, 2026-11-09). Unset = 'scroll'
// (today's behavior: shown once the page's own donate button is out of view).
export interface StickyCtaConfig {
  mode?: 'scroll' | 'always' | 'inline' | 'hidden';
  label?: string;
  background?: string;
  textColor?: string;
  buttonColor?: string;
}

export interface CampaignLayout {
  allowAnonymousDonations?: boolean;
  simpleStudio?: Record<string, unknown>;
  bodyRootId?: string;
  replaceLegacyNavigation?:boolean;
  openingSurface?:Partial<SurfaceStyle>; openingResponsive?:Partial<Record<'desktop'|'mobile',Partial<SurfaceStyle>>>;
  openingEffect?:import('../utils/studio-section-style').SectionEffect;

  stickyCta?: StickyCtaConfig;
  layoutMode:         LayoutMode;
  templateId?:        string;
  // 'full' (default/undefined) = today's block-based Page Builder page,
  // rendered by CampaignPreviewComponent. 'minimal' = a single-purpose
  // donation page (logo/title/short text/amount picker/CTA only), rendered
  // by MinimalDonationPageComponent instead — blocks/hero/sponsors/etc. are
  // simply unused, not migrated away. Lives here for the same no-migration
  // reason as preset/templateId above — just another key inside the
  // already-passthrough `layout` JSON blob. See 2026-09-23 conversation
  // (pre-pilot "minimal donation page" decision).
  pageFormat?:        'full' | 'minimal';
  // Donation currencies besides ILS that this campaign offers (multi-currency,
  // 2026-11). The goal and progress stay in ILS; the platform must also have
  // the currency enabled (DonationCurrencyService) before a donor sees it.
  donationCurrencies?: ('USD' | 'EUR')[];
  // The manager's own presets per foreign currency; absent = round defaults
  // in that currency (DEFAULT_FOREIGN_PRESETS), never converted shekel ones.
  currencyPresets?: Partial<Record<'USD' | 'EUR', { oneTime?: number[]; monthly?: number[] }>>;
  // Minimal-format logo presentation only (MinimalDonationPageComponent) —
  // the full page's own Hero logo has always been a fixed circle with no
  // shape/size control at all, so there's no existing field to reuse for
  // that axis; background color DOES reuse the existing theme.logoBg
  // (empty string = no background, same "none" semantics ColorPickerComponent
  // already uses elsewhere). No migration needed, same reasoning as
  // pageFormat/preset/templateId above. See DECISIONS.md (2026-09-24).
  minimalLogoShape?:  'circle' | 'square' | 'none';
  minimalLogoSize?:   'sm' | 'md' | 'lg';
  // Checkout V2's own sticky page-mode header (2026-09-24) — independently
  // alignable logo/title, since they're each their own row there (not a
  // single combined block like this page's own vertical layout below).
  // Undefined = 'center' for both, same default-is-center convention as
  // logoStripAlign elsewhere.
  minimalHeaderLogoAlign?:     'right' | 'center' | 'left';
  minimalHeaderTitleAlign?:    'right' | 'center' | 'left';
  minimalHeaderSubtitleAlign?: 'right' | 'center' | 'left';
  // Title/subtitle text color — NOT heroTextStyle.color: that field's
  // default is white (#ffffff, tuned for the full page's photo-background
  // Hero) which would render an invisible white-on-white title on this
  // page's plain white background for every campaign that never touches
  // this control. Own fields, own sane defaults, applied directly in
  // MinimalDonationPageComponent (not via a --mdp-* CSS var, since those are
  // shared with the button/selected-amount state and need to vary
  // independently per the 2026-09-24 "control every part separately" ask).
  minimalTextStyle?: Partial<TextStyle>;
  minimalTitleColor?:    string;
  minimalSubtitleColor?: string;
  // Opt-in "advanced" mode (2026-09-24) — off by default (plain title input +
  // the simple color pickers above), on lets the manager use the existing
  // rich-text editor (compact mode: font size/color/align/bold etc.) instead.
  // minimalTitleRichHtml is a SEPARATE field from `title` on purpose:
  // `title` must stay plain text everywhere else (browser tab, slug
  // generation, analytics event `campaign_name`, campaign list cards) — it's
  // kept in sync as a plain-text mirror (HTML tags stripped) whenever the
  // rich version changes, rather than repurposing the shared field itself.
  // The description side reuses the already-existing, already-rich
  // `projectDescription` field one-for-one — no new field needed there.
  minimalAdvancedText?:   boolean;
  minimalTitleRichHtml?:  string;
  // Which Campaign Preset (§ CAMPAIGN_PRESETS_VISION.md) was chosen at creation.
  // Lives here (not on CampaignDraft directly) so it's just another key inside
  // the already-passthrough `layout` JSON blob — no backend column/migration
  // needed, same reasoning as templateId above. Preset only ever changes
  // *defaults*/copy, never locks capability — see DECISIONS.md.
  preset?:            PresetId;
  // Where the Hero renders — independent of layoutMode on purpose (a second,
  // orthogonal axis: layoutMode says where the sidebar rail is, heroPlacement
  // says where the Hero sits). Only meaningful when layoutMode is a sidebar
  // variant; 'main-column' places the Hero as the first item in the main
  // column instead of full-page-width above everything, so the sidebar rail
  // (position: sticky within the same flex row) visually runs the full page
  // height alongside it. Absent/'full-width' = today's behavior for every
  // existing campaign — no migration needed. See DECISIONS.md (2026-07-16).
  heroPlacement?:     'full-width' | 'main-column';
  // Independent per-field position for the campaign title/short-description
  // text — NOT the same axis as heroPlacement (which says where the whole
  // Hero *section* sits). 'hero' = today's default (overlaid inside the Hero,
  // styled via heroTextStyle). 'above'/'below' render as plain page text
  // immediately before/after the Hero section instead. 'hidden' renders
  // nowhere. Lives here for the same no-migration reason as preset/
  // templateId above — backward-compat source is the legacy flat
  // showHeroTitle/showHeroSubtitle DB columns, converted once on load (see
  // campaign-api.service.ts fromSnake()). See DECISIONS.md (2026-07-17).
  heroTitlePosition?:    'above' | 'hero' | 'below' | 'hidden';
  heroSubtitlePosition?: 'above' | 'hero' | 'below' | 'hidden';
  // A short RICH-TEXT project description — a third, distinct tier from
  // title and shortDescription/subtitle, per the manager's own mental model
  // of a campaign page: title → subtitle (one short line) → this (a short
  // formatted paragraph) → the main story (the existing 'rich-text' block,
  // e.g. "על המיזם"). Same above/hero/below/hidden axis as title/subtitle —
  // 'hero' overlays it on the Hero photo (styled for legibility there, not
  // via heroTextStyle since it's not plain text-align/color/size). Lives
  // under `layout` for the same no-migration reason as the fields above; a
  // brand-new field, no legacy source to convert from. See DECISIONS.md
  // (2026-07-17).
  projectDescription?:   string;
  projectDescriptionPosition?: 'above' | 'hero' | 'below' | 'hidden';
  rewardsLayout:      'standard' | 'image';  // legacy persisted key — see CampaignTheme note above
  // Which of the five full-width-by-default sections (Rewards/Offerings,
  // Donors, Ambassadors, Updates, Sponsors) the owner has chosen to render INSIDE the
  // sidebar rail (below stats+donation) instead of full-width below the
  // sidebar row — as a compact vertical list, not their normal wide
  // grid/carousel layout. Independent of each section's own content-style
  // field (e.g. rewardsLayout) — this is *placement*, not card content.
  // Only meaningful when layoutMode is a sidebar variant (there's no sidebar
  // to place it in otherwise). Absent/empty = today's behavior for every
  // existing campaign — no migration needed, same pattern as heroPlacement.
  // See DECISIONS.md (2026-07-26).
  sidebarSections?: Array<'rewards' | 'donors' | 'ambassadors' | 'updates' | 'sponsors'>;
  // The sidebar's side per content language, only where the manager chose one.
  // Absent = automatic: Hebrew keeps the saved structure's side, English mirrors
  // it (utils/sidebar-side.ts). A layout setting, shared by every block.
  sidebarSideByLanguage?: Partial<Record<ContentLang, 'left' | 'right'>>;
  // Reward card structure is fixed: price → title → image → description.
  // This only controls where the IMAGE sits within that order — only
  // meaningful for the compact sidebar reward card (the below-sidebar
  // carousel has its own separate standard/image distinction via
  // rewardsLayout above). Absent/'full' (the default) = its own full-width
  // row below the title, sized via rewardsImageSize. 'inline' = a small
  // icon beside the title instead, no separate image row.
  rewardsImagePosition?: 'full' | 'inline';
  // Height (px) of the full-width reward image row (rewardsImagePosition
  // 'full') — lets the owner control the size instead of a fixed banner.
  // Absent defaults to a modest 120px.
  rewardsImageSize?: number;
  // How the 'stats' + 'donation-widget' blocks present together (the
  // "Conversion Widget"). Pure visual choice — same data/functions/events for
  // all three, only markup/CSS differs. Absent/'classic' = today's stacked
  // look for every existing campaign — no migration needed, same pattern as
  // heroPlacement above. See DECISIONS.md (2026-07-26).
  // 'compact-bar' / 'conversion-first' / 'modern' (2026-11) are the merged
  // layouts: the donation card renders the progress summary itself (see
  // CampaignPreviewComponent.isMergedDonationLayout).
  conversionWidgetLayout?: 'classic' | 'unified' | 'compact' | 'hero' | 'split-horizontal' | 'compact-bar' | 'conversion-first' | 'modern';
  // Campaign Design Evolution Phase 1 (2026-09-29) — see campaign-styles.ts.
  // Both absent = legacy campaign, `theme` below is the one and only source
  // of truth exactly as before. Once campaignStyleId is set, `theme`'s 4
  // Style-managed color fields become a materialized snapshot written ONLY
  // by resolveTheme() (single-writer invariant) — every other theme field
  // is untouched by this mechanism.
  campaignStyleId?:   CampaignStyleId;
  styleOverrides?:    Partial<Record<StyleColorField, string>>;
  // Opening Composition — Phase A, generic (2026-10-01). Optional and NEVER
  // populated by any template/createInitialDraft (verified, same guarantee
  // conversionWidgetLayout already has) — absent means "follow the Campaign
  // Style's own opening.composition default", not "classic" directly; see
  // resolveOpeningComposition's own doc comment for the full precedence
  // chain. Setting this explicitly (including the literal 'classic') always
  // wins over the Style default from that point on, exactly like
  // conversionWidgetLayout's own explicit-vs-default rule. Clearing it back
  // to undefined (the Builder's "Use Style recommendation" action) returns
  // control to the Style, not to whatever the Style's current default
  // happened to be at the moment of clearing -- so a later Style change
  // keeps auto-updating the effective composition.
  openingComposition?: OpeningComposition;
  // Section Presentation (2026-10-03) — see campaign-styles.ts's own doc
  // comment for the full product writeup. A THIRD, independent axis from
  // sidebarSections above (WHERE a section sits) — this is HOW it displays
  // (cards/list, 'image' for rewards only), per section, per campaign.
  // Optional and NEVER populated by any template/createInitialDraft (same
  // guarantee every other field in this file's precedence chains has) —
  // absent means "follow the Campaign Style's own lists.presentation
  // default", which itself falls back to today's placement-driven behavior
  // if the campaign has no Style either. See resolveSectionPresentation.
  sectionPresentation?: Partial<Record<PresentableSection, SectionPresentation>>;
  // Campaign Location (2026-09-29) — campaign DATA, not Hero styling, and
  // deliberately NOT inferred from the entity's own registered city/address
  // (entities.city/address in the backend) — a campaign can be nationwide
  // even though the nonprofit's office sits in one city. Absent = no
  // location chip rendered at all, no default/inferred value. Lives here for
  // the same no-migration reason as campaignStyleId/preset/templateId above
  // — just another optional key inside the already-passthrough `layout`
  // JSON blob.
  campaignLocation?:  CampaignLocation;
  // Typography of the campaign details line (organizer, category, dates,
  // location) under the Hero. Presentation only; the details stay data.
  metaTextStyle?:     Partial<TextStyle>;
  // Suggested-amount buttons for the whole campaign: donation widget, Checkout V2
  // and minimal page (utils/amount-buttons.ts). Absent = each one's own look.
  amountButtons?:     AmountButtonsStyle;
  // Fonts per content language and text role (utils/campaign-fonts.ts, D-46).
  // Absent = the Campaign Style's font everywhere (every existing campaign).
  typography?:        CampaignTypography;
  theme:              CampaignTheme;
  backgroundType:     'none' | 'color' | 'image';
  backgroundColor:    string;
  backgroundImageUrl: string;
  sectionBgOdd:        string;
  sectionBgEven:       string;
  sectionDividerColor: string;
  // Bottom banner (פרטי קמפיין)
  showBottomBanner:    boolean;
  // Footer
  showFooter:          boolean;
  showFooterContact:   boolean;
  footerBg:            string;
  footerTextColor:     string;
  footerEmail:         string;
  footerPhone:         string;
  footerHours:         string;
}

export type CampaignStatus = 'draft' | 'published' | 'paused' | 'ended';

export interface CampaignDraft {
  studioDesignEnabled?: boolean;
  // Phase 3 — Page Builder Owner Context (see owner-registry.ts and
  // docs/PAGE_BUILDER_OWNERSHIP_MODEL_ADR.md). Undefined = 'campaign'/id,
  // exactly today's behavior — every existing campaign draft is
  // unaffected. 'partner' when editing a Partner entity's own evergreen
  // Profile. 'campaign-partner' (Phase 5 model refinement, 2026-07-30) when
  // editing one campaign_partners row's own "Campaign Participation"
  // content — ownerId is then the campaign_partners.id, NOT an entity id.
  ownerType?: 'campaign' | 'partner' | 'campaign-partner';
  ownerId?:   string;

  // Server-managed (populated after save/load — undefined for new campaigns)
  id?:          string;
  entityId?:    string;
  status:       CampaignStatus;
  donationProvider?: 'cardcom';
  paymentMethods?: string[];
  paymentRules?: import('../shared/payment-marks.component').AcceptanceRule[];
  isLocked?:    boolean;
  currentAmount?:   number;
  supportersCount?: number;
  ambassadorCount?: number;
  isHidden?:        boolean;
  createdAt?:   string;  // ISO timestamp
  updatedAt?:   string;  // ISO timestamp
  publishedAt?: string;  // ISO timestamp
  // Historical metadata only. Approval never triggers publication.
  publishRequestedAt?: string | null;  // ISO timestamp
  entityGaMeasurementId?: string | null;  // owning entity's optional GA4 property (public campaign page only)
  entityName?: string;         // owning entity's display name (public campaign page only)
  entityLogo?: string | null;  // owning entity's logo_url (public campaign page only)

  // Step 1 — Basic Info
  title: string;
  slug: string;
  shortDescription: string;
  // The first decision in Step 2 (per docs/המונים – עדכונים.pdf) — orthogonal
  // to fundingType (which is HOW money is collected), this is WHEN/how-long
  // the campaign runs. Kept as its own field rather than folded into
  // fundingType so the two stay independently combinable (e.g. an ongoing
  // campaign that's still 'flexible', not just 'recurring').
  campaignLifecycle: CampaignLifecycle;
  fundingType: CampaignFundingType;
  category:    string;   // category id or free text
  managerContact?: {email?:string; phone?:string};
  managerName: string;   // shown on hero chip, editable
  targetAmount: number;
  startDate: string;
  endDate: string;
  /** Original backend deadline for precise display; the editor still uses endDate. */
  endDateTime?: string;

  // Logo placement
  logoPlacement:  'strip' | 'overlay';
  logoStripAlign: 'right' | 'center' | 'left';
  logoStripBg:    string;
  showEntityName: boolean;
  showLogo:           boolean;
  campaignLogoUrl:    string | null;
  heroLogoPosition:   'left' | 'center' | 'right' | 'above';
  // Shared with the Quick Donation page's own minimalLogoShape/
  // minimalLogoSize (2026-09-28, LogoAppearanceEditorComponent) — a
  // genuinely new axis for Hero, which previously had shape hardcoded to a
  // circle and size hardcoded to 128px/56px in CSS with no field at all.
  // Optional and undefined on every existing campaign — the renderer
  // defaults ?? 'circle'/?? 'md', matching that exact previous hardcoded
  // look, so old campaigns render unchanged.
  heroLogoShape?:     'circle' | 'square' | 'none';
  heroLogoSize?:      'sm' | 'md' | 'lg';
  showHeroTitle:    boolean;
  showHeroSubtitle: boolean;

  // Hero
  heroType:      HeroType;
  heroLayout:    HeroLayout;
  heroTextStyle: TextStyle;
  heroCtaConfig: CtaConfig;
  heroCustomHtml: string;
  coverImageUrl: string | null;
  videoUrl: string;

  // Donation config (used by donation-panel system block)
  enableSuggestedAmounts: boolean;
  allowCustomAmount: boolean;
  allowMonthlyDonation: boolean;
  suggestedAmounts: number[];
  monthlyAmounts: number[];
  // Cardcom TotalNumOfBills contract, Verified 2026-08-14 (docs/CARDCOM_RECURRING_IMPLEMENTATION_PLAN.md
  // §9.3): 'until_cancelled' is the existing behavior (unlimited). A
  // manager opts into 'fixed_installments' + a count — snapshotted onto the
  // recurring_instructions row at signup, not read live from the campaign,
  // so editing this later never changes an already-active donor's plan.
  recurringBillingMode: 'until_cancelled' | 'fixed_installments';
  recurringInstallmentsCount: number;

  // Step 2 — Offerings (Page Builder block type/theme keys below stay
  // literally 'rewards' — they're persisted as-is in existing campaigns'
  // JSON and renaming them would silently break already-saved campaigns)
  offeringsEnabled: boolean;
  offerings: Offering[];

  // Step 3 — Registration Options. "Is registration on for this campaign?"
  // is simply registrationOptions.length > 0 — no separate enabled flag to
  // keep in sync with the array it describes. See DECISIONS.md (2026-07-16).
  registrationFieldLabel: string;
  registrationFieldIcon: string;
  registrationOptions: RegistrationOption[];

  // Step 3b — Sponsors
  sponsors: CampaignSponsor[];

  // Step 3 — Donation settings
  donorFields: DonorFieldsConfig;

  // Step 4 — Ambassadors
  ambassadors: CampaignAmbassador[];

  // Step 5 — Updates
  updates: CampaignUpdate[];

  // Step 6 — Page Builder
  blocks: CampaignBlock[];

  // Layout & Theme
  layout: CampaignLayout;

  // English version of the authored text (utils/content-i18n.ts). Absent on every
  // campaign that has never been translated.
  contentI18n?: CampaignContentI18n;
  // Transient, Studio only: set while the English version is open for editing.
  contentView?: ContentView;
}

function generateId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function createInitialDraft(): CampaignDraft {
  const today = new Date().toISOString().split('T')[0];
  const thirtyDaysLater = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split('T')[0];
  })();

  return {
    status:       'draft',
    title: '',
    slug: '',
    shortDescription: '',
    campaignLifecycle: 'one-time',
    fundingType: 'flexible',
    category:    '',
    managerName: '',
    targetAmount: 0,
    logoPlacement:  'overlay',
    logoStripAlign: 'center',
    logoStripBg:    '#ffffff',
    showEntityName:   true,
    showLogo:         true,
    campaignLogoUrl:  null,
    heroLogoPosition: 'left',
    showHeroTitle:    true,
    showHeroSubtitle: true,
    startDate: today,
    endDate: thirtyDaysLater,
    heroType: 'image',
    heroLayout: 'title-subtitle',
    heroTextStyle: { align: 'center', color: '#ffffff', fontSize: 'lg', position: 'center' },
    heroCtaConfig: { visible: false, label: 'תמכו עכשיו', color: '#06b6d4', align: 'center', icon: '' },
    heroCustomHtml: '',
    coverImageUrl: null,
    videoUrl: '',
    enableSuggestedAmounts: true,
    allowCustomAmount: true,
    allowMonthlyDonation: true,
    suggestedAmounts: [50, 100, 180, 360, 500, 1000],
    monthlyAmounts: [18, 36, 54, 100],
    recurringBillingMode: 'until_cancelled',
    recurringInstallmentsCount: 12,
    donorFields: { showAddress: true, showPostalCode: false, showIdNumber: false },
    offeringsEnabled: true,
    offerings: [],
    registrationFieldLabel: 'סוג משתתף',
    registrationFieldIcon: '👤',
    registrationOptions: [],
    sponsors:     [],
    ambassadors:  [],
    updates:      [],
    blocks: (() => {
      const statsId    = generateId();
      const donationId = generateId();
      const containerId = generateId();
      return [
        {
          id: containerId,
          type: 'container' as BlockType,
          order: 1,
          visible: true,
          spacingTop: 0,
          spacingBottom: 0,
          label: 'מסגרת ראשית',
          data: {
            childBlockIds: [statsId, donationId],
            backgroundColor: '',
            borderColor: '',
            backgroundImageUrl: '',
            padding: 0,
            gap: 0,
            direction: 'row',
          } as ContainerBlockData,
        },
        {
          id: statsId,
          type: 'stats' as BlockType,
          order: 1,
          visible: true,
          label: 'פס נתונים',
          spacingTop: 0,
          spacingBottom: 0,
          data: defaultBlockData('stats'),
        },
        {
          id: donationId,
          type: 'donation-widget' as BlockType,
          order: 2,
          visible: true,
          label: 'תיבת תרומה',
          spacingTop: 0,
          spacingBottom: 0,
          data: defaultBlockData('donation-widget'),
        },
        {
          id: generateId(),
          type: 'rich-text' as BlockType,
          order: 2,
          visible: true,
          spacingTop: 0,
          spacingBottom: 0,
          label: '',
          data: { content: '', lineHeight: 1.6 } as RichTextBlockData,
        },
        {
          id: generateId(),
          type: 'rewards' as BlockType,
          order: 3,
          visible: true,
          spacingTop: 0,
          spacingBottom: 0,
          label: 'תשורות',
          data: {},
        },
        {
          id: generateId(),
          type: 'ambassadors' as BlockType,
          order: 4, visible: true, spacingTop: 0, spacingBottom: 0, label: 'שגרירים',
          data: defaultBlockData('ambassadors'),
        },
        {
          id: generateId(),
          type: 'donors' as BlockType,
          order: 5, visible: true, spacingTop: 0, spacingBottom: 0, label: 'תורמים',
          data: defaultBlockData('donors'),
        },
        {
          id: generateId(),
          type: 'updates' as BlockType,
          order: 6, visible: true, spacingTop: 0, spacingBottom: 0, label: 'עדכונים',
          data: defaultBlockData('updates'),
        },
      ];
    })(),
    layout: {
      layoutMode:          'standard' as LayoutMode,
      preset:              'general' as PresetId,
      heroTitlePosition:    'hero',
      heroSubtitlePosition: 'hero',
      projectDescription:   '',
      projectDescriptionPosition: 'below',
      rewardsLayout:       'standard',
      backgroundType:      'none',
      backgroundColor:     '#f8fafc',
      backgroundImageUrl:  '',
      sectionBgOdd:        '#ffffff',
      sectionBgEven:       '#f8fafc',
      sectionDividerColor: '#e2e8f0',
      showBottomBanner:    true,
      showFooter:          true,
      showFooterContact:   true,
      footerBg:            '#030712',
      footerTextColor:     'rgba(255,255,255,0.85)',
      footerEmail:         '',
      footerPhone:         '',
      footerHours:         '',
      theme: {
        primaryColor:   '#333333',
        secondaryColor: '#6fc9eb',
        accentColor:    '#cc350f',
        bodyTextColor:  '#334155',
        logoBg:         '#ffffff',
        topStripBg:     '#061b3a',
        rewardsBg:              '#014737',
        rewardCardBorder:       'rgba(255,255,255,.12)',
        rewardCardBorderActive: '#7DD3FC',
        lineColor:      '#e2e8f0',
      },
    },
  };
}

// Phase 3 — Page Builder Owner Context (see owner-registry.ts). Deliberately
// NOT built on top of createInitialDraft() — that factory seeds Campaign-
// only starter blocks (stats/donation-widget/rewards/ambassadors/...), none
// of which are available for ownerType 'partner' (SECTION_REGISTRY). A
// Partner draft starts with an empty block list instead; every other field
// is a harmless placeholder default the Partner Builder UI never surfaces
// (CampaignDraft stays one shared interface — see the ADR's Consequences —
// splitting it is out of scope for this phase).
export function createInitialPartnerDraft(entityId: string, displayName: string): CampaignDraft {
  const today = new Date().toISOString().split('T')[0];
  return {
    ownerType: 'partner',
    ownerId:   entityId,
    entityId,
    status: 'draft',
    title: displayName,
    slug: '',
    shortDescription: '',
    campaignLifecycle: 'one-time',
    fundingType: 'flexible',
    category: '',
    managerName: '',
    targetAmount: 0,
    logoPlacement: 'overlay',
    logoStripAlign: 'center',
    logoStripBg: '#ffffff',
    showEntityName: true,
    showLogo: true,
    campaignLogoUrl: null,
    heroLogoPosition: 'left',
    showHeroTitle: true,
    showHeroSubtitle: true,
    startDate: today,
    endDate: today,
    heroType: 'image',
    heroLayout: 'title-subtitle',
    heroTextStyle: { align: 'center', color: '#ffffff', fontSize: 'lg', position: 'center' },
    heroCtaConfig: { visible: false, label: '', color: '#06b6d4', align: 'center', icon: '' },
    heroCustomHtml: '',
    coverImageUrl: null,
    videoUrl: '',
    enableSuggestedAmounts: false,
    allowCustomAmount: false,
    allowMonthlyDonation: false,
    suggestedAmounts: [],
    monthlyAmounts: [],
    recurringBillingMode: 'until_cancelled',
    recurringInstallmentsCount: 12,
    donorFields: { showAddress: false, showPostalCode: false, showIdNumber: false },
    offeringsEnabled: false,
    offerings: [],
    registrationFieldLabel: '',
    registrationFieldIcon: '',
    registrationOptions: [],
    sponsors: [],
    ambassadors: [],
    updates: [],
    blocks: [],
    layout: {
      layoutMode: 'standard' as LayoutMode,
      preset: 'general' as PresetId,
      heroTitlePosition: 'hero',
      heroSubtitlePosition: 'hero',
      projectDescription: '',
      projectDescriptionPosition: 'below',
      rewardsLayout: 'standard',
      backgroundType: 'none',
      backgroundColor: '#f8fafc',
      backgroundImageUrl: '',
      sectionBgOdd: '#ffffff',
      sectionBgEven: '#f8fafc',
      sectionDividerColor: '#e2e8f0',
      showBottomBanner: false,
      showFooter: false,
      showFooterContact: false,
      footerBg: '#030712',
      footerTextColor: 'rgba(255,255,255,0.85)',
      footerEmail: '',
      footerPhone: '',
      footerHours: '',
      theme: {
        primaryColor: '#333333',
        secondaryColor: '#6fc9eb',
        accentColor: '#cc350f',
        bodyTextColor: '#334155',
        logoBg: '#ffffff',
        topStripBg: '#061b3a',
        rewardsBg: '#014737',
        rewardCardBorder: 'rgba(255,255,255,.12)',
        rewardCardBorderActive: '#7DD3FC',
        lineColor: '#e2e8f0',
      },
    },
  };
}

// Auto-seeded starter content for a brand-new Partner Profile — locked
// decision (2026-08-02): there is exactly ONE recommended structure today
// (Hero/About/Gallery/Map/Opening Hours/Coupons/CTA), so auto-applying it
// beats offering a template-picker with nothing real to choose between (see
// DECISIONS.md). Purely additive/editable like any other blocks — freely
// removable/reorderable, NOT a locked-in template. Only used by manual
// Partner-creation call sites (partners-list-page's quick-create,
// partner-link-modal's "יצירת שותף חדש" tab) — AI Import stays purely
// additive to what it actually classifies from the site, never seeded with
// these placeholder defaults, which would violate its own "never invent"
// contract (see partner-import-mapper.ts).
// 'coupons' deliberately excluded — owner-registry.ts locks it to
// ownerType 'campaign-partner' only, never 'partner' (see §13: campaign-
// specific promo content belongs to exactly one owner). Including it here
// would violate that already-settled rule.
const PARTNER_DEFAULT_LAYOUT_TYPES: BlockType[] = ['hero', 'rich-text', 'gallery', 'map', 'opening-hours', 'cta'];
const PARTNER_DEFAULT_LAYOUT_LABELS: Partial<Record<BlockType, string>> = {
  'hero': 'הירו', 'rich-text': 'אודות', 'gallery': 'גלריה', 'map': 'מפה',
  'opening-hours': 'שעות פתיחה', 'cta': 'קריאה לפעולה',
};

export function defaultPartnerLayoutBlocks(): CampaignBlock[] {
  return PARTNER_DEFAULT_LAYOUT_TYPES.map((type, i) => ({
    id: generateId(),
    type,
    order: i + 1,
    visible: true,
    label: PARTNER_DEFAULT_LAYOUT_LABELS[type] ?? type,
    spacingTop: 0,
    spacingBottom: 0,
    data: defaultBlockData(type, 'partner'),
  }));
}

// Phase 5 model refinement (2026-07-30) — "Campaign Participation" content,
// scoped to one campaign_partners row (campaignPartnerId), NOT an entity.
// Built the same way as createInitialPartnerDraft (empty blocks, no
// campaign-only starter content) rather than createInitialDraft — see that
// factory's own comment for why. `title` is a display label only (e.g.
// "{partner} × {campaign}") — there's no dedicated title field surfaced in
// this Builder (no campaign-basic-step import), same as Partner Profile.
export function createInitialCampaignPartnerDraft(campaignPartnerId: string, title: string): CampaignDraft {
  const base = createInitialPartnerDraft(campaignPartnerId, title);
  return {
    ...base,
    ownerType: 'campaign-partner',
    ownerId: campaignPartnerId,
    entityId: '', // not an entity — see ownerId above
  };
}

@Injectable({
  providedIn: 'root',
})
export class CampaignStudioStateService {
  amountCardSelection = '';
  readonly summarySelection=signal<{blockId:string;part:string}|null>(null);
  readonly summaryPreview=signal({blockId:'',token:0});
  // Ephemeral editor context, deliberately outside CampaignDraft and its history/persistence.
  readonly arrangingStatistics = signal<string | null>(null);
  readonly selectedStatistic = signal<{blockId:string; key:string} | null>(null);
  readonly statisticsCanvas = signal<Record<string, import('../utils/stats-visual-layout').StatsLayoutInfo>>({});

  private draftSubject = new BehaviorSubject<CampaignDraft>(createInitialDraft());
  private editModeSubject = new BehaviorSubject<boolean>(false);

  draft$ = this.draftSubject.asObservable();
  isEditMode$ = this.editModeSubject.asObservable();

  private _hoveredBlock = new BehaviorSubject<{ id: string | null; source: 'builder' | 'preview' | null }>({ id: null, source: null });
  readonly hoveredBlock$ = this._hoveredBlock.asObservable();

  private _pageBuilderActive = new BehaviorSubject<boolean>(false);
  readonly pageBuilderActive$ = this._pageBuilderActive.asObservable();

  setPageBuilderActive(active: boolean): void {
    this._pageBuilderActive.next(active);
    if (!active) this._hoveredBlock.next({ id: null, source: null });
  }

  setHoveredBlock(id: string | null, source: 'builder' | 'preview'): void {
    if (!this._pageBuilderActive.value) return;
    this._hoveredBlock.next({ id, source: id ? source : null });
  }

  // ── Drag-and-drop (block picker → live preview) ─────────────────────
  // Holds the BlockType being dragged FROM a picker (top or nested "+ הוסף
  // לכאן") — the live preview reads this on drop to know what to insert.
  // Mutually exclusive with draggedExistingBlockId below (starting one
  // clears the other) — only one drag can be in flight at a time.
  private _draggedBlockType = new BehaviorSubject<BlockType | null>(null);
  readonly draggedBlockType$ = this._draggedBlockType.asObservable();
  get draggedBlockType(): BlockType | null { return this._draggedBlockType.value; }
  setDraggedBlockType(type: BlockType | null): void {
    this._draggedBlockType.next(type);
    if (type) this._draggedExistingBlockId.next(null);
  }

  // ── Drag-to-reorder (an EXISTING block, dragged by its own grip handle
  // in the Builder's block list, onto the live preview) — same drop-target
  // hit-testing/indicator as the picker-drag above (see campaign-preview
  // .component.ts's resolveDropTarget), but commits via moveBlockTo() below
  // instead of insertBlockAt(). See DECISIONS.md (2026-07-31).
  private _draggedExistingBlockId = new BehaviorSubject<string | null>(null);
  readonly draggedExistingBlockId$ = this._draggedExistingBlockId.asObservable();
  get draggedExistingBlockId(): string | null { return this._draggedExistingBlockId.value; }
  setDraggedExistingBlockId(id: string | null): void {
    this._draggedExistingBlockId.next(id);
    if (id) this._draggedBlockType.next(null);
  }

  // One-shot "open this block's editor" request, emitted after a successful
  // drag-drop insertion. The drop itself happens over the PREVIEW pane,
  // which has no access to the Builder panel's own editingBlockId/
  // containerViewState — campaign-page-builder-step.component subscribes to
  // this and reuses its existing openNewBlockEditor(), the same one used
  // right after a click-to-add.
  private _focusBlockRequest = new Subject<{ id: string; type: BlockType }>();
  readonly focusBlockRequest$ = this._focusBlockRequest.asObservable();
  requestFocusBlock(id: string, type: BlockType): void { this._focusBlockRequest.next({ id, type }); }

  // Page areas clicked on the canvas (Studio): the opening (Hero), the campaign
  // navigation bar, the footer, and the opening's own parts (title, subtitle,
  // logo, Hero button) so each opens its own editor.
  private _focusAreaRequest = new Subject<StudioCanvasArea>();
  readonly focusAreaRequest$ = this._focusAreaRequest.asObservable();
  requestFocusArea(area: StudioCanvasArea): void { this._focusAreaRequest.next(area); }

  // Replaces the draft without touching edit mode or anything else (Studio
  // undo/redo restores a snapshot through this).
  replaceDraft(draft: CampaignDraft): void { this.emit(draft); }

  // Every draft change goes through here, so text fields that appear while the
  // English version is open are registered with their Hebrew base.
  private emit(draft: CampaignDraft): void { this.draftSubject.next(syncContentView(draft)); }

  // ── Content language (bilingual campaign content, D-38 … D-45) ──
  get contentLanguage(): ContentLang { return contentLanguageOf(this.draft); }

  // Opens the given language version of the content for editing. Unsaved edits
  // of the other version are kept (folded into the draft first).
  setContentLanguage(lang: ContentLang): void {
    if (lang === this.contentLanguage) return;
    this.emit(projectToLanguage(this.draft, lang));
  }

  // The draft as stored: Hebrew in the fields, English in contentI18n.
  canonicalDraft(draft: CampaignDraft = this.draft): CampaignDraft { return canonicalDraft(draft); }

  setEnglishPublished(published: boolean): void { this.emit(withEnglishPublished(this.draft, published)); }

  keepHebrewAsEnglish(path: string): void { this.emit(keepHebrewAsEnglish(this.draft, path)); }

  // The public page shows a campaign in the language the visitor chose; payments
  // and analytics keep the stored (Hebrew) wording whatever that language is (D-44).
  private storedVersion: CampaignDraft | null = null;
  setStoredVersion(draft: CampaignDraft | null): void { this.storedVersion = draft; }
  storedDraft(): CampaignDraft { return this.storedVersion ?? canonicalDraft(this.draft); }
  storedOfferingTitle(id: string): string | undefined { return this.storedDraft().offerings?.find(o => o.id === id)?.title; }

  // A saved draft coming back from the server, shown in the language that is open.
  adoptSaved(saved: CampaignDraft): CampaignDraft {
    return this.contentLanguage === 'he' ? saved : projectToLanguage(saved, this.contentLanguage);
  }

  // Last draft the server accepted (create/update), for the Studio's
  // unsaved-changes warning. Server-owned fields are ignored when comparing.
  private savedFingerprint: string | null = null;
  private static readonly SERVER_FIELDS = ['paymentMethods', 'paymentRules', 'id', 'entityId', 'status', 'currentAmount', 'supportersCount', 'ambassadorCount', 'isHidden',
    'createdAt', 'updatedAt', 'publishedAt', 'publishRequestedAt', 'entityGaMeasurementId', 'entityName', 'entityLogo'] as const;
  draftFingerprint(draft: CampaignDraft): string {
    const copy: Record<string, unknown> = { ...canonicalDraft(draft) };
    for (const k of CampaignStudioStateService.SERVER_FIELDS) delete copy[k];
    return JSON.stringify(copy);
  }
  markSaved(draft: CampaignDraft = this.draft): void { this.savedFingerprint = this.draftFingerprint(draft); }
  hasUnsavedChanges(): boolean {
    return this.savedFingerprint !== null && this.savedFingerprint !== this.draftFingerprint(this.draft);
  }

  // Duplicates a block (and everything nested in it, with new ids) right after
  // the original, in the same container. Types that may appear once per page
  // are not duplicated.
  canDuplicateBlock(id: string, singleInstance: BlockType[]): boolean {
    const blocks = this.draft.blocks;
    const isParent = (b: CampaignBlock) => b.type === 'container' || b.type === 'tabs' || b.type === 'accordion';
    const hasSingle = (b: CampaignBlock | undefined): boolean => !!b && (singleInstance.includes(b.type)
      || (isParent(b) && (b.data as ContainerBlockData).childBlockIds.some(cid => hasSingle(blocks.find(x => x.id === cid)))));
    const block = blocks.find(b => b.id === id);
    return !!block && id!==this.draft.layout.bodyRootId && !hasSingle(block);
  }

  duplicateBlock(id: string, singleInstance: BlockType[]): string | null {
    const blocks = this.draft.blocks;
    const original = blocks.find(b => b.id === id);
    if (!original || singleInstance.includes(original.type)) return null;
    const isParent = (b: CampaignBlock) => b.type === 'container' || b.type === 'tabs' || b.type === 'accordion';
    const idMap = new Map<string, string>();
    const collect = (b: CampaignBlock): CampaignBlock[] => {
      idMap.set(b.id, generateId());
      const kids = isParent(b) ? (b.data as ContainerBlockData).childBlockIds.map(cid => blocks.find(x => x.id === cid)).filter((x): x is CampaignBlock => !!x) : [];
      return [b, ...kids.flatMap(collect)];
    };
    const subtree = collect(original);
    // Copying a container must not sneak in a second single-instance block.
    if (subtree.some(b => singleInstance.includes(b.type))) return null;
    const copies = subtree.map(b => {
      const copy: CampaignBlock = structuredClone(b);
      copy.id = idMap.get(b.id)!;
      copy.userAdded = true;
      if (isParent(copy)) {
        const data = copy.data as ContainerBlockData;
        copy.data = { ...data, childBlockIds: data.childBlockIds.filter(c => idMap.has(c)).map(c => idMap.get(c)!) } as ContainerBlockData;
      }
      return copy;
    });
    const newId = idMap.get(id)!;
    const parent = blocks.find(b => isParent(b) && (b.data as ContainerBlockData).childBlockIds.includes(id)) ?? null;
    const scope = this.scopeIdsFor(parent?.id ?? null, blocks);
    const newScope = [...scope];
    newScope.splice(scope.indexOf(id) + 1, 0, newId);
    const orderById = new Map(newScope.map((bid, i) => [bid, i + 1]));
    let next = [...blocks, ...copies].map(b => orderById.has(b.id) ? { ...b, order: orderById.get(b.id)! } : b);
    if (parent) {
      next = next.map(b => b.id === parent.id
        ? { ...b, data: { ...(b.data as ContainerBlockData), childBlockIds: [...(b.data as ContainerBlockData).childBlockIds, newId] } as ContainerBlockData }
        : b);
    }
    this.emit(copyBlockTranslations({ ...this.draft, blocks: next }, idMap));
    return newId;
  }

  get draft(): CampaignDraft {
    return this.draftSubject.value;
  }

  get isEditMode(): boolean {
    return this.editModeSubject.value;
  }

  patch(partial: Partial<CampaignDraft>): void {
    this.emit({ ...this.draft, ...partial });
  }

  // ── Campaign Style (Design Evolution Phase 1, 2026-09-29) ──
  // Non-destructive by design — unlike applyTemplate(), these never touch
  // blocks/content/layoutMode/hero. resolveTheme() is the ONLY thing
  // allowed to write the 4 Style-managed theme fields from here on for a
  // campaign that has a campaignStyleId (single-writer invariant) — no
  // other call site should patch those 4 fields directly once a Style is
  // selected (legacy patchTheme()-style direct writes remain fine as long
  // as campaignStyleId stays undefined).
  setCampaignStyle(styleId: CampaignStyleId): void {
    const layout = this.draft.layout;
    const theme  = resolveTheme(layout.theme, styleId, layout.styleOverrides);
    this.patch({ layout: { ...layout, campaignStyleId: styleId, theme } });
  }

  setStyleColorOverride(field: StyleColorField, value: string): void {
    const layout = this.draft.layout;
    const styleOverrides = { ...layout.styleOverrides, [field]: value };
    const theme = resolveTheme(layout.theme, layout.campaignStyleId, styleOverrides);
    this.patch({ layout: { ...layout, styleOverrides, theme } });
  }

  resetStyleColorOverride(field: StyleColorField): void {
    const layout = this.draft.layout;
    const styleOverrides = { ...layout.styleOverrides };
    delete styleOverrides[field];
    const theme = resolveTheme(layout.theme, layout.campaignStyleId, styleOverrides);
    this.patch({ layout: { ...layout, styleOverrides, theme } });
  }

  resetAllStyleColorOverrides(): void {
    const layout = this.draft.layout;
    const theme = resolveTheme(layout.theme, layout.campaignStyleId, undefined);
    this.patch({ layout: { ...layout, styleOverrides: undefined, theme } });
  }

  // Opening Composition — Phase A (2026-10-01). Same shape as the color-
  // override pair above: set writes the campaign's own explicit choice;
  // reset clears it back to undefined so the Campaign Style's own default
  // takes over again (NOT frozen to whatever that default happened to be
  // at reset time — see openingComposition's own doc comment).
  setOpeningComposition(composition: OpeningComposition): void {
    this.patch({ layout: { ...this.draft.layout, openingComposition: composition } });
  }

  resetOpeningComposition(): void {
    const layout = { ...this.draft.layout };
    delete layout.openingComposition;
    this.patch({ layout });
  }

  sync(): void {
    this.emit({ ...this.draft });
  }

  reset(): void {
    this.editModeSubject.next(false);
    this.emit(createInitialDraft());
  }

  applyTemplate(
    blocks: CampaignBlock[],
    themeOverride: Record<string, any>,
    layoutMode?: LayoutMode,
    templateId?: string,
    heroPlacement?: 'full-width' | 'main-column',
    pageFormat?: 'full' | 'minimal',
  ): void {
    // Preserve whatever Preset was chosen in the (earlier) preset picker step —
    // this resets to a fresh createInitialDraft() otherwise, which would wipe it.
    const currentPreset = this.draft.layout.preset;
    const base = createInitialDraft();
    const layout: CampaignLayout = {
      ...base.layout,
      layoutMode: layoutMode ?? 'standard',
      templateId,
      preset: currentPreset,
      heroPlacement,
      pageFormat,
      theme: { ...base.layout.theme, ...themeOverride },
    };
    this.emit({ ...base, blocks, layout });
  }

  // Initial creation from a template (new, unsaved campaign): a fresh draft
  // built from the template starter blocks. Shared by the classic editor and
  // the Studio so both start a campaign the same way.
  startFromTemplate(template: CampaignTemplate, palette: TemplatePalette): void {
    this.applyTemplate(
      template.createBlocks(palette), template.buildTheme(palette), template.layoutMode,
      template.id, template.heroPlacement, template.pageFormat,
    );
  }

  // Template switching for an existing page (Step 9's "שנה תבנית"). Unlike
  // applyTemplate() it never rebuilds the draft: identity, every top-level
  // field and every block (ids, content, visibility, nesting) are kept.
  // What changes:
  // - layoutMode / templateId / heroPlacement;
  // - the order of top-level blocks, re-sequenced by the template's sections
  //   (reorderForTemplate) -- no block is added, removed, hidden or merged;
  // - palette fields that still hold a template value (customized colors are
  //   kept); a chosen Campaign Style and its overrides still win.
  // An unsaved campaign whose blocks are still untouched starter blocks gets
  // the new template's starter blocks instead.
  //
  // The quick donation page ('minimal-donation', pageFormat 'minimal') is one
  // of these templates. Choosing it sets pageFormat and leaves every block and
  // the regular layout settings in the draft (the minimal page just doesn't
  // render them); choosing a regular template again drops pageFormat and
  // shows those blocks as they were, in their saved order. A page created as
  // minimal has no blocks yet and gets the chosen template's starter blocks.
  switchTemplate(template: CampaignTemplate, palette: TemplatePalette): boolean {
    const draft = this.draft;
    const layout = draft.layout;
    const initial = createInitialDraft();
    const theme = resolveTheme(mergePaletteTheme(layout.theme, palette, initial.layout.theme), layout.campaignStyleId, layout.styleOverrides);
    if (template.pageFormat === 'minimal') {
      this.patch({ layout: { ...layout, pageFormat: 'minimal', templateId: template.id, theme } });
      return true;
    }
    const fromMinimal = layout.pageFormat === 'minimal';
    const starter = template.createBlocks(palette);
    const blocks = fromMinimal
      ? (draft.blocks.length ? draft.blocks : starter)
      : !draft.id && isUntouchedStarter(draft.blocks, initial.blocks)
        ? starter
        : reorderForTemplate(draft.blocks, starter);
    const isSidebar = template.layoutMode === 'sidebar-right' || template.layoutMode === 'sidebar-left';
    const { pageFormat: _minimal, ...regularLayout } = layout;
    this.patch({
      blocks,
      layout: {
        ...regularLayout,
        layoutMode: template.layoutMode,
        templateId: template.id,
        // 'main-column' only renders inside the sidebar layouts; elsewhere it
        // would hide the Hero on desktop.
        heroPlacement: isSidebar ? template.heroPlacement : undefined,
        theme,
      },
    });
    return true;
  }

  // Sidebar section placement — shared by every step editor whose section
  // (rewards/donors/ambassadors/updates) supports rendering in the sidebar
  // rail. See CampaignLayout.sidebarSections doc comment.
  isSidebarSection(type: 'rewards' | 'donors' | 'ambassadors' | 'updates' | 'sponsors'): boolean {
    return !!this.draft.layout.sidebarSections?.includes(type);
  }

  setSidebarSection(type: 'rewards' | 'donors' | 'ambassadors' | 'updates' | 'sponsors', inSidebar: boolean): void {
    const current = this.draft.layout.sidebarSections ?? [];
    const wasInSidebar = current.includes(type);
    const next = inSidebar
      ? (wasInSidebar ? current : [...current, type])
      : current.filter(t => t !== type);
    const layout = { ...this.draft.layout, sidebarSections: next };
    // An actual placement change (not a redundant call with the same value)
    // invalidates any explicit Section Presentation override: the manager's
    // past choice was made FOR the old placement and must not blindly follow
    // the section into the new one (e.g. an explicit 'cards' pick for Main
    // must not survive a move into Sidebar, which only ever recommends
    // 'list'). Clearing it here — rather than in resolveSectionPresentation —
    // lets the resolver fall through to the new placement's own
    // recommendation while still allowing the manager to re-override it
    // afterward. See resolveSectionPresentation in campaign-styles.ts.
    if (wasInSidebar !== inSidebar && type !== 'sponsors' && layout.sectionPresentation?.[type]) {
      const sectionPresentation = { ...layout.sectionPresentation };
      delete sectionPresentation[type];
      layout.sectionPresentation = sectionPresentation;
    }
    this.patch({ layout });
  }

  // Section Presentation (2026-10-03) — independent of the sidebar-placement
  // pair above; see CampaignLayout.sectionPresentation's own doc comment.
  // Same explicit-set/reset-to-Style-default shape as
  // setOpeningComposition/resetOpeningComposition.
  getSectionPresentation(type: PresentableSection): SectionPresentation | undefined {
    return this.draft.layout.sectionPresentation?.[type];
  }

  setSectionPresentation(type: PresentableSection, presentation: SectionPresentation): void {
    const current = { ...(this.draft.layout.sectionPresentation ?? {}) };
    current[type] = presentation;
    this.patch({ layout: { ...this.draft.layout, sectionPresentation: current } });
  }

  resetSectionPresentation(type: PresentableSection): void {
    const current = { ...(this.draft.layout.sectionPresentation ?? {}) };
    delete current[type];
    this.patch({ layout: { ...this.draft.layout, sectionPresentation: current } });
  }

  // Sets the chosen Campaign Preset (§ CAMPAIGN_PRESETS_VISION.md §0 — this
  // never creates a different engine, only a default). Called once, from the
  // preset picker shown before the Builder for a brand-new campaign.
  applyPreset(presetId: PresetId): void {
    this.patch({ layout: { ...this.draft.layout, preset: presetId } });
  }

  loadDraft(data: CampaignDraft): void {
    this.storedVersion = null;
    this.editModeSubject.next(true);
    this.emit(data);
    this.markSaved(data);
  }

  // Applies newly-polled live donations to the displayed totals without a
  // full page reload, so the progress bar/raised-amount move while a
  // visitor has the public campaign page open.
  bumpRaisedAmount(amountDelta: number, supportersDelta: number): void {
    const current = this.draft;
    this.emit({
      ...current,
      currentAmount:   (current.currentAmount ?? 0) + amountDelta,
      supportersCount: (current.supportersCount ?? 0) + supportersDelta,
    });
  }

  // Shared default label logic — "טקסט", "טקסט 2", "טקסט 3"... for a second/
  // third block of the same type. Used by addBlock()/addBlockToContainer()/
  // insertBlockAt() (the last one backs drag-and-drop from the picker onto
  // the live preview — see DECISIONS.md 2026-07-31).
  private readonly DEFAULT_BLOCK_LABELS: Partial<Record<BlockType, string>> = {
    'rich-text':       'טקסט',
    'image':           'תמונה',
    'video':           'וידאו',
    'gallery':         'גלריה',
    'cta':             'קריאה לפעולה',
    'divider':         'מרווח',
    'container':       'טבלת פריסה',
    'stats':           'פס נתונים',
    'donation-widget': 'תיבת תרומה',
    'rewards':         'תשורות',
    'sponsors':        'חסויות',
    'ambassadors':     'שגרירים',
    'donors':          'תורמים',
    'updates':         'עדכונים',
    'tabs':            'טאבים',
    'accordion':       'פאנלים',
    'share':           'שיתוף',
    'comments':        'תגובות',
  };

  private defaultBlockLabel(type: BlockType, blocks: CampaignBlock[]): string {
    if(type==='rich-text')return this.contentLanguage==='en'?'Title':'כותרת';
    // Blocks added after the bilingual Studio have no stored name: the tree shows
    // the catalog name in the interface language (buildStudioTree).
    if (UNNAMED_BLOCK_TYPES.has(type)) return '';
    const baseName = this.DEFAULT_BLOCK_LABELS[type] ?? type;
    const sameType = blocks.filter(b => b.type === type).length;
    return sameType > 0 ? `${baseName} ${sameType + 1}` : baseName;
  }

  // 'cta' only, by explicit product decision — a manager tuning a CTA's
  // color/height wants the next CTA to match, but the same isn't true for
  // e.g. free-text/image blocks, which are independent content each time.
  // See DECISIONS.md (2026-08-01).
  private readonly CLONE_LAST_OF_TYPE = new Set<BlockType>(['cta']);

  private startingBlockData(type: BlockType, blocks: CampaignBlock[]): BlockData {
    if (this.CLONE_LAST_OF_TYPE.has(type)) {
      const sameType = blocks.filter(b => b.type === type);
      const last = sameType[sameType.length - 1];
      if (last) return structuredClone(last.data);
    }
    if(type==='rich-text')return {...defaultBlockData(type,this.draft.ownerType),showTitle:false,content:this.contentLanguage==='en'?'<p>Enter text here...</p>':'<p>הכנס טקסט כאן...</p>'} as RichTextBlockData;
    return defaultBlockData(type, this.draft.ownerType);
  }

  // Block operations
  addBlock(type: BlockType): string {
    const blocks = [...this.draft.blocks];
    const maxOrder = blocks.reduce((max, b) => Math.max(max, b.order), 0);
    const label = this.defaultBlockLabel(type, blocks);
    const id = generateId();
    blocks.push({
      id,
      type,
      order: maxOrder + 1,
      visible: true,
      label,
      spacingTop: 0,
      spacingBottom: 0,
      data: this.startingBlockData(type, blocks),
      userAdded: true,
    });
    this.patch({ blocks });
    // An empty tab bar looks broken (unlike an empty container, which is
    // still a meaningful state) — start with 2 tabs. Each tab is a real
    // 'container' block, so this just reuses addBlockToContainer. See
    // DECISIONS.md (2026-07-17).
    if (type === 'tabs') {
      const tab1Id = this.addBlockToContainer(id, 'container');
      const tab2Id = this.addBlockToContainer(id, 'container');
      this.patch({
        blocks: this.draft.blocks.map(b => {
          if (b.id === tab1Id) return { ...b, label: 'טאב 1' };
          if (b.id === tab2Id) return { ...b, label: 'טאב 2' };
          return b;
        }),
      });
    }
    // Same reasoning as tabs above — an empty panel list looks broken.
    // First panel starts open so the accordion isn't fully collapsed/empty-
    // looking on first add.
    if (type === 'accordion') {
      const panel1Id = this.addBlockToContainer(id, 'container');
      const panel2Id = this.addBlockToContainer(id, 'container');
      this.patch({
        blocks: this.draft.blocks.map(b => {
          if (b.id === panel1Id) return { ...b, label: 'פאנל 1', data: { ...(b.data as ContainerBlockData), panelDefaultOpen: true } };
          if (b.id === panel2Id) return { ...b, label: 'פאנל 2', data: { ...(b.data as ContainerBlockData), panelDefaultOpen: false } };
          return b;
        }),
      });
    }
    return id;
  }

  // Tabs and accordion share the exact same data shape (childBlockIds +
  // styleVariant + accentColor) — converting between them is just swapping
  // `type`, no data transformation. See BlockType's 'accordion' doc comment.
  // Swaps the order of a container's first two children (the right/left
  // columns of a row container). Moved from Step 9 so the Studio shares it.
  swapContainerChildren(id: string): void {
    const block = this.draft.blocks.find(b => b.id === id);
    if (!block) return;
    const data = block.data as ContainerBlockData;
    if (data.childBlockIds.length < 2) return;
    const children = data.childBlockIds
      .map(cid => this.draft.blocks.find(b => b.id === cid))
      .filter((b): b is CampaignBlock => !!b)
      .sort((a, b) => a.order - b.order);
    if (children.length < 2) return;
    const blocks = this.draft.blocks.map(b => ({ ...b }));
    const a = blocks.find(b => b.id === children[0].id)!;
    const bBlock = blocks.find(b => b.id === children[1].id)!;
    [a.order, bBlock.order] = [bBlock.order, a.order];
    this.patch({ blocks });
  }

  // A tab / a panel is a container child of the tabs / accordion block,
  // named by its position ("טאב 3", "פאנל 3").
  addTab(tabsBlockId: string): string | null { return this.addNamedChildContainer(tabsBlockId, 'טאב'); }
  addPanel(accordionBlockId: string): string | null { return this.addNamedChildContainer(accordionBlockId, 'פאנל'); }

  private addNamedChildContainer(parentId: string, noun: string): string | null {
    const parent = this.draft.blocks.find(b => b.id === parentId);
    if (!parent) return null;
    const count = ((parent.data as ContainerBlockData).childBlockIds ?? [])
      .filter(cid => this.draft.blocks.some(b => b.id === cid)).length;
    const newId = this.addBlockToContainer(parentId, 'container');
    if (newId) this.updateBlockLabel(newId, `${noun} ${count + 1}`);
    return newId;
  }

  // Marks a block created by the website import as reviewed.
  clearImportReview(id: string): void {
    const blocks = this.draft.blocks.map(b => {
      if (b.id !== id) return b;
      const { importReview, ...rest } = b;
      return rest as CampaignBlock;
    });
    this.patch({ blocks });
  }

  convertTabsAccordionType(id: string): void {
    const block = this.draft.blocks.find(b => b.id === id);
    if (!block || (block.type !== 'tabs' && block.type !== 'accordion')) return;
    const newType: BlockType = block.type === 'tabs' ? 'accordion' : 'tabs';
    this.patch({ blocks: this.draft.blocks.map(b => b.id === id ? { ...b, type: newType } : b) });
  }

  // Deleting a container/tabs block with children used to leave those
  // children orphaned in draft.blocks — nothing referenced their id anymore,
  // so topLevelBlocks()/topLevelChildIds() picked them back up as stray
  // top-level page content. Fixed-point loop so it also handles a container
  // nested inside another container/tabs. Also strips the removed id(s) out
  // of any surviving parent's own childBlockIds — otherwise that parent is
  // left pointing at a block that no longer exists (harmless today since
  // every reader already filters dangling ids defensively, but not worth
  // leaving as latent stale data). See DECISIONS.md (2026-07-17).
  // Only a block the manager added — with everything inside it — can be
  // removed; the campaign's own structure is shown or hidden instead, so its
  // settings, both languages' text and its place are kept.
  canRemoveBlock(id: string, blocks: CampaignBlock[] = this.draft.blocks): boolean {
    const block = blocks.find(b => b.id === id);
    if (!block?.userAdded) return false;
    if (block.type !== 'container' && block.type !== 'tabs' && block.type !== 'accordion') return true;
    return ((block.data as ContainerBlockData).childBlockIds ?? []).every(c => !blocks.some(b => b.id === c) || this.canRemoveBlock(c, blocks));
  }

  removeBlock(id: string): void {
    if (!this.canRemoveBlock(id)) return;
    const toRemove = new Set<string>([id]);
    let added = true;
    while (added) {
      added = false;
      for (const b of this.draft.blocks) {
        if (!toRemove.has(b.id)) continue;
        if (b.type !== 'container' && b.type !== 'tabs' && b.type !== 'accordion') continue;
        for (const childId of (b.data as ContainerBlockData).childBlockIds) {
          if (!toRemove.has(childId)) { toRemove.add(childId); added = true; }
        }
      }
    }
    const blocks = this.draft.blocks
      .filter(b => !toRemove.has(b.id))
      .map(b => {
        if (b.type !== 'container' && b.type !== 'tabs' && b.type !== 'accordion') return b;
        const data = b.data as ContainerBlockData;
        if (!data.childBlockIds.some(cid => toRemove.has(cid))) return b;
        return { ...b, data: { ...data, childBlockIds: data.childBlockIds.filter(cid => !toRemove.has(cid)) } };
      });
    this.patch({ blocks });
  }

  moveBlockUp(id: string): void {
    const blocks = [...this.draft.blocks].sort((a, b) => a.order - b.order);
    const idx = blocks.findIndex(b => b.id === id);
    if (idx <= 0) return;
    [blocks[idx].order, blocks[idx - 1].order] = [blocks[idx - 1].order, blocks[idx].order];
    this.patch({ blocks });
  }

  moveBlockDown(id: string): void {
    const blocks = [...this.draft.blocks].sort((a, b) => a.order - b.order);
    const idx = blocks.findIndex(b => b.id === id);
    if (idx < 0 || idx >= blocks.length - 1) return;
    [blocks[idx].order, blocks[idx + 1].order] = [blocks[idx + 1].order, blocks[idx].order];
    this.patch({ blocks });
  }

  // Swap block with its predecessor in a given ordered id-list (scope-aware move)
  moveBlockUpInScope(id: string, orderedScopeIds: string[], device?: 'desktop'|'mobile'): void {
    const idx = orderedScopeIds.indexOf(id);
    if (idx <= 0) return;
    const prevId = orderedScopeIds[idx - 1];
    const blocks = this.draft.blocks.map(b => ({ ...b }));
    const a = blocks.find(b => b.id === id)!;
    const prev = blocks.find(b => b.id === prevId)!;
    if(device){const current=a.responsive?.[device]?.order??a.order,other=prev.responsive?.[device]?.order??prev.order;a.responsive={...a.responsive,[device]:{...a.responsive?.[device],order:other}};prev.responsive={...prev.responsive,[device]:{...prev.responsive?.[device],order:current}};}else [a.order, prev.order] = [prev.order, a.order];
    this.patch({ blocks });
  }

  moveBlockDownInScope(id: string, orderedScopeIds: string[], device?: 'desktop'|'mobile'): void {
    const idx = orderedScopeIds.indexOf(id);
    if (idx < 0 || idx >= orderedScopeIds.length - 1) return;
    const nextId = orderedScopeIds[idx + 1];
    const blocks = this.draft.blocks.map(b => ({ ...b }));
    const a = blocks.find(b => b.id === id)!;
    const next = blocks.find(b => b.id === nextId)!;
    if(device){const current=a.responsive?.[device]?.order??a.order,other=next.responsive?.[device]?.order??next.order;a.responsive={...a.responsive,[device]:{...a.responsive?.[device],order:other}};next.responsive={...next.responsive,[device]:{...next.responsive?.[device],order:current}};}else [a.order, next.order] = [next.order, a.order];
    this.patch({ blocks });
  }

  // ── CSS-sidebar → nested-containers migration ──────────────────
  // Old campaigns used layoutMode:'sidebar-right/left' with flat blocks.
  // This wraps those flat blocks in proper container blocks and sets layoutMode:'standard'.
  migrateSidebarToContainers(): void {
    const draft = this.draft;
    const mode = draft.layout?.layoutMode;
    if (mode !== 'sidebar-right' && mode !== 'sidebar-left') return;
    if (draft.blocks.some(b => b.type === 'container')) return; // already has containers
    // heroPlacement === 'main-column' is only ever set by the deliberate
    // "full-height sidebar, Hero beside it" templates — they use flat
    // sidebar-right/left blocks on purpose (that's the real, live rendering
    // path for them, not a legacy leftover) and must never be auto-converted
    // to the container-block/standard-mode structure, which has no concept
    // of heroPlacement. See DECISIONS.md (2026-07-16).
    if (draft.layout?.heroPlacement === 'main-column') return;

    const SIDEBAR_TYPES = ['stats', 'donation-widget'];
    const FULL_WIDTH_TYPES = ['rewards', 'donors', 'ambassadors', 'sponsors', 'updates'];
    const sorted = [...draft.blocks].sort((a, b) => a.order - b.order);

    const sidebarBlocks  = sorted.filter(b => SIDEBAR_TYPES.includes(b.type));
    const fullWidthBlocks = sorted.filter(b => FULL_WIDTH_TYPES.includes(b.type));
    const contentBlocks  = sorted.filter(b => !SIDEBAR_TYPES.includes(b.type) && !FULL_WIDTH_TYPES.includes(b.type));

    const newId = () => Math.random().toString(36).slice(2, 10);
    const outerCtId   = newId();
    const sidebarCtId = newId();
    const contentCtId = newId();

    // RTL: first child in flex-row appears on the RIGHT side visually
    // sidebar-right → sidebar is RIGHT (first child), content is LEFT (second child)
    // sidebar-left  → content is RIGHT (first child), sidebar is LEFT (second child)
    const isLeft = mode === 'sidebar-left';
    const outerChildren = isLeft ? [contentCtId, sidebarCtId] : [sidebarCtId, contentCtId];

    const outerContainer: CampaignBlock = {
      id: outerCtId, type: 'container', order: 1, visible: true, label: 'פריסת דף',
      spacingTop: 0, spacingBottom: 0,
      data: {
        childBlockIds: outerChildren, direction: 'row',
        splitPercent: isLeft ? 64 : 36,
        backgroundColor: '', borderColor: '', backgroundImageUrl: '', padding: 24, gap: 32,
      } as ContainerBlockData,
    };
    const sidebarContainer: CampaignBlock = {
      id: sidebarCtId, type: 'container', order: isLeft ? 2 : 1, visible: true, label: 'אזור תרומה',
      spacingTop: 0, spacingBottom: 0,
      data: {
        childBlockIds: sidebarBlocks.map(b => b.id), direction: 'column',
        backgroundColor: '', borderColor: '', backgroundImageUrl: '', padding: 0, gap: 16,
      } as ContainerBlockData,
    };
    const contentContainer: CampaignBlock = {
      id: contentCtId, type: 'container', order: isLeft ? 1 : 2, visible: true, label: 'אזור תוכן',
      spacingTop: 0, spacingBottom: 0,
      data: {
        childBlockIds: contentBlocks.map(b => b.id), direction: 'column',
        backgroundColor: '', borderColor: '', backgroundImageUrl: '', padding: 0, gap: 24,
      } as ContainerBlockData,
    };

    const updatedFullWidth = fullWidthBlocks.map((b, i) => ({ ...b, order: i + 2 }));

    this.patch({
      blocks: [outerContainer, sidebarContainer, contentContainer, ...sidebarBlocks, ...contentBlocks, ...updatedFullWidth],
      layout: { ...draft.layout, layoutMode: 'standard' as any },
    });
  }

  // Add a new block and register it as a child of a container
  addBlockToContainer(containerId: string, type: BlockType): string | null {
    const blocks = [...this.draft.blocks];
    const container = blocks.find(b => b.id === containerId);
    if (!container) return null;
    const ctData = { ...(container.data as ContainerBlockData) };
    const siblingOrders = ctData.childBlockIds
      .map(cid => blocks.find(b => b.id === cid)?.order ?? 0);
    const maxOrder = siblingOrders.length ? Math.max(...siblingOrders) : 0;
    const newId = Math.random().toString(36).slice(2, 10);
    const label = this.defaultBlockLabel(type, blocks);
    blocks.push({ id: newId, type, order: maxOrder + 1, visible: true, label, spacingTop: 0, spacingBottom: 0, data: this.startingBlockData(type, blocks), userAdded: true });
    ctData.childBlockIds = [...ctData.childBlockIds, newId];
    const updatedBlocks = blocks.map(b => b.id === containerId ? { ...b, data: ctData } : b);
    this.patch({ blocks: updatedBlocks });
    return newId;
  }

  private topLevelChildIds(blocks: CampaignBlock[]): Set<string> {
    return new Set(
      blocks.filter(b => b.type === 'container' || b.type === 'tabs' || b.type === 'accordion')
        .flatMap(b => (b.data as ContainerBlockData).childBlockIds)
    );
  }

  // Ordered ids of a scope — top-level (parentId null) or a specific
  // container/tabs/accordion's children (parentId = that block's own id).
  // Shared by insertBlockAt()/moveBlockTo() below, and by resolveDropTarget
  // in campaign-preview.component.ts (kept in sync there as
  // scopeBlocksAll — NOT filtered to visible-only, unlike the components'
  // own read-only childBlocks()/topLevelChildIds(), which exist purely for
  // rendering).
  private scopeIdsFor(parentId: string | null, blocks: CampaignBlock[]): string[] {
    if (parentId) {
      const parent = blocks.find(b => b.id === parentId);
      if (!parent || (parent.type !== 'container' && parent.type !== 'tabs' && parent.type !== 'accordion')) return [];
      return (parent.data as ContainerBlockData).childBlockIds
        .map(cid => blocks.find(b => b.id === cid))
        .filter((b): b is CampaignBlock => !!b)
        .sort((a, b) => a.order - b.order)
        .map(b => b.id);
    }
    const childIds = this.topLevelChildIds(blocks);
    return blocks.filter(b => !childIds.has(b.id)).sort((a, b) => a.order - b.order).map(b => b.id);
  }

  // Inserts a brand-new block of `type` at an EXACT position within a scope
  // — unlike addBlock()/addBlockToContainer() above, which always append at
  // the end. Backs drag-and-drop from the block picker onto the live
  // preview: the drop point resolves to a real insertion position, not
  // just "the end." The whole scope's `order` is re-sequenced (1..N) rather
  // than only the two touched neighbors, so the new position is
  // unambiguous regardless of any pre-existing gaps in `order`. See
  // DECISIONS.md (2026-07-31).
  ensureBodyRoot(): string | null {const next=withCampaignBodyRoot(this.draft,generateId);if(next!==this.draft)this.patch(next);return campaignBodyRoot(this.draft)?.id??null;}

  insertBlockAt(type: BlockType, parentId: string | null, index: number, device?:'desktop'|'mobile'): string | null {
    const existing = this.draft.blocks;
    if (parentId && !existing.find(b => b.id === parentId && (b.type === 'container' || b.type === 'tabs' || b.type === 'accordion'))) return null;

    const scopeIds = this.scopeIdsFor(parentId, existing);
    if(device)scopeIds.sort((a,b)=>(existing.find(x=>x.id===a)?.responsive?.[device]?.order??existing.find(x=>x.id===a)!.order)-(existing.find(x=>x.id===b)?.responsive?.[device]?.order??existing.find(x=>x.id===b)!.order));
    const clampedIndex = Math.max(0, Math.min(index, scopeIds.length));
    const id = generateId();
    const newBlock: CampaignBlock = {
      id, type, order: 0, visible: true,
      label: this.defaultBlockLabel(type, existing),
      spacingTop: 0, spacingBottom: 0,
      data: this.startingBlockData(type, existing),
      userAdded: true,
    };

    const newScopeIds = [...scopeIds];
    newScopeIds.splice(clampedIndex, 0, id);
    const orderById = new Map(newScopeIds.map((bid, i) => [bid, i + 1]));

    const blocks = existing.map(b => orderById.has(b.id) ? { ...b, order: orderById.get(b.id)! } : b);
    blocks.push({ ...newBlock, order: orderById.get(id)! });
    if(campaignBodyRoot(this.draft)){for(const d of ['desktop','mobile'] as const){const sorted=scopeIds.slice().sort((a,b)=>(existing.find(x=>x.id===a)?.responsive?.[d]?.order??existing.find(x=>x.id===a)!.order)-(existing.find(x=>x.id===b)?.responsive?.[d]?.order??existing.find(x=>x.id===b)!.order));sorted.splice(Math.min(clampedIndex,sorted.length),0,id);for(const b of blocks){const rank=sorted.indexOf(b.id);if(rank>=0)b.responsive={...b.responsive,[d]:{...b.responsive?.[d],order:rank,placement:'content'}};}}}

    if (parentId) {
      const idx = blocks.findIndex(b => b.id === parentId);
      const parent = blocks[idx];
      const ctData = parent.data as ContainerBlockData;
      blocks[idx] = { ...parent, data: { ...ctData, childBlockIds: [...ctData.childBlockIds, id] } };
    }

    this.patch({ blocks });
    return id;
  }

  // True if `candidateId` IS `rootId`, or lives anywhere in its descendant
  // tree — guards moveBlockTo() against dropping a block into itself or
  // into one of its own children (which would make it unreachable: a
  // container can't be its own descendant's child).
  private isSameOrDescendant(candidateId: string, rootId: string, blocks: CampaignBlock[]): boolean {
    if (candidateId === rootId) return true;
    const root = blocks.find(b => b.id === rootId);
    if (!root || (root.type !== 'container' && root.type !== 'tabs' && root.type !== 'accordion')) return false;
    return (root.data as ContainerBlockData).childBlockIds.some(cid => this.isSameOrDescendant(candidateId, cid, blocks));
  }

  // Relocates an EXISTING block to an exact position within a scope — the
  // drag-to-reorder counterpart of insertBlockAt() above, used when the
  // thing dragged onto the preview is an already-existing block (via its
  // grip handle in the Builder's block list) rather than a new type from
  // the picker. `index` is resolved the same way (same resolveDropTarget in
  // campaign-preview.component.ts, same scope), which means it may still
  // count `id` at its OLD position if the move is within the SAME scope —
  // adjusted for below (removing `id` shifts every later index down by 1).
  // See DECISIONS.md (2026-07-31).
  moveBlockTo(id: string, parentId: string | null, index: number, placement?: 'below-header' | null, device?: 'desktop'|'mobile'): void {
    const existing = this.draft.blocks;
    if(id===this.draft.layout.bodyRootId)return;
    parentId=parentId??campaignBodyRoot(this.draft)?.id??null;
    if (!existing.find(b => b.id === id)) return;
    if (parentId && this.isSameOrDescendant(parentId, id, existing)) return; // can't drop into itself/its own subtree

    const oldScopeIds = this.scopeIdsFor(parentId, existing).sort((a,b)=>device ? (existing.find(x=>x.id===a)?.responsive?.[device]?.order??existing.find(x=>x.id===a)!.order)-(existing.find(x=>x.id===b)?.responsive?.[device]?.order??existing.find(x=>x.id===b)!.order):0);
    const oldIdx = oldScopeIds.indexOf(id);
    const adjustedIndex = (oldIdx !== -1 && oldIdx < index) ? index - 1 : index;

    // Detach from whatever container currently claims `id` as a child
    // (no-op if it was already top-level, or already a child of `parentId`
    // — it gets re-added below in its new position either way).
    const detached = existing.map(b => {
      if (b.type !== 'container' && b.type !== 'tabs' && b.type !== 'accordion') return b;
      const data = b.data as ContainerBlockData;
      if (!data.childBlockIds.includes(id)) return b;
      return { ...b, data: { ...data, childBlockIds: data.childBlockIds.filter(cid => cid !== id) } };
    });

    const scopeIds = oldScopeIds.filter(bid => bid !== id);
    const clampedIndex = Math.max(0, Math.min(adjustedIndex, scopeIds.length));
    const newScopeIds = [...scopeIds];
    newScopeIds.splice(clampedIndex, 0, id);
    const orderById = new Map(newScopeIds.map((bid, i) => [bid, i + 1]));

    const blocks = detached.map(b => orderById.has(b.id) ? { ...b, order: orderById.get(b.id)! } : b);

    if (parentId) {
      const idx = blocks.findIndex(b => b.id === parentId);
      const parent = blocks[idx];
      const ctData = parent.data as ContainerBlockData;
      if (!ctData.childBlockIds.includes(id)) {
        blocks[idx] = { ...parent, data: { ...ctData, childBlockIds: [...ctData.childBlockIds, id] } };
      }
    }

    if (placement !== undefined || parentId) {
      const moved = blocks.find(b => b.id === id)!;
      if(parentId&&campaignBodyRoot(this.draft)){for(const d of ['desktop','mobile'] as const)moved.responsive={...moved.responsive,[d]:{...moved.responsive?.[d],placement:'content'}};}
      if (placement && !parentId) moved.placement = placement; else delete moved.placement;
    }
    if(device){const other=device==='desktop'?'mobile':'desktop';for(let i=0;i<blocks.length;i++){const b=blocks[i],old=existing.find(x=>x.id===b.id)!;if(orderById.has(b.id))blocks[i]={...b,responsive:{...b.responsive,[other]:{...b.responsive?.[other],order:old.responsive?.[other]?.order??old.order},[device]:{...b.responsive?.[device],order:b.order}}};}}
    this.patch({ blocks });
  }

  updateBlockLabel(id: string, label: string): void {
    this.patch({ blocks: this.draft.blocks.map(b => b.id === id ? { ...b, label } : b) });
  }

  updateBlockSpacing(id: string, field: 'spacingTop' | 'spacingBottom', value: number): void {
    this.patch({ blocks: this.draft.blocks.map(b => b.id === id ? { ...b, [field]: value, ...(b.type==='rich-text'?{sectionStyle:{...b.sectionStyle,[field==='spacingTop'?'marginBefore':'marginAfter']:value}}:{}) } : b) });
  }

  toggleBlockVisibility(id: string): void {
    if(id===this.draft.layout.bodyRootId)return;
    const blocks = this.draft.blocks.map(b =>
      b.id === id ? { ...b, visible: !b.visible } : b
    );
    this.patch({ blocks });
  }

  updateBlockData(id: string, data: BlockData): void {
    const blocks = this.draft.blocks.map(b =>
      b.id === id ? { ...b, data } : b
    );
    this.patch({ blocks });
  }

  // Hero title/subtitle position — shared by campaign-basic-step (step 1)
  // and campaign-page-builder-step (step 9), so both call the same logic
  // instead of duplicating it. See CampaignLayout's doc comment.
  setHeroTitlePosition(pos: 'above' | 'hero' | 'below' | 'hidden'): void {
    this.patch({ layout: { ...this.draft.layout, heroTitlePosition: pos } });
  }
  setHeroSubtitlePosition(pos: 'above' | 'hero' | 'below' | 'hidden'): void {
    this.patch({ layout: { ...this.draft.layout, heroSubtitlePosition: pos } });
  }
  setProjectDescription(html: string): void {
    this.patch({ layout: { ...this.draft.layout, projectDescription: html } });
  }
  setProjectDescriptionPosition(pos: 'above' | 'hero' | 'below' | 'hidden'): void {
    this.patch({ layout: { ...this.draft.layout, projectDescriptionPosition: pos } });
  }

  setCampaignLocation(location: CampaignLocation): void {
    this.patch({ layout: { ...this.draft.layout, campaignLocation: location } });
  }

  clearCampaignLocation(): void {
    this.patch({ layout: { ...this.draft.layout, campaignLocation: undefined } });
  }
}

const UNNAMED_BLOCK_TYPES = new Set<BlockType>(['countdown', 'badge','navigation']);

function defaultBlockData(type: BlockType, ownerType: 'campaign' | 'partner' | 'campaign-partner' = 'campaign'): BlockData {
  switch (type) {
    case 'rich-text':   return { content: '', lineHeight: 1.6, showTitle:true };
    case 'image':       return { url: '' };
    case 'video':       return { url: '' };
    case 'gallery':     return { items: [], style: 'slider', aspectRatio: '16:9', showCaptions: true, showDots: true, showArrows: true, autoPlay: false } as GalleryBlockData;
    case 'split':       return { leftBlockId: null, rightBlockId: null, leftPercent: 50 } as SplitBlockData;
    case 'container':   return { childBlockIds: [], backgroundColor: '', borderColor: '', backgroundImageUrl: '', padding: 0, gap: 0, direction: 'column' } as ContainerBlockData;
    case 'tabs':        return { childBlockIds: [], styleVariant: 'underline', accentColor: '' } as TabsBlockData;
    case 'accordion':   return { childBlockIds: [], styleVariant: 'underline', accentColor: '' } as AccordionBlockData;
    case 'stats':       return {
      style:           'cards',
      size:            'md',
      // '' = Auto (Design Evolution, 2026-09-29) — falls back to
      // accentColor() at render time instead of a fixed hex.
      iconColor:       '',
      backgroundColor: '#ffffff',
      borderColor:     '#e2e8f0',
      borderRadius:    12,
      items: [
        { key: 'target',         visible: true,  order: 1 },
        { key: 'raised',         visible: true,  order: 2 },
        { key: 'percent',        visible: true,  order: 3 },
        { key: 'supporters',     visible: true,  order: 4 },
        { key: 'start_date',     visible: true,  order: 5 },
        { key: 'end_date',       visible: true,  order: 6 },
        { key: 'days_remaining', visible: true,  order: 7 },
        { key: 'ambassadors',    visible: false, order: 8 },
      ],
    } as StatsBlockData;
    case 'donation-widget': return {
      title:             'תמכו עכשיו',
      subtitle:          'כל תרומה מקרבת אותנו ליעד',
      ctaLabel:          'תמכו עכשיו',
      ctaIcon:           '❤️',
      // '' = Auto (Design Evolution, 2026-09-29) — falls back to
      // themePrimaryColor() at render time instead of a fixed hex; this is
      // a PRIMARY ACTION, not a decorative accent.
      ctaColor:          '',
      showSecurityBadge: true,
      showPaymentLogos:  true,
      paymentLogos:      ['visa', 'mastercard', 'apple-pay', 'google-pay', 'bit'],
    } as DonationWidgetBlockData;
    case 'divider':     return { height: 24, showLine: false, lineColor: '#e2e8f0' } as DividerBlockData;
    case 'donors':      return { viewMode: 'grid' } as DonorsBlockData;
    case 'sponsors':    return {} as SponsorsBlockData;
    case 'ambassadors': return {} as AmbassadorsBlockData;
    case 'comments':    return { title: '', description: '' } as CommentsBlockData;
    case 'updates':     return { viewMode: 'slider' } as UpdatesBlockData;
    case 'share':       return { platforms: { link: true, email: true, x: true, facebook: true, whatsapp: true } } as ShareBlockData;
    case 'cta':         return ownerType !== 'campaign' ? {
      title: '', text: '', backgroundColor: '#14532d',
      textStyle: { align: 'center', color: '#ffffff', fontSize: 'lg', position: 'bottom' },
      ctaConfig: { visible: true, label: 'לאתר שלנו', color: '#7c3aed', align: 'center', icon: '' },
      ctaAction: 'link',
      linkUrl: '',
      blockHeight: 32,
    } as CtaBlockData : {
      title: '', text: '', backgroundColor: '#14532d',
      textStyle: { align: 'center', color: '#ffffff', fontSize: 'lg', position: 'bottom' },
      ctaConfig: { visible: true, label: 'תרמו עכשיו', color: '#7c3aed', align: 'center', icon: '' },
      ctaAction: 'donate',
      blockHeight: 32,
    } as CtaBlockData;
    case 'coupons':      return { code: '', discountLabel: '', description: '', expiresAt: null } as CouponsBlockData;
    case 'map':          return { address: '', lat: null, lng: null, zoom: 14 } as MapBlockData;
    case 'countdown':   return { targetAt: null, title: '', expiredText: '' } as CountdownBlockData;
    case 'navigation':return {desktop:{mode:'horizontal'},mobile:{mode:'dropdown',align:'center'}} as import('../utils/campaign-composition').NavigationConfig;
    case 'progress': return { percentPosition: 'inside', height: 16, radius: 8, animate: false } as import('../utils/campaign-composition').ProgressConfig;
    case 'contact': return { template: 'columns' } as import('../utils/campaign-composition').ContactConfig;
    case 'badge':       return { text: '', subtext: '' } as BadgeBlockData;
    case 'opening-hours': return { days: [
      { label: 'ראשון',  hours: '09:00–17:00', closed: false },
      { label: 'שני',    hours: '09:00–17:00', closed: false },
      { label: 'שלישי',  hours: '09:00–17:00', closed: false },
      { label: 'רביעי',  hours: '09:00–17:00', closed: false },
      { label: 'חמישי',  hours: '09:00–17:00', closed: false },
      { label: 'שישי',   hours: '09:00–13:00', closed: false },
      { label: 'שבת',    hours: '',            closed: true  },
    ] } as OpeningHoursBlockData;
    default:            return {};
  }
}

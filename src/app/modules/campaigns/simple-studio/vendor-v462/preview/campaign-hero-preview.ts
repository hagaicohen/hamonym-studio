import { InjectionToken } from '@angular/core';
import type { CardData } from '../public-page/cards/card-format';

/** Only a mounted, saved Simple Studio campaign can edit the persisted HERO design. */
export const STUDIO_HERO_EDITABLE = new InjectionToken<() => boolean>('STUDIO_HERO_EDITABLE');

export function campaignHeroDesign(campaign: CardData): { wide: boolean; compact: boolean } {
  const hero = campaign['content']?.hero;
  return { wide: hero?.openingLayout === 'wide', compact: hero?.compactOnScroll === true };
}

export function supportsCampaignHeroPreview(campaign: CardData): boolean {
  return campaign['template'] === 'panorama'
    && (campaign['management']?.campaignKind ?? 'donation') === 'donation'
    && !!campaign['content']?.hero
    && campaign['visible']?.hero !== false
    && !campaign['content']?.hero?.splitEnabled
    && !campaign['content']?.stats?.archiveMetrics
    && !campaign['content']?.donate?.archiveHistorical
    && !campaign['management']?.heroStatsCard?.enabled
    && !campaign['management']?.heroStatsCard?.sidebarStyled;
}

export type HeroStage = 'immersive' | 'split' | 'compact';

export function resolveHeroCardPlacement(campaign: CardData, device: string): 'overlay' | 'below' | 'sidebar' | null {
  const card = campaign['management']?.heroStatsCard;
  if (campaign['template'] !== 'panorama' || campaign['management']?.campaignKind === 'simple'
    || campaign['content']?.hero?.splitEnabled === true) return null;
  if (device === 'desktop') return card?.enabled ? 'overlay' : card?.sidebarStyled === true ? 'sidebar' : null;
  return device === 'mobile' && card?.enabled && ['classic', 'dashboard'].includes(card.preset) ? 'below' : null;
}

export function resolveCampaignHero(campaign: CardData, context: {
  device: string;
  archive?: boolean;
  heroAllowed?: boolean;
  cardMounted?: boolean;
}) {
  const saved = campaignHeroDesign(campaign);
  const card = campaign['management']?.heroStatsCard;
  const staticSplit = (campaign['management']?.campaignKind ?? 'donation') === 'donation'
    && campaign['content']?.hero?.splitEnabled === true;
  const eligible = !context.archive && context.heroAllowed !== false && supportsCampaignHeroPreview(campaign);
  const cardPlacement = context.cardMounted === false ? null : resolveHeroCardPlacement(campaign, context.device);
  const opening = staticSplit ? 'split' : card?.enabled && campaign['template'] === 'panorama' ? 'floating'
    : campaign['template'] === 'panorama' ? 'panorama' : campaign['template'] === 'classic' ? 'classic' : 'legacy';
  return {
    saved, eligible, opening, staticSplit, cardPlacement,
    savedCard: card?.enabled || card?.sidebarStyled ? card.preset ?? 'classic' : 'inline',
    preview: eligible ? saved : undefined,
    dynamic: eligible && saved.compact,
    stagedPreview: eligible && saved.wide && saved.compact,
    blockedByCard: !!(card?.enabled || card?.sidebarStyled),
  };
}

export const HERO_TITLE_FIELDS = ['titleFontSize', 'titleWeight', 'titleColor'] as const;

export const HERO_TITLE_FONTS = ['Noto Sans Hebrew', 'Heebo', 'Assistant', 'Rubik', 'Alef', 'Arimo'] as const;

export function heroTitleFont(value: unknown): string {
  return HERO_TITLE_FONTS.find(font => font === value) ?? '';
}

export function studioHeadingFontFamily(value: unknown): string | null {
  const font = heroTitleFont(value);
  return font ? `"${font}", Arial, sans-serif` : null;
}

type HeroHeading = 'title' | 'subtitle';
type HeroHeadingAlignment = 'right' | 'center' | 'left';
type HeroHeadingChoice = HeroHeadingAlignment | 'default';

function panoramaHeadingKind(hero: CardData | undefined): 'solid' | 'dynamic' {
  return hero?.['openingLayout'] === 'wide' ? 'dynamic' : 'solid';
}

export function isHeroHeadingAlignment(value: unknown): value is HeroHeadingAlignment {
  return value === 'right' || value === 'center' || value === 'left';
}

export function panoramaHeadingAlignment(hero: CardData | undefined, line: HeroHeading): HeroHeadingAlignment {
  const kind = panoramaHeadingKind(hero);
  const choice = hero?.['headingAlignments']?.[kind]?.[line];
  if (isHeroHeadingAlignment(choice)) return choice;
  const legacy = hero?.[line === 'title' ? 'titleAlign' : 'subtitleAlign'];
  if (choice !== 'default' && isHeroHeadingAlignment(legacy)) return legacy;
  return kind === 'dynamic' ? 'center' : 'right';
}

export function storedPanoramaHeadingColor(hero: CardData | undefined, line: HeroHeading): string | undefined {
  const kind = panoramaHeadingKind(hero);
  const choice = hero?.['headingColors']?.[kind]?.[line];
  if (choice === 'default') return undefined;
  if (typeof choice === 'string' && /^#[0-9a-f]{6}$/i.test(choice)) return choice;
  const legacy = hero?.[line === 'title' ? 'titleColor' : 'subtitleColor'];
  if (typeof legacy !== 'string' || !legacy) return undefined;
  return kind === 'solid' || /^#[0-9a-f]{6}$/i.test(legacy) ? legacy : undefined;
}

export function panoramaHeadingColor(hero: CardData | undefined, line: HeroHeading): string {
  const saved = storedPanoramaHeadingColor(hero, line);
  if (saved) return saved;
  if (panoramaHeadingKind(hero) === 'solid') return hero?.['textColor'] || '#ffffff';
  return line === 'title' ? '#332D43' : '#655F58';
}

export function setPanoramaHeadingColor(hero: CardData, line: HeroHeading, choice: string | null): void {
  const kind = panoramaHeadingKind(hero);
  const colors = hero['headingColors'];
  hero['headingColors'] = { ...colors, [kind]: { ...colors?.[kind], [line]: choice ?? 'default' } };
}

export function canResetPanoramaHeadingAlignment(hero: CardData, line: HeroHeading): boolean {
  const choice = hero['headingAlignments']?.[panoramaHeadingKind(hero)]?.[line];
  const legacy = hero[line === 'title' ? 'titleAlign' : 'subtitleAlign'];
  return choice !== 'default' && (isHeroHeadingAlignment(choice) || isHeroHeadingAlignment(legacy));
}

export function setPanoramaHeadingAlignment(hero: CardData, line: HeroHeading, choice: HeroHeadingChoice): void {
  const kind = panoramaHeadingKind(hero);
  const alignments = hero['headingAlignments'];
  const current = alignments?.[kind];
  // An explicit reset masks the legacy choice only for this heading and layout.
  hero['headingAlignments'] = { ...alignments, [kind]: { ...current, [line]: choice } };
}

export type HeroActionMode = 'cards' | 'button' | 'none';

export function heroActionMode(donate: CardData | undefined): HeroActionMode {
  const mode = donate?.['heroActionMode'];
  return mode === 'button' || mode === 'none' ? mode : 'cards';
}

export function heroDonationAmounts(donate: CardData | undefined): { index: string; amount: number }[] {
  const amounts = donate?.['boxAmounts'];
  if (!Array.isArray(amounts)) return [];
  const seen = new Set<number>();
  return amounts.flatMap((entry, index) => {
    const amount = Number(entry?.amount);
    if (!Number.isFinite(amount) || amount <= 0 || entry?.kind === 'recurring' || seen.has(amount)) return [];
    seen.add(amount);
    return [{ index: String(index), amount }];
  });
}

export function featuredHeroAmounts(donate: CardData | undefined): { index: string; amount: number }[] {
  const amounts = heroDonationAmounts(donate);
  const featured = donate?.['heroFeaturedAmounts'];
  return Array.isArray(featured) ? amounts.filter(({ amount }) => featured.includes(amount)) : amounts.slice(0, 4);
}

function metric(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function collapsingHeroFrame(
  offset: number, width: number, summary: number, collapsed: number,
  hasImage: boolean, hasPoster = false, splitContent = 0, shortContent = 0, ambassador = false,
) {
  const mobile = width <= (ambassador ? 680 : 570);
  const gutter = mobile ? 14 : 28;
  const contentWidth = Math.max(1, Math.min(1130, width - 2 * gutter));
  const margin = (width - contentWidth) / 2;
  const gap = 16;
  const splitGap = mobile && !ambassador ? 8 : gap;
  const padding = mobile ? 10 : 12;
  const thumbWidth = mobile ? 48 : 64;
  const thumbHeight = mobile ? 42 : 52;
  const clamp = (value: number) => Math.max(0, Math.min(value, 1));
  const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
  const fullMediaHeight = hasImage ? Math.min(ambassador ? 430 : 465, contentWidth / (ambassador ? (mobile ? 1.8 : 2.45) : (mobile ? 1.6 : 2.28))) : 0;
  const fullMediaTop = summary + (hasImage ? gap : 0);
  const splitMediaWidth = Math.max(0, (contentWidth - gap) * (ambassador ? .62 : .66));
  const splitDataWidth = mobile || !hasImage ? contentWidth : contentWidth - gap - splitMediaWidth;
  const expanded = summary ? fullMediaTop + fullMediaHeight : 0;
  const range = Math.max(1, summary ? expanded - collapsed : collapsed);
  const progress = clamp(offset / range);
  const height = summary ? Math.max(collapsed, expanded - offset) : collapsed * progress;
  const compactAt = mobile ? 220 : 144;
  const stackedRoom = mobile && hasImage ? 64 + splitGap : 0;
  const shortAt = Math.max(mobile ? 285 : 205, splitContent + stackedRoom + 2 * padding);
  const compactHeight = Math.max(collapsed, ambassador ? shortContent + (mobile && hasImage ? splitGap : 0) + 2 * padding : Math.max(compactAt, shortContent + stackedRoom + 2 * padding));
  const splitHeight = Math.max(
    shortAt, compactHeight, fullMediaTop + Math.min(64, fullMediaHeight),
    mobile ? 395 : Math.max(390, Math.min(535, expanded - 90)),
  );
  const mode = !summary ? progress >= .5 ? 'compact' : 'immersive'
    : offset <= 0 ? 'immersive' : height <= compactHeight ? 'compact' : height > splitHeight ? 'immersive' : 'split';
  const splitTight = mode === 'split' && height <= shortAt;
  const compactProgress = clamp((height - collapsed) / Math.max(1, compactHeight - collapsed));
  const splitProgress = clamp((splitHeight - height) / Math.max(1, splitHeight - compactHeight));
  const compactEntryWidth = Math.min(splitMediaWidth, mobile ? 104 : 124);
  const mediaWidth = mode === 'immersive' ? contentWidth
    : mode === 'compact' ? mix(thumbWidth, summary ? compactEntryWidth : thumbWidth, compactProgress)
    : mobile ? contentWidth : ambassador ? splitMediaWidth : mix(splitMediaWidth, compactEntryWidth, splitProgress);
  const splitDataHeight = splitTight ? shortContent : splitContent;
  const mediaHeight = mode === 'immersive' ? Math.max(0, height - fullMediaTop)
    : mode === 'compact' ? mix(thumbHeight, summary ? (mobile ? 102 : 126) : thumbHeight, compactProgress)
    : Math.max(0, height - 2 * padding - (mobile ? splitGap + splitDataHeight : 0));
  const mediaTop = mode === 'immersive' ? fullMediaTop
    : mode === 'compact' ? Math.max(0, (height - mediaHeight) / 2) : padding + (ambassador && mobile ? splitDataHeight + splitGap : 0);

  return {
    progress, height, expanded, mode, splitHeight, compactHeight, splitTight, splitDataWidth, contentWidth, gap, margin, compactIntermediate: !!summary && mode === 'compact' && height > 100,
    mediaTop, splitPadding: padding, mediaWidth: hasImage || (hasPoster && mode === 'compact') ? mediaWidth : 0, mediaHeight,
    logoScale: mode === 'immersive' ? 1 : mix(.72, .44, splitProgress),
    logoOpacity: mode === 'compact' ? 0 : mode === 'immersive' ? 1 : clamp((height - compactHeight) / 85),
    radius: mix(11, 6, progress),
  };
}

export function campaignHeroMetrics(stats: CardData | undefined) {
  const raised = stats?.['showRaised'] !== false ? metric(stats?.['raised']) : null;
  const goal = stats?.['showGoal'] !== false ? metric(stats?.['goal']) : null;
  const percent = raised !== null && goal !== null && goal > 0 && stats?.['showProgress'] !== false
    ? Math.round(raised / goal * 100) : null;
  const progress = percent !== null && Number.isFinite(percent) ? percent : null;
  const donors = stats?.['showDonors'] !== false ? metric(stats?.['donors']) : null;
  const currency = stats?.['currency'];
  const format = new Intl.NumberFormat('he-IL', {
    style: 'currency', currency: typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : 'ILS',
    currencyDisplay: 'narrowSymbol', minimumFractionDigits: 0, maximumFractionDigits: 0,
  });
  const money = (amount: number | null) => {
    if (amount === null) return null;
    const parts = format.formatToParts(amount);
    const symbol = parts.find(part => part.type === 'currency')?.value ?? '';
    const number = parts.filter(part => part.type === 'integer' || part.type === 'group').map(part => part.value).join('');
    return { symbol, number, length: symbol.length + number.length };
  };
  return { raised: money(raised), goal: money(goal), progress, donors };
}

// Contrast against the opaque dynamic opening surface, without updating the saved title color.
export function readableHeroTitleColor(value: string): string {
  const luminance = (color: string) => [1, 3, 5].reduce((sum, index, channel) => {
    const value = parseInt(color.slice(index, index + 2), 16) / 255;
    const linear = value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    return sum + linear * [.2126, .7152, .0722][channel];
  }, 0);
  const screen = luminance('#faf9f6');
  const ink = luminance(value);
  return (Math.max(screen, ink) + .05) / (Math.min(screen, ink) + .05) >= 4.5 ? value : '#332D43';
}

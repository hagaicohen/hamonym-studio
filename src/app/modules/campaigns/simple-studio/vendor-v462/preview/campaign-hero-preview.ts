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
  hasImage: boolean, hasPoster = false,
) {
  const mobile = width <= 570;
  const gutter = mobile ? 14 : 28;
  const contentWidth = Math.max(1, Math.min(1130, width - 2 * gutter));
  const margin = (width - contentWidth) / 2;
  const mediaWidth = hasImage ? contentWidth : 0;
  const mediaHeight = Math.min(465, mediaWidth / (mobile ? 1.6 : 2.28));
  const splitGap = mobile ? 10 : 16;
  const splitMediaWidth = hasImage ? (mobile ? mediaWidth : (mediaWidth - splitGap) * .66) : 0;
  const splitMediaHeight = hasImage ? (mobile ? 134 : Math.min(330, Math.max(270, splitMediaWidth / 1.95))) : 0;
  const splitMediaTop = mobile ? 5 : 10;
  const splitHeight = Math.max(collapsed + 1, summary
    ? mobile ? splitMediaHeight + Math.min(205, summary) + 18 : Math.max(splitMediaHeight, Math.min(330, summary)) + 20
    : collapsed + 1);
  const expanded = summary ? Math.max(summary + mediaHeight + (hasImage ? 8 : 0), splitHeight + 40) : 0;
  const range = Math.max(1, summary ? expanded - collapsed : collapsed);
  const clamp = (value: number) => Math.max(0, Math.min(value, 1));
  const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
  const progress = clamp(offset / range);
  const height = summary ? mix(expanded, collapsed, progress) : collapsed * progress;
  const toSplit = Math.max(1, expanded - splitHeight);
  const q = summary ? clamp(offset / toSplit) : 0;
  const r = summary ? clamp((offset - toSplit) / Math.max(1, splitHeight - collapsed)) : progress;
  const thumbWidth = mobile ? 44 : 64;
  const thumbHeight = mobile ? 42 : 52;
  const narrow = clamp(q / .48);
  const raise = mobile ? clamp((q - .48) / .52) : clamp((q - .24) / .24);
  // Complete the thumbnail geometry before allowing the horizontal compact layout.
  const compactStart = .84;
  const splitStart = mobile ? .88 : .48;
  const widthProgress = clamp(r / compactStart);
  const splitTop = mix(summary, splitMediaTop, raise);
  const remaining = Math.max(0, height - thumbHeight);
  const rowTop = widthProgress === 0 ? splitTop : Math.min(mix(splitTop, remaining / 2, widthProgress), remaining);
  const initialHeight = Math.min(mix(mediaHeight, splitMediaHeight, q), Math.max(1, height - splitTop - 8));
  const imageHeight = Math.min(Math.max(1, mix(initialHeight, thumbHeight, widthProgress)), Math.max(1, height - rowTop - 4));
  const dataHeight = mobile && hasImage ? height - rowTop - imageHeight - splitGap : height - rowTop;
  const splitTight = q >= splitStart && dataHeight < (mobile ? 170 : 175);
  const mode = summary
    ? r >= compactStart ? 'compact' : q >= splitStart ? 'split' : 'immersive'
    : progress >= .5 ? 'compact' : 'immersive';
  const imageWidth = hasImage ? mix(mix(mediaWidth, splitMediaWidth, narrow), thumbWidth, widthProgress)
    : hasPoster && mode === 'compact' ? thumbWidth : 0;
  return {
    progress, height, expanded, mode, splitHeight, splitTight, q, r, gap: mode === 'compact' ? 16 : splitGap, margin,
    mediaTop: hasImage ? rowTop : Math.max(0, (height - thumbHeight) / 2),
    mediaWidth: imageWidth, mediaHeight: imageHeight,
    summaryShift: hasImage && mode === 'immersive' ? Math.min(0, rowTop - summary) : 0,
    radius: mix(11, 6, r),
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

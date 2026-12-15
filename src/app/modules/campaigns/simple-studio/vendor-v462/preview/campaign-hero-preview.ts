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

function metric(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function collapsingHeroFrame(offset: number, width: number, summary: number, collapsed: number, hasImage: boolean, hasPoster = false) {
  const mobile = width <= 570;
  const gutter = mobile ? 14 : 28;
  const mediaWidth = hasImage ? Math.max(1, Math.min(1130, width - 2 * gutter)) : 0;
  const mediaHeight = Math.min(465, mediaWidth / (mobile ? 1.6 : 2.28));
  const expanded = summary ? Math.max(collapsed, summary + mediaHeight + (hasImage ? 8 : 0)) : 0;
  const range = Math.max(1, summary ? expanded - collapsed : collapsed);
  const clamp = (value: number) => Math.max(0, Math.min(value, 1));
  const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
  const progress = clamp(offset / range);
  const height = summary ? mix(expanded, collapsed, progress) : collapsed * progress;
  const thumbnail = clamp((progress - .7) / .3);
  const thumbWidth = mobile ? 44 : 64;
  const thumbHeight = mobile ? 42 : 52;
  const right = mix((width - mix(mediaWidth, thumbWidth, progress * .75)) / 2,
    mobile ? 10 : Math.max(12, Math.min(36, width * .03)), thumbnail);
  const top = mix(mix(summary, collapsed, progress), (collapsed - thumbHeight) / 2, thumbnail);
  const imageHeight = mix(mediaHeight * (1 - progress), thumbHeight, thumbnail);
  return {
    progress, height, expanded,
    mediaTop: top, mediaRight: right,
    mediaWidth: mix(mediaWidth, thumbWidth, progress * .75 + .25 * thumbnail),
    mediaHeight: Math.min(Math.max(1, imageHeight), Math.max(1, height - top - 5)),
    radius: mix(11, 6, progress),
    thumbnailGap: hasImage || hasPoster ? (thumbWidth + 10) * thumbnail : 0,
    fullAlpha: clamp(1 - progress * 3.1),
    compactAlpha: clamp((progress - .25) / .25),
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

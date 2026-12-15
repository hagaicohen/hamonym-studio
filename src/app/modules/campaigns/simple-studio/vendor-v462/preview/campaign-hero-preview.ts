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

export function compactHeroVisible(scrollTop: number, wasVisible: boolean): boolean {
  return wasVisible ? scrollTop > 60 : scrollTop >= 120;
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

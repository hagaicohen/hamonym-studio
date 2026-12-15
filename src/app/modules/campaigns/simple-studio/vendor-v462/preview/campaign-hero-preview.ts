import { Injectable } from '@angular/core';
import type { CardData } from '../public-page/cards/card-format';

/** Studio-session state. Neither the campaign document nor a host save adapter reads it. */
@Injectable()
export class CampaignHeroPreview {
  wide = false;
  compact = false;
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
    maximumFractionDigits: 2,
  });
  return { raised: raised === null ? null : format.format(raised), goal: goal === null ? null : format.format(goal), progress, donors };
}

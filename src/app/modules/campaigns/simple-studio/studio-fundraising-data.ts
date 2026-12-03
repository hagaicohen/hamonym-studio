import { InjectionToken } from '@angular/core';
import type { CampaignDraft } from '../services/campaign-studio-state.service';

export function projectStudioFundraisingData(stats: object, campaign: CampaignDraft): void {
  const days = studioFundraisingDays(campaign.endDate);
  Object.assign(stats, {
    raised: campaign.currentAmount,
    donors: campaign.supportersCount,
    goal: campaign.targetAmount,
    days,
    meterDays: days,
    meterEndAt: campaign.endDate ?? null,
  });
}

export const STUDIO_TARGET_EDIT = new InjectionToken<(target: number) => void>('Studio business target edit');

export function studioFundraisingDays(endDate: string | undefined, now = Date.now()): number | null {
  const end = endDate ? Date.parse(endDate) : NaN;
  return Number.isFinite(end) ? Math.max(0, Math.ceil((end - now) / 86400000)) : null;
}

export function studioTargetEdit(
  goal: number, authorizedGoal: number | undefined, baselineGoal: number | undefined, creating: boolean,
): { targetAmount: number } | undefined {
  if (!Number.isFinite(goal) || goal < 0 || goal !== authorizedGoal) return undefined;
  if (!creating && goal === baselineGoal) return undefined;
  return { targetAmount: goal };
}

export interface StudioAmbassadorStats {
  raised: number;
  goal: number | null;
  donors: number;
}

export const STUDIO_AMBASSADOR_STATS_PREVIEW = new InjectionToken<() => Promise<StudioAmbassadorStats | null>>(
  'Studio public ambassador stats preview',
);

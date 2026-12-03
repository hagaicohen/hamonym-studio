import { InjectionToken } from '@angular/core';
import type { StatItem } from '../services/campaign-studio-state.service';

export const STUDIO_AMBASSADOR_COUNT = new InjectionToken<() => number | undefined>('STUDIO_AMBASSADOR_COUNT');

export function visibleStudioAmbassadorCount(
  count: number | undefined,
  sectionVisible: boolean,
  module?: { enabled?: boolean; visible?: boolean },
): number | undefined {
  return visibleAmbassadorCount(count, module?.enabled !== false, sectionVisible && module?.visible !== false, false);
}

export function visibleAmbassadorCount(
  count: number | undefined,
  enabled: boolean,
  visible: boolean,
  personalPage: boolean,
): number | undefined {
  return enabled && visible && !personalPage && count !== undefined && Number.isSafeInteger(count) && count >= 0
    ? count : undefined;
}

export function withAmbassadorStat(items: StatItem[], count: number | undefined, saved?: StatItem): StatItem[] {
  if (count === undefined) return items;
  const donorIndex = items.findIndex(item => item.key === 'supporters');
  const index = donorIndex < 0 ? items.length : donorIndex + 1;
  const item: StatItem = { ...saved, key: 'ambassadors', visible: true, order: index };
  return [...items.slice(0, index), item, ...items.slice(index)];
}
